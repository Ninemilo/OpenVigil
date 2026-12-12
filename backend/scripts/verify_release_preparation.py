"""Record and verify a protected release's already-published image identities."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from windops_backend.operations.document_identity import document_bundle_id
from windops_backend.operations.hybrid_identity import hybrid_bundle_id
from windops_backend.operations.release_evidence import release_evidence_set_id

SCHEMA = "openvigil.release-preparation.v1"
WORKFLOW = ".github/workflows/release.yml"
JOB = "build-sign-and-qualify"
IMAGE_KEYS = ("IMAGE_DIGEST", "STRUCTURAL_IMAGE_DIGEST", "DOCUMENT_IMAGE_DIGEST")
MAX_RECEIPT_BYTES = 16 * 1024
MAX_API_BYTES = 2 * 1024 * 1024


def _positive_number(raw: str) -> int:
    if re.fullmatch(r"[1-9][0-9]{0,19}", raw) is None:
        raise ValueError("workflow run IDs and attempts must be positive decimal integers")
    return int(raw)


def _sha256(raw: str) -> bool:
    return re.fullmatch(r"[0-9a-f]{64}", raw) is not None and raw != "0" * 64


def _read_file(path: Path, limit: int = MAX_RECEIPT_BYTES) -> bytes:
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"required metadata file is missing or linked: {path.name}")
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    if not 0 < len(raw) <= limit:
        raise ValueError(f"metadata file is empty or oversized: {path.name}")
    return raw


def _unique_fields(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("metadata contains duplicate JSON fields")
        result[key] = value
    return result


def _object(raw: bytes) -> dict[str, Any]:
    parsed = json.loads(raw, object_pairs_hook=_unique_fields)
    if not isinstance(parsed, dict):
        raise ValueError("metadata is not a JSON object")
    return parsed


def _casefold_matches(actual: Any, expected: str) -> bool:
    return isinstance(actual, str) and actual.casefold() == expected.casefold()


def _bindings(env: Mapping[str, str], policy: Path, ci_provenance: Path) -> dict[str, Any]:
    repository = env["GITHUB_REPOSITORY"]
    workflow_ref = env["GITHUB_WORKFLOW_REF"]
    if (
        re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+", repository) is None
        or repository.split("/")[1] in {".", ".."}
        or workflow_ref != f"{repository}/{WORKFLOW}@refs/heads/main"
    ):
        raise ValueError("release preparation requires this repository's main release workflow")
    image_repository = env["IMAGE_REPOSITORY"]
    if (
        re.fullmatch(r"ghcr\.io/[a-z0-9][a-z0-9._-]*(?:/[a-z0-9][a-z0-9._-]*)+", image_repository)
        is None
    ):
        raise ValueError("release images require a canonical GHCR repository")
    document_inputs = env["WINDOPS_DOCUMENT_INPUTS_SHA256"]
    model_manifest = env["WINDOPS_DOCUMENT_MODEL_MANIFEST_SHA256"]
    if not _sha256(document_inputs) or not _sha256(model_manifest):
        raise ValueError("document input and model manifest digests must be immutable")

    raw_provenance = _read_file(ci_provenance)
    provenance = _object(raw_provenance)
    commit, release = env["GITHUB_SHA"], env["RELEASE_ID"]
    if (
        provenance.get("schema") != "openvigil.business-release-evidence.v1"
        or not _casefold_matches(provenance.get("repository"), repository)
        or provenance.get("commit_sha") != commit
        or provenance.get("release_id") != release
    ):
        raise ValueError("prior CI provenance does not belong to this release")

    return {
        "schema": SCHEMA,
        "repository": repository,
        "workflow_ref": workflow_ref,
        "commit_sha": commit,
        "release_id": release,
        "image_repository": image_repository,
        "document_inputs_sha256": document_inputs,
        "model_manifest_sha256": model_manifest,
        "release_policy_sha256": hashlib.sha256(_read_file(policy)).hexdigest(),
        "ci_provenance_sha256": hashlib.sha256(raw_provenance).hexdigest(),
    }


def _identity(
    bindings: dict[str, Any], run_id: int, attempt: int, images: tuple[str, str, str]
) -> dict[str, Any]:
    release, commit = bindings["release_id"], bindings["commit_sha"]
    api, structural, document = images
    return {
        **bindings,
        "prepare_run_id": run_id,
        "prepare_attempt": attempt,
        "api_image_digest": api,
        "structural_image_digest": structural,
        "document_image_digest": document,
        "evidence_set_id": release_evidence_set_id(release, commit, api),
        "release_bundle_id": hybrid_bundle_id(release, commit, api, structural),
        "document_release_bundle_id": document_bundle_id(
            release, commit, api, structural, document, bindings["model_manifest_sha256"]
        ),
    }


def _verify_producer(
    run: dict[str, Any],
    jobs: list[dict[str, Any]],
    repository: str,
    commit: str,
    run_id: int,
    attempt: int,
) -> None:
    required_run = {
        "id": run_id,
        "run_attempt": attempt,
        "head_sha": commit,
        "head_branch": "main",
        "event": "workflow_dispatch",
        "status": "completed",
        "conclusion": "success",
        "name": "release-candidate",
    }
    if (
        type(run.get("id")) is not int
        or type(run.get("run_attempt")) is not int
        or any(run.get(key) != value for key, value in required_run.items())
        or run.get("path") not in (WORKFLOW, f"{WORKFLOW}@main", f"{WORKFLOW}@refs/heads/main")
        or any(
            not isinstance(run.get(key), dict)
            or not _casefold_matches(run[key].get("full_name"), repository)
            for key in ("repository", "head_repository")
        )
    ):
        raise ValueError(
            "preparation requires a successful same-commit release workflow run attempt"
        )

    matches = [job for job in jobs if job.get("name") == JOB]
    if len(matches) != 1:
        raise ValueError("preparation job is absent or ambiguous in the selected attempt")
    job = matches[0]
    job_id = job.get("id")
    job_attempt = job.get("run_attempt", attempt)
    check_url = job.get("check_run_url")
    if (
        type(job_id) is not int
        or job_id <= 0
        or type(job.get("run_id")) is not int
        or job.get("run_id") != run_id
        or type(job_attempt) is not int
        or job_attempt != attempt
        or job.get("head_sha") != commit
        or job.get("head_branch") != "main"
        or job.get("workflow_name") != "release-candidate"
        or job.get("status") != "completed"
        or job.get("conclusion") != "success"
        or not _casefold_matches(
            job.get("run_url"), f"https://api.github.com/repos/{repository}/actions/runs/{run_id}"
        )
        or not isinstance(check_url, str)
        or re.fullmatch(
            rf"https://api\.github\.com/repos/{re.escape(repository)}/check-runs/[1-9][0-9]*",
            check_url,
            re.IGNORECASE,
        )
        is None
    ):
        raise ValueError("preparation job is not the successful job for this commit and attempt")


def _verified_environment(identity: dict[str, Any]) -> dict[str, str]:
    repo = identity["image_repository"]
    api, structural, document = (
        identity["api_image_digest"],
        identity["structural_image_digest"],
        identity["document_image_digest"],
    )
    return {
        "IMAGE_DIGEST": api,
        "IMAGE_REF": f"{repo}@{api}",
        "STRUCTURAL_IMAGE_DIGEST": structural,
        "STRUCTURAL_IMAGE_REF": f"{repo}-structural@{structural}",
        "DOCUMENT_IMAGE_DIGEST": document,
        "DOCUMENT_IMAGE_REF": f"{repo}-document@{document}",
        "RELEASE_BUNDLE_ID": identity["release_bundle_id"],
        "DOCUMENT_RELEASE_BUNDLE_ID": identity["document_release_bundle_id"],
        "EVIDENCE_SET_ID": identity["evidence_set_id"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    record, verify = modes.add_parser("record"), modes.add_parser("verify")
    for mode in (record, verify):
        for option in ("receipt", "policy", "ci-provenance"):
            mode.add_argument(f"--{option}", type=Path, required=True)
    for option in ("run", "jobs", "output"):
        verify.add_argument(f"--{option}", type=Path, required=True)
    args = parser.parse_args()

    try:
        current_run = _positive_number(os.environ["GITHUB_RUN_ID"])
        current_attempt = _positive_number(os.environ["GITHUB_RUN_ATTEMPT"])
        bindings = _bindings(os.environ, args.policy, args.ci_provenance)
        if args.mode == "record":
            api, structural, document = (os.environ[key] for key in IMAGE_KEYS)
            receipt = _identity(bindings, current_run, current_attempt, (api, structural, document))
            with args.receipt.open("x", encoding="utf-8", newline="\n") as output:
                json.dump(receipt, output, indent=2, sort_keys=True)
                output.write("\n")
            return 0

        producer_run = _positive_number(os.environ["OPENVIGIL_PREPARE_RUN_ID"])
        producer_attempt = _positive_number(os.environ["OPENVIGIL_PREPARE_ATTEMPT"])
        if producer_run == current_run:
            raise ValueError("qualification requires a prior preparation run")
        _verify_producer(
            _object(_read_file(args.run, MAX_API_BYTES)),
            [
                _object(line)
                for line in _read_file(args.jobs, MAX_API_BYTES).splitlines()
                if line.strip()
            ],
            bindings["repository"],
            bindings["commit_sha"],
            producer_run,
            producer_attempt,
        )
        receipt = _object(_read_file(args.receipt))
        api, structural, document = (
            receipt["api_image_digest"],
            receipt["structural_image_digest"],
            receipt["document_image_digest"],
        )
        expected = _identity(bindings, producer_run, producer_attempt, (api, structural, document))
        if (
            type(receipt.get("prepare_run_id")) is not int
            or type(receipt.get("prepare_attempt")) is not int
            or receipt != expected
        ):
            raise ValueError("prepared images do not match the selected release and CI provenance")
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            for key, value in _verified_environment(expected).items():
                output.write(f"{key}={value}\n")
    except (KeyError, OSError, TypeError, ValueError) as exc:
        print(f"release preparation failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
