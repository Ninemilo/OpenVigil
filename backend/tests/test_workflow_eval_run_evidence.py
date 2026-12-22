"""Exercise the label-free parent gate around real frozen inputs and raw reports."""

import hashlib
import json
import subprocess
from copy import deepcopy
from pathlib import Path

import pytest
from tests.test_workflow_eval_scoring import FIXTURES, sample

from windops_backend.operations.workflow_eval import main


def _run_arguments(output: Path) -> list[str]:
    return [
        "run",
        "--inputs",
        str(FIXTURES / "inputs.json"),
        "--artifact-root",
        str(FIXTURES),
        "--output",
        str(output),
    ]


@pytest.mark.parametrize(
    ("change", "artifact_status", "receipt_status"),
    [
        ("truncated", "invalid_json", "worker_report_invalid"),
        ("duplicate_json_key", "invalid_json", "worker_report_invalid"),
        ("nonfinite_json", "invalid_json", "worker_report_invalid"),
        ("wrong_mode", "invalid_identity", "worker_report_invalid"),
        ("wrong_bundle", "invalid_identity", "worker_report_invalid"),
        ("wrong_case", "invalid_identity", "worker_report_invalid"),
        ("wrong_source", "invalid_identity", "worker_report_invalid"),
        ("wrong_as_of", "invalid_identity", "worker_report_invalid"),
        ("duplicate_case", "invalid_identity", "worker_report_invalid"),
        ("missing_case", "invalid_identity", "worker_report_invalid"),
        ("missing_evidence", "invalid_structure", "worker_report_invalid"),
        ("empty_success", "invalid_structure", "worker_report_invalid"),
        ("missing_review_dimension", "invalid_structure", "worker_report_invalid"),
        ("approval_write", "invalid_structure", "worker_report_invalid"),
        ("work_order_write", "invalid_structure", "worker_report_invalid"),
        ("missing_cleanup", "invalid_structure", "worker_report_invalid"),
        ("wrong_timestamp", "invalid_structure", "worker_report_invalid"),
        ("global_error", "identity_and_structure_verified", "worker_exit_inconsistent"),
        ("case_not_executed", "identity_and_structure_verified", "worker_exit_inconsistent"),
        ("refusal_exit_zero", "identity_and_structure_verified", "worker_exit_inconsistent"),
    ],
)
def test_zero_worker_exit_does_not_approve_inconsistent_artifacts(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    change: str,
    artifact_status: str,
    receipt_status: str,
) -> None:
    inputs, _, report = sample()
    first, second = report["cases"]
    second.update(
        status="succeeded",
        error_code=None,
        mission_status="under_review",
        event_status="succeeded",
        public_state=deepcopy(first["public_state"]),
        executions=deepcopy(first["executions"]),
    )
    if change == "wrong_mode":
        report["mode"] = "provider"
    elif change == "wrong_bundle":
        report["input_bundle_sha256"] = "a" * 64
    elif change == "wrong_case":
        report["cases"][0]["input_sha256"] = "a" * 64
    elif change == "wrong_source":
        report["cases"][0]["source_snapshot_sha256"] = "a" * 64
    elif change == "wrong_as_of":
        report["cases"][0]["as_of"] = "1970-01-01T00:00:00Z"
    elif change == "duplicate_case":
        report["cases"][1] = report["cases"][0]
    elif change == "missing_case":
        report["cases"].pop()
    elif change == "missing_evidence":
        report["cases"][0].pop("public_state")
    elif change == "empty_success":
        first.update(public_state={}, executions=[])
    elif change == "missing_review_dimension":
        first["public_state"]["reviews"].pop()
    elif change == "approval_write":
        first["approval_count"] = 1
    elif change == "work_order_write":
        first["work_order_count"] = 1
    elif change == "missing_cleanup":
        first["database"]["cleanup_passed"] = False
    elif change == "wrong_timestamp":
        report["completed_at"] = "1970-01-01T00:00:00Z"
    elif change == "global_error":
        report["run_error_code"] = "untrusted error details"
    elif change == "case_not_executed":
        report["cases"][0]["status"] = "not_executed"
    elif change == "refusal_exit_zero":
        report["cases"][0]["status"] = "failed"
    raw = {
        "truncated": b'{"schema_version":',
        "duplicate_json_key": b'{"mode":"software","mode":"software"}',
        "nonfinite_json": b'{"unsafe_value":1e999}',
    }.get(change, json.dumps(report).encode())
    output = tmp_path / "run"
    artifact = output / "run.json"

    def run_worker(command: list[str], **_options: object) -> subprocess.CompletedProcess[str]:
        artifact.write_bytes(raw)
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(subprocess, "run", run_worker)
    assert main(_run_arguments(output)) == 2
    assert artifact.read_bytes() == raw
    receipt_path = output / "execution-receipt.json"
    receipt = json.loads(receipt_path.read_bytes())
    assert receipt["input_bundle_sha256"] == inputs.input_bundle_sha256
    assert receipt["frozen_case_count"] == 2
    assert receipt["worker_returncode"] == 0 and receipt["parent_exit_code"] == 2
    assert receipt["worker_report"]["artifact_status"] == artifact_status
    assert receipt["worker_report"]["sha256"] == hashlib.sha256(raw).hexdigest()
    assert receipt["status"] == receipt_status
    assert "untrusted error details" not in receipt_path.read_text(encoding="utf-8")


def test_worker_refusal_exit_receipt_allows_independent_legacy_score(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, report = sample()
    report["cases"].reverse()
    output = tmp_path / "run"
    artifact = output / "run.json"

    def run_worker(command: list[str], **_options: object) -> subprocess.CompletedProcess[str]:
        artifact.write_text(json.dumps(report), encoding="utf-8")
        return subprocess.CompletedProcess(command, 1)

    monkeypatch.setattr(subprocess, "run", run_worker)
    assert main(_run_arguments(output)) == 1
    receipt_path = output / "execution-receipt.json"
    original = receipt_path.read_bytes()
    receipt = json.loads(original)
    assert receipt["status"] == "worker_reported_failure"
    assert receipt["worker_returncode"] == receipt["parent_exit_code"] == 1
    assert receipt["worker_report"]["execution_outcome"] == "cases_failed"
    assert main(_run_arguments(output)) == 2
    assert receipt_path.read_bytes() == original

    score = output / "score.json"
    assert (
        main(
            [
                "score",
                "--inputs",
                str(FIXTURES / "inputs.json"),
                "--labels",
                str(FIXTURES / "labels.json"),
                "--run",
                str(artifact),
                "--output",
                str(score),
            ]
        )
        == 0
    )
    assert json.loads(score.read_bytes())["passed"]


@pytest.mark.parametrize(
    ("case_index", "public_change", "expected_packet_status"),
    [
        pytest.param(0, {}, "reviewable", id="legacy-without-optional-fields"),
        pytest.param(
            0,
            {"decision_id": "DECISION-DRAFT", "workflow_status": "under_review"},
            "reviewable",
            id="legitimate-draft-decision",
        ),
        pytest.param(0, {"approval_id": "APR-LATER"}, "unavailable", id="success-with-approval"),
        pytest.param(0, {"work_order_id": "WO-LATER"}, "unavailable", id="success-with-work-order"),
        pytest.param(0, {"workflow_status": "executing"}, "unavailable", id="success-past-review"),
        pytest.param(1, {"approval_id": "APR-LATER"}, "unavailable", id="refusal-with-approval"),
    ],
)
def test_cli_checks_public_human_approval_boundary_across_evidence(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    case_index: int,
    public_change: dict[str, str],
    expected_packet_status: str,
) -> None:
    _, _, report = sample()
    report["cases"][case_index]["public_state"].update(public_change)
    raw = json.dumps(report).encode()
    output = tmp_path / "run"
    artifact = output / "run.json"

    def run_worker(command: list[str], **_options: object) -> subprocess.CompletedProcess[str]:
        artifact.write_bytes(raw)
        return subprocess.CompletedProcess(command, 1)

    monkeypatch.setattr(subprocess, "run", run_worker)
    assert main(_run_arguments(output)) == 1
    receipt = json.loads((output / "execution-receipt.json").read_bytes())
    assert receipt["worker_report"]["sha256"] == hashlib.sha256(raw).hexdigest()
    assert artifact.read_bytes() == raw
    arguments = [
        "--inputs",
        str(FIXTURES / "inputs.json"),
        "--labels",
        str(FIXTURES / "labels.json"),
        "--run",
        str(artifact),
    ]
    score, packet = output / "score.json", output / "expert-packet.json"
    score_exit = main(["score", *arguments, "--output", str(score)])
    assert main(["review-packet", *arguments, "--output", str(packet)]) == 0
    scored = json.loads(score.read_bytes())
    packet_case = json.loads(packet.read_bytes())["cases"][case_index]
    accepted = expected_packet_status != "unavailable"
    assert {
        "receipt": receipt["status"],
        "artifact": receipt["worker_report"]["artifact_status"],
        "score_exit": score_exit,
        "score_passed": scored["passed"],
        "case_correct": scored["cases"][case_index]["correct"],
        "packet_status": packet_case["status"],
        "packet_has_claims": bool(packet_case["claims"]),
    } == {
        "receipt": "worker_reported_failure" if accepted else "worker_report_invalid",
        "artifact": "identity_and_structure_verified" if accepted else "invalid_structure",
        "score_exit": 0 if accepted else 1,
        "score_passed": accepted,
        "case_correct": accepted,
        "packet_status": expected_packet_status,
        "packet_has_claims": accepted,
    }


@pytest.mark.parametrize(
    ("change", "status"),
    [("timeout", "child_deadline_exhausted"), ("launch", "worker_launch_failed")],
)
def test_parent_failures_do_not_fabricate_worker_exit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, change: str, status: str
) -> None:
    output = tmp_path / "run"
    artifact = output / "run.json"
    partial = b'{"schema_version":'

    def failed_worker(command: list[str], **_options: object) -> subprocess.CompletedProcess[str]:
        if change == "timeout":
            artifact.write_bytes(partial)
            raise subprocess.TimeoutExpired(command, 1)
        raise OSError("private process error")

    monkeypatch.setattr(subprocess, "run", failed_worker)
    assert main(_run_arguments(output)) == 2
    receipt_path = output / "execution-receipt.json"
    receipt = json.loads(receipt_path.read_bytes())
    assert receipt["status"] == status
    assert receipt["worker_returncode"] is None and receipt["parent_exit_code"] == 2
    assert (output / "parent-timeout.json").exists() is (change == "timeout")
    assert "private process error" not in receipt_path.read_text(encoding="utf-8")
    if change == "timeout":
        assert artifact.read_bytes() == partial
        assert receipt["worker_report"]["sha256"] == hashlib.sha256(partial).hexdigest()
