"""Separate canonical quality identity from append-only stage artifacts.

Revision ID: 0027_quality_artifact_stages
Revises: 0026_schema_contract_alignment
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0027_quality_artifact_stages"
down_revision: str | None = "0026_schema_contract_alignment"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _json_type() -> postgresql.JSONB:
    return postgresql.JSONB(astext_type=sa.Text())


def upgrade() -> None:
    op.add_column(
        "benchmark_quality_reports",
        sa.Column("canonical_content_sha256", sa.String(64), nullable=True),
    )
    op.create_table(
        "benchmark_quality_artifacts",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "quality_report_id",
            sa.String(64),
            sa.ForeignKey("benchmark_quality_reports.id"),
            nullable=False,
        ),
        sa.Column("artifact_stage", sa.String(64), nullable=False),
        sa.Column("identity_sha256", sa.String(64), nullable=False),
        sa.Column("artifact_uri", sa.String(1024), nullable=False),
        sa.Column("artifact_sha256", sa.String(64), nullable=False),
        sa.Column("mask_uri", sa.String(1024), nullable=False),
        sa.Column("mask_sha256", sa.String(64), nullable=False),
        sa.Column("summary", _json_type(), nullable=False),
        sa.Column("audit_subject", sa.String(160), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("identity_sha256", name="uq_benchmark_quality_artifact_identity"),
    )
    op.create_index(
        "ix_benchmark_quality_artifacts_quality_report_id",
        "benchmark_quality_artifacts",
        ["quality_report_id"],
    )
    op.create_index(
        "ix_benchmark_quality_artifacts_report_created",
        "benchmark_quality_artifacts",
        ["quality_report_id", "created_at"],
    )
    op.create_index(
        "ix_benchmark_quality_artifacts_stage_created",
        "benchmark_quality_artifacts",
        ["artifact_stage", "created_at"],
    )
    op.execute(
        sa.text(
            """
            DO $migration$
            DECLARE
                source_report record;
                migrated_id text;
                digest_attempt bigint;
            BEGIN
                FOR source_report IN
                    SELECT report.*,
                           row_number() OVER (ORDER BY report.id COLLATE "C") AS report_order,
                           row_number() OVER (
                               PARTITION BY substr(report.id, 1, 57)
                               ORDER BY report.id COLLATE "C"
                           ) AS prefix_rank,
                           row_number() OVER (
                               PARTITION BY report.artifact_sha256
                               ORDER BY report.id COLLATE "C"
                           ) AS digest_rank
                    FROM benchmark_quality_reports AS report
                    -- Reserve existing digest identities before allocating replacements.
                    ORDER BY digest_rank, report.id COLLATE "C"
                LOOP
                    migrated_id := CASE WHEN source_report.prefix_rank = 1
                        THEN 'legacy-' || substr(source_report.id, 1, 57)
                        ELSE 'legacy2-' || source_report.report_order::text
                    END;
                    digest_attempt := 0;
                    LOOP
                        INSERT INTO benchmark_quality_artifacts (
                            id, quality_report_id, artifact_stage, identity_sha256,
                            artifact_uri, artifact_sha256, mask_uri, mask_sha256, summary,
                            audit_subject, created_at
                        ) VALUES (
                            migrated_id, source_report.id, 'legacy-migrated-v1',
                            CASE WHEN source_report.digest_rank = 1 AND digest_attempt = 0
                                THEN source_report.artifact_sha256
                                ELSE encode(sha256(convert_to(jsonb_build_array(
                                    'openvigil-0027-legacy-quality-artifact',
                                    source_report.id, source_report.artifact_sha256, digest_attempt
                                )::text, 'UTF8')), 'hex')
                            END,
                            source_report.artifact_uri, source_report.artifact_sha256,
                            source_report.mask_uri, source_report.mask_sha256,
                            source_report.summary,
                            'migration:0027_quality_artifact_stages', source_report.created_at
                        )
                        ON CONFLICT ON CONSTRAINT uq_benchmark_quality_artifact_identity DO NOTHING;
                        EXIT WHEN FOUND;
                        digest_attempt := digest_attempt + 1;
                    END LOOP;
                END LOOP;
            END;
            $migration$;
            """
        )
    )


def downgrade() -> None:
    op.drop_index(
        "ix_benchmark_quality_artifacts_stage_created",
        table_name="benchmark_quality_artifacts",
    )
    op.drop_index(
        "ix_benchmark_quality_artifacts_report_created",
        table_name="benchmark_quality_artifacts",
    )
    op.drop_index(
        "ix_benchmark_quality_artifacts_quality_report_id",
        table_name="benchmark_quality_artifacts",
    )
    op.drop_table("benchmark_quality_artifacts")
    op.drop_column("benchmark_quality_reports", "canonical_content_sha256")
