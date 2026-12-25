from __future__ import annotations

import argparse
import json
import os
import shutil
import time
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

import windops_backend.benchmarks.care.pipeline_checkpoint as _checkpoint
import windops_backend.benchmarks.care.pipeline_probes as _probes
import windops_backend.benchmarks.care.pipeline_runtime as _pipeline_runtime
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
    LICENSE_NAME,
    METADATA_COLUMNS,
)
from windops_backend.benchmarks.care.licensing import (
    build_care_artifact_license,
)
from windops_backend.benchmarks.care.pipeline_checkpoint import (
    _canonical_parquet_schema,
    _schema_hash,
    _validate_existing_artifact,
)

# Keep the public pipeline API bound to the original classes and functions.
ChunkRecord = _checkpoint.ChunkRecord
ParquetArtifact = _checkpoint.ParquetArtifact
ParquetCheckpoint = _checkpoint.ParquetCheckpoint

BoundedScanResult = _probes.BoundedScanResult
ColumnProjectionResult = _probes.ColumnProjectionResult
probe_care_csv_bounded = _probes.probe_care_csv_bounded
verify_parquet_column_projection = _probes.verify_parquet_column_projection
write_bounded_probe = _probes.write_bounded_probe

PIPELINE_CONTRACT_VERSION = _pipeline_runtime.PIPELINE_CONTRACT_VERSION
PARQUET_LAYOUT_VERSION = _pipeline_runtime.PARQUET_LAYOUT_VERSION
JOB_STATE_SCHEMA_VERSION = _pipeline_runtime.JOB_STATE_SCHEMA_VERSION
CHECKPOINT_SCHEMA_VERSION = _pipeline_runtime.CHECKPOINT_SCHEMA_VERSION
PARQUET_COMPRESSION = _pipeline_runtime.PARQUET_COMPRESSION
PARQUET_COMPRESSION_LEVEL = _pipeline_runtime.PARQUET_COMPRESSION_LEVEL
PARQUET_ROW_GROUP_SIZE = _pipeline_runtime.PARQUET_ROW_GROUP_SIZE
CSV_BLOCK_SIZE_BYTES = _pipeline_runtime.CSV_BLOCK_SIZE_BYTES
COPY_BUFFER_BYTES = _pipeline_runtime.COPY_BUFFER_BYTES
MAX_JOB_ATTEMPTS = _pipeline_runtime.MAX_JOB_ATTEMPTS
QUALITY_RULE_VERSION = _pipeline_runtime.QUALITY_RULE_VERSION
FEATURE_SET_VERSION = _pipeline_runtime.FEATURE_SET_VERSION
CarePipelineError = _pipeline_runtime.CarePipelineError
BenchmarkJobCancelled = _pipeline_runtime.BenchmarkJobCancelled
RetryableBenchmarkError = _pipeline_runtime.RetryableBenchmarkError
_is_sha256 = _pipeline_runtime._is_sha256
_normalize_column_selection = _pipeline_runtime._normalize_column_selection
_validate_job_id = _pipeline_runtime._validate_job_id
_atomic_json = _pipeline_runtime._atomic_json
_project_local_output = _pipeline_runtime._project_local_output
BenchmarkDependencyVersions = _pipeline_runtime.BenchmarkDependencyVersions
load_benchmark_dependencies = _pipeline_runtime.load_benchmark_dependencies
benchmark_dependency_versions = _pipeline_runtime.benchmark_dependency_versions
CareObjectStorageLayout = _pipeline_runtime.CareObjectStorageLayout
ImmutableArtifactStore = _pipeline_runtime.ImmutableArtifactStore
_safe_object_key = _pipeline_runtime._safe_object_key
LocalImmutableArtifactStore = _pipeline_runtime.LocalImmutableArtifactStore
MinioImmutableArtifactStore = _pipeline_runtime.MinioImmutableArtifactStore
BenchmarkJobState = _pipeline_runtime.BenchmarkJobState
FileBenchmarkJobControl = _pipeline_runtime.FileBenchmarkJobControl


def convert_care_csv_to_parquet(
    source_path: Path,
    output_root: Path,
    *,
    job_id: str,
    farm: str,
    event_id: int,
    artifact_store: ImmutableArtifactStore | None = None,
    object_layout: CareObjectStorageLayout | None = None,
    job_control: FileBenchmarkJobControl | None = None,
    expected_source_sha256: str | None = None,
    source_dataset_sha256: str | None = None,
    stop_after_chunks: int | None = None,
    selected_columns: Sequence[str] | None = None,
    model_input_columns: Sequence[str] | None = None,
    csv_block_size_bytes: int = CSV_BLOCK_SIZE_BYTES,
) -> ParquetArtifact:
    """Convert a semicolon CARE event in bounded batches with durable chunk checkpoints."""

    if farm not in {"A", "B", "C"} or not 0 <= event_id <= 94:
        raise CarePipelineError("Parquet import has an invalid CARE event identity")
    if not 64 * 1024 <= csv_block_size_bytes <= 16 * 1024 * 1024:
        raise CarePipelineError("CSV block size must be between 64 KiB and 16 MiB")
    _validate_job_id(job_id)
    source_path, output_root = _project_local_output(source_path, output_root)
    selected, model_inputs = _normalize_column_selection(
        source_path,
        selected_columns,
        model_input_columns,
    )
    arrow, csv_module, parquet_module = load_benchmark_dependencies()
    destination_dir = (
        output_root
        / DATASET_ID
        / DATASET_VERSION
        / "standard"
        / f"farm={farm}"
        / f"event={event_id}"
    )
    final_path = destination_dir / "data.parquet"
    manifest_path = destination_dir / "manifest.json"
    source_sha256 = _sha256_file(source_path)
    if expected_source_sha256 and source_sha256 != expected_source_sha256.lower():
        raise CarePipelineError("source file SHA-256 differs from the immutable manifest")
    dataset_sha256 = source_dataset_sha256 or source_sha256
    if not _is_sha256(dataset_sha256):
        raise CarePipelineError("source dataset SHA-256 is invalid")
    projected_model_only = selected is not None and set(selected) == {
        *model_inputs,
        *METADATA_COLUMNS,
    }
    artifact_license = build_care_artifact_license(
        artifact_type="wide-standard-parquet",
        changes_made=(
            (
                "Converted the immutable semicolon CSV to projected, ZSTD-compressed wide "
                "Parquet; source values were preserved and non-approved statistics were omitted."
            )
            if projected_model_only
            else (
                "Converted the immutable semicolon CSV to ZSTD-compressed wide Parquet; "
                "all mapped signal columns and source values were preserved, while only "
                "metadata-approved Avg columns were designated as model inputs."
            )
        ),
        source_dataset_sha256=dataset_sha256,
        source_artifact_sha256=source_sha256,
        transformation_versions={
            "column_mapping": COLUMN_MAPPING_VERSION,
            "feature_set": FEATURE_SET_VERSION,
            "pipeline": PIPELINE_CONTRACT_VERSION,
            "quality_rules": QUALITY_RULE_VERSION,
        },
    )
    existing = _validate_existing_artifact(
        final_path,
        manifest_path,
        farm=farm,
        event_id=event_id,
        parquet_module=parquet_module,
        selected_columns=selected,
        model_input_columns=model_inputs,
        csv_block_size_bytes=csv_block_size_bytes,
    )
    if existing is not None:
        if existing.source_sha256 != source_sha256:
            raise CarePipelineError("existing immutable artifact belongs to another source")
        if existing.source_dataset_sha256 != dataset_sha256:
            raise CarePipelineError("existing immutable artifact belongs to another dataset")
        return existing

    started = time.perf_counter()
    work_dir = output_root / ".work" / job_id
    chunks_dir = work_dir / "chunks"
    checkpoint_path = work_dir / "checkpoint.json"
    chunks_dir.mkdir(parents=True, exist_ok=True)

    checkpoint: ParquetCheckpoint | None = None
    if checkpoint_path.is_file():
        checkpoint = ParquetCheckpoint.from_path(checkpoint_path)
        if (
            checkpoint.job_id != job_id
            or checkpoint.source_sha256 != source_sha256
            or checkpoint.farm != farm
            or checkpoint.event_id != event_id
        ):
            raise CarePipelineError("checkpoint identity differs from the requested import")
        for chunk in checkpoint.chunks:
            chunk_path = work_dir / chunk.relative_path
            if not chunk_path.is_file() or _sha256_file(chunk_path) != chunk.sha256:
                raise CarePipelineError("checkpoint chunk is absent or corrupted")

    try:
        reader = csv_module.open_csv(
            str(source_path),
            read_options=csv_module.ReadOptions(
                block_size=csv_block_size_bytes,
                use_threads=False,
            ),
            parse_options=csv_module.ParseOptions(delimiter=";"),
            convert_options=csv_module.ConvertOptions(
                strings_can_be_null=False,
                include_columns=list(selected) if selected is not None else None,
            ),
        )
    except Exception as exc:
        raise CarePipelineError("selected CARE columns could not be read") from exc
    if selected is not None and tuple(reader.schema.names) != selected:
        raise CarePipelineError("selected CARE columns changed order during CSV projection")
    schema = _canonical_parquet_schema(arrow, reader.schema)
    schema_sha256 = _schema_hash(schema)
    arrow_allocation_baseline = int(arrow.total_allocated_bytes())
    if checkpoint is not None and checkpoint.schema_sha256 != schema_sha256:
        raise CarePipelineError("checkpoint schema differs from the current source")
    chunks = list(checkpoint.chunks if checkpoint else ())
    processed_rows = checkpoint.processed_rows if checkpoint else 0
    peak_batch_bytes = 0
    peak_arrow_bytes = 0
    try:
        for batch_index, batch in enumerate(reader):
            peak_batch_bytes = max(peak_batch_bytes, int(batch.nbytes))
            peak_arrow_bytes = max(
                peak_arrow_bytes,
                max(0, int(arrow.total_allocated_bytes()) - arrow_allocation_baseline),
            )
            if batch_index < len(chunks):
                if int(batch.num_rows) != chunks[batch_index].row_count:
                    raise CarePipelineError("resumed CSV batch no longer matches its checkpoint")
                continue
            if job_control is not None:
                job_control.cancellation_point()
            chunk_path = chunks_dir / f"chunk-{batch_index:08d}.parquet"
            partial = chunk_path.with_suffix(".parquet.partial")
            try:
                table = arrow.Table.from_batches([batch])
                if not table.schema.equals(schema, check_metadata=False):
                    table = table.cast(schema, safe=True)
                parquet_module.write_table(
                    table,
                    partial,
                    compression=PARQUET_COMPRESSION,
                    compression_level=PARQUET_COMPRESSION_LEVEL,
                    row_group_size=PARQUET_ROW_GROUP_SIZE,
                    write_statistics=True,
                )
                os.replace(partial, chunk_path)
            finally:
                partial.unlink(missing_ok=True)
            chunk = ChunkRecord(
                batch_index,
                str(chunk_path.relative_to(work_dir)).replace("\\", "/"),
                int(batch.num_rows),
                _sha256_file(chunk_path),
            )
            chunks.append(chunk)
            processed_rows += chunk.row_count
            checkpoint = ParquetCheckpoint(
                job_id,
                source_sha256,
                farm,
                event_id,
                schema_sha256,
                processed_rows,
                tuple(chunks),
            )
            _atomic_json(checkpoint_path, checkpoint.to_document())
            if job_control is not None:
                job_control.heartbeat(
                    completed=processed_rows,
                    total=None,
                    current_file=str(source_path),
                    checkpoint_path=str(checkpoint_path),
                    resource_stats={
                        "peak_record_batch_bytes": peak_batch_bytes,
                        "peak_arrow_allocated_bytes": peak_arrow_bytes,
                    },
                )
            if stop_after_chunks is not None and len(chunks) >= stop_after_chunks:
                raise BenchmarkJobCancelled("test stop after durable chunk boundary")

        if not chunks:
            raise CarePipelineError("CARE event CSV contains no data rows")
        destination_dir.mkdir(parents=True, exist_ok=True)
        final_partial = final_path.with_suffix(".parquet.partial")
        metadata = {
            b"care.pipeline_contract_version": PIPELINE_CONTRACT_VERSION.encode(),
            b"care.layout_version": PARQUET_LAYOUT_VERSION.encode(),
            b"care.dataset_id": DATASET_ID.encode(),
            b"care.dataset_version": DATASET_VERSION.encode(),
            b"care.farm": farm.encode(),
            b"care.event_id": str(event_id).encode(),
            b"care.source_sha256": source_sha256.encode(),
            b"care.schema_sha256": schema_sha256.encode(),
            b"care.row_count": str(processed_rows).encode(),
            b"care.csv_block_size_bytes": str(csv_block_size_bytes).encode(),
            b"care.license": LICENSE_NAME.encode(),
            b"care.license_url": artifact_license["license_url"].encode(),
            b"care.doi": artifact_license["doi"].encode(),
            b"care.recommended_citation": artifact_license["recommended_citation"].encode(),
            b"care.changes_made": artifact_license["changes_made"].encode(),
            b"care.artifact_license_json": json.dumps(
                artifact_license,
                ensure_ascii=False,
                sort_keys=True,
                separators=(",", ":"),
            ).encode(),
            b"care.content_sha256_location": b"immutable sidecar manifest and object key",
            b"care.selected_columns_sha256": _sha256_json(list(schema.names)).encode(),
            b"care.model_input_columns_sha256": _sha256_json(list(model_inputs)).encode(),
        }
        writer = parquet_module.ParquetWriter(
            final_partial,
            schema.with_metadata(metadata),
            compression=PARQUET_COMPRESSION,
            compression_level=PARQUET_COMPRESSION_LEVEL,
            write_statistics=True,
        )
        pending_batches: list[Any] = []
        pending_rows = 0
        merged_rows = 0
        try:
            for chunk in chunks:
                chunk_file = parquet_module.ParquetFile(work_dir / chunk.relative_path)
                try:
                    for row_group_index in range(chunk_file.num_row_groups):
                        table = chunk_file.read_row_group(row_group_index)
                        for source_batch in table.to_batches(max_chunksize=PARQUET_ROW_GROUP_SIZE):
                            batch_offset = 0
                            while batch_offset < source_batch.num_rows:
                                take = min(
                                    PARQUET_ROW_GROUP_SIZE - pending_rows,
                                    source_batch.num_rows - batch_offset,
                                )
                                pending_batches.append(source_batch.slice(batch_offset, take))
                                pending_rows += take
                                batch_offset += take
                                if pending_rows == PARQUET_ROW_GROUP_SIZE:
                                    row_group = arrow.Table.from_batches(pending_batches)
                                    writer.write_table(
                                        row_group,
                                        row_group_size=PARQUET_ROW_GROUP_SIZE,
                                    )
                                    del row_group
                                    merged_rows += pending_rows
                                    pending_batches.clear()
                                    pending_rows = 0
                                    peak_arrow_bytes = max(
                                        peak_arrow_bytes,
                                        max(
                                            0,
                                            int(arrow.total_allocated_bytes())
                                            - arrow_allocation_baseline,
                                        ),
                                    )
                finally:
                    chunk_file.close()
            if pending_batches:
                row_group = arrow.Table.from_batches(pending_batches)
                writer.write_table(row_group, row_group_size=PARQUET_ROW_GROUP_SIZE)
                del row_group
                merged_rows += pending_rows
                pending_batches.clear()
                pending_rows = 0
                peak_arrow_bytes = max(
                    peak_arrow_bytes,
                    max(
                        0,
                        int(arrow.total_allocated_bytes()) - arrow_allocation_baseline,
                    ),
                )
            if merged_rows != processed_rows:
                raise CarePipelineError("coalesced Parquet row count differs from checkpoint")
        finally:
            writer.close()
        os.replace(final_partial, final_path)
    except (BenchmarkJobCancelled, CarePipelineError):
        (destination_dir / "data.parquet.partial").unlink(missing_ok=True)
        raise
    except Exception as exc:
        (destination_dir / "data.parquet.partial").unlink(missing_ok=True)
        raise CarePipelineError(f"CARE Parquet conversion failed: {type(exc).__name__}") from exc

    content_sha256 = _sha256_file(final_path)
    parquet_file = parquet_module.ParquetFile(final_path)
    try:
        row_group_count = int(parquet_file.num_row_groups)
        if row_group_count != (processed_rows + PARQUET_ROW_GROUP_SIZE - 1) // (
            PARQUET_ROW_GROUP_SIZE
        ):
            raise CarePipelineError("Parquet row groups are not fixed at the governed size")
    finally:
        parquet_file.close()
    layout = object_layout or CareObjectStorageLayout()
    object_key = layout.event_key(
        "standard",
        farm=farm,
        event_id=event_id,
        file_name=f"data.sha256-{content_sha256}.parquet",
    )
    try:
        artifact_uri = (
            artifact_store.put_immutable(
                object_key,
                final_path,
                content_sha256,
                content_type="application/vnd.apache.parquet",
            )
            if artifact_store is not None
            else final_path.resolve().as_uri()
        )
    except Exception:
        final_path.unlink(missing_ok=True)
        manifest_path.unlink(missing_ok=True)
        raise
    elapsed = time.perf_counter() - started
    dependencies = benchmark_dependency_versions().to_document()
    manifest: dict[str, Any] = {
        "schema_version": PIPELINE_CONTRACT_VERSION,
        "layout_version": PARQUET_LAYOUT_VERSION,
        "dataset_id": DATASET_ID,
        "dataset_version": DATASET_VERSION,
        "farm": farm,
        "event_id": event_id,
        "source_path": source_path.name,
        "source_sha256": source_sha256,
        "source_dataset_sha256": dataset_sha256,
        "schema_sha256": schema_sha256,
        "row_count": processed_rows,
        "row_group_count": row_group_count,
        "column_count": len(schema.names),
        "columns": list(schema.names),
        "model_input_columns": list(model_inputs),
        "metadata_columns": [column for column in schema.names if column not in model_inputs],
        "column_selection_sha256": _sha256_json(
            {"columns": list(schema.names), "model_input_columns": list(model_inputs)}
        ),
        "content_sha256": content_sha256,
        "artifact_uri": artifact_uri,
        "object_key": object_key,
        "compression": PARQUET_COMPRESSION,
        "compression_level": PARQUET_COMPRESSION_LEVEL,
        "row_group_size": PARQUET_ROW_GROUP_SIZE,
        "csv_block_size_bytes": csv_block_size_bytes,
        "dependencies": dependencies,
        "license": artifact_license,
        "resource_stats": {
            "peak_record_batch_bytes": peak_batch_bytes,
            "peak_arrow_allocated_bytes": peak_arrow_bytes,
            "elapsed_seconds": elapsed,
        },
    }
    manifest["manifest_sha256"] = _sha256_json(manifest)
    try:
        _atomic_json(manifest_path, manifest)
    except Exception:
        final_path.unlink(missing_ok=True)
        manifest_path.unlink(missing_ok=True)
        raise
    shutil.rmtree(work_dir)
    artifact = _validate_existing_artifact(
        final_path,
        manifest_path,
        farm=farm,
        event_id=event_id,
        parquet_module=parquet_module,
        selected_columns=selected,
        model_input_columns=model_inputs,
        csv_block_size_bytes=csv_block_size_bytes,
    )
    if artifact is None:  # pragma: no cover - both files were just atomically created
        raise CarePipelineError("final Parquet artifact disappeared after publication")
    if job_control is not None:
        job_control.complete(artifact.artifact_uri, manifest["resource_stats"])
    return artifact


def run_with_bounded_retries(
    control: FileBenchmarkJobControl,
    operation: Callable[[], ParquetArtifact],
) -> ParquetArtifact:
    while True:
        state = control.start_attempt()
        if state.status == "cancelled":
            raise BenchmarkJobCancelled("benchmark job was cancelled before execution")
        try:
            artifact = operation()
            if control.read().status != "completed":
                control.complete(
                    artifact.artifact_uri,
                    {
                        "peak_record_batch_bytes": artifact.peak_record_batch_bytes,
                        "peak_arrow_allocated_bytes": artifact.peak_arrow_allocated_bytes,
                        "elapsed_seconds": artifact.elapsed_seconds,
                    },
                )
            return artifact
        except BenchmarkJobCancelled:
            raise
        except RetryableBenchmarkError as exc:
            updated = control.fail(exc)
            if updated.status == "failed":
                raise
            continue
        except Exception as exc:
            control.fail(exc, retryable=False)
            raise


def build_pipeline_contract() -> dict[str, Any]:
    layout = CareObjectStorageLayout()
    contract: dict[str, Any] = {
        "schema_version": PIPELINE_CONTRACT_VERSION,
        "execution": {
            "process": "independent-cli-or-dramatiq-worker",
            "http_request_does_heavy_work": False,
            "operations": ["import", "quality", "train", "evaluate"],
            "heartbeat": True,
            "bounded_attempts": MAX_JOB_ATTEMPTS,
            "cancellation_boundary": "after-each-confirmed-record-batch",
            "resume": "content-verified-chunk-checkpoint",
        },
        "dependencies": {
            "optional_extra": "benchmark",
            "columnar_engine": "pyarrow",
            "baseline_engine": "scikit-learn",
            "loaded_by_online_api": False,
        },
        "parquet": {
            "layout_version": PARQUET_LAYOUT_VERSION,
            "shape": "one-wide-table-per-dataset-version-farm-event",
            "partition_keys": ["dataset_version", "farm", "event"],
            "compression": PARQUET_COMPRESSION,
            "compression_level": PARQUET_COMPRESSION_LEVEL,
            "row_group_size": PARQUET_ROW_GROUP_SIZE,
            "csv_block_size_bytes": CSV_BLOCK_SIZE_BYTES,
            "column_projection": True,
            "manifest_fields": ["schema_sha256", "row_count", "content_sha256"],
            "object_naming": "content-addressed-data.sha256-<content_sha256>.parquet",
        },
        "object_storage": layout.contract_document(),
        "immutability": {
            "same_key_same_content": "idempotent-success",
            "same_key_different_content": "fail-closed",
            "temporary_publish_cleanup": True,
            "final_metric_owner": "CARE-H002/H004",
        },
    }
    contract["contract_sha256"] = _sha256_json(contract)
    return contract


def verify_pipeline_contract(contract: Mapping[str, Any]) -> None:
    actual = contract.get("contract_sha256")
    if not isinstance(actual, str):
        raise CarePipelineError("pipeline contract is missing contract_sha256")
    unsigned = {key: value for key, value in contract.items() if key != "contract_sha256"}
    if _sha256_json(unsigned) != actual or dict(contract) != build_pipeline_contract():
        raise CarePipelineError("pipeline contract hash or frozen semantics differ")


def write_pipeline_contract(path: Path) -> None:
    contract = build_pipeline_contract()
    verify_pipeline_contract(contract)
    _atomic_json(path, contract)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Independent CARE v6 benchmark pipeline")
    subparsers = parser.add_subparsers(dest="command", required=True)
    contract = subparsers.add_parser("contract")
    contract.add_argument("output", type=Path)
    convert = subparsers.add_parser("parquet")
    convert.add_argument("source", type=Path)
    convert.add_argument("output_root", type=Path)
    convert.add_argument("--job-id", required=True)
    convert.add_argument("--farm", choices=("A", "B", "C"), required=True)
    convert.add_argument("--event", type=int, required=True)
    probe = subparsers.add_parser("probe")
    probe.add_argument("source", type=Path)
    probe.add_argument("output", type=Path)
    probe.add_argument("--maximum-batches", type=int)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    if args.command == "contract":
        write_pipeline_contract(args.output)
        return 0
    if args.command == "parquet":
        artifact = convert_care_csv_to_parquet(
            args.source,
            args.output_root,
            job_id=args.job_id,
            farm=args.farm,
            event_id=args.event,
        )
        print(artifact.manifest_path)
        return 0
    if args.command == "probe":
        write_bounded_probe(
            args.source,
            args.output,
            maximum_batches=args.maximum_batches,
        )
        print(args.output)
        return 0
    raise CarePipelineError(f"unsupported command {args.command}")
