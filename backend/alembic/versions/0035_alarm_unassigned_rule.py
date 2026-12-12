"""Persist frozen rule evidence for accepted alarms without a group."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0035_alarm_unassigned_rule"
down_revision = "0034_alarm_grouping"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "alarm_group_members",
        sa.Column(
            "ungrouped_frozen_rule", sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
        ),
    )


def downgrade() -> None:
    op.drop_column("alarm_group_members", "ungrouped_frozen_rule")
