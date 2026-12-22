import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createFieldReconnectPilot } from "../lib/field-evidence-pilot.ts";
import { mergeFieldReconnectReports } from "../scripts/merge-field-reconnect-reports.mjs";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../scripts/merge-field-reconnect-reports.mjs", import.meta.url));

function reportFor(samples) {
  let elapsedMs = 0;
  const pilot = createFieldReconnectPilot(() => elapsedMs);
  for (const sample of samples) {
    const finish = pilot.start(0);
    if (typeof sample === "number") {
      elapsedMs = sample;
      finish("verified");
    } else if (sample) finish(sample);
  }
  return pilot.report();
}

test("merges fixed buckets and computes pooled percentiles and observed-attempt rate", () => {
  const first = reportFor([100, "pending", "pending", "censored", null]);
  const second = reportFor([1500, 85_000, 300_001, "conflict", "blocked", "storage_error"]);
  const merged = mergeFieldReconnectReports([first, second]);
  assert.deepEqual(merged.outcomes, {
    verified: 4,
    conflict: 1,
    blocked: 1,
    pending: 2,
    storage_error: 1,
    censored: 1,
  });
  assert.equal(merged.reportCount, 2);
  assert.equal(merged.attempts, 11);
  assert.equal(merged.inProgress, 1);
  assert.equal(merged.observedAttempts, 9);
  assert.equal(merged.verifiedPerObservedAttempt, 4 / 9);
  assert.equal(merged.verifiedLatency.sampleCount, 4);
  assert.equal(merged.verifiedLatency.p50UpperBoundMs, 2000);
  assert.equal(merged.verifiedLatency.p95UpperBoundMs, null);
  assert.equal(merged.verifiedLatency.bucketCounts.at(-1), 1);
  assert.deepEqual(merged, mergeFieldReconnectReports([second, first]));
});

test("keeps an unobserved denominator distinct and rejects incompatible or unreconciled reports", () => {
  const empty = mergeFieldReconnectReports([reportFor(["censored", null])]);
  assert.equal(empty.observedAttempts, 0);
  assert.equal(empty.verifiedPerObservedAttempt, null);
  assert.equal(empty.verifiedLatency.p50UpperBoundMs, null);
  const source = reportFor([100, "blocked"]);
  for (const wrong of [
    { ...source, identity: "private-identifier" },
    { ...source, observation: "manual-replay" },
    { ...source, outcomes: { ...source.outcomes, verified: -1 } },
    { ...source, observedAttempts: 0 },
    { ...source, verifiedPerObservedAttempt: 1 },
    { ...source, verifiedLatency: { ...source.verifiedLatency, bucketUpperBoundsMs: [] } },
    { ...source, verifiedLatency: { ...source.verifiedLatency, sampleCount: 2 } },
    { ...source, verifiedLatency: { ...source.verifiedLatency, p95UpperBoundMs: 500 } },
  ]) {
    assert.throws(() => mergeFieldReconnectReports([wrong]), /Report 1:/);
  }
});

test("rejects overflow when summing otherwise individually valid counts", () => {
  const huge = reportFor([]);
  huge.attempts = Number.MAX_SAFE_INTEGER;
  huge.inProgress = Number.MAX_SAFE_INTEGER;
  assert.throws(() => mergeFieldReconnectReports([huge, reportFor([null])]), /safe integer range/);
  assert.throws(() => mergeFieldReconnectReports([]), /between 1 and 1000/);
});

test("CLI accepts separate equivalent anonymous exports and rejects repeated paths or oversized files", async () => {
  const root = path.resolve(".artifacts");
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, "field-pilot-report-test-"));
  const first = path.join(directory, "first.json");
  const second = path.join(directory, "second.json");
  const oversized = path.join(directory, "large.json");
  const malformed = path.join(directory, "malformed.json");
  const files = [first, second, oversized, malformed];
  const command = (...args) => run(process.execPath, ["--experimental-strip-types", cli, ...args]);
  try {
    const value = reportFor([1200]);
    await Promise.all([
      writeFile(first, JSON.stringify(value)),
      writeFile(second, JSON.stringify(value)),
      writeFile(oversized, Buffer.alloc(65_537, 0x20)),
      writeFile(malformed, JSON.stringify({ ...value, actor: "private-identifier" })),
    ]);
    const { stdout } = await command(first, second);
    assert.deepEqual(JSON.parse(stdout), mergeFieldReconnectReports([value, value]));
    assert.doesNotMatch(stdout, /first\.json|second\.json|private-identifier/);
    for (const [input, message] of [
      [first, /Duplicate input path/],
      [oversized, /no larger than 64 KiB/],
      [malformed, /exact redacted foreground/],
    ]) {
      await assert.rejects(command(first, input), (error) => {
        assert.equal(error.stdout, "");
        assert.match(error.stderr, message);
        assert.doesNotMatch(error.stderr, /private-identifier|malformed\.json|large\.json/);
        return true;
      });
    }
  } finally {
    await Promise.all(files.map((fileName) => rm(fileName, { force: true })));
    await rmdir(directory);
  }
});
