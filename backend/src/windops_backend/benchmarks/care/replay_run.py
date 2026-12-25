"""Replay run identities, synthetic clock, checkpoints and state transitions."""

from __future__ import annotations

import hashlib
import math
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, cast

from windops_backend.benchmarks.care.contract import DATASET_ID, DATASET_VERSION

REPLAY_CONTRACT_VERSION = "care-v6-replay-contract-v1"
TIME_RULE_VERSION = "care-v6-fixed-10m-window-relative-v1"
SEQUENCE_RULE_VERSION = "care-v6-source-row-sequence-v1"
SOURCE_EVENT_ID_RULE_VERSION = "care-v6-source-event-id-v1"
SOURCE_EVENT_DATASET_PREFIX = "care6"
CARE_REPLAY_SOURCE_ID = "care-v6-replay"
SYNTHETIC_TIME_CLAIM = "synthetic-replay-time-not-field-time"
SYNTHETIC_INTERVAL = timedelta(minutes=10)
MAX_SOURCE_EVENT_ID_LENGTH = 128
MAX_ONLINE_TURBINE_ID_LENGTH = 32
MAX_INGEST_BATCH_SIZE = 1000
MAX_CUSTOM_QUERY_SPAN = timedelta(days=365) - timedelta(seconds=2)
REPLAY_RUN_ID_PATTERN = re.compile(r"^[a-z0-9]{8}$")
FARMS = frozenset({"A", "B", "C"})
RUN_STATUSES = frozenset({"pending", "running", "cancelling", "cancelled", "completed", "failed"})
TERMINAL_RUN_STATUSES = frozenset({"cancelled", "completed", "failed"})


class CareReplayError(ValueError):
    """Raised when a replay would violate the frozen CARE isolation contract."""


def _require_utc(value: datetime, *, field: str) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise CareReplayError(f"{field} must include an explicit timezone")
    normalized = value.astimezone(UTC)
    if value.utcoffset() != timedelta(0):
        raise CareReplayError(f"{field} must be normalized to UTC")
    return normalized


def _require_non_empty(value: str, *, field: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise CareReplayError(f"{field} cannot be empty")
    return normalized


def _asset_token(source_asset_id: str) -> str:
    normalized = re.sub(r"[^A-Za-z0-9]", "", source_asset_id).upper()
    if normalized and len(normalized) <= 6:
        return normalized
    return f"X{hashlib.sha256(source_asset_id.encode('utf-8')).hexdigest()[:5].upper()}"


def logical_asset_id(farm: str, source_asset_id: str) -> str:
    if farm not in FARMS:
        raise CareReplayError(f"unsupported CARE farm {farm!r}")
    source_asset_id = _require_non_empty(source_asset_id, field="source_asset_id")
    return f"CARE-{farm}-{source_asset_id}"


def online_turbine_id(
    benchmark_replay_run_id: str,
    farm: str,
    source_asset_id: str,
    event_id: int,
) -> str:
    if REPLAY_RUN_ID_PATTERN.fullmatch(benchmark_replay_run_id) is None:
        raise CareReplayError(
            "benchmark_replay_run_id must be exactly eight lowercase alphanumerics"
        )
    if farm not in FARMS:
        raise CareReplayError(f"unsupported CARE farm {farm!r}")
    if not 0 <= event_id <= 94:
        raise CareReplayError("event_id must be in the CARE v6 range 0..94")
    value = (
        f"CR6-{benchmark_replay_run_id.upper()}-{farm}{_asset_token(source_asset_id)}-E{event_id}"
    )
    if len(value) > MAX_ONLINE_TURBINE_ID_LENGTH:  # pragma: no cover - formula is bounded
        raise CareReplayError(f"online turbine ID exceeds {MAX_ONLINE_TURBINE_ID_LENGTH} chars")
    return value


@dataclass(frozen=True, slots=True)
class ReplayVariable:
    canonical_variable: str
    unit: str
    statistic: str = "average"
    short_id: str = ""

    def __post_init__(self) -> None:
        variable = _require_non_empty(self.canonical_variable, field="canonical_variable")
        unit = _require_non_empty(self.unit, field="unit")
        if len(variable) > 96:
            raise CareReplayError("canonical_variable exceeds the SCADA 96-character limit")
        if len(unit) > 24:
            raise CareReplayError("unit exceeds the SCADA 24-character limit")
        if self.statistic != "average":
            raise CareReplayError(
                "the first CARE replay contract only permits selected Avg signals"
            )
        expected = self.stable_short_id(variable)
        if self.short_id and self.short_id != expected:
            raise CareReplayError(
                f"variable short_id mismatch for {variable}: expected {expected}, "
                f"got {self.short_id}"
            )
        object.__setattr__(self, "canonical_variable", variable)
        object.__setattr__(self, "unit", unit)
        object.__setattr__(self, "short_id", expected)

    @staticmethod
    def stable_short_id(canonical_variable: str) -> str:
        return f"v{hashlib.sha256(canonical_variable.encode('utf-8')).hexdigest()[:11]}"

    def to_document(self) -> dict[str, str]:
        return {
            "short_id": self.short_id,
            "canonical_variable": self.canonical_variable,
            "statistic": self.statistic,
            "unit": self.unit,
        }


@dataclass(frozen=True, slots=True)
class ReplayCheckpoint:
    benchmark_replay_run_id: str
    last_confirmed_rows: tuple[tuple[str, int], ...]
    revision: int = 0

    def __post_init__(self) -> None:
        if REPLAY_RUN_ID_PATTERN.fullmatch(self.benchmark_replay_run_id) is None:
            raise CareReplayError("checkpoint has an invalid replay run ID")
        if self.revision < 0:
            raise CareReplayError("checkpoint revision cannot be negative")
        variable_ids = [variable_id for variable_id, _row_id in self.last_confirmed_rows]
        if variable_ids != sorted(variable_ids) or len(variable_ids) != len(set(variable_ids)):
            raise CareReplayError("checkpoint variable entries must be unique and sorted")

    def row_for(self, variable_short_id: str) -> int:
        try:
            return dict(self.last_confirmed_rows)[variable_short_id]
        except KeyError as exc:
            raise CareReplayError(
                f"checkpoint does not contain variable {variable_short_id}"
            ) from exc

    def to_document(self) -> dict[str, Any]:
        return {
            "benchmark_replay_run_id": self.benchmark_replay_run_id,
            "revision": self.revision,
            "last_confirmed_rows": dict(self.last_confirmed_rows),
        }

    @classmethod
    def from_document(cls, value: Mapping[str, Any]) -> ReplayCheckpoint:
        raw_rows = value.get("last_confirmed_rows")
        if not isinstance(raw_rows, Mapping):
            raise CareReplayError("checkpoint document is missing last_confirmed_rows")
        if not all(isinstance(key, str) and isinstance(row, int) for key, row in raw_rows.items()):
            raise CareReplayError("checkpoint rows must map variable IDs to integer source rows")
        run_id = value.get("benchmark_replay_run_id")
        revision = value.get("revision")
        if not isinstance(run_id, str) or not isinstance(revision, int):
            raise CareReplayError("checkpoint document has invalid identity or revision")
        return cls(run_id, tuple(sorted(cast(Mapping[str, int], raw_rows).items())), revision)


ReplayMode = Literal["live-relative", "historical-fixed"]
ReplayStatus = Literal["pending", "running", "cancelling", "cancelled", "completed", "failed"]


@dataclass(frozen=True, slots=True)
class BenchmarkReplayRun:
    benchmark_replay_run_id: str
    farm: str
    event_id: int
    source_asset_id: str
    logical_asset_id: str
    online_turbine_id: str
    replay_mode: ReplayMode
    speed: float
    status: ReplayStatus
    replay_anchor_at: datetime
    selected_variables: tuple[ReplayVariable, ...]
    window_start_row_id: int
    window_end_row_id: int
    checkpoint: ReplayCheckpoint
    created_by: str
    created_at: datetime
    dataset_id: str = DATASET_ID
    dataset_version: str = DATASET_VERSION
    time_rule_version: str = TIME_RULE_VERSION
    sequence_rule_version: str = SEQUENCE_RULE_VERSION
    source_event_id_rule_version: str = SOURCE_EVENT_ID_RULE_VERSION
    model_id: str | None = None
    deployment_id: str | None = None
    threshold_policy_id: str | None = None
    cancelled_by: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    error: str | None = None

    def __post_init__(self) -> None:
        if self.dataset_id != DATASET_ID or self.dataset_version != DATASET_VERSION:
            raise CareReplayError("BenchmarkReplayRun is restricted to the frozen CARE v6 dataset")
        if self.farm not in FARMS or not 0 <= self.event_id <= 94:
            raise CareReplayError("BenchmarkReplayRun has an invalid CARE farm/event identity")
        if REPLAY_RUN_ID_PATTERN.fullmatch(self.benchmark_replay_run_id) is None:
            raise CareReplayError(
                "benchmark_replay_run_id must be exactly eight lowercase alphanumerics"
            )
        expected_logical = logical_asset_id(self.farm, self.source_asset_id)
        expected_online = online_turbine_id(
            self.benchmark_replay_run_id,
            self.farm,
            self.source_asset_id,
            self.event_id,
        )
        if self.logical_asset_id != expected_logical or self.online_turbine_id != expected_online:
            raise CareReplayError(
                "replay logical/online asset identity does not match its run and event"
            )
        if self.replay_mode not in {"live-relative", "historical-fixed"}:
            raise CareReplayError(f"unsupported replay mode {self.replay_mode!r}")
        if not math.isfinite(self.speed) or self.speed <= 0:
            raise CareReplayError("replay speed must be finite and greater than zero")
        if self.status not in RUN_STATUSES:
            raise CareReplayError(f"unsupported replay status {self.status!r}")
        _require_utc(self.replay_anchor_at, field="replay_anchor_at")
        _require_utc(self.created_at, field="created_at")
        for field_name, value in (
            ("started_at", self.started_at),
            ("finished_at", self.finished_at),
        ):
            if value is not None:
                _require_utc(value, field=field_name)
        _require_non_empty(self.created_by, field="created_by")
        if self.window_start_row_id < 0 or self.window_end_row_id < self.window_start_row_id:
            raise CareReplayError("replay row window must be a non-negative inclusive interval")
        if (
            SYNTHETIC_INTERVAL * (self.window_end_row_id - self.window_start_row_id)
            > MAX_CUSTOM_QUERY_SPAN
        ):
            raise CareReplayError("replay window exceeds the platform's 365-day query boundary")
        if not self.selected_variables:
            raise CareReplayError("replay must select at least one Avg variable")
        variable_names = [item.canonical_variable for item in self.selected_variables]
        variable_ids = [item.short_id for item in self.selected_variables]
        if len(variable_names) != len(set(variable_names)) or len(variable_ids) != len(
            set(variable_ids)
        ):
            raise CareReplayError("replay variable names and short IDs must be unique")
        if variable_ids != sorted(variable_ids):
            raise CareReplayError("selected replay variables must be ordered by stable short ID")
        if self.time_rule_version != TIME_RULE_VERSION:
            raise CareReplayError("unknown replay time rule version")
        if self.sequence_rule_version != SEQUENCE_RULE_VERSION:
            raise CareReplayError("unknown replay sequence rule version")
        if self.source_event_id_rule_version != SOURCE_EVENT_ID_RULE_VERSION:
            raise CareReplayError("unknown replay source-event rule version")
        if self.checkpoint.benchmark_replay_run_id != self.benchmark_replay_run_id:
            raise CareReplayError("checkpoint belongs to another replay run")
        expected_checkpoint_ids = sorted(variable_ids)
        actual_checkpoint_ids = [item[0] for item in self.checkpoint.last_confirmed_rows]
        if actual_checkpoint_ids != expected_checkpoint_ids:
            raise CareReplayError("checkpoint variables do not exactly match selected variables")
        for _variable_id, row_id in self.checkpoint.last_confirmed_rows:
            if not self.window_start_row_id - 1 <= row_id <= self.window_end_row_id:
                raise CareReplayError("checkpoint row lies outside the replay window")
        if self.status == "cancelled" and not self.cancelled_by:
            raise CareReplayError("cancelled replay must record cancelled_by")
        if self.status == "failed" and not self.error:
            raise CareReplayError("failed replay must record an error")
        if self.status in TERMINAL_RUN_STATUSES and self.finished_at is None:
            raise CareReplayError("terminal replay must record finished_at")
        if self.status == "completed" and any(
            row_id != self.window_end_row_id
            for _variable_id, row_id in self.checkpoint.last_confirmed_rows
        ):
            raise CareReplayError("completed replay must have a complete per-variable checkpoint")

    def variable_by_short_id(self, short_id: str) -> ReplayVariable:
        for variable in self.selected_variables:
            if variable.short_id == short_id:
                return variable
        raise CareReplayError(f"unknown replay variable short ID {short_id!r}")

    def variable_by_name(self, name: str) -> ReplayVariable:
        for variable in self.selected_variables:
            if variable.canonical_variable == name:
                return variable
        raise CareReplayError(f"variable {name!r} is not selected by this replay")

    def to_document(self) -> dict[str, Any]:
        return {
            "benchmark_replay_run_id": self.benchmark_replay_run_id,
            "dataset_id": self.dataset_id,
            "dataset_version": self.dataset_version,
            "farm": self.farm,
            "event_id": self.event_id,
            "source_asset_id": self.source_asset_id,
            "logical_asset_id": self.logical_asset_id,
            "online_turbine_id": self.online_turbine_id,
            "replay_mode": self.replay_mode,
            "speed": self.speed,
            "status": self.status,
            "replay_anchor_at": self.replay_anchor_at.isoformat(),
            "time_rule_version": self.time_rule_version,
            "sequence_rule_version": self.sequence_rule_version,
            "source_event_id_rule_version": self.source_event_id_rule_version,
            "selected_variables": [item.to_document() for item in self.selected_variables],
            "window": {
                "start_source_row_id": self.window_start_row_id,
                "end_source_row_id": self.window_end_row_id,
            },
            "model_id": self.model_id,
            "deployment_id": self.deployment_id,
            "threshold_policy_id": self.threshold_policy_id,
            "created_by": self.created_by,
            "cancelled_by": self.cancelled_by,
            "created_at": self.created_at.isoformat(),
            "started_at": self.started_at.isoformat() if self.started_at else None,
            "finished_at": self.finished_at.isoformat() if self.finished_at else None,
            "error": self.error,
            "checkpoint": self.checkpoint.to_document(),
        }


def create_replay_run(
    *,
    benchmark_replay_run_id: str,
    farm: str,
    event_id: int,
    source_asset_id: str,
    replay_anchor_at: datetime,
    selected_variables: Iterable[ReplayVariable],
    window_start_row_id: int,
    window_end_row_id: int,
    created_by: str,
    created_at: datetime,
    replay_mode: ReplayMode = "live-relative",
    speed: float = 1.0,
    model_id: str | None = None,
    deployment_id: str | None = None,
    threshold_policy_id: str | None = None,
) -> BenchmarkReplayRun:
    if REPLAY_RUN_ID_PATTERN.fullmatch(benchmark_replay_run_id) is None:
        raise CareReplayError(
            "benchmark_replay_run_id must be exactly eight lowercase alphanumerics"
        )
    variables = tuple(sorted(selected_variables, key=lambda item: item.short_id))
    checkpoint = ReplayCheckpoint(
        benchmark_replay_run_id=benchmark_replay_run_id,
        last_confirmed_rows=tuple((item.short_id, window_start_row_id - 1) for item in variables),
    )
    return BenchmarkReplayRun(
        benchmark_replay_run_id=benchmark_replay_run_id,
        farm=farm,
        event_id=event_id,
        source_asset_id=source_asset_id,
        logical_asset_id=logical_asset_id(farm, source_asset_id),
        online_turbine_id=online_turbine_id(
            benchmark_replay_run_id, farm, source_asset_id, event_id
        ),
        replay_mode=replay_mode,
        speed=speed,
        status="pending",
        replay_anchor_at=_require_utc(replay_anchor_at, field="replay_anchor_at"),
        selected_variables=variables,
        window_start_row_id=window_start_row_id,
        window_end_row_id=window_end_row_id,
        checkpoint=checkpoint,
        created_by=created_by,
        created_at=_require_utc(created_at, field="created_at"),
        model_id=model_id,
        deployment_id=deployment_id,
        threshold_policy_id=threshold_policy_id,
    )


def validate_replay_run_registry(
    runs: Iterable[BenchmarkReplayRun],
) -> tuple[BenchmarkReplayRun, ...]:
    materialized = tuple(runs)
    run_ids = [run.benchmark_replay_run_id for run in materialized]
    online_ids = [run.online_turbine_id for run in materialized]
    if len(run_ids) != len(set(run_ids)):
        raise CareReplayError("a benchmark replay run ID cannot be registered more than once")
    if len(online_ids) != len(set(online_ids)):
        raise CareReplayError("an online replay turbine ID cannot be reused across runs")
    return materialized


def synthetic_observed_at(run: BenchmarkReplayRun, source_row_id: int) -> datetime:
    if not run.window_start_row_id <= source_row_id <= run.window_end_row_id:
        raise CareReplayError(f"source row {source_row_id} lies outside the replay window")
    return run.replay_anchor_at + SYNTHETIC_INTERVAL * (source_row_id - run.window_start_row_id)


_ALLOWED_TRANSITIONS: Mapping[str, frozenset[str]] = {
    "pending": frozenset({"running", "cancelled", "failed"}),
    "running": frozenset({"cancelling", "completed", "failed"}),
    "cancelling": frozenset({"cancelled", "failed"}),
    "cancelled": frozenset(),
    "completed": frozenset(),
    "failed": frozenset(),
}


def transition_replay_run(
    run: BenchmarkReplayRun,
    target: ReplayStatus,
    *,
    at: datetime,
    actor: str | None = None,
    error: str | None = None,
) -> BenchmarkReplayRun:
    at = _require_utc(at, field="transition time")
    if target not in _ALLOWED_TRANSITIONS[run.status]:
        raise CareReplayError(f"invalid replay status transition {run.status} -> {target}")
    changes: dict[str, Any] = {"status": target}
    if target == "running":
        changes["started_at"] = at
    if target == "cancelling":
        changes["cancelled_by"] = _require_non_empty(actor or "", field="cancelling actor")
    if target == "cancelled":
        changes["cancelled_by"] = _require_non_empty(
            actor or run.cancelled_by or "", field="cancelled_by"
        )
        changes["finished_at"] = at
    if target == "failed":
        changes["error"] = _require_non_empty(error or "", field="replay error")
        changes["finished_at"] = at
    if target == "completed":
        changes["finished_at"] = at
    return replace(run, **changes)
