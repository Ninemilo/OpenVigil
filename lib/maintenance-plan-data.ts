import { canonicalDemoWorkflow } from "./demo-workflow.ts";
import { getTurbine } from "./farm-data.ts";
import { workOrders } from "./operations-data.ts";
import { resourceCenterSnapshot } from "./resource-data.ts";
import type {
  MaintenanceTool,
  ServiceVessel,
  WeatherWindow,
  WorkOrder,
  WorkOrderStatus,
} from "./types";
import { addOverlapConflicts, assessPlan } from "./maintenance-plans/assessment.ts";
import type { MaintenancePlan } from "./maintenance-plans/contracts";
import { sortMaintenancePlans } from "./maintenance-plans/query.ts";
import { matchPlanResources } from "./maintenance-plans/resources.ts";
import { estimatedEnd, matchWeather } from "./maintenance-plans/schedule.ts";

export {
  maintenancePlanRiskLevels,
  maintenancePlanSortModes,
  maintenancePlanStatuses,
  maintenancePlanWindowStates,
  type MaintenancePlan,
  type MaintenancePlanConflict,
  type MaintenancePlanSortMode,
  type MaintenancePlanStatus,
  type MaintenancePlanWindowState,
  type MaintenanceResourceRef,
  type MaintenanceResourceState,
  type MaintenanceWeatherMatch,
} from "./maintenance-plans/contracts.ts";
export { maintenancePlanTeamFacets, sortMaintenancePlans } from "./maintenance-plans/query.ts";

export interface CreateMaintenancePlansOptions {
  readonly featuredWorkOrderStatus?: WorkOrderStatus;
  readonly featuredCompletedTaskIds?: readonly string[];
}

export const featuredWorkOrderId = "WO-20260823-017";
const SNAPSHOT_AT = "2026-08-13T10:30:00+08:00";

export const maintenancePlanMeta = Object.freeze({
  mode: "derived-demo-schedule" as const,
  deterministic: true as const,
  readOnly: true as const,
  snapshotAt: SNAPSHOT_AT,
  notice: "计划由演示工单、资源台账与天气窗口确定性派生；页面不执行真实调度。",
  provenance: ["workOrders", "weatherWindows", "resources", "turbines"] as const,
});

function toPlan(workOrder: WorkOrder, completedTaskIds?: readonly string[]): MaintenancePlan {
  const turbine = getTurbine(workOrder.turbineId);
  const endsAt = estimatedEnd(workOrder);
  const weather = matchWeather(workOrder, endsAt, resourceCenterSnapshot.weatherWindows);
  const resources = matchPlanResources(workOrder, resourceCenterSnapshot);
  const completed =
    completedTaskIds?.length ?? workOrder.tasks.filter((task) => task.completed).length;
  return {
    id: `PLAN-${workOrder.id.slice(3)}`,
    workOrderId: workOrder.id,
    turbineId: workOrder.turbineId,
    turbineHealthScore: turbine?.healthScore ?? 0,
    issue: workOrder.issue,
    description: workOrder.description,
    assignedTeam: workOrder.assignedTeam,
    teamKey: resources.crew.id,
    priority: workOrder.priority,
    risk: workOrder.riskLevel,
    workOrderStatus: workOrder.status,
    startsAt: workOrder.plannedStart,
    endsAt,
    deadline: workOrder.deadline,
    updatedAt: workOrder.updatedAt,
    dayKey: workOrder.plannedStart.slice(0, 10),
    durationHours: workOrder.estimatedDurationHours,
    taskProgressPercent: Math.round((completed / Math.max(1, workOrder.tasks.length)) * 100),
    weather,
    ...resources,
    ...assessPlan(workOrder, weather, resources),
    relatedMissionId: workOrder.relatedMissionId,
    readOnly: true,
    source: "deterministic-demo-fixtures",
  };
}

export function createMaintenancePlans(
  options: CreateMaintenancePlansOptions = {},
): readonly MaintenancePlan[] {
  const plans = workOrders.map((order) => {
    if (order.id !== featuredWorkOrderId) return toPlan(order);
    const status = options.featuredWorkOrderStatus ?? canonicalDemoWorkflow.workOrderStatus;
    return toPlan({ ...order, status }, options.featuredCompletedTaskIds);
  });
  return Object.freeze(sortMaintenancePlans(addOverlapConflicts(plans), "start-asc"));
}

export function findWeatherWindow(id: string | null): WeatherWindow | undefined {
  return id ? resourceCenterSnapshot.weatherWindows.find((window) => window.id === id) : undefined;
}

export function findMaintenanceTool(id: string): MaintenanceTool | undefined {
  return resourceCenterSnapshot.tools.find((tool) => tool.id === id);
}

export function findServiceVessel(id: string): ServiceVessel | undefined {
  return resourceCenterSnapshot.vessels.find((vessel) => vessel.id === id);
}
