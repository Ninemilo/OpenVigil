from __future__ import annotations

import argparse
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal, cast

import windops_backend.benchmarks.care.replay_run as _run
import windops_backend.benchmarks.care.replay_samples as _samples
from windops_backend.benchmarks.care.artifact_utils import (
    canonical_json_sha256 as _sha256_json,
)
from windops_backend.benchmarks.care.contract import DATASET_ID, DATASET_VERSION
from windops_backend.benchmarks.care.replay_run import _require_utc

CARE_REPLAY_SOURCE_ID = _run.CARE_REPLAY_SOURCE_ID
FARMS = _run.FARMS
MAX_CUSTOM_QUERY_SPAN = _run.MAX_CUSTOM_QUERY_SPAN
MAX_INGEST_BATCH_SIZE = _run.MAX_INGEST_BATCH_SIZE
MAX_ONLINE_TURBINE_ID_LENGTH = _run.MAX_ONLINE_TURBINE_ID_LENGTH
MAX_SOURCE_EVENT_ID_LENGTH = _run.MAX_SOURCE_EVENT_ID_LENGTH
REPLAY_CONTRACT_VERSION = _run.REPLAY_CONTRACT_VERSION
REPLAY_RUN_ID_PATTERN = _run.REPLAY_RUN_ID_PATTERN
RUN_STATUSES = _run.RUN_STATUSES
SEQUENCE_RULE_VERSION = _run.SEQUENCE_RULE_VERSION
SOURCE_EVENT_DATASET_PREFIX = _run.SOURCE_EVENT_DATASET_PREFIX
SOURCE_EVENT_ID_RULE_VERSION = _run.SOURCE_EVENT_ID_RULE_VERSION
SYNTHETIC_INTERVAL = _run.SYNTHETIC_INTERVAL
SYNTHETIC_TIME_CLAIM = _run.SYNTHETIC_TIME_CLAIM
TERMINAL_RUN_STATUSES = _run.TERMINAL_RUN_STATUSES
TIME_RULE_VERSION = _run.TIME_RULE_VERSION
BenchmarkReplayRun = _run.BenchmarkReplayRun
CareReplayError = _run.CareReplayError
ReplayCheckpoint = _run.ReplayCheckpoint
ReplayMode = _run.ReplayMode
ReplayStatus = _run.ReplayStatus
ReplayVariable = _run.ReplayVariable
create_replay_run = _run.create_replay_run
logical_asset_id = _run.logical_asset_id
online_turbine_id = _run.online_turbine_id
synthetic_observed_at = _run.synthetic_observed_at
transition_replay_run = _run.transition_replay_run
validate_replay_run_registry = _run.validate_replay_run_registry


PlatformQuality = _samples.PlatformQuality
ReplaySourceRow = _samples.ReplaySourceRow
ReplayWindowIdentity = _samples.ReplayWindowIdentity
SourceEventIdentity = _samples.SourceEventIdentity
advance_checkpoint = _samples.advance_checkpoint
build_replay_sample = _samples.build_replay_sample
build_source_event_id = _samples.build_source_event_id
iter_replay_batches = _samples.iter_replay_batches
parse_source_event_id = _samples.parse_source_event_id
replay_ingest_request = _samples.replay_ingest_request
validate_replay_window = _samples.validate_replay_window


@dataclass(frozen=True, slots=True)
class ReplayQueryPlan:
    range_name: Literal["LIVE", "24H", "30D", "CUSTOM"]
    starts_at: datetime
    ends_at: datetime
    observed_at_is_synthetic: bool = True
    time_claim: str = SYNTHETIC_TIME_CLAIM
    time_rule_version: str = TIME_RULE_VERSION

    def contains(self, observed_at: datetime) -> bool:
        observed_at = _require_utc(observed_at, field="observed_at")
        return self.starts_at <= observed_at <= self.ends_at


def choose_query_plan(run: BenchmarkReplayRun, *, reference_at: datetime) -> ReplayQueryPlan:
    reference_at = _require_utc(reference_at, field="reference_at")
    starts_at = synthetic_observed_at(run, run.window_start_row_id)
    ends_at = synthetic_observed_at(run, run.window_end_row_id)
    if ends_at > reference_at:
        raise CareReplayError("synthetic replay time extends into the future at query time")
    for range_name, duration in (
        ("LIVE", timedelta(minutes=15)),
        ("24H", timedelta(hours=24)),
        ("30D", timedelta(days=30)),
    ):
        if starts_at >= reference_at - duration:
            return ReplayQueryPlan(cast(Any, range_name), starts_at, reference_at)
    return ReplayQueryPlan(
        "CUSTOM",
        starts_at - timedelta(seconds=1),
        ends_at + timedelta(seconds=1),
    )


def build_replay_contract() -> dict[str, Any]:
    contract: dict[str, Any] = {
        "schema_version": REPLAY_CONTRACT_VERSION,
        "dataset": {"id": DATASET_ID, "version": DATASET_VERSION},
        "source": {
            "source_id": CARE_REPLAY_SOURCE_ID,
            "maximum_ingest_batch_size": MAX_INGEST_BATCH_SIZE,
            "governance": "preconfigured-source-policy",
        },
        "asset_identity": {
            "logical": "CARE-<farm>-<source_asset>",
            "online": "CR6-<run8>-<farm><asset-token>-E<event>",
            "online_max_length": MAX_ONLINE_TURBINE_ID_LENGTH,
            "online_scope": ["benchmark_replay_run_id", "event_id"],
            "reuse_across_runs": False,
        },
        "benchmark_replay_run": {
            "immutable_identity_fields": [
                "benchmark_replay_run_id",
                "dataset_id",
                "dataset_version",
                "farm",
                "event_id",
                "source_asset_id",
                "logical_asset_id",
                "online_turbine_id",
                "replay_anchor_at",
                "time_rule_version",
                "sequence_rule_version",
                "source_event_id_rule_version",
                "selected_variables",
                "window",
            ],
            "statuses": sorted(RUN_STATUSES),
            "terminal_statuses": sorted(TERMINAL_RUN_STATUSES),
            "checkpoint_scope": "per-variable-stable-short-id",
            "checkpoint_advance": "contiguous-confirmed-source-rows-only",
        },
        "time_rule": {
            "version": TIME_RULE_VERSION,
            "expression": ("replay_anchor_at + (source_row_id - window_start_row_id) * 10 minutes"),
            "anchor_semantics": "synthetic observed_at of the first selected source row",
            "anchor_immutable_after_create": True,
            "interval_seconds": int(SYNTHETIC_INTERVAL.total_seconds()),
            "claim": SYNTHETIC_TIME_CLAIM,
            "preserved": [
                "source_time_stamp",
                "anonymous_observed_at",
                "original_interval_seconds",
                "source_row_id",
            ],
            "query_ranges": ["LIVE", "24H", "30D", "CUSTOM"],
            "maximum_custom_query_span_seconds": int(
                (MAX_CUSTOM_QUERY_SPAN + timedelta(seconds=2)).total_seconds()
            ),
        },
        "sequence_rule": {
            "version": SEQUENCE_RULE_VERSION,
            "source_sequence": "unmodified source_row_id",
            "watermark_scope": ["source_id", "online_turbine_id", "variable"],
            "window_rows_are_not_renumbered": True,
        },
        "source_event_id_rule": {
            "version": SOURCE_EVENT_ID_RULE_VERSION,
            "format": "care6:<run8>:<farm>:<event>:<source-row>:<variable-short-id>",
            "dataset_version_token": SOURCE_EVENT_DATASET_PREFIX,
            "maximum_length": MAX_SOURCE_EVENT_ID_LENGTH,
            "variable_identity": "v + first 11 sha256 hex of canonical variable",
            "variable_map_required_for_reversal": True,
        },
        "idempotency": {
            "same_run_same_step": "same source_event_id and payload; receipt duplicate",
            "same_key_different_payload": "conflict",
            "new_run": "new run ID, online turbine ID, stream, and source_event_id namespace",
        },
        "data_semantics": {
            "selected_statistics": ["average"],
            "status_type_id_is_platform_quality": False,
            "raw_value_preserved": True,
            "quality_rules_and_masks_are_attributes": True,
            "model_windows_must_match": [
                "dataset_version",
                "farm",
                "event_id",
                "benchmark_replay_run_id",
                "online_turbine_id",
            ],
        },
        "phase_boundaries": {
            "database_entities_and_migration": "CARE-H002",
            "actual_two-event_platform_replay": "CARE-H005",
        },
    }
    contract["contract_sha256"] = _sha256_json(contract)
    return contract


def verify_replay_contract(contract: Mapping[str, Any]) -> None:
    actual_hash = contract.get("contract_sha256")
    if not isinstance(actual_hash, str):
        raise CareReplayError("replay contract is missing contract_sha256")
    unsigned = {key: value for key, value in contract.items() if key != "contract_sha256"}
    expected_hash = _sha256_json(unsigned)
    if actual_hash != expected_hash:
        raise CareReplayError(
            f"replay contract hash mismatch: expected {expected_hash}, got {actual_hash}"
        )
    expected = build_replay_contract()
    if dict(contract) != expected:
        raise CareReplayError("replay contract semantics differ from the frozen implementation")


def write_replay_contract(path: Path, contract: Mapping[str, Any] | None = None) -> None:
    document = dict(contract or build_replay_contract())
    verify_replay_contract(document)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Write the immutable CARE v6 replay contract")
    parser.add_argument("output", type=Path, help="Project-local replay contract JSON path")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    write_replay_contract(args.output)
    return 0
