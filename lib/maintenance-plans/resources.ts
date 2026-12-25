import type {
  MaintenanceCrew,
  MaintenanceTool,
  ResourceCenterSnapshot,
  ServiceVessel,
  SparePart,
  WorkOrder,
  WorkOrderPart,
} from "../types";
import type { MaintenanceResourceRef, MaintenanceResourceState, PlanResources } from "./contracts";
import { isClosed, isRemote } from "./schedule.ts";

const normalize = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[·\s()（）\-_/]/g, "")
    .replace(/\d+(?:\.\d+)?(?:mw|kg|m)?/g, "");

const commonPrefixLength = (left: string, right: string): number => {
  let index = 0;
  while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
  return index;
};

const fuzzyMatch = (left: string, right: string): boolean => {
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  if (!normalizedLeft || !normalizedRight) return false;
  return (
    normalizedLeft.includes(normalizedRight) ||
    normalizedRight.includes(normalizedLeft) ||
    commonPrefixLength(normalizedLeft, normalizedRight) >= 4 ||
    (normalizedLeft.includes("红外") && normalizedRight.includes("红外")) ||
    (normalizedLeft.includes("内窥镜") && normalizedRight.includes("内窥镜")) ||
    (normalizedLeft.includes("振动") && normalizedRight.includes("振动"))
  );
};

function assignmentState(
  resource: MaintenanceCrew | ServiceVessel | MaintenanceTool,
  workOrderId: string,
): MaintenanceResourceState {
  if (resource.assignedWorkOrderId !== null) {
    return resource.assignedWorkOrderId === workOrderId ? "reserved" : "conflict";
  }
  if (resource.availability === "reserved") return "reserved";
  return resource.availability === "available" ? "available" : "confirmed";
}

function crewCandidate(
  workOrder: WorkOrder,
  maintenanceCrews: readonly MaintenanceCrew[],
): MaintenanceCrew | undefined {
  const direct = maintenanceCrews.find(
    (crew) =>
      crew.assignedWorkOrderId === workOrder.id || fuzzyMatch(crew.name, workOrder.assignedTeam),
  );
  if (direct) return direct;
  return maintenanceCrews.find((crew) =>
    crew.specialties.some(
      (specialty) =>
        fuzzyMatch(specialty, workOrder.assignedTeam) ||
        fuzzyMatch(specialty, workOrder.issue) ||
        fuzzyMatch(specialty, workOrder.description),
    ),
  );
}

function crewResource(
  workOrder: WorkOrder,
  crews: readonly MaintenanceCrew[],
): MaintenanceResourceRef {
  if (isRemote(workOrder)) {
    return {
      id: `TEAM-${normalize(workOrder.assignedTeam).toUpperCase()}`,
      label: workOrder.assignedTeam,
      state: "untracked",
      detail: "远程支持班组来自工单执行记录，不占用海上班组资源。",
    };
  }
  const crew = crewCandidate(workOrder, crews);
  if (!crew) {
    return {
      id: `TEAM-${normalize(workOrder.assignedTeam).toUpperCase()}`,
      label: workOrder.assignedTeam,
      state: "untracked",
      detail: "工单已指定班组，但当前资源台账没有对应实体。",
    };
  }
  const state = assignmentState(crew, workOrder.id);
  return {
    id: crew.id,
    label: crew.name,
    state,
    detail:
      state === "conflict"
        ? `当前关联 ${crew.assignedWorkOrderId}`
        : `${crew.memberCount} 人 · ${crew.currentLocation} · ${crew.specialties.join(" / ")}`,
  };
}

function vesselResources(
  workOrder: WorkOrder,
  serviceVessels: readonly ServiceVessel[],
): readonly MaintenanceResourceRef[] {
  if (isRemote(workOrder) || isClosed(workOrder.status)) return [];
  const vessel =
    serviceVessels.find((item) => item.assignedWorkOrderId === workOrder.id) ??
    serviceVessels.find((item) => item.availability === "available");
  if (!vessel) {
    return [
      {
        id: "VESSEL-UNASSIGNED",
        label: "未分配船舶",
        state: "conflict",
        detail: "海上作业需要人员转运船舶。",
      },
    ];
  }
  const state = assignmentState(vessel, workOrder.id);
  return [
    {
      id: vessel.id,
      label: vessel.name,
      state,
      detail:
        state === "conflict"
          ? `当前关联 ${vessel.assignedWorkOrderId}`
          : `${vessel.vesselType} · 最大浪高 ${vessel.maxWaveHeightM} m · ${vessel.berth}`,
    },
  ];
}

function toolResource(
  workOrder: WorkOrder,
  required: string,
  maintenanceTools: readonly MaintenanceTool[],
): MaintenanceResourceRef {
  const directlyReserved = maintenanceTools.find(
    (tool) => tool.assignedWorkOrderId === workOrder.id && fuzzyMatch(tool.name, required),
  );
  const tool = directlyReserved ?? maintenanceTools.find((item) => fuzzyMatch(item.name, required));
  if (!tool) {
    return {
      id: `TOOL-${normalize(required).toUpperCase()}`,
      label: required,
      state: "untracked",
      detail: "工单工具清单已记录；资源中心无可核对实体。",
    };
  }
  const state = assignmentState(tool, workOrder.id);
  return {
    id: tool.id,
    label: tool.name,
    state,
    detail:
      state === "conflict"
        ? `当前关联 ${tool.assignedWorkOrderId}`
        : `校准有效至 ${tool.calibrationDueAt.slice(0, 10)} · ${tool.location}`,
  };
}

function partResource(
  workOrder: WorkOrder,
  required: WorkOrderPart,
  spareParts: readonly SparePart[],
): MaintenanceResourceRef {
  const part = spareParts.find((item) => item.partNumber === required.partNumber);
  if (!part) {
    const enough = required.available >= required.quantity;
    return {
      id: `PART-${required.partNumber}`,
      label: `${required.name} × ${required.quantity}`,
      state: enough ? "confirmed" : "conflict",
      detail: enough
        ? `工单快照确认可用 ${required.available}`
        : `工单快照仅可用 ${required.available}，需求 ${required.quantity}`,
    };
  }
  const reserved = part.reservedForWorkOrderIds.includes(workOrder.id);
  const enough = reserved || part.available >= required.quantity;
  return {
    id: part.id,
    label: `${part.name} × ${required.quantity} ${part.unit}`,
    state: reserved ? "reserved" : enough ? "available" : "conflict",
    detail: enough
      ? `可用 ${part.available} ${part.unit} · ${part.warehouse}`
      : `仅可用 ${part.available} ${part.unit}，需求 ${required.quantity}`,
  };
}

export function matchPlanResources(
  order: WorkOrder,
  { crews, vessels, tools, spareParts }: ResourceCenterSnapshot,
): PlanResources {
  return {
    crew: crewResource(order, crews),
    vessels: vesselResources(order, vessels),
    spareParts: order.spareParts.map((part) => partResource(order, part, spareParts)),
    tools: order.requiredTools.map((tool) => toolResource(order, tool, tools)),
  };
}
