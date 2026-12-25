import assert from "node:assert/strict";
import test from "node:test";
import {
  filterFleetTurbines,
  hasTelemetry,
  positionMapTurbines,
} from "../components/pages/wind-farm-model.ts";

const normal = {
  id: "WT-701",
  status: "running",
  healthScore: 92,
  activeAlarmCount: 0,
  currentMissionId: null,
  coordinatesConfigured: false,
  gridPosition: { column: 0, row: 0 },
};
const warning = {
  ...normal,
  id: "WT-702",
  status: "warning",
  healthScore: 70,
  activeAlarmCount: 2,
  currentMissionId: "MISSION-702",
  coordinatesConfigured: true,
  coordinates: { latitude: 30, longitude: 120 },
};
const filters = {
  searchTerm: "",
  status: "all",
  minimumHealth: "",
  maximumHealth: "",
  alarmOnly: false,
  missionOnly: false,
  geolocatedOnly: false,
};

test("fleet search follows the runtime summary and combines inclusive health and activity filters", () => {
  const fleet = Object.freeze([normal, warning]);
  const select = (changes, production = true) =>
    filterFleetTurbines(fleet, production, { ...filters, ...changes });
  assert.deepEqual(select({}), [normal, warning]);
  assert.deepEqual(select({ searchTerm: "运行稳定" }, false), [normal]);
  assert.deepEqual(select({ searchTerm: "运行稳定" }), []);
  assert.deepEqual(select({ searchTerm: "无活跃" }), [normal]);
  assert.deepEqual(select({ searchTerm: "wt-702" }), [warning]);
  assert.deepEqual(select({ searchTerm: "ai mission" }), [warning]);
  assert.deepEqual(
    select({
      minimumHealth: "70",
      maximumHealth: "70",
      alarmOnly: true,
      missionOnly: true,
      geolocatedOnly: true,
    }),
    [warning],
  );
  assert.deepEqual(select({ maximumHealth: "69" }), []);
  assert.deepEqual(select({ status: "running", alarmOnly: true }), []);
  assert.deepEqual(select({ status: "running", missionOnly: true }), []);
  assert.deepEqual(select({ status: "running", geolocatedOnly: true }), []);
});

test("production map skips unconfigured nodes and handles one coordinate and both axis extremes", () => {
  const northEast = {
    ...warning,
    id: "WT-703",
    coordinates: { latitude: 32, longitude: 123 },
  };
  assert.deepEqual(positionMapTurbines([normal], true), []);
  assert.deepEqual(positionMapTurbines([warning], true), [{ turbine: warning, left: 8, top: 8 }]);
  assert.deepEqual(positionMapTurbines([normal, warning, northEast], true), [
    { turbine: warning, left: 8, top: 92 },
    { turbine: northEast, left: 92, top: 8 },
  ]);
  assert.deepEqual(positionMapTurbines([normal], false), [{ turbine: normal, left: 7, top: 9 }]);
});

test("production views require observed telemetry even when the numeric measurement exists", () => {
  const absent = { ...normal, powerMW: 0 };
  assert.equal(hasTelemetry(absent, false), true);
  assert.equal(hasTelemetry(absent, true), false);
  assert.equal(hasTelemetry({ ...absent, telemetryAvailable: false }, true), false);
  assert.equal(hasTelemetry({ ...absent, telemetryAvailable: true }, true), true);
});
