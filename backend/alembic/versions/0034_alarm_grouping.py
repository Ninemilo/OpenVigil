"""Persist scoped alert groups and their raw source decisions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0034_alarm_grouping"
down_revision = "0033_knowledge_numeric_review"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "alarm_groups",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("wind_farm_id", sa.String(36), sa.ForeignKey("wind_farms.id"), nullable=False),
        sa.Column("turbine_id", sa.String(32), sa.ForeignKey("turbines.id"), nullable=False),
        sa.Column("component", sa.String(80), nullable=False),
        sa.Column("fault_family", sa.String(64), nullable=False),
        sa.Column("mode", sa.String(12), nullable=False),
        sa.Column("primary_alarm_id", sa.String(36), sa.ForeignKey("alarms.id"), nullable=False),
        sa.Column("rule_version", sa.String(64), nullable=False),
        sa.Column(
            "frozen_rule", sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=False
        ),
        sa.Column("first_observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("window_end_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True)),
        sa.Column("close_reason", sa.String(32)),
        sa.Column(
            "closure_source_event_id",
            sa.String(128),
            sa.ForeignKey("ingest_receipts.source_event_id"),
        ),
        sa.Column("highest_severity", sa.String(24), nullable=False),
        sa.Column("member_count", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.UniqueConstraint("primary_alarm_id", name="uq_alarm_groups_primary_alarm_id"),
        sa.CheckConstraint("mode IN ('shadow', 'grouped')", name="ck_alarm_groups_mode"),
        sa.CheckConstraint("revision >= 1 AND member_count >= 1", name="ck_alarm_groups_revision"),
        sa.CheckConstraint(
            "first_observed_at <= last_observed_at AND last_observed_at <= window_end_at",
            name="ck_alarm_groups_window",
        ),
        sa.CheckConstraint(
            "(closed_at IS NULL AND close_reason IS NULL) OR "
            "(closed_at IS NOT NULL AND close_reason IN "
            "('window_elapsed', 'trusted_recovery', 'primary_resolved'))",
            name="ck_alarm_groups_close",
        ),
    )
    scope = ["wind_farm_id", "turbine_id", "component", "fault_family", "mode"]
    op.create_index(
        "uq_alarm_groups_open_scope",
        "alarm_groups",
        scope,
        unique=True,
        postgresql_where=sa.text("closed_at IS NULL"),
        sqlite_where=sa.text("closed_at IS NULL"),
    )
    op.create_index("ix_alarm_groups_scope_first", "alarm_groups", [*scope, "first_observed_at"])
    op.create_index(
        "ix_alarm_groups_mode_window", "alarm_groups", ["mode", "first_observed_at", "id"]
    )
    op.create_table(
        "alarm_group_members",
        sa.Column("alarm_id", sa.String(36), sa.ForeignKey("alarms.id"), primary_key=True),
        sa.Column(
            "source_event_id",
            sa.String(128),
            sa.ForeignKey("ingest_receipts.source_event_id"),
            nullable=False,
        ),
        sa.Column("group_id", sa.String(36), sa.ForeignKey("alarm_groups.id")),
        sa.Column("mode", sa.String(12), nullable=False),
        sa.Column("rule_version", sa.String(64), nullable=False),
        sa.Column("reason", sa.String(32), nullable=False),
        sa.Column("event_severity", sa.String(24), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("source_event_id", name="uq_alarm_group_members_source_event_id"),
        sa.CheckConstraint("mode IN ('shadow', 'grouped')", name="ck_alarm_group_members_mode"),
        sa.CheckConstraint(
            "(group_id IS NULL AND reason IN ('late_unassigned', 'unit_mismatch')) OR "
            "(group_id IS NOT NULL AND reason IN "
            "('new_group', 'within_window', 'late_within_window', 'closed_group_evidence'))",
            name="ck_alarm_group_members_reason",
        ),
    )
    op.create_index(
        "ix_alarm_group_members_observed",
        "alarm_group_members",
        ["group_id", "observed_at", "alarm_id"],
    )


def downgrade() -> None:
    op.drop_table("alarm_group_members")
    op.drop_table("alarm_groups")
