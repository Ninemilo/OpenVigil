"""Source event identities, ingestion batches and replay window validation."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal

from windops_backend.benchmarks.care.contract import DATASET_VERSION
from windops_backend.benchmarks.care.replay_run import (
    CARE_REPLAY_SOURCE_ID,
    FARMS,
    MAX_INGEST_BATCH_SIZE,
    MAX_SOURCE_EVENT_ID_LENGTH,
    SYNTHETIC_TIME_CLAIM,
    BenchmarkReplayRun,
    CareReplayError,
    ReplayCheckpoint,
    ReplayVariable,
    _require_non_empty,
    synthetic_observed_at,
)


@dataclass(frozen=True, slots=True)
class SourceEventIdentity:
    benchmark_replay_run_id: str
    farm: str
    event_id: int
    source_row_id: int
    variable_short_id: str


def build_source_event_id(
    run: BenchmarkReplayRun,
    source_row_id: int,
    variable: ReplayVariable,
) -> str:
    if run.variable_by_short_id(variable.short_id) != variable:
        raise CareReplayError("source event variable does not match the replay variable map")
    synthetic_observed_at(run, source_row_id)
    value = (
        f"care6:{run.benchmark_replay_run_id}:{run.farm}:{run.event_id}:"
        f"{source_row_id}:{variable.short_id}"
    )
    if len(value) > MAX_SOURCE_EVENT_ID_LENGTH:
        raise CareReplayError(f"source_event_id exceeds {MAX_SOURCE_EVENT_ID_LENGTH} chars")
    return value


def parse_source_event_id(run: BenchmarkReplayRun, value: str) -> SourceEventIdentity:
    if len(value) > MAX_SOURCE_EVENT_ID_LENGTH:
        raise CareReplayError("source_event_id exceeds the platform limit")
    parts = value.split(":")
    if len(parts) != 6 or parts[0] != "care6":
        raise CareReplayError("source_event_id does not use the frozen CARE v6 rule")
    try:
        event_id = int(parts[3])
        source_row_id = int(parts[4])
    except ValueError as exc:
        raise CareReplayError("source_event_id event and row identities must be integers") from exc
    identity = SourceEventIdentity(parts[1], parts[2], event_id, source_row_id, parts[5])
    if (
        identity.benchmark_replay_run_id != run.benchmark_replay_run_id
        or identity.farm != run.farm
        or identity.event_id != run.event_id
    ):
        raise CareReplayError("source_event_id belongs to another replay run or event")
    synthetic_observed_at(run, identity.source_row_id)
    run.variable_by_short_id(identity.variable_short_id)
    return identity


@dataclass(frozen=True, slots=True)
class ReplaySourceRow:
    source_row_id: int
    source_time_stamp: str
    anonymous_observed_at: str
    status_type_id: str
    values: tuple[tuple[str, float], ...]
    source_interval_seconds: float | None = None

    def __post_init__(self) -> None:
        if self.source_row_id < 0:
            raise CareReplayError("source_row_id cannot be negative")
        _require_non_empty(self.source_time_stamp, field="source_time_stamp")
        _require_non_empty(self.anonymous_observed_at, field="anonymous_observed_at")
        _require_non_empty(self.status_type_id, field="status_type_id")
        names = [name for name, _value in self.values]
        if names != sorted(names) or len(names) != len(set(names)):
            raise CareReplayError("source row values must have unique, sorted variable names")
        if any(not math.isfinite(value) for _name, value in self.values):
            raise CareReplayError("replay source values must be finite")
        if self.source_interval_seconds is not None and (
            not math.isfinite(self.source_interval_seconds) or self.source_interval_seconds <= 0
        ):
            raise CareReplayError("source_interval_seconds must be finite and positive")

    def value_for(self, variable: str) -> float:
        try:
            return dict(self.values)[variable]
        except KeyError as exc:
            raise CareReplayError(f"source row is missing selected variable {variable!r}") from exc


PlatformQuality = Literal["good", "uncertain", "bad"]


def build_replay_sample(
    run: BenchmarkReplayRun,
    row: ReplaySourceRow,
    variable: ReplayVariable,
    *,
    platform_quality: PlatformQuality = "good",
    quality_code: str = "CARE_V6_RAW_PRESERVED",
    quality_rule_id: str,
    quality_mask_refs: Sequence[str] = (),
) -> dict[str, Any]:
    if platform_quality not in {"good", "uncertain", "bad"}:
        raise CareReplayError(f"unsupported platform quality {platform_quality!r}")
    _require_non_empty(quality_code, field="quality_code")
    _require_non_empty(quality_rule_id, field="quality_rule_id")
    observed_at = synthetic_observed_at(run, row.source_row_id)
    source_event_id = build_source_event_id(run, row.source_row_id, variable)
    return {
        "source_event_id": source_event_id,
        "source_sequence": row.source_row_id,
        "turbine_id": run.online_turbine_id,
        "observed_at": observed_at.isoformat(),
        "variable": variable.canonical_variable,
        "value": row.value_for(variable.canonical_variable),
        "unit": variable.unit,
        "quality": platform_quality,
        "quality_code": quality_code,
        "attributes": {
            "benchmark_replay_run_id": run.benchmark_replay_run_id,
            "dataset_id": run.dataset_id,
            "dataset_version": run.dataset_version,
            "farm": run.farm,
            "event_id": run.event_id,
            "source_asset_id": run.source_asset_id,
            "logical_asset_id": run.logical_asset_id,
            "online_turbine_id": run.online_turbine_id,
            "source_row_id": row.source_row_id,
            "source_time_stamp": row.source_time_stamp,
            "anonymous_observed_at": row.anonymous_observed_at,
            "original_interval_seconds": row.source_interval_seconds,
            "observed_at_is_synthetic": True,
            "time_claim": SYNTHETIC_TIME_CLAIM,
            "time_rule_version": run.time_rule_version,
            "sequence_rule_version": run.sequence_rule_version,
            "source_event_id_rule_version": run.source_event_id_rule_version,
            "variable_short_id": variable.short_id,
            "canonical_variable": variable.canonical_variable,
            "statistic": variable.statistic,
            "status_type_id": row.status_type_id,
            "status_is_platform_quality": False,
            "quality_rule_id": quality_rule_id,
            "quality_mask_refs": list(quality_mask_refs),
            "raw_value_preserved": True,
        },
    }


def iter_replay_batches(
    run: BenchmarkReplayRun,
    rows: Iterable[ReplaySourceRow],
    *,
    quality_rule_id: str,
    batch_size: int = MAX_INGEST_BATCH_SIZE,
) -> Iterator[tuple[dict[str, Any], ...]]:
    if not 1 <= batch_size <= MAX_INGEST_BATCH_SIZE:
        raise CareReplayError(f"batch_size must be within 1..{MAX_INGEST_BATCH_SIZE}")
    expected_row_id = run.window_start_row_id
    batch: list[dict[str, Any]] = []
    seen_rows = 0
    for row in rows:
        if row.source_row_id != expected_row_id:
            raise CareReplayError(
                f"replay rows must preserve the contiguous source IDs; expected {expected_row_id}, "
                f"got {row.source_row_id}"
            )
        expected_row_id += 1
        seen_rows += 1
        for variable in run.selected_variables:
            if row.source_row_id <= run.checkpoint.row_for(variable.short_id):
                continue
            batch.append(
                build_replay_sample(
                    run,
                    row,
                    variable,
                    quality_rule_id=quality_rule_id,
                )
            )
            if len(batch) == batch_size:
                yield tuple(batch)
                batch.clear()
    expected_count = run.window_end_row_id - run.window_start_row_id + 1
    if seen_rows != expected_count or expected_row_id - 1 != run.window_end_row_id:
        raise CareReplayError("replay rows do not exactly cover the configured inclusive window")
    if batch:
        yield tuple(batch)


def replay_ingest_request(samples: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    if not 1 <= len(samples) <= MAX_INGEST_BATCH_SIZE:
        raise CareReplayError("ingest request must contain between 1 and 1000 replay samples")
    validate_replay_window(samples)
    return {"source_id": CARE_REPLAY_SOURCE_ID, "samples": [dict(item) for item in samples]}


def advance_checkpoint(
    run: BenchmarkReplayRun,
    confirmed_samples: Iterable[Mapping[str, Any]],
) -> BenchmarkReplayRun:
    confirmed: dict[str, set[int]] = defaultdict(set)
    for sample in confirmed_samples:
        source_event_id = sample.get("source_event_id")
        if not isinstance(source_event_id, str):
            raise CareReplayError("confirmed sample is missing source_event_id")
        identity = parse_source_event_id(run, source_event_id)
        if sample.get("turbine_id") != run.online_turbine_id:
            raise CareReplayError("confirmed sample belongs to another online replay instance")
        if sample.get("source_sequence") != identity.source_row_id:
            raise CareReplayError("confirmed sample sequence disagrees with its source event ID")
        if (
            sample.get("variable")
            != run.variable_by_short_id(identity.variable_short_id).canonical_variable
        ):
            raise CareReplayError("confirmed sample variable disagrees with its source event ID")
        confirmed[identity.variable_short_id].add(identity.source_row_id)
    if not confirmed:
        raise CareReplayError("cannot advance a checkpoint without confirmed samples")
    updated = dict(run.checkpoint.last_confirmed_rows)
    original = dict(updated)
    for variable_id, row_ids in confirmed.items():
        current = updated[variable_id]
        new_rows = sorted(row_id for row_id in row_ids if row_id > current)
        if not new_rows:
            continue
        expected = list(range(current + 1, new_rows[-1] + 1))
        if new_rows != expected:
            raise CareReplayError(
                f"checkpoint for {variable_id} cannot advance across an unconfirmed row"
            )
        updated[variable_id] = new_rows[-1]
    if updated == original:
        return run
    checkpoint = ReplayCheckpoint(
        run.benchmark_replay_run_id,
        tuple(sorted(updated.items())),
        run.checkpoint.revision + 1,
    )
    return replace(run, checkpoint=checkpoint)


@dataclass(frozen=True, slots=True)
class ReplayWindowIdentity:
    benchmark_replay_run_id: str
    dataset_version: str
    farm: str
    event_id: int
    online_turbine_id: str


def validate_replay_window(samples: Iterable[Mapping[str, Any]]) -> ReplayWindowIdentity:
    identities: set[ReplayWindowIdentity] = set()
    count = 0
    for sample in samples:
        count += 1
        attributes = sample.get("attributes")
        if not isinstance(attributes, Mapping):
            raise CareReplayError("replay sample is missing governed attributes")
        try:
            identity = ReplayWindowIdentity(
                benchmark_replay_run_id=str(attributes["benchmark_replay_run_id"]),
                dataset_version=str(attributes["dataset_version"]),
                farm=str(attributes["farm"]),
                event_id=int(attributes["event_id"]),
                online_turbine_id=str(sample["turbine_id"]),
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise CareReplayError("replay sample has an incomplete window identity") from exc
        if attributes.get("online_turbine_id") != identity.online_turbine_id:
            raise CareReplayError("sample and attribute online replay identities disagree")
        if identity.dataset_version != DATASET_VERSION or identity.farm not in FARMS:
            raise CareReplayError("replay sample has an unsupported dataset or farm identity")
        if attributes.get("observed_at_is_synthetic") is not True:
            raise CareReplayError("replay sample does not identify its observed_at as synthetic")
        if attributes.get("time_claim") != SYNTHETIC_TIME_CLAIM:
            raise CareReplayError("replay sample does not carry the synthetic-time claim")
        source_event_id = sample.get("source_event_id")
        if (
            not isinstance(source_event_id, str)
            or len(source_event_id) > MAX_SOURCE_EVENT_ID_LENGTH
        ):
            raise CareReplayError("replay sample has an invalid source_event_id")
        parts = source_event_id.split(":")
        try:
            event_id = int(parts[3])
            source_row_id = int(parts[4])
        except (IndexError, ValueError) as exc:
            raise CareReplayError("replay sample has an invalid source_event_id") from exc
        if (
            len(parts) != 6
            or parts[0] != "care6"
            or parts[1] != identity.benchmark_replay_run_id
            or parts[2] != identity.farm
            or event_id != identity.event_id
            or sample.get("source_sequence") != source_row_id
            or attributes.get("source_row_id") != source_row_id
            or attributes.get("variable_short_id") != parts[5]
        ):
            raise CareReplayError("replay sample identity fields disagree")
        identities.add(identity)
    if count == 0:
        raise CareReplayError("replay/model window cannot be empty")
    if len(identities) != 1:
        raise CareReplayError("replay/model window cannot cross an event or replay run")
    return next(iter(identities))
