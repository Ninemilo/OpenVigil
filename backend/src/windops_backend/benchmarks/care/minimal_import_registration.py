"""Register validated A0/A24 artifacts in the caller's database transaction."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Literal, cast

from sqlalchemy.ext.asyncio import AsyncSession

from windops_backend.benchmarks.care.contract import (
    COLUMN_MAPPING_VERSION,
    DATASET_ID,
    DATASET_VERSION,
    DOI,
    LICENSE_NAME,
    LICENSE_URL,
    ZENODO_URL,
    CareContractError,
)
from windops_backend.benchmarks.care.import_artifacts import (
    SOURCE_CONTRACT_URI,
    TRUTH_ACCESS_SCOPE,
    CareMinimalImportError,
)
from windops_backend.benchmarks.care.licensing import (
    CARE_CREATOR_AFFILIATION,
    CARE_DATASET_CREATORS,
    CARE_RECOMMENDED_CITATION,
)
from windops_backend.benchmarks.care.minimal_import_contract import (
    MINIMAL_FARM,
    _validate_control_inputs,
    verify_minimal_import_manifest,
)
from windops_backend.benchmarks.care.quality_contract import (
    FEATURE_SET_VERSION,
    QUALITY_RULE_VERSION,
)
from windops_backend.benchmarks.care.trust import (
    CareTrustAnchor,
    verify_care_approval_lineage,
)
from windops_backend.schemas import (
    BenchmarkDatasetVersionCreateRequest,
    BenchmarkEventCreateRequest,
    BenchmarkFeatureMapCreateRequest,
    BenchmarkFileCreateRequest,
    BenchmarkQualityReportCreateRequest,
)
from windops_backend.services.benchmark_metadata import (
    register_benchmark_event,
    register_benchmark_file,
    register_dataset_version,
    register_feature_map,
    register_quality_report,
)


@dataclass(frozen=True, slots=True)
class MinimalImportRegistration:
    created_count: int
    replayed_count: int
    dataset_version_id: str
    event_ids: tuple[str, ...]


async def register_a_minimal_import(
    session: AsyncSession,
    import_manifest: Mapping[str, Any],
    source_manifest: Mapping[str, Any],
    quality_contract: Mapping[str, Any],
    *,
    tenant_id: str,
    subject: str,
    trust_anchor: CareTrustAnchor | None = None,
) -> MinimalImportRegistration:
    """Register the immutable bundle in the caller's transaction, without committing it."""

    contract = _validate_control_inputs(source_manifest, quality_contract)
    verify_minimal_import_manifest(import_manifest)
    approval = import_manifest.get("care_approval")
    if not isinstance(approval, Mapping):
        raise CareMinimalImportError("minimal import is missing CARE approved-root lineage")
    try:
        verify_care_approval_lineage(
            approval,
            source_manifest,
            quality_contract,
            trust_anchor=trust_anchor,
        )
    except CareContractError as exc:
        raise CareMinimalImportError(str(exc)) from exc
    if (
        import_manifest.get("source_manifest_sha256") != source_manifest["manifest_sha256"]
        or import_manifest.get("quality_contract_sha256")
        != quality_contract["quality_contract_sha256"]
        or tuple(import_manifest.get("model_input_columns", [])) != contract.model_input_columns
    ):
        raise CareMinimalImportError("minimal import registration controls do not match")
    dataset_version_id = "care-v6"
    license_metadata = import_manifest["license"]
    source_zip = source_manifest["source"]["zip"]
    dataset, dataset_replayed = await register_dataset_version(
        session,
        BenchmarkDatasetVersionCreateRequest(
            dataset_version_id=dataset_version_id,
            tenant_id=tenant_id,
            dataset_id=DATASET_ID,
            version=DATASET_VERSION,
            status="ready",
            source_uri=ZENODO_URL,
            manifest_uri=SOURCE_CONTRACT_URI,
            manifest_sha256=str(source_manifest["manifest_sha256"]),
            content_sha256=str(source_zip["sha256"]),
            source_archive_md5=str(source_zip["md5"]),
            source_archive_sha256=str(source_zip["sha256"]),
            size_bytes=int(source_zip["size_bytes"]),
            file_count=int(source_manifest["summary"]["csv_file_count"]),
            license_name=LICENSE_NAME,
            license_url=LICENSE_URL,
            doi=DOI,
            citation=CARE_RECOMMENDED_CITATION,
            attribution={
                "creators": list(CARE_DATASET_CREATORS),
                "affiliation": CARE_CREATOR_AFFILIATION,
                "artifact_license": license_metadata["artifact_license"],
                "changes_made": license_metadata["changes_made"],
                "share_alike_required": True,
                "care_approval": dict(approval),
            },
        ),
        subject=subject,
    )
    created = 0 if dataset_replayed else 1
    replayed = 1 if dataset_replayed else 0
    event_database_ids: list[str] = []
    import_events = {int(event["event_id"]): event for event in import_manifest["events"]}
    for source_event in contract.events:
        event_number = int(source_event["event_id"])
        imported = import_events[event_number]
        file_id = f"care-v6-file-a-{event_number}"
        _, was_replayed = await register_benchmark_file(
            session,
            BenchmarkFileCreateRequest(
                file_id=file_id,
                dataset_version_id=dataset.id,
                file_kind="event",
                relative_path=str(source_event["relative_path"]),
                farm=MINIMAL_FARM,
                event_id=event_number,
                size_bytes=int(imported["source_size_bytes"]),
                row_count=int(source_event["row_count"]),
                schema_sha256=str(source_event["schema_sha256"]),
                content_sha256=str(source_event["file_sha256"]),
                metadata={
                    "standard_parquet": imported["parquet"]["data"],
                    "source_read_only": True,
                    "split_counts": source_event["split_counts"],
                },
            ),
        )
        created += 0 if was_replayed else 1
        replayed += 1 if was_replayed else 0
        event_database_id = f"care-v6-event-a-{event_number}"
        event_database_ids.append(event_database_id)
        _, was_replayed = await register_benchmark_event(
            session,
            BenchmarkEventCreateRequest(
                benchmark_event_id=event_database_id,
                dataset_version_id=dataset.id,
                source_file_id=file_id,
                event_id=event_number,
                farm=MINIMAL_FARM,
                source_asset_id=str(source_event["source_asset_id"]),
                logical_asset_id=f"CARE-A-{source_event['source_asset_id']}",
                event_label=cast(Literal["anomaly", "normal"], str(source_event["event_label"])),
                first_source_row_id=int(source_event["source_row_id_min"]),
                last_source_row_id=int(source_event["source_row_id_max"]),
                train_row_count=int(source_event["split_counts"]["train"]),
                prediction_row_count=int(source_event["split_counts"]["prediction"]),
                event_interval_start=int(source_event["event_start_id"]),
                event_interval_end=int(source_event["event_end_id"]),
                truth_metadata={
                    "access_scope": TRUTH_ACCESS_SCOPE,
                    "artifact": imported["restricted_truth"]["artifact"],
                    "description_available_after_authorization": bool(
                        source_event["event_description"]
                    ),
                    "model_input_allowed": False,
                },
            ),
        )
        created += 0 if was_replayed else 1
        replayed += 1 if was_replayed else 0

    for index, (mapping, semantics) in enumerate(
        zip(contract.mappings, contract.semantics, strict=True)
    ):
        _, was_replayed = await register_feature_map(
            session,
            BenchmarkFeatureMapCreateRequest(
                feature_map_id=f"care-v6-feature-a-{index:03d}",
                dataset_version_id=dataset.id,
                mapping_version=COLUMN_MAPPING_VERSION,
                farm=MINIMAL_FARM,
                source_column=str(mapping["source_column"]),
                canonical_feature=str(mapping["base_sensor"]),
                statistic=str(mapping["statistic"]),
                unit=str(semantics["normalized_unit"]),
                enabled=bool(semantics["enabled_by_default"]),
                semantics={
                    "mapping_source": mapping["mapping_source"],
                    "source_unit": mapping["source_unit"],
                    "unit_rule_id": semantics["unit_rule_id"],
                    "value_domain": semantics["value_domain"],
                    "value_semantics": semantics["value_semantics"],
                    "absolute_power_interpretation_allowed": semantics[
                        "absolute_power_interpretation_allowed"
                    ],
                },
            ),
        )
        created += 0 if was_replayed else 1
        replayed += 1 if was_replayed else 0

    for event_database_id, imported in zip(
        event_database_ids, import_manifest["events"], strict=True
    ):
        quality = imported["quality"]
        _, was_replayed = await register_quality_report(
            session,
            BenchmarkQualityReportCreateRequest(
                quality_report_id=f"care-v6-quality-a-{imported['event_id']}",
                event_id=event_database_id,
                quality_rule_version=QUALITY_RULE_VERSION,
                feature_set_version=FEATURE_SET_VERSION,
                canonical_content_sha256=str(quality["source_quality_report_sha256"]),
                artifact_stage="minimal-import",
                status="completed",
                artifact_uri=str(quality["report"]["artifact_uri"]),
                artifact_sha256=str(quality["report"]["file_sha256"]),
                mask_uri=str(quality["mask"]["artifact_uri"]),
                mask_sha256=str(quality["mask"]["file_sha256"]),
                summary={
                    "row_count": imported["row_count"],
                    "feature_summary_count": quality["feature_summary_count"],
                    "mask_count": quality["mask_count"],
                    "raw_values_modified": False,
                },
            ),
            subject=subject,
        )
        created += 0 if was_replayed else 1
        replayed += 1 if was_replayed else 0
    return MinimalImportRegistration(
        created,
        replayed,
        dataset.id,
        tuple(event_database_ids),
    )
