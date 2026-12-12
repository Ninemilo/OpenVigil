from datetime import datetime
from typing import Any

from sqlalchemy import Select, and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from windops_backend.access_control import turbine_scope_clause
from windops_backend.enums import AlarmStatus
from windops_backend.errors import DomainError, NotFoundError
from windops_backend.knowledge_graph.domain import GraphAccessPolicy
from windops_backend.models import (
    Alarm,
    AlarmGroup,
    AlarmGroupMember,
    DomainEvent,
    Mission,
    Turbine,
)
from windops_backend.services.alarm_grouping import as_utc

CHANGE_PAGE_SIZE = 50


def _visible_groups(policy: GraphAccessPolicy) -> Select[tuple[AlarmGroup, Alarm]]:
    current_asset = Turbine.__table__.alias("alarm_group_current_asset")
    return (
        select(AlarmGroup, Alarm)
        .join(Alarm, Alarm.id == AlarmGroup.primary_alarm_id)
        .join(current_asset, current_asset.c.id == AlarmGroup.turbine_id)
        .where(
            Alarm.turbine_id == AlarmGroup.turbine_id,
            current_asset.c.wind_farm_id == AlarmGroup.wind_farm_id,
            # A grant covering only a raw Alarm must not expose a group count or timeline.
            turbine_scope_clause(policy, AlarmGroup.turbine_id, data_scopes="alarm"),
        )
    )


def _latest_group_observation() -> ColumnElement[datetime]:
    # Closed groups written before the summary tracked backfills may have a newer member.
    latest_backfill = (
        select(func.max(AlarmGroupMember.observed_at))
        .where(
            AlarmGroupMember.group_id == AlarmGroup.id,
            AlarmGroupMember.observed_at > AlarmGroup.last_observed_at,
        )
        .correlate(AlarmGroup)
        .scalar_subquery()
    )
    return case(
        (
            AlarmGroup.closed_at.is_not(None),
            func.coalesce(latest_backfill, AlarmGroup.last_observed_at),
        ),
        else_=AlarmGroup.last_observed_at,
    )


def _group_dict(
    group: AlarmGroup,
    alarm: Alarm,
    mission: tuple[str, str] | None,
    *,
    last_observed_at: datetime,
) -> dict[str, Any]:
    return {
        "group_id": group.id,
        "wind_farm_id": group.wind_farm_id,
        "turbine_id": group.turbine_id,
        "component": group.component,
        "fault_family": group.fault_family,
        "mode": group.mode,
        "primary_alarm_id": group.primary_alarm_id,
        "primary_alarm_revision": alarm.revision,
        "primary_alarm_status": alarm.status,
        "assigned_to": alarm.assigned_to,
        "mission_id": mission[0] if mission else None,
        "mission_status": mission[1] if mission else None,
        "title": alarm.title,
        "rule_version": group.rule_version,
        "first_observed_at": as_utc(group.first_observed_at),
        "last_observed_at": as_utc(last_observed_at),
        "window_end_at": as_utc(group.window_end_at),
        "closed_at": as_utc(group.closed_at) if group.closed_at else None,
        "close_reason": group.close_reason,
        "closure_source_event_id": group.closure_source_event_id,
        "highest_severity": group.highest_severity,
        "member_count": group.member_count,
        "revision": group.revision,
    }


async def _missions_by_alarm(
    session: AsyncSession, alarm_ids: list[str]
) -> dict[str, tuple[str, str]]:
    if not alarm_ids:
        return {}
    rows = await session.execute(
        select(Mission.alarm_id, Mission.id, Mission.status).where(Mission.alarm_id.in_(alarm_ids))
    )
    return {alarm_id: (mission_id, status) for alarm_id, mission_id, status in rows.all()}


async def grouped_missions_for_alarms(
    session: AsyncSession, policy: GraphAccessPolicy, alarm_ids: list[str]
) -> dict[str, str]:
    """Expose linked missions only when the requester also has group-level access."""
    if not alarm_ids:
        return {}
    visible = (
        _visible_groups(policy).with_only_columns(AlarmGroup.id).where(AlarmGroup.mode == "grouped")
    )
    rows = await session.execute(
        select(AlarmGroupMember.alarm_id, Mission.id)
        .join(AlarmGroup, AlarmGroup.id == AlarmGroupMember.group_id)
        .join(Mission, Mission.alarm_id == AlarmGroup.primary_alarm_id)
        .where(
            AlarmGroupMember.alarm_id.in_(alarm_ids),
            AlarmGroup.id.in_(visible),
        )
    )
    return {alarm_id: mission_id for alarm_id, mission_id in rows.all()}


async def list_groups(
    session: AsyncSession,
    policy: GraphAccessPolicy,
    *,
    turbine_id: str | None,
    status_filter: str | None,
    severity: str | None,
    cursor: str | None,
    limit: int,
    mode: str,
    start: datetime | None,
    end: datetime | None,
) -> dict[str, Any]:
    if any(value is not None and value.utcoffset() is None for value in (start, end)):
        raise DomainError("alarm group window must include an explicit timezone")
    if start is not None and end is not None and start > end:
        raise DomainError("alarm group window start must not follow its end")
    last_observed = _latest_group_observation()
    statement = _visible_groups(policy).add_columns(last_observed).where(AlarmGroup.mode == mode)
    if turbine_id:
        statement = statement.where(AlarmGroup.turbine_id == turbine_id)
    if status_filter:
        statement = statement.where(Alarm.status == status_filter)
    if severity:
        statement = statement.where(AlarmGroup.highest_severity == severity)
    if start is not None:
        statement = statement.where(last_observed >= as_utc(start))
    if end is not None:
        statement = statement.where(AlarmGroup.first_observed_at <= as_utc(end))
    if cursor:
        statement = statement.where(AlarmGroup.id > cursor)
    rows = (await session.execute(statement.order_by(AlarmGroup.id).limit(limit + 1))).all()
    page = rows[:limit]
    missions = await _missions_by_alarm(session, [alarm.id for _, alarm, _ in page])
    return {
        "group_count": len(page),
        "raw_member_count": sum(group.member_count for group, _, _ in page),
        "next_cursor": page[-1][0].id if len(rows) > limit else None,
        "groups": [
            _group_dict(group, alarm, missions.get(alarm.id), last_observed_at=last_observed_at)
            for group, alarm, last_observed_at in page
        ],
    }


def _needs_reacknowledgement() -> ColumnElement[bool]:
    # Only the outer authorized group row can expose this state. Sequence order
    # distinguishes a previously confirmed alarm from its first acknowledgement.
    # Closing a grouping window does not resolve its primary alarm.
    escalation = DomainEvent.__table__.alias("group_reack_escalation")
    acknowledgement = DomainEvent.__table__.alias("group_reack_acknowledgement")
    latest_raise = (
        select(escalation.c.sequence)
        .where(
            escalation.c.aggregate_type == "alarm",
            escalation.c.aggregate_id == AlarmGroup.primary_alarm_id,
            escalation.c.event_type == "alarm.group.changed",
            escalation.c.payload["change"].as_string() == "severity_escalated",
        )
        .correlate(AlarmGroup)
        .order_by(escalation.c.sequence.desc())
        .limit(1)
        .scalar_subquery()
    )
    previously_acknowledged = (
        select(1)
        .select_from(acknowledgement)
        .where(
            acknowledgement.c.aggregate_type == "alarm",
            acknowledgement.c.aggregate_id == AlarmGroup.primary_alarm_id,
            acknowledgement.c.event_type == "alarm.acknowledged",
            acknowledgement.c.sequence < latest_raise,
        )
        .correlate(AlarmGroup)
        .exists()
    )
    return and_(
        AlarmGroup.mode == "grouped",
        Alarm.status == AlarmStatus.OPEN.value,
        previously_acknowledged,
    )


async def group_detail(
    session: AsyncSession,
    policy: GraphAccessPolicy,
    alarm_id: str,
    *,
    cursor: str | None,
    limit: int,
    mode: str | None = None,
    change_cursor: int | None = None,
) -> dict[str, Any]:
    raw = await session.scalar(select(Alarm.id).where(Alarm.id == alarm_id))
    if raw is None:
        raise NotFoundError(f"alarm {alarm_id} was not found")
    group_id = select(AlarmGroupMember.group_id).where(AlarmGroupMember.alarm_id == alarm_id)
    group_query = (
        _visible_groups(policy)
        .add_columns(_needs_reacknowledgement(), _latest_group_observation())
        .where(AlarmGroup.id.in_(group_id))
    )
    if mode is not None:
        group_query = group_query.where(AlarmGroup.mode == mode)
    row = (await session.execute(group_query)).one_or_none()
    if row is None:
        raise NotFoundError(f"alarm group for {alarm_id} was not found")
    group, primary, needs_reacknowledgement, last_observed_at = row
    mission = await _missions_by_alarm(session, [primary.id])
    statement = (
        select(AlarmGroupMember, Alarm)
        .join(Alarm, Alarm.id == AlarmGroupMember.alarm_id)
        .where(AlarmGroupMember.group_id == group.id, Alarm.turbine_id == group.turbine_id)
    )
    if cursor:
        statement = statement.where(AlarmGroupMember.alarm_id > cursor)
    rows = (
        await session.execute(statement.order_by(AlarmGroupMember.alarm_id).limit(limit + 1))
    ).all()
    page = rows[:limit]
    change_query = select(DomainEvent).where(
        DomainEvent.aggregate_type == "alarm",
        DomainEvent.aggregate_id == group.primary_alarm_id,
        DomainEvent.event_type == "alarm.group.changed",
    )
    if change_cursor is not None:
        change_query = change_query.where(DomainEvent.sequence < change_cursor)
    change_rows = (
        await session.scalars(
            change_query.order_by(DomainEvent.sequence.desc()).limit(CHANGE_PAGE_SIZE + 1)
        )
    ).all()
    changes = change_rows[:CHANGE_PAGE_SIZE]
    return {
        **_group_dict(group, primary, mission.get(primary.id), last_observed_at=last_observed_at),
        "needs_reacknowledgement": needs_reacknowledgement,
        "next_cursor": page[-1][0].alarm_id if len(rows) > limit else None,
        "next_change_cursor": (
            str(changes[-1].sequence) if len(change_rows) > CHANGE_PAGE_SIZE else None
        ),
        "changes": [
            {
                "change": event.payload.get("change"),
                "revision": event.payload.get("revision"),
                "observed_at": event.payload.get("observed_at"),
                "recorded_at": as_utc(event.occurred_at),
            }
            for event in changes
        ],
        "members": [
            {
                "alarm_id": member.alarm_id,
                "source_event_id": member.source_event_id,
                "reason": member.reason,
                "rule_version": member.rule_version,
                "observed_at": as_utc(member.observed_at),
                "received_at": as_utc(member.received_at),
                "severity": member.event_severity,
                "quality": alarm.evidence.get("quality"),
                "quality_code": alarm.evidence.get("quality_code"),
            }
            for member, alarm in page
        ],
    }
