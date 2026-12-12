"""Reject missing, failed, skipped, stale or dirty five-scenario CI verdicts."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path
from typing import Any

if __package__:
    from .business_candidate import candidate_fingerprint
    from .business_pilot_evidence import (
        FIELD_COMPETITION_RECEIPT,
        SHA256,
        verify_field_competition_receipt,
        verify_wt023_joint_evidence,
    )
else:
    from business_candidate import candidate_fingerprint
    from business_pilot_evidence import (
        FIELD_COMPETITION_RECEIPT,
        SHA256,
        verify_field_competition_receipt,
        verify_wt023_joint_evidence,
    )

_PERSISTED_COUNTS = {
    "maintenance": {"field_task_evidence": 5, "work_orders": 1},
    "structural": {"structural_analysis_runs": 2, "work_orders": 1},
    "structural-modal": {"structural_analysis_runs": 32, "health_baselines": 1},
    "structural-scope": {"engineering_claim_reviews": 1, "work_orders": 0},
    "document": {"scenario_passages": 15, "scenario_index_jobs": 1},
}
SCENARIOS = frozenset(_PERSISTED_COUNTS)
MATRIX_RECEIPT_SCHEMA = "openvigil.business-matrix-receipt.v1"


def _matches_counts(observed: Any, expected: dict[str, int]) -> bool:
    return isinstance(observed, dict) and all(
        type(observed.get(key)) is int and observed[key] == value for key, value in expected.items()
    )


def _verify_maintenance_pilot(
    report: dict[str, Any], report_file: Path, database: dict[str, Any]
) -> None:
    alarm = database.get("alarm_grouping")
    weak = database.get("weak_network")
    if (
        not _matches_counts(alarm, {"groups": 1, "raw_alarms": 3, "members": 3})
        or alarm.get("closure_reason") != "primary_resolved"
        or not isinstance(alarm.get("read_only_pilot_snapshot_sha256"), str)
        or SHA256.fullmatch(alarm["read_only_pilot_snapshot_sha256"]) is None
    ):
        raise ValueError("maintenance: alarm grouping and archived snapshot were not verified")
    if not _matches_counts(
        weak, {"effective_receipts": 5, "already_completed_receipts": 1, "completion_events": 5}
    ) or not (
        type(weak.get("replayed_effective_receipts")) is int
        and 3 <= weak["replayed_effective_receipts"] <= weak["effective_receipts"]
    ):
        raise ValueError("maintenance: effective, competing or replayed receipt counts are invalid")
    winning = weak.get("winning_artifact_sha256")
    task = weak.get("competing_task")
    artifacts = database["artifacts"]
    if (
        not isinstance(task, str)
        or not isinstance(winning, str)
        or len(artifacts) != weak["effective_receipts"]
        or sum(item["sha256"] == winning for item in artifacts) != 1
    ):
        raise ValueError("maintenance: field competition winner is not bound to a verified object")
    receipt = verify_field_competition_receipt(
        report_file.with_name(FIELD_COMPETITION_RECEIPT), task_id=task, winning_sha256=winning
    )
    if report.get("field_competition") != receipt:
        raise ValueError("maintenance: field competition receipt differs from the verified summary")
    joint = verify_wt023_joint_evidence(report_file.parent, database.get("wt023_joint_source"))
    if report.get("wt023_joint_eval") != joint:
        raise ValueError("maintenance: WT-023 joint evidence differs from the verified summary")


def _verify_persisted_evidence(report: dict[str, Any], scenario: str, path: Path) -> None:
    database = report.get("database")
    if not isinstance(database, dict):
        raise ValueError(f"{scenario}: persisted business evidence is missing")
    counts = database.get("counts")
    expected_counts = _PERSISTED_COUNTS[scenario]
    if not _matches_counts(counts, expected_counts) or any(
        type(count) is not int or count < 0 for count in counts.values()
    ):
        raise ValueError(f"{scenario}: persisted business evidence does not match the scenario")
    artifacts = database.get("artifacts")
    objects = report.get("verified_minio_objects")
    if (
        type(objects) is not int
        or objects < 1
        or not isinstance(artifacts, list)
        or len(artifacts) != objects
        or any(
            not isinstance(artifact, dict)
            or not isinstance(artifact.get("uri"), str)
            or not artifact["uri"]
            or not isinstance(artifact.get("sha256"), str)
            or SHA256.fullmatch(artifact["sha256"]) is None
            for artifact in artifacts
        )
    ):
        raise ValueError(f"{scenario}: original object roundtrip was not verified")
    if scenario == "maintenance":
        _verify_maintenance_pilot(report, path, database)


def verify_business_matrix(
    reports: Path,
    *,
    commit_sha: str,
    run_id: str,
    run_attempt: str,
    matrix_result: str,
    candidate_sha256: str,
    receipt: Path | None = None,
) -> list[str]:
    if matrix_result != "success":
        raise ValueError("not every scenario job completed successfully")
    if re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit_sha) is None:
        raise ValueError("matrix requires the full checkout commit SHA")
    if not run_id.isdecimal() or not run_attempt.isdecimal():
        raise ValueError("matrix requires the current workflow run and attempt")
    if SHA256.fullmatch(candidate_sha256) is None:
        raise ValueError("matrix requires the published business candidate fingerprint")
    files = list(reports.rglob("report.json"))
    if len(files) != len(SCENARIOS):
        raise ValueError("matrix requires exactly five independent scenario verdicts")
    observed: dict[str, str] = {}
    for path in files:
        if path.is_symlink() or not 0 < path.stat().st_size <= 1024 * 1024:
            raise ValueError("business verdict is linked, empty or oversized")
        raw_report = path.read_bytes()
        report: Any = json.loads(raw_report)
        if not isinstance(report, dict) or report.get("schema") != "openvigil.business-e2e.v1":
            raise ValueError("invalid business verdict schema")
        scenario = report.get("scenario")
        if not isinstance(scenario, str) or scenario not in SCENARIOS or scenario in observed:
            raise ValueError("matrix scenario is unknown or duplicated")
        if (report.get("commit"), report.get("ci_run_id"), report.get("ci_run_attempt")) != (
            commit_sha,
            run_id,
            run_attempt,
        ):
            raise ValueError(f"{scenario}: verdict belongs to another commit, workflow or attempt")
        for field in ("passed", "cleanup_passed", "protected_env_unchanged", "git_index_unchanged"):
            if report.get(field) is not True:
                raise ValueError(f"{scenario}: {field} was not verified")
        if (
            report.get("worktree_dirty") is not False
            or report.get("error")
            or report.get("cleanup_error")
        ):
            raise ValueError(f"{scenario}: verdict contains errors or uncommitted source changes")
        if report.get("process_cleanup_errors") != []:
            raise ValueError(f"{scenario}: process cleanup was not verified")
        if candidate_fingerprint(report) != candidate_sha256:
            raise ValueError(f"{scenario}: verdict used a different business candidate")
        browser = report.get("browser_tests")
        if (
            not isinstance(browser, dict)
            or any(
                type(browser.get(name)) is not int or browser[name] != value
                for name, value in {
                    "tests": 1,
                    "passed": 1,
                    "failures": 0,
                    "errors": 0,
                    "skipped": 0,
                }.items()
            )
            or re.fullmatch(r"[0-9a-f]{64}", str(browser.get("junit_sha256", ""))) is None
        ):
            raise ValueError(f"{scenario}: real non-skipped browser evidence is missing")
        _verify_persisted_evidence(report, scenario, path)
        observed[scenario] = hashlib.sha256(raw_report).hexdigest()
    if observed.keys() != SCENARIOS:
        raise ValueError("matrix does not cover all five scenarios")
    if receipt is not None:
        with receipt.open("x", encoding="utf-8", newline="\n") as output:
            json.dump(
                {
                    "schema": MATRIX_RECEIPT_SCHEMA,
                    "commit_sha": commit_sha,
                    "run_id": run_id,
                    "run_attempt": run_attempt,
                    "candidate_sha256": candidate_sha256,
                    "scenario_report_sha256": observed,
                },
                output,
                sort_keys=True,
                indent=2,
            )
            output.write("\n")
    return sorted(observed)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reports", type=Path, required=True)
    parser.add_argument("--receipt", type=Path)
    for name in ("commit-sha", "run-id", "run-attempt", "matrix-result", "candidate-sha256"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    scenarios = verify_business_matrix(
        args.reports,
        commit_sha=args.commit_sha,
        run_id=args.run_id,
        run_attempt=args.run_attempt,
        matrix_result=args.matrix_result,
        candidate_sha256=args.candidate_sha256,
        receipt=args.receipt,
    )
    print("verified real business scenarios: " + ", ".join(scenarios))


if __name__ == "__main__":
    main()
