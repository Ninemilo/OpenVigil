"""Parquet checkpoint records, schema identity and validation for reusable artifacts."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _sha256_json,
)
from windops_backend.benchmarks.care.artifact_utils import (
    sha256_file as _sha256_file,
)
from windops_backend.benchmarks.care.contract import (
    COLUMN_MAPPING_VERSION,
    DATASET_ID,
    DATASET_VERSION,
    DOI,
    LICENSE_URL,
)
from windops_backend.benchmarks.care.licensing import (
    verify_care_artifact_license,
)
from windops_backend.benchmarks.care.pipeline_runtime import (
    CHECKPOINT_SCHEMA_VERSION,
    CSV_BLOCK_SIZE_BYTES,
    FEATURE_SET_VERSION,
    PARQUET_COMPRESSION,
    PARQUET_COMPRESSION_LEVEL,
    PARQUET_LAYOUT_VERSION,
    PARQUET_ROW_GROUP_SIZE,
    PIPELINE_CONTRACT_VERSION,
    QUALITY_RULE_VERSION,
    CarePipelineError,
    _is_sha256,
)


@dataclass(frozen=True, slots=True)
class ChunkRecord:
    index: int
    relative_path: str
    row_count: int
    sha256: str

    def to_document(self) -> dict[str, Any]:
        return {
            "index": self.index,
            "relative_path": self.relative_path,
            "row_count": self.row_count,
            "sha256": self.sha256,
        }


@dataclass(frozen=True, slots=True)
class ParquetCheckpoint:
    job_id: str
    source_sha256: str
    farm: str
    event_id: int
    schema_sha256: str
    processed_rows: int
    chunks: tuple[ChunkRecord, ...]

    def to_document(self) -> dict[str, Any]:
        payload = {
            "schema_version": CHECKPOINT_SCHEMA_VERSION,
            "job_id": self.job_id,
            "source_sha256": self.source_sha256,
            "farm": self.farm,
            "event_id": self.event_id,
            "schema_sha256": self.schema_sha256,
            "processed_rows": self.processed_rows,
            "chunks": [item.to_document() for item in self.chunks],
        }
        return {**payload, "checkpoint_sha256": _sha256_json(payload)}

    @classmethod
    def from_path(cls, path: Path) -> ParquetCheckpoint:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, Mapping):
            raise CarePipelineError("Parquet checkpoint root must be an object")
        actual = raw.get("checkpoint_sha256")
        unsigned = {key: item for key, item in raw.items() if key != "checkpoint_sha256"}
        if (
            not isinstance(actual, str)
            or _sha256_json(unsigned) != actual
            or raw.get("schema_version") != CHECKPOINT_SCHEMA_VERSION
        ):
            raise CarePipelineError("Parquet checkpoint hash or schema is invalid")
        chunks_raw = raw.get("chunks")
        if not isinstance(chunks_raw, list):
            raise CarePipelineError("Parquet checkpoint chunks are malformed")
        try:
            chunks = tuple(
                ChunkRecord(
                    int(item["index"]),
                    str(item["relative_path"]),
                    int(item["row_count"]),
                    str(item["sha256"]),
                )
                for item in chunks_raw
                if isinstance(item, Mapping)
            )
            if len(chunks) != len(chunks_raw):
                raise CarePipelineError("Parquet checkpoint contains a malformed chunk")
            checkpoint = cls(
                str(raw["job_id"]),
                str(raw["source_sha256"]),
                str(raw["farm"]),
                int(raw["event_id"]),
                str(raw["schema_sha256"]),
                int(raw["processed_rows"]),
                chunks,
            )
            if (
                not checkpoint.job_id.strip()
                or not _is_sha256(checkpoint.source_sha256)
                or not _is_sha256(checkpoint.schema_sha256)
                or checkpoint.farm not in {"A", "B", "C"}
                or not 0 <= checkpoint.event_id <= 94
                or checkpoint.processed_rows < 1
                or [chunk.index for chunk in chunks] != list(range(len(chunks)))
                or sum(chunk.row_count for chunk in chunks) != checkpoint.processed_rows
            ):
                raise CarePipelineError("Parquet checkpoint semantics are invalid")
            for chunk in chunks:
                relative = PurePosixPath(chunk.relative_path)
                if (
                    relative.is_absolute()
                    or ".." in relative.parts
                    or not relative.parts
                    or relative.parts[0] != "chunks"
                    or chunk.row_count < 1
                    or not _is_sha256(chunk.sha256)
                ):
                    raise CarePipelineError("Parquet checkpoint chunk semantics are invalid")
            return checkpoint
        except (KeyError, TypeError, ValueError) as exc:
            raise CarePipelineError("Parquet checkpoint is malformed") from exc


@dataclass(frozen=True, slots=True)
class ParquetArtifact:
    local_path: Path
    manifest_path: Path
    artifact_uri: str
    content_sha256: str
    schema_sha256: str
    row_count: int
    row_group_count: int
    source_sha256: str
    source_dataset_sha256: str
    peak_record_batch_bytes: int
    peak_arrow_allocated_bytes: int
    elapsed_seconds: float


def _schema_hash(schema: Any) -> str:
    return hashlib.sha256(schema.remove_metadata().serialize().to_pybytes()).hexdigest()


def _canonical_parquet_schema(arrow: Any, source_schema: Any) -> Any:
    """Freeze timestamp precision so chunk readback cannot drift across Parquet boundaries."""

    fields = [
        field.with_type(arrow.timestamp("ms")) if arrow.types.is_timestamp(field.type) else field
        for field in source_schema
    ]
    return arrow.schema(fields)


def _validate_existing_artifact(
    final_path: Path,
    manifest_path: Path,
    *,
    farm: str | None = None,
    event_id: int | None = None,
    parquet_module: Any | None = None,
    selected_columns: Sequence[str] | None = None,
    model_input_columns: Sequence[str] | None = None,
    csv_block_size_bytes: int = CSV_BLOCK_SIZE_BYTES,
) -> ParquetArtifact | None:
    if not final_path.exists() and not manifest_path.exists():
        return None
    if not final_path.is_file() or not manifest_path.is_file():
        raise CarePipelineError("partial final Parquet artifact exists without its manifest")
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(raw, Mapping):
        raise CarePipelineError("Parquet manifest root must be an object")
    manifest_hash = raw.get("manifest_sha256")
    unsigned = {key: item for key, item in raw.items() if key != "manifest_sha256"}
    if not isinstance(manifest_hash, str) or _sha256_json(unsigned) != manifest_hash:
        raise CarePipelineError("Parquet manifest hash mismatch")
    try:
        content_hash = str(raw.get("content_sha256", ""))
        schema_sha256 = str(raw.get("schema_sha256", ""))
        source_sha256 = str(raw.get("source_sha256", ""))
        row_count = int(raw.get("row_count", 0))
        row_group_count = int(raw.get("row_group_count", 0))
        manifest_columns = raw["columns"]
        manifest_model_inputs = raw["model_input_columns"]
        manifest_metadata_columns = raw["metadata_columns"]
        license_metadata = raw["license"]
        resource_stats = raw["resource_stats"]
        if (
            not isinstance(resource_stats, Mapping)
            or not isinstance(manifest_columns, list)
            or not all(isinstance(item, str) for item in manifest_columns)
            or not isinstance(manifest_model_inputs, list)
            or not all(isinstance(item, str) for item in manifest_model_inputs)
            or not isinstance(manifest_metadata_columns, list)
            or not all(isinstance(item, str) for item in manifest_metadata_columns)
            or not isinstance(license_metadata, Mapping)
        ):
            raise TypeError
        if (
            raw.get("schema_version") != PIPELINE_CONTRACT_VERSION
            or raw.get("layout_version") != PARQUET_LAYOUT_VERSION
            or raw.get("dataset_id") != DATASET_ID
            or raw.get("dataset_version") != DATASET_VERSION
            or raw.get("compression") != PARQUET_COMPRESSION
            or raw.get("compression_level") != PARQUET_COMPRESSION_LEVEL
            or raw.get("row_group_size") != PARQUET_ROW_GROUP_SIZE
            or int(raw.get("csv_block_size_bytes", CSV_BLOCK_SIZE_BYTES)) != csv_block_size_bytes
            or not _is_sha256(content_hash)
            or not _is_sha256(schema_sha256)
            or not _is_sha256(source_sha256)
            or not _is_sha256(str(raw.get("source_dataset_sha256", "")))
            or row_count < 1
            or row_group_count != (row_count + PARQUET_ROW_GROUP_SIZE - 1) // PARQUET_ROW_GROUP_SIZE
            or int(raw.get("column_count", 0)) != len(manifest_columns)
            or len(manifest_columns) != len(set(manifest_columns))
            or (farm is not None and raw.get("farm") != farm)
            or (event_id is not None and raw.get("event_id") != event_id)
            or (selected_columns is not None and tuple(manifest_columns) != tuple(selected_columns))
            or tuple(manifest_model_inputs) != tuple(model_input_columns or ())
            or not set(manifest_model_inputs).issubset(manifest_columns)
            or manifest_metadata_columns
            != [column for column in manifest_columns if column not in manifest_model_inputs]
            or raw.get("column_selection_sha256")
            != _sha256_json(
                {
                    "columns": manifest_columns,
                    "model_input_columns": manifest_model_inputs,
                }
            )
        ):
            raise CarePipelineError("Parquet manifest semantics are invalid")
        try:
            verify_care_artifact_license(
                license_metadata,
                artifact_type="wide-standard-parquet",
                source_dataset_sha256=str(raw["source_dataset_sha256"]),
                source_artifact_sha256=source_sha256,
                transformation_versions={
                    "column_mapping": COLUMN_MAPPING_VERSION,
                    "feature_set": FEATURE_SET_VERSION,
                    "pipeline": PIPELINE_CONTRACT_VERSION,
                    "quality_rules": QUALITY_RULE_VERSION,
                },
            )
        except (KeyError, ValueError) as exc:
            raise CarePipelineError("Parquet artifact license metadata is invalid") from exc
        peak_record_batch_bytes = int(resource_stats["peak_record_batch_bytes"])
        peak_arrow_allocated_bytes = int(resource_stats["peak_arrow_allocated_bytes"])
        elapsed_seconds = float(resource_stats["elapsed_seconds"])
    except (KeyError, TypeError, ValueError) as exc:
        raise CarePipelineError("Parquet manifest semantics are invalid") from exc
    if _sha256_file(final_path) != content_hash:
        raise CarePipelineError("existing Parquet artifact content hash mismatch")
    if parquet_module is not None:
        parquet_file = parquet_module.ParquetFile(final_path)
        try:
            parquet_metadata = parquet_file.schema_arrow.metadata or {}
            try:
                embedded_license = json.loads(
                    parquet_metadata[b"care.artifact_license_json"].decode("utf-8")
                )
            except (KeyError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise CarePipelineError(
                    "Parquet artifact is missing embedded CARE license metadata"
                ) from exc
            if (
                int(parquet_file.metadata.num_rows) != row_count
                or int(parquet_file.num_row_groups) != row_group_count
                or _schema_hash(parquet_file.schema_arrow) != schema_sha256
                or list(parquet_file.schema_arrow.names) != manifest_columns
                or embedded_license != dict(license_metadata)
                or parquet_metadata.get(b"care.license_url") != LICENSE_URL.encode()
                or parquet_metadata.get(b"care.doi") != DOI.encode()
                or parquet_metadata.get(b"care.content_sha256_location")
                != b"immutable sidecar manifest and object key"
                or any(
                    parquet_file.metadata.row_group(group_index).num_rows
                    != (
                        PARQUET_ROW_GROUP_SIZE
                        if group_index < parquet_file.num_row_groups - 1
                        else row_count - PARQUET_ROW_GROUP_SIZE * (parquet_file.num_row_groups - 1)
                    )
                    or any(
                        parquet_file.metadata.row_group(group_index)
                        .column(column_index)
                        .compression.lower()
                        != PARQUET_COMPRESSION
                        for column_index in range(
                            parquet_file.metadata.row_group(group_index).num_columns
                        )
                    )
                    for group_index in range(parquet_file.num_row_groups)
                )
            ):
                raise CarePipelineError("Parquet physical metadata differs from its manifest")
        finally:
            parquet_file.close()
    return ParquetArtifact(
        final_path,
        manifest_path,
        str(raw["artifact_uri"]),
        content_hash,
        schema_sha256,
        row_count,
        row_group_count,
        source_sha256,
        str(raw["source_dataset_sha256"]),
        peak_record_batch_bytes,
        peak_arrow_allocated_bytes,
        elapsed_seconds,
    )
