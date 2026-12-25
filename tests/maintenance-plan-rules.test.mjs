import assert from "node:assert/strict";
import test from "node:test";
import {
  createMaintenancePlans,
  featuredWorkOrderId,
  sortMaintenancePlans,
} from "../lib/maintenance-plan-data.ts";
import { addOverlapConflicts, assessPlan } from "../lib/maintenance-plans/assessment.ts";
import { filterMaintenancePlans } from "../lib/maintenance-plans/query.ts";
import { matchPlanResources } from "../lib/maintenance-plans/resources.ts";
import { estimatedEnd, matchWeather } from "../lib/maintenance-plans/schedule.ts";
import { getWorkOrder } from "../lib/operations-data.ts";
import { resourceCenterSnapshot } from "../lib/resource-data.ts";

const order = getWorkOrder(featuredWorkOrderId);
const planned = { ...order, status: "scheduled" };
const featured = createMaintenancePlans({ featuredWorkOrderStatus: "scheduled" }).find(
  (plan) => plan.workOrderId === featuredWorkOrderId,
);

test("workflow overrides apply only to the featured order and never mutate the demo ledger", () => {
  const original = createMaintenancePlans();
  const updated = createMaintenancePlans({
    featuredWorkOrderStatus: "in-progress",
    featuredCompletedTaskIds: order.tasks.slice(0, 2).map((task) => task.id),
  });
  assert.ok(Object.isFrozen(updated));
  const [selected] = filterMaintenancePlans(updated, { query: "  wT-023 ", status: "in-progress" });
  assert.equal(selected.workOrderId, featuredWorkOrderId);
  assert.equal(selected.taskProgressPercent, Math.round(200 / order.tasks.length));
  assert.equal(
    selected.conflicts.some(({ code }) => code === "APPROVAL_GATE"),
    false,
  );
  const otherOrder = (plan) => plan.workOrderId !== featuredWorkOrderId;
  assert.deepEqual(updated.filter(otherOrder), original.filter(otherOrder));
  assert.deepEqual(createMaintenancePlans(), original);
});

test("demo weather excludes touching endpoints and ranks suitability before full coverage", () => {
  const end = estimatedEnd(planned);
  const window = resourceCenterSnapshot.weatherWindows[0];
  const touching = {
    ...window,
    startsAt: end,
    endsAt: new Date(Date.parse(end) + 3600000).toISOString(),
  };
  assert.equal(matchWeather(planned, end, [touching]).state, "unmatched");
  const full = {
    ...window,
    id: "full",
    startsAt: planned.plannedStart,
    endsAt: end,
    suitability: "conditional",
  };
  const partial = {
    ...full,
    id: "partial",
    suitability: "suitable",
    endsAt: new Date(Date.parse(end) - 1000).toISOString(),
  };
  const match = matchWeather(planned, end, [full, partial]);
  assert.equal(match.id, "partial");
  assert.equal(match.coverage, "partial");
  const remote = { ...planned, requiredTools: ["scada"] };
  assert.equal(matchWeather(remote, end, [full]).state, "not-required");
  assert.deepEqual(matchPlanResources(remote, resourceCenterSnapshot).vessels, []);
});

test("resource assignment distinguishes other orders, missing vessels and existing reservations", () => {
  const [part] = order.spareParts;
  const stock = resourceCenterSnapshot.spareParts.find(
    (item) => item.partNumber === part.partNumber,
  );
  const crew = resourceCenterSnapshot.crews.find((item) => item.assignedWorkOrderId === order.id);
  const resources = matchPlanResources(
    { ...planned, assignedTeam: crew.name },
    {
      ...resourceCenterSnapshot,
      crews: [{ ...crew, assignedWorkOrderId: "WO-OTHER" }],
      vessels: [],
      spareParts: [{ ...stock, available: 0, reservedForWorkOrderIds: [order.id] }],
    },
  );
  assert.equal(resources.crew.state, "conflict");
  assert.equal(resources.spareParts[0].state, "reserved");
  const { status, conflicts } = assessPlan(planned, featured.weather, resources);
  assert.equal(status, "at-risk");
  assert.deepEqual(
    conflicts.filter((item) => item.severity === "critical").map((item) => item.code),
    ["CREW_CONFLICT", "VESSEL_CONFLICT"],
  );
});

test("only simultaneous active plans compete for crews or vessels and conflicts are idempotent", () => {
  const next = {
    ...featured,
    id: "PLAN-NEXT",
    workOrderId: "WO-NEXT",
    startsAt: featured.endsAt,
    endsAt: new Date(Date.parse(featured.endsAt) + 3600000).toISOString(),
  };
  const adjacent = [featured, next];
  assert.deepEqual(addOverlapConflicts(adjacent), adjacent);

  const simultaneous = {
    ...next,
    startsAt: featured.startsAt,
    status: "in-progress",
    workOrderStatus: "in-progress",
    readinessPercent: 50,
  };
  const paused = { ...simultaneous, status: "paused", workOrderStatus: "paused" };
  assert.deepEqual(addOverlapConflicts([featured, paused]), [featured, paused]);
  for (const shared of [
    { ...simultaneous, vessels: [] },
    { ...simultaneous, crew: { ...simultaneous.crew, id: "OTHER" } },
  ]) {
    const plans = [featured, shared];
    const before = structuredClone(plans);
    const result = addOverlapConflicts(plans);
    assert.deepEqual(plans, before);
    assert.deepEqual(
      result.map((row) => [row.status, row.readinessPercent]),
      [
        ["at-risk", 62],
        ["in-progress", 50],
      ],
    );
    for (const row of result) assert.equal(row.conflicts.at(-1).code, "RESOURCE_OVERLAP");
    assert.deepEqual(addOverlapConflicts(result), result);
  }
});

test("page team keys are exact and sorting keeps deterministic tie breakers without mutation", () => {
  const a = { ...featured, id: "A", teamKey: "Crew" };
  const b = { ...featured, id: "B", teamKey: "crew" };
  const plans = Object.freeze([b, a]);
  assert.deepEqual(filterMaintenancePlans(plans, { team: "Crew" }), [a]);
  for (const sort of ["start-asc", "risk-desc", "readiness-desc", "deadline-asc"]) {
    assert.deepEqual(sortMaintenancePlans(plans, sort), [a, b]);
  }
});
