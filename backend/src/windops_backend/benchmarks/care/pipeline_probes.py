"""Bounded CSV scanning and Parquet projection checks for the CARE pipeline."""

from __future__ import annotations

import time
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _sha256_json,
)
from windops_backend.benchmarks.care.artifact_utils import (
    sha256_file as _sha256_file,
)
from windops_backend.benchmarks.care.pipeline_runtime import (
    CSV_BLOCK_SIZE_BYTES,
    PIPELINE_CONTRACT_VERSION,
    CarePipelineError,
    _atomic_json,
    benchmark_dependency_versions,
    load_benchmark_dependencies,
)


@dataclass(frozen=True, slots=True)
class BoundedScanResult:
    row_count: int
    batch_count: int
    column_count: int
    source_size_bytes: int
    peak_record_batch_bytes: int
    peak_arrow_allocated_bytes: int
    elapsed_seconds: float

    def to_document(self) -> dict[str, int | float]:
        return {
            "row_count": self.row_count,
            "batch_count": self.batch_count,
            "column_count": self.column_count,
            "source_size_bytes": self.source_size_bytes,
            "peak_record_batch_bytes": self.peak_record_batch_bytes,
            "peak_arrow_allocated_bytes": self.peak_arrow_allocated_bytes,
            "elapsed_seconds": self.elapsed_seconds,
        }


def probe_care_csv_bounded(
    source_path: Path,
    *,
    maximum_batches: int | None = None,
) -> BoundedScanResult:
    arrow, csv_module, _parquet = load_benchmark_dependencies()
    source_path = source_path.resolve(strict=True)
    started = time.perf_counter()
    reader = csv_module.open_csv(
        str(source_path),
        read_options=csv_module.ReadOptions(block_size=CSV_BLOCK_SIZE_BYTES, use_threads=False),
        parse_options=csv_module.ParseOptions(delimiter=";"),
        convert_options=csv_module.ConvertOptions(strings_can_be_null=False),
    )
    arrow_allocation_baseline = int(arrow.total_allocated_bytes())
    row_count = 0
    batch_count = 0
    peak_batch_bytes = 0
    peak_arrow_bytes = 0
    for batch in reader:
        row_count += int(batch.num_rows)
        batch_count += 1
        peak_batch_bytes = max(peak_batch_bytes, int(batch.nbytes))
        peak_arrow_bytes = max(
            peak_arrow_bytes,
            max(0, int(arrow.total_allocated_bytes()) - arrow_allocation_baseline),
        )
        if maximum_batches is not None and batch_count >= maximum_batches:
            break
    return BoundedScanResult(
        row_count,
        batch_count,
        len(reader.schema.names),
        source_path.stat().st_size,
        peak_batch_bytes,
        peak_arrow_bytes,
        time.perf_counter() - started,
    )


@dataclass(frozen=True, slots=True)
class ColumnProjectionResult:
    row_count: int
    selected_columns: tuple[str, ...]
    total_column_count: int
    row_group_count: int
    peak_selected_batch_bytes: int


def verify_parquet_column_projection(
    path: Path,
    columns: Sequence[str],
) -> ColumnProjectionResult:
    _arrow, _csv, parquet_module = load_benchmark_dependencies()
    parquet_file = parquet_module.ParquetFile(path)
    available = tuple(parquet_file.schema_arrow.names)
    selected = tuple(columns)
    if not selected or len(selected) != len(set(selected)):
        raise CarePipelineError("Parquet column projection must be non-empty and unique")
    missing = sorted(set(selected).difference(available))
    if missing:
        raise CarePipelineError(f"Parquet projection requested unknown columns: {missing}")
    rows = 0
    peak_bytes = 0
    for index in range(parquet_file.num_row_groups):
        table = parquet_file.read_row_group(index, columns=list(selected))
        rows += int(table.num_rows)
        peak_bytes = max(peak_bytes, int(table.nbytes))
    return ColumnProjectionResult(
        rows, selected, len(available), parquet_file.num_row_groups, peak_bytes
    )


def write_bounded_probe(
    source_path: Path,
    output_path: Path,
    *,
    maximum_batches: int | None = None,
) -> dict[str, Any]:
    source_path = source_path.resolve(strict=True)
    output_path = output_path.resolve()
    if output_path == source_path or output_path.is_relative_to(source_path):
        raise CarePipelineError("bounded probe output cannot overwrite its source")
    result = probe_care_csv_bounded(source_path, maximum_batches=maximum_batches)
    payload: dict[str, Any] = {
        "schema_version": PIPELINE_CONTRACT_VERSION,
        "source_path": source_path.name,
        "source_sha256": _sha256_file(source_path),
        "maximum_batches": maximum_batches,
        "dependencies": benchmark_dependency_versions().to_document(),
        "result": result.to_document(),
    }
    payload["probe_sha256"] = _sha256_json(payload)
    _atomic_json(output_path, payload)
    return payload
