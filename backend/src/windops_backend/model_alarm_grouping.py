from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from windops_backend.model_base import JSON_VALUE, Base


class AlarmGroup(Base):
    __tablename__ = "alarm_groups"
    __table_args__ = (
        CheckConstraint("mode IN ('shadow', 'grouped')", name="ck_alarm_groups_mode"),
        CheckConstraint("revision >= 1 AND member_count >= 1", name="ck_alarm_groups_revision"),
        CheckConstraint(
            "first_observed_at <= last_observed_at AND last_observed_at <= window_end_at",
            name="ck_alarm_groups_window",
        ),
        CheckConstraint(
            "(closed_at IS NULL AND close_reason IS NULL) OR "
            "(closed_at IS NOT NULL AND close_reason IN "
            "('window_elapsed', 'trusted_recovery', 'primary_resolved'))",
            name="ck_alarm_groups_close",
        ),
        Index(
            "uq_alarm_groups_open_scope",
            "wind_farm_id",
            "turbine_id",
            "component",
            "fault_family",
            "mode",
            unique=True,
            postgresql_where=text("closed_at IS NULL"),
            sqlite_where=text("closed_at IS NULL"),
        ),
        Index(
            "ix_alarm_groups_scope_first",
            "wind_farm_id",
            "turbine_id",
            "component",
            "fault_family",
            "mode",
            "first_observed_at",
        ),
        Index("ix_alarm_groups_mode_window", "mode", "first_observed_at", "id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    wind_farm_id: Mapped[str] = mapped_column(ForeignKey("wind_farms.id"), nullable=False)
    turbine_id: Mapped[str] = mapped_column(ForeignKey("turbines.id"), nullable=False)
    component: Mapped[str] = mapped_column(String(80), nullable=False)
    fault_family: Mapped[str] = mapped_column(String(64), nullable=False)
    mode: Mapped[str] = mapped_column(String(12), nullable=False)
    primary_alarm_id: Mapped[str] = mapped_column(ForeignKey("alarms.id"), unique=True)
    rule_version: Mapped[str] = mapped_column(String(64), nullable=False)
    frozen_rule: Mapped[dict[str, Any]] = mapped_column(JSON_VALUE, nullable=False)
    first_observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    window_end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    close_reason: Mapped[str | None] = mapped_column(String(32))
    closure_source_event_id: Mapped[str | None] = mapped_column(
        ForeignKey("ingest_receipts.source_event_id")
    )
    highest_severity: Mapped[str] = mapped_column(String(24), nullable=False)
    member_count: Mapped[int] = mapped_column(Integer, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)


class AlarmGroupMember(Base):
    """Durable relationship and decision for each accepted alarming source sample."""

    __tablename__ = "alarm_group_members"
    __table_args__ = (
        CheckConstraint("mode IN ('shadow', 'grouped')", name="ck_alarm_group_members_mode"),
        CheckConstraint(
            "(group_id IS NULL AND reason IN ('late_unassigned', 'unit_mismatch')) OR "
            "(group_id IS NOT NULL AND reason IN "
            "('new_group', 'within_window', 'late_within_window', 'closed_group_evidence'))",
            name="ck_alarm_group_members_reason",
        ),
        Index("ix_alarm_group_members_observed", "group_id", "observed_at", "alarm_id"),
    )

    alarm_id: Mapped[str] = mapped_column(ForeignKey("alarms.id"), primary_key=True)
    source_event_id: Mapped[str] = mapped_column(
        ForeignKey("ingest_receipts.source_event_id"), nullable=False, unique=True
    )
    group_id: Mapped[str | None] = mapped_column(ForeignKey("alarm_groups.id"))
    mode: Mapped[str] = mapped_column(String(12), nullable=False)
    rule_version: Mapped[str] = mapped_column(String(64), nullable=False)
    ungrouped_frozen_rule: Mapped[dict[str, Any] | None] = mapped_column(JSON_VALUE)
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    event_severity: Mapped[str] = mapped_column(String(24), nullable=False)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
