import type { WorkOrder, WorkOrderStatus } from "../types";
import type {
  MaintenancePlan,
  MaintenancePlanConflict,
  MaintenancePlanStatus,
  MaintenanceResourceRef,
  MaintenanceWeatherMatch,
  PlanResources,
} from "./contracts";
import { isClosed, overlaps } from "./schedule.ts";

export function isActivePlan(plan: MaintenancePlan): boolean {
  return plan.status === "ready" || plan.status === "at-risk" || plan.status === "in-progress";
}

export function hasCriticalConflict({ conflicts }: Pick<MaintenancePlan, "conflicts">): boolean {
  return conflicts.some((conflict) => conflict.severity === "critical");
}

function requiresApproval(status: WorkOrderStatus): boolean {
  return status === "draft" || status === "pending-approval";
}

function baseConflicts(
  workOrder: WorkOrder,
  weather: MaintenanceWeatherMatch,
  { crew, vessels, tools, spareParts }: PlanResources,
): MaintenancePlanConflict[] {
  const conflicts: MaintenancePlanConflict[] = [];
  if (requiresApproval(workOrder.status)) {
    conflicts.push({
      code: "APPROVAL_GATE",
      severity: "info",
      message: "人工审批门禁未解除，计划不能进入现场执行。",
    });
  }
  if (workOrder.riskLevel === "critical" || workOrder.riskLevel === "high") {
    conflicts.push({
      code: "HIGH_OPERATIONAL_RISK",
      severity: "warning",
      message: `${workOrder.riskLevel === "critical" ? "严重" : "高"}风险作业需执行作业前安全复核。`,
    });
  }
  if (!isClosed(workOrder.status) && workOrder.status !== "paused") {
    if (weather.state === "conditional") {
      conflicts.push({
        code: "WEATHER_CONDITIONAL",
        severity: "warning",
        message:
          weather.coverage === "partial"
            ? "天气窗口仅部分覆盖计划时段。"
            : "天气条件临界，需滚动复核。",
      });
    } else if (weather.state === "unsafe") {
      conflicts.push({
        code: "WEATHER_UNSAFE",
        severity: "critical",
        message: "天气窗口不满足海上作业限制。",
      });
    } else if (weather.state === "unmatched") {
      conflicts.push({
        code: "WEATHER_UNMATCHED",
        severity: "critical",
        message: "计划尚未匹配可用天气窗口。",
      });
    }
  }
  if (crew.state === "conflict") {
    conflicts.push({
      code: "CREW_CONFLICT",
      severity: "critical",
      message: `${crew.label} 与其他工单存在占用冲突。`,
    });
  } else if (crew.state === "untracked") {
    conflicts.push({
      code: "CREW_UNTRACKED",
      severity: "warning",
      message: `${crew.label} 尚未纳入资源中心可用性台账。`,
    });
  }
  if (vessels.some((item) => item.state === "conflict")) {
    conflicts.push({
      code: "VESSEL_CONFLICT",
      severity: "critical",
      message: "作业船舶未分配或已被其他计划占用。",
    });
  }
  if (tools.some((item) => item.state === "conflict")) {
    conflicts.push({
      code: "TOOL_CONFLICT",
      severity: "critical",
      message: "至少一项专业工具已被其他工单占用。",
    });
  }
  if (tools.some((item) => item.state === "untracked")) {
    conflicts.push({
      code: "TOOL_UNTRACKED",
      severity: "info",
      message: "部分工单工具仅有清单记录，未纳入资源台账。",
    });
  }
  if (spareParts.some((item) => item.state === "conflict")) {
    conflicts.push({
      code: "PART_SHORTAGE",
      severity: "critical",
      message: "至少一项备件库存不足。",
    });
  }
  if (spareParts.some((item) => item.state === "untracked")) {
    conflicts.push({
      code: "PART_UNTRACKED",
      severity: "info",
      message: "部分备件仅有工单快照，未纳入当前库存台账。",
    });
  }
  return conflicts;
}

function weatherScore(weather: MaintenanceWeatherMatch): number {
  if (weather.state === "not-required" || weather.state === "suitable") return 1;
  if (weather.state === "conditional") return weather.coverage === "full" ? 0.72 : 0.55;
  return 0;
}

function readinessFor(
  resources: readonly MaintenanceResourceRef[],
  weather: MaintenanceWeatherMatch,
): number {
  let score = 0;
  for (const resource of resources) {
    if (resource.state !== "conflict") score += resource.state === "untracked" ? 0.65 : 1;
  }
  return Math.round(((score + weatherScore(weather)) / (resources.length + 1)) * 100);
}

function statusFor(
  workOrderStatus: WorkOrderStatus,
  conflicts: readonly MaintenancePlanConflict[],
): MaintenancePlanStatus {
  if (isClosed(workOrderStatus)) return "completed";
  if (workOrderStatus === "in-progress") return "in-progress";
  if (workOrderStatus === "paused") return "paused";
  if (requiresApproval(workOrderStatus)) return "approval-gated";
  return hasCriticalConflict({ conflicts }) ? "at-risk" : "ready";
}

export function assessPlan(
  order: WorkOrder,
  weather: MaintenanceWeatherMatch,
  resources: PlanResources,
): Pick<MaintenancePlan, "status" | "readinessPercent" | "conflicts"> {
  const conflicts = baseConflicts(order, weather, resources);
  const { crew, vessels, tools, spareParts } = resources;
  return {
    status: statusFor(order.status, conflicts),
    readinessPercent: readinessFor([crew, ...vessels, ...tools, ...spareParts], weather),
    conflicts,
  };
}

export function addOverlapConflicts(plans: readonly MaintenancePlan[]): MaintenancePlan[] {
  return plans.map((plan) => {
    if (!isActivePlan(plan)) return plan;
    const overlapping = plans.find(
      (candidate) =>
        candidate.id !== plan.id &&
        isActivePlan(candidate) &&
        overlaps(plan.startsAt, plan.endsAt, candidate.startsAt, candidate.endsAt) &&
        (candidate.crew.id === plan.crew.id ||
          candidate.vessels.some((vessel) => plan.vessels.some((item) => item.id === vessel.id))),
    );
    if (!overlapping || plan.conflicts.some((conflict) => conflict.code === "RESOURCE_OVERLAP")) {
      return plan;
    }
    const conflicts = [
      ...plan.conflicts,
      {
        code: "RESOURCE_OVERLAP" as const,
        severity: "critical" as const,
        message: `与 ${overlapping.workOrderId} 的班组或船舶时段重叠。`,
      },
    ];
    return {
      ...plan,
      status: statusFor(plan.workOrderStatus, conflicts),
      readinessPercent: Math.min(plan.readinessPercent, 62),
      conflicts,
    };
  });
}
