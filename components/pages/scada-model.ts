import type { RealtimeFrame } from "@/lib/realtime-stream";
import type { ScadaHistoryRange, ScadaHistorySnapshot } from "@/lib/scada-history";
import type { ScadaSeries } from "@/lib/types";

interface LiveScadaValue {
  readonly seriesId: string;
  readonly turbineId: string;
  readonly metric: string;
  readonly value: number;
  readonly quality: "good" | "uncertain" | "bad";
  readonly isAnomaly: boolean;
}

export const fallbackSnapshot = (turbineId: string): ScadaHistorySnapshot => ({
  data: [],
  meta: {
    count: 0,
    pointCount: 0,
    turbineId,
    range: "24H",
    interval: "—",
    startsAt: new Date(0).toISOString(),
    endsAt: new Date(0).toISOString(),
    snapshotAt: new Date(0).toISOString(),
    deterministic: false,
  },
});

export interface ScadaDateWindow {
  readonly from: string;
  readonly to: string;
}

interface DemoWindow {
  readonly from: number;
  readonly to: number;
}

export function buildScadaRequest(
  turbineId: string,
  range: ScadaHistoryRange,
  customWindow: ScadaDateWindow | null,
  demoArchiveAt: string | null,
) {
  const params = new URLSearchParams({ turbineId, range });
  let requestRange = range;
  let demoWindow: DemoWindow | null = null;
  if (customWindow) {
    const from = customWindow.from + "T00:00:00+08:00";
    const to = customWindow.to + "T23:59:59+08:00";
    params.set("from", from);
    params.set("to", to);
    if (demoArchiveAt !== null) {
      // Pick the smallest fixed demo archive covering the requested start.
      demoWindow = { from: Date.parse(from), to: Date.parse(to) };
      const days = (Date.parse(demoArchiveAt) - demoWindow.from) / 86_400_000;
      requestRange = days <= 1 ? "24H" : days <= 7 ? "7D" : "30D";
    } else {
      requestRange = "24H";
    }
    params.set("range", requestRange);
  }
  return { requestRange, demoWindow, endpoint: `/api/scada-history?${params}` };
}

export function selectScadaSeries(
  data: readonly ScadaSeries[],
  turbineId: string,
  demoWindow: DemoWindow | null,
  liveFrame: RealtimeFrame | null,
): ScadaSeries[] {
  const seriesForAsset = data.filter(
    (item) => item.turbineId === turbineId && item.points.length > 0,
  );
  if (demoWindow) {
    const { from, to } = demoWindow;
    return seriesForAsset.flatMap((item) => {
      const points = item.points.filter((point) => {
        const time = Date.parse(point.timestamp);
        return time >= from && time <= to;
      });
      const last = points.at(-1);
      return last ? [{ ...item, points, currentValue: last.value }] : [];
    });
  }
  if (!liveFrame || !Array.isArray(liveFrame.data.values)) return seriesForAsset;
  const values = liveFrame.data.values as readonly LiveScadaValue[];
  const bySeries = new Map(values.map((value) => [value.seriesId, value]));
  return seriesForAsset.map((series) => {
    const update = bySeries.get(series.id);
    if (!update || update.turbineId !== turbineId) return series;
    return {
      ...series,
      currentValue: update.value,
      points: [
        ...series.points.slice(-11),
        {
          timestamp: liveFrame.emittedAt,
          value: update.value,
          quality: update.quality,
          isAnomaly: update.isAnomaly,
          aiEvent: null,
        },
      ],
    };
  });
}

export function goodQualityPercent(series: readonly ScadaSeries[]): number | null {
  let total = 0;
  let good = 0;
  for (const item of series) {
    total += item.points.length;
    for (const point of item.points) {
      if (point.quality === "good") good++;
    }
  }
  return total ? (good / total) * 100 : null;
}

export function signalState(series: ScadaSeries) {
  const warning = series.thresholds.some((threshold) =>
    threshold.direction === "above"
      ? series.currentValue >= threshold.value
      : series.currentValue <= threshold.value,
  );
  return warning ? "warning" : "normal";
}

export function correlation(
  left: ScadaSeries | undefined,
  right: ScadaSeries | undefined,
): number | null {
  if (!left || !right) return null;
  const count = Math.min(left.points.length, right.points.length);
  if (count < 2) return null;
  const leftValues = left.points.slice(-count).map((point) => point.value);
  const rightValues = right.points.slice(-count).map((point) => point.value);
  const leftMean = leftValues.reduce((sum, value) => sum + value, 0) / count;
  const rightMean = rightValues.reduce((sum, value) => sum + value, 0) / count;
  const numerator = leftValues.reduce(
    (sum, value, index) => sum + (value - leftMean) * (rightValues[index] - rightMean),
    0,
  );
  const denominator = Math.sqrt(
    leftValues.reduce((sum, value) => sum + (value - leftMean) ** 2, 0) *
      rightValues.reduce((sum, value) => sum + (value - rightMean) ** 2, 0),
  );
  return denominator === 0 ? null : numerator / denominator;
}
