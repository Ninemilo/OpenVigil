import type { RiskLevel } from "../types";
import type {
  MaintenancePlan,
  MaintenancePlanSortMode,
  MaintenancePlanStatus,
  MaintenancePlanWindowState,
} from "./contracts";

interface PlanFilters {
  readonly query?: string;
  readonly status?: MaintenancePlanStatus | null;
  readonly risk?: RiskLevel | null;
  readonly team?: string | null;
  readonly windowState?: MaintenancePlanWindowState | null;
}

export function maintenancePlanSearchText(plan: MaintenancePlan): string {
  return `${plan.id} ${plan.workOrderId} ${plan.turbineId} ${plan.issue} ${plan.assignedTeam}`;
}

export function filterMaintenancePlans(
  plans: readonly MaintenancePlan[],
  { query, status, risk, team, windowState }: PlanFilters,
): MaintenancePlan[] {
  const search = query?.trim().toLowerCase();
  return plans.filter(
    (plan) =>
      (!search || maintenancePlanSearchText(plan).toLowerCase().includes(search)) &&
      (!status || plan.status === status) &&
      (!risk || plan.risk === risk) &&
      (team == null || plan.teamKey === team) &&
      (!windowState || plan.weather.state === windowState),
  );
}

const riskRank: Readonly<Record<RiskLevel, number>> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function compareByStart(left: MaintenancePlan, right: MaintenancePlan): number {
  return left.startsAt.localeCompare(right.startsAt) || left.id.localeCompare(right.id);
}

const comparators: Record<
  MaintenancePlanSortMode,
  (a: MaintenancePlan, b: MaintenancePlan) => number
> = {
  "start-asc": compareByStart,
  "risk-desc": (left, right) =>
    riskRank[right.risk] - riskRank[left.risk] || compareByStart(left, right),
  "readiness-desc": (left, right) =>
    right.readinessPercent - left.readinessPercent || compareByStart(left, right),
  "deadline-asc": (left, right) =>
    left.deadline.localeCompare(right.deadline) || left.id.localeCompare(right.id),
};

export function sortMaintenancePlans(
  plans: readonly MaintenancePlan[],
  sort: MaintenancePlanSortMode,
): MaintenancePlan[] {
  return [...plans].sort(comparators[sort]);
}

export function maintenancePlanTeamFacets(
  plans: readonly MaintenancePlan[],
): readonly { value: string; label: string }[] {
  return [...new Map(plans.map((plan) => [plan.teamKey, plan.crew.label] as const)).entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((left, right) => left.label.localeCompare(right.label, "zh-CN"));
}
