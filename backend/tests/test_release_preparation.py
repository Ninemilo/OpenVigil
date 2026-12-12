import hashlib
import json
import sys
from pathlib import Path

import pytest
from scripts.verify_release_preparation import JOB, WORKFLOW, main

from windops_backend.operations.document_identity import document_bundle_id
from windops_backend.operations.hybrid_identity import hybrid_bundle_id

REPOSITORY = "example/OpenVigil"
WORKFLOW_REF = f"{REPOSITORY}/{WORKFLOW}@refs/heads/main"
IMAGE_REPOSITORY = "ghcr.io/example/openvigil"
RELEASE = "release-2026-12"
COMMIT = "9" * 40
API, STRUCTURAL, DOCUMENT = (f"sha256:{digit * 64}" for digit in "123")
MODEL = "4" * 64
INPUTS = "5" * 64


def _invoke(mode, paths: dict[str, Path], monkeypatch) -> int:
    options = ["receipt", "policy", "ci-provenance"]
    if mode == "verify":
        options += ["run", "jobs", "output"]
    args = [item for name in options for item in (f"--{name}", str(paths[name]))]
    monkeypatch.setattr(sys, "argv", ["verify_release_preparation.py", mode, *args])
    return main()


@pytest.fixture
def candidate(tmp_path, monkeypatch) -> dict[str, Path]:
    for key, value in {
        "GITHUB_REPOSITORY": REPOSITORY,
        "GITHUB_SHA": COMMIT,
        "GITHUB_WORKFLOW_REF": WORKFLOW_REF,
        "GITHUB_RUN_ID": "123",
        "GITHUB_RUN_ATTEMPT": "2",
        "RELEASE_ID": RELEASE,
        "IMAGE_REPOSITORY": IMAGE_REPOSITORY,
        "WINDOPS_DOCUMENT_INPUTS_SHA256": INPUTS,
        "WINDOPS_DOCUMENT_MODEL_MANIFEST_SHA256": MODEL,
        "IMAGE_DIGEST": API,
        "STRUCTURAL_IMAGE_DIGEST": STRUCTURAL,
        "DOCUMENT_IMAGE_DIGEST": DOCUMENT,
    }.items():
        monkeypatch.setenv(key, value)
    paths = {
        "policy": tmp_path / "policy.json",
        "ci-provenance": tmp_path / "ci.json",
        "receipt": tmp_path / "receipt.json",
        "run": tmp_path / "run.json",
        "jobs": tmp_path / "jobs.jsonl",
        "output": tmp_path / "verified.env",
    }
    paths["policy"].write_text('{"platform":"linux/amd64"}\n', encoding="utf-8")
    paths["ci-provenance"].write_text(
        json.dumps(
            {
                "schema": "openvigil.business-release-evidence.v1",
                "repository": REPOSITORY,
                "commit_sha": COMMIT,
                "release_id": RELEASE,
                "run_id": 100,
                "run_attempt": 1,
            }
        ),
        encoding="utf-8",
    )
    paths["run"].write_text(
        json.dumps(
            {
                "id": 123,
                "run_attempt": 2,
                "head_sha": COMMIT,
                "head_branch": "main",
                "name": "release-candidate",
                "event": "workflow_dispatch",
                "path": f"{WORKFLOW}@main",
                "status": "completed",
                "conclusion": "success",
                "repository": {"full_name": REPOSITORY},
                "head_repository": {"full_name": REPOSITORY},
            }
        ),
        encoding="utf-8",
    )
    paths["jobs"].write_text(
        json.dumps(
            {
                "id": 456,
                "run_id": 123,
                "name": JOB,
                "head_sha": COMMIT,
                "head_branch": "main",
                "workflow_name": "release-candidate",
                "status": "completed",
                "conclusion": "success",
                "run_url": f"https://api.github.com/repos/{REPOSITORY}/actions/runs/123",
                "check_run_url": f"https://api.github.com/repos/{REPOSITORY}/check-runs/654",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    assert _invoke("record", paths, monkeypatch) == 0
    monkeypatch.setenv("OPENVIGIL_PREPARE_RUN_ID", "123")
    monkeypatch.setenv("OPENVIGIL_PREPARE_ATTEMPT", "2")
    monkeypatch.setenv("GITHUB_RUN_ID", "124")
    monkeypatch.setenv("GITHUB_RUN_ATTEMPT", "1")
    return paths


def test_qualify_uses_only_the_verified_prepared_digests(candidate, monkeypatch):
    for key in ("IMAGE_DIGEST", "STRUCTURAL_IMAGE_DIGEST", "DOCUMENT_IMAGE_DIGEST"):
        monkeypatch.delenv(key)
    assert _invoke("verify", candidate, monkeypatch) == 0
    data = dict(line.split("=", 1) for line in candidate["output"].read_text().splitlines())
    assert data == {
        "IMAGE_DIGEST": API,
        "IMAGE_REF": f"{IMAGE_REPOSITORY}@{API}",
        "STRUCTURAL_IMAGE_DIGEST": STRUCTURAL,
        "STRUCTURAL_IMAGE_REF": f"{IMAGE_REPOSITORY}-structural@{STRUCTURAL}",
        "DOCUMENT_IMAGE_DIGEST": DOCUMENT,
        "DOCUMENT_IMAGE_REF": f"{IMAGE_REPOSITORY}-document@{DOCUMENT}",
        "EVIDENCE_SET_ID": "sha256:"
        + hashlib.sha256(f"{RELEASE}\n{COMMIT}\n{API}\n".encode()).hexdigest(),
        "RELEASE_BUNDLE_ID": hybrid_bundle_id(RELEASE, COMMIT, API, STRUCTURAL),
        "DOCUMENT_RELEASE_BUNDLE_ID": document_bundle_id(
            RELEASE, COMMIT, API, STRUCTURAL, DOCUMENT, MODEL
        ),
    }


@pytest.mark.parametrize(
    ("artifact", "key", "value"),
    [
        ("run", "path", ".github/workflows/ci.yml"),
        ("run", "event", "workflow_run"),
        ("run", "head_branch", "draft"),
        ("run", "head_sha", "a" * 40),
        ("run", "run_attempt", 1),
        ("run", "head_repository", {"full_name": "fork/OpenVigil"}),
        ("run", "repository", {"full_name": "fork/OpenVigil"}),
        ("run", "conclusion", "failure"),
        ("jobs", "name", "build-not-for-release"),
        ("jobs", "run_id", 122),
        ("jobs", "run_attempt", 1),
        ("jobs", "head_sha", "a" * 40),
        ("jobs", "conclusion", "skipped"),
        ("jobs", "check_run_url", "https://api.github.com/repos/fork/OpenVigil/check-runs/654"),
        ("receipt", "release_id", "release-other"),
        ("receipt", "prepare_attempt", 1),
        ("receipt", "api_image_digest", "sha256:" + "0" * 64),
        ("receipt", "document_image_digest", STRUCTURAL),
        ("receipt", "model_manifest_sha256", "6" * 64),
        ("receipt", "ci_provenance_sha256", "7" * 64),
        ("receipt", "release_bundle_id", "sha256:" + "8" * 64),
        ("receipt", "document_release_bundle_id", "sha256:" + "8" * 64),
        ("receipt", "image_repository", IMAGE_REPOSITORY + ":latest"),
        ("receipt", "unexpected_env", "IMAGE_REF=fake"),
        ("ci-provenance", "run_attempt", 9),
        ("policy", "platform", "linux/arm64"),
    ],
)
def test_rejects_detached_preparation(candidate, monkeypatch, artifact, key, value):
    path = candidate[artifact]
    contents = json.loads(path.read_bytes())
    contents[key] = value
    path.write_text(json.dumps(contents) + "\n", encoding="utf-8")

    assert _invoke("verify", candidate, monkeypatch) == 1
    assert not candidate["output"].exists()


def test_rejects_ambiguous_attempt_jobs(candidate, monkeypatch):
    path = candidate["jobs"]
    path.write_text(path.read_text() * 2, encoding="utf-8")
    assert _invoke("verify", candidate, monkeypatch) == 1
    assert not candidate["output"].exists()


def test_rejects_qualifying_current_run_or_another_workflow_ref(candidate, monkeypatch):
    monkeypatch.setenv("OPENVIGIL_PREPARE_RUN_ID", "124")
    assert _invoke("verify", candidate, monkeypatch) == 1
    monkeypatch.setenv("OPENVIGIL_PREPARE_RUN_ID", "123")
    monkeypatch.setenv("GITHUB_WORKFLOW_REF", WORKFLOW_REF.replace("/main", "/draft"))
    assert _invoke("verify", candidate, monkeypatch) == 1
    assert not candidate["output"].exists()


def test_refuses_to_replace_existing_receipt_or_environment(candidate, monkeypatch):
    original = candidate["receipt"].read_bytes()
    assert _invoke("record", candidate, monkeypatch) == 1
    assert candidate["receipt"].read_bytes() == original

    assert _invoke("verify", candidate, monkeypatch) == 0
    verified = candidate["output"].read_bytes()
    assert _invoke("verify", candidate, monkeypatch) == 1
    assert candidate["output"].read_bytes() == verified
