"""Validate the cross-layer artifacts shared by the maintenance runner and CI verdict."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

FIELD_COMPETITION_RECEIPT = "field-competition-browser.json"
WT023_CASE = "synthetic-wt023-joint-maintenance"
WT023_SOURCE_FILE = "wt023-source.json"
WT023_EVAL_DIRECTORY = "wt023-eval"
SHA256 = re.compile(r"[0-9a-f]{64}")


def verify_field_competition_receipt(
    path: Path, *, task_id: str, winning_sha256: str
) -> dict[str, str]:
    if path.is_symlink() or not path.is_file():
        raise ValueError("Field competition receipt is missing or linked")
    with path.open("rb") as stream:
        raw = stream.read(4097)
    if len(raw) > 4096:
        raise ValueError("Field competition receipt exceeds its bound")
    receipt = json.loads(raw)
    if (
        not isinstance(receipt, dict)
        or set(receipt) != {"schema", "task_id", "winning_sha256", "retained_local_sha256"}
        or receipt["schema"] != "openvigil.field-competition-e2e.v1"
        or not task_id
        or receipt["task_id"] != task_id
        or SHA256.fullmatch(winning_sha256) is None
        or receipt["winning_sha256"] != winning_sha256
    ):
        raise ValueError("Browser field competition receipt does not match PostgreSQL")
    retained = receipt["retained_local_sha256"]
    if not isinstance(retained, str) or SHA256.fullmatch(retained) is None:
        raise ValueError("Browser field competition receipt has an invalid local digest")
    if retained == winning_sha256:
        raise ValueError("Browser field competition receipt does not prove distinct originals")
    return {"receipt_sha256": hashlib.sha256(raw).hexdigest(), "retained_local_sha256": retained}


def _joint_json(path: Path) -> tuple[dict[str, Any], str, int]:
    if path.parent.is_symlink() or path.is_symlink() or not path.is_file():
        raise ValueError("WT-023 joint evidence file is missing or linked")
    with path.open("rb") as stream:
        raw = stream.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024:
        raise ValueError("WT-023 joint evidence exceeds its bound")
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("WT-023 joint evidence must be a JSON object")
    return value, hashlib.sha256(raw).hexdigest(), len(raw)


def _single_row(payload: dict[str, Any], key: str) -> dict[str, Any]:
    rows = payload.get(key)
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        raise ValueError("WT-023 joint evidence must contain exactly one evaluation case")
    return rows[0]


def _canonical_json_sha256(value: dict[str, Any]) -> str:
    return hashlib.sha256(
        json.dumps(
            value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        ).encode("utf-8")
    ).hexdigest()


def _matches_projected_receipts(
    packet: dict[str, Any], facts: dict[str, Any], persisted: dict[str, Any]
) -> bool:
    expected = [
        (batch["source_id"], row)
        for batch in (packet["normal"], packet["anomaly"])
        for row in batch["samples"]
    ]
    receipts = facts["receipts"]
    anomaly = packet["anomaly"]["samples"][0]
    if (
        len(expected) != 6
        or type(persisted.get("verified_receipts")) is not int
        or persisted["verified_receipts"] != len(expected)
        or len(receipts) != len(expected)
        or anomaly["source_event_id"] != persisted["primary_source_event_id"]
        or facts["alarm"]["source_event_id"] != anomaly["source_event_id"]
        or facts["alarm"]["id"] != persisted["primary_alarm_id"]
        or facts["mission_request"]["alarm_id"] != persisted["primary_alarm_id"]
    ):
        return False
    for (source_id, sample), projected in zip(expected, receipts, strict=True):
        payload = dict(projected["payload"])
        observed_at = datetime.fromisoformat(payload.pop("observed_at"))
        original = {"source_sequence": None, "quality_code": None, "attributes": {}, **sample}
        if (
            projected["source_id"] != source_id
            or observed_at != datetime.fromisoformat(original.pop("observed_at"))
            or payload != original
        ):
            return False
    return True


def verify_wt023_joint_evidence(folder: Path, persisted: Any) -> dict[str, str]:
    """Check the frozen source, independent execution, and persisted live lineage as one verdict."""
    if not isinstance(persisted, dict) or any(
        not isinstance(persisted.get(key), str) or not persisted[key]
        for key in ("maintenance_mission_id", "maintenance_work_order_id", "analysis_dispatch_id")
    ):
        raise ValueError("WT-023 joint evidence is missing the persisted maintenance chain")
    packet, source_sha, size = _joint_json(folder / WT023_SOURCE_FILE)
    output = folder / WT023_EVAL_DIRECTORY
    inputs, input_sha, _ = _joint_json(output / "inputs.json")
    run, run_sha, _ = _joint_json(output / "run.json")
    receipt, receipt_sha, _ = _joint_json(output / "execution-receipt.json")
    case = _single_row(inputs, "cases")
    result = _single_row(run, "cases")
    try:
        same_source = (
            source_sha == persisted["source_sha256"]
            and input_sha == persisted["input_sha256"]
            and case["case_id"] == result["case_id"] == WT023_CASE
            and case["source"]["kind"] == "synthetic_fixture"
            and case["source"]["source_artifacts"]
            == [{"path": WT023_SOURCE_FILE, "sha256": source_sha, "size_bytes": size}]
            and case["source"]["source_snapshot_sha256"]
            == result["source_snapshot_sha256"]
            == persisted["facts_sha256"]
            == _canonical_json_sha256(case["facts"])
            and result["input_sha256"] == persisted["case_sha256"] == _canonical_json_sha256(case)
            and datetime.fromisoformat(case["as_of"]) == datetime.fromisoformat(result["as_of"])
            and _matches_projected_receipts(packet, case["facts"], persisted)
        )
        isolated_review = (
            inputs["schema_version"] == "openvigil.workflow-eval-input.v1"
            and run["schema_version"] == "openvigil.workflow-eval-run.v1"
            and receipt["schema_version"] == "openvigil.workflow-eval-execution-receipt.v1"
            and receipt["recorded_by"] == "workflow_eval_parent"
            and run["mode"] == receipt["mode"] == "software"
            and run["input_bundle_sha256"] == receipt["input_bundle_sha256"] == input_sha
            and type(receipt["frozen_case_count"]) is int
            and receipt["frozen_case_count"] == 1
            and receipt["worker_report"]
            == {
                "sha256": run_sha,
                "artifact_status": "identity_and_structure_verified",
                "execution_outcome": "all_cases_succeeded",
            }
            and receipt["status"] == "completed"
            and receipt["qualification"] == "UNVERIFIED"
            and all(
                type(receipt[key]) is int and receipt[key] == 0
                for key in (
                    "worker_returncode",
                    "parent_exit_code",
                )
            )
            and result["status"] == result["event_status"] == "succeeded"
            and result["mission_status"] == "under_review"
            and result["public_state"]["requires_human_approval"] is True
            and result["public_state"]["approved"] is False
            and result["database"]["backend"] == "sqlite"
            and result["database"]["fresh_database"] is True
            and result["database"]["cleanup_passed"] is True
            and isinstance(result["mission_id"], str)
            and bool(result["mission_id"])
            and result["mission_id"] != persisted["maintenance_mission_id"]
            and result["provider_calls"] == []
            and run["budget"] is None
            and all(
                type(result[key]) is int and result[key] == 0
                for key in (
                    "approval_count",
                    "work_order_count",
                )
            )
        )
    except (KeyError, TypeError, AttributeError, IndexError, ValueError) as exc:
        raise ValueError("WT-023 joint evidence is invalid or incomplete") from exc
    if not same_source or not isolated_review:
        raise ValueError("WT-023 joint evidence did not prove the same source and isolated review")
    return {"run_sha256": run_sha, "execution_receipt_sha256": receipt_sha}
