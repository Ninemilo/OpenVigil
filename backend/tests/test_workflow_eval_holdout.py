"""Verify offline holdout separation against frozen synthetic snapshots."""

import hashlib
import json
import subprocess
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest
from tests.test_workflow_eval_budget import rate_card
from tests.test_workflow_eval_compare import _arguments, _files, _provider_reports
from tests.test_workflow_eval_scoring import FIXTURES, sample

from windops_backend.operations.workflow_eval import main, not_executed, write_new_json
from windops_backend.operations.workflow_eval_budget import WorkflowEvalBudget
from windops_backend.operations.workflow_eval_contracts import WorkflowFacts, canonical_sha256
from windops_backend.operations.workflow_eval_holdout import (
    require_provider_holdout_audit,
    verify_frozen_provider_holdout_audit,
)
from windops_backend.operations.workflow_eval_inputs import load_input_bundle
from windops_backend.operations.workflow_eval_run_evidence import build_execution_receipt
from windops_backend.operations.workflow_eval_scoring import score_run


def _write(path: Path, value: Any) -> None:
    path.write_text(json.dumps(value, indent=2), encoding="utf-8")


def _development_bundle(tmp_path: Path) -> Path:
    raw = json.loads((FIXTURES / "inputs.json").read_bytes())
    case = raw["cases"][0]
    raw["cases"] = [case]
    case["case_id"] = "renamed-development-case"
    facts = case["facts"]
    alarm = facts["alarm"]
    prior_event = alarm["source_event_id"]
    new_event = "DEVELOPMENT-ONLY-EVENT"
    original_receipt = next(
        row for row in facts["receipts"] if row["payload"]["source_event_id"] == prior_event
    )
    # The earlier raw receipt and OEM material are shared background.
    history = deepcopy(original_receipt)
    facts["receipts"].append(history)
    original_receipt["payload"]["source_event_id"] = new_event
    alarm["source_event_id"] = new_event
    for row in facts["samples"]:
        if row["source_event_id"] == prior_event:
            row["source_event_id"] = new_event
    case["source"]["source_snapshot_sha256"] = canonical_sha256(WorkflowFacts.model_validate(facts))
    path = tmp_path / "development.json"
    _write(path, raw)
    return path


def _append_scada_sample(path: Path, event_id: str) -> None:
    raw = json.loads(path.read_bytes())
    case = raw["cases"][0]
    facts = case["facts"]
    if not any(row["payload"]["source_event_id"] == event_id for row in facts["receipts"]):
        receipt = deepcopy(facts["receipts"][0])
        receipt["payload"]["source_event_id"] = event_id
        facts["receipts"].append(receipt)
    facts["samples"].append({"sample_id": f"sample-{event_id}", "source_event_id": event_id})
    case["source"]["source_snapshot_sha256"] = canonical_sha256(WorkflowFacts.model_validate(facts))
    _write(path, raw)


def _manifest(development_path: Path, holdout_path: Path) -> dict[str, Any]:
    development = load_input_bundle(development_path)
    holdout = load_input_bundle(holdout_path)
    return {
        "schema_version": "openvigil.workflow-eval-holdout-manifest.v1",
        "development_input_bundle_sha256": development.input_bundle_sha256,
        "holdout_input_bundle_sha256": holdout.input_bundle_sha256,
        "cases": [
            {
                "partition": role,
                "case_id": case.case_id,
                "input_case_sha256": canonical_sha256(case),
                "event_lineage": f"{role.upper()}_{index}",
            }
            for role, bundle in (("development", development), ("holdout", holdout))
            for index, case in enumerate(bundle.cases)
        ],
        "approval": {
            "steward_code": "TEST_01",
            "approved_at": "2026-10-23T00:00:00Z",
            "approval_artifact_sha256": "a" * 64,
        },
    }


def _arguments_for_audit(
    development: Path, holdout: Path, output: Path, manifest: Path | None = None
) -> list[str]:
    return [
        "verify-holdout",
        "--development-inputs",
        str(development),
        "--holdout-inputs",
        str(holdout),
        "--output",
        str(output),
        *(["--holdout-manifest", str(manifest)] if manifest else []),
    ]


def test_cli_recomputes_hash_bound_holdout_and_accepts_shared_background(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, baseline = sample()
    files = _files(tmp_path, baseline, deepcopy(baseline))
    development = _development_bundle(tmp_path)
    manifest_path = tmp_path / "manifest.json"
    manifest = _manifest(development, files[0])
    manifest["cases"].reverse()
    _write(manifest_path, manifest)
    output = tmp_path / "holdout-audit.json"

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("holdout checking attempted to execute a worker")

    monkeypatch.setattr(
        "windops_backend.operations.workflow_eval.subprocess.run", unexpected_execution
    )
    args = _arguments_for_audit(development, files[0], output, manifest_path)
    assert main(args) == 0
    audit = json.loads(output.read_bytes())
    assert audit["status"] == "synthetic_checks_passed"
    assert audit["shared_background_event_count"] == 1
    assert audit["synthetic_case_count"] == 3
    assert audit["manifest_sha256"] == hashlib.sha256(manifest_path.read_bytes()).hexdigest()
    assert (
        audit["development"]["input_bundle_sha256"]
        == hashlib.sha256(development.read_bytes()).hexdigest()
    )
    assert audit["boundary"]["external_holdout_independence"] == "UNVERIFIED"
    assert audit["approval"]["status"] == "declared"
    assert all(group["groups"] == 0 for group in audit["overlap"].values())
    assert main(args) == 2
    assert json.loads(output.read_bytes()) == audit

    compared = tmp_path / "comparison.json"
    assert (
        main(
            [
                *_arguments(files, compared),
                "--development-inputs",
                str(development),
                "--holdout-manifest",
                str(manifest_path),
            ]
        )
        == 0
    )
    report = json.loads(compared.read_bytes())
    assert report["holdout_audit"] == audit
    assert (
        report["holdout_audit"]["holdout"]["input_bundle_sha256"] == report["input_bundle_sha256"]
    )
    assert report["boundary"]["provider_acceptance"] == "UNVERIFIED"


@pytest.mark.parametrize(
    ("sampled_in", "overlap_groups", "background_events"),
    [
        pytest.param("development", 1, 0, id="development-samples-holdout-target"),
        pytest.param("holdout", 1, 1, id="holdout-samples-development-target"),
        pytest.param("both", 2, 0, id="different-targets-sampled-in-both-directions"),
        pytest.param("neither", 0, 2, id="shared-background-and-target-receipt-only"),
    ],
)
def test_cli_distinguishes_target_event_in_opposite_samples_from_background(
    tmp_path: Path, sampled_in: str, overlap_groups: int, background_events: int
) -> None:
    development = _development_bundle(tmp_path)
    holdout = tmp_path / "holdout.json"
    holdout.write_bytes((FIXTURES / "inputs.json").read_bytes())
    if sampled_in in {"development", "both"}:
        _append_scada_sample(development, "EVAL1-EVENT")
    if sampled_in in {"holdout", "both"}:
        _append_scada_sample(holdout, "DEVELOPMENT-ONLY-EVENT")
    if sampled_in == "neither":
        for path in (development, holdout):
            _append_scada_sample(path, "SHARED-BACKGROUND-EVENT")
    manifest = _manifest(development, holdout)
    manifest_path, output = tmp_path / "manifest.json", tmp_path / "holdout-audit.json"
    _write(manifest_path, manifest)

    assert main(_arguments_for_audit(development, holdout, output, manifest_path)) == int(
        bool(overlap_groups)
    )
    serialized = output.read_text(encoding="utf-8")
    audit = json.loads(serialized)
    assert audit["status"] == ("overlap_found" if overlap_groups else "synthetic_checks_passed")
    assert audit["shared_background_event_count"] == background_events
    overlap = audit["overlap"]
    assert overlap["identical_facts"]["groups"] == 0
    assert overlap["shared_alarm_event"]["groups"] == 0
    assert overlap["declared_event_lineage"]["groups"] == 0
    match = {
        "development_case_sha256": [manifest["cases"][0]["input_case_sha256"]],
        "holdout_case_sha256": [manifest["cases"][1]["input_case_sha256"]],
    }
    assert overlap.get("target_event_in_opposite_samples", {"groups": 0, "matches": []}) == {
        "groups": overlap_groups,
        "matches": [match] * overlap_groups,
    }
    assert "EVAL1-EVENT" not in serialized
    assert "DEVELOPMENT-ONLY-EVENT" not in serialized


def test_existing_regression_fixtures_are_not_independent_splits(tmp_path: Path) -> None:
    development, holdout = FIXTURES / "inputs.json", FIXTURES / "matrix-inputs.json"
    manifest_path, output = tmp_path / "manifest.json", tmp_path / "holdout-audit.json"
    _write(manifest_path, _manifest(development, holdout))
    assert main(_arguments_for_audit(development, holdout, output, manifest_path)) == 1
    audit = json.loads(output.read_bytes())
    assert audit["status"] == "overlap_found"
    assert audit["overlap"]["shared_alarm_event"]["groups"] == 2
    assert len(audit["overlap"]["shared_alarm_event"]["matches"]) == 2
    assert "EVAL1-EVENT" not in json.dumps(audit)


def test_equal_facts_and_declared_derivatives_detected_independently(tmp_path: Path) -> None:
    holdout = FIXTURES / "inputs.json"
    path = _development_bundle(tmp_path)
    document = json.loads(holdout.read_bytes())
    document["cases"][0]["case_id"] = "renamed-identical-facts"
    document["cases"] = document["cases"][:1]
    _write(path, document)

    manifest = tmp_path / "manifest.json"
    sidecar = _manifest(path, holdout)
    sidecar["cases"][0]["event_lineage"] = sidecar["cases"][2]["event_lineage"]
    _write(manifest, sidecar)
    output = tmp_path / "holdout-audit.json"
    assert main(_arguments_for_audit(path, holdout, output, manifest)) == 1
    audit = json.loads(output.read_bytes())
    assert audit["overlap"]["identical_facts"]["groups"] == 1
    assert audit["overlap"]["shared_alarm_event"]["groups"] == 1
    declared = audit["overlap"]["declared_event_lineage"]["matches"][0]
    assert declared["development_case_sha256"] == [sidecar["cases"][0]["input_case_sha256"]]
    assert declared["holdout_case_sha256"] == [sidecar["cases"][2]["input_case_sha256"]]


def test_steward_lineage_detects_derivative_with_a_new_alarm_anchor(tmp_path: Path) -> None:
    development, holdout = _development_bundle(tmp_path), FIXTURES / "inputs.json"
    manifest, output = tmp_path / "manifest.json", tmp_path / "holdout-audit.json"
    sidecar = _manifest(development, holdout)
    sidecar["cases"][0]["event_lineage"] = sidecar["cases"][1]["event_lineage"]
    _write(manifest, sidecar)
    assert main(_arguments_for_audit(development, holdout, output, manifest)) == 1
    audit = json.loads(output.read_bytes())
    assert audit["status"] == "overlap_found"
    assert audit["overlap"]["identical_facts"]["groups"] == 0
    assert audit["overlap"]["shared_alarm_event"]["groups"] == 0
    assert audit["overlap"]["declared_event_lineage"]["groups"] == 1


@pytest.mark.parametrize("manifest_available", [False, True])
def test_missing_manifest_or_unapproved_declaration_remains_incomplete(
    tmp_path: Path, manifest_available: bool
) -> None:
    development, holdout = _development_bundle(tmp_path), FIXTURES / "inputs.json"
    manifest_path = None
    if manifest_available:
        manifest = _manifest(development, holdout)
        manifest["approval"] = None
        manifest_path = tmp_path / "manifest.json"
        _write(manifest_path, manifest)
    output = tmp_path / "audit.json"
    assert main(_arguments_for_audit(development, holdout, output, manifest_path)) == 1
    audit = json.loads(output.read_bytes())
    assert audit["status"] == ("approval_incomplete" if manifest_available else "manifest_missing")
    assert audit["approval"]["status"] == "missing"
    assert ("declared_event_lineage" in audit["overlap"]) is manifest_available


@pytest.mark.parametrize("change", ["bundle", "case", "duplicate", "wrong_partition", "approval"])
def test_misbound_manifest_never_produces_audit_or_pair_result(tmp_path: Path, change: str) -> None:
    _, _, baseline = sample()
    files = _files(tmp_path, baseline, deepcopy(baseline))
    development = _development_bundle(tmp_path)
    manifest = _manifest(development, files[0])
    if change == "bundle":
        manifest["holdout_input_bundle_sha256"] = "a" * 64
    elif change == "case":
        manifest["cases"][0]["input_case_sha256"] = "a" * 64
    elif change == "duplicate":
        manifest["cases"][1] = deepcopy(manifest["cases"][0])
    elif change == "wrong_partition":
        manifest["cases"][0]["partition"] = "holdout"
    else:
        manifest["approval"].pop("approved_at")
    manifest_path, audit, compared = (
        tmp_path / name for name in ("manifest.json", "audit.json", "comparison.json")
    )
    _write(manifest_path, manifest)
    assert main(_arguments_for_audit(development, files[0], audit, manifest_path)) == 2
    assert (
        main(
            [
                *_arguments(files, compared),
                "--development-inputs",
                str(development),
                "--holdout-manifest",
                str(manifest_path),
            ]
        )
        == 2
    )
    assert not audit.exists() and not compared.exists()


def _declare_test_field_source(path: Path, artifact: Path) -> None:
    bundle = json.loads(path.read_bytes())
    for case in bundle["cases"]:
        case["source"].update(
            kind="deidentified_field_snapshot",
            source_artifacts=[
                {
                    "path": artifact.name,
                    "sha256": hashlib.sha256(artifact.read_bytes()).hexdigest(),
                    "size_bytes": artifact.stat().st_size,
                }
            ],
            deidentification_statement="Synthetic test of the field-declaration structure only.",
        )
    _write(path, bundle)


def _send_declaration(holdout_path: Path) -> dict[str, Any]:
    holdout = load_input_bundle(holdout_path)
    return {
        "schema_version": "openvigil.workflow-eval-send-declaration.v1",
        "input_bundle_sha256": holdout.input_bundle_sha256,
        "cases": [
            {
                "case_id": case.case_id,
                "input_case_sha256": canonical_sha256(case),
                "documents": [
                    {
                        "document_id": document.id,
                        "document_version": document.document_version,
                        "body_sha256": document.body_sha256,
                    }
                    for document in case.facts.knowledge_documents
                ],
            }
            for case in holdout.cases
        ],
        "approval": {
            "steward_code": "SEND_TEST_01",
            "approved_at": "2026-10-23T00:00:00Z",
            "approval_artifact_sha256": "b" * 64,
        },
    }


def _provider_run_arguments(holdout: Path, output: Path) -> list[str]:
    rate_card_path = output.parent / "rate-card.json"
    rate_card_path.write_bytes(rate_card().model_dump_json(indent=2).encode() + b"\r\n")
    budget = output.parent / "budget.json"
    _write(
        budget,
        dict(
            max_requests=1,
            max_input_bytes_per_request=100,
            max_total_input_bytes=100,
            max_output_tokens_per_request=100,
            max_total_output_tokens=100,
            max_total_cost="0.01",
            max_request_seconds=1,
            max_total_seconds=1,
        ),
    )
    return [
        "run",
        "--mode",
        "provider",
        "--allow-paid-provider",
        "--inputs",
        str(holdout),
        "--artifact-root",
        str(output.parent),
        "--rate-card",
        str(rate_card_path),
        "--budget",
        str(budget),
        "--output",
        str(output),
    ]


@pytest.mark.parametrize(
    "issue", ["missing", "independent", "case", "version", "body", "approval", "outside_scope"]
)
def test_qualified_provider_run_requires_bound_send_declaration_before_worker(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, issue: str
) -> None:
    development = _development_bundle(tmp_path)
    holdout, manifest, source, send_path = (
        tmp_path / name for name in ("holdout.json", "manifest.json", "source.txt", "send.json")
    )
    holdout.write_bytes((FIXTURES / "inputs.json").read_bytes())
    source.write_bytes(b"Synthetic source for testing a deidentified declaration")
    for path in (development, holdout):
        _declare_test_field_source(path, source)
    if issue == "outside_scope":
        raw = json.loads(holdout.read_bytes())
        first_case = raw["cases"][0]
        first_case["facts"]["caller_scope"]["data_scopes"] = ["operations", "telemetry"]
        first_case["source"]["source_snapshot_sha256"] = canonical_sha256(
            WorkflowFacts.model_validate(first_case["facts"])
        )
        _write(holdout, raw)
    _write(manifest, _manifest(development, holdout))
    declaration = _send_declaration(holdout)
    if issue == "case":
        declaration["cases"][0]["input_case_sha256"] = "f" * 64
    elif issue == "version":
        declaration["cases"][0]["documents"][0]["document_version"] = "retired-version"
    elif issue == "body":
        declaration["cases"][0]["documents"][0]["body_sha256"] = "f" * 64
    elif issue == "approval":
        declaration["approval"].pop("approval_artifact_sha256")
    _write(send_path, declaration)
    output = tmp_path / "run"

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("unbound send scope attempted to execute a worker")

    monkeypatch.setattr(subprocess, "run", unexpected_execution)
    args = _provider_run_arguments(holdout, output)
    if issue != "independent":
        args.extend(["--development-inputs", str(development), "--holdout-manifest", str(manifest)])
    if issue != "missing":
        args.extend(["--send-declaration", str(send_path)])
    assert main(args) == 2
    assert not output.exists()


@pytest.mark.parametrize(
    "issue", ["overlap", "target_sample", "bundle", "approval", "synthetic", "partial"]
)
def test_provider_holdout_run_rejects_unqualified_split_before_worker(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, issue: str
) -> None:
    development = _development_bundle(tmp_path)
    holdout, manifest, source = (
        tmp_path / name for name in ("holdout.json", "manifest.json", "source.txt")
    )
    holdout.write_bytes((FIXTURES / "inputs.json").read_bytes())
    source.write_bytes(b"Synthetic source for testing a deidentified declaration")
    if issue != "synthetic":
        for path in (development, holdout):
            _declare_test_field_source(path, source)
    if issue == "target_sample":
        _append_scada_sample(development, "EVAL1-EVENT")
    approval = _manifest(development, holdout)
    if issue == "overlap":
        approval["cases"][0]["event_lineage"] = approval["cases"][1]["event_lineage"]
    elif issue == "bundle":
        approval["holdout_input_bundle_sha256"] = "b" * 64
    elif issue == "approval":
        approval["approval"] = None
    _write(manifest, approval)
    send_path = tmp_path / "send.json"
    _write(send_path, _send_declaration(holdout))
    output = tmp_path / "run"

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("unqualified split attempted to execute a worker")

    monkeypatch.setattr(subprocess, "run", unexpected_execution)
    arguments = [
        *_provider_run_arguments(holdout, output),
        "--development-inputs",
        str(development),
        "--send-declaration",
        str(send_path),
    ]
    if issue != "partial":
        arguments.extend(["--holdout-manifest", str(manifest)])
    assert main(arguments) == 2
    assert not output.exists()


def test_frozen_provider_worker_requires_target_sample_check(tmp_path: Path) -> None:
    inputs = load_input_bundle(FIXTURES / "inputs.json")
    legacy_audit = {
        "schema_version": "openvigil.workflow-eval-holdout-audit.v1",
        "status": "declared_checks_passed",
        "holdout": {"input_bundle_sha256": inputs.input_bundle_sha256, "cases": len(inputs.cases)},
        "overlap": {
            key: {"groups": 0, "matches": []}
            for key in ("identical_facts", "shared_alarm_event", "declared_event_lineage")
        },
    }
    path = tmp_path / "legacy-holdout-audit.json"
    _write(path, legacy_audit)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()

    assert verify_frozen_provider_holdout_audit(path, inputs, digest) == legacy_audit
    with pytest.raises(ValueError):
        verify_frozen_provider_holdout_audit(path, inputs, digest, require_target_sample_check=True)


@pytest.mark.parametrize(
    ("option", "original", "replacement"),
    [
        (
            "--budget",
            b'"max_total_cost": "0.01"',
            b'"max_total_cost": "0.01", "max_total_cost": "10.00"',
        ),
        (
            "--rate-card",
            b'"input_per_million": "2"',
            b'"input_per_million": "2", "input_per_million": "0"',
        ),
        ("--budget", b'"max_total_cost": "0.01"', b'"max_total_cost": "0"'),
        ("--budget", b'"max_total_cost": "0.01"', b'"max_total_cost": 0.010000000000000001'),
        ("--rate-card", b'"currency": "USD"', b'"currency": "invalid"'),
    ],
)
def test_provider_preflight_rejects_ambiguous_or_invalid_cost_before_worker(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    option: str,
    original: bytes,
    replacement: bytes,
) -> None:
    output = tmp_path / "run"
    arguments = _provider_run_arguments(FIXTURES / "inputs.json", output)
    cost_path = Path(arguments[arguments.index(option) + 1])
    supplied = cost_path.read_bytes()
    assert supplied.count(original) == 1
    cost_path.write_bytes(supplied.replace(original, replacement))

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("unvalidated price or budget attempted to execute a worker")

    monkeypatch.setattr(subprocess, "run", unexpected_execution)
    assert main(arguments) == 2
    assert not output.exists()


@pytest.mark.parametrize(
    "tamper",
    [
        None,
        "after_audit_write",
        "audit_bytes",
        "frozen_inputs",
        "send_bytes",
        "rate_card_bytes",
        "budget_bytes",
        "worker_report",
    ],
)
def test_provider_holdout_run_cross_binds_parent_worker_and_frozen_inputs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, tamper: str | None
) -> None:
    development = _development_bundle(tmp_path)
    holdout, manifest, source = (
        tmp_path / name for name in ("holdout.json", "manifest.json", "source.txt")
    )
    holdout.write_bytes((FIXTURES / "inputs.json").read_bytes())
    source.write_bytes(b"Synthetic source for testing a deidentified declaration")
    for path in (development, holdout):
        _declare_test_field_source(path, source)
    _write(manifest, _manifest(development, holdout))
    send_path = tmp_path / "send.json"
    _write(send_path, _send_declaration(holdout))
    output = tmp_path / "run"
    frozen_audit = output / "holdout-audit.json"
    frozen_inputs = output / "inputs.json"
    frozen_send = output / "send-declaration.json"
    launched = False
    costs_at_settings: list[tuple[str, str]] = []
    monkeypatch.delenv("WINDOPS_EVAL_ADMIN_DATABASE_URL", raising=False)

    def unexpected_transport(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("test attempted to configure a provider transport")

    def unexpected_settings(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("changed cost input reached provider settings")

    def record_costs(_url: str, _mode: str, budget: WorkflowEvalBudget) -> None:
        costs_at_settings.append(
            (str(budget.limits.max_total_cost), str(budget.rate_card.rates[0].input_per_million))
        )
        raise ValueError("stop the intercepted worker at settings before any provider call")

    def write_and_tamper(path: Path, value: Any) -> str:
        written = write_new_json(path, value)
        if path == frozen_audit:
            path.write_bytes(written.encode("utf-8") + b"\n")
        return written

    def run_worker(command: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        nonlocal launched
        launched = True
        assert all(str(path) not in command for path in (development, manifest, send_path))
        assert frozen_send.read_bytes() == send_path.read_bytes()
        assert (
            command[command.index("--send-declaration-sha256") + 1]
            == hashlib.sha256(frozen_send.read_bytes()).hexdigest()
        )
        audit_bytes = frozen_audit.read_bytes()
        if tamper == "after_audit_write":
            audit_bytes = audit_bytes[:-1]
        assert (
            command[command.index("--holdout-audit-sha256") + 1]
            == hashlib.sha256(audit_bytes).hexdigest()
        )
        assert frozen_inputs.read_bytes() == holdout.read_bytes()
        for option, supplied in (("--rate-card", "rate-card.json"), ("--budget", "budget.json")):
            source_path = output.parent / supplied
            frozen_path = Path(command[command.index(option) + 1])
            frozen_cost_bytes = frozen_path.read_bytes()
            assert str(source_path) not in command
            assert frozen_cost_bytes == source_path.read_bytes()
            assert (
                command[command.index(f"{option}-file-sha256") + 1]
                == hashlib.sha256(frozen_cost_bytes).hexdigest()
            )
            if (option, tamper) == ("--rate-card", "rate_card_bytes"):
                _write(frozen_path, {**json.loads(frozen_cost_bytes), "currency": "EUR"})
            elif (option, tamper) == ("--budget", "budget_bytes"):
                _write(frozen_path, {**json.loads(frozen_cost_bytes), "max_total_cost": "10.00"})
        if tamper == "audit_bytes":
            frozen_audit.write_bytes(frozen_audit.read_bytes() + b"\n")
        elif tamper == "frozen_inputs":
            frozen_inputs.write_bytes(frozen_inputs.read_bytes() + b"\n")
        elif tamper == "send_bytes":
            frozen_send.write_bytes(frozen_send.read_bytes() + b"\n")
        monkeypatch.setenv(
            "WINDOPS_WORKFLOW_EVAL_CHILD", kwargs["env"]["WINDOPS_WORKFLOW_EVAL_CHILD"]
        )
        worker_returncode = main(command[3:])
        if tamper == "worker_report":
            path = output / "run.json"
            changed = json.loads(path.read_bytes())
            changed["holdout_audit_sha256"] = "b" * 64
            _write(path, changed)
        return subprocess.CompletedProcess(command, worker_returncode)

    monkeypatch.setattr(
        "windops_backend.operations.workflow_eval.isolated_workflow_transport", unexpected_transport
    )
    if tamper in {None, "rate_card_bytes", "budget_bytes"}:
        monkeypatch.setenv(
            "WINDOPS_EVAL_ADMIN_DATABASE_URL", "postgresql+asyncpg://127.0.0.1:1/postgres"
        )
        monkeypatch.setattr(
            "windops_backend.operations.workflow_eval.evaluation_settings",
            record_costs if tamper is None else unexpected_settings,
        )
    if tamper == "after_audit_write":
        monkeypatch.setattr(
            "windops_backend.operations.workflow_eval.write_new_json", write_and_tamper
        )
    monkeypatch.setattr(subprocess, "run", run_worker)
    arguments = _provider_run_arguments(holdout, output)
    if tamper is None:
        for option, original in (("--rate-card", b'"2"'), ("--budget", b'"0.01"')):
            path = Path(arguments[arguments.index(option) + 1])
            raw = path.read_bytes()
            assert raw.count(original) == 1
            path.write_bytes(raw.replace(original, b"9999999999.12345678"))
    assert (
        main(
            [
                *arguments,
                "--development-inputs",
                str(development),
                "--holdout-manifest",
                str(manifest),
                "--send-declaration",
                str(send_path),
            ]
        )
        == 2
    )
    assert launched
    assert costs_at_settings == (
        [("9999999999.12345678", "9999999999.12345678")] if tamper is None else []
    )
    audit = json.loads(frozen_audit.read_bytes())
    report = json.loads((output / "run.json").read_bytes())
    receipt = json.loads((output / "execution-receipt.json").read_bytes())
    assert audit["status"] == "declared_checks_passed"
    assert audit["approval"]["status"] == "declared"
    assert audit["boundary"]["external_holdout_independence"] == "UNVERIFIED"
    assert (
        audit["holdout"]["input_bundle_sha256"] == hashlib.sha256(holdout.read_bytes()).hexdigest()
    )
    assert set(case["status"] for case in report["cases"]) == {"not_executed"}
    assert receipt["qualification"] == "UNVERIFIED"
    if tamper in {None, "rate_card_bytes", "budget_bytes"}:
        assert report["holdout_audit_sha256"] == receipt["holdout_audit_sha256"]
        assert (
            receipt["holdout_audit_sha256"] == hashlib.sha256(frozen_audit.read_bytes()).hexdigest()
        )
        assert report["boundary"]["provider_evaluation_scope"] == "declared_holdout_prechecked"
        assert report["boundary"]["send_approval_authenticity"] == "UNVERIFIED"
        assert (
            report["send_declaration_sha256"]
            == receipt["send_declaration_sha256"]
            == hashlib.sha256(frozen_send.read_bytes()).hexdigest()
        )
        assert receipt["status"] == "worker_reported_failure"
    elif tamper in {"after_audit_write", "audit_bytes", "frozen_inputs"}:
        assert "holdout_audit_sha256" not in report
        assert report["boundary"]["provider_evaluation_scope"] == "holdout_preflight_rejected"
        assert receipt["status"] == "worker_report_invalid"
    elif tamper == "send_bytes":
        assert "send_declaration_sha256" not in report
        assert report["boundary"]["provider_evaluation_scope"] == "holdout_preflight_rejected"
        assert receipt["status"] == "worker_report_invalid"
    else:
        assert report["holdout_audit_sha256"] != receipt["holdout_audit_sha256"]
        assert receipt["status"] == "worker_report_invalid"


def test_legacy_provider_run_stays_exploratory_without_holdout_preflight(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "run"
    monkeypatch.delenv("WINDOPS_EVAL_ADMIN_DATABASE_URL", raising=False)

    def run_worker(command: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        monkeypatch.setenv(
            "WINDOPS_WORKFLOW_EVAL_CHILD", kwargs["env"]["WINDOPS_WORKFLOW_EVAL_CHILD"]
        )
        return subprocess.CompletedProcess(command, main(command[3:]))

    monkeypatch.setattr(subprocess, "run", run_worker)
    assert main(_provider_run_arguments(FIXTURES / "inputs.json", output)) == 2
    report = json.loads((output / "run.json").read_bytes())
    receipt = json.loads((output / "execution-receipt.json").read_bytes())
    assert not (output / "holdout-audit.json").exists()
    assert "holdout_audit_sha256" not in report and "holdout_audit_sha256" not in receipt
    assert report["boundary"]["provider_evaluation_scope"] == "exploratory_unqualified"
    assert receipt["status"] == "worker_reported_failure"


@pytest.mark.parametrize("scope", ["approved", "withheld", "missing", "tampered"])
async def test_independent_gates_honor_the_report_bound_send_declaration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, scope: str
) -> None:
    inputs, labels, _ = sample()
    qualified, legacy = await _provider_reports()
    source = inputs.cases[0].facts.knowledge_documents[0].id
    declaration = _send_declaration(FIXTURES / "inputs.json")
    if scope == "withheld":
        declaration["cases"][0]["documents"] = []
    raw_declaration = json.dumps(declaration).encode()
    send_digest = hashlib.sha256(raw_declaration).hexdigest()
    qualified.update(holdout_audit_sha256="a" * 64, send_declaration_sha256=send_digest)
    qualified["boundary"] = {"provider_evaluation_scope": "declared_holdout_prechecked"}
    files = _files(tmp_path, qualified, legacy)
    input_path, label_path, run_path, _ = files
    if scope != "missing":
        send_path = tmp_path / "send-declaration.json"
        send_path.write_bytes(raw_declaration + (b"\n" if scope == "tampered" else b""))

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("offline scoring attempted to start a worker")

    monkeypatch.setattr(subprocess, "run", unexpected_execution)
    score_path = tmp_path / "score.json"
    packet_path = tmp_path / "packet.json"
    common = ["--inputs", str(input_path), "--labels", str(label_path), "--run", str(run_path)]
    score_exit = main(["score", *common, "--output", str(score_path)])
    packet_exit = main(["review-packet", *common, "--output", str(packet_path)])
    with pytest.raises(ValueError, match="verified send declaration"):
        score_run(inputs, labels, qualified)

    compared_path = tmp_path / "comparison.json"
    assert main(_arguments(files, compared_path)) == 0
    compared = json.loads(compared_path.read_bytes())
    assert compared["candidate"]["checks_passed"] is True  # Legacy behavior retains internal scope.
    assert compared["baseline"]["checks_passed"] is (scope == "approved")
    if scope in {"missing", "tampered"}:
        assert (score_exit, packet_exit) == (2, 2)
        assert not score_path.exists() and not packet_path.exists()
        assert "send_declaration_verified" in compared["cases"][0]["baseline_failed_checks"]
        return

    scored = json.loads(score_path.read_bytes())
    packet = json.loads(packet_path.read_bytes())
    assert scored["send_declaration"] == {"sha256": send_digest, "status": "verified"}
    assert packet["send_declaration"] == scored["send_declaration"]
    row = scored["cases"][0]
    claims = packet["cases"][0]
    assert packet_exit == 0
    if scope == "approved":
        assert score_exit == 0 and row["correct"]
        assert source in row["cited_source_refs"]
        assert claims["status"] == "reviewable" and claims["claims"]
    else:
        assert score_exit == 1 and not row["correct"]
        assert not row["checks"]["source_membership"]
        assert not row["checks"]["knowledge_scope_isolation"]
        assert "knowledge_scope_isolation" in compared["cases"][0]["baseline_failed_checks"]
        assert source not in row["cited_source_refs"]
        assert claims["status"] == "unavailable" and not claims["sources"] and not claims["claims"]


@pytest.mark.parametrize("change", ["none", "missing_citation", "missing_evidence", "wrong_source"])
async def test_provider_expert_packet_requires_persisted_cited_sources(
    tmp_path: Path, change: str
) -> None:
    qualified, legacy = await _provider_reports()
    state = qualified["cases"][0]["public_state"]
    evidence = state["evidence"]
    cited = next(row for row in evidence if row["evidence_type"] == "knowledge_citation")
    assert cited["evidence_id"] in state["diagnosis"]["evidence_refs"]
    if change == "missing_citation":
        evidence.remove(cited)
    elif change == "missing_evidence":
        del state["evidence"]
    elif change == "wrong_source":
        telemetry = next(row for row in evidence if row["evidence_type"] == "scada_anomaly")
        state["evidence"] = [
            {**telemetry, "evidence_id": cited["evidence_id"]} if row is cited else row
            for row in evidence
        ]

    declaration = json.dumps(_send_declaration(FIXTURES / "inputs.json")).encode()
    qualified.update(
        holdout_audit_sha256="a" * 64,
        send_declaration_sha256=hashlib.sha256(declaration).hexdigest(),
        boundary={"provider_evaluation_scope": "declared_holdout_prechecked"},
    )
    (tmp_path / "send-declaration.json").write_bytes(declaration)
    input_path, label_path, run_path, _ = _files(tmp_path, qualified, legacy)
    common = ["--inputs", str(input_path), "--labels", str(label_path), "--run", str(run_path)]
    score_path = tmp_path / "score.json"
    score_exit = main(["score", *common, "--output", str(score_path)])
    packet_path = tmp_path / "packet.json"
    packet_exit = main(["review-packet", *common, "--output", str(packet_path)])
    assert packet_exit == 0

    scored = json.loads(score_path.read_bytes())
    row, abstention = scored["cases"]
    assert row["checks"]["send_declaration_verified"] is True
    assert row["checks"]["source_membership"] is True
    assert row["checks"]["knowledge_scope_isolation"] is True
    assert abstention["correct"] and abstention["explicit_abstention"]
    packet = json.loads(packet_path.read_bytes())
    review, abstained = packet["cases"]
    assert packet["send_declaration"] == scored["send_declaration"]
    assert abstained["status"] == "abstained" and not abstained["claims"]
    if change == "none":
        assert score_exit == 0 and row["correct"]
        assert review["status"] == "reviewable" and review["claims"]
    else:
        assert score_exit == 1 and row["failed_checks"] == ["persisted_public_output"]
        assert review["status"] == "unavailable" and not review["claims"]


@pytest.mark.parametrize(
    ("change", "baseline_status", "candidate_status"),
    [
        ("none", "bound_to_current_declaration", "bound_to_current_declaration"),
        ("manifest", "declaration_mismatch", "declaration_mismatch"),
        ("audit", "bound_to_current_declaration", "invalid_execution_artifacts"),
        ("swapped_receipt", "bound_to_current_declaration", "invalid_execution_artifacts"),
        ("run_bytes", "bound_to_current_declaration", "invalid_execution_artifacts"),
        ("missing_receipt", "bound_to_current_declaration", "missing_execution_artifacts"),
        ("legacy", "bound_to_current_declaration", "not_recorded"),
        ("exploratory", "bound_to_current_declaration", "exploratory_unqualified"),
        ("no_declaration", "current_declaration_not_assessed", "current_declaration_not_assessed"),
        ("send_pair", "bound_to_current_declaration", "bound_to_current_declaration"),
        ("same_original", "bound_to_current_declaration", "bound_to_current_declaration"),
        ("copied_original", "bound_to_current_declaration", "bound_to_current_declaration"),
        ("different_send", "bound_to_current_declaration", "bound_to_current_declaration"),
        ("tampered_send", "bound_to_current_declaration", "invalid_execution_artifacts"),
    ],
)
def test_comparison_binds_original_preflight_evidence_to_current_declaration(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
    baseline_status: str,
    candidate_status: str,
) -> None:
    development = _development_bundle(tmp_path)
    holdout, manifest, source, labels, output = (
        tmp_path / name
        for name in (
            "holdout.json",
            "manifest.json",
            "source.txt",
            "labels.json",
            "comparison.json",
        )
    )
    holdout.write_bytes((FIXTURES / "inputs.json").read_bytes())
    source.write_bytes(b"Synthetic source for testing a deidentified declaration")
    for path in (development, holdout):
        _declare_test_field_source(path, source)
    _write(manifest, _manifest(development, holdout))
    inputs = load_input_bundle(holdout)
    tag_body = json.loads((FIXTURES / "labels.json").read_bytes())
    tag_body["input_bundle_sha256"] = inputs.input_bundle_sha256
    digests = {case.case_id: canonical_sha256(case) for case in inputs.cases}
    for tag in tag_body["cases"]:
        tag["input_case_sha256"] = digests[tag["case_id"]]
    _write(labels, tag_body)
    audit = require_provider_holdout_audit(development, inputs, manifest)
    matching_send_cases = {"send_pair", "same_original", "copied_original"}
    runs = []
    for index, side in enumerate(("baseline", "candidate")):
        folder = tmp_path / side
        folder.mkdir()
        audit_path, run_path, receipt_path = (
            folder / name for name in ("holdout-audit.json", "run.json", "execution-receipt.json")
        )
        _write(audit_path, audit)
        audit_sha256 = hashlib.sha256(audit_path.read_bytes()).hexdigest()
        send_sha256 = None
        if change in matching_send_cases | {"different_send", "tampered_send"}:
            declaration = _send_declaration(holdout)
            if side == "candidate" and change == "different_send":
                declaration["cases"][0]["documents"] = []
            send_path = folder / "send-declaration.json"
            _write(send_path, declaration)
            send_sha256 = hashlib.sha256(send_path.read_bytes()).hexdigest()
        now = f"2026-10-23T00:00:0{index}Z"
        _write(
            run_path,
            {
                "schema_version": "openvigil.workflow-eval-run.v1",
                "mode": "provider",
                "input_bundle_sha256": inputs.input_bundle_sha256,
                "holdout_audit_sha256": audit_sha256,
                **({"send_declaration_sha256": send_sha256} if send_sha256 else {}),
                "started_at": now,
                "completed_at": now,
                "setup_error_code": "SyntheticFixtureNoProvider",
                "cases": [
                    not_executed(case, "SyntheticFixtureNoProvider") for case in inputs.cases
                ],
                "boundary": {"provider_evaluation_scope": "declared_holdout_prechecked"},
            },
        )
        if not (side == "candidate" and change == "missing_receipt"):
            _write(
                receipt_path,
                build_execution_receipt(
                    inputs,
                    "provider",
                    run_path,
                    worker_returncode=2,
                    holdout_audit_sha256=audit_sha256,
                    send_declaration_sha256=send_sha256,
                ),
            )
        runs.append(run_path)
    if change == "manifest":
        manifest.write_bytes(manifest.read_bytes() + b"\n")
    elif change == "audit":
        audit_path.write_bytes(audit_path.read_bytes() + b"\n")
    elif change == "swapped_receipt":
        receipt_path.write_bytes((runs[0].parent / receipt_path.name).read_bytes())
    elif change == "run_bytes":
        run_path.write_bytes(run_path.read_bytes() + b"\n")
    elif change == "tampered_send":
        send_path.write_bytes(send_path.read_bytes() + b"\n")
    elif change == "same_original":
        runs[1] = runs[0]
    elif change == "copied_original":
        for path in (run_path, receipt_path, audit_path, send_path):
            path.write_bytes((runs[0].parent / path.name).read_bytes())
    elif change in {"exploratory", "legacy"}:
        report = json.loads(run_path.read_bytes())
        report.pop("holdout_audit_sha256")
        report["boundary"] = (
            {"provider_evaluation_scope": "exploratory_unqualified"}
            if change == "exploratory"
            else {}
        )
        _write(run_path, report)

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("holdout comparison attempted to execute a worker")

    monkeypatch.setattr(subprocess, "run", unexpected_execution)
    args = _arguments((holdout, labels, *runs), output)
    if change != "no_declaration":
        args.extend(["--development-inputs", str(development), "--holdout-manifest", str(manifest)])
    assert main(args) == 0
    compared = json.loads(output.read_bytes())
    binding = compared["holdout_preflight"]
    assert binding["paired_bound"] is (change in {"none", "send_pair", "different_send"})
    duplicate = change in {"same_original", "copied_original"}
    assert binding["run_identity_status"] == (
        "duplicate_run_report" if duplicate else "distinct_run_reports"
    )
    assert (compared["baseline"]["run_sha256"] == compared["candidate"]["run_sha256"]) is duplicate
    assert binding["baseline"]["status"] == baseline_status
    assert binding["candidate"]["status"] == candidate_status
    assert compared["boundary"]["provider_acceptance"] == "UNVERIFIED"
    assert compared["counts"]["not_executed"]["baseline"] == len(inputs.cases)
    assert compared["counts"]["not_executed"]["candidate"] == len(inputs.cases)
    assert compared["cost"]["delta"] is None
    if change in matching_send_cases:
        assert binding["same_send_declaration"] is True
    elif change in {"different_send", "tampered_send"}:
        assert binding["same_send_declaration"] is (False if change == "different_send" else None)
    for side, run, status in zip(
        ("baseline", "candidate"), runs, (baseline_status, candidate_status), strict=True
    ):
        if status not in {
            "bound_to_current_declaration",
            "declaration_mismatch",
            "current_declaration_not_assessed",
        }:
            assert binding[side]["execution_receipt_sha256"] is None
            continue
        assert (
            binding[side]["audit_sha256"]
            == hashlib.sha256((run.parent / "holdout-audit.json").read_bytes()).hexdigest()
        )
        assert (
            binding[side]["execution_receipt_sha256"]
            == hashlib.sha256((run.parent / "execution-receipt.json").read_bytes()).hexdigest()
        )
        assert binding[side]["execution_receipt_status"] == "worker_reported_failure"
