from __future__ import annotations

import argparse
import hashlib
import json
import math
import time
import tracemalloc
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import windops_backend.benchmarks.care.import_artifacts as _artifacts
import windops_backend.benchmarks.care.minimal_import_contract as _contract
import windops_backend.benchmarks.care.minimal_import_registration as _registration
from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _canonical_hash,
)
from windops_backend.benchmarks.care.contract import (
    COLUMN_MAPPING_VERSION,
    DATASET_ID,
    DATASET_VERSION,
    METADATA_COLUMNS,
    CareContractError,
)
from windops_backend.benchmarks.care.pipeline import (
    CareObjectStorageLayout,
    ImmutableArtifactStore,
    LocalImmutableArtifactStore,
    convert_care_csv_to_parquet,
)
from windops_backend.benchmarks.care.quality import (
    FEATURE_SET_VERSION,
    QUALITY_RULE_VERSION,
    audit_event_quality,
)
from windops_backend.benchmarks.care.trust import (
    CareTrustAnchor,
    verify_care_source_rebuild,
)

# Preserve the existing module API and object identities.
CareMinimalImportError = _artifacts.CareMinimalImportError
SOURCE_CONTRACT_URI = _artifacts.SOURCE_CONTRACT_URI
TRUTH_ACCESS_SCOPE = _artifacts.TRUTH_ACCESS_SCOPE
_artifact_reference = _artifacts._artifact_reference
_hash_archive = _artifacts._hash_archive
_json_document_bytes = _artifacts._json_document_bytes
_publish_json = _artifacts._publish_json
_relative_path = _artifacts._relative_path
_sha256_file = _artifacts._sha256_file
_source_file_record = _artifacts._source_file_record
_verify_archive = _artifacts._verify_archive
_verify_reference = _artifacts._verify_reference
_write_immutable_bytes = _artifacts._write_immutable_bytes

EXPECTED_MAPPING_COUNT = _contract.EXPECTED_MAPPING_COUNT
EXPECTED_MODEL_INPUT_COUNT = _contract.EXPECTED_MODEL_INPUT_COUNT
IMPORT_BUNDLE_URI = _contract.IMPORT_BUNDLE_URI
MINIMAL_EVENT_IDS = _contract.MINIMAL_EVENT_IDS
MINIMAL_FARM = _contract.MINIMAL_FARM
MINIMAL_IMPORT_SCHEMA_VERSION = _contract.MINIMAL_IMPORT_SCHEMA_VERSION
MinimalImportResult = _contract.MinimalImportResult
_ImportContract = _contract._ImportContract
_TRUTH_FIELD_NAMES = _contract._TRUTH_FIELD_NAMES
_is_sha256 = _contract._is_sha256
_license = _contract._license
_validate_control_inputs = _contract._validate_control_inputs
_verify_embedded_license = _contract._verify_embedded_license
_verify_existing_bundle = _contract._verify_existing_bundle
verify_minimal_import_manifest = _contract.verify_minimal_import_manifest

MinimalImportRegistration = _registration.MinimalImportRegistration
register_a_minimal_import = _registration.register_a_minimal_import


def _audit_with_resources(
    source_manifest: Mapping[str, Any],
    quality_contract: Mapping[str, Any],
    dataset_root: Path,
    event_id: int,
) -> tuple[dict[str, Any], dict[str, int | float]]:
    was_tracing = tracemalloc.is_tracing()
    if not was_tracing:
        tracemalloc.start()
    baseline_current, _ = tracemalloc.get_traced_memory()
    tracemalloc.reset_peak()
    started = time.perf_counter()
    try:
        report = audit_event_quality(source_manifest, quality_contract, dataset_root, event_id)
        elapsed = time.perf_counter() - started
        _, peak = tracemalloc.get_traced_memory()
    finally:
        if not was_tracing:
            tracemalloc.stop()
    resources: dict[str, int | float] = {
        "elapsed_seconds": elapsed,
        "peak_python_traced_bytes": max(0, peak - baseline_current),
        "rows_per_second": float(report["row_count"]) / elapsed if elapsed > 0 else 0.0,
    }
    return report, resources


def build_a_minimal_import(
    source_manifest: Mapping[str, Any],
    quality_contract: Mapping[str, Any],
    dataset_root: Path,
    output_root: Path,
    *,
    source_archive_path: Path | None = None,
    artifact_store: ImmutableArtifactStore | None = None,
    stop_after_chunks_by_event: Mapping[int, int] | None = None,
    trust_anchor: CareTrustAnchor | None = None,
) -> MinimalImportResult:
    """Build the immutable A0/A24 bundle without exposing event truth to model inputs."""

    dataset_root = dataset_root.resolve(strict=True)
    try:
        approved_lineage = verify_care_source_rebuild(
            source_manifest,
            quality_contract,
            dataset_root,
            source_archive_path,
            trust_anchor=trust_anchor,
        )
    except CareContractError as exc:
        raise CareMinimalImportError(str(exc)) from exc
    contract = _validate_control_inputs(source_manifest, quality_contract)
    output_root = output_root.resolve()
    if output_root == dataset_root or output_root.is_relative_to(dataset_root):
        raise CareMinimalImportError("minimal import output must be outside the read-only dataset")
    if source_archive_path is not None:
        source_archive_path = source_archive_path.resolve(strict=True)
        if output_root == source_archive_path or output_root.is_relative_to(source_archive_path):
            raise CareMinimalImportError("minimal import output must be outside the source archive")
    manifest_path = (
        output_root
        / DATASET_ID
        / DATASET_VERSION
        / "reports"
        / "a-minimal-import"
        / "manifest.json"
    )
    if manifest_path.exists():
        return _verify_existing_bundle(
            manifest_path=manifest_path,
            output_root=output_root,
            source_manifest=source_manifest,
            quality_contract=quality_contract,
            contract=contract,
            dataset_root=dataset_root,
            source_archive_path=source_archive_path,
        )

    archive_before = (
        _verify_archive(source_archive_path, source_manifest)
        if source_archive_path is not None
        else None
    )
    layout = CareObjectStorageLayout()
    semantic_by_column = {str(item["source_column"]): item for item in contract.semantics}
    mapping_payload: dict[str, Any] = {
        "schema_version": "care-v6-column-mapping-artifact-v1",
        "dataset_id": DATASET_ID,
        "dataset_version": DATASET_VERSION,
        "farm": MINIMAL_FARM,
        "mapping_version": COLUMN_MAPPING_VERSION,
        "source_manifest_sha256": source_manifest["manifest_sha256"],
        "mapping_count": len(contract.mappings),
        "approved_model_input_count": len(contract.model_input_columns),
        "approved_model_input_columns": list(contract.model_input_columns),
        "mappings": [
            {
                **dict(mapping),
                "quality_semantics": dict(semantic_by_column[str(mapping["source_column"])]),
            }
            for mapping in contract.mappings
        ],
        "license": _license(
            contract,
            artifact_type="column-mapping",
            changes_made=(
                "Combined the immutable source column map with normalized unit, quality, and "
                "default-enabled semantics; no source values were copied or modified."
            ),
            source_artifact_sha256=str(source_manifest["manifest_sha256"]),
        ),
    }
    _, mapping_reference = _publish_json(
        output_root=output_root,
        local_path=(
            output_root
            / DATASET_ID
            / DATASET_VERSION
            / "quality"
            / "mappings"
            / "farm=A"
            / "column-mapping.json"
        ),
        payload=mapping_payload,
        object_key_prefix=f"{layout.quality_prefix}/mappings/farm=A/column-mapping",
        artifact_store=artifact_store,
    )

    event_summaries: list[dict[str, Any]] = []
    total_rows = 0
    total_elapsed = 0.0
    peak_memory = 0
    for event in contract.events:
        event_id = int(event["event_id"])
        source_path = (dataset_root / str(event["relative_path"])).resolve(strict=True)
        if not source_path.is_relative_to(dataset_root):
            raise CareMinimalImportError("event path escaped the read-only dataset root")
        source_before = _sha256_file(source_path)
        if source_before != event["file_sha256"]:
            raise CareMinimalImportError(f"event {event_id} differs from the source manifest")
        parquet = convert_care_csv_to_parquet(
            source_path,
            output_root,
            job_id=f"care-v6-a-event-{event_id}-import",
            farm=MINIMAL_FARM,
            event_id=event_id,
            artifact_store=artifact_store,
            object_layout=layout,
            expected_source_sha256=source_before,
            source_dataset_sha256=contract.source_dataset_sha256,
            stop_after_chunks=(stop_after_chunks_by_event or {}).get(event_id),
            selected_columns=contract.selected_columns,
            model_input_columns=contract.model_input_columns,
        )
        parquet_manifest = json.loads(parquet.manifest_path.read_text(encoding="utf-8"))
        if (
            parquet.row_count != int(event["row_count"])
            or tuple(parquet_manifest["columns"]) != contract.selected_columns
            or tuple(parquet_manifest["model_input_columns"]) != contract.model_input_columns
        ):
            raise CareMinimalImportError(f"event {event_id} Parquet identity is inconsistent")

        audit, quality_resources = _audit_with_resources(
            source_manifest,
            quality_contract,
            dataset_root,
            event_id,
        )
        if (
            int(audit["row_count"]) != int(event["row_count"])
            or audit["split_counts"] != event["split_counts"]
            or len(audit["feature_summaries"]) != EXPECTED_MAPPING_COUNT
        ):
            raise CareMinimalImportError(f"event {event_id} quality audit identity is inconsistent")
        event_dir = (
            output_root / DATASET_ID / DATASET_VERSION / "quality" / "farm=A" / f"event={event_id}"
        )
        source_quality_hash = str(audit["quality_report_sha256"])
        mask_payload: dict[str, Any] = {
            "schema_version": "care-v6-quality-mask-artifact-v1",
            "dataset_id": DATASET_ID,
            "dataset_version": DATASET_VERSION,
            "farm": MINIMAL_FARM,
            "event_id": event_id,
            "source_event_file_sha256": source_before,
            "source_quality_report_sha256": source_quality_hash,
            "quality_rule_version": QUALITY_RULE_VERSION,
            "raw_values_modified": False,
            "mask_count": len(audit["quality_mask_ranges"]),
            "quality_mask_ranges": audit["quality_mask_ranges"],
            "license": _license(
                contract,
                artifact_type="quality-mask",
                changes_made=(
                    "Extracted sparse quality findings into a separate mask; source values "
                    "remain unchanged in the standard artifact."
                ),
                source_artifact_sha256=source_before,
            ),
        }
        _, mask_reference = _publish_json(
            output_root=output_root,
            local_path=event_dir / "quality-mask.json",
            payload=mask_payload,
            object_key_prefix=(f"{layout.quality_prefix}/farm=A/event={event_id}/quality-mask"),
            artifact_store=artifact_store,
        )
        report_payload = {
            key: item
            for key, item in audit.items()
            if key not in {"quality_mask_ranges", "quality_report_sha256"}
        }
        report_payload.update(
            {
                "schema_version": "care-v6-quality-report-artifact-v1",
                "source_quality_report_sha256": source_quality_hash,
                "quality_mask_reference": mask_reference,
                "license": _license(
                    contract,
                    artifact_type="quality-report",
                    changes_made=(
                        "Computed deterministic feature and event quality summaries and moved "
                        "sparse mask ranges to a separately licensed artifact."
                    ),
                    source_artifact_sha256=source_before,
                ),
            }
        )
        _, report_reference = _publish_json(
            output_root=output_root,
            local_path=event_dir / "quality-report.json",
            payload=report_payload,
            object_key_prefix=(f"{layout.quality_prefix}/farm=A/event={event_id}/quality-report"),
            artifact_store=artifact_store,
        )
        truth_payload: dict[str, Any] = {
            "schema_version": "care-v6-restricted-event-truth-v1",
            "dataset_id": DATASET_ID,
            "dataset_version": DATASET_VERSION,
            "farm": MINIMAL_FARM,
            "event_id": event_id,
            "access_scope": TRUTH_ACCESS_SCOPE,
            "model_input_allowed": False,
            "event_label": event["event_label"],
            "event_start": event["event_start"],
            "event_end": event["event_end"],
            "event_start_id": event["event_start_id"],
            "event_end_id": event["event_end_id"],
            "event_description": event["event_description"],
            "source_event_file_sha256": source_before,
            "license": _license(
                contract,
                artifact_type="restricted-evaluation-truth",
                changes_made=(
                    "Copied event truth metadata into an evaluation-only artifact separated "
                    "from standard Parquet and model-input manifests."
                ),
                source_artifact_sha256=source_before,
            ),
        }
        _, truth_reference = _publish_json(
            output_root=output_root,
            local_path=event_dir / "restricted-truth.json",
            payload=truth_payload,
            object_key_prefix=(
                f"{layout.quality_prefix}/restricted-truth/farm=A/event={event_id}/truth"
            ),
            artifact_store=artifact_store,
        )
        source_after = _sha256_file(source_path)
        if source_after != source_before:
            raise CareMinimalImportError(f"event {event_id} source changed during import")
        source_file = _source_file_record(source_manifest, str(event["relative_path"]))
        parquet_manifest_hash = _sha256_file(parquet.manifest_path)
        parquet_reference = {
            "data": _artifact_reference(
                output_root=output_root,
                path=parquet.local_path,
                artifact_uri=parquet.artifact_uri,
                file_sha256=parquet.content_sha256,
            ),
            "manifest": _artifact_reference(
                output_root=output_root,
                path=parquet.manifest_path,
                artifact_uri=parquet.manifest_path.resolve().as_uri(),
                file_sha256=parquet_manifest_hash,
                document_sha256=str(parquet_manifest["manifest_sha256"]),
            ),
            "schema_sha256": parquet.schema_sha256,
            "row_group_count": parquet.row_group_count,
            "column_count": len(contract.selected_columns),
        }
        event_summaries.append(
            {
                "event_id": event_id,
                "source_asset_id": event["source_asset_id"],
                "source_relative_path": event["relative_path"],
                "source_size_bytes": source_file["size_bytes"],
                "source_file_sha256": source_before,
                "source_schema_sha256": event["schema_sha256"],
                "row_count": event["row_count"],
                "source_row_id_min": event["source_row_id_min"],
                "source_row_id_max": event["source_row_id_max"],
                "split_counts": event["split_counts"],
                "parquet": parquet_reference,
                "quality": {
                    "source_quality_report_sha256": source_quality_hash,
                    "feature_summary_count": len(audit["feature_summaries"]),
                    "mask_count": len(audit["quality_mask_ranges"]),
                    "report": report_reference,
                    "mask": mask_reference,
                },
                "restricted_truth": {
                    "access_scope": TRUTH_ACCESS_SCOPE,
                    "artifact": truth_reference,
                },
                "resource_stats": {
                    "parquet": {
                        "elapsed_seconds": parquet.elapsed_seconds,
                        "peak_record_batch_bytes": parquet.peak_record_batch_bytes,
                        "peak_arrow_allocated_bytes": parquet.peak_arrow_allocated_bytes,
                        "rows_per_second": (
                            parquet.row_count / parquet.elapsed_seconds
                            if parquet.elapsed_seconds > 0
                            else 0.0
                        ),
                    },
                    "quality": quality_resources,
                },
                "source_unchanged": True,
            }
        )
        total_rows += parquet.row_count
        total_elapsed += parquet.elapsed_seconds + float(quality_resources["elapsed_seconds"])
        peak_memory = max(
            peak_memory,
            parquet.peak_record_batch_bytes,
            parquet.peak_arrow_allocated_bytes,
            int(quality_resources["peak_python_traced_bytes"]),
        )

    archive_after = (
        _verify_archive(source_archive_path, source_manifest)
        if source_archive_path is not None
        else None
    )
    if archive_before != archive_after:
        raise CareMinimalImportError("source archive changed during minimal import")
    identity_payload = {
        "care_approved_root_sha256": approved_lineage["approved_root_sha256"],
        "source_manifest_sha256": source_manifest["manifest_sha256"],
        "quality_contract_sha256": quality_contract["quality_contract_sha256"],
        "care_approval": approved_lineage,
        "event_ids": list(MINIMAL_EVENT_IDS),
        "mapping_artifact_sha256": mapping_reference["file_sha256"],
        "model_input_columns": list(contract.model_input_columns),
        "events": [
            {
                "event_id": event["event_id"],
                "source_file_sha256": event["source_file_sha256"],
                "parquet_sha256": event["parquet"]["data"]["file_sha256"],
                "quality_report_sha256": event["quality"]["report"]["file_sha256"],
                "quality_mask_sha256": event["quality"]["mask"]["file_sha256"],
                "restricted_truth_sha256": event["restricted_truth"]["artifact"]["file_sha256"],
            }
            for event in event_summaries
        ],
    }
    import_identity = _canonical_hash(identity_payload)
    payload: dict[str, Any] = {
        "schema_version": MINIMAL_IMPORT_SCHEMA_VERSION,
        "dataset_id": DATASET_ID,
        "dataset_version": DATASET_VERSION,
        "farm": MINIMAL_FARM,
        "event_ids": list(MINIMAL_EVENT_IDS),
        "source_manifest_sha256": source_manifest["manifest_sha256"],
        "source_dataset_sha256": contract.source_dataset_sha256,
        "quality_contract_sha256": quality_contract["quality_contract_sha256"],
        "care_approval": approved_lineage,
        "mapping_version": COLUMN_MAPPING_VERSION,
        "mapping_count": EXPECTED_MAPPING_COUNT,
        "mapping_artifact": mapping_reference,
        "feature_set_version": FEATURE_SET_VERSION,
        "quality_rule_version": QUALITY_RULE_VERSION,
        "model_input_count": EXPECTED_MODEL_INPUT_COUNT,
        "model_input_columns": list(contract.model_input_columns),
        "metadata_columns": list(METADATA_COLUMNS),
        "truth_fields_forbidden_from_model_input": sorted(_TRUTH_FIELD_NAMES),
        "truth_access_scope": TRUTH_ACCESS_SCOPE,
        "events": event_summaries,
        "summary": {
            "event_count": len(event_summaries),
            "row_count": total_rows,
            "train_row_count": sum(
                int(event["split_counts"]["train"]) for event in event_summaries
            ),
            "prediction_row_count": sum(
                int(event["split_counts"]["prediction"]) for event in event_summaries
            ),
            "elapsed_seconds": total_elapsed,
            "rows_per_second": total_rows / total_elapsed if total_elapsed > 0 else 0.0,
            "peak_measured_bytes": peak_memory,
        },
        "source_archive_verification": archive_after,
        "raw_source_unchanged": True,
        "immutable_registration_identity": import_identity,
        "bundle_uri": IMPORT_BUNDLE_URI,
        "license": _license(
            contract,
            artifact_type="minimal-import-manifest",
            changes_made=(
                "Selected A-farm events 0 and 24, projected approved Avg features, generated "
                "wide Parquet and separate quality/truth artifacts; source files were unchanged."
            ),
            source_artifact_sha256=str(source_manifest["manifest_sha256"]),
        ),
    }
    manifest = {**payload, "manifest_sha256": _canonical_hash(payload)}
    manifest_content = (
        json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    ).encode("utf-8")
    _write_immutable_bytes(manifest_path, manifest_content)
    verify_minimal_import_manifest(manifest)
    if any(
        not math.isfinite(float(value))
        for value in payload["summary"].values()
        if isinstance(value, float)
    ):
        raise CareMinimalImportError("minimal import resource telemetry is non-finite")
    return MinimalImportResult(
        manifest_path,
        manifest,
        hashlib.sha256(manifest_content).hexdigest(),
        False,
    )


def _load_json(path: Path) -> Mapping[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, Mapping):
        raise CareMinimalImportError(f"JSON root must be an object: {path}")
    return value


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Build the CARE v6 A0/A24 minimal import bundle")
    parser.add_argument("--source-manifest", type=Path, required=True)
    parser.add_argument("--quality-contract", type=Path, required=True)
    parser.add_argument("--dataset-root", type=Path, required=True)
    parser.add_argument("--output-root", type=Path, required=True)
    parser.add_argument("--source-archive", type=Path)
    parser.add_argument("--object-store-root", type=Path)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    object_store_root = args.object_store_root or (args.output_root / "immutable-object-store")
    result = build_a_minimal_import(
        _load_json(args.source_manifest),
        _load_json(args.quality_contract),
        args.dataset_root,
        args.output_root,
        source_archive_path=args.source_archive,
        artifact_store=LocalImmutableArtifactStore(object_store_root),
    )
    print(
        json.dumps(
            {
                "manifest": str(result.manifest_path),
                "manifest_file_sha256": result.manifest_file_sha256,
                "import_identity_sha256": result.manifest["immutable_registration_identity"],
                "replayed": result.replayed,
                "summary": result.manifest["summary"],
            },
            ensure_ascii=False,
            indent=2,
            sort_keys=True,
        )
    )
    return 0


__all__ = [
    "MINIMAL_EVENT_IDS",
    "MINIMAL_IMPORT_SCHEMA_VERSION",
    "SOURCE_CONTRACT_URI",
    "TRUTH_ACCESS_SCOPE",
    "CareMinimalImportError",
    "MinimalImportRegistration",
    "MinimalImportResult",
    "build_a_minimal_import",
    "register_a_minimal_import",
    "verify_minimal_import_manifest",
]
