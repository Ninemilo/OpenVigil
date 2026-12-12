from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from windops_backend.alarm_grouping_contract import (
    MAIN_BEARING_COMPONENT,
    MAIN_BEARING_FAULT,
    MAIN_BEARING_VARIABLE,
    AlarmGroupingRule,
)
from windops_backend.enums import AlarmSeverity, AlarmStatus
from windops_backend.errors import DomainError, NotFoundError
from windops_backend.models import Alarm, AlarmGroup, AlarmGroupMember, Turbine
from windops_backend.schemas import ScadaSampleIn
from windops_backend.services.events import append_domain_event


@dataclass(frozen=True, slots=True)
class GroupingDecision:
    rule: AlarmGroupingRule
    group: AlarmGroup | None
    reason: str
    severity: str

    @property
    def follows_legacy_mission_path(self) -> bool:
        return self.rule.mode == "shadow" or self.reason in ("new_group", "unit_mismatch")


def as_utc(value: datetime) -> datetime:
    # SQLite returns naive timestamps from DateTime(timezone=True).
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def window_end(first: datetime, last: datetime, rule: AlarmGroupingRule) -> datetime:
    return min(
        first + timedelta(seconds=rule.maximum_span_seconds),
        last + timedelta(seconds=rule.adjacent_gap_seconds),
    )


async def lock_grouping_scope(session: AsyncSession, turbine_id: str) -> None:
    """Serialize rule decisions across sources, including concurrent first alarm creation."""
    if session.get_bind().dialect.name == "postgresql":
        digest = hashlib.sha256(f"alarm-grouping:v1:{turbine_id}".encode()).digest()
        await session.execute(
            select(func.pg_advisory_xact_lock(int.from_bytes(digest[:8], signed=True)))
        )


def _severity(sample: ScadaSampleIn, rule: AlarmGroupingRule) -> str:
    if rule.critical_at is not None and sample.value >= rule.critical_at:
        return AlarmSeverity.CRITICAL.value
    return AlarmSeverity.MAJOR.value


def _changes(session: AsyncSession, group: AlarmGroup, change: str, observed_at: datetime) -> None:
    append_domain_event(
        session,
        event_type="alarm.group.changed",
        aggregate_type="alarm",
        aggregate_id=group.primary_alarm_id,
        payload={
            "alarm_id": group.primary_alarm_id,
            "turbine_id": group.turbine_id,
            "group_id": group.id,
            "revision": group.revision,
            "change": change,
            "observed_at": observed_at.isoformat(),
        },
    )


def _close(
    session: AsyncSession,
    group: AlarmGroup,
    at: datetime,
    reason: str,
    *,
    source_event_id: str | None = None,
) -> None:
    group.closed_at = at
    group.close_reason = reason
    group.closure_source_event_id = source_event_id
    group.revision += 1
    if group.mode == "grouped":
        _changes(session, group, reason, at)


async def close_alarm_group_for_alarm(
    session: AsyncSession, alarm_id: str, *, observed_at: datetime
) -> None:
    """Record closure of the primary workflow. Call before mutating the Alarm row."""
    group = await session.scalar(
        select(AlarmGroup).where(
            AlarmGroup.primary_alarm_id == alarm_id,
            AlarmGroup.mode == "grouped",
            AlarmGroup.closed_at.is_(None),
        )
    )
    if group is None:
        return
    await lock_grouping_scope(session, group.turbine_id)
    await session.refresh(group)
    if group.closed_at is None:
        _close(
            session,
            group,
            max(as_utc(observed_at), as_utc(group.last_observed_at)),
            "primary_resolved",
        )


async def decide_alarm_group(
    session: AsyncSession,
    turbine: Turbine,
    sample: ScadaSampleIn,
    *,
    source_id: str,
    is_alarm: bool,
    is_late: bool,
    policy: AlarmGroupingRule,
) -> GroupingDecision | None:
    """Evaluate accepted source events against a serialized, frozen rule window."""
    if sample.variable != MAIN_BEARING_VARIABLE or sample.quality != "good":
        return None
    observed = as_utc(sample.observed_at)
    scope = (
        AlarmGroup.wind_farm_id == turbine.wind_farm_id,
        AlarmGroup.turbine_id == turbine.id,
        AlarmGroup.component == MAIN_BEARING_COMPONENT,
        AlarmGroup.fault_family == MAIN_BEARING_FAULT,
        AlarmGroup.mode == policy.mode,
    )
    active = await session.scalar(select(AlarmGroup).where(*scope, AlarmGroup.closed_at.is_(None)))
    if active is not None and policy.mode == "grouped":
        primary = await session.get(Alarm, active.primary_alarm_id)
        if primary is None:
            raise NotFoundError("primary alarm was not found")
        if primary.status == AlarmStatus.RESOLVED.value:
            _close(
                session,
                active,
                max(
                    as_utc(primary.resolved_at or primary.updated_at),
                    as_utc(active.last_observed_at),
                ),
                "primary_resolved",
            )
            await session.flush()
            active = None
    if active is not None:
        frozen = AlarmGroupingRule.model_validate(active.frozen_rule)
        first = as_utc(active.first_observed_at)
        last = as_utc(active.last_observed_at)
        deadline = as_utc(active.window_end_at)
        if not is_alarm:
            if (
                not is_late
                and last <= observed <= deadline
                and sample.unit == frozen.unit
                and source_id in frozen.recovery_sources
                and frozen.recovery_below is not None
                and sample.value < frozen.recovery_below
            ):
                _close(
                    session,
                    active,
                    observed,
                    "trusted_recovery",
                    source_event_id=sample.source_event_id,
                )
            return None
        if first <= observed <= deadline and sample.unit == frozen.unit:
            reason = "late_within_window" if is_late or observed < last else "within_window"
            return GroupingDecision(frozen, active, reason, _severity(sample, frozen))
        if observed > deadline and not is_late and sample.unit == policy.unit:
            _close(session, active, deadline, "window_elapsed")
            await session.flush()
            active = None
    if not is_alarm:
        return None

    closed = list(
        (
            await session.scalars(
                select(AlarmGroup)
                .where(
                    *scope,
                    AlarmGroup.first_observed_at <= observed,
                    AlarmGroup.window_end_at >= observed,
                    AlarmGroup.closed_at.is_not(None),
                    or_(
                        AlarmGroup.closed_at > observed,
                        (AlarmGroup.closed_at == observed)
                        & (AlarmGroup.close_reason == "window_elapsed"),
                    ),
                )
                .order_by(AlarmGroup.first_observed_at.desc(), AlarmGroup.id)
            )
        ).all()
    )
    for historical in closed:
        frozen = AlarmGroupingRule.model_validate(historical.frozen_rule)
        if frozen.unit == sample.unit:
            return GroupingDecision(
                frozen, historical, "closed_group_evidence", _severity(sample, frozen)
            )

    # These decisions will persist the current policy, unlike members of an existing group.
    group_rules = select(AlarmGroup.frozen_rule).where(
        *scope, AlarmGroup.rule_version == policy.version
    )
    ungrouped_rule = AlarmGroupMember.ungrouped_frozen_rule
    ungrouped_rules = (
        select(ungrouped_rule)
        .join(Alarm, Alarm.id == AlarmGroupMember.alarm_id)
        .where(
            Alarm.turbine_id == turbine.id,
            AlarmGroupMember.mode == policy.mode,
            AlarmGroupMember.rule_version == policy.version,
            AlarmGroupMember.group_id.is_(None),
            ungrouped_rule["wind_farm_id"].as_string() == turbine.wind_farm_id,
        )
    )
    current_rule = policy.model_dump(mode="json")
    prior_rules = await session.scalars(group_rules.union(ungrouped_rules))
    if any(previous_rule != current_rule for previous_rule in prior_rules):
        raise DomainError("an alarm grouping rule changed without a new version")

    if sample.unit != policy.unit or (
        active is not None
        and sample.unit != AlarmGroupingRule.model_validate(active.frozen_rule).unit
    ):
        return GroupingDecision(policy, None, "unit_mismatch", AlarmSeverity.MAJOR.value)
    # A new receipt from another source may be old even if that source has no watermark.
    latest_closed = await session.scalar(select(func.max(AlarmGroup.closed_at)).where(*scope))
    if (
        is_late
        or active is not None
        or (latest_closed is not None and observed <= as_utc(latest_closed))
    ):
        return GroupingDecision(policy, None, "late_unassigned", _severity(sample, policy))
    return GroupingDecision(policy, None, "new_group", _severity(sample, policy))


async def record_group_member(
    session: AsyncSession,
    decision: GroupingDecision,
    alarm: Alarm,
    *,
    source_event_id: str,
    received_at: datetime,
) -> AlarmGroup | None:
    """Persist a rule decision, raw alarm link and any escalation in the ingestion transaction."""
    observed = as_utc(alarm.triggered_at)
    group = decision.group
    rule = decision.rule
    if decision.reason == "new_group":
        group = AlarmGroup(
            id=str(uuid4()),
            wind_farm_id=rule.wind_farm_id,
            turbine_id=alarm.turbine_id,
            component=MAIN_BEARING_COMPONENT,
            fault_family=MAIN_BEARING_FAULT,
            mode=rule.mode,
            primary_alarm_id=alarm.id,
            rule_version=rule.version,
            frozen_rule=rule.model_dump(mode="json"),
            first_observed_at=observed,
            last_observed_at=observed,
            window_end_at=window_end(observed, observed, rule),
            highest_severity=decision.severity,
            member_count=1,
            revision=1,
        )
        session.add(group)
        await session.flush([group])
    elif group is not None:
        group.member_count += 1
        group.revision += 1
        group.last_observed_at = max(observed, as_utc(group.last_observed_at))
        if group.closed_at is None:
            group.window_end_at = window_end(
                as_utc(group.first_observed_at), group.last_observed_at, rule
            )

    change = decision.reason
    if (
        group is not None
        and group.closed_at is None
        and decision.severity == AlarmSeverity.CRITICAL.value
        and group.highest_severity != decision.severity
    ):
        group.highest_severity = decision.severity
        change = "severity_escalated"
        if rule.mode == "grouped":
            primary = await session.scalar(
                select(Alarm).where(Alarm.id == group.primary_alarm_id).with_for_update()
            )
            if primary is None:
                raise NotFoundError("primary alarm was not found")
            primary.severity = decision.severity
            primary.status = AlarmStatus.OPEN.value
            primary.acknowledged_at = None
            primary.acknowledged_by = None
            primary.revision += 1
            primary.updated_at = received_at
    member = AlarmGroupMember(
        alarm_id=alarm.id,
        source_event_id=source_event_id,
        group_id=group.id if group is not None else None,
        mode=rule.mode,
        rule_version=rule.version,
        reason=decision.reason,
        event_severity=decision.severity,
        observed_at=observed,
        received_at=received_at,
    )
    if group is None:
        member.ungrouped_frozen_rule = rule.model_dump(mode="json")
    session.add(member)
    if group is not None and rule.mode == "grouped":
        _changes(session, group, change, observed)
    return group


async def resolve_grouped_alarm(session: AsyncSession, alarm: Alarm) -> Alarm | None:
    """Resolve the authoritative alarm for a currently visible raw member."""
    member = await session.get(AlarmGroupMember, alarm.id)
    if member is None or member.mode != "grouped" or member.reason == "unit_mismatch":
        return alarm
    if member.group_id is None:
        return None
    asset = Turbine.__table__.alias("grouped_alarm_current_asset")
    primary = await session.scalar(
        select(Alarm)
        .join(AlarmGroup, AlarmGroup.primary_alarm_id == Alarm.id)
        .join(asset, asset.c.id == AlarmGroup.turbine_id)
        .where(
            AlarmGroup.id == member.group_id,
            Alarm.turbine_id == AlarmGroup.turbine_id,
            AlarmGroup.turbine_id == alarm.turbine_id,
            AlarmGroup.wind_farm_id == asset.c.wind_farm_id,
        )
    )
    if primary is None:
        raise NotFoundError(f"alarm {alarm.id} was not found")
    return primary
