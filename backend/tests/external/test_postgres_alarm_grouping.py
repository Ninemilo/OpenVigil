"""Concurrent grouping and paired evidence against isolated PostgreSQL archives."""

import asyncio
import json
import os
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
import test_postgres_migrations as postgres_contract
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from tests.test_alarm_grouping import _ingest, _rule, _sample
from tests.test_alarm_grouping import (
    test_group_reacknowledgement_survives_timeline_limit as _assert_reacknowledgement,
)
from tests.test_alarm_grouping import (
    test_shared_window_and_detail_include_observations_backfilled_after_closure as _backfill,
)

from windops_backend.alarm_grouping_contract import MAIN_BEARING_VARIABLE, AlarmGroupingRule
from windops_backend.config import Settings, TelemetrySourcePolicy
from windops_backend.enums import AlarmStatus, Environment
from windops_backend.errors import DomainError
from windops_backend.main import create_app
from windops_backend.models import (
    Alarm,
    AlarmGroup,
    AlarmGroupMember,
    IngestReceipt,
    Mission,
    Tenant,
    Turbine,
    WindFarm,
)
from windops_backend.operations.alarm_pilot import (
    Cohort,
    Mode,
    PilotSnapshot,
    compare_archives,
    read_archive,
)
from windops_backend.outbox_commands import MISSION_ANALYSIS_REQUESTED
from windops_backend.schemas import (
    AlarmCommandRequest,
    IngestResult,
    MissionCreateRequest,
    ScadaSampleIn,
)
from windops_backend.services.alarm_grouping import close_alarm_group_for_alarm
from windops_backend.services.alarms import execute_alarm_command
from windops_backend.services.ingest import ingest_samples
from windops_backend.services.missions import AlarmAlreadyAssignedError, create_mission
from windops_backend.storage import OutboxEvent

pytestmark = [
    pytest.mark.external_release,
    pytest.mark.skipif(
        os.getenv("WINDOPS_RUN_POSTGRES_CONTRACT_TESTS") != "1",
        reason="requires the explicitly isolated PostgreSQL test service",
    ),
]
migration_database_urls = postgres_contract.migration_database_urls


async def _assert_unassigned_rule_guards_version(
    app: FastAPI, rule: AlarmGroupingRule, observed: datetime
) -> None:
    source = "postgres-pilot-unassigned-rule-probe"
    original = rule.model_copy(update={"version": "pg-unassigned-rule-probe"})
    [unassigned] = await _ingest(
        app, original, _sample("PG-RULE-UNASSIGNED", observed, unit="in/s"), source_id=source
    )
    async with app.state.session_factory() as session:
        assert await session.scalar(select(AlarmGroup.id)) is None
        member = await session.get(AlarmGroupMember, unassigned.alarm_id)
        assert member is not None and member.reason == "unit_mismatch"
        assert member.ungrouped_frozen_rule == original.model_dump(mode="json")

    drifted = original.model_copy(update={"critical_at": 8.0})
    following = _sample("PG-RULE-DRIFTED", observed + timedelta(seconds=1), value=7.5)
    with pytest.raises(DomainError, match="changed without a new version"):
        await _ingest(app, drifted, following, source_id=source)
    async with app.state.session_factory() as session:
        assert await session.get(IngestReceipt, following.source_event_id) is None
        assert await session.scalar(select(AlarmGroup.id)) is None


def _migrated_alarm_app(url: str, *, test_auth: bool = False) -> FastAPI:
    postgres_contract._run_alembic(url, "upgrade", "head")
    return create_app(
        Settings(
            environment=Environment.TEST,
            database_url=url,
            schema_bootstrap=False,
            demo_seed=True,
            agent_mode="deterministic",
            knowledge_graph_backend="memory",
            test_auth_bypass_enabled=test_auth,
        )
    )


async def test_postgres_reacknowledgement_survives_timeline_limit(
    migration_database_urls: tuple[str, str],
) -> None:
    app = _migrated_alarm_app(migration_database_urls[0], test_auth=True)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        await _assert_reacknowledgement(app, client, acknowledged_before_raise=True)


async def test_postgres_closed_group_backfill_is_visible_in_the_shared_window(
    migration_database_urls: tuple[str, str],
) -> None:
    app = _migrated_alarm_app(migration_database_urls[0], test_auth=True)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
            headers={
                "X-WindOps-Test-Principal": "postgres-handoff-operator",
                "X-WindOps-Test-Role": "operations_manager",
                "X-WindOps-Test-Turbine-Ids": "WT-023",
                "X-WindOps-Test-Data-Scopes": "alarm",
            },
        ) as client,
    ):
        await _backfill(app, client)


async def test_postgres_paired_alarm_pilot_archives(
    migration_database_urls: tuple[str, str],
    record_testsuite_property: Callable[[str, str], None],
) -> None:
    start = datetime.now(UTC) - timedelta(minutes=15)
    shift_boundary = start + timedelta(minutes=2)
    cutoff = start + timedelta(minutes=25)
    samples = (
        _sample("PG-PILOT-1", start),
        _sample("PG-PILOT-2", start + timedelta(minutes=1)),
        _sample("PG-PILOT-3", start + timedelta(minutes=8)),
        _sample("PG-PILOT-4", cutoff + timedelta(hours=1)),
        _sample("PG-PILOT-LATE", start - timedelta(minutes=1)),
        _sample("PG-PILOT-UNIT", start + timedelta(minutes=9), unit="in/s"),
    )
    cohort = Cohort.model_validate(
        {
            "schema_version": 1,
            "turbine_id": "WT-023",
            "source_event_ids": tuple(sample.source_event_id for sample in samples),
            "as_of": cutoff,
            "shifts": [
                {"name": "first", "start": start - timedelta(minutes=2), "end": shift_boundary},
                {"name": "second", "start": shift_boundary, "end": cutoff},
            ],
            "expert_episodes": {
                "PG-PILOT-1": "shared",
                "PG-PILOT-2": "other",
                "PG-PILOT-3": "shared",
            },
        }
    )

    async def archive(url: str, mode: Mode) -> PilotSnapshot:
        app = _migrated_alarm_app(url)
        async with app.router.lifespan_context(app):
            rule = await _rule(app, mode=mode)
            if mode == "grouped":
                await _assert_unassigned_rule_guards_version(
                    app, rule, start - timedelta(minutes=3)
                )
            first, second, third, quarantined, late, wrong_unit = await _ingest(app, rule, *samples)
            assert first.alarm_id and first.mission_id and third.mission_id
            assert first.mission_id != third.mission_id
            assert (first.mission_id == second.mission_id) == (mode == "grouped")
            assert quarantined.disposition == "quarantined"
            assert late.alarm_id is not None and late.late
            assert wrong_unit.alarm_id is not None
            async with app.state.session_factory() as session, session.begin():
                body, replay = await execute_alarm_command(
                    session,
                    first.alarm_id,
                    AlarmCommandRequest(action="acknowledge", expected_revision=1),
                    idempotency_key="postgres-pilot-acknowledge-1",
                    subject="postgres-fixture-operator",
                )
                assert body["changed"] and not replay
        evidence = await read_archive(url, cohort, mode)
        confirmed = evidence.receipts["PG-PILOT-1"]
        assert (
            confirmed.received_at is not None and confirmed.acknowledgement_recorded_at is not None
        )
        assert confirmed.first_acknowledged_at == datetime.fromisoformat(body["acknowledged_at"])
        assert evidence.receipts["PG-PILOT-LATE"].group_reason == "late_unassigned"
        assert evidence.receipts["PG-PILOT-UNIT"].group_reason == "unit_mismatch"
        assert evidence.receipts["PG-PILOT-LATE"].frozen_rule == confirmed.frozen_rule
        assert evidence.receipts["PG-PILOT-UNIT"].frozen_rule == confirmed.frozen_rule
        return evidence

    baseline = await archive(migration_database_urls[0], "shadow")
    candidate = await archive(migration_database_urls[1], "grouped")
    omitted = "PG-PILOT-2"
    partial_cohort = cohort.model_copy(
        update={
            "source_event_ids": tuple(key for key in cohort.source_event_ids if key != omitted),
            "expert_episodes": {
                key: label for key, label in cohort.expert_episodes.items() if key != omitted
            },
        }
    )
    for url, mode in zip(migration_database_urls, ("shadow", "grouped"), strict=True):
        with pytest.raises(ValueError, match="omits an alarm group member"):
            await read_archive(url, partial_cohort, mode)
    report = compare_archives(
        baseline, candidate, require_same_rule=True, require_same_receipt_order=True
    )
    assert report["receipt_order"]["status"] == "matched"
    rule_binding = report["frozen_rule_binding"]
    assert rule_binding["status"] == "verified_same_rule"
    assert rule_binding["baseline_rules"] == rule_binding["candidate_rules"]
    assert (
        rule_binding["baseline_frozen_rule_count"]
        == rule_binding["candidate_frozen_rule_count"]
        == 5
    )
    assert report["source_receipt_count"] == 6 and report["source_receipts_outside_shifts"] == 1
    assert report["shifts"][0]["baseline"]["observed_missions"] == 3
    assert report["shifts"][0]["candidate"]["observed_missions"] == 1
    assert report["shifts"][0]["candidate"]["unassigned_late_alarms"] == 1
    observed_pairs = report["baseline_observed_expert_pair_agreement"]
    shadow_pairs = report["baseline_shadow_projected_expert_pair_agreement"]
    assert observed_pairs["candidate_merged_pairs"] == observed_pairs["false_merge_pairs"] == 0
    assert shadow_pairs["candidate_merged_pairs"] == shadow_pairs["false_merge_pairs"] == 1
    assert observed_pairs["missed_merge_pairs"] == shadow_pairs["missed_merge_pairs"] == 1
    assert report["baseline_expert_pair_agreement"] == shadow_pairs
    assert report["candidate_expert_mission_duplicates"]["expert_labeled_missions"] == 2
    assert report["candidate_expert_mission_duplicates"]["duplicate_missions"] == 1
    assert report["shifts"][0]["candidate"]["expert_mission_duplicates"]["duplicate_missions"] == 0
    assert (
        report["shifts"][1]["candidate"]["expert_mission_duplicates"]["duplicate_mission_rate"] == 1
    )
    candidate_url = migration_database_urls[1]
    postgres_contract._run_alembic(candidate_url, "downgrade", "0034_alarm_grouping")
    legacy = await read_archive(candidate_url, cohort, "grouped")
    assert legacy.receipts["PG-PILOT-1"].frozen_rule == candidate.receipts["PG-PILOT-1"].frozen_rule
    assert legacy.receipts["PG-PILOT-LATE"].frozen_rule is None
    assert legacy.receipts["PG-PILOT-UNIT"].frozen_rule is None
    assert compare_archives(baseline, legacy)["frozen_rule_binding"]["status"] == "unverified"
    with pytest.raises(ValueError, match="single complete frozen alarm rule"):
        compare_archives(baseline, legacy, require_same_rule=True)
    postgres_contract._run_alembic(candidate_url, "upgrade", "head")
    upgraded = await read_archive(candidate_url, cohort, "grouped")
    assert upgraded == legacy
    record_testsuite_property(
        "alarm_pilot.paired_postgres",
        json.dumps(
            {
                "source_cohort_sha256": report["source_cohort_sha256"],
                "frozen_rule_binding": rule_binding,
                "receipt_order": report["receipt_order"],
                "same_version_drift_rejected_with_only_unassigned_evidence": True,
                "source_receipt_sha256": {
                    event_id: receipt.payload_sha256
                    for event_id, receipt in baseline.receipts.items()
                },
                "cutoff_utc": report["cutoff_utc"],
                "modes": [baseline.mode, candidate.mode],
                "shifts": report["shifts"],
                "candidate_expert_mission_duplicates": report[
                    "candidate_expert_mission_duplicates"
                ],
            },
            sort_keys=True,
        ),
    )


async def _wait_for_blocking_transaction(observer: AsyncSession, pid: int, blocker: int) -> None:
    async with asyncio.timeout(10):
        while True:
            blockers = await observer.scalar(text("SELECT pg_blocking_pids(:pid)"), {"pid": pid})
            if blocker in blockers:
                return
            await asyncio.sleep(0.01)


@pytest.mark.parametrize("rollback_first", [False, True])
async def test_postgres_concurrent_group_ingest(
    migration_database_urls: tuple[str, ...], rollback_first: bool
) -> None:
    database_url = migration_database_urls[0]
    postgres_contract._run_alembic(database_url, "upgrade", "head")
    engine = create_async_engine(database_url, pool_size=3, max_overflow=0)
    factory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    farm_id, turbine_id = "pg-alarm-test-farm", "PG-ALARM-WT-1"
    rule = AlarmGroupingRule(
        wind_farm_id=farm_id,
        mode="grouped",
        version="main-bearing-pg-test",
        unit="mm/s",
        adjacent_gap_seconds=300,
        maximum_span_seconds=600,
        critical_at=7,
    )
    source_policy = TelemetrySourcePolicy(
        display_name="PostgreSQL alarm grouping test",
        source_kind="rest",
        sequence_required=False,
    )
    start = datetime.now(UTC) - timedelta(seconds=30)

    async def ingest(session: AsyncSession, event: int, *, value: float = 5) -> IngestResult:
        [result] = await ingest_samples(
            session,
            [
                ScadaSampleIn(
                    source_event_id=f"PG-GROUP-{event}",
                    turbine_id=turbine_id,
                    variable=MAIN_BEARING_VARIABLE,
                    observed_at=start + timedelta(seconds=event),
                    value=value,
                    unit="mm/s",
                )
            ],
            source_id=f"pg-group-source-{event}",
            policy=source_policy,
            grouping_rules={turbine_id: rule},
        )
        return result

    contenders: list[asyncio.Task[IngestResult] | asyncio.Task[None]] = []
    try:
        async with factory() as session, session.begin():
            session.add(Tenant(id="pg-alarm-test", name="Grouping isolation test"))
            await session.flush()
            session.add(WindFarm(id=farm_id, tenant_id="pg-alarm-test", name="Test", capacity_mw=4))
            await session.flush()
            session.add(Turbine(id=turbine_id, wind_farm_id=farm_id, model="Test"))

        loop = asyncio.get_running_loop()
        ingest_pid: asyncio.Future[int] = loop.create_future()

        async def competing_ingest(event: int, pid: asyncio.Future[int]) -> IngestResult:
            async with factory() as session, session.begin():
                pid.set_result(int(await session.scalar(text("SELECT pg_backend_pid()"))))
                return await ingest(session, event)

        async with factory() as first, factory() as observer:
            owner_pid = int(await first.scalar(text("SELECT pg_backend_pid()")))
            first_result = await ingest(first, 1)
            rival = asyncio.create_task(competing_ingest(2, ingest_pid))
            contenders.append(rival)
            await _wait_for_blocking_transaction(
                observer, await asyncio.wait_for(ingest_pid, timeout=10), owner_pid
            )
            if rollback_first:
                await first.rollback()
            else:
                await first.commit()
            second_result = await asyncio.wait_for(rival, timeout=10)

        primary = second_result if rollback_first else first_result
        assert first_result.alarm_id != second_result.alarm_id
        assert (first_result.mission_id == second_result.mission_id) == (not rollback_first)
        assert primary.alarm_id is not None and primary.mission_id is not None

        # The escalating ingress holds the primary Alarm row while a separate
        # operator transaction attempts manual creation through the raw member.
        operator_pid: asyncio.Future[int] = loop.create_future()

        async def competing_manual_command() -> None:
            async with factory() as session, session.begin():
                operator_pid.set_result(int(await session.scalar(text("SELECT pg_backend_pid()"))))
                with pytest.raises(AlarmAlreadyAssignedError, match=primary.mission_id):
                    await create_mission(
                        session,
                        MissionCreateRequest.model_validate(
                            {
                                "alarm_id": second_result.alarm_id,
                                "title": "Competing manual mission",
                                "analysis_profile": {
                                    "component": "main_bearing",
                                    "primary_variable": MAIN_BEARING_VARIABLE,
                                    "knowledge_query": "Main bearing vibration",
                                },
                            }
                        ),
                        idempotency_key="postgres-group-competing-operator",
                        subject="postgres-operator",
                    )

        async with factory() as escalator, factory() as observer:
            owner_pid = int(await escalator.scalar(text("SELECT pg_backend_pid()")))
            critical = await ingest(escalator, 3, value=8)
            manual = asyncio.create_task(competing_manual_command())
            contenders.append(manual)
            await _wait_for_blocking_transaction(
                observer, await asyncio.wait_for(operator_pid, timeout=10), owner_pid
            )
            await escalator.commit()
            await asyncio.wait_for(manual, timeout=10)
        assert critical.mission_id == primary.mission_id

        async with factory() as session:
            [group] = (await session.scalars(select(AlarmGroup))).all()
            assert group.primary_alarm_id == primary.alarm_id
            assert group.closed_at is None and group.highest_severity == "critical"
            alarms = list((await session.scalars(select(Alarm))).all())
            members = list((await session.scalars(select(AlarmGroupMember))).all())
            assert len(alarms) == len(members) == group.member_count == (2 if rollback_first else 3)
            assert {member.alarm_id for member in members} == {alarm.id for alarm in alarms}
            [mission] = (await session.scalars(select(Mission))).all()
            assert (mission.id, mission.alarm_id) == (primary.mission_id, primary.alarm_id)
            assert (
                await session.scalar(
                    select(func.count())
                    .select_from(OutboxEvent)
                    .where(OutboxEvent.event_type == MISSION_ANALYSIS_REQUESTED)
                )
                == 1
            )

        # A new observation waits for workflow closure to commit, then opens a new group.
        next_ingest_pid: asyncio.Future[int] = loop.create_future()
        async with factory() as closer, factory() as observer:
            owner_pid = int(await closer.scalar(text("SELECT pg_backend_pid()")))
            closed_at = start + timedelta(seconds=3, milliseconds=500)
            await close_alarm_group_for_alarm(closer, primary.alarm_id, observed_at=closed_at)
            closing_alarm = await closer.get(Alarm, primary.alarm_id, with_for_update=True)
            assert closing_alarm is not None
            closing_alarm.status = AlarmStatus.RESOLVED.value
            closing_alarm.resolved_at = closed_at
            following = asyncio.create_task(competing_ingest(4, next_ingest_pid))
            contenders.append(following)
            await _wait_for_blocking_transaction(
                observer, await asyncio.wait_for(next_ingest_pid, timeout=10), owner_pid
            )
            await closer.commit()
            new = await asyncio.wait_for(following, timeout=10)
        assert new.alarm_id is not None and new.mission_id is not None
        assert new.mission_id != primary.mission_id

        async with factory() as session:
            groups = {
                group.primary_alarm_id: group
                for group in (await session.scalars(select(AlarmGroup))).all()
            }
            assert len(groups) == 2
            assert groups[primary.alarm_id].close_reason == "primary_resolved"
            assert groups[new.alarm_id].closed_at is None
    finally:
        for task in contenders:
            if not task.done():
                task.cancel()
        await asyncio.gather(*contenders, return_exceptions=True)
        await engine.dispose()
