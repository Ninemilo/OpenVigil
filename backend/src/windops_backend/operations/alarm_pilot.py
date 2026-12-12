"""Read-only, same-cohort reporting for isolated alarm pilot archives."""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
from collections import Counter
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, inspect, null, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from windops_backend.alarm_grouping_contract import MAIN_BEARING_VARIABLE, AlarmGroupingRule
from windops_backend.models import (
    Alarm,
    AlarmGroup,
    AlarmGroupMember,
    DomainEvent,
    IngestReceipt,
    Mission,
    QuarantinedScadaSample,
    ScadaSample,
    Turbine,
)
from windops_backend.operations.load_contracts import nearest_rank
from windops_backend.operations.report_io import write_new_json
from windops_backend.services.alarm_grouping import as_utc

Mode = Literal["off", "shadow", "grouped"]
MissionOrder = Literal["mission_created_at", "source_observed_at"]
AckState = Literal["confirmed", "after_cutoff", "missing", "invalid"]
GroupReason = Literal[
    "new_group",
    "within_window",
    "late_within_window",
    "closed_group_evidence",
    "late_unassigned",
    "unit_mismatch",
]
Token = Annotated[str, Field(min_length=1, max_length=128)]
Hash = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
MAX_COHORT = 10_000


class PilotDocument(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


def _parse_pilot_document[T: PilotDocument](document_type: type[T], raw: bytes) -> T:
    def unique_fields(pairs: list[tuple[str, object]]) -> dict[str, object]:
        fields: dict[str, object] = {}
        for name, value in pairs:
            if name in fields:
                raise ValueError("duplicate alarm pilot JSON field")
            fields[name] = value
        return fields

    # Preserve Pydantic's JSON validation for the original bytes after checking key uniqueness.
    try:
        json.loads(raw, object_pairs_hook=unique_fields)
    except RecursionError as exc:
        raise ValueError("alarm pilot JSON is too deeply nested") from exc
    return document_type.model_validate_json(raw)


class Shift(PilotDocument):
    name: Token
    start: AwareDatetime
    end: AwareDatetime


class Cohort(PilotDocument):
    schema_version: Literal[1]
    turbine_id: Token
    source_event_ids: tuple[Token, ...] = Field(min_length=1, max_length=MAX_COHORT)
    as_of: AwareDatetime
    shifts: tuple[Shift, ...] = Field(min_length=1, max_length=100)
    expert_episodes: dict[Token, Token] = Field(default_factory=dict, max_length=MAX_COHORT)

    @model_validator(mode="after")
    def validate_cohort(self) -> Cohort:
        source_ids = set(self.source_event_ids)
        if len(source_ids) != len(self.source_event_ids):
            raise ValueError("source event IDs must be unique")
        if not self.expert_episodes.keys() <= source_ids:
            raise ValueError("expert labels must refer to source events in the cohort")
        if len({shift.name for shift in self.shifts}) != len(self.shifts):
            raise ValueError("shift names must be unique")
        previous_end: datetime | None = None
        for shift in self.shifts:
            if shift.start >= shift.end or shift.end > self.as_of:
                raise ValueError("shifts must have positive duration and end by the cutoff")
            if previous_end is not None and shift.start < previous_end:
                raise ValueError("shifts must be ordered and must not overlap")
            previous_end = shift.end
        return self


class FrozenRuleIdentity(PilotDocument):
    version: Token
    unit: Token
    sha256: Hash


class ReceiptEvidence(PilotDocument):
    payload_sha256: Hash
    observed_at: AwareDatetime
    received_at: AwareDatetime | None = None
    disposition: Literal["accepted", "quarantined"]
    alarm_id: Token | None = None
    mission_id: Token | None = None
    mission_created_at: AwareDatetime | None = None
    group_primary_event_id: Token | None = None
    group_reason: GroupReason | None = None
    frozen_rule: FrozenRuleIdentity | None = None
    acknowledgement: AckState = "missing"
    first_acknowledged_at: AwareDatetime | None = None
    acknowledgement_recorded_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_evidence(self) -> ReceiptEvidence:
        if (self.acknowledgement == "confirmed") != (self.first_acknowledged_at is not None):
            raise ValueError("only confirmed evidence has an acknowledgement timestamp")
        if self.acknowledgement_recorded_at is not None and self.acknowledgement != "confirmed":
            raise ValueError("only confirmed evidence includes the audit recording timestamp")
        if self.mission_created_at is not None and self.mission_id is None:
            raise ValueError("a Mission creation timestamp requires a Mission")
        if self.alarm_id is None and (
            self.mission_id is not None
            or self.group_reason is not None
            or self.group_primary_event_id is not None
            or self.acknowledgement != "missing"
        ):
            raise ValueError("handling evidence requires an original alarm")
        if self.disposition == "quarantined" and self.alarm_id is not None:
            raise ValueError("quarantined receipts cannot have an alarm")
        belongs = self.group_reason in {
            "new_group",
            "within_window",
            "late_within_window",
            "closed_group_evidence",
        }
        if belongs != (self.group_primary_event_id is not None):
            raise ValueError("group membership and decision must agree")
        if self.frozen_rule is not None and self.group_reason is None:
            raise ValueError("frozen rule evidence requires a persisted grouping decision")
        return self


class PilotSnapshot(PilotDocument):
    cohort: Cohort
    mode: Mode
    receipts: dict[Token, ReceiptEvidence] = Field(max_length=MAX_COHORT)

    @model_validator(mode="after")
    def validate_snapshot(self) -> PilotSnapshot:
        if self.receipts.keys() != set(self.cohort.source_event_ids):
            raise ValueError("archive must contain the complete source cohort")
        missions = [receipt.mission_id for receipt in self.receipts.values() if receipt.mission_id]
        if len(set(missions)) != len(missions):
            raise ValueError("a Mission must have only one original alarm")
        for event_id, receipt in self.receipts.items():
            if receipt.received_at is not None and receipt.received_at > self.cohort.as_of:
                raise ValueError("source receipt timestamp follows the snapshot cutoff")
            if (
                receipt.mission_created_at is not None
                and receipt.mission_created_at > self.cohort.as_of
            ):
                raise ValueError("Mission creation timestamp follows the snapshot cutoff")
            if (acknowledged := receipt.first_acknowledged_at) is not None and not (
                max(receipt.observed_at, receipt.received_at or receipt.observed_at)
                <= acknowledged
                <= (receipt.acknowledgement_recorded_at or self.cohort.as_of)
                <= self.cohort.as_of
            ):
                raise ValueError("confirmation timestamp is outside the valid interval")
            if self.mode == "off" and receipt.group_reason is not None:
                raise ValueError("an off snapshot cannot contain grouping decisions")
            if self.mode != "off" and receipt.alarm_id is not None and receipt.group_reason is None:
                raise ValueError("an enabled snapshot must record each alarm grouping decision")
            if (primary_id := receipt.group_primary_event_id) is not None:
                primary = self.receipts.get(primary_id)
                if primary is None or primary.group_primary_event_id != primary_id:
                    raise ValueError(f"group primary for {event_id} must be present in the cohort")
                if primary.frozen_rule != receipt.frozen_rule:
                    raise ValueError(
                        "group members must share their primary's frozen rule identity"
                    )
        return self


class PendingState(PilotDocument):
    mode: Mode
    archive_sha256: Hash
    standalone_alarm_ids: tuple[Token, ...] = Field(max_length=MAX_COHORT)
    group_ids: tuple[Token, ...] = Field(max_length=MAX_COHORT)
    shadow_group_ids: tuple[Token, ...] | None = Field(default=None, max_length=MAX_COHORT)

    @model_validator(mode="after")
    def validate_state(self) -> PendingState:
        if self.mode != "grouped" and self.group_ids:
            raise ValueError("only grouped mode has actual pending groups")
        if (self.mode == "shadow") != (self.shadow_group_ids is not None):
            raise ValueError("only shadow mode must disclose projected pending groups")
        for identifiers in (self.standalone_alarm_ids, self.group_ids, self.shadow_group_ids or ()):
            if len(identifiers) != len(set(identifiers)):
                raise ValueError("pending item IDs must be unique")
        return self

    def counts(self) -> dict[str, int | str | None]:
        return {
            "archive_sha256": self.archive_sha256,
            "observed_pending_standalone_alarms": len(self.standalone_alarm_ids),
            "observed_pending_groups": len(self.group_ids),
            "shadow_projected_pending_groups": (
                len(self.shadow_group_ids) if self.shadow_group_ids is not None else None
            ),
        }


class ShiftEndCapture(PilotDocument):
    name: Token
    archive_as_of: AwareDatetime
    baseline: PendingState
    candidate: PendingState


class ReviewedWorkload(PilotDocument):
    schema_version: Literal[2]
    turbine_id: Token
    source_cohort_sha256: Hash
    snapshot_sha256: dict[Mode, Hash] = Field(min_length=2, max_length=2)
    shifts: tuple[ShiftEndCapture, ...] = Field(min_length=1, max_length=100)

    @model_validator(mode="before")
    @classmethod
    def reject_unbound_capture(cls, data: Any) -> Any:
        if isinstance(data, dict) and data.get("schema_version") == 1:
            raise ValueError("reviewed shift workload v1 is unbound to paired snapshots")
        return data


def _batches[T](values: tuple[T, ...]) -> Iterator[tuple[T, ...]]:
    for offset in range(0, len(values), 400):
        yield values[offset : offset + 400]


def _acknowledgement(
    evidence: tuple[datetime, str | None] | None,
    *,
    observed_at: datetime,
    received_at: datetime,
    cutoff: datetime,
) -> tuple[AckState, datetime | None, datetime | None]:
    if evidence is None:
        return "missing", None, None
    recorded, raw_time = evidence
    recorded_at = as_utc(recorded)
    if recorded_at > cutoff:
        return "after_cutoff", None, None
    try:
        timestamp = datetime.fromisoformat(raw_time or "")
    except ValueError:
        return "invalid", None, None
    if timestamp.utcoffset() is None or not (
        max(observed_at, received_at) <= timestamp <= recorded_at
    ):
        return "invalid", None, None
    return "confirmed", as_utc(timestamp), recorded_at


async def _verify_touched_group_members(
    session: AsyncSession, selected_members: Counter[str], cutoff: datetime
) -> None:
    for groups in _batches(tuple(selected_members)):
        rows = (
            await session.execute(
                select(AlarmGroupMember.group_id, func.count())
                .join(
                    IngestReceipt, IngestReceipt.source_event_id == AlarmGroupMember.source_event_id
                )
                .where(AlarmGroupMember.group_id.in_(groups), IngestReceipt.received_at <= cutoff)
                .group_by(AlarmGroupMember.group_id)
            )
        ).all()
        counts = {group_id: count for group_id, count in rows}
        if any(counts.get(group_id, 0) != selected_members[group_id] for group_id in groups):
            raise ValueError("cohort omits an alarm group member received by the cutoff")


def _canonical_sha256(document: dict[str, Any]) -> str:
    canonical = json.dumps(
        document, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _rule_identity(
    frozen: dict[str, Any], *, version: str, wind_farm_id: str, mode: Mode
) -> FrozenRuleIdentity:
    rule = AlarmGroupingRule.model_validate(frozen)
    if (rule.version, rule.wind_farm_id, rule.mode) != (version, wind_farm_id, mode):
        raise ValueError("frozen alarm rule disagrees with its persisted version, farm or mode")
    document = {key: value for key, value in frozen.items() if key != "mode"}
    return FrozenRuleIdentity(
        version=rule.version, unit=rule.unit, sha256=_canonical_sha256(document)
    )


async def _read_snapshot(session: AsyncSession, cohort: Cohort, mode: Mode) -> PilotSnapshot:
    # Archives at 0034 lack rule evidence for unassigned alarms.
    connection = await session.connection()
    member_columns = await connection.run_sync(
        lambda conn: {
            column["name"] for column in inspect(conn).get_columns(AlarmGroupMember.__tablename__)
        }
    )
    ungrouped_frozen_rule = (
        AlarmGroupMember.ungrouped_frozen_rule
        if "ungrouped_frozen_rule" in member_columns
        else null()
    )
    primary = Alarm.__table__.alias("pilot_primary_alarm")
    recovery = IngestReceipt.__table__.alias("pilot_group_recovery_receipt")
    receipts: dict[str, ReceiptEvidence] = {}
    selected_members: Counter[str] = Counter()
    rule_ids: dict[str, FrozenRuleIdentity] = {}
    cohort_ids = set(cohort.source_event_ids)
    cutoff = as_utc(cohort.as_of)
    for batch in _batches(cohort.source_event_ids):
        rows = (
            await session.execute(
                select(
                    IngestReceipt.source_event_id,
                    IngestReceipt.payload_hash,
                    IngestReceipt.disposition,
                    IngestReceipt.received_at,
                    ScadaSample.turbine_id.label("accepted_turbine"),
                    ScadaSample.variable.label("accepted_variable"),
                    ScadaSample.observed_at.label("accepted_observed_at"),
                    QuarantinedScadaSample.payload["turbine_id"]
                    .as_string()
                    .label("rejected_turbine"),
                    QuarantinedScadaSample.payload["variable"]
                    .as_string()
                    .label("rejected_variable"),
                    QuarantinedScadaSample.observed_at.label("rejected_observed_at"),
                    Alarm.id.label("alarm_id"),
                    Alarm.turbine_id.label("alarm_turbine"),
                    Turbine.wind_farm_id.label("alarm_farm"),
                    AlarmGroupMember.mode.label("member_mode"),
                    AlarmGroupMember.reason.label("member_reason"),
                    AlarmGroupMember.rule_version.label("member_rule_version"),
                    ungrouped_frozen_rule.label("ungrouped_frozen_rule"),
                    AlarmGroup.id.label("group_id"),
                    AlarmGroup.mode.label("group_mode"),
                    AlarmGroup.turbine_id.label("group_turbine"),
                    AlarmGroup.wind_farm_id.label("group_farm"),
                    AlarmGroup.rule_version.label("group_rule_version"),
                    AlarmGroup.frozen_rule.label("group_frozen_rule"),
                    primary.c.source_event_id.label("primary_event"),
                    recovery.c.source_event_id.label("recovery_event"),
                    recovery.c.received_at.label("recovery_received_at"),
                    Mission.id.label("mission_id"),
                    Mission.created_at.label("mission_created_at"),
                )
                .select_from(IngestReceipt)
                .outerjoin(
                    ScadaSample, ScadaSample.source_event_id == IngestReceipt.source_event_id
                )
                .outerjoin(
                    QuarantinedScadaSample,
                    QuarantinedScadaSample.source_event_id == IngestReceipt.source_event_id,
                )
                .outerjoin(Alarm, Alarm.source_event_id == IngestReceipt.source_event_id)
                .outerjoin(Turbine, Turbine.id == Alarm.turbine_id)
                .outerjoin(AlarmGroupMember, AlarmGroupMember.alarm_id == Alarm.id)
                .outerjoin(AlarmGroup, AlarmGroup.id == AlarmGroupMember.group_id)
                .outerjoin(primary, primary.c.id == AlarmGroup.primary_alarm_id)
                .outerjoin(
                    recovery, recovery.c.source_event_id == AlarmGroup.closure_source_event_id
                )
                .outerjoin(Mission, Mission.alarm_id == Alarm.id)
                .where(
                    IngestReceipt.source_event_id.in_(batch),
                    IngestReceipt.received_at <= cutoff,
                )
            )
        ).all()
        alarm_ids = [row.alarm_id for row in rows if row.alarm_id is not None]
        acknowledgements: dict[str, tuple[datetime, str | None]] = {}
        if alarm_ids:
            for alarm_id, recorded_at, timestamp in (
                await session.execute(
                    select(
                        DomainEvent.aggregate_id,
                        DomainEvent.occurred_at,
                        DomainEvent.payload["acknowledged_at"].as_string(),
                    )
                    .where(
                        DomainEvent.aggregate_type == "alarm",
                        DomainEvent.event_type == "alarm.acknowledged",
                        DomainEvent.aggregate_id.in_(alarm_ids),
                    )
                    .order_by(DomainEvent.sequence)
                )
            ).all():
                acknowledgements.setdefault(alarm_id, (recorded_at, timestamp))

        for row in rows:
            sample_turbine = row.accepted_turbine or row.rejected_turbine
            variable = row.accepted_variable or row.rejected_variable
            sample_time = row.accepted_observed_at or row.rejected_observed_at
            if (
                row.source_event_id in receipts
                or sample_turbine != cohort.turbine_id
                or variable != MAIN_BEARING_VARIABLE
                or sample_time is None
                or (row.accepted_turbine is not None) == (row.rejected_turbine is not None)
                or (row.disposition == "accepted") != (row.accepted_turbine is not None)
                or (row.alarm_id is not None and row.alarm_turbine != cohort.turbine_id)
                or (row.member_mode is not None and row.member_mode != mode)
                or (
                    row.group_mode is not None
                    and (
                        row.group_mode != mode
                        or row.group_turbine != cohort.turbine_id
                        or row.member_rule_version != row.group_rule_version
                    )
                )
            ):
                raise ValueError("archive contains an ambiguous or out-of-scope source receipt")
            if row.group_id is not None:
                selected_members[row.group_id] += 1
                if row.group_id not in rule_ids:
                    rule_ids[row.group_id] = _rule_identity(
                        row.group_frozen_rule,
                        version=row.group_rule_version,
                        wind_farm_id=row.group_farm,
                        mode=mode,
                    )
            rule_identity = rule_ids.get(row.group_id)
            if row.ungrouped_frozen_rule is not None:
                if row.group_id is not None or row.member_reason not in (
                    "late_unassigned",
                    "unit_mismatch",
                ):
                    raise ValueError("ungrouped rule evidence requires an unassigned alarm")
                rule_identity = _rule_identity(
                    row.ungrouped_frozen_rule,
                    version=row.member_rule_version,
                    wind_farm_id=row.alarm_farm,
                    mode=mode,
                )
            if (
                row.recovery_event is not None
                and as_utc(row.recovery_received_at) <= cutoff
                and row.recovery_event not in cohort_ids
            ):
                raise ValueError(
                    "cohort omits an alarm group recovery receipt received by the cutoff"
                )
            observed_at = as_utc(sample_time)
            received_at = as_utc(row.received_at)
            state, confirmed_at, recorded_at = _acknowledgement(
                acknowledgements.get(row.alarm_id),
                observed_at=observed_at,
                received_at=received_at,
                cutoff=cutoff,
            )
            mission_created_at = as_utc(row.mission_created_at) if row.mission_created_at else None
            if mission_created_at is not None and mission_created_at > cutoff:
                mission_created_at = None
            receipts[row.source_event_id] = ReceiptEvidence(
                payload_sha256=row.payload_hash,
                observed_at=observed_at,
                received_at=received_at,
                disposition=row.disposition,
                alarm_id=row.alarm_id,
                mission_id=row.mission_id if mission_created_at is not None else None,
                mission_created_at=mission_created_at,
                group_primary_event_id=row.primary_event,
                group_reason=row.member_reason,
                frozen_rule=rule_identity,
                acknowledgement=state,
                first_acknowledged_at=confirmed_at,
                acknowledgement_recorded_at=recorded_at,
            )
    await _verify_touched_group_members(session, selected_members, cutoff)
    return PilotSnapshot(cohort=cohort, mode=mode, receipts=receipts)


async def read_archive(database_url: str, cohort: Cohort, mode: Mode) -> PilotSnapshot:
    url = make_url(database_url)
    if url.drivername == "sqlite+aiosqlite":
        if not url.database:
            raise ValueError("SQLite archive must be an existing local database file")
        archive = await asyncio.to_thread(Path(url.database).resolve)
        if not await asyncio.to_thread(archive.is_file):
            raise ValueError("SQLite archive must be an existing local database file")
        url = url.set(database=archive.as_uri(), query={"mode": "ro", "uri": "true"})
    elif url.drivername != "postgresql+asyncpg":
        raise ValueError("archive URL must use sqlite+aiosqlite or postgresql+asyncpg")
    engine = create_async_engine(url, hide_parameters=True)
    try:
        async with AsyncSession(engine) as session, session.begin():
            if url.drivername == "postgresql+asyncpg":
                await session.execute(
                    text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                )
            else:
                await session.execute(text("PRAGMA query_only=ON"))
                await session.execute(text("BEGIN"))
            return await _read_snapshot(session, cohort, mode)
    finally:
        await engine.dispose()


def _handling_item(event_id: str, receipt: ReceiptEvidence, *, grouped: bool) -> bool:
    if receipt.alarm_id is None:
        return False
    if not grouped:
        return True
    if receipt.group_primary_event_id is not None:
        return receipt.group_primary_event_id == event_id
    return receipt.group_reason != "late_unassigned"


def _confirmation_summary(receipts: Iterable[ReceiptEvidence]) -> dict[str, Any]:
    outcomes: Counter[str] = Counter()
    durations: list[float] = []
    for receipt in receipts:
        outcomes[receipt.acknowledgement] += 1
        if receipt.first_acknowledged_at is not None:
            durations.append((receipt.first_acknowledged_at - receipt.observed_at).total_seconds())
    return {
        "observations": outcomes.total(),
        "confirmed": outcomes["confirmed"],
        "after_cutoff": outcomes["after_cutoff"],
        "missing": outcomes["missing"],
        "invalid": outcomes["invalid"],
        "p50_seconds": nearest_rank(durations, 0.5) if durations else None,
        "p95_seconds": nearest_rank(durations, 0.95) if durations else None,
    }


def _same_episode_pairs[K](counts: Counter[K]) -> int:
    return sum(count * (count - 1) // 2 for count in counts.values())


def _expert_pair_agreement(snapshot: PilotSnapshot, *, grouped: bool) -> dict[str, int] | None:
    if not snapshot.cohort.expert_episodes:
        return None
    candidate: Counter[str] = Counter()
    expert: Counter[str] = Counter()
    overlap: Counter[tuple[str, str]] = Counter()
    eligible = 0
    for event_id, receipt in snapshot.receipts.items():
        if receipt.alarm_id is None:
            continue
        eligible += 1
        if (label := snapshot.cohort.expert_episodes.get(event_id)) is None:
            continue
        predicted = (receipt.group_primary_event_id if grouped else None) or event_id
        candidate[predicted] += 1
        expert[label] += 1
        overlap[(predicted, label)] += 1
    correct_merges = _same_episode_pairs(overlap)
    return {
        "eligible_alarm_members": eligible,
        "expert_labeled_alarm_members": expert.total(),
        "expert_labeled_without_alarm": len(snapshot.cohort.expert_episodes) - expert.total(),
        "candidate_merged_pairs": _same_episode_pairs(candidate),
        "expert_same_episode_pairs": _same_episode_pairs(expert),
        "false_merge_pairs": _same_episode_pairs(candidate) - correct_merges,
        "missed_merge_pairs": _same_episode_pairs(expert) - correct_merges,
    }


def _ordered_mission_events(
    snapshot: PilotSnapshot, event_ids: Iterable[str]
) -> tuple[list[str], MissionOrder]:
    selected = tuple(event_ids)
    have_created_times = all(
        snapshot.receipts[event_id].mission_created_at is not None for event_id in selected
    )
    order: MissionOrder = "mission_created_at" if have_created_times else "source_observed_at"

    def first_mission_key(event_id: str) -> tuple[datetime, str]:
        receipt = snapshot.receipts[event_id]
        stamp = receipt.mission_created_at if have_created_times else None
        return stamp or receipt.observed_at, event_id

    return sorted(selected, key=first_mission_key), order


def _duplicate_events(
    snapshot: PilotSnapshot, candidate: PilotSnapshot
) -> tuple[set[str], MissionOrder]:
    primary_by_event = {
        event_id: primary
        for event_id, receipt in snapshot.receipts.items()
        if receipt.mission_id is not None
        and (primary := candidate.receipts[event_id].group_primary_event_id) is not None
    }
    ordered, order = _ordered_mission_events(snapshot, primary_by_event)
    seen: set[str] = set()
    duplicates: set[str] = set()
    for event_id in ordered:
        primary = primary_by_event[event_id]
        if primary in seen:
            duplicates.add(event_id)
        seen.add(primary)
    return duplicates, order


@dataclass(frozen=True, slots=True)
class ExpertMissions:
    labeled: frozenset[str]
    duplicates: frozenset[str]
    order: MissionOrder

    def summarize(self, events: set[str], missions: int) -> dict[str, Any]:
        labeled = len(events & self.labeled)
        duplicates = len(events & self.duplicates)
        return {
            "observed_missions": missions,
            "expert_labeled_missions": labeled,
            "unlabeled_missions": missions - labeled,
            "duplicate_missions": duplicates,
            "duplicate_mission_rate": duplicates / labeled if labeled else None,
            "first_mission_order": self.order,
        }


def _expert_missions(snapshot: PilotSnapshot) -> ExpertMissions | None:
    labels = snapshot.cohort.expert_episodes
    if not labels:
        return None
    labeled = frozenset(
        event_id
        for event_id, receipt in snapshot.receipts.items()
        if receipt.mission_id is not None and event_id in labels
    )
    ordered, order = _ordered_mission_events(snapshot, labeled)
    seen: set[str] = set()
    duplicates: set[str] = set()
    for event_id in ordered:
        episode = labels[event_id]
        if episode in seen:
            duplicates.add(event_id)
        seen.add(episode)
    return ExpertMissions(labeled, frozenset(duplicates), order)


def _shift_report(
    snapshot: PilotSnapshot,
    duplicates: tuple[set[str], MissionOrder],
    expert: ExpertMissions | None,
    shift: Shift,
) -> dict[str, Any]:
    duplicate_events, duplicate_order = duplicates
    selected = {
        event_id: receipt
        for event_id, receipt in snapshot.receipts.items()
        if shift.start <= receipt.observed_at < shift.end
    }
    observed = [
        receipt
        for event_id, receipt in selected.items()
        if _handling_item(event_id, receipt, grouped=snapshot.mode == "grouped")
    ]
    missions = sum(receipt.mission_id is not None for receipt in selected.values())
    duplicate_count = len(selected.keys() & duplicate_events)
    new_groups = sum(
        receipt.group_primary_event_id == event_id for event_id, receipt in selected.items()
    )
    shadow_items = (
        sum(
            _handling_item(event_id, receipt, grouped=True)
            for event_id, receipt in selected.items()
        )
        if snapshot.mode == "shadow"
        else None
    )
    return {
        "source_receipts": len(selected),
        "quarantined_source_receipts": sum(
            receipt.disposition == "quarantined" for receipt in selected.values()
        ),
        "raw_alarms": sum(receipt.alarm_id is not None for receipt in selected.values()),
        "unassigned_late_alarms": sum(
            receipt.group_reason == "late_unassigned" for receipt in selected.values()
        ),
        "observed_new_handling_items": len(observed),
        "observed_new_groups": new_groups if snapshot.mode == "grouped" else 0,
        "shadow_projected_new_groups": new_groups if snapshot.mode == "shadow" else None,
        "shadow_projected_new_handling_items": shadow_items,
        "observed_missions": missions,
        "shadow_projected_new_missions": shadow_items,
        "candidate_rule_duplicate_missions": duplicate_count,
        "candidate_rule_duplicate_mission_rate": duplicate_count / missions if missions else None,
        "candidate_rule_first_mission_order": duplicate_order,
        "expert_mission_duplicates": expert.summarize(set(selected), missions) if expert else None,
        "observed_first_confirmation": _confirmation_summary(observed),
    }


def _read_reviewed_workload(
    baseline: PilotSnapshot,
    candidate: PilotSnapshot,
    cohort_sha256: str,
    data: bytes,
    sha256: str,
    *,
    snapshot_sha256: dict[Mode, str],
) -> list[dict[str, Any]]:
    if hashlib.sha256(data).hexdigest() != sha256:
        raise ValueError("reviewed shift workload bytes do not match the supplied SHA-256")
    evidence = _parse_pilot_document(ReviewedWorkload, data)
    if evidence.snapshot_sha256 != snapshot_sha256:
        raise ValueError("reviewed shift workload must bind to the paired snapshots")
    if (
        evidence.source_cohort_sha256 != cohort_sha256
        or evidence.turbine_id != baseline.cohort.turbine_id
        or len(evidence.shifts) != len(baseline.cohort.shifts)
    ):
        raise ValueError("reviewed shift workload must cover the same cohort, turbine and shifts")
    result = []
    for shift, capture in zip(baseline.cohort.shifts, evidence.shifts, strict=True):
        if (
            shift.name != capture.name
            or shift.end != capture.archive_as_of
            or capture.baseline.mode != baseline.mode
            or capture.candidate.mode != candidate.mode
        ):
            raise ValueError("reviewed shift workload must match shift-end cutoffs and modes")
        result.append(
            {
                "name": shift.name,
                "archive_as_of_utc": as_utc(capture.archive_as_of).isoformat(),
                "baseline": capture.baseline.counts(),
                "candidate": capture.candidate.counts(),
            }
        )
    return result


def _bound_rules(snapshot: PilotSnapshot) -> tuple[int, int, list[FrozenRuleIdentity]]:
    alarms = [receipt for receipt in snapshot.receipts.values() if receipt.alarm_id is not None]
    bindings = [receipt.frozen_rule for receipt in alarms if receipt.frozen_rule is not None]
    return len(alarms), len(bindings), sorted(set(bindings), key=lambda rule: rule.sha256)


def _paired_rule_binding(
    baseline: PilotSnapshot, candidate: PilotSnapshot, *, required: bool
) -> dict[str, Any]:
    baseline_alarm_count, baseline_bound_count, baseline_rules = _bound_rules(baseline)
    candidate_alarm_count, candidate_bound_count, candidate_rules = _bound_rules(candidate)
    have_complete_evidence = (
        0 < baseline_alarm_count == baseline_bound_count
        and 0 < candidate_alarm_count == candidate_bound_count
    )
    verified = False
    if have_complete_evidence:
        if baseline_rules != candidate_rules:
            raise ValueError("paired archives used different frozen alarm rules")
        verified = len(baseline_rules) == 1
    if required and not verified:
        raise ValueError(
            "same-rule pilot requires a single complete frozen alarm rule in both archives"
        )
    return {
        "status": "verified_same_rule" if verified else "unverified",
        "baseline_alarm_count": baseline_alarm_count,
        "baseline_frozen_rule_count": baseline_bound_count,
        "baseline_rules": [rule.model_dump(mode="json") for rule in baseline_rules],
        "candidate_alarm_count": candidate_alarm_count,
        "candidate_frozen_rule_count": candidate_bound_count,
        "candidate_rules": [rule.model_dump(mode="json") for rule in candidate_rules],
    }


def _receipt_order(snapshot: PilotSnapshot) -> dict[str, str | int | None]:
    by_time = {
        stamp: event_id
        for event_id, receipt in snapshot.receipts.items()
        if (stamp := receipt.received_at) is not None
    }
    missing = sum(receipt.received_at is None for receipt in snapshot.receipts.values())
    tied = len(snapshot.receipts) - missing - len(by_time)
    order_digest = None
    if not missing and not tied:
        ordered_event_ids = [by_time[stamp] for stamp in sorted(by_time)]
        order_digest = _canonical_sha256({"source_event_ids": ordered_event_ids})
    return {"sha256": order_digest, "missing_timestamps": missing, "additional_tied_receipts": tied}


def _paired_receipt_order(
    baseline: PilotSnapshot, candidate: PilotSnapshot, *, required: bool
) -> dict[str, Any]:
    before = _receipt_order(baseline)
    after = _receipt_order(candidate)
    if before["sha256"] is None or after["sha256"] is None:
        if required:
            raise ValueError("same-order pilot requires complete and distinct receipt timestamps")
        status = "unverified"
    elif before["sha256"] != after["sha256"]:
        if required:
            raise ValueError("paired archives have different source receipt orders")
        status = "different"
    else:
        status = "matched"
    return {"status": status, "baseline": before, "candidate": after}


def compare_archives(
    baseline: PilotSnapshot,
    candidate: PilotSnapshot,
    *,
    reviewed_workload: tuple[bytes, str] | None = None,
    require_same_rule: bool = False,
    require_same_receipt_order: bool = False,
) -> dict[str, Any]:
    if baseline.mode not in ("off", "shadow") or candidate.mode != "grouped":
        raise ValueError("comparison requires an off or shadow baseline and a grouped candidate")
    if baseline.cohort != candidate.cohort:
        raise ValueError("archive cohorts, shift definitions, labels and cutoff must match")
    received_identity = sorted(
        (event_id, receipt.payload_sha256) for event_id, receipt in baseline.receipts.items()
    )
    for event_id, receipt in baseline.receipts.items():
        paired = candidate.receipts[event_id]
        if (
            paired.payload_sha256 != receipt.payload_sha256
            or paired.observed_at != receipt.observed_at
        ):
            raise ValueError("persisted source receipt identities differ across archives")
        if paired.disposition != receipt.disposition:
            raise ValueError("persisted source receipt dispositions differ across archives")
        if (paired.alarm_id is None) != (receipt.alarm_id is None):
            raise ValueError("persisted raw alarm presence differs across archives")
    receipt_order = _paired_receipt_order(baseline, candidate, required=require_same_receipt_order)
    baseline_duplicates = _duplicate_events(baseline, candidate)
    candidate_duplicates = _duplicate_events(candidate, candidate)
    baseline_expert_missions = _expert_missions(baseline)
    candidate_expert_missions = _expert_missions(candidate)
    cohort_sha256 = hashlib.sha256(json.dumps(received_identity).encode()).hexdigest()
    rule_binding = _paired_rule_binding(baseline, candidate, required=require_same_rule)
    snapshot_sha256 = {
        snapshot.mode: _canonical_sha256(snapshot.model_dump(mode="json"))
        for snapshot in (baseline, candidate)
    }
    pending = (
        _read_reviewed_workload(
            baseline, candidate, cohort_sha256, *reviewed_workload, snapshot_sha256=snapshot_sha256
        )
        if reviewed_workload is not None
        else None
    )
    baseline_observed_pairs = _expert_pair_agreement(baseline, grouped=False)
    baseline_shadow_pairs = (
        _expert_pair_agreement(baseline, grouped=True) if baseline.mode == "shadow" else None
    )
    return {
        "schema_version": 1,
        "source_cohort_sha256": cohort_sha256,
        "snapshot_sha256": snapshot_sha256,
        "turbine_id": baseline.cohort.turbine_id,
        "cutoff_utc": as_utc(baseline.cohort.as_of).isoformat(),
        "source_receipt_count": len(received_identity),
        "source_receipts_outside_shifts": sum(
            not any(
                shift.start <= receipt.observed_at < shift.end for shift in baseline.cohort.shifts
            )
            for receipt in baseline.receipts.values()
        ),
        "baseline_mode": baseline.mode,
        "candidate_mode": candidate.mode,
        "frozen_rule_binding": rule_binding,
        "receipt_order": receipt_order,
        "percentile_method": "nearest_rank",
        "end_of_shift_pending_workload": pending,
        "end_of_shift_pending_workload_status": (
            "reviewed_shift_end_capture"
            if pending
            else "requires_contemporaneous_shift_end_capture"
        ),
        "end_of_shift_pending_capture_sha256": reviewed_workload[1] if reviewed_workload else None,
        "shifts": [
            {
                "name": shift.name,
                "start_utc": as_utc(shift.start).isoformat(),
                "end_utc": as_utc(shift.end).isoformat(),
                "baseline": _shift_report(
                    baseline, baseline_duplicates, baseline_expert_missions, shift
                ),
                "candidate": _shift_report(
                    candidate, candidate_duplicates, candidate_expert_missions, shift
                ),
            }
            for shift in baseline.cohort.shifts
        ],
        "baseline_expert_pair_agreement": baseline_shadow_pairs or baseline_observed_pairs,
        "baseline_observed_expert_pair_agreement": baseline_observed_pairs,
        "baseline_shadow_projected_expert_pair_agreement": baseline_shadow_pairs,
        "candidate_expert_pair_agreement": _expert_pair_agreement(candidate, grouped=True),
        "baseline_expert_mission_duplicates": (
            baseline_expert_missions.summarize(
                set(baseline.receipts),
                sum(receipt.mission_id is not None for receipt in baseline.receipts.values()),
            )
            if baseline_expert_missions
            else None
        ),
        "candidate_expert_mission_duplicates": (
            candidate_expert_missions.summarize(
                set(candidate.receipts),
                sum(receipt.mission_id is not None for receipt in candidate.receipts.values()),
            )
            if candidate_expert_missions
            else None
        ),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    snapshot = commands.add_parser("snapshot")
    snapshot.add_argument("--cohort", type=Path, required=True)
    snapshot.add_argument("--mode", choices=("off", "shadow", "grouped"), required=True)
    snapshot.add_argument("--out", type=Path, required=True)
    compare = commands.add_parser("compare")
    compare.add_argument("--baseline", type=Path, required=True)
    compare.add_argument("--candidate", type=Path, required=True)
    compare.add_argument("--workload", type=Path)
    compare.add_argument("--workload-sha256")
    compare.add_argument("--require-same-rule", action="store_true")
    compare.add_argument("--require-same-receipt-order", action="store_true")
    compare.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "snapshot":
            url = os.getenv("WINDOPS_ALARM_PILOT_ARCHIVE_URL", "")
            if not url:
                raise ValueError("set WINDOPS_ALARM_PILOT_ARCHIVE_URL to an approved archive")
            cohort = _parse_pilot_document(Cohort, args.cohort.read_bytes())
            result = asyncio.run(read_archive(url, cohort, args.mode)).model_dump(mode="json")
        else:
            baseline = _parse_pilot_document(PilotSnapshot, args.baseline.read_bytes())
            candidate = _parse_pilot_document(PilotSnapshot, args.candidate.read_bytes())
            if bool(args.workload) != bool(args.workload_sha256):
                raise ValueError("provide both --workload and --workload-sha256")
            workload = (args.workload.read_bytes(), args.workload_sha256) if args.workload else None
            result = compare_archives(
                baseline,
                candidate,
                reviewed_workload=workload,
                require_same_rule=args.require_same_rule,
                require_same_receipt_order=args.require_same_receipt_order,
            )
        write_new_json(args.out, result, pretty=True)
    except SQLAlchemyError as exc:
        parser.exit(2, f"Alarm pilot archive read failed ({type(exc).__name__}).\n")
    except (ValueError, OSError) as exc:
        parser.exit(2, f"Alarm pilot report failed: {exc}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
