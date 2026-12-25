import assert from "node:assert/strict";
import test from "node:test";
import { scadaSeries } from "../lib/telemetry-data.ts";
import {
  buildScadaRequest,
  correlation,
  goodQualityPercent,
  selectScadaSeries,
  signalState,
} from "../components/pages/scada-model.ts";

test("SCADA dates select the shortest demo archive and leave production aggregation to the API", () => {
  const archiveAt = "2026-08-13T00:00:00+08:00";
  for (const [day, range] of [
    ["12", "24H"],
    ["06", "7D"],
    ["05", "30D"],
  ]) {
    const dates = { from: "2026-08-" + day, to: "2026-08-13" };
    const demo = buildScadaRequest("WT-023", "LIVE", dates, archiveAt);
    const production = buildScadaRequest("WT-023", "LIVE", dates, null);
    assert.equal(demo.requestRange, range);
    assert.equal(production.requestRange, "24H");
    assert.equal(production.demoWindow, null);
    for (const request of [demo, production]) {
      const { searchParams } = new URL(request.endpoint, "https://local.invalid");
      assert.equal(searchParams.get("turbineId"), "WT-023");
      assert.equal(searchParams.get("range"), request.requestRange);
      assert.equal(searchParams.get("from"), dates.from + "T00:00:00+08:00");
      assert.equal(searchParams.get("to"), dates.to + "T23:59:59+08:00");
    }
  }
  assert.equal(
    buildScadaRequest("WT-023", "6H", null, archiveAt).endpoint,
    "/api/scada-history?turbineId=WT-023&range=6H",
  );
});

test("SCADA uses inclusive historical endpoints and applies live updates only to matching assets", () => {
  const [source] = scadaSeries;
  const original = structuredClone(source);
  const foreign = { ...source, turbineId: "WT-999" };
  const data = [source, foreign, { ...source, id: "empty", points: [] }];
  const [start, end] = source.points.slice(1, 3);
  const window = { from: Date.parse(start.timestamp), to: Date.parse(end.timestamp) };
  const update = {
    seriesId: source.id,
    turbineId: source.turbineId,
    value: 123,
    quality: "uncertain",
    isAnomaly: true,
  };
  const frame = { emittedAt: "2026-08-13T03:00:00Z", data: { values: [update] } };
  assert.deepEqual(selectScadaSeries(data, source.turbineId, window, frame), [
    { ...source, points: [start, end], currentValue: end.value },
  ]);
  assert.deepEqual(selectScadaSeries(data, foreign.turbineId, null, frame), [foreign]);
  const [live] = selectScadaSeries(data, source.turbineId, null, frame);
  assert.equal(live.currentValue, update.value);
  assert.deepEqual(live.points.slice(0, -1), source.points.slice(-11));
  assert.deepEqual(live.points.at(-1), {
    timestamp: frame.emittedAt,
    value: update.value,
    quality: update.quality,
    isAnomaly: true,
    aiEvent: null,
  });
  assert.deepEqual(source, original);
});

test("SCADA quality is weighted by point count, with no estimate for empty series", () => {
  const good = { quality: "good" };
  const bad = { quality: "bad" };
  const uncertain = { quality: "uncertain" };
  assert.equal(goodQualityPercent([]), null);
  assert.equal(goodQualityPercent([{ points: [] }]), null);
  assert.equal(goodQualityPercent([{ points: [good] }, { points: [good, bad, uncertain] }]), 50);
});

test("SCADA warns at threshold equality and omits undefined correlation", () => {
  for (const direction of ["above", "below"]) {
    assert.equal(
      signalState({ currentValue: 7, thresholds: [{ direction, value: 7 }] }),
      "warning",
    );
  }
  const series = (...values) => ({ points: values.map((value) => ({ value })) });
  assert.equal(correlation(series(1, 1), series(3, 4)), null);
  assert.equal(correlation(series(4), series(4)), null);
  assert.equal(correlation(series(9, 2, 3), series(2, 1)), -1);
});
