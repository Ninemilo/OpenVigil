import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api-client";
import {
  createMaintenancePlans,
  featuredWorkOrderId,
  maintenancePlanMeta,
} from "@/lib/maintenance-plan-data";
import type {
  MaintenancePlan,
  MaintenancePlanStatus,
  MaintenancePlanWindowState,
} from "@/lib/maintenance-plans/contracts";
import { filterMaintenancePlans, maintenancePlanTeamFacets } from "@/lib/maintenance-plans/query";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import type { RiskLevel } from "@/lib/types";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";

export const maintenancePlanQueryKey = ["maintenance-plans"] as const;

interface MaintenancePlanResponse {
  readonly data: readonly MaintenancePlan[];
  readonly meta: {
    readonly total: number;
    readonly model: { readonly notice: string };
    readonly facets?: { readonly teams: ReturnType<typeof maintenancePlanTeamFacets> };
  };
}

interface PlanFilters {
  readonly query: string;
  readonly status: "all" | MaintenancePlanStatus;
  readonly risk: "all" | RiskLevel;
  readonly team: string;
  readonly windowState: "all" | MaintenancePlanWindowState;
}

export const defaultPlanFilters: PlanFilters = {
  query: "",
  status: "all",
  risk: "all",
  team: "all",
  windowState: "all",
};

function planCriteria({ query, status, risk, team, windowState }: PlanFilters) {
  return {
    query,
    status: status === "all" ? null : status,
    risk: risk === "all" ? null : risk,
    team: team === "all" ? null : team,
    windowState: windowState === "all" ? null : windowState,
  };
}

function planEndpoint({ query, status, risk, team, windowState }: ReturnType<typeof planCriteria>) {
  const params = new URLSearchParams({ sort: "start-asc", limit: "50" });
  if (query.trim()) params.set("q", query.trim());
  if (status) params.set("status", status);
  if (risk) params.set("risk", risk);
  if (team) params.set("team", team);
  if (windowState) params.set("window", windowState);
  return `/api/maintenance-plans?${params.toString()}`;
}

export function useMaintenancePlans(runtimeMode: OpenVigilRuntimeMode, filters: PlanFilters) {
  const workflow = useDemoWorkflow((state) => (runtimeMode === "demo" ? state : null));
  const status = workflow?.workOrderStatus;
  const completedTaskIds = workflow?.completedTaskIds;
  const demoPlans = useMemo(
    () =>
      runtimeMode === "demo"
        ? createMaintenancePlans({
            featuredWorkOrderStatus: status,
            featuredCompletedTaskIds: completedTaskIds,
          })
        : [],
    [completedTaskIds, runtimeMode, status],
  );

  const criteria = useMemo(() => planCriteria(filters), [filters]);
  const endpoint = useMemo(() => planEndpoint(criteria), [criteria]);
  const planQuery = useQuery({
    queryKey: [...maintenancePlanQueryKey, runtimeMode, endpoint],
    queryFn: ({ signal }) => apiGet<MaintenancePlanResponse>(endpoint, signal),
    initialData: {
      data: demoPlans,
      meta: {
        total: demoPlans.length,
        model: workflow ? maintenancePlanMeta : { notice: "" },
      },
    },
    initialDataUpdatedAt: 0,
    staleTime: 0,
  });

  const visiblePlans = useMemo(() => {
    const rows = planQuery.data.data;
    // Pending demo workflow edits can be newer than the server snapshot.
    const featured = demoPlans.find((plan) => plan.workOrderId === featuredWorkOrderId);
    const plans = featured
      ? rows.map((plan) => (plan.workOrderId === featuredWorkOrderId ? featured : plan))
      : rows;
    return filterMaintenancePlans(plans, criteria);
  }, [criteria, demoPlans, planQuery.data.data]);

  const teamFacets = useMemo(
    () => planQuery.data.meta.facets?.teams ?? maintenancePlanTeamFacets(planQuery.data.data),
    [planQuery.data],
  );

  return {
    planQuery,
    visiblePlans,
    teamFacets,
    hasFilters: Object.values(criteria).some(Boolean),
    sourceLabel: workflow
      ? `${workflow.persistence === "d1" ? "D1 持久化" : "本机内存"} · 修订 ${workflow.serverRevision}`
      : "PostgreSQL 工单 / 资源 / 天气",
  };
}
