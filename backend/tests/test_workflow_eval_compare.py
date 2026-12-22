"""Synthetic paired report verification without model or database execution."""

import hashlib
import json
from copy import deepcopy
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from tests.test_workflow_eval_scoring import FIXTURES, budget_snapshot, sample

from windops_backend.agents.knowledge_context import knowledge_prompt_context
from windops_backend.operations.workflow_eval import main
from windops_backend.operations.workflow_eval_compare import compare_workflow_files


def _files(
    folder: Path, baseline: dict[str, Any], candidate: dict[str, Any]
) -> tuple[Path, Path, Path, Path]:
    baseline_path = folder / "baseline.json"
    candidate_path = folder / "candidate.json"
    baseline_path.write_text(json.dumps(baseline), encoding="utf-8")
    candidate_path.write_text(json.dumps(candidate, indent=2), encoding="utf-8")
    return FIXTURES / "inputs.json", FIXTURES / "labels.json", baseline_path, candidate_path


def _arguments(files: tuple[Path, Path, Path, Path], output: Path) -> list[str]:
    names = ("--inputs", "--labels", "--baseline-run", "--candidate-run")
    return [
        "compare",
        *(value for name, path in zip(names, files, strict=True) for value in (name, str(path))),
        "--output",
        str(output),
    ]


def test_cli_pairs_exact_artifacts_and_keeps_unexecuted_in_denominators(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    inputs, _, baseline = sample()
    candidate = deepcopy(baseline)
    candidate["cases"][0]["latency_ms"] = 42
    candidate["cases"][1].update(
        status="not_executed",
        error_code="TimeoutError",
        executions=[],
        provider_calls=[],
        latency_ms=0,
    )
    candidate["cases"].reverse()
    files = _files(tmp_path, baseline, candidate)
    output = tmp_path / "comparison.json"

    def unexpected_execution(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("paired comparison attempted to execute a worker")

    monkeypatch.setattr(
        "windops_backend.operations.workflow_eval.subprocess.run", unexpected_execution
    )
    assert main(_arguments(files, output)) == 0
    compared = json.loads(output.read_bytes())
    assert compared["input_bundle_sha256"] == inputs.input_bundle_sha256
    assert compared["labels_file_sha256"] == hashlib.sha256(files[1].read_bytes()).hexdigest()
    assert compared["baseline"]["run_sha256"] == hashlib.sha256(files[2].read_bytes()).hexdigest()
    assert compared["candidate"]["run_sha256"] == hashlib.sha256(files[3].read_bytes()).hexdigest()
    assert compared["counts"]["checks_passed"] == {
        "baseline": 2,
        "candidate": 1,
        "denominator": 2,
        "delta": -1,
    }
    assert compared["counts"]["correct_refusals"]["denominator"] == 1
    assert compared["counts"]["observed_timeouts"]["candidate"] == 1
    assert compared["counts"]["not_executed"]["candidate"] == 1
    latency = compared["case_latency"]
    assert (latency["cases"], latency["baseline_observed"], latency["paired_samples"]) == (2, 2, 1)
    assert latency["candidate"]["p95_ms"] == 42
    assert latency["delta"]["p95_ms"] == 22
    assert compared["node_latency"]["diagnosis"]["paired_samples"] == 1
    assert compared["cases"][1]["candidate_timeout"]
    assert (
        compared["cases"][1]["baseline_case_sha256"]
        != compared["cases"][1]["candidate_case_sha256"]
    )
    assert "expected_stop" in compared["cases"][1]["candidate_failed_checks"]
    assert compared["cost"]["reason"] == "software_no_provider_cost"
    assert compared["grouping"] == {
        "by_dimension": {},
        "metadata_sha256": None,
        "status": "ungrouped",
    }
    assert compared["boundary"]["expert_acceptance"] == "UNVERIFIED"
    assert main(_arguments(files, output)) == 2
    assert json.loads(output.read_bytes()) == compared


@pytest.mark.parametrize(
    "change", ["mode", "bundle", "duplicate", "case", "source", "labels", "json"]
)
def test_cli_rejects_unpaired_or_ambiguous_inputs(tmp_path: Path, change: str) -> None:
    _, _, baseline = sample()
    candidate = deepcopy(baseline)
    if change == "mode":
        candidate["mode"] = "unsupported"
    elif change == "bundle":
        candidate["input_bundle_sha256"] = "f" * 64
    elif change == "duplicate":
        candidate["cases"][1] = deepcopy(candidate["cases"][0])
    elif change == "case":
        candidate["cases"][0]["input_sha256"] = "f" * 64
    elif change == "source":
        candidate["cases"][0]["source_snapshot_sha256"] = "f" * 64
    files = _files(tmp_path, baseline, candidate)
    if change == "labels":
        replacement = tmp_path / "labels.json"
        tags = json.loads(files[1].read_bytes())
        tags["cases"][0]["input_case_sha256"] = "f" * 64
        replacement.write_text(json.dumps(tags), encoding="utf-8")
        files = (files[0], replacement, files[2], files[3])
    elif change == "json":
        files[3].write_text('{"mode":"software", "mode":"software"}', encoding="utf-8")
    output = tmp_path / "comparison.json"
    assert main(_arguments(files, output)) == 2
    assert not output.exists()


def _group_manifest(run: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema_version": "openvigil.workflow-eval-cohort.v1",
        "input_bundle_sha256": run["input_bundle_sha256"],
        "cases": [
            {
                "case_id": row["case_id"],
                "input_case_sha256": row["input_sha256"],
                "site": f"SITE_{index}",
                "model": "MODEL_1",
                "risk": f"RISK_{index}",
            }
            for index, row in enumerate(run["cases"], start=1)
        ],
    }


def test_cli_reuses_paired_metrics_for_opaque_groups(tmp_path: Path) -> None:
    _, _, baseline = sample()
    candidate = deepcopy(baseline)
    candidate["cases"][1].update(status="not_executed", executions=[], latency_ms=0)
    candidate["cases"].reverse()
    files = _files(tmp_path, baseline, candidate)
    output, metadata = tmp_path / "comparison.json", tmp_path / "cohort.json"
    manifest = _group_manifest(baseline)
    manifest["cases"].reverse()
    metadata.write_text(json.dumps(manifest), encoding="utf-8")
    assert main([*_arguments(files, output), "--cohort-metadata", str(metadata)]) == 0
    compared = json.loads(output.read_bytes())
    grouping = compared["grouping"]
    assert grouping["status"] == "declared_metadata"
    assert grouping["metadata_sha256"] == hashlib.sha256(metadata.read_bytes()).hexdigest()
    groups = grouping["by_dimension"]
    assert set(groups) == {"site", "model", "risk"}
    assert [row["group"] for row in groups["site"]] == ["SITE_1", "SITE_2"]
    assert groups["model"][0]["counts"] == compared["counts"]
    risk_group = groups["risk"][1]
    assert risk_group["group"] == "RISK_2"
    assert risk_group["counts"]["correct_refusals"] == {
        "baseline": 1,
        "candidate": 0,
        "delta": -1,
        "denominator": 1,
    }
    assert risk_group["counts"]["not_executed"]["candidate"] == 1
    assert risk_group["case_latency"]["paired_samples"] == 0
    assert risk_group["node_latency"]["diagnosis"]["paired_samples"] == 0


@pytest.mark.parametrize(
    ("error_codes", "timed_out"),
    [
        pytest.param(
            {"error_code": "RuntimeError", "audit_error_code": "TimeoutError"},
            True,
            id="audit-timeout",
        ),
        pytest.param({"cleanup_error_code": "TimeoutError"}, True, id="cleanup-timeout"),
        pytest.param(
            {
                "error_code": "TimeoutError",
                "audit_error_code": "TimeoutError",
                "cleanup_error_code": "TimeoutError",
            },
            True,
            id="multiple-timeouts-in-one-case",
        ),
        pytest.param(
            {"error_code": "RuntimeError", "cleanup_error_code": "OSError"},
            False,
            id="non-timeout-failure",
        ),
    ],
)
def test_cli_counts_audit_and_cleanup_timeouts_once_per_case(
    tmp_path: Path, error_codes: dict[str, str], timed_out: bool
) -> None:
    _, _, baseline = sample()
    candidate = deepcopy(baseline)
    failed = candidate["cases"][0]
    failed.update(status="failed", **error_codes)
    if "audit_error_code" in error_codes:
        failed.update(public_state={}, executions=[])
    if "cleanup_error_code" in error_codes:
        failed["database"] = {"cleanup_passed": False}
    files = _files(tmp_path, baseline, candidate)
    output, metadata = tmp_path / "comparison.json", tmp_path / "cohort.json"
    metadata.write_text(json.dumps(_group_manifest(baseline)), encoding="utf-8")

    assert main([*_arguments(files, output), "--cohort-metadata", str(metadata)]) == 0
    compared = json.loads(output.read_bytes())
    assert compared["cases"][0]["candidate_timeout"] is timed_out
    assert compared["cases"][1]["candidate_timeout"] is False
    expected = {"baseline": 0, "candidate": int(timed_out), "delta": int(timed_out)}
    assert compared["counts"]["observed_timeouts"] == {**expected, "denominator": 2}
    groups = compared["grouping"]["by_dimension"]
    for dimension in ("site", "model", "risk"):
        matching = next(
            group for group in groups[dimension] if failed["case_id"] in group["case_ids"]
        )
        assert matching["counts"]["observed_timeouts"] == {
            **expected,
            "denominator": 2 if dimension == "model" else 1,
        }


@pytest.mark.parametrize("change", ["bundle", "duplicate", "missing", "case", "code", "extra"])
def test_cli_rejects_unbound_or_nonopaque_group_metadata(tmp_path: Path, change: str) -> None:
    _, _, baseline = sample()
    files = _files(tmp_path, baseline, deepcopy(baseline))
    output, metadata = tmp_path / "comparison.json", tmp_path / "cohort.json"
    manifest = _group_manifest(baseline)
    if change == "bundle":
        manifest["input_bundle_sha256"] = "a" * 64
    elif change == "duplicate":
        manifest["cases"][1] = deepcopy(manifest["cases"][0])
    elif change == "missing":
        manifest["cases"].pop()
    elif change == "case":
        manifest["cases"][0]["input_case_sha256"] = "a" * 64
    elif change == "code":
        manifest["cases"][0]["site"] = "private field site"
    else:
        manifest["cases"][0]["split"] = "HOLDOUT"
    metadata.write_text(json.dumps(manifest), encoding="utf-8")
    assert main([*_arguments(files, output), "--cohort-metadata", str(metadata)]) == 2
    assert not output.exists()


async def _provider_reports() -> tuple[dict[str, Any], dict[str, Any]]:
    inputs, _, baseline = sample()
    baseline["mode"] = "provider"
    state = baseline["cases"][0]["public_state"]
    context = {
        "analysis_profile": inputs.cases[0].facts.mission_request.analysis_profile.model_dump(
            mode="json"
        ),
        **knowledge_prompt_context(state["evidence"]),
    }
    baseline["cases"][0]["provider_calls"] = [
        {
            "schema": name,
            "public_context": context,
            "public_output": value,
            "output_status": "validated_schema",
            "finish_reason": "stop",
        }
        for name, value in (
            ("PublicDiagnosis", state["diagnosis"]),
            ("AlternativeBundle", {"alternatives": state["alternatives"]}),
            ("ReviewBundle", {"reviews": state["reviews"], "target": state["review_target"]}),
        )
    ]
    baseline["budget"] = await budget_snapshot()
    candidate = deepcopy(baseline)
    candidate["budget"]["rate_card_sha256"] = "a" * 64
    for key in ("known_cost_subtotal", "cost_exposure", "total_cost"):
        candidate["budget"][key] = str(2 * Decimal(candidate["budget"][key]))
    for receipt in candidate["budget"]["receipts"]:
        receipt["cost"] = str(2 * Decimal(receipt["cost"]))
    return baseline, candidate


async def test_mixed_modes_report_descriptive_comparison_without_cost_delta(tmp_path: Path) -> None:
    _, _, software = sample()
    provider, _ = await _provider_reports()
    compared = compare_workflow_files(*_files(tmp_path, software, provider))
    assert compared["mode"] == "mixed"
    assert compared["baseline"]["mode"] == "software"
    assert compared["candidate"]["mode"] == "provider"
    assert compared["baseline"]["checks_passed"]
    assert compared["candidate"]["checks_passed"]
    assert compared["boundary"]["comparison_policy"] == "descriptive_no_pre_registered_thresholds"
    assert compared["boundary"]["provider_acceptance"] == "UNVERIFIED"
    assert compared["cost"]["reason"] == "mixed_execution_modes"
    assert compared["cost"]["comparable"] is False
    assert compared["cost"]["delta"] is None


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ("none", "same_currency_complete_estimates"),
        ("currency", "incompatible_currency"),
        ("invalid_currency", "incompatible_currency"),
        ("incomplete_budget", "incomplete_or_halted_budget"),
        ("unbound_rate_card", "unbound_rate_card"),
        ("incomplete_run", "incomplete_run"),
    ],
)
async def test_cost_requires_complete_estimates_bound_rate_cards_and_same_currency(
    tmp_path: Path, change: str, reason: str
) -> None:
    baseline, candidate = await _provider_reports()
    if change == "currency":
        candidate["budget"]["currency"] = "EUR"
    elif change == "invalid_currency":
        candidate["budget"]["currency"] = "private synthetic marker"
    elif change == "incomplete_budget":
        candidate["budget"]["total_cost"] = None
    elif change == "unbound_rate_card":
        candidate["budget"].pop("rate_card_sha256")
    elif change == "incomplete_run":
        candidate["cases"][0]["status"] = "not_executed"
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    cost = compared["cost"]
    assert cost["reason"] == reason
    assert cost["comparable"] is (change == "none")
    assert cost["billing_guarantee"] is False
    if cost["comparable"]:
        assert Decimal(cost["delta"]) == Decimal(baseline["budget"]["total_cost"])
    else:
        assert cost["delta"] is None
    assert "private synthetic marker" not in json.dumps(compared)
