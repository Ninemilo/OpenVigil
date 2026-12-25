import type { RiskLevel, WorkOrder, WorkOrderStatus } from "../types";

export const maintenancePlanStatuses = [
  "approval-gated",
  "ready",
  "at-risk",
  "in-progress",
  "paused",
  "completed",
] as const;
export type MaintenancePlanStatus = (typeof maintenancePlanStatuses)[number];

export const maintenancePlanWindowStates = [
  "suitable",
  "conditional",
  "unsafe",
  "unmatched",
  "not-required",
] as const;
export type MaintenancePlanWindowState = (typeof maintenancePlanWindowStates)[number];

export const maintenancePlanRiskLevels = ["critical", "high", "medium", "low"] as const;
export const maintenancePlanSortModes = [
  "start-asc",
  "risk-desc",
  "readiness-desc",
  "deadline-asc",
] as const;
export type MaintenancePlanSortMode = (typeof maintenancePlanSortModes)[number];

export type MaintenanceResourceState =
  "confirmed" | "reserved" | "available" | "conflict" | "untracked";

export interface MaintenanceResourceRef {
  readonly id: string;
  readonly label: string;
  readonly state: MaintenanceResourceState;
  readonly detail: string;
}

export interface MaintenanceWeatherMatch {
  readonly id: string | null;
  readonly state: MaintenancePlanWindowState;
  readonly coverage: "full" | "partial" | "none" | "not-required";
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  readonly windSpeedMps: number | null;
  readonly waveHeightM: number | null;
  readonly visibilityKm: number | null;
  readonly reason: string;
}

export interface MaintenancePlanConflict {
  readonly code:
    | "APPROVAL_GATE"
    | "HIGH_OPERATIONAL_RISK"
    | "WEATHER_CONDITIONAL"
    | "WEATHER_UNSAFE"
    | "WEATHER_UNMATCHED"
    | "CREW_CONFLICT"
    | "CREW_UNTRACKED"
    | "VESSEL_CONFLICT"
    | "TOOL_CONFLICT"
    | "TOOL_UNTRACKED"
    | "PART_SHORTAGE"
    | "PART_UNTRACKED"
    | "RESOURCE_OVERLAP";
  readonly severity: "critical" | "warning" | "info";
  readonly message: string;
}

export interface MaintenancePlan {
  readonly id: string;
  readonly workOrderId: string;
  readonly turbineId: string;
  readonly turbineHealthScore: number;
  readonly issue: string;
  readonly description: string;
  readonly assignedTeam: string;
  readonly teamKey: string;
  readonly priority: WorkOrder["priority"];
  readonly risk: RiskLevel;
  readonly workOrderStatus: WorkOrderStatus;
  readonly status: MaintenancePlanStatus;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly deadline: string;
  readonly updatedAt: string;
  readonly dayKey: string;
  readonly durationHours: number;
  readonly taskProgressPercent: number;
  readonly weather: MaintenanceWeatherMatch;
  readonly crew: MaintenanceResourceRef;
  readonly vessels: readonly MaintenanceResourceRef[];
  readonly spareParts: readonly MaintenanceResourceRef[];
  readonly tools: readonly MaintenanceResourceRef[];
  readonly readinessPercent: number;
  readonly conflicts: readonly MaintenancePlanConflict[];
  readonly relatedMissionId: string | null;
  readonly readOnly: boolean;
  readonly source: "deterministic-demo-fixtures" | "postgresql-governed-schedule";
}

export type PlanResources = Pick<MaintenancePlan, "crew" | "vessels" | "tools" | "spareParts">;
