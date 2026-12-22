"""Fail a release when any required CI check is missing or not successful."""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Iterable
from datetime import datetime
from pathlib import Path
from typing import Any

REQUIRED_CHECKS = frozenset(
    {
        "frontend",
        "backend",
        "postgres-contract",
        "care-postgres-contract",
        "browser-e2e",
        "real-cross-layer-e2e",
        "business-cross-layer-e2e",
    }
)
BUSINESS_CHECK = "business-cross-layer-e2e"


def _check_runs(lines: Iterable[str]) -> list[dict[str, Any]]:
    runs: list[dict[str, Any]] = []
    for line in lines:
        if not line.strip():
            continue
        value = json.loads(line)
        if isinstance(value, dict):
            runs.append(value)
    return runs


def _select_release_checks(
    check_runs: Iterable[dict[str, Any]], commit_sha: str
) -> tuple[dict[str, dict[str, Any]], list[str]]:
    by_name: dict[str, list[dict[str, Any]]] = {}
    for check in check_runs:
        name = check.get("name")
        if isinstance(name, str):
            by_name.setdefault(name, []).append(check)
    failures: list[str] = []
    selected: dict[str, dict[str, Any]] = {}
    for required in sorted(REQUIRED_CHECKS):
        matches = [
            check for check in by_name.get(required, []) if check.get("head_sha") == commit_sha
        ]
        if not matches:
            failures.append(f"{required}: missing for target commit")
            continue
        # An unfinished retry cannot be covered by an earlier success. Check IDs
        # are opaque identifiers, so use the actual start times, not their size
        # or the API page order, when more than one completed run is returned.
        if any(check.get("status") != "completed" for check in matches):
            failures.append(f"{required}: a target-commit run has not completed")
            continue
        latest = matches[0]
        if len(matches) > 1:
            try:
                started = [datetime.fromisoformat(check["started_at"]) for check in matches]
                if any(value.tzinfo is None for value in started) or len(set(started)) != len(
                    started
                ):
                    raise ValueError("ambiguous start times")
                latest = max(zip(started, matches, strict=True), key=lambda item: item[0])[1]
            except (KeyError, TypeError, ValueError):
                failures.append(f"{required}: ambiguous target-commit check history")
                continue
        if latest.get("conclusion") != "success":
            failures.append(
                f"{required}: latest run was not successful ({latest.get('conclusion')})"
            )
        else:
            selected[required] = latest
    return selected, failures


def verify_release_checks(check_runs: Iterable[dict[str, Any]], commit_sha: str) -> list[str]:
    return _select_release_checks(check_runs, commit_sha)[1]


def business_check_identity(check: dict[str, Any], repository: str) -> dict[str, int]:
    url = check.get("details_url")
    app = check.get("app")
    suite = check.get("check_suite")
    match = re.fullmatch(
        rf"https://github\.com/{re.escape(repository)}/actions/runs/([1-9][0-9]*)/job/([1-9][0-9]*)",
        url if isinstance(url, str) else "",
        re.IGNORECASE,
    )
    check_id = check.get("id")
    suite_id = suite.get("id") if isinstance(suite, dict) else None
    if (
        match is None
        or not isinstance(app, dict)
        or app.get("slug") != "github-actions"
        or type(check_id) is not int
        or check_id <= 0
        or type(suite_id) is not int
        or suite_id <= 0
    ):
        raise ValueError("business matrix check does not identify a GitHub Actions job")
    return {
        "check_run_id": check_id,
        "check_suite_id": suite_id,
        "run_id": int(match[1]),
        "job_id": int(match[2]),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sha", required=True)
    parser.add_argument("--repository")
    parser.add_argument("--business-check-output", type=Path)
    args = parser.parse_args()
    if (args.repository is None) != (args.business_check_output is None):
        parser.error("--repository and --business-check-output must be supplied together")
    selected, failures = _select_release_checks(_check_runs(sys.stdin), args.sha)
    if not failures and args.business_check_output is not None:
        try:
            identity = business_check_identity(selected[BUSINESS_CHECK], args.repository)
            with args.business_check_output.open("x", encoding="utf-8") as output:
                json.dump(identity, output, sort_keys=True)
        except (OSError, ValueError) as exc:
            failures.append(str(exc))
    if failures:
        for failure in failures:
            print(f"release check gate failed: {failure}", file=sys.stderr)
        return 1
    print("release check gate passed: " + ", ".join(sorted(REQUIRED_CHECKS)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
