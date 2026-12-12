import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest
from scripts.verify_business_matrix import MATRIX_RECEIPT_SCHEMA, SCENARIOS
from scripts.verify_business_release_evidence import verify_business_release_evidence
from scripts.verify_release_checks import BUSINESS_CHECK, REQUIRED_CHECKS, business_check_identity

COMMIT = "5" * 40
REPO = "example/openvigil"
RELEASE = "release-2026-11"
SCRIPTS = Path(__file__).parents[1] / "scripts"


@pytest.fixture
def ci_evidence():
    check = {
        "id": 654,
        "check_suite": {"id": 321},
        "details_url": f"https://github.com/{REPO}/actions/runs/123/job/456",
        "app": {"slug": "github-actions"},
    }
    run = {
        "id": 123,
        "check_suite_id": 321,
        "run_attempt": 2,
        "head_sha": COMMIT,
        "path": ".github/workflows/ci.yml",
        "event": "push",
        "head_branch": "main",
        "status": "completed",
        "conclusion": "success",
    }
    job = {
        "id": 456,
        "run_id": 123,
        "head_sha": COMMIT,
        "name": BUSINESS_CHECK,
        "status": "completed",
        "conclusion": "success",
        "check_run_url": f"https://api.github.com/repos/{REPO}/check-runs/654",
    }
    receipt = {
        "schema": MATRIX_RECEIPT_SCHEMA,
        "commit_sha": COMMIT,
        "run_id": "123",
        "run_attempt": "2",
        "candidate_sha256": "a" * 64,
        "scenario_report_sha256": {scenario: "b" * 64 for scenario in SCENARIOS},
    }
    return {"check": check, "run": run, "job": job, "receipt": receipt}


def _verify(evidence):
    return verify_business_release_evidence(
        identity=business_check_identity(evidence["check"], REPO),
        run=evidence["run"],
        jobs=[evidence["job"]],
        receipt=json.dumps(evidence["receipt"]).encode(),
        repository=REPO,
        commit_sha=COMMIT,
        release_id=RELEASE,
    )


@pytest.mark.parametrize(
    ("section", "field", "bad_value", "message"),
    [
        ("check", "app", {"slug": "another-app"}, "GitHub Actions job"),
        (
            "check",
            "details_url",
            "https://example.com/actions/runs/123/job/456",
            "GitHub Actions job",
        ),
        ("run", "head_sha", "b" * 40, "completed main CI"),
        ("run", "check_suite_id", 111, "completed main CI"),
        ("run", "path", ".github/workflows/other.yml", "completed main CI"),
        ("run", "event", "pull_request", "completed main CI"),
        ("run", "status", "in_progress", "completed main CI"),
        ("job", "id", 789, "missing from the successful CI attempt"),
        (
            "job",
            "check_run_url",
            "https://api.github.com/repos/elsewhere/repo/check-runs/654",
            "missing from the successful CI attempt",
        ),
        ("job", "conclusion", "skipped", "missing from the successful CI attempt"),
        ("receipt", "run_attempt", "1", "does not belong to the selected CI attempt"),
        ("receipt", "commit_sha", "d" * 40, "does not belong to the selected CI attempt"),
        ("receipt", "candidate_sha256", "invalid", "lacks the candidate or five scenario digests"),
        (
            "receipt",
            "scenario_report_sha256",
            {"maintenance": "b" * 64},
            "lacks the candidate or five scenario digests",
        ),
    ],
)
def test_business_release_proof_rejects_detached_evidence(
    ci_evidence, section, field, bad_value, message
):
    ci_evidence[section][field] = bad_value
    with pytest.raises(ValueError, match=message):
        _verify(ci_evidence)


def test_protected_release_cli_binds_latest_check_attempt_and_receipt(tmp_path, ci_evidence):
    selected = tmp_path / "check.json"
    checks = [
        {
            "name": name,
            "head_sha": COMMIT,
            "started_at": "2026-11-25T01:00:00Z",
            "status": "completed",
            "conclusion": "success",
        }
        for name in REQUIRED_CHECKS
    ]
    latest = next(row for row in checks if row["name"] == BUSINESS_CHECK)
    previous = {**latest, **ci_evidence["check"], "id": 999}
    latest.update(ci_evidence["check"], started_at="2026-11-25T02:00:00Z")
    checks.insert(0, previous)
    check_process = subprocess.run(
        [
            sys.executable,
            str(SCRIPTS / "verify_release_checks.py"),
            "--sha",
            COMMIT,
            "--repository",
            REPO,
            "--business-check-output",
            str(selected),
        ],
        input="\n".join(json.dumps(row) for row in checks),
        text=True,
        capture_output=True,
        check=False,
    )
    assert check_process.returncode == 0, check_process.stderr
    assert json.loads(selected.read_bytes())["check_run_id"] == 654

    output = tmp_path / "provenance.json"
    run = tmp_path / "run.json"
    jobs = tmp_path / "jobs.jsonl"
    receipt = tmp_path / "matrix-receipt.json"
    run.write_text(json.dumps(ci_evidence["run"]), encoding="utf-8")
    jobs.write_text(json.dumps(ci_evidence["job"]) + "\n", encoding="utf-8")
    receipt.write_bytes(json.dumps(ci_evidence["receipt"], indent=1).encode() + b"\n")
    verified = subprocess.run(
        [
            sys.executable,
            str(SCRIPTS / "verify_business_release_evidence.py"),
            "--identity",
            str(selected),
            "--run",
            str(run),
            "--jobs",
            str(jobs),
            "--receipt",
            str(receipt),
            "--output",
            str(output),
            "--repository",
            REPO,
            "--commit-sha",
            COMMIT,
            "--release-id",
            RELEASE,
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert verified.returncode == 0, verified.stderr
    proof = json.loads(output.read_bytes())
    assert proof["schema"] == "openvigil.business-release-evidence.v1"
    assert (proof["run_id"], proof["run_attempt"], proof["release_id"]) == (123, 2, RELEASE)
    assert proof["commit_sha"] == COMMIT
    assert proof["candidate_sha256"] == ci_evidence["receipt"]["candidate_sha256"]
    assert proof["scenario_report_sha256"] == ci_evidence["receipt"]["scenario_report_sha256"]
    assert proof["matrix_receipt_sha256"] == hashlib.sha256(receipt.read_bytes()).hexdigest()
