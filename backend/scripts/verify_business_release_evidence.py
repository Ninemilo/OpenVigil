"""Bind a protected release to the exact successful business CI attempt."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

if __package__:
    from .verify_business_matrix import MATRIX_RECEIPT_SCHEMA, SCENARIOS, SHA256
    from .verify_release_checks import BUSINESS_CHECK
else:
    from verify_business_matrix import MATRIX_RECEIPT_SCHEMA, SCENARIOS, SHA256
    from verify_release_checks import BUSINESS_CHECK


def verify_business_release_evidence(
    *,
    identity: dict,
    run: dict,
    jobs: list[dict],
    receipt: bytes,
    repository: str,
    commit_sha: str,
    release_id: str,
) -> dict:
    run_id = identity["run_id"]
    attempt = run.get("run_attempt")
    if (
        type(attempt) is not int
        or attempt < 1
        or any(
            run.get(key) != expected
            for key, expected in {
                "id": run_id,
                "check_suite_id": identity["check_suite_id"],
                "head_sha": commit_sha,
                "path": ".github/workflows/ci.yml",
                "event": "push",
                "head_branch": "main",
                "status": "completed",
                "conclusion": "success",
            }.items()
        )
    ):
        raise ValueError("business evidence requires completed main CI for the release commit")

    matches = [job for job in jobs if job.get("id") == identity["job_id"]]
    check_url = f"https://api.github.com/repos/{repository}/check-runs/{identity['check_run_id']}"
    if (
        len(matches) != 1
        or any(
            matches[0].get(key) != expected
            for key, expected in {
                "name": BUSINESS_CHECK,
                "run_id": run_id,
                "head_sha": commit_sha,
                "status": "completed",
                "conclusion": "success",
            }.items()
        )
        or str(matches[0].get("check_run_url")).casefold() != check_url.casefold()
    ):
        raise ValueError("the selected business check is missing from the successful CI attempt")

    if not 0 < len(receipt) <= 16 * 1024:
        raise ValueError("business matrix receipt is empty or oversized")
    matrix = json.loads(receipt)
    if not isinstance(matrix, dict) or any(
        matrix.get(key) != expected
        for key, expected in {
            "schema": MATRIX_RECEIPT_SCHEMA,
            "commit_sha": commit_sha,
            "run_id": str(run_id),
            "run_attempt": str(attempt),
        }.items()
    ):
        raise ValueError("business matrix receipt does not belong to the selected CI attempt")
    candidate = matrix.get("candidate_sha256")
    reports = matrix.get("scenario_report_sha256")
    if (
        not isinstance(candidate, str)
        or SHA256.fullmatch(candidate) is None
        or not isinstance(reports, dict)
        or reports.keys() != SCENARIOS
        or any(
            not isinstance(value, str) or SHA256.fullmatch(value) is None
            for value in reports.values()
        )
    ):
        raise ValueError("business matrix receipt lacks the candidate or five scenario digests")

    return {
        "schema": "openvigil.business-release-evidence.v1",
        "release_id": release_id,
        "repository": repository,
        "commit_sha": commit_sha,
        "run_id": run_id,
        "run_attempt": attempt,
        "job_id": identity["job_id"],
        "check_run_id": identity["check_run_id"],
        "candidate_sha256": candidate,
        "scenario_report_sha256": reports,
        "matrix_receipt_sha256": hashlib.sha256(receipt).hexdigest(),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("identity", "run", "jobs", "receipt", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    for name in ("repository", "commit-sha", "release-id"):
        parser.add_argument(f"--{name}", required=True)
    args = parser.parse_args()
    try:
        if args.receipt.is_symlink() or args.receipt.stat().st_size > 16 * 1024:
            raise ValueError("business matrix receipt is linked or oversized")
        evidence = verify_business_release_evidence(
            identity=json.loads(args.identity.read_bytes()),
            run=json.loads(args.run.read_bytes()),
            jobs=[json.loads(line) for line in args.jobs.read_bytes().splitlines() if line.strip()],
            receipt=args.receipt.read_bytes(),
            repository=args.repository,
            commit_sha=args.commit_sha,
            release_id=args.release_id,
        )
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            json.dump(evidence, output, sort_keys=True, indent=2)
            output.write("\n")
    except (OSError, AttributeError, KeyError, TypeError, ValueError) as exc:
        print(f"business release evidence failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
