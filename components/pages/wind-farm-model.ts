import type { StatusTone } from "@/components/data-display/status-badge";
import type { TurbineStatus, WindTurbine } from "@/lib/types";

export type FleetTurbine = WindTurbine & {
  readonly updatedAt?: string;
  readonly telemetryObservedAt?: string | null;
  readonly telemetryAvailable?: boolean;
  readonly availabilityAvailable?: boolean;
  readonly coordinatesConfigured?: boolean;
  readonly lastMaintenanceRecorded?: boolean;
  readonly nextInspectionRecorded?: boolean;
};

export const statusMeta: Record<TurbineStatus, { label: string; tone: StatusTone }> = {
  running: { label: "运行", tone: "success" },
  warning: { label: "预警", tone: "warning" },
  critical: { label: "故障", tone: "critical" },
  maintenance: { label: "维护", tone: "info" },
  offline: { label: "离线", tone: "offline" },
  "communication-lost": { label: "通信中断", tone: "offline" },
};

export function healthTone(score: number) {
  return score >= 90 ? "success" : score >= 75 ? "warning" : "critical";
}

export function turbineSummary(turbine: FleetTurbine, production: boolean) {
  if (turbine.currentMissionId) return "AI Mission 进行中";
  if (production) return "无活跃 Mission";
  return turbine.status === "running" ? "运行稳定" : statusMeta[turbine.status].label;
}

export function hasTelemetry(turbine: FleetTurbine, isProduction: boolean): boolean {
  return !isProduction || Boolean(turbine.telemetryAvailable);
}

interface FleetFilters {
  readonly searchTerm: string;
  readonly status: TurbineStatus | "all";
  readonly minimumHealth: string;
  readonly maximumHealth: string;
  readonly alarmOnly: boolean;
  readonly missionOnly: boolean;
  readonly geolocatedOnly: boolean;
}

export function filterFleetTurbines(
  displayTurbines: readonly FleetTurbine[],
  isProduction: boolean,
  {
    searchTerm,
    status,
    minimumHealth,
    maximumHealth,
    alarmOnly,
    missionOnly,
    geolocatedOnly,
  }: FleetFilters,
) {
  return displayTurbines.filter((turbine) => {
    const matchesQuery =
      turbine.id.toLowerCase().includes(searchTerm) ||
      turbineSummary(turbine, isProduction).toLowerCase().includes(searchTerm);
    const matchesStatus = status === "all" || turbine.status === status;
    const matchesHealth =
      turbine.healthScore >= Number(minimumHealth || 0) &&
      turbine.healthScore <= Number(maximumHealth || 100);
    const matchesAlarm = !alarmOnly || turbine.activeAlarmCount > 0;
    const matchesMission = !missionOnly || Boolean(turbine.currentMissionId);
    const matchesGeo = !geolocatedOnly || turbine.coordinatesConfigured === true;
    return (
      matchesQuery && matchesStatus && matchesHealth && matchesAlarm && matchesMission && matchesGeo
    );
  });
}

export interface PositionedTurbine {
  readonly turbine: FleetTurbine;
  readonly left: number;
  readonly top: number;
}

export function positionMapTurbines(
  filtered: readonly FleetTurbine[],
  isProduction: boolean,
): readonly PositionedTurbine[] {
  const candidates = isProduction
    ? filtered.filter((turbine) => turbine.coordinatesConfigured)
    : filtered;
  if (!isProduction) {
    return candidates.map((turbine) => ({
      turbine,
      left: 7 + turbine.gridPosition.column * 10.7,
      top: 9 + turbine.gridPosition.row * 10.3,
    }));
  }
  const latitudes = candidates.map((turbine) => turbine.coordinates.latitude);
  const longitudes = candidates.map((turbine) => turbine.coordinates.longitude);
  const minimumLatitude = Math.min(...latitudes);
  const maximumLatitude = Math.max(...latitudes);
  const minimumLongitude = Math.min(...longitudes);
  const maximumLongitude = Math.max(...longitudes);
  const latitudeSpan = maximumLatitude - minimumLatitude || 1;
  const longitudeSpan = maximumLongitude - minimumLongitude || 1;
  return candidates.map((turbine) => ({
    turbine,
    left: 8 + ((turbine.coordinates.longitude - minimumLongitude) / longitudeSpan) * 84,
    top: 8 + ((maximumLatitude - turbine.coordinates.latitude) / latitudeSpan) * 84,
  }));
}
