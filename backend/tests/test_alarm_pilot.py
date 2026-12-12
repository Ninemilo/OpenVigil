"""Exercise pilot metrics against two isolated databases and the operator CLI."""

import asyncio
import hashlib
import json
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import FastAPI
from tests.test_alarm_grouping import _ingest, _rule, _sample

from windops_backend.config import Settings
from windops_backend.enums import Environment
from windops_backend.main import create_app
from windops_backend.models import AlarmGroupMember, DomainEvent
from windops_backend.operations.alarm_pilot import (
    Cohort,
    FrozenRuleIdentity,
    Mode,
    PilotSnapshot,
    ReceiptEvidence,
    _acknowledgement,
    compare_archives,
    main,
    read_archive,
)
from windops_backend.schemas import AlarmCommandRequest
from windops_backend.services.alarms import execute_alarm_command


async def test_pilot_distinguishes_reversed_and_unproven_receipt_order(tmp_path: Path) -> None:
    start = datetime.now(UTC) - timedelta(minutes=2)
    cutoff = start + timedelta(minutes=10)
    first, second = "PILOT-ORDER-FIRST", "PILOT-ORDER-SECOND"
    samples = (_sample(first, start), _sample(second, start + timedelta(minutes=1)))
    cohort = Cohort(
        schema_version=1,
        turbine_id="WT-023",
        source_event_ids=(first, second),
        as_of=cutoff,
        shifts=[{"name": "day", "start": start, "end": cutoff}],
        expert_episodes={first: "same-episode", second: "same-episode"},
    )

    async def archive(name: str, mode: Mode, *, reverse: bool = False) -> PilotSnapshot:
        url = f"sqlite+aiosqlite:///{(tmp_path / f'{name}.db').as_posix()}"
        app = create_app(
            Settings(
                environment=Environment.TEST,
                database_url=url,
                schema_bootstrap=True,
                demo_seed=True,
                agent_mode="deterministic",
                knowledge_graph_backend="memory",
            )
        )
        async with app.router.lifespan_context(app):
            rule = await _rule(app, mode=mode)
            await _ingest(app, rule, *(samples[::-1] if reverse else samples))
        return await read_archive(url, cohort, mode)

    baseline = await archive("baseline", "shadow")
    matched = await archive("matched", "grouped")
    reversed_order = await archive("reversed", "grouped", reverse=True)
    assert reversed_order.receipts[first].group_reason == "late_unassigned"
    descriptive = compare_archives(baseline, reversed_order, require_same_rule=True)
    assert descriptive["frozen_rule_binding"]["status"] == "verified_same_rule"
    assert descriptive["candidate_expert_pair_agreement"]["missed_merge_pairs"] == 1
    assert descriptive["receipt_order"]["status"] == "different"

    strict = {"require_same_rule": True, "require_same_receipt_order": True}
    paired = compare_archives(baseline, matched, **strict)
    assert paired["receipt_order"]["status"] == "matched"
    assert paired["candidate_expert_pair_agreement"]["missed_merge_pairs"] == 0
    with pytest.raises(ValueError, match="different source receipt orders"):
        compare_archives(baseline, reversed_order, **strict)

    for unavailable in (None, matched.receipts[first].received_at):
        receipts = {**matched.receipts}
        receipts[second] = receipts[second].model_copy(update={"received_at": unavailable})
        ambiguous = PilotSnapshot(cohort=cohort, mode="grouped", receipts=receipts)
        assert compare_archives(baseline, ambiguous)["receipt_order"]["status"] == "unverified"
        with pytest.raises(ValueError, match="complete and distinct receipt timestamps"):
            compare_archives(baseline, ambiguous, **strict)


async def test_same_rule_pilot_preserves_unassigned_alarm_evidence(tmp_path: Path) -> None:
    start = datetime.now(UTC) - timedelta(minutes=10)
    cutoff = start + timedelta(minutes=20)
    primary, late, mismatch = "PILOT-PRIMARY", "PILOT-LATE", "PILOT-UNIT"
    cohort = Cohort.model_validate(
        {
            "schema_version": 1,
            "turbine_id": "WT-023",
            "source_event_ids": (primary, late, mismatch),
            "as_of": cutoff,
            "shifts": [{"name": "pilot", "start": start - timedelta(minutes=2), "end": cutoff}],
        }
    )

    async def archive(
        name: str, mode: Mode, *, drift: bool = False
    ) -> tuple[Path, str, PilotSnapshot]:
        database = tmp_path / f"{name}.sqlite"
        url = f"sqlite+aiosqlite:///{database.as_posix()}"
        app = create_app(
            Settings(
                environment=Environment.TEST,
                database_url=url,
                schema_bootstrap=True,
                demo_seed=True,
                agent_mode="deterministic",
                knowledge_graph_backend="memory",
            )
        )
        async with app.router.lifespan_context(app):
            rule = await _rule(
                app, mode=mode, recovery_below=3, recovery_sources=["private-recovery-source"]
            )
            [grouped] = await _ingest(app, rule, _sample(primary, start))
            assert grouped.mission_id is not None
            unassigned, wrong_unit = await _ingest(
                app,
                rule,
                _sample(late, start - timedelta(minutes=1)),
                _sample(mismatch, start + timedelta(minutes=1), unit="in/s"),
            )
            assert unassigned.alarm_id is not None and unassigned.late
            assert wrong_unit.alarm_id is not None
            if drift:
                # Replay an archive persisted by a writer that allowed same-version drift.
                previous_rule = rule.model_copy(update={"adjacent_gap_seconds": 240})
                async with app.state.session_factory() as session, session.begin():
                    for result in (unassigned, wrong_unit):
                        member = await session.get(AlarmGroupMember, result.alarm_id)
                        assert member is not None and member.group_id is None
                        member.ungrouped_frozen_rule = previous_rule.model_dump(mode="json")
        return database, url, await read_archive(url, cohort, mode)

    _, _, shadow = await archive("shadow", "shadow")
    candidate_file, candidate_url, grouped = await archive("grouped", "grouped")
    for snapshot in (shadow, grouped):
        assert snapshot.receipts[late].group_reason == "late_unassigned"
        assert snapshot.receipts[mismatch].group_reason == "unit_mismatch"
        assert snapshot.receipts[late].group_primary_event_id is None
        assert snapshot.receipts[mismatch].group_primary_event_id is None
    report = compare_archives(
        shadow, grouped, require_same_rule=True, require_same_receipt_order=True
    )
    assert report["frozen_rule_binding"]["status"] == "verified_same_rule"
    assert report["frozen_rule_binding"]["baseline_frozen_rule_count"] == 3
    assert report["frozen_rule_binding"]["candidate_frozen_rule_count"] == 3
    assert report["shifts"][0]["candidate"]["unassigned_late_alarms"] == 1
    for snapshot in (shadow, grouped):
        assert snapshot.receipts[late].frozen_rule == snapshot.receipts[primary].frozen_rule
        assert snapshot.receipts[mismatch].frozen_rule == snapshot.receipts[primary].frozen_rule
        serialized = snapshot.model_dump_json()
        assert "private-recovery-source" not in serialized
        assert PilotSnapshot.model_validate_json(serialized) == snapshot

    _, _, drifted = await archive("drift", "grouped", drift=True)
    assert drifted.receipts[late].frozen_rule is not None
    assert drifted.receipts[late].frozen_rule.version == "test-v1"
    with pytest.raises(ValueError, match="different frozen alarm rules"):
        compare_archives(shadow, drifted, require_same_rule=True)

    def remove_evidence_column() -> None:
        with closing(sqlite3.connect(candidate_file, autocommit=True)) as connection:
            connection.execute("ALTER TABLE alarm_group_members DROP COLUMN ungrouped_frozen_rule")

    await asyncio.to_thread(remove_evidence_column)
    legacy = await read_archive(candidate_url, cohort, "grouped")
    assert legacy.receipts[primary].frozen_rule == grouped.receipts[primary].frozen_rule
    assert legacy.receipts[late].frozen_rule is None
    assert legacy.receipts[mismatch].frozen_rule is None
    unverified = compare_archives(shadow, legacy)
    assert unverified["frozen_rule_binding"]["status"] == "unverified"
    assert unverified["shifts"][0]["candidate"]["raw_alarms"] == 3
    with pytest.raises(ValueError, match="single complete frozen alarm rule"):
        compare_archives(shadow, legacy, require_same_rule=True)


async def test_pilot_reports_same_cohort_and_durable_confirmation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    start = datetime.now(UTC) - timedelta(minutes=20)
    cutoff = start + timedelta(minutes=30)
    event_ids = tuple(f"PILOT-{index}" for index in range(5))
    samples = (
        _sample(event_ids[0], start),
        _sample(event_ids[1], start + timedelta(minutes=1), value=8),
        _sample(event_ids[2], start + timedelta(minutes=2)),
        _sample(event_ids[3], start + timedelta(minutes=11)),
        _sample(event_ids[4], cutoff + timedelta(minutes=45)),
    )
    cohort = Cohort.model_validate(
        {
            "schema_version": 1,
            "turbine_id": "WT-023",
            "source_event_ids": event_ids,
            "as_of": cutoff,
            "shifts": [
                {"name": "first", "start": start, "end": start + timedelta(minutes=2)},
                {"name": "second", "start": start + timedelta(minutes=2), "end": cutoff},
            ],
            "expert_episodes": {
                event_ids[0]: "expert-a",
                event_ids[1]: "expert-b",
                event_ids[2]: "expert-b",
                event_ids[3]: "expert-a",
                event_ids[4]: "no-alarm-quarantine",
            },
        }
    )

    async def archive(
        mode: Mode, *, variant: str | None = None, trusted_recovery: str = "trusted-pilot-source"
    ) -> tuple[str, datetime]:
        database_url = f"sqlite+aiosqlite:///{(tmp_path / f'{variant or mode}.db').as_posix()}"
        app = create_app(
            Settings(
                environment=Environment.TEST,
                database_url=database_url,
                schema_bootstrap=True,
                demo_seed=True,
                agent_mode="deterministic",
                knowledge_graph_backend="memory",
            )
        )

        async def acknowledge(alarm_id: str, revision: int) -> datetime:
            async with app.state.session_factory() as session, session.begin():
                body, replay = await execute_alarm_command(
                    session,
                    alarm_id,
                    AlarmCommandRequest(action="acknowledge", expected_revision=revision),
                    idempotency_key=f"pilot-acknowledge-{revision}-{alarm_id}",
                    subject="raw-operator-identifier-must-stay-private",
                )
                assert body["changed"] and not replay
                return datetime.fromisoformat(body["acknowledged_at"])

        async with app.router.lifespan_context(app):
            rule = (
                await _rule(app, mode=mode, recovery_below=3, recovery_sources=[trusted_recovery])
                if mode != "off"
                else None
            )
            [first] = await _ingest(app, rule, samples[0])
            assert first.alarm_id is not None
            first_ack = await acknowledge(first.alarm_id, 1)
            second, third, fourth, quarantine = await _ingest(app, rule, *samples[1:])
            assert quarantine.disposition == "quarantined"
            assert second.alarm_id and third.alarm_id and fourth.alarm_id
            if mode == "grouped":
                assert await acknowledge(first.alarm_id, 3) >= first_ack
            else:
                await acknowledge(third.alarm_id, 1)
                async with app.state.session_factory() as session, session.begin():
                    session.add_all(
                        [
                            DomainEvent(
                                id=str(uuid4()),
                                event_type="alarm.acknowledged",
                                aggregate_type="alarm",
                                aggregate_id=second.alarm_id,
                                occurred_at=datetime.now(UTC),
                                payload={
                                    "acknowledged_at": (start + timedelta(minutes=3)).isoformat()
                                },
                            ),
                            DomainEvent(
                                id=str(uuid4()),
                                event_type="alarm.acknowledged",
                                aggregate_type="alarm",
                                aggregate_id=fourth.alarm_id,
                                occurred_at=cutoff + timedelta(seconds=1),
                                payload={"acknowledged_at": cutoff.isoformat()},
                            ),
                        ]
                    )
        return database_url, first_ack

    shadow_url, shadow_ack = await archive("shadow")
    grouped_url, grouped_ack = await archive("grouped")
    shadow = await read_archive(shadow_url, cohort, "shadow")
    grouped = await read_archive(grouped_url, cohort, "grouped")
    drift_url, _ = await archive(
        "grouped", variant="grouped-rule-drift", trusted_recovery="different-pilot-source"
    )
    drift = await read_archive(drift_url, cohort, "grouped")
    assert {event_id: receipt.payload_sha256 for event_id, receipt in drift.receipts.items()} == {
        event_id: receipt.payload_sha256 for event_id, receipt in shadow.receipts.items()
    }
    shadow_rule = shadow.receipts[event_ids[0]].frozen_rule
    grouped_rule = grouped.receipts[event_ids[0]].frozen_rule
    drift_rule = drift.receipts[event_ids[0]].frozen_rule
    assert shadow_rule is not None and grouped_rule is not None and drift_rule is not None
    assert shadow_rule == grouped_rule
    assert shadow_rule.version == drift_rule.version == "test-v1"
    assert shadow_rule.unit == drift_rule.unit == "mm/s"
    assert shadow_rule.sha256 != drift_rule.sha256
    with pytest.raises(ValueError, match="different frozen alarm rules"):
        compare_archives(shadow, drift)
    assert shadow.receipts[event_ids[0]].first_acknowledged_at == shadow_ack
    assert grouped.receipts[event_ids[0]].first_acknowledged_at == grouped_ack
    assert "raw-operator-identifier" not in shadow.model_dump_json()
    assert "raw-operator-identifier" not in grouped.model_dump_json()

    report = compare_archives(shadow, grouped, require_same_rule=True)
    binding = report["frozen_rule_binding"]
    assert binding["status"] == "verified_same_rule"
    assert binding["baseline_alarm_count"] == binding["baseline_frozen_rule_count"] == 4
    assert binding["candidate_alarm_count"] == binding["candidate_frozen_rule_count"] == 4
    assert binding["baseline_rules"] == binding["candidate_rules"] == [shadow_rule.model_dump()]
    assert "trusted-pilot-source" not in json.dumps(report)
    assert "trusted-pilot-source" not in shadow.model_dump_json()

    admitted = grouped.receipts[event_ids[1]]
    assert admitted.alarm_id != shadow.receipts[event_ids[1]].alarm_id
    accepted_without_alarm = ReceiptEvidence(
        payload_sha256=admitted.payload_sha256,
        observed_at=admitted.observed_at,
        received_at=admitted.received_at,
        disposition="accepted",
    )
    missing_alarm_candidate = PilotSnapshot(
        cohort=cohort,
        mode="grouped",
        receipts={**grouped.receipts, event_ids[1]: accepted_without_alarm},
    )
    no_alarm_baseline = PilotSnapshot(
        cohort=cohort,
        mode="shadow",
        receipts={**shadow.receipts, event_ids[1]: accepted_without_alarm},
    )
    paired_without_alarm = compare_archives(
        no_alarm_baseline, missing_alarm_candidate, require_same_rule=True
    )
    assert paired_without_alarm["frozen_rule_binding"]["status"] == "verified_same_rule"

    quarantined_candidate = PilotSnapshot(
        cohort=cohort,
        mode="grouped",
        receipts={
            **grouped.receipts,
            event_ids[1]: accepted_without_alarm.model_copy(update={"disposition": "quarantined"}),
        },
    )
    for strict_rule in (False, True):
        with pytest.raises(ValueError, match="receipt dispositions differ"):
            compare_archives(shadow, quarantined_candidate, require_same_rule=strict_rule)
        with pytest.raises(ValueError, match="raw alarm presence differs"):
            compare_archives(shadow, missing_alarm_candidate, require_same_rule=strict_rule)
        with pytest.raises(ValueError, match="raw alarm presence differs"):
            compare_archives(no_alarm_baseline, grouped, require_same_rule=strict_rule)

    historical_bytes = shadow.model_dump_json(exclude={"receipts": {"__all__": {"frozen_rule"}}})
    historical = PilotSnapshot.model_validate_json(historical_bytes)
    off_url, _ = await archive("off")
    off = await read_archive(off_url, cohort, "off")
    for unbound in (historical, off):
        unverified = compare_archives(unbound, grouped)
        assert unverified["frozen_rule_binding"]["status"] == "unverified"
        assert unverified["frozen_rule_binding"]["baseline_frozen_rule_count"] == 0
        assert unverified["shifts"][0]["baseline"]["observed_missions"] == 2
        if unbound.mode == "off":
            assert unverified["baseline_shadow_projected_expert_pair_agreement"] is None
            assert (
                unverified["baseline_observed_expert_pair_agreement"]
                == unverified["baseline_expert_pair_agreement"]
            )
        with pytest.raises(ValueError, match="single complete frozen alarm rule"):
            compare_archives(unbound, grouped, require_same_rule=True)
    first_shift, second_shift = report["shifts"]
    assert report["source_receipt_count"] == 5
    assert report["source_receipts_outside_shifts"] == 1
    assert report["end_of_shift_pending_workload"] is None
    assert first_shift["baseline"]["raw_alarms"] == first_shift["candidate"]["raw_alarms"] == 2
    assert first_shift["baseline"]["observed_new_handling_items"] == 2
    assert first_shift["baseline"]["shadow_projected_new_handling_items"] == 1
    assert first_shift["baseline"]["shadow_projected_new_missions"] == 1
    assert first_shift["candidate"]["observed_new_handling_items"] == 1
    assert first_shift["candidate"]["observed_new_groups"] == 1
    assert first_shift["baseline"]["candidate_rule_duplicate_missions"] == 1
    assert second_shift["baseline"]["candidate_rule_duplicate_mission_rate"] == 0.5
    assert first_shift["candidate"]["candidate_rule_duplicate_mission_rate"] == 0
    assert second_shift["candidate"]["candidate_rule_duplicate_mission_rate"] == 0
    assert first_shift["candidate"]["expert_mission_duplicates"]["duplicate_missions"] == 0
    assert second_shift["candidate"]["expert_mission_duplicates"]["duplicate_missions"] == 1
    assert report["candidate_expert_mission_duplicates"] == {
        "observed_missions": 2,
        "expert_labeled_missions": 2,
        "unlabeled_missions": 0,
        "duplicate_missions": 1,
        "duplicate_mission_rate": 0.5,
        "first_mission_order": "mission_created_at",
    }
    assert report["baseline_expert_mission_duplicates"]["duplicate_missions"] == 2
    partial = cohort.model_copy(update={"expert_episodes": {event_ids[0]: "expert-a"}})
    partial_report = compare_archives(
        shadow.model_copy(update={"cohort": partial}),
        grouped.model_copy(update={"cohort": partial}),
    )
    assert partial_report["candidate_expert_mission_duplicates"]["expert_labeled_missions"] == 1
    assert partial_report["candidate_expert_mission_duplicates"]["unlabeled_missions"] == 1
    no_labels = cohort.model_copy(update={"expert_episodes": {}})
    unscored = compare_archives(
        shadow.model_copy(update={"cohort": no_labels}),
        grouped.model_copy(update={"cohort": no_labels}),
    )
    assert unscored["candidate_expert_mission_duplicates"] is None
    assert unscored["shifts"][0]["candidate"]["expert_mission_duplicates"] is None
    assert unscored["baseline_observed_expert_pair_agreement"] is None
    assert unscored["baseline_shadow_projected_expert_pair_agreement"] is None
    assert first_shift["baseline"]["observed_first_confirmation"] == {
        "observations": 2,
        "confirmed": 1,
        "after_cutoff": 0,
        "missing": 0,
        "invalid": 1,
        "p50_seconds": (shadow_ack - start).total_seconds(),
        "p95_seconds": (shadow_ack - start).total_seconds(),
    }
    assert second_shift["baseline"]["observed_first_confirmation"]["after_cutoff"] == 1
    assert second_shift["candidate"]["observed_first_confirmation"]["missing"] == 1
    assert second_shift["candidate"]["observed_first_confirmation"]["p95_seconds"] is None
    grouped_agreement = {
        "eligible_alarm_members": 4,
        "expert_labeled_alarm_members": 4,
        "expert_labeled_without_alarm": 1,
        "candidate_merged_pairs": 3,
        "expert_same_episode_pairs": 2,
        "false_merge_pairs": 2,
        "missed_merge_pairs": 1,
    }
    assert report["candidate_expert_pair_agreement"] == grouped_agreement
    assert report["baseline_shadow_projected_expert_pair_agreement"] == grouped_agreement
    assert report["baseline_expert_pair_agreement"] == grouped_agreement
    assert report["baseline_observed_expert_pair_agreement"] == {
        **grouped_agreement,
        "candidate_merged_pairs": 0,
        "false_merge_pairs": 0,
        "missed_merge_pairs": 2,
    }

    with pytest.raises(ValueError, match="out-of-scope"):
        await read_archive(grouped_url, cohort, "off")
    with pytest.raises(ValueError, match="complete source cohort"):
        await read_archive(
            grouped_url,
            cohort.model_copy(update={"source_event_ids": ("ABSENT",), "expert_episodes": {}}),
            "grouped",
        )
    # This secondary alarm is in the second shift and its primary is in the first.
    omitted = event_ids[2]
    partial_cohort = cohort.model_copy(
        update={
            "source_event_ids": tuple(event_id for event_id in event_ids if event_id != omitted),
            "expert_episodes": {
                event_id: label
                for event_id, label in cohort.expert_episodes.items()
                if event_id != omitted
            },
        }
    )
    for url, mode in ((shadow_url, "shadow"), (grouped_url, "grouped")):
        with pytest.raises(ValueError, match="omits an alarm group member"):
            await read_archive(url, partial_cohort, mode)
    changed = grouped.model_copy(
        update={
            "receipts": {
                **grouped.receipts,
                event_ids[0]: grouped.receipts[event_ids[0]].model_copy(
                    update={"payload_sha256": "f" * 64}
                ),
            }
        }
    )
    with pytest.raises(ValueError, match="identities differ"):
        compare_archives(shadow, changed)

    baseline_file, candidate_file, receipt = [
        tmp_path / name for name in ("shadow.json", "grouped.json", "report.json")
    ]
    cohort_file = tmp_path / "cohort.json"
    cohort_file.write_text(cohort.model_dump_json(), encoding="utf-8")
    for url, path, projection in (
        (shadow_url, baseline_file, shadow),
        (grouped_url, candidate_file, grouped),
    ):
        monkeypatch.setenv("WINDOPS_ALARM_PILOT_ARCHIVE_URL", url)
        assert (
            await asyncio.to_thread(
                main,
                [
                    "snapshot",
                    "--cohort",
                    str(cohort_file),
                    "--mode",
                    projection.mode,
                    "--out",
                    str(path),
                ],
            )
            == 0
        )
        assert json.loads(path.read_bytes()) == projection.model_dump(mode="json")
    args = [
        "compare",
        "--require-same-rule",
        "--require-same-receipt-order",
        "--baseline",
        str(baseline_file),
        "--candidate",
        str(candidate_file),
        "--out",
        str(receipt),
    ]
    assert main(args) == 0
    assert json.loads(receipt.read_bytes()) == report
    with pytest.raises(SystemExit) as error:
        main(args)
    assert error.value.code == 2
    assert json.loads(receipt.read_bytes()) == report

    workload = tmp_path / "reviewed-pending.json"
    captured_report = tmp_path / "report-with-pending.json"
    snapshot_sha256 = {
        snapshot.mode: hashlib.sha256(
            json.dumps(
                snapshot.model_dump(mode="json"),
                sort_keys=True,
                separators=(",", ":"),
                ensure_ascii=False,
            ).encode("utf-8")
        ).hexdigest()
        for snapshot in (shadow, grouped)
    }
    capture_fields = {
        "schema_version": 2,
        "turbine_id": cohort.turbine_id,
        "source_cohort_sha256": report["source_cohort_sha256"],
        "snapshot_sha256": snapshot_sha256,
        "shifts": [
            {
                "name": shift.name,
                "archive_as_of": shift.end.isoformat(),
                "baseline": {
                    "mode": "shadow",
                    "archive_sha256": "b" * 64,
                    "standalone_alarm_ids": ["original-during-shift", "carried-forward"],
                    "group_ids": [],
                    "shadow_group_ids": ["forecast-1"],
                },
                "candidate": {
                    "mode": "grouped",
                    "archive_sha256": "c" * 64,
                    "standalone_alarm_ids": [],
                    "group_ids": ["observed-group-1"],
                },
            }
            for shift in cohort.shifts
        ],
    }
    different_grouped = PilotSnapshot(
        cohort=cohort,
        mode="grouped",
        receipts={
            **grouped.receipts,
            event_ids[1]: admitted.model_copy(update={"alarm_id": "DIFFERENT-ARCHIVE-ALARM"}),
        },
    )
    different_report = compare_archives(shadow, different_grouped, require_same_rule=True)
    assert different_report["source_cohort_sha256"] == capture_fields["source_cohort_sha256"]
    assert different_report["frozen_rule_binding"] == binding

    legacy_capture = {
        key: value for key, value in capture_fields.items() if key != "snapshot_sha256"
    }
    legacy_capture["schema_version"] = 1
    legacy_data = json.dumps(legacy_capture).encode()
    with pytest.raises(ValueError, match="unbound"):
        compare_archives(
            shadow,
            different_grouped,
            reviewed_workload=(legacy_data, hashlib.sha256(legacy_data).hexdigest()),
            require_same_rule=True,
        )

    assert report["snapshot_sha256"] == snapshot_sha256
    data = json.dumps(capture_fields).encode()
    workload.write_bytes(data)
    checksum = hashlib.sha256(data).hexdigest()
    with pytest.raises(ValueError, match="supplied SHA-256"):
        compare_archives(shadow, grouped, reviewed_workload=(data, "0" * 64))
    with pytest.raises(ValueError, match="paired snapshots"):
        compare_archives(
            shadow,
            different_grouped,
            reviewed_workload=(data, checksum),
            require_same_rule=True,
        )
    assert (
        main(
            [
                *args[:-1],
                str(captured_report),
                "--workload",
                str(workload),
                "--workload-sha256",
                checksum,
            ]
        )
        == 0
    )
    captured = json.loads(captured_report.read_bytes())
    assert captured["end_of_shift_pending_capture_sha256"] == checksum
    assert captured["end_of_shift_pending_workload_status"] == "reviewed_shift_end_capture"
    pending = captured["end_of_shift_pending_workload"]
    assert pending[0]["baseline"]["observed_pending_standalone_alarms"] == 2
    assert pending[0]["baseline"]["shadow_projected_pending_groups"] == 1
    assert pending[0]["candidate"]["observed_pending_groups"] == 1

    async def reject_duplicate(command: list[str], output: Path) -> None:
        capsys.readouterr()
        with pytest.raises(SystemExit) as error:
            await asyncio.to_thread(main, [*command, "--out", str(output)])
        assert error.value.code == 2
        assert "duplicate alarm pilot JSON field" in capsys.readouterr().err
        assert not await asyncio.to_thread(output.exists)

    ambiguous_data = data.replace(
        b'"group_ids": ["observed-group-1"]',
        b'"group_ids": [], "group_ids": ["observed-group-1"]',
        1,
    )
    assert ambiguous_data != data
    ambiguous_workload = tmp_path / "ambiguous-workload.json"
    ambiguous_workload.write_bytes(ambiguous_data)
    await reject_duplicate(
        [
            *args[:-2],
            "--workload",
            str(ambiguous_workload),
            "--workload-sha256",
            hashlib.sha256(ambiguous_data).hexdigest(),
        ],
        tmp_path / "ambiguous-workload-report.json",
    )

    for flag, snapshot in (("--baseline", baseline_file), ("--candidate", candidate_file)):
        raw = snapshot.read_bytes()
        ambiguous_snapshot = snapshot.with_stem(f"ambiguous-{snapshot.stem}")
        duplicate = raw.replace(b'"alarm_id":', b'"alarm_id":"OTHER-ALARM","alarm_id":', 1)
        assert duplicate != raw
        ambiguous_snapshot.write_bytes(duplicate)
        command = args[:-2]
        command[command.index(flag) + 1] = str(ambiguous_snapshot)
        await reject_duplicate(command, tmp_path / f"{ambiguous_snapshot.stem}-report.json")

    ambiguous_cohort = tmp_path / "ambiguous-cohort.json"
    raw = cohort_file.read_bytes()
    duplicate = raw.replace(b'"turbine_id":', b'"turbine_id":"OTHER-TURBINE","turbine_id":', 1)
    assert duplicate != raw
    ambiguous_cohort.write_bytes(duplicate)
    monkeypatch.setenv("WINDOPS_ALARM_PILOT_ARCHIVE_URL", shadow_url)
    await reject_duplicate(
        ["snapshot", "--cohort", str(ambiguous_cohort), "--mode", "shadow"],
        tmp_path / "ambiguous-cohort-snapshot.json",
    )

    capture_fields["shifts"][0]["archive_as_of"] = cutoff.isoformat()
    wrong_time = json.dumps(capture_fields).encode()
    with pytest.raises(ValueError, match="shift-end cutoffs"):
        compare_archives(
            shadow, grouped, reviewed_workload=(wrong_time, hashlib.sha256(wrong_time).hexdigest())
        )


async def test_alarm_pilot_requires_recovery_and_members_seen_by_cutoff(app: FastAPI) -> None:
    source = "pilot-completeness-source"
    rule = await _rule(app, recovery_below=3, recovery_sources=[source])
    observed = datetime.now(UTC) - timedelta(minutes=3)
    primary_sample = _sample("PILOT-COMPLETENESS-PRIMARY", observed)
    member_sample = _sample("PILOT-COMPLETENESS-MEMBER", observed + timedelta(seconds=1))
    recovery_sample = _sample(
        "PILOT-COMPLETENESS-RECOVERY", observed + timedelta(seconds=2), value=2
    )
    unrelated_sample = _sample("PILOT-COMPLETENESS-UNRELATED", observed + timedelta(seconds=3))
    [primary] = await _ingest(app, rule, primary_sample, source_id=source)
    early_cutoff = datetime.now(UTC)
    [member] = await _ingest(app, rule, member_sample, source_id=source)
    no_recovery_cutoff = datetime.now(UTC)
    recovery, unrelated = await _ingest(
        app, rule, recovery_sample, unrelated_sample, source_id=source
    )
    assert primary.mission_id is not None and primary.mission_id == member.mission_id
    assert recovery.alarm_id is None and unrelated.mission_id != primary.mission_id
    cutoff = datetime.now(UTC)
    cohort = Cohort.model_validate(
        {
            "schema_version": 1,
            "turbine_id": "WT-023",
            "source_event_ids": [primary_sample.source_event_id],
            "as_of": early_cutoff,
            "shifts": [{"name": "first", "start": observed, "end": early_cutoff}],
        }
    )
    url = app.state.settings.database_url
    assert set((await read_archive(url, cohort, "grouped")).receipts) == {
        primary_sample.source_event_id
    }

    with pytest.raises(ValueError, match="omits an alarm group member"):
        await read_archive(url, cohort.model_copy(update={"as_of": no_recovery_cutoff}), "grouped")

    with_member = cohort.model_copy(
        update={
            "as_of": no_recovery_cutoff,
            "source_event_ids": (primary_sample.source_event_id, member_sample.source_event_id),
        }
    )
    assert len((await read_archive(url, with_member, "grouped")).receipts) == 2

    with pytest.raises(ValueError, match="omits an alarm group recovery receipt"):
        await read_archive(url, with_member.model_copy(update={"as_of": cutoff}), "grouped")

    complete = with_member.model_copy(
        update={
            "as_of": cutoff,
            "source_event_ids": (*with_member.source_event_ids, recovery_sample.source_event_id),
        }
    )
    snapshot = await read_archive(url, complete, "grouped")
    assert set(snapshot.receipts) == set(complete.source_event_ids)
    assert unrelated_sample.source_event_id not in snapshot.receipts


def test_cohort_rejects_overlaps_and_unknown_expert_labels() -> None:
    common = {
        "schema_version": 1,
        "turbine_id": "WT-023",
        "source_event_ids": ["PILOT-1"],
        "as_of": "2026-11-24T00:00:00Z",
        "shifts": [
            {"name": "first", "start": "2026-11-23T00:00:00Z", "end": "2026-11-23T13:00:00Z"}
        ],
    }
    with pytest.raises(ValueError, match="must not overlap"):
        Cohort.model_validate(
            {
                **common,
                "shifts": [
                    *common["shifts"],
                    {
                        "name": "second",
                        "start": "2026-11-23T12:00:00Z",
                        "end": "2026-11-24T00:00:00Z",
                    },
                ],
            }
        )
    with pytest.raises(ValueError, match="must refer"):
        Cohort.model_validate({**common, "expert_episodes": {"UNKNOWN": "expert-a"}})


@pytest.mark.parametrize("legacy_baseline", [False, True])
def test_duplicate_mission_order_across_shifts_with_late_telemetry(legacy_baseline: bool) -> None:
    boundary = datetime(2026, 12, 2, 10, tzinfo=UTC)
    early, later = "delayed-early", "prompt-later"
    cohort = Cohort.model_validate(
        {
            "schema_version": 1,
            "turbine_id": "WT-023",
            "source_event_ids": (early, later),
            "as_of": boundary + timedelta(hours=1),
            "shifts": [
                {"name": "before", "start": boundary - timedelta(hours=1), "end": boundary},
                {"name": "after", "start": boundary, "end": boundary + timedelta(hours=1)},
            ],
            "expert_episodes": {early: "episode-1", later: "episode-1"},
        }
    )
    rule = FrozenRuleIdentity(version="test-v1", unit="mm/s", sha256="a" * 64)
    delayed = ReceiptEvidence(
        payload_sha256="b" * 64,
        observed_at=boundary - timedelta(minutes=1),
        received_at=boundary + timedelta(minutes=3),
        disposition="accepted",
        alarm_id="DELAYED-ALARM",
        group_primary_event_id=later,
        group_reason="late_within_window",
        frozen_rule=rule,
    )
    prompt = ReceiptEvidence(
        payload_sha256="c" * 64,
        observed_at=boundary + timedelta(minutes=1),
        received_at=boundary + timedelta(minutes=2),
        disposition="accepted",
        alarm_id="PROMPT-ALARM",
        mission_id="FIRST-MISSION",
        mission_created_at=boundary + timedelta(minutes=2, seconds=1),
        group_primary_event_id=later,
        group_reason="new_group",
        frozen_rule=rule,
    )
    second_mission_created_at = (
        None if legacy_baseline else boundary + timedelta(minutes=3, seconds=1)
    )
    baseline = PilotSnapshot(
        cohort=cohort,
        mode="shadow",
        receipts={
            early: delayed.model_copy(
                update={
                    "mission_id": "SECOND-MISSION",
                    "mission_created_at": second_mission_created_at,
                }
            ),
            later: prompt,
        },
    )
    candidate = PilotSnapshot(
        cohort=cohort, mode="grouped", receipts={early: delayed, later: prompt}
    )

    report = compare_archives(baseline, candidate, require_same_rule=True)
    baseline_shifts = [shift["baseline"] for shift in report["shifts"]]
    duplicates = [0, 1] if legacy_baseline else [1, 0]
    order = "source_observed_at" if legacy_baseline else "mission_created_at"
    assert [shift["candidate_rule_duplicate_missions"] for shift in baseline_shifts] == duplicates
    assert [
        shift["candidate_rule_duplicate_mission_rate"] for shift in baseline_shifts
    ] == duplicates
    assert [shift["candidate_rule_first_mission_order"] for shift in baseline_shifts] == [order] * 2
    assert all(
        shift["expert_mission_duplicates"]["first_mission_order"] == order
        for shift in baseline_shifts
    )


def test_confirmation_requires_consistent_receipt_audit_and_cutoff_times() -> None:
    observed = datetime(2026, 11, 24, tzinfo=UTC)
    received = observed + timedelta(seconds=10)
    recorded = observed + timedelta(seconds=20)
    cutoff = observed + timedelta(seconds=30)

    def summary(timestamp: datetime, audited_at: datetime = recorded):
        return _acknowledgement(
            (audited_at, timestamp.isoformat()),
            observed_at=observed,
            received_at=received,
            cutoff=cutoff,
        )

    assert summary(observed + timedelta(seconds=5)) == ("invalid", None, None)
    assert summary(recorded + timedelta(seconds=5)) == ("invalid", None, None)
    assert summary(received) == ("confirmed", received, recorded)
    assert summary(cutoff, cutoff) == ("confirmed", cutoff, cutoff)
    assert summary(cutoff, cutoff + timedelta(seconds=1)) == ("after_cutoff", None, None)
    assert _acknowledgement(
        (cutoff + timedelta(seconds=1), "invalid future audit payload"),
        observed_at=observed,
        received_at=received,
        cutoff=cutoff,
    ) == ("after_cutoff", None, None)
