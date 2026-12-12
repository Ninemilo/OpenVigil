"""Label-free worker report binding and parent-observed execution evidence."""

from __future__ import annotations

import hashlib
import re
from datetime import datetime
from pathlib import Path
from typing import Any, TypeGuard

from windops_backend.operations.workflow_eval_contracts import (
    WorkflowInputBundle,
    canonical_sha256,
    parse_bundle_json,
    read_artifact_bytes,
)
from windops_backend.operations.workflow_eval_settings_evidence import read_report_settings

_RUN_LIMIT_BYTES = 32 * 1024 * 1024
_CASE_STATUSES = ("succeeded", "failed", "not_executed")
PRE_REVIEW_NODES = [
    "scada",
    "vibration",
    "knowledge",
    "diagnosis",
    "alternatives",
    "reviews",
    "hitl",
]
_REVIEW_TYPES = {"engineering", "safety", "economic", "resource", "compliance"}


def parse_aware_time(value: Any) -> datetime | None:
    try:
        result = datetime.fromisoformat(value) if isinstance(value, str) else None
        return result if result is not None and result.utcoffset() is not None else None
    except ValueError:
        return None


def verify_run_identity(
    inputs: WorkflowInputBundle, report: dict[str, Any], *, expected_mode: str | None = None
) -> dict[str, dict[str, Any]]:
    mode = report.get("mode")
    if report.get("schema_version") != "openvigil.workflow-eval-run.v1" or mode not in (
        "software",
        "provider",
    ):
        raise ValueError("unsupported workflow run report")
    if expected_mode is not None and mode != expected_mode:
        raise ValueError("workflow report mode differs from the requested mode")
    if report.get("input_bundle_sha256") != inputs.input_bundle_sha256:
        raise ValueError("report input bundle SHA-256 mismatch")
    for field in ("holdout_audit_sha256", "send_declaration_sha256"):
        if field not in report:
            continue
        digest = report[field]
        if (
            mode != "provider"
            or not isinstance(digest, str)
            or not re.fullmatch(r"[a-f0-9]{64}", digest)
        ):
            raise ValueError("invalid provider preflight digest")
    if "send_declaration_sha256" in report and "holdout_audit_sha256" not in report:
        raise ValueError("send declaration requires provider holdout evidence")
    read_report_settings(report)
    rows = report.get("cases")
    if not isinstance(rows, list) or len(rows) != len(inputs.cases):
        raise ValueError("report must preserve every input case exactly once")
    by_id: dict[str, dict[str, Any]] = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(identity := row.get("case_id"), str):
            raise ValueError("report contains an invalid case identity")
        if identity in by_id:
            raise ValueError("report contains a duplicate case identity")
        by_id[identity] = row
    if by_id.keys() != {case.case_id for case in inputs.cases}:
        raise ValueError("report must preserve every input case exactly once")
    for case in inputs.cases:
        row = by_id[case.case_id]
        if (
            row.get("input_sha256") != canonical_sha256(case)
            or row.get("source_snapshot_sha256") != case.source.source_snapshot_sha256
            or parse_aware_time(row.get("as_of")) != case.as_of
        ):
            raise ValueError("report input case SHA-256 or snapshot binding mismatch")
        if row.get("status") not in _CASE_STATUSES:
            raise ValueError("invalid workflow case status")
    return by_id


def _parse_run_report(raw: bytes) -> dict[str, Any]:
    value = parse_bundle_json(raw)
    if not isinstance(value, dict):
        raise ValueError("workflow run artifact must be a JSON object")
    return value


def read_run_file(path: Path) -> tuple[dict[str, Any], str]:
    raw = read_artifact_bytes(path, max_bytes=_RUN_LIMIT_BYTES)
    return _parse_run_report(raw), hashlib.sha256(raw).hexdigest()


def _preapproval_public_state(state: Any) -> TypeGuard[dict[str, Any]]:
    return (
        isinstance(state, dict)
        and state.get("workflow_status", "detected")
        in ("detected", "investigating", "diagnosed", "under_review")
        and (state.get("approved") is None or state.get("approved") is False)
        and state.get("approval_id") is None
        and state.get("work_order_id") is None
        and state.get("resource_reservation_ids") in (None, [])
    )


def has_no_human_side_effects(row: dict[str, Any]) -> bool:
    return _preapproval_public_state(row.get("public_state")) and all(
        type(row.get(key)) is int and row[key] == 0
        for key in ("approval_count", "work_order_count")
    )


def has_successful_public_review(row: dict[str, Any]) -> bool:
    """Check the exercised production stop without using evaluation labels."""
    state = row.get("public_state")
    executions = row.get("executions")
    if (
        row.get("mission_status") != "under_review"
        or row.get("event_status") != "succeeded"
        or not has_no_human_side_effects(row)
        or not isinstance(executions, list)
        or not all(
            isinstance(item, dict) and item.get("status") == "succeeded" for item in executions
        )
        or [item.get("node") for item in executions] != PRE_REVIEW_NODES
        or not isinstance(state, dict)
        or state.get("workflow_status", "under_review") != "under_review"
        or state.get("requires_human_approval") is not True
        or state.get("approved") is not False
    ):
        return False
    diagnosis, target = state.get("diagnosis"), state.get("review_target")
    alternatives, reviews = state.get("alternatives"), state.get("reviews")
    return (
        isinstance(diagnosis, dict)
        and bool(diagnosis)
        and isinstance(target, dict)
        and bool(target)
        and isinstance(alternatives, list)
        and 2 <= len(alternatives) <= 5
        and all(isinstance(item, dict) and item for item in alternatives)
        and isinstance(reviews, list)
        and len(reviews) == len(_REVIEW_TYPES)
        and all(
            isinstance(item, dict) and isinstance(item.get("review_type"), str) for item in reviews
        )
        and {item["review_type"] for item in reviews} == _REVIEW_TYPES
    )


def _report_execution(report: dict[str, Any], cases: dict[str, dict[str, Any]]) -> str:
    started = parse_aware_time(report.get("started_at"))
    completed = parse_aware_time(report.get("completed_at"))
    if started is None or completed is None or completed < started:
        raise ValueError("missing or invalid worker report timestamps")
    for key in ("setup_error_code", "run_error_code"):
        value = report.get(key)
        if value is not None and (not isinstance(value, str) or not value):
            raise ValueError("invalid report error code type")
    for row in cases.values():
        state = row.get("public_state")
        if not _preapproval_public_state(state) or any(
            not isinstance(records, list) or not all(isinstance(item, dict) for item in records)
            for records in (row.get("executions"), row.get("provider_calls"))
        ):
            raise ValueError("worker report is missing public execution evidence")
        status = row.get("mission_status")
        if (
            status in ("detected", "under_review")
            and state.get("workflow_status", status) != status
        ):
            raise ValueError("worker report public stage disagrees with the persisted Mission")
        if row["status"] == "succeeded":
            database = row.get("database")
            if (
                not has_successful_public_review(row)
                or not isinstance(database, dict)
                or database.get("cleanup_passed") is not True
            ):
                raise ValueError("successful case lacks required human-review or cleanup evidence")
    if report.get("setup_error_code"):
        if any(row["status"] != "not_executed" for row in cases.values()):
            raise ValueError("setup failure cannot report completed cases")
        return "setup_failed"
    if report.get("run_error_code"):
        return "run_failed"
    if any(row["status"] == "not_executed" for row in cases.values()):
        return "cases_not_executed"
    if any(row["status"] == "failed" for row in cases.values()):
        return "cases_failed"
    return "all_cases_succeeded"


def _inspect_report(
    path: Path,
    inputs: WorkflowInputBundle,
    mode: str,
    holdout_audit_sha256: str | None,
    send_declaration_sha256: str | None,
) -> tuple[str, str | None, str | None]:
    try:
        raw = read_artifact_bytes(path, max_bytes=_RUN_LIMIT_BYTES)
    except FileNotFoundError:
        return "missing", None, None
    except (OSError, ValueError):
        return "unreadable", None, None
    digest = hashlib.sha256(raw).hexdigest()
    try:
        report = _parse_run_report(raw)
    except (ValueError, RecursionError):
        return "invalid_json", digest, None
    try:
        cases = verify_run_identity(inputs, report, expected_mode=mode)
    except ValueError:
        return "invalid_identity", digest, None
    if (
        report.get("holdout_audit_sha256") != holdout_audit_sha256
        or report.get("send_declaration_sha256") != send_declaration_sha256
    ):
        return "invalid_identity", digest, None
    try:
        outcome = _report_execution(report, cases)
    except ValueError:
        return "invalid_structure", digest, None
    return "identity_and_structure_verified", digest, outcome


def build_execution_receipt(
    inputs: WorkflowInputBundle,
    mode: str,
    run_path: Path,
    *,
    worker_returncode: int | None,
    parent_error: str | None = None,
    holdout_audit_sha256: str | None = None,
    send_declaration_sha256: str | None = None,
) -> dict[str, Any]:
    artifact_status, report_sha, outcome = _inspect_report(
        run_path, inputs, mode, holdout_audit_sha256, send_declaration_sha256
    )
    if parent_error is not None:
        status = parent_error
    elif outcome is None:
        status = (
            "worker_report_missing" if artifact_status == "missing" else "worker_report_invalid"
        )
    elif (worker_returncode == 0) != (outcome == "all_cases_succeeded"):
        status = "worker_exit_inconsistent"
    else:
        status = "completed" if worker_returncode == 0 else "worker_reported_failure"
    return {
        "schema_version": "openvigil.workflow-eval-execution-receipt.v1",
        "recorded_by": "workflow_eval_parent",
        "status": status,
        "mode": mode,
        "input_bundle_sha256": inputs.input_bundle_sha256,
        "frozen_case_count": len(inputs.cases),
        "worker_returncode": worker_returncode,
        "parent_exit_code": 0 if status == "completed" else (worker_returncode or 2),
        **({"holdout_audit_sha256": holdout_audit_sha256} if holdout_audit_sha256 else {}),
        **({"send_declaration_sha256": send_declaration_sha256} if send_declaration_sha256 else {}),
        "worker_report": {
            "sha256": report_sha,
            "artifact_status": artifact_status,
            "execution_outcome": outcome,
        },
        "qualification": "UNVERIFIED",
    }
