"""Immutable CARE files, archive identity and bounded references shared by imports."""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Mapping
from pathlib import Path, PurePosixPath
from typing import Any, cast
from uuid import uuid4

from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _canonical_hash,
)
from windops_backend.benchmarks.care.artifact_utils import (
    sha256_file,
)
from windops_backend.benchmarks.care.pipeline_runtime import (
    CarePipelineError,
    ImmutableArtifactStore,
)

_sha256_file = sha256_file


TRUTH_ACCESS_SCOPE = "benchmark-evaluation-truth"


SOURCE_CONTRACT_URI = "care://v6/reports/source-contract/manifest.json"


class CareMinimalImportError(CarePipelineError):
    """Raised when the A-farm minimal import fails a closed contract boundary."""


def _hash_archive(path: Path) -> dict[str, int | str]:
    sha256 = hashlib.sha256()
    md5 = hashlib.md5(usedforsecurity=False)
    size_bytes = 0
    with path.open("rb") as stream:
        while chunk := stream.read(4 * 1024 * 1024):
            size_bytes += len(chunk)
            sha256.update(chunk)
            md5.update(chunk)
    return {
        "size_bytes": size_bytes,
        "md5": md5.hexdigest(),
        "sha256": sha256.hexdigest(),
    }


def _json_document_bytes(payload: Mapping[str, Any]) -> tuple[dict[str, Any], bytes]:
    document = {**payload, "document_sha256": _canonical_hash(payload)}
    content = (json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode(
        "utf-8"
    )
    return document, content


def _write_immutable_bytes(path: Path, content: bytes) -> bool:
    """Write once; return True when identical content already existed."""

    if path.exists():
        if not path.is_file() or path.read_bytes() != content:
            raise CareMinimalImportError(f"immutable artifact conflicts with existing path: {path}")
        return True
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid4().hex}.partial")
    try:
        with temporary.open("xb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        try:
            os.link(temporary, path)
        except FileExistsError:
            if path.read_bytes() != content:
                raise CareMinimalImportError(
                    f"immutable artifact concurrently received different content: {path}"
                ) from None
    finally:
        temporary.unlink(missing_ok=True)
    return False


def _relative_path(root: Path, path: Path) -> str:
    resolved = path.resolve()
    if not resolved.is_relative_to(root):
        raise CareMinimalImportError("derived artifact escaped the configured output root")
    return str(resolved.relative_to(root)).replace("\\", "/")


def _artifact_reference(
    *,
    output_root: Path,
    path: Path,
    artifact_uri: str,
    file_sha256: str,
    document_sha256: str | None = None,
) -> dict[str, Any]:
    reference: dict[str, Any] = {
        "local_relative_path": _relative_path(output_root, path),
        "artifact_uri": artifact_uri,
        "file_sha256": file_sha256,
        "size_bytes": path.stat().st_size,
    }
    if document_sha256 is not None:
        reference["document_sha256"] = document_sha256
    return reference


def _publish_json(
    *,
    output_root: Path,
    local_path: Path,
    payload: Mapping[str, Any],
    object_key_prefix: str,
    artifact_store: ImmutableArtifactStore | None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    document, content = _json_document_bytes(payload)
    _write_immutable_bytes(local_path, content)
    file_sha256 = hashlib.sha256(content).hexdigest()
    object_key = f"{object_key_prefix}.sha256-{file_sha256}.json"
    artifact_uri = (
        artifact_store.put_immutable(
            object_key,
            local_path,
            file_sha256,
            content_type="application/json",
        )
        if artifact_store is not None
        else local_path.resolve().as_uri()
    )
    return document, _artifact_reference(
        output_root=output_root,
        path=local_path,
        artifact_uri=artifact_uri,
        file_sha256=file_sha256,
        document_sha256=str(document["document_sha256"]),
    )


def _verify_archive(source_archive_path: Path, manifest: Mapping[str, Any]) -> dict[str, Any]:
    expected = manifest["source"]["zip"]
    actual = _hash_archive(source_archive_path.resolve(strict=True))
    if (
        actual["size_bytes"] != int(expected["size_bytes"])
        or actual["md5"] != expected["md5"]
        or actual["sha256"] != expected["sha256"]
    ):
        raise CareMinimalImportError("source archive differs from the immutable CARE manifest")
    return actual


def _verify_reference(output_root: Path, reference: Mapping[str, Any]) -> None:
    relative = reference.get("local_relative_path")
    if (
        not isinstance(relative, str)
        or PurePosixPath(relative).is_absolute()
        or ".." in PurePosixPath(relative).parts
    ):
        raise CareMinimalImportError("derived artifact reference path is unsafe")
    path = (output_root / Path(*PurePosixPath(relative).parts)).resolve()
    if not path.is_relative_to(output_root) or not path.is_file():
        raise CareMinimalImportError("derived artifact reference is missing")
    if _sha256_file(path) != reference.get("file_sha256") or path.stat().st_size != int(
        reference.get("size_bytes", -1)
    ):
        raise CareMinimalImportError("derived artifact reference content changed")


def _source_file_record(manifest: Mapping[str, Any], relative_path: str) -> Mapping[str, Any]:
    matches = [
        item for item in manifest.get("csv_files", []) if item.get("relative_path") == relative_path
    ]
    if len(matches) != 1:
        raise CareMinimalImportError(f"source file inventory is missing {relative_path}")
    if not isinstance(matches[0], Mapping):
        raise CareMinimalImportError(f"source file inventory is malformed for {relative_path}")
    return cast(Mapping[str, Any], matches[0])
