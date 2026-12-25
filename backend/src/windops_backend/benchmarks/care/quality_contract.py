"""Define CARE feature and unit semantics and verify the quality contract."""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _canonical_hash,
)
from windops_backend.benchmarks.care.contract import (
    DATASET_ID,
    DATASET_VERSION,
    CareContractError,
    verify_care_contract,
)
from windops_backend.benchmarks.care.quality_status import STATUS_RULE_VERSION

QUALITY_CONTRACT_VERSION = "care-v6-quality-contract-v1"
QUALITY_RULE_VERSION = "care-v6-quality-rules-v1"
FEATURE_SET_VERSION = "care-v6-avg-feature-set-v1"


UNIT_RULE_VERSION = "care-v6-unit-rules-v1"
TIME_RULE_VERSION = "care-v6-anonymous-time-v1"
ZERO_RUN_RULE_ID = "care-v6-bc-prolonged-zero-v1"
DEFAULT_ZERO_RUN_MIN_LENGTH = 6

POWER_UNITS = {"W", "kW", "MW", "VAr", "kVAr", "var", "kvar", "kVA", "%"}
UNIT_REPAIRS = {
    "�C": ("°C", "repair-mojibake-celsius"),
    "�": ("°", "repair-mojibake-degree"),
    "Celsius": ("°C", "normalize-celsius"),
    "deg": ("°", "normalize-degree"),
}


@dataclass(frozen=True)
class UnitSemantics:
    source_unit: str
    normalized_unit: str
    rule_id: str
    rule_version: str = UNIT_RULE_VERSION


def normalize_unit(
    source_unit: str,
    *,
    dimensionless_confirmed: bool = False,
) -> UnitSemantics:
    if source_unit in UNIT_REPAIRS:
        normalized, rule_id = UNIT_REPAIRS[source_unit]
        return UnitSemantics(source_unit, normalized, rule_id)
    if not source_unit:
        if dimensionless_confirmed:
            return UnitSemantics(source_unit, "1", "empty-confirmed-dimensionless")
        return UnitSemantics(source_unit, "unknown", "empty-unit-unresolved")
    return UnitSemantics(source_unit, source_unit, "preserve-source-unit")


def is_anonymized_scaled_power(mapping: Mapping[str, Any]) -> bool:
    if bool(mapping.get("is_counter")):
        return False
    description = str(mapping.get("description", "")).casefold()
    source_unit = normalize_unit(str(mapping.get("source_unit", ""))).normalized_unit
    return "power" in description and source_unit in POWER_UNITS


def _feature_semantics(mapping: Mapping[str, Any]) -> dict[str, Any]:
    unit = normalize_unit(str(mapping["source_unit"]))
    scaled_power = is_anonymized_scaled_power(mapping)
    statistic = str(mapping["statistic"])
    return {
        "source_column": mapping["source_column"],
        "base_sensor": mapping["base_sensor"],
        "statistic": statistic,
        "enabled_by_default": statistic == "average",
        "disabled_reason": None if statistic == "average" else "non-average-disabled-by-default",
        "source_unit": unit.source_unit,
        "normalized_unit": unit.normalized_unit,
        "unit_rule_id": unit.rule_id,
        "unit_rule_version": unit.rule_version,
        "value_domain": "circular" if mapping["is_angle"] else "linear",
        "is_angle": mapping["is_angle"],
        "is_counter": mapping["is_counter"],
        "counter_policy": "detect-regression-reset-and-wrap" if mapping["is_counter"] else None,
        "value_semantics": "anonymized-rated-power-scaled" if scaled_power else "source-defined",
        "absolute_power_interpretation_allowed": not scaled_power,
        "description": mapping["description"],
    }


def build_quality_contract(manifest: Mapping[str, Any]) -> dict[str, Any]:
    verify_care_contract(manifest)
    farms: list[dict[str, Any]] = []
    all_enabled: list[str] = []
    unit_rule_counts: Counter[str] = Counter()
    scaled_power_count = 0
    for farm in manifest["farms"]:
        semantics = [_feature_semantics(mapping) for mapping in farm["column_mappings"]]
        enabled = [str(item["source_column"]) for item in semantics if item["enabled_by_default"]]
        all_enabled.extend(f"{farm['farm']}:{column}" for column in enabled)
        unit_rule_counts.update(str(item["unit_rule_id"]) for item in semantics)
        scaled_power_count += sum(
            item["value_semantics"] == "anonymized-rated-power-scaled" for item in semantics
        )
        farms.append(
            {
                "farm": farm["farm"],
                "feature_count": len(semantics),
                "default_enabled_avg_count": len(enabled),
                "default_disabled_non_avg_count": len(semantics) - len(enabled),
                "feature_semantics_sha256": _canonical_hash(semantics),
                "features": semantics,
            }
        )
    payload: dict[str, Any] = {
        "quality_contract_version": QUALITY_CONTRACT_VERSION,
        "quality_rule_version": QUALITY_RULE_VERSION,
        "feature_set_version": FEATURE_SET_VERSION,
        "feature_set_sha256": _canonical_hash(sorted(all_enabled)),
        "source_manifest_sha256": manifest["manifest_sha256"],
        "dataset_id": DATASET_ID,
        "dataset_version": DATASET_VERSION,
        "raw_value_policy": "preserve; quality findings are separate masks",
        "zero_value_policy": {
            "global_zero_to_null": False,
            "bc_mask_rule_id": ZERO_RUN_RULE_ID,
            "minimum_consecutive_zero_rows": DEFAULT_ZERO_RUN_MIN_LENGTH,
            "legal_short_or_uncorroborated_zero": "preserve-unmasked",
        },
        "status_policy": {
            "rule_version": STATUS_RULE_VERSION,
            "status_is_platform_quality": False,
            "explicit_trusted_allowlist_required": True,
            "A": {
                "train": "filter-by-explicit-trusted-status",
                "prediction": "retain-all-statuses-care-v6-exception",
            },
            "B": "short-disagreement-retained; sustained corroborated disagreement may mask",
            "C": "short-disagreement-retained; sustained corroborated disagreement may mask",
        },
        "time_semantics": {
            "rule_version": TIME_RULE_VERSION,
            "source_time_stamp_preserved": True,
            "anonymous_observed_at_preserved": True,
            "source_row_id_preserved": True,
            "timestamp_semantics": "independently-shifted-anonymized",
            "cross_event_ordering_allowed": False,
            "real_site_time_claim_allowed": False,
        },
        "physical_constraint_rules": [
            "std-dev-must-be-nonnegative",
            "minimum-less-than-or-equal-average-less-than-or-equal-maximum",
            "counter-regression-reset-wrap-detected-not-rewritten",
            "angles-use-circular-domain",
        ],
        "summary": {
            "feature_mapping_count": sum(int(farm["feature_count"]) for farm in farms),
            "default_enabled_avg_count": len(all_enabled),
            "default_disabled_non_avg_count": sum(
                int(farm["default_disabled_non_avg_count"]) for farm in farms
            ),
            "scaled_power_mapping_count": scaled_power_count,
            "unit_rule_counts": dict(sorted(unit_rule_counts.items())),
        },
        "farms": farms,
    }
    return {**payload, "quality_contract_sha256": _canonical_hash(payload)}


def verify_quality_contract(quality_contract: Mapping[str, Any]) -> None:
    actual = quality_contract.get("quality_contract_sha256")
    if not isinstance(actual, str):
        raise CareContractError("CARE quality contract is missing quality_contract_sha256")
    unsigned = {
        key: value for key, value in quality_contract.items() if key != "quality_contract_sha256"
    }
    expected = _canonical_hash(unsigned)
    if actual != expected:
        raise CareContractError(
            f"CARE quality contract hash mismatch: expected {expected}, got {actual}"
        )
