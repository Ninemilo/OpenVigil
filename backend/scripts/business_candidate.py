"""Identify the backend source and production build shared by business CI scenarios."""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHA256 = re.compile(r"[0-9a-f]{64}")


def tree_sha256(directory: Path, pattern: str = "*", *, root: Path = ROOT) -> dict[str, str]:
    files: dict[str, str] = {}
    for path in directory.rglob(pattern):
        if path.is_symlink():
            raise ValueError("Business candidate contains a linked file or directory")
        if path.is_file():
            files[path.relative_to(root).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return files


def candidate_fingerprint(report: Mapping[str, object]) -> str:
    manifests = {}
    for field, prefix, entry in (
        ("backend_source_sha256", "backend/src/", "backend/src/windops_backend/__init__.py"),
        ("build_artifacts_sha256", "dist/", "dist/server/index.js"),
    ):
        manifest = report.get(field)
        if (
            not isinstance(manifest, dict)
            or entry not in manifest
            or any(
                not isinstance(path, str)
                or not path.startswith(prefix)
                or "\\" in path
                or any(part in {"", ".", ".."} for part in path.split("/"))
                or not isinstance(digest, str)
                or SHA256.fullmatch(digest) is None
                for path, digest in manifest.items()
            )
        ):
            raise ValueError(f"invalid business candidate manifest: {field}")
        manifests[field] = manifest
    canonical = json.dumps(manifests, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(canonical).hexdigest()


if __name__ == "__main__":
    print(
        candidate_fingerprint(
            {
                "backend_source_sha256": tree_sha256(ROOT / "backend" / "src", "*.py"),
                "build_artifacts_sha256": tree_sha256(ROOT / "dist"),
            }
        )
    )
