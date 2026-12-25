"""Maintenance schedule rules and row projection for already-authorized records."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import timedelta
from typing import Any

from windops_backend.models import Resource, Turbine, WeatherWindow, WorkOrder
from windops_backend.services.operational_contracts import _risk

# Filtering and sorting use the same requirements as the displayed plan.
COMPLETED_STATUSES = ("completed", "closed")
IN_PROGRESS_STATUSES = ("in_progress", "in-progress")
READINESS_PENALTY = 20
REQUIRED_RESOURCES = (
    ("crew", "CREW_UNTRACKED"),
    ("vessel", "VESSEL_CONFLICT"),
    ("spare_part", "PART_UNTRACKED"),
    ("tool", "TOOL_UNTRACKED"),
)

type ResourcesByType = Mapping[str, Sequence[Resource]]


def _resource_ref(resource: Resource | None, *, missing_label: str) -> dict[str, Any]:
    if resource is None:
        return {
            "id": f"missing:{missing_label}",
            "label": missing_label,
            "state": "untracked",
            "detail": "No governed reservation exists for this resource type.",
        }
    return {
        "id": resource.id,
        "label": resource.name,
        "state": resource.status,
        "detail": f"Quantity {resource.quantity}; source is the PostgreSQL resource ledger.",
    }


def _weather_summary(match: WeatherWindow | None) -> dict[str, Any]:
    suitable = match is not None and match.suitable
    return {
        "id": match.id if match is not None else None,
        "state": "suitable" if suitable else "unsafe" if match is not None else "unmatched",
        "coverage": "full" if suitable else "none",
        "startsAt": match.starts_at if match is not None else None,
        "endsAt": match.ends_at if match is not None else None,
        "windSpeedMps": match.wind_speed_ms if match is not None else None,
        "waveHeightM": match.wave_height_m if match is not None else None,
        "visibilityKm": match.attributes.get("visibility_km") if match is not None else None,
        "reason": (
            "Governed suitable window selected."
            if suitable
            else "No suitable governed window is available."
        ),
    }


def _conflicts(match: WeatherWindow | None, resources: ResourcesByType) -> list[dict[str, str]]:
    conflicts = []
    if match is None:
        conflicts.append(
            {
                "code": "WEATHER_UNMATCHED",
                "severity": "critical",
                "message": "No governed weather window overlaps the planned execution period.",
            }
        )
    elif not match.suitable:
        conflicts.append(
            {
                "code": "WEATHER_UNSAFE",
                "severity": "critical",
                "message": "The overlapping governed weather window is not suitable.",
            }
        )
    for resource_type, conflict_code in REQUIRED_RESOURCES:
        if not resources.get(resource_type):
            conflicts.append(
                {
                    "code": conflict_code,
                    "severity": "warning",
                    "message": f"No {resource_type} reservation is linked to the work order.",
                }
            )
    return conflicts


def _plan_status(order_status: str, *, has_conflicts: bool) -> str:
    if order_status in COMPLETED_STATUSES:
        return "completed"
    if order_status in IN_PROGRESS_STATUSES:
        return "in-progress"
    return "at-risk" if has_conflicts else "ready"


def maintenance_plan_row(
    work_order: WorkOrder,
    *,
    turbine: Turbine | None,
    weather: WeatherWindow | None,
    resources: ResourcesByType,
    task_counts: tuple[int, int],
) -> dict[str, Any] | None:
    if turbine is None or work_order.planned_start is None:
        return None
    ends_at = work_order.planned_start + timedelta(hours=work_order.estimated_duration_hours)
    task_total, task_completed = task_counts
    conflicts = _conflicts(weather, resources)
    return {
        "id": f"PLAN-{work_order.id}",
        "workOrderId": work_order.id,
        "turbineId": turbine.id,
        "turbineHealthScore": turbine.health_score,
        "issue": work_order.title,
        "description": work_order.selected_action,
        "assignedTeam": work_order.assigned_team,
        "teamKey": work_order.assigned_team,
        "priority": work_order.priority,
        "risk": _risk(work_order.priority, turbine.health_score),
        "workOrderStatus": work_order.status.replace("_", "-"),
        "status": _plan_status(work_order.status, has_conflicts=bool(conflicts)),
        "startsAt": work_order.planned_start,
        "endsAt": ends_at,
        "deadline": work_order.deadline or ends_at,
        "updatedAt": work_order.updated_at,
        "dayKey": work_order.planned_start.date().isoformat(),
        "durationHours": work_order.estimated_duration_hours,
        "taskProgressPercent": round(task_completed / task_total * 100) if task_total else 0,
        "weather": _weather_summary(weather),
        "crew": _resource_ref(next(iter(resources.get("crew", ())), None), missing_label="crew"),
        "vessels": [
            _resource_ref(item, missing_label="vessel") for item in resources.get("vessel", ())
        ],
        "spareParts": [
            _resource_ref(item, missing_label="spare part")
            for item in resources.get("spare_part", ())
        ],
        "tools": [_resource_ref(item, missing_label="tool") for item in resources.get("tool", ())],
        "readinessPercent": max(0, 100 - READINESS_PENALTY * len(conflicts)),
        "conflicts": conflicts,
        "relatedMissionId": work_order.mission_id,
        "readOnly": False,
        "source": "postgresql-governed-schedule",
    }
