import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createFieldReconnectPilot } from "../lib/field-evidence-pilot.ts";

const reportTemplate = createFieldReconnectPilot().report();
const bounds = reportTemplate.verifiedLatency.bucketUpperBoundsMs;
const outcomeNames = Object.keys(reportTemplate.outcomes);
const maxReportBytes = 64 * 1024;
const maxReports = 1000;

function exactKeys(value, expected) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === expected.length &&
    expected.every((key) => Object.hasOwn(value, key))
  );
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function addCounts(left, right) {
  const sum = left + right;
  if (!isCount(sum)) throw new Error("Report counts exceed the safe integer range.");
  return sum;
}

function percentileUpperBound(bucketCounts, count, percentile) {
  if (!count) return null;
  let rank = Number((BigInt(count) * BigInt(percentile) + 99n) / 100n);
  for (const [index, bucket] of bucketCounts.entries()) {
    rank -= bucket;
    if (rank <= 0) return bounds[index];
  }
  throw new Error("Latency histogram does not contain its declared samples.");
}

function validateReport(report, position) {
  const invalid = (reason) => new Error(`Report ${position}: ${reason}`);
  if (
    !exactKeys(report, Object.keys(reportTemplate)) ||
    report.schema !== reportTemplate.schema ||
    report.observation !== reportTemplate.observation ||
    !exactKeys(report.outcomes, outcomeNames) ||
    !exactKeys(report.verifiedLatency, Object.keys(reportTemplate.verifiedLatency))
  ) {
    throw invalid("Expected the exact redacted foreground reconnect report schema.");
  }
  const latency = report.verifiedLatency;
  const counts = [
    report.attempts,
    report.inProgress,
    report.observedAttempts,
    ...Object.values(report.outcomes),
  ];
  if (
    !counts.every(isCount) ||
    !Array.isArray(latency.bucketUpperBoundsMs) ||
    latency.bucketUpperBoundsMs.length !== bounds.length ||
    !bounds.every((bound, index) => latency.bucketUpperBoundsMs[index] === bound) ||
    !Array.isArray(latency.bucketCounts) ||
    latency.bucketCounts.length !== bounds.length ||
    !latency.bucketCounts.every(isCount)
  ) {
    throw invalid("Expected nonnegative integer counts and the registered latency buckets.");
  }
  const finished = Object.values(report.outcomes).reduce(addCounts, 0);
  const observed = finished - report.outcomes.censored;
  const verified = report.outcomes.verified;
  if (
    report.attempts !== addCounts(finished, report.inProgress) ||
    report.observedAttempts !== observed ||
    report.verifiedPerObservedAttempt !== (observed ? verified / observed : null) ||
    latency.sampleCount !== verified ||
    latency.bucketCounts.reduce(addCounts, 0) !== verified ||
    latency.p50UpperBoundMs !== percentileUpperBound(latency.bucketCounts, verified, 50) ||
    latency.p95UpperBoundMs !== percentileUpperBound(latency.bucketCounts, verified, 95)
  ) {
    throw invalid("Counts, rate, or percentile bounds do not reconcile.");
  }
}

export function mergeFieldReconnectReports(reports) {
  if (!reports.length || reports.length > maxReports) {
    throw new Error(`Supply between 1 and ${maxReports} independent final reports.`);
  }
  const outcomes = { ...reportTemplate.outcomes };
  const bucketCounts = Array(bounds.length).fill(0);
  let attempts = 0;
  let observedAttempts = 0;
  let inProgress = 0;
  for (const [index, report] of reports.entries()) {
    validateReport(report, index + 1);
    attempts = addCounts(attempts, report.attempts);
    observedAttempts = addCounts(observedAttempts, report.observedAttempts);
    inProgress = addCounts(inProgress, report.inProgress);
    for (const outcome of outcomeNames) {
      outcomes[outcome] = addCounts(outcomes[outcome], report.outcomes[outcome]);
    }
    for (const [bucket, count] of report.verifiedLatency.bucketCounts.entries()) {
      bucketCounts[bucket] = addCounts(bucketCounts[bucket], count);
    }
  }
  const verified = outcomes.verified;
  return {
    schema: "openvigil-field-reconnect-aggregate.v1",
    observation: reportTemplate.observation,
    reportCount: reports.length,
    attempts,
    inProgress,
    outcomes,
    observedAttempts,
    verifiedPerObservedAttempt: observedAttempts ? verified / observedAttempts : null,
    verifiedLatency: {
      sampleCount: verified,
      bucketUpperBoundsMs: [...bounds],
      bucketCounts,
      p50UpperBoundMs: percentileUpperBound(bucketCounts, verified, 50),
      p95UpperBoundMs: percentileUpperBound(bucketCounts, verified, 95),
    },
  };
}

async function readReport(fileName) {
  const file = await open(fileName, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const information = await file.stat();
    if (!information.isFile() || information.size > maxReportBytes) {
      throw new Error("Expected a regular file no larger than 64 KiB.");
    }
    const buffer = Buffer.alloc(maxReportBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > maxReportBytes) throw new Error("Expected a file no larger than 64 KiB.");
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)));
  } finally {
    await file.close();
  }
}

export async function mergeFieldReconnectFiles(files) {
  if (!files.length || files.length > maxReports) {
    throw new Error(`Supply between 1 and ${maxReports} independent final reports.`);
  }
  const seen = new Set();
  const reports = [];
  for (const [index, fileName] of files.entries()) {
    const unreadable = (cause) =>
      new Error(
        `Report ${index + 1}: Expected readable UTF-8 JSON in a regular file no larger than 64 KiB.`,
        { cause },
      );
    const resolved = await realpath(fileName).catch((error) => {
      throw unreadable(error);
    });
    if (seen.has(resolved)) {
      throw new Error(`Report ${index + 1}: Duplicate input path.`);
    }
    const report = await readReport(resolved).catch((error) => {
      throw unreadable(error);
    });
    seen.add(resolved);
    validateReport(report, index + 1);
    reports.push(report);
  }
  return mergeFieldReconnectReports(reports);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(
      "Usage: node --experimental-strip-types scripts/merge-field-reconnect-reports.mjs <report.json> [report.json ...]\n",
    );
  } else {
    try {
      process.stdout.write(`${JSON.stringify(await mergeFieldReconnectFiles(args), null, 2)}\n`);
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
