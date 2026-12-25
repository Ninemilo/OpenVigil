import { errorResponse, jsonResponse, parseBoundedInteger } from "@/app/api/_shared";
import { productionMaintenancePlansResponse } from "@/lib/production-adapters/operations";
import { getProductionBackendConfig } from "@/lib/production-runtime";
import { readWorkflowForApi } from "@/app/api/_workflow";
import { createMaintenancePlans, maintenancePlanMeta } from "@/lib/maintenance-plan-data";
import {
  maintenancePlanRiskLevels,
  maintenancePlanSortModes,
  maintenancePlanStatuses,
  maintenancePlanWindowStates,
} from "@/lib/maintenance-plans/contracts";
import {
  filterMaintenancePlans,
  maintenancePlanTeamFacets,
  sortMaintenancePlans,
} from "@/lib/maintenance-plans/query";

const allowedParameters = new Set([
  "q",
  "status",
  "risk",
  "team",
  "window",
  "sort",
  "offset",
  "limit",
]);

function isOptionalFilter<T extends string>(
  options: readonly T[],
  value: string | null,
): value is T | "" | null {
  return !value || options.some((option) => option === value);
}

export async function GET(request: Request): Promise<Response> {
  if (getProductionBackendConfig().mode === "production") {
    return productionMaintenancePlansResponse(request);
  }
  const url = new URL(request.url);
  const unknownParameter = [...url.searchParams.keys()].find((key) => !allowedParameters.has(key));
  if (unknownParameter) {
    return errorResponse(
      "INVALID_QUERY_PARAMETER",
      `Unknown maintenance plan query parameter: ${unknownParameter}`,
    );
  }

  const query = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const status = url.searchParams.get("status")?.trim().toLowerCase() ?? null;
  const risk = url.searchParams.get("risk")?.trim().toLowerCase() ?? null;
  const team = url.searchParams.get("team")?.trim() ?? null;
  const windowState = url.searchParams.get("window")?.trim().toLowerCase() ?? null;
  const requestedSort = url.searchParams.get("sort")?.trim().toLowerCase() ?? "start-asc";
  const offset = parseBoundedInteger(url.searchParams.get("offset"), 0, 0, 500);
  const limit = parseBoundedInteger(url.searchParams.get("limit"), 50, 1, 50);

  if (query.length > 100) {
    return errorResponse("INVALID_QUERY", "q must contain at most 100 characters.");
  }
  if (!isOptionalFilter(maintenancePlanStatuses, status)) {
    return errorResponse("INVALID_STATUS", `Unknown maintenance plan status: ${status}`);
  }
  if (!isOptionalFilter(maintenancePlanRiskLevels, risk)) {
    return errorResponse("INVALID_RISK", `Unknown maintenance plan risk: ${risk}`);
  }
  if (!isOptionalFilter(maintenancePlanWindowStates, windowState)) {
    return errorResponse("INVALID_WINDOW", `Unknown weather window state: ${windowState}`);
  }
  const sort = maintenancePlanSortModes.find((mode) => mode === requestedSort);
  if (!sort) {
    return errorResponse("INVALID_SORT", `Unknown maintenance plan sort mode: ${requestedSort}`);
  }
  if (offset === null || limit === null) {
    return errorResponse("INVALID_PAGINATION", "offset must be 0–500 and limit must be 1–50.");
  }

  const workflow = await readWorkflowForApi();
  const plans = createMaintenancePlans({
    featuredWorkOrderStatus: workflow.snapshot.workOrder.status,
    featuredCompletedTaskIds: workflow.snapshot.workOrder.tasks
      .filter((task) => task.completed)
      .map((task) => task.id),
  });
  const teamFacets = maintenancePlanTeamFacets(plans);
  // The demo API accepts mixed-case team IDs but echoes the submitted spelling in meta.
  const normalizedTeam = team?.toLowerCase();
  const teamKey = teamFacets.find((facet) => facet.value.toLowerCase() === normalizedTeam)?.value;
  if (team && !teamKey) {
    return errorResponse("INVALID_TEAM", `Unknown maintenance team: ${team}`);
  }

  const filtered = filterMaintenancePlans(plans, {
    query,
    status: status || null,
    risk: risk || null,
    team: teamKey,
    windowState: windowState || null,
  });
  const sorted = sortMaintenancePlans(filtered, sort);
  const data = sorted.slice(offset, offset + limit);

  return jsonResponse({
    data,
    meta: {
      count: data.length,
      total: plans.length,
      filteredTotal: filtered.length,
      offset,
      limit,
      filters: {
        query: query || null,
        status,
        risk,
        team,
        window: windowState,
      },
      sort,
      model: maintenancePlanMeta,
      facets: {
        statuses: maintenancePlanStatuses,
        risks: maintenancePlanRiskLevels,
        teams: teamFacets,
        windows: maintenancePlanWindowStates,
      },
      snapshotAt: workflow.snapshot.updatedAt,
      workflowPersistence: workflow.persistence,
      workflowRevision: workflow.snapshot.revision,
    },
  });
}
