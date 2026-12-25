import type { WeatherSuitability, WeatherWindow, WorkOrder, WorkOrderStatus } from "../types";
import type { MaintenanceWeatherMatch } from "./contracts";

// Demo intervals are half-open. A hand-off at the exact end of a window is allowed.
export const overlaps = (
  leftStart: string,
  leftEnd: string,
  rightStart: string,
  rightEnd: string,
) => Date.parse(leftStart) < Date.parse(rightEnd) && Date.parse(rightStart) < Date.parse(leftEnd);

export const isClosed = (status: WorkOrderStatus): boolean =>
  status === "completed" || status === "closed";

export const isRemote = (workOrder: WorkOrder): boolean =>
  workOrder.assignedTeam.includes("远程") ||
  workOrder.requiredTools.some((tool) => tool.toUpperCase().includes("SCADA"));

export const estimatedEnd = (workOrder: WorkOrder): string =>
  new Date(
    Date.parse(workOrder.plannedStart) + workOrder.estimatedDurationHours * 3_600_000,
  ).toISOString();

const suitabilityRank: Readonly<Record<WeatherSuitability, number>> = {
  suitable: 3,
  conditional: 2,
  unsafe: 1,
};

export function matchWeather(
  workOrder: WorkOrder,
  endsAt: string,
  weatherWindows: readonly WeatherWindow[],
): MaintenanceWeatherMatch {
  if (isRemote(workOrder)) {
    return {
      id: null,
      state: "not-required",
      coverage: "not-required",
      startsAt: null,
      endsAt: null,
      windSpeedMps: null,
      waveHeightM: null,
      visibilityKm: null,
      reason: "远程诊断任务不需要海上人员转运窗口。",
    };
  }

  const candidates = weatherWindows
    .filter((window) => overlaps(workOrder.plannedStart, endsAt, window.startsAt, window.endsAt))
    .sort(
      (left, right) =>
        suitabilityRank[right.suitability] - suitabilityRank[left.suitability] ||
        left.startsAt.localeCompare(right.startsAt),
    );
  const match = candidates[0];
  if (!match) {
    return {
      id: null,
      state: "unmatched",
      coverage: "none",
      startsAt: null,
      endsAt: null,
      windSpeedMps: null,
      waveHeightM: null,
      visibilityKm: null,
      reason: isClosed(workOrder.status)
        ? "历史执行窗口未保留在当前天气快照中。"
        : "当前天气快照中没有覆盖该计划时段的作业窗口。",
    };
  }

  const fullCoverage =
    Date.parse(match.startsAt) <= Date.parse(workOrder.plannedStart) &&
    Date.parse(match.endsAt) >= Date.parse(endsAt);
  return {
    id: match.id,
    state: match.suitability,
    coverage: fullCoverage ? "full" : "partial",
    startsAt: match.startsAt,
    endsAt: match.endsAt,
    windSpeedMps: match.windSpeedMps,
    waveHeightM: match.waveHeightM,
    visibilityKm: match.visibilityKm,
    reason: fullCoverage ? match.reason : `仅部分覆盖计划时段；${match.reason}`,
  };
}
