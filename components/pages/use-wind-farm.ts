import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { agents } from "@/lib/agent-data";
import { apiGet } from "@/lib/api-client";
import {
  FEATURED_TURBINE_ID,
  deriveWorkflowKpis,
  overlayClientAgents,
  overlayClientAlarms,
  overlayClientMissions,
  overlayClientTurbines,
} from "@/lib/client-workflow-overlays";
import { turbines, windFarm } from "@/lib/farm-data";
import { alarms, missions } from "@/lib/operations-data";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";
import type { FleetTurbine } from "./wind-farm-model";

type FleetResponse = {
  readonly data: readonly FleetTurbine[];
  readonly meta: {
    readonly snapshotAt: string;
    readonly farms: readonly {
      readonly id: string;
      readonly name: string;
      readonly capacityMW: number;
    }[];
    readonly fleet: {
      readonly currentPowerMW: number;
      readonly averageHealthScore: number;
      readonly activeAlarmCount: number;
      readonly activeMissionCount: number;
      readonly averageAvailabilityPercent: number | null;
      readonly telemetryAssetCount: number;
    };
  };
};

export function useWindFarm(isProduction: boolean) {
  const workflow = useDemoWorkflow();
  const fleetQuery = useQuery({
    queryKey: ["production-fleet"],
    queryFn: ({ signal }) => apiGet<FleetResponse>("/api/turbines", signal),
    enabled: isProduction,
    retry: false,
  });
  const displayTurbines = useMemo<readonly FleetTurbine[]>(
    () =>
      isProduction ? [...(fleetQuery.data?.data ?? [])] : overlayClientTurbines(turbines, workflow),
    [fleetQuery.data?.data, isProduction, workflow],
  );
  const displayAlarms = useMemo(
    () => (isProduction ? [] : overlayClientAlarms(alarms, workflow)),
    [isProduction, workflow],
  );
  const displayMissions = useMemo(
    () => (isProduction ? [] : overlayClientMissions(missions, workflow)),
    [isProduction, workflow],
  );
  const displayAgents = useMemo(
    () => (isProduction ? [] : overlayClientAgents(agents, workflow)),
    [isProduction, workflow],
  );
  const workflowKpis = useMemo(() => {
    if (isProduction && fleetQuery.data) {
      return {
        averageHealth: fleetQuery.data.meta.fleet.averageHealthScore,
        activeAlarmCount: fleetQuery.data.meta.fleet.activeAlarmCount,
        activeMissionCount: fleetQuery.data.meta.fleet.activeMissionCount,
        activeAgentCount: 0,
        onlineAgentCount: 0,
      };
    }
    return deriveWorkflowKpis(displayTurbines, displayAlarms, displayMissions, displayAgents);
  }, [
    displayAgents,
    displayAlarms,
    displayMissions,
    displayTurbines,
    fleetQuery.data,
    isProduction,
  ]);
  const productionFarm = fleetQuery.data?.meta.farms[0];
  const farmName = isProduction ? productionFarm?.name || "生产风场" : windFarm.name;
  const farmCode = isProduction ? productionFarm?.id || "未配置" : windFarm.code;
  const farmCapacityMW = isProduction ? productionFarm?.capacityMW : windFarm.totalCapacityMW;
  const turbineCount = displayTurbines.length;
  const productionFleet = fleetQuery.data?.meta.fleet;

  if (isProduction && !fleetQuery.data) {
    return { fleetQuery, displayTurbines, overview: null };
  }

  const focusAsset = displayTurbines.find((item) => item.id === FEATURED_TURBINE_ID);
  const operating = displayTurbines.filter(
    (item) => !["maintenance", "offline", "communication-lost"].includes(item.status),
  ).length;
  const availability = isProduction ? productionFleet?.averageAvailabilityPercent : 96.8;
  const power = isProduction
    ? productionFleet?.telemetryAssetCount
      ? productionFleet.currentPowerMW
      : null
    : windFarm.currentPowerMW;
  const summary = [
    { label: "当前功率", value: power?.toFixed(1) ?? "—", unit: "MW" },
    {
      label: "今日发电",
      value: isProduction ? "未接入" : windFarm.todayGenerationGWh.toFixed(2),
      unit: isProduction ? "" : "GWh",
    },
    { label: "并网机组", value: `${operating} / ${turbineCount}`, unit: "台" },
    {
      label: "平均健康度",
      value: turbineCount ? workflowKpis.averageHealth.toFixed(1) : "—",
      unit: "%",
    },
    { label: "活跃告警", value: workflowKpis.activeAlarmCount, unit: "条", tone: "critical-text" },
    { label: "AI Mission", value: workflowKpis.activeMissionCount, unit: "项", tone: "info-text" },
  ];

  return {
    fleetQuery,
    displayTurbines,
    overview: {
      farmName,
      farmCode,
      farmCapacityMW,
      turbineCount,
      telemetryAssetCount: productionFleet?.telemetryAssetCount ?? 0,
      focusAsset,
      availability,
      summary,
    },
  };
}
