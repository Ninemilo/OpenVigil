"""Project verified WT-023 maintenance inputs into a separate software evaluation."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from windops_backend.models import (
    Alarm,
    AlarmGroup,
    Approval,
    AssetHealthEvent,
    IngestSource,
    Mission,
    Tenant,
    Turbine,
    WindFarm,
    WorkOrder,
)
from windops_backend.operations.report_io import sha256_file, write_new_json
from windops_backend.operations.workflow_eval_contracts import (
    WorkflowCaseInput,
    WorkflowFacts,
    WorkflowInputBundle,
    canonical_sha256,
)
from windops_backend.operations.workflow_eval_inputs import load_input_bundle
from windops_backend.operations.workflow_eval_run_evidence import (
    has_successful_public_review,
    read_run_file,
    verify_run_identity,
)
from windops_backend.schemas import MissionAnalysisProfile
from windops_backend.storage import OutboxEvent
from windops_backend.work_order_templates import default_work_order_plan

if __package__:
    from .business_pilot_evidence import WT023_CASE, WT023_EVAL_DIRECTORY
    from .wt023_joint_source import verify_joint_source
else:
    from business_pilot_evidence import WT023_CASE, WT023_EVAL_DIRECTORY
    from wt023_joint_source import verify_joint_source


async def freeze_wt023_eval_input(
    session: AsyncSession, group: AlarmGroup, *, source_file: Path, input_file: Path
) -> dict[str, Any]:
    telemetry = await verify_joint_source(session, source_file)
    alarm = await session.get_one(Alarm, group.primary_alarm_id)
    mission = (await session.scalars(select(Mission).where(Mission.alarm_id == alarm.id))).one()
    order = (
        await session.scalars(select(WorkOrder).where(WorkOrder.mission_id == mission.id))
    ).one()
    approval = await session.get_one(Approval, order.approval_id)
    dispatch = (
        await session.scalars(
            select(OutboxEvent).where(OutboxEvent.event_type == "mission.analysis.requested")
        )
    ).one()
    opening_health = (
        await session.scalars(
            select(AssetHealthEvent).where(
                AssetHealthEvent.mission_id == mission.id,
                AssetHealthEvent.recorded_at < approval.created_at,
            )
        )
    ).one()
    turbine = await session.get_one(Turbine, group.turbine_id)
    farm = await session.get_one(WindFarm, turbine.wind_farm_id)
    tenant = await session.get_one(Tenant, farm.tenant_id)
    source = await session.get_one(IngestSource, telemetry.source_id)
    if (
        not alarm.source_event_id
        or alarm.turbine_id != turbine.id
        or mission.turbine_id != turbine.id
        or order.turbine_id != turbine.id
        or opening_health.turbine_id != turbine.id
        or approval.mission_id != mission.id
        or approval.action != "approve"
        or mission.status != "completed"
        or order.status != "completed"
        or dispatch.aggregate_type != "mission"
        or dispatch.aggregate_id != mission.id
        or dispatch.status != "succeeded"
    ):
        raise RuntimeError("WT-023 live maintenance rows do not form one settled chain")

    profile = MissionAnalysisProfile.model_validate(mission.public_state["analysis_profile"])
    plan = profile.work_order_plan or default_work_order_plan(
        component=profile.component,
        turbine_id=turbine.id,
        primary_variable=profile.primary_variable,
    )
    # Remove the live trigger's speculation and copy no generated decision, approval or work order.
    profile = profile.model_copy(update={"failure_mode_hint": "", "work_order_plan": plan})
    facts = WorkflowFacts.model_validate(
        {
            "topology": {
                "tenants": [{"id": tenant.id, "name": tenant.name}],
                "wind_farms": [
                    {
                        "id": farm.id,
                        "tenant_id": tenant.id,
                        "name": farm.name,
                        "capacity_mw": farm.capacity_mw,
                    }
                ],
                "turbines": [
                    {
                        "id": turbine.id,
                        "wind_farm_id": farm.id,
                        "model": turbine.model,
                        "status": opening_health.status,
                        "health_score": opening_health.score,
                    }
                ],
            },
            "ingest_sources": [
                {
                    "id": source.id,
                    "display_name": source.display_name,
                    "source_kind": source.source_kind,
                }
            ],
            "receipts": list(telemetry.receipts),
            "samples": list(telemetry.samples),
            "alarm": {
                "id": alarm.id,
                "source_event_id": alarm.source_event_id,
                "code": alarm.code,
                "subsystem": alarm.subsystem,
                "title": alarm.title,
                "severity": alarm.severity,
            },
            "mission_request": {
                "alarm_id": alarm.id,
                "title": mission.title,
                "analysis_profile": profile,
            },
            "caller_scope": {
                "tenant_ids": [tenant.id],
                "wind_farm_ids": [farm.id],
                "turbine_ids": [turbine.id],
                "data_scopes": ["telemetry", "operations", "knowledge"],
            },
        }
    )
    as_of = max(opening_health.recorded_at, *(row.received_at for row in telemetry.receipts))
    if as_of >= approval.created_at:
        raise RuntimeError("WT-023 evaluation source crosses the live approval boundary")
    case = WorkflowCaseInput.model_validate(
        {
            "case_id": WT023_CASE,
            "as_of": as_of,
            "source": {
                "kind": "synthetic_fixture",
                "source_summary": "Synthetic signals verified against real WT-023 ingest receipts.",
                "source_snapshot_sha256": canonical_sha256(facts),
                "source_artifacts": [
                    {
                        "path": source_file.name,
                        "sha256": telemetry.raw_sha256,
                        "size_bytes": telemetry.size_bytes,
                    }
                ],
            },
            "facts": facts,
        }
    )
    bundle = WorkflowInputBundle(
        schema_version="openvigil.workflow-eval-input.v1",
        created_at=as_of,
        provenance="Software-only projection of six verified real WT-023 maintenance receipts.",
        cases=[case],
    )
    await asyncio.to_thread(write_new_json, input_file, bundle.model_dump(mode="json"))
    return {
        "source_sha256": telemetry.raw_sha256,
        "input_sha256": await asyncio.to_thread(sha256_file, input_file),
        "case_sha256": canonical_sha256(case),
        "facts_sha256": case.source.source_snapshot_sha256,
        "verified_receipts": len(telemetry.receipts),
        "primary_alarm_id": alarm.id,
        "primary_source_event_id": alarm.source_event_id,
        "maintenance_mission_id": mission.id,
        "maintenance_work_order_id": order.id,
        "analysis_dispatch_id": dispatch.id,
    }


def verify_wt023_software_run(folder: Path) -> None:
    output = folder / WT023_EVAL_DIRECTORY
    inputs = load_input_bundle(output / "inputs.json")
    run, _ = read_run_file(output / "run.json")
    row = verify_run_identity(inputs, run, expected_mode="software")[WT023_CASE]
    if not has_successful_public_review(row) or row.get("provider_calls") != []:
        raise RuntimeError("WT-023 evaluation did not stop at the isolated human review gate")
