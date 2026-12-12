"""Settings evidence tests without SDK transport or credentials."""

import hashlib
import json
from argparse import Namespace
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest
from tests.test_workflow_eval_compare import _files
from tests.test_workflow_eval_runner import budget
from tests.test_workflow_eval_scoring import FIXTURES, sample

from windops_backend.operations import workflow_eval
from windops_backend.operations.workflow_eval import evaluation_settings, not_executed
from windops_backend.operations.workflow_eval_compare import compare_workflow_files
from windops_backend.operations.workflow_eval_expert_review import prepare_expert_packet
from windops_backend.operations.workflow_eval_scoring import score_run
from windops_backend.operations.workflow_eval_settings_evidence import freeze_workflow_settings


def _software(reference: str | None) -> dict[str, Any]:
    settings = evaluation_settings("sqlite+aiosqlite:///:memory:", "software", None)
    return freeze_workflow_settings(settings, "software", reference)


@pytest.mark.parametrize(
    ("value", "status", "relation"),
    [
        (None, "missing", "unavailable"),
        ("NaN", "invalid", "unavailable"),
        ("SECRET-REFERENCE-SENTINEL", "invalid", "unavailable"),
        ("9", "invalid", "unavailable"),
        ("0.5", "explicit_process_value", "equal"),
        ("0.73", "explicit_process_value", "evaluator_below_reference"),
        ("0.25", "explicit_process_value", "evaluator_above_reference"),
    ],
)
def test_reference_does_not_change_frozen_evaluator_settings(
    value: str | None, status: str, relation: str
) -> None:
    evidence = _software(value)
    assert evidence["configured_reference"]["status"] == status
    assert evidence["reference_relation"] == relation
    assert evidence["effective_sha256"] == _software(None)["effective_sha256"]
    assert evidence["effective"]["scoring_diagnosis_minimum_confidence"] == 0.5
    assert evidence["effective"]["provider_reasoning"] is None
    assert evidence["measured_production_equivalence"] == "UNVERIFIED"
    assert "SECRET-REFERENCE-SENTINEL" not in json.dumps(evidence)


def test_provider_identity_and_controls_are_frozen_without_transport(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("WINDOPS_LLM_PROVIDER", "default")
    monkeypatch.setenv("WINDOPS_LITELLM_MODEL", "test/model")
    monkeypatch.setenv("WINDOPS_EMBEDDING_MODEL", "test/model")
    monkeypatch.setenv("WINDOPS_EMBEDDING_API_BASE", "https://example.invalid/secret-path")
    monkeypatch.setenv("WINDOPS_EMBEDDING_API_KEY", "SECRET-PROVIDER-SENTINEL")
    monkeypatch.setenv("WINDOPS_LITELLM_MINIMUM_DIAGNOSIS_CONFIDENCE", "0.73")
    monkeypatch.setenv("WINDOPS_EMBEDDING_BATCH_SIZE", "3")
    monkeypatch.setenv("WINDOPS_EMBEDDING_TIMEOUT_SECONDS", "17")
    monkeypatch.setenv("WINDOPS_EMBEDDING_MAX_RETRIES", "4")
    monkeypatch.setenv("WINDOPS_LITELLM_REVIEW_TIMEOUT_SECONDS", "61")
    settings = evaluation_settings(
        "postgresql+asyncpg://local:secret@127.0.0.1/isolated", "provider", budget()
    )
    evidence = freeze_workflow_settings(settings, "provider", "0.73")
    effective = evidence["effective"]
    provider = effective["provider_reasoning"]
    expected_model_sha = hashlib.sha256(b"test/model").hexdigest()
    assert provider["model_sha256"] == effective["embedding_model_sha256"] == expected_model_sha
    assert provider["diagnosis_minimum_confidence"] == 0.5
    assert provider["max_output_tokens"] == 1000 and provider["max_retries"] == 0
    assert provider["review_timeout_seconds"] == 61
    assert all(len(digest) == 64 for digest in provider["contracts"].values())
    assert effective["embedding_request_options"] == {
        "configured_dimensions": None,
        "batch_size": 3,
        "timeout_seconds": 17,
        "application_max_retries": 4,
        "sdk_max_retries": 0,
    }
    encoded = json.dumps(evidence)
    assert all(
        marker not in encoded for marker in ("test/model", "example.invalid", "secret", "SENTINEL")
    )

    inputs, _, baseline = sample()
    baseline.update(mode="provider", settings_evidence=evidence, run_error_code="pretransport")
    baseline["cases"] = [not_executed(case, "pretransport") for case in inputs.cases]
    assert all(not case["provider_calls"] for case in baseline["cases"])
    candidate = deepcopy(baseline)
    changed = settings.model_copy(update={"embedding_model": "test/alternate"})
    candidate["settings_evidence"] = freeze_workflow_settings(changed, "provider", "0.73")
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    difference = compared["settings_comparison"]
    assert difference["status"] == "effective_settings_differ"
    assert difference["changed_effective_fields"] == ["embedding_model_sha256"]
    assert difference["configured_reference_differs"] is False
    assert compared["boundary"]["provider_acceptance"] == "UNVERIFIED"


async def test_worker_uses_one_frozen_settings_template_across_actual_cases(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("WINDOPS_WORKFLOW_EVAL_CHILD", "1")
    monkeypatch.setenv("WINDOPS_EMBEDDING_BATCH_SIZE", "3")
    observed = []
    advance = workflow_eval.advance_mission_to_review

    async def capture(session: Any, settings: Any, mission_id: str) -> None:
        observed.append(settings.embedding_batch_size)
        monkeypatch.setenv("WINDOPS_EMBEDDING_BATCH_SIZE", "99")
        await advance(session, settings, mission_id)

    monkeypatch.setattr(workflow_eval, "advance_mission_to_review", capture)
    report = await workflow_eval.run_cases(
        Namespace(
            mode="software",
            inputs=FIXTURES / "inputs.json",
            output=tmp_path,
            artifact_root=FIXTURES,
        )
    )
    assert observed == [3, 3]
    assert [case["status"] for case in report["cases"]] == ["succeeded", "succeeded"]
    assert report["settings_evidence"]["effective"]["embedding_request_options"]["batch_size"] == 3


def test_compare_and_expert_packet_keep_safe_evidence_and_legacy_reports(tmp_path: Path) -> None:
    _, _, baseline = sample()
    candidate = deepcopy(baseline)
    candidate["settings_evidence"] = _software("0.73")
    files = _files(tmp_path, baseline, candidate)
    compared = compare_workflow_files(*files)
    difference = compared["settings_comparison"]
    assert difference["status"] == "settings_evidence_missing"
    assert difference["baseline"] is None
    assert compared["baseline"]["checks_passed"] and compared["candidate"]["checks_passed"]
    assert "settings_evidence" not in prepare_expert_packet(files[0], files[1], files[2])
    assert (
        prepare_expert_packet(files[0], files[1], files[3])["settings_evidence"]
        == candidate["settings_evidence"]
    )

    baseline["settings_evidence"] = _software("0.25")
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    difference = compared["settings_comparison"]
    assert difference["status"] == "same_effective_settings"
    assert difference["changed_effective_fields"] == []
    assert difference["configured_reference_differs"] is True


@pytest.mark.parametrize(
    "corruption", ["digest", "alias", "reference", "production", "mode", "endpoint"]
)
def test_unbound_or_mutated_settings_fail_independent_scoring(corruption: str) -> None:
    inputs, labels, report = sample()
    evidence = report["settings_evidence"] = _software("0.73")
    if corruption == "digest":
        evidence["effective_sha256"] = "a" * 64
    elif corruption == "alias":
        evidence["effective"]["embedding_model_sha256"] = "a" * 64
    elif corruption == "reference":
        evidence["reference_relation"] = "equal"
    elif corruption == "production":
        evidence["measured_production_equivalence"] = "VERIFIED"
    elif corruption == "mode":
        report["mode"] = "provider"
    else:
        evidence["effective"]["endpoint"] = "https://example.invalid/secret"
    with pytest.raises(ValueError, match="settings evidence"):
        score_run(inputs, labels, report)
