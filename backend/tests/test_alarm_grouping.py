from datetime import UTC, datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import func, select

from windops_backend.alarm_grouping_contract import AlarmGroupingRule
from windops_backend.config import TelemetrySourcePolicy
from windops_backend.enums import AlarmStatus, ApprovalAction, MissionStatus
from windops_backend.errors import DomainError
from windops_backend.models import (
    Alarm,
    AlarmGroup,
    AlarmGroupMember,
    DomainEvent,
    IngestReceipt,
    Mission,
    ScadaSample,
    Tenant,
    Turbine,
    WindFarm,
)
from windops_backend.outbox_commands import MISSION_ANALYSIS_REQUESTED
from windops_backend.schemas import ApprovalRequest, IngestResult, ScadaSampleIn
from windops_backend.services.alarm_grouping import as_utc, close_alarm_group_for_alarm
from windops_backend.services.ingest import ingest_samples
from windops_backend.services.workflow import advance_mission_to_review, record_approval
from windops_backend.storage import OutboxEvent

SOURCE = "group-test-source"
SOURCE_POLICY = TelemetrySourcePolicy(
    display_name="Alarm grouping test source",
    source_kind="rest",
    sequence_required=False,
    max_lateness_seconds=1_800,
)


async def _rule(
    app: FastAPI, *, mode: str = "grouped", version: str = "test-v1", **extra: object
) -> AlarmGroupingRule:
    async with app.state.session_factory() as session:
        turbine = await session.get(Turbine, "WT-023")
        assert turbine is not None
    return AlarmGroupingRule.model_validate(
        {
            "wind_farm_id": turbine.wind_farm_id,
            "mode": mode,
            "version": version,
            "unit": "mm/s",
            "adjacent_gap_seconds": 300,
            "maximum_span_seconds": 600,
            "critical_at": 7,
            **extra,
        }
    )


def _sample(name: str, when: datetime, *, value: float = 5, **extra: object) -> ScadaSampleIn:
    return ScadaSampleIn.model_validate(
        {
            "source_event_id": name,
            "observed_at": when,
            "turbine_id": "WT-023",
            "variable": "main_bearing_vibration_rms",
            "value": value,
            "unit": "mm/s",
            "quality_code": "OPC_GOOD",
            **extra,
        }
    )


async def _ingest(
    app: FastAPI, rule: AlarmGroupingRule | None, *samples: ScadaSampleIn, source_id: str = SOURCE
) -> list[IngestResult]:
    async with app.state.session_factory() as session, session.begin():
        return await ingest_samples(
            session,
            samples,
            source_id=source_id,
            policy=SOURCE_POLICY,
            grouping_rules={"WT-023": rule} if rule is not None else None,
        )


async def test_shadow_members_preserve_old_alarm_and_mission_writes(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app, mode="shadow")
    start = datetime.now(UTC) - timedelta(minutes=1)
    first, second = await _ingest(
        app, rule, _sample("SHADOW-01", start), _sample("SHADOW-02", start + timedelta(seconds=1))
    )
    assert first.alarm_id and second.alarm_id and first.alarm_id != second.alarm_id
    assert first.mission_id and second.mission_id and first.mission_id != second.mission_id

    response = await client.get("/api/v1/alarms", params={"view": "groups", "group_mode": "shadow"})
    assert response.status_code == 200, response.text
    preview = response.json()
    assert (preview["group_count"], preview["raw_member_count"]) == (1, 2)
    assert preview["groups"][0]["primary_alarm_id"] == first.alarm_id
    grouped = await client.get("/api/v1/alarms", params={"view": "groups"})
    assert grouped.json()["group_count"] == 0
    member_url = f"/api/v1/alarms/{second.alarm_id}"
    operational_detail = await client.get(
        member_url, params={"view": "group", "group_mode": "grouped"}
    )
    assert operational_detail.status_code == 404, operational_detail.text
    for params in ({"view": "group"}, {"view": "group", "group_mode": "shadow"}):
        shadow_detail = await client.get(member_url, params=params)
        assert shadow_detail.status_code == 200, shadow_detail.text
        assert shadow_detail.json()["mode"] == "shadow"
    assert (await client.get(member_url)).json()["mission_id"] == second.mission_id
    async with app.state.session_factory() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(DomainEvent)
                .where(DomainEvent.event_type == "alarm.group.changed")
            )
            == 0
        )

    grouped_rule = await _rule(app)
    actual = await _ingest(
        app,
        grouped_rule,
        _sample("SHADOW-COMPARE-01", start),
        _sample("SHADOW-COMPARE-02", start + timedelta(seconds=1)),
        source_id="group-comparison-source",
    )
    applied = (await client.get("/api/v1/alarms?view=groups")).json()
    assert (applied["group_count"], applied["raw_member_count"]) == (
        preview["group_count"],
        preview["raw_member_count"],
    )
    assert len({result.alarm_id for result in actual}) == len({first.alarm_id, second.alarm_id})
    assert len({result.mission_id for result in actual}) == 1
    applied_detail = await client.get(
        f"/api/v1/alarms/{actual[1].alarm_id}",
        params={"view": "group", "group_mode": "grouped"},
    )
    assert applied_detail.status_code == 200, applied_detail.text
    assert applied_detail.json()["mission_id"] == actual[0].mission_id


async def test_group_ingest_replay_escalation_and_old_alarm_reads(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app)
    start = datetime.now(UTC) - timedelta(minutes=10)
    first_sample = _sample("GROUPED-01", start)
    [first] = await _ingest(app, rule, first_sample)
    assert first.alarm_id is not None and first.mission_id is not None
    action = await client.post(
        f"/api/v1/alarms/{first.alarm_id}",
        headers={"Idempotency-Key": "group-alarm-ack-first"},
        json={"action": "acknowledge", "expected_revision": 1},
    )
    assert action.status_code == 200, action.text
    second_sample = _sample("GROUPED-02", start + timedelta(minutes=5), value=7.2)
    third_sample = _sample("GROUPED-03", start + timedelta(minutes=10))
    second, third = await _ingest(app, rule, second_sample, third_sample)
    assert len({first.alarm_id, second.alarm_id, third.alarm_id}) == 3
    assert second.mission_id == third.mission_id == first.mission_id
    duplicate = (await _ingest(app, None, second_sample))[0]
    assert duplicate.disposition == "duplicate"
    assert (duplicate.alarm_id, duplicate.mission_id) == (second.alarm_id, second.mission_id)

    raw = await client.get(f"/api/v1/alarms/{second.alarm_id}")
    assert raw.status_code == 200, raw.text
    assert raw.json()["mission_id"] == first.mission_id
    response = await client.get(
        f"/api/v1/alarms/{second.alarm_id}", params={"view": "group", "limit": 2}
    )
    assert response.status_code == 200, response.text
    group = response.json()
    assert group["primary_alarm_id"] == first.alarm_id
    assert group["primary_alarm_revision"] == 3
    assert group["primary_alarm_status"] == "open"
    assert group["highest_severity"] == "critical"
    assert group["member_count"] == group["revision"] == 3
    next_page = await client.get(
        f"/api/v1/alarms/{first.alarm_id}",
        params={"view": "group", "cursor": group["next_cursor"]},
    )
    members = group["members"] + next_page.json()["members"]
    assert {item["source_event_id"] for item in members} == {
        "GROUPED-01",
        "GROUPED-02",
        "GROUPED-03",
    }
    assert {item["source_event_id"]: item["severity"] for item in members} == {
        "GROUPED-01": "major",
        "GROUPED-02": "critical",
        "GROUPED-03": "major",
    }
    assert all(item["quality_code"] == "OPC_GOOD" for item in members)
    async with app.state.session_factory() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(OutboxEvent)
                .where(
                    OutboxEvent.aggregate_id == first.mission_id,
                    OutboxEvent.event_type == MISSION_ANALYSIS_REQUESTED,
                )
            )
            == 1
        )
        events = (
            await session.scalars(
                select(DomainEvent)
                .where(
                    DomainEvent.aggregate_id == first.alarm_id,
                    DomainEvent.event_type == "alarm.group.changed",
                )
                .order_by(DomainEvent.sequence)
            )
        ).all()
    assert [event.payload["change"] for event in events] == [
        "new_group",
        "severity_escalated",
        "within_window",
    ]


async def test_frozen_window_closure_late_evidence_and_rollback(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app)
    new_rule = await _rule(app, version="test-v2", adjacent_gap_seconds=30, maximum_span_seconds=60)
    start = datetime.now(UTC) - timedelta(minutes=15)
    [first, _] = await _ingest(
        app, rule, _sample("WINDOW-01", start), _sample("WINDOW-02", start + timedelta(minutes=5))
    )
    [boundary] = await _ingest(app, new_rule, _sample("WINDOW-03", start + timedelta(minutes=10)))
    assert boundary.mission_id == first.mission_id
    next_sample = _sample("WINDOW-04", start + timedelta(seconds=601))
    async with app.state.session_factory() as session:
        pending = await ingest_samples(
            session,
            [next_sample],
            source_id=SOURCE,
            policy=SOURCE_POLICY,
            grouping_rules={"WT-023": new_rule},
        )
        assert pending[0].mission_id != first.mission_id
        await session.rollback()
    [new] = await _ingest(app, new_rule, next_sample)
    assert new.mission_id is not None and new.mission_id != first.mission_id
    [late, unmatched, bad, future] = await _ingest(
        app,
        new_rule,
        _sample("WINDOW-05", start + timedelta(minutes=4)),
        _sample("WINDOW-06", start - timedelta(seconds=1)),
        _sample("WINDOW-07", start + timedelta(seconds=602), quality="bad"),
        _sample("WINDOW-08", datetime.now(UTC) + timedelta(minutes=5)),
    )
    assert late.late and late.mission_id == first.mission_id
    assert unmatched.late and unmatched.mission_id is None
    assert unmatched.reason_code == "late_unassigned"
    unmatched_detail = await client.get(f"/api/v1/alarms/{unmatched.alarm_id}")
    assert unmatched_detail.status_code == 200, unmatched_detail.text
    assert unmatched_detail.json()["grouping_reason"] == "late_unassigned"
    assert bad.alarm_id is None and future.disposition == "quarantined"
    groups = (await client.get("/api/v1/alarms", params={"view": "groups"})).json()["groups"]
    by_version = {group["rule_version"]: group for group in groups}
    assert by_version["test-v1"]["close_reason"] == "window_elapsed"
    assert by_version["test-v1"]["member_count"] == 4
    assert by_version["test-v2"]["member_count"] == 1
    async with app.state.session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(AlarmGroupMember)) == 6


@pytest.mark.parametrize("mode", ["shadow", "grouped"])
async def test_unassigned_alarm_freezes_rule_version_before_any_group(
    app: FastAPI, mode: str
) -> None:
    original = await _rule(app, mode=mode, critical_at=6)
    drifted = await _rule(app, mode=mode, critical_at=8)
    start = datetime.now(UTC) - timedelta(minutes=2)
    [unassigned] = await _ingest(app, original, _sample("RULE-BOUND", start, unit="cm/s"))
    async with app.state.session_factory() as session:
        assert await session.scalar(select(AlarmGroup.id)) is None
        stored = await session.get(AlarmGroupMember, unassigned.alarm_id)
        assert stored is not None and stored.reason == "unit_mismatch"
        assert stored.ungrouped_frozen_rule == original.model_dump(mode="json")

    new_group = _sample("RULE-NEW", start + timedelta(seconds=1), value=7)
    rejected = (
        new_group,
        _sample("RULE-WRONG-UNIT", start + timedelta(seconds=1), unit="cm/s"),
        _sample("RULE-LATE", start - timedelta(seconds=1)),
    )
    for sample in rejected:
        with pytest.raises(DomainError, match="changed without a new version"):
            await _ingest(app, drifted, sample)

    async with app.state.session_factory() as session:
        for sample in rejected:
            assert await session.get(IngestReceipt, sample.source_event_id) is None
            assert (
                await session.scalar(
                    select(ScadaSample.id).where(
                        ScadaSample.source_event_id == sample.source_event_id
                    )
                )
                is None
            )

    [first] = await _ingest(app, original, new_group)
    [continuation] = await _ingest(
        app, drifted, _sample("RULE-FROZEN", start + timedelta(seconds=2), value=7)
    )
    async with app.state.session_factory() as session:
        primary = await session.get(AlarmGroupMember, first.alarm_id)
        member = await session.get(AlarmGroupMember, continuation.alarm_id)
        assert primary is not None and member is not None and member.group_id == primary.group_id
        assert member.event_severity == "critical"
        group = await session.get(AlarmGroup, primary.group_id)
        assert group is not None and group.frozen_rule == original.model_dump(mode="json")


async def test_contradictory_rule_evidence_blocks_new_group_and_rolls_back_expiry(
    app: FastAPI,
) -> None:
    original = await _rule(app, critical_at=6)
    drifted = await _rule(app, critical_at=8)
    revised = await _rule(app, version="test-v2", critical_at=8)
    start = datetime.now(UTC) - timedelta(minutes=12)
    [unassigned, primary] = await _ingest(
        app,
        original,
        _sample("RULE-LEGACY", start, unit="cm/s"),
        _sample("RULE-INITIAL", start + timedelta(seconds=1)),
    )
    async with app.state.session_factory() as session, session.begin():
        old_member = await session.get(AlarmGroupMember, unassigned.alarm_id)
        assert old_member is not None
        # Previous writers could leave conflicting authoritative snapshots for one version.
        old_member.ungrouped_frozen_rule = drifted.model_dump(mode="json")

    expired = _sample("RULE-AFTER-EXPIRY", start + timedelta(seconds=302), value=7)
    with pytest.raises(DomainError, match="changed without a new version"):
        await _ingest(app, original, expired)
    async with app.state.session_factory() as session:
        assert await session.get(IngestReceipt, expired.source_event_id) is None
        assert await session.scalar(select(func.count()).select_from(AlarmGroup)) == 1
        group = await session.scalar(
            select(AlarmGroup).where(AlarmGroup.primary_alarm_id == primary.alarm_id)
        )
        assert group is not None and group.closed_at is None and group.revision == 1

    [new] = await _ingest(app, revised, expired)
    assert new.mission_id is not None and new.mission_id != primary.mission_id
    async with app.state.session_factory() as session:
        replacement = await session.scalar(
            select(AlarmGroup).where(AlarmGroup.primary_alarm_id == new.alarm_id)
        )
        assert replacement is not None and replacement.frozen_rule == revised.model_dump(
            mode="json"
        )
        assert replacement.highest_severity == "major"


async def test_trusted_recovery_and_primary_workflow_close_are_scoped(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app, recovery_below=3, recovery_sources=[SOURCE])
    start = datetime.now(UTC) - timedelta(minutes=10)
    [first] = await _ingest(app, rule, _sample("RECOVERY-01", start))
    await _ingest(
        app,
        rule,
        _sample("RECOVERY-untrusted", start + timedelta(seconds=1), value=2),
        source_id="other-recovery-source",
    )
    [same] = await _ingest(app, rule, _sample("RECOVERY-02", start + timedelta(seconds=2)))
    await _ingest(app, rule, _sample("RECOVERY-03", start + timedelta(seconds=3), value=2))
    [second] = await _ingest(app, rule, _sample("RECOVERY-04", start + timedelta(seconds=4)))
    assert same.mission_id == first.mission_id
    assert second.mission_id is not None and second.mission_id != first.mission_id
    assert second.alarm_id is not None
    async with app.state.session_factory() as session, session.begin():
        alarm = await session.get(Alarm, second.alarm_id)
        assert alarm is not None
        await close_alarm_group_for_alarm(
            session, alarm.id, observed_at=start + timedelta(seconds=5)
        )
        alarm.status = AlarmStatus.RESOLVED.value
        alarm.resolved_at = start + timedelta(seconds=5)
        await close_alarm_group_for_alarm(
            session, alarm.id, observed_at=start + timedelta(seconds=6)
        )
    [third] = await _ingest(app, rule, _sample("RECOVERY-05", start + timedelta(seconds=7)))
    assert third.mission_id is not None and third.mission_id != second.mission_id

    async with app.state.session_factory() as session:
        by_alarm = {
            group.primary_alarm_id: group
            for group in (await session.scalars(select(AlarmGroup))).all()
        }
    assert by_alarm[first.alarm_id].close_reason == "trusted_recovery"
    assert by_alarm[first.alarm_id].closure_source_event_id == "RECOVERY-03"
    assert by_alarm[second.alarm_id].close_reason == "primary_resolved"
    assert by_alarm[second.alarm_id].revision == 2
    header = {
        "X-WindOps-Test-Principal": "only-one-alarm",
        "X-WindOps-Test-Role": "operations_manager",
        "X-WindOps-Test-Turbine-Ids": "WT-023",
        "X-WindOps-Test-Data-Scopes": "alarm,mission",
        "X-WindOps-Test-Entity-Ids": str(same.alarm_id),
    }
    raw = await client.get(f"/api/v1/alarms/{same.alarm_id}", headers=header)
    assert raw.status_code == 200, raw.text
    assert raw.json()["mission_id"] is None
    group = await client.get(f"/api/v1/alarms/{same.alarm_id}?view=group", headers=header)
    assert group.status_code == 404, group.text
    scoped = await client.get("/api/v1/alarms?view=groups", headers=header)
    assert scoped.status_code == 200, scoped.text
    assert scoped.json()["group_count"] == scoped.json()["raw_member_count"] == 0


async def test_shared_window_and_detail_include_observations_backfilled_after_closure(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app, recovery_below=3, recovery_sources=[SOURCE])
    start = datetime.now(UTC) - timedelta(minutes=10)
    backfilled_at = start + timedelta(minutes=3)
    [first] = await _ingest(app, rule, _sample("HANDOFF-PRIMARY", start))
    await _ingest(app, rule, _sample("HANDOFF-RECOVERY", start + timedelta(minutes=4), value=2))

    async def detail() -> dict[str, Any]:
        response = await client.get(f"/api/v1/alarms/{first.alarm_id}", params={"view": "group"})
        assert response.status_code == 200, response.text
        return response.json()

    async def window(from_at: datetime) -> dict[str, Any]:
        response = await client.get(
            "/api/v1/alarms",
            params={
                "view": "groups",
                "turbine_id": "WT-023",
                "start": from_at.isoformat(),
                "end": (from_at + timedelta(seconds=1)).isoformat(),
            },
        )
        assert response.status_code == 200, response.text
        return response.json()

    before = await detail()
    assert before["close_reason"] == "trusted_recovery"
    assert (await window(backfilled_at))["group_count"] == 0

    [late] = await _ingest(app, rule, _sample("HANDOFF-BACKFILL", backfilled_at, value=8))
    assert late.late and late.mission_id == first.mission_id

    async def assert_observation() -> None:
        matching = await window(backfilled_at)
        assert matching["group_count"] == 1 and matching["raw_member_count"] == 2
        [listed] = matching["groups"]
        after = await detail()
        assert listed["group_id"] == after["group_id"] == before["group_id"]
        assert datetime.fromisoformat(listed["last_observed_at"]) == backfilled_at
        assert after["last_observed_at"] == listed["last_observed_at"]
        for key in (
            "closed_at",
            "close_reason",
            "closure_source_event_id",
            "window_end_at",
            "highest_severity",
        ):
            assert after[key] == before[key]
        [member] = [item for item in after["members"] if item["alarm_id"] == late.alarm_id]
        assert member["reason"] == "closed_group_evidence"
        assert (await window(backfilled_at + timedelta(seconds=1)))["group_count"] == 0

    await assert_observation()

    async with app.state.session_factory() as session, session.begin():
        group = await session.get(AlarmGroup, before["group_id"])
        assert group is not None
        assert as_utc(group.last_observed_at) == backfilled_at
        # Older writers kept the last-observation summary from before the backfill.
        group.last_observed_at = start
    await assert_observation()


async def test_group_reads_manual_commands_and_event_cursors_stay_within_current_farm(
    app: FastAPI, client: AsyncClient
) -> None:
    first_rule = await _rule(app)
    other_farm, other_turbine = "GROUP-OTHER-FARM", "GROUP-OTHER-WT"
    other_rule = first_rule.model_copy(update={"wind_farm_id": other_farm})
    start = datetime.now(UTC) - timedelta(minutes=2)
    [first, member] = await _ingest(
        app,
        first_rule,
        _sample("SCOPE-01", start),
        _sample("SCOPE-02", start + timedelta(seconds=1)),
    )
    async with app.state.session_factory() as session, session.begin():
        session.add(Tenant(id="group-other-tenant", name="Other tenant"))
        await session.flush()
        session.add(
            WindFarm(
                id=other_farm,
                tenant_id="group-other-tenant",
                name="Other farm",
                capacity_mw=10,
            )
        )
        await session.flush()
        session.add(Turbine(id=other_turbine, wind_farm_id=other_farm, model="Isolated asset"))
        await session.flush()
        [other, unrelated] = await ingest_samples(
            session,
            [
                _sample("SCOPE-03", start, turbine_id=other_turbine),
                _sample("SCOPE-04", start, turbine_id=other_turbine, variable="main_bearing_temp"),
            ],
            source_id="group-scope-other-source",
            policy=SOURCE_POLICY,
            grouping_rules={other_turbine: other_rule},
        )
    assert unrelated.alarm_id is None

    headers = {
        "X-WindOps-Test-Principal": "first-farm-operator",
        "X-WindOps-Test-Role": "operations_manager",
        "X-WindOps-Test-Wind-Farm-Ids": first_rule.wind_farm_id,
        "X-WindOps-Test-Data-Scopes": "alarm,mission",
    }
    browser = await client.get("/api/v1/alarms?view=groups", headers=headers)
    assert browser.status_code == 200, browser.text
    assert browser.json()["raw_member_count"] == 2
    [group] = browser.json()["groups"]
    assert group["primary_alarm_id"] == first.alarm_id
    assert group["mission_id"] == first.mission_id
    detail = await client.get(f"/api/v1/alarms/{member.alarm_id}?view=group", headers=headers)
    assert detail.status_code == 200, detail.text
    assert {item["alarm_id"] for item in detail.json()["members"]} == {
        first.alarm_id,
        member.alarm_id,
    }
    for query in ("", "?view=group"):
        hidden = await client.get(f"/api/v1/alarms/{other.alarm_id}{query}", headers=headers)
        assert hidden.status_code == 404, hidden.text
    events = await client.get("/api/v1/events?event_type=alarm.group.changed", headers=headers)
    assert events.status_code == 200, events.text
    assert [event["aggregate_id"] for event in events.json()["events"]] == [first.alarm_id] * 2
    raw_only = {
        **headers,
        "X-WindOps-Test-Entity-Ids": str(first.alarm_id),
    }
    hidden_events = await client.get(
        "/api/v1/events?event_type=alarm.group.changed", headers=raw_only
    )
    assert hidden_events.status_code == 200, hidden_events.text
    assert hidden_events.json()["count"] == 0

    request = {
        "title": "Manual grouped mission",
        "analysis_profile": {
            "component": "main_bearing",
            "primary_variable": "main_bearing_vibration_rms",
            "knowledge_query": "main bearing vibration",
        },
    }
    same = await client.post(
        "/api/v1/missions",
        json={**request, "alarm_id": member.alarm_id},
        headers={**headers, "Idempotency-Key": "group-scope-same-command"},
    )
    assert same.status_code == 409, same.text
    assert first.mission_id in same.text
    hidden = await client.post(
        "/api/v1/missions",
        json={**request, "alarm_id": other.alarm_id},
        headers={**headers, "Idempotency-Key": "group-scope-hidden-command"},
    )
    assert hidden.status_code == 404, hidden.text
    assert other.mission_id not in hidden.text


async def test_terminal_mission_rejection_remains_visible_in_active_group(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app)
    [first] = await _ingest(
        app, rule, _sample("REJECT-01", datetime.now(UTC) - timedelta(seconds=2))
    )
    assert first.mission_id is not None
    async with app.state.session_factory() as session, session.begin():
        mission = await advance_mission_to_review(session, app.state.settings, first.mission_id)
        mission, approval, order = await record_approval(
            session,
            app.state.settings,
            mission.id,
            ApprovalRequest(
                action=ApprovalAction.REJECT,
                expected_revision=mission.revision,
                approver="alarm-test-reviewer",
                reason="Reject proposed maintenance action",
            ),
        )
        assert mission.status == MissionStatus.REJECTED.value and order is None
        assert approval.action == ApprovalAction.REJECT.value

    group = await client.get(f"/api/v1/alarms/{first.alarm_id}?view=group")
    assert group.status_code == 200, group.text
    assert group.json()["close_reason"] is None
    assert group.json()["mission_status"] == MissionStatus.REJECTED.value
    assert group.json()["primary_alarm_status"] == AlarmStatus.OPEN.value
    [next_alarm] = await _ingest(app, rule, _sample("REJECT-02", datetime.now(UTC)))
    assert next_alarm.mission_id == first.mission_id
    async with app.state.session_factory() as session:
        old_mission = await session.get(Mission, first.mission_id)
        assert old_mission is not None and old_mission.status == MissionStatus.REJECTED.value


async def test_group_window_bounds_match_equivalent_utc_and_offset_inputs(
    app: FastAPI, client: AsyncClient
) -> None:
    rule = await _rule(app)
    timestamp = datetime.now(UTC) - timedelta(minutes=1)
    await _ingest(app, rule, _sample("OFFSET-01", timestamp))
    utc = await client.get(
        "/api/v1/alarms",
        params={"view": "groups", "start": timestamp.isoformat(), "end": timestamp.isoformat()},
    )
    absolute_offset = timestamp.astimezone(timezone(timedelta(hours=8))).isoformat()
    offset = await client.get(
        "/api/v1/alarms",
        params={"view": "groups", "start": absolute_offset, "end": absolute_offset},
    )
    assert utc.status_code == offset.status_code == 200
    assert utc.json()["group_count"] == 1
    assert offset.json() == utc.json()


@pytest.mark.parametrize("acknowledged_before_raise", (False, True))
async def test_group_reacknowledgement_survives_timeline_limit(
    app: FastAPI, client: AsyncClient, acknowledged_before_raise: bool
) -> None:
    rule = await _rule(app, recovery_below=3, recovery_sources=[SOURCE])
    observed = datetime.now(UTC) - timedelta(minutes=2)
    [primary] = await _ingest(app, rule, _sample("REACK-PRIMARY", observed))
    assert primary.alarm_id is not None and primary.mission_id is not None
    path = f"/api/v1/alarms/{primary.alarm_id}"
    headers = {
        "X-WindOps-Test-Principal": "bounded-operator",
        "X-WindOps-Test-Role": "operations_manager",
        "X-WindOps-Test-Turbine-Ids": "WT-023",
        "X-WindOps-Test-Data-Scopes": "alarm",
    }
    if acknowledged_before_raise:
        first = await client.post(
            path,
            headers={**headers, "Idempotency-Key": "reack-first-command"},
            json={"action": "acknowledge", "expected_revision": 1},
        )
        assert first.status_code == 200, first.text

    raised, *members = await _ingest(
        app,
        rule,
        _sample("REACK-RAISE", observed + timedelta(seconds=1), value=8),
        *(
            _sample(f"REACK-MEMBER-{index}", observed + timedelta(seconds=index))
            for index in range(2, 53)
        ),
    )
    assert all(item.mission_id == primary.mission_id for item in [raised, *members])

    result = await client.get(path, params={"view": "group", "limit": 10}, headers=headers)
    assert result.status_code == 200, result.text
    group = result.json()
    assert group["member_count"] == 53
    assert len(group["members"]) == 10 and group["next_cursor"] is not None
    assert len(group["changes"]) == 50
    assert all(event["change"] != "severity_escalated" for event in group["changes"])
    assert group["primary_alarm_status"] == "open"
    assert group["needs_reacknowledgement"] is acknowledged_before_raise

    older_response = await client.get(
        path,
        params={"view": "group", "limit": 10, "change_cursor": group["next_change_cursor"]},
        headers=headers,
    )
    assert older_response.status_code == 200, older_response.text
    older = older_response.json()
    assert older["members"] == group["members"] and older["next_cursor"] == group["next_cursor"]
    assert older["next_change_cursor"] is None
    assert [event["revision"] for event in group["changes"] + older["changes"]] == list(
        range(53, 0, -1)
    )
    escalation = next(
        event for event in older["changes"] if event["change"] == "severity_escalated"
    )
    assert datetime.fromisoformat(escalation["observed_at"]) == observed + timedelta(seconds=1)

    recovery_at = observed + timedelta(seconds=53)
    [recovery] = await _ingest(app, rule, _sample("REACK-RECOVERY", recovery_at, value=2))
    assert recovery.disposition == "accepted" and recovery.alarm_id is None
    closed_response = await client.get(path, params={"view": "group"}, headers=headers)
    assert closed_response.status_code == 200, closed_response.text
    closed = closed_response.json()
    assert datetime.fromisoformat(closed["closed_at"]) == recovery_at
    assert closed["close_reason"] == "trusted_recovery"
    assert closed["primary_alarm_status"] == "open"
    assert closed["mission_id"] == group["mission_id"]
    assert closed["primary_alarm_revision"] == group["primary_alarm_revision"]
    assert closed["needs_reacknowledgement"] is acknowledged_before_raise

    raw = await client.get(path, headers=headers)
    assert raw.status_code == 200 and "needs_reacknowledgement" not in raw.json()
    acknowledge = await client.post(
        path,
        headers={**headers, "Idempotency-Key": "reack-after-raise-command"},
        json={"action": "acknowledge", "expected_revision": closed["primary_alarm_revision"]},
    )
    assert acknowledge.status_code == 200, acknowledge.text
    acknowledged = await client.get(path, params={"view": "group"}, headers=headers)
    assert acknowledged.status_code == 200, acknowledged.text
    assert acknowledged.json()["primary_alarm_status"] == "acknowledged"
    assert acknowledged.json()["needs_reacknowledgement"] is False
    assert acknowledged.json()["closed_at"] == closed["closed_at"]
    assert acknowledged.json()["mission_id"] == closed["mission_id"]
