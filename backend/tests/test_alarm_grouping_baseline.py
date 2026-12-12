"""Compare alarm modes against the same frozen synthetic WT-023 inputs."""

import hashlib
import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import select
from tests.test_alarm_grouping import _ingest, _rule, _sample

from windops_backend.models import (
    Alarm,
    AlarmGroup,
    AlarmGroupMember,
    DomainEvent,
    IngestReceipt,
    Mission,
    ScadaSample,
)
from windops_backend.outbox_commands import MISSION_ANALYSIS_REQUESTED
from windops_backend.storage import OutboxEvent

SOURCE_ID = "wt023-paired-baseline-source"
EVENT_IDS = ("WT023-PAIRED-01", "WT023-PAIRED-02", "WT023-PAIRED-03")
OBSERVED_AT = datetime(2026, 10, 23, 1, tzinfo=UTC)
FROZEN_INPUTS = tuple(
    _sample(event_id, OBSERVED_AT + timedelta(minutes=offset), value=value)
    for event_id, offset, value in zip(EVENT_IDS, (0, 2, 4), (4.9, 7.2, 5.1), strict=True)
)


async def _snapshot(app: FastAPI) -> dict[str, Any]:
    async with app.state.session_factory() as session:
        alarms = (
            await session.execute(
                select(Alarm.id, Alarm.source_event_id, Alarm.revision)
                .where(Alarm.source_event_id.in_(EVENT_IDS))
                .order_by(Alarm.source_event_id)
            )
        ).all()
        alarm_ids = [alarm.id for alarm in alarms]
        missions = (
            await session.execute(
                select(Mission.id, Mission.alarm_id)
                .where(Mission.alarm_id.in_(alarm_ids))
                .order_by(Mission.id)
            )
        ).all()
        mission_ids = [mission.id for mission in missions]
        groups = (
            await session.execute(
                select(AlarmGroup.id, AlarmGroup.mode, AlarmGroup.member_count, AlarmGroup.revision)
                .where(AlarmGroup.primary_alarm_id.in_(alarm_ids), AlarmGroup.closed_at.is_(None))
                .order_by(AlarmGroup.id)
            )
        ).all()
        return {
            "receipts": (
                await session.execute(
                    select(IngestReceipt.source_event_id, IngestReceipt.payload_hash)
                    .where(
                        IngestReceipt.source_id == SOURCE_ID,
                        IngestReceipt.disposition == "accepted",
                    )
                    .order_by(IngestReceipt.source_event_id)
                )
            ).all(),
            "samples": (
                await session.execute(
                    select(ScadaSample.source_event_id, ScadaSample.value, ScadaSample.unit)
                    .where(ScadaSample.source_id == SOURCE_ID)
                    .order_by(ScadaSample.source_event_id)
                )
            ).all(),
            "alarms": alarms,
            "missions": missions,
            "groups": groups,
            "members": (
                await session.execute(
                    select(AlarmGroupMember.source_event_id, AlarmGroupMember.group_id)
                    .where(AlarmGroupMember.alarm_id.in_(alarm_ids))
                    .order_by(AlarmGroupMember.source_event_id)
                )
            ).all(),
            "analysis": (
                await session.execute(
                    select(OutboxEvent.id, OutboxEvent.aggregate_id)
                    .where(
                        OutboxEvent.event_type == MISSION_ANALYSIS_REQUESTED,
                        OutboxEvent.aggregate_id.in_(mission_ids),
                    )
                    .order_by(OutboxEvent.id)
                )
            ).all(),
            "domain_events": (
                await session.scalars(
                    select(DomainEvent.sequence)
                    .where(
                        DomainEvent.aggregate_id.in_(
                            [*alarm_ids, *mission_ids, *(group.id for group in groups)]
                        )
                    )
                    .order_by(DomainEvent.sequence)
                )
            ).all(),
        }


@pytest.mark.parametrize(
    ("mode", "expected_groups", "expected_missions"),
    [(None, 0, 3), ("shadow", 1, 3), ("grouped", 1, 1)],
    ids=["default-off", "shadow", "enabled"],
)
async def test_wt023_same_input_alarm_baseline(
    app: FastAPI,
    mode: str | None,
    expected_groups: int,
    expected_missions: int,
    record_testsuite_property: Callable[[str, str], None],
) -> None:
    # Each mode gets the same corpus and a separate app fixture/database.
    rule = await _rule(app, mode=mode) if mode else None
    first = await _ingest(app, rule, *FROZEN_INPUTS, source_id=SOURCE_ID)
    baseline = await _snapshot(app)
    assert all(result.disposition == "accepted" for result in first)
    assert tuple(result.source_event_id for result in first) == EVENT_IDS
    assert tuple(row.source_event_id for row in baseline["receipts"]) == EVENT_IDS
    assert tuple(row.source_event_id for row in baseline["alarms"]) == EVENT_IDS
    assert baseline["samples"] == list(zip(EVENT_IDS, (4.9, 7.2, 5.1), ("mm/s",) * 3, strict=True))
    assert len(baseline["groups"]) == expected_groups
    assert len(baseline["missions"]) == len(baseline["analysis"]) == expected_missions
    assert {row.aggregate_id for row in baseline["analysis"]} == {
        row.id for row in baseline["missions"]
    }
    assert {result.mission_id for result in first} == {row.id for row in baseline["missions"]}
    if mode is not None:
        [group] = baseline["groups"]
        assert group.mode == mode
        assert group.member_count == len(EVENT_IDS)
        assert baseline["members"] == [(event_id, group.id) for event_id in EVENT_IDS]
    else:
        assert baseline["members"] == []

    duplicates = await _ingest(app, rule, *FROZEN_INPUTS, source_id=SOURCE_ID)
    assert all(result.disposition == "duplicate" for result in duplicates)
    assert [(item.source_event_id, item.alarm_id, item.mission_id) for item in duplicates] == [
        (item.source_event_id, item.alarm_id, item.mission_id) for item in first
    ]
    after_replay = await _snapshot(app)
    assert after_replay == baseline

    input_bytes = json.dumps(
        [sample.model_dump(mode="json") for sample in FROZEN_INPUTS],
        sort_keys=True,
        separators=(",", ":"),
    ).encode()
    record_testsuite_property(
        f"alarm_grouping.wt023.{mode or 'default-off'}",
        json.dumps(
            {
                "input_sha256": hashlib.sha256(input_bytes).hexdigest(),
                "raw_source_receipts": dict(baseline["receipts"]),
                "raw_alarms": len(baseline["alarms"]),
                "active_live_groups": sum(row.mode == "grouped" for row in baseline["groups"]),
                "active_shadow_groups": sum(row.mode == "shadow" for row in baseline["groups"]),
                "missions": len(baseline["missions"]),
                "analysis_outbox": len(baseline["analysis"]),
                "business_row_delta_after_replay": {
                    key: len(after_replay[key]) - len(baseline[key]) for key in baseline
                },
            },
            sort_keys=True,
        ),
    )
