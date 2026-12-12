import assert from "node:assert/strict";
import test from "node:test";
import { createFieldReconnectPilot } from "../lib/field-evidence-pilot.ts";

test("reconnect metrics keep fixed outcomes and count each finished observation once", () => {
  let now = 1000;
  const pilot = createFieldReconnectPilot(() => now);
  const finish = pilot.start(800);
  pilot.start(500)("pending");
  pilot.start(600)("blocked");
  pilot.start(700)("storage_error");
  pilot.start(700)("conflict");
  pilot.start(700)("censored");
  assert.equal(pilot.report().inProgress, 1);
  assert.equal(pilot.report().verifiedLatency.p95UpperBoundMs, null);
  finish("verified");
  finish("censored");
  now = 2500;
  pilot.start(1000)("verified");
  pilot.start(2400)("verified");
  const report = pilot.report();
  assert.deepEqual(report.outcomes, {
    verified: 3,
    conflict: 1,
    blocked: 1,
    pending: 1,
    storage_error: 1,
    censored: 1,
  });
  assert.equal(report.attempts, 8);
  assert.equal(report.inProgress, 0);
  assert.equal(report.observedAttempts, 7);
  assert.equal(report.verifiedPerObservedAttempt, 3 / 7);
  assert.equal(report.verifiedLatency.sampleCount, 3);
  assert.equal(report.verifiedLatency.p50UpperBoundMs, 250);
  assert.equal(report.verifiedLatency.p95UpperBoundMs, 2000);
});

test("a slow receipt enters the fixed overflow bucket without an invented elapsed bound", () => {
  const pilot = createFieldReconnectPilot(() => 1_000_000);
  pilot.start(0)("verified");
  const { bucketUpperBoundsMs, bucketCounts, p95UpperBoundMs } = pilot.report().verifiedLatency;
  assert.equal(bucketUpperBoundsMs.at(-1), null);
  assert.equal(bucketCounts.at(-1), 1);
  assert.equal(p95UpperBoundMs, null);
});
