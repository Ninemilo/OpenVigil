"""Validate A0/A24 source controls, licenses, manifests and previously built bundles."""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _canonical_hash,
)
from windops_backend.benchmarks.care.contract import (
    COLUMN_MAPPING_VERSION,
    DATASET_ID,
    DATASET_VERSION,
    DOI,
    LICENSE_NAME,
    LICENSE_URL,
    METADATA_COLUMNS,
    ZENODO_URL,
    verify_care_contract,
)
from windops_backend.benchmarks.care.import_artifacts import (
    TRUTH_ACCESS_SCOPE,
    CareMinimalImportError,
    _sha256_file,
    _verify_archive,
    _verify_reference,
)
from windops_backend.benchmarks.care.licensing import (
    build_care_artifact_license,
    verify_care_artifact_license,
)
from windops_backend.benchmarks.care.pipeline_runtime import (
    PIPELINE_CONTRACT_VERSION,
)
from windops_backend.benchmarks.care.quality_contract import (
    FEATURE_SET_VERSION,
    QUALITY_RULE_VERSION,
    verify_quality_contract,
)

MINIMAL_IMPORT_SCHEMA_VERSION = "care-v6-a-minimal-import-v1"
MINIMAL_EVENT_IDS = (0, 24)
MINIMAL_FARM: Literal["A"] = "A"
EXPECTED_MAPPING_COUNT = 81
EXPECTED_MODEL_INPUT_COUNT = 54


IMPORT_BUNDLE_URI = "care://v6/reports/a-minimal-import/manifest.json"


_TRUTH_FIELD_NAMES = frozenset(
    {
        "event_label",
        "event_start",
        "event_end",
        "event_start_id",
        "event_end_id",
        "event_description",
    }
)


@dataclass(frozen=True, slots=True)
class MinimalImportResult:
    manifest_path: Path
    manifest: Mapping[str, Any]
    manifest_file_sha256: str
    replayed: bool


@dataclass(frozen=True, slots=True)
class _ImportContract:
    events: tuple[Mapping[str, Any], ...]
    mappings: tuple[Mapping[str, Any], ...]
    semantics: tuple[Mapping[str, Any], ...]
    selected_columns: tuple[str, ...]
    model_input_columns: tuple[str, ...]
    source_dataset_sha256: str


def _is_sha256(value: object) -> bool:
    return (
        isinstance(value, str)
        and len(value) == 64
        and all(character in "0123456789abcdef" for character in value)
    )


def _license(
    contract: _ImportContract,
    *,
    artifact_type: str,
    changes_made: str,
    source_artifact_sha256: str,
) -> dict[str, Any]:
    return build_care_artifact_license(
        artifact_type=artifact_type,
        changes_made=changes_made,
        source_dataset_sha256=contract.source_dataset_sha256,
        source_artifact_sha256=source_artifact_sha256,
        transformation_versions={
            "column_mapping": COLUMN_MAPPING_VERSION,
            "feature_set": FEATURE_SET_VERSION,
            "minimal_import": MINIMAL_IMPORT_SCHEMA_VERSION,
            "pipeline": PIPELINE_CONTRACT_VERSION,
            "quality_rules": QUALITY_RULE_VERSION,
        },
    )


def _validate_control_inputs(
    manifest: Mapping[str, Any],
    quality_contract: Mapping[str, Any],
) -> _ImportContract:
    verify_care_contract(manifest)
    verify_quality_contract(quality_contract)
    if quality_contract.get("source_manifest_sha256") != manifest["manifest_sha256"]:
        raise CareMinimalImportError("quality contract does not belong to the source manifest")
    if (
        manifest.get("dataset_id") != DATASET_ID
        or manifest.get("dataset_version") != DATASET_VERSION
    ):
        raise CareMinimalImportError("minimal importer only accepts CARE v6")
    source = manifest.get("source")
    license_metadata = manifest.get("license")
    if not isinstance(source, Mapping) or not isinstance(license_metadata, Mapping):
        raise CareMinimalImportError("source manifest provenance is incomplete")
    zip_record = source.get("zip")
    if (
        not isinstance(zip_record, Mapping)
        or not _is_sha256(zip_record.get("sha256"))
        or source.get("doi") != DOI
        or source.get("zenodo_url") != ZENODO_URL
        or source.get("read_only") is not True
        or license_metadata.get("name") != LICENSE_NAME
        or license_metadata.get("url") != LICENSE_URL
    ):
        raise CareMinimalImportError(
            "source manifest license or immutable archive identity is invalid"
        )

    events = tuple(
        event
        for event in manifest.get("events", [])
        if event.get("farm") == MINIMAL_FARM and int(event.get("event_id", -1)) in MINIMAL_EVENT_IDS
    )
    if tuple(int(event["event_id"]) for event in events) != MINIMAL_EVENT_IDS:
        raise CareMinimalImportError("source manifest must contain ordered A events 0 and 24")
    if {str(event.get("event_label")) for event in events} != {"anomaly", "normal"}:
        raise CareMinimalImportError("minimal events must contain one anomaly and one normal truth")
    if len({str(event.get("source_asset_id")) for event in events}) != 1:
        raise CareMinimalImportError("minimal events must use the same logical source asset")

    farm_rows = [item for item in manifest.get("farms", []) if item.get("farm") == MINIMAL_FARM]
    quality_farms = [
        item for item in quality_contract.get("farms", []) if item.get("farm") == MINIMAL_FARM
    ]
    if len(farm_rows) != 1 or len(quality_farms) != 1:
        raise CareMinimalImportError("A-farm mapping or quality semantics are missing")
    mappings = tuple(farm_rows[0].get("column_mappings", []))
    semantics = tuple(quality_farms[0].get("features", []))
    if len(mappings) != EXPECTED_MAPPING_COUNT or len(semantics) != EXPECTED_MAPPING_COUNT:
        raise CareMinimalImportError("A-farm minimal import requires all 81 mapped signals")
    mapping_columns = tuple(str(item.get("source_column", "")) for item in mappings)
    semantic_columns = tuple(str(item.get("source_column", "")) for item in semantics)
    if mapping_columns != semantic_columns or len(set(mapping_columns)) != EXPECTED_MAPPING_COUNT:
        raise CareMinimalImportError("A-farm mapping and quality semantics are not one-to-one")
    model_inputs = tuple(
        str(item["source_column"]) for item in semantics if item.get("enabled_by_default") is True
    )
    if (
        len(model_inputs) != EXPECTED_MODEL_INPUT_COUNT
        or any(
            item.get("statistic") != "average"
            for item in semantics
            if item.get("enabled_by_default")
        )
        or any(column in _TRUTH_FIELD_NAMES for column in model_inputs)
    ):
        raise CareMinimalImportError(
            "A-farm model inputs must be exactly the 54 approved Avg signals"
        )
    selected = (*METADATA_COLUMNS, *model_inputs)
    return _ImportContract(
        events,
        mappings,
        semantics,
        selected,
        model_inputs,
        str(zip_record["sha256"]),
    )


def _verify_embedded_license(value: Mapping[str, Any]) -> None:
    license_metadata = value.get("license")
    if not isinstance(license_metadata, Mapping):
        raise CareMinimalImportError("derived JSON artifact is missing license metadata")
    versions = license_metadata.get("transformation_versions")
    if not isinstance(versions, Mapping):
        raise CareMinimalImportError("derived JSON artifact transformation versions are invalid")
    try:
        verify_care_artifact_license(
            license_metadata,
            artifact_type=str(license_metadata["artifact_type"]),
            source_dataset_sha256=str(license_metadata["source_dataset_sha256"]),
            source_artifact_sha256=str(license_metadata["source_artifact_sha256"]),
            transformation_versions={str(key): str(item) for key, item in versions.items()},
        )
    except (KeyError, ValueError) as exc:
        raise CareMinimalImportError("derived JSON artifact license is invalid") from exc


def verify_minimal_import_manifest(value: Mapping[str, Any]) -> None:
    actual = value.get("manifest_sha256")
    unsigned = {key: item for key, item in value.items() if key != "manifest_sha256"}
    if not _is_sha256(actual) or _canonical_hash(unsigned) != actual:
        raise CareMinimalImportError("minimal import manifest hash is invalid")
    events = value.get("events")
    model_inputs = value.get("model_input_columns")
    if (
        value.get("schema_version") != MINIMAL_IMPORT_SCHEMA_VERSION
        or value.get("dataset_id") != DATASET_ID
        or value.get("dataset_version") != DATASET_VERSION
        or value.get("farm") != MINIMAL_FARM
        or value.get("event_ids") != list(MINIMAL_EVENT_IDS)
        or value.get("mapping_count") != EXPECTED_MAPPING_COUNT
        or value.get("model_input_count") != EXPECTED_MODEL_INPUT_COUNT
        or not isinstance(model_inputs, list)
        or len(model_inputs) != EXPECTED_MODEL_INPUT_COUNT
        or len(set(model_inputs)) != EXPECTED_MODEL_INPUT_COUNT
        or any(column in _TRUTH_FIELD_NAMES for column in model_inputs)
        or not isinstance(events, list)
        or [event.get("event_id") for event in events] != list(MINIMAL_EVENT_IDS)
        or value.get("raw_source_unchanged") is not True
    ):
        raise CareMinimalImportError("minimal import manifest semantics are invalid")
    forbidden = set(_TRUTH_FIELD_NAMES)
    for event in events:
        if forbidden.intersection(event):
            raise CareMinimalImportError("event truth leaked into the truth-free import manifest")
        truth = event.get("restricted_truth")
        if not isinstance(truth, Mapping) or truth.get("access_scope") != TRUTH_ACCESS_SCOPE:
            raise CareMinimalImportError("event truth reference is not access-isolated")
    _verify_embedded_license(value)


def _verify_existing_bundle(
    *,
    manifest_path: Path,
    output_root: Path,
    source_manifest: Mapping[str, Any],
    quality_contract: Mapping[str, Any],
    contract: _ImportContract,
    dataset_root: Path,
    source_archive_path: Path | None,
) -> MinimalImportResult:
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(raw, Mapping):
        raise CareMinimalImportError("minimal import manifest root must be an object")
    verify_minimal_import_manifest(raw)
    if (
        raw.get("source_manifest_sha256") != source_manifest["manifest_sha256"]
        or raw.get("quality_contract_sha256") != quality_contract["quality_contract_sha256"]
        or tuple(raw.get("model_input_columns", [])) != contract.model_input_columns
    ):
        raise CareMinimalImportError("existing minimal import belongs to another control contract")
    _verify_reference(output_root, raw["mapping_artifact"])
    for event_summary, source_event in zip(raw["events"], contract.events, strict=True):
        source_path = (dataset_root / str(source_event["relative_path"])).resolve(strict=True)
        if (
            not source_path.is_relative_to(dataset_root)
            or _sha256_file(source_path) != source_event["file_sha256"]
        ):
            raise CareMinimalImportError("source event changed after the minimal import")
        _verify_reference(output_root, event_summary["parquet"]["data"])
        _verify_reference(output_root, event_summary["parquet"]["manifest"])
        _verify_reference(output_root, event_summary["quality"]["report"])
        _verify_reference(output_root, event_summary["quality"]["mask"])
        _verify_reference(output_root, event_summary["restricted_truth"]["artifact"])
    if source_archive_path is not None:
        _verify_archive(source_archive_path, source_manifest)
    return MinimalImportResult(
        manifest_path,
        raw,
        _sha256_file(manifest_path),
        True,
    )
