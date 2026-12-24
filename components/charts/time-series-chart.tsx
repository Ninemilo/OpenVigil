"use client";

import { useEffect, useRef, useState } from "react";
import { LineChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
} from "echarts/components";
import { color, graphic, init, use as registerECharts } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";

registerECharts([
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  DataZoomComponent,
  CanvasRenderer,
]);

export type TimeSeriesPoint = {
  timestamp: string;
  value: number;
  anomaly?: boolean;
  aiEvent?: boolean;
};

function css(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

// Both ends of a 24-hour series can have the same label. Anchor events by sample index.
function powerMarkers(
  data: TimeSeriesPoint[],
  primary: string,
  surface: string,
  signal: boolean,
  size: "mini" | "small" | "full",
) {
  const mini = size === "mini";
  const anomalySize = signal
    ? Math.min(size === "small" ? 5 : 7, Math.max(3, 500 / data.length))
    : 7;
  const eventSize = size === "small" ? 7 : 9;
  return data.flatMap((point, index) => {
    if (!point.aiEvent && !point.anomaly) return [];
    const coord = [index, point.value];
    const marker = {
      coord,
      name: point.aiEvent ? "AI 事件" : "异常",
      symbolSize: mini ? 3 : point.aiEvent ? eventSize : anomalySize,
      itemStyle: {
        color: point.aiEvent ? primary : "#f43f5e",
        borderColor: surface,
        borderWidth: mini ? 0.5 : signal ? 1 : 1.5,
      },
    };
    return point.aiEvent && !mini
      ? [
          {
            coord,
            symbolSize: eventSize * 2,
            itemStyle: { color: color.modifyAlpha(primary, 0.22) },
          },
          marker,
        ]
      : [marker];
  });
}

function powerReadout(point: TimeSeriesPoint, unit: string, precision: number) {
  const row = document.createElement("div");
  row.className = "power-readout";
  const time = document.createElement("span");
  time.textContent = point.timestamp;
  const value = document.createElement("strong");
  value.textContent = `${point.value.toFixed(precision)} ${unit}`;
  row.appendChild(time);
  row.appendChild(value);
  if (point.aiEvent || point.anomaly) {
    const badge = document.createElement("span");
    badge.className = point.aiEvent ? "power-readout__ai" : "power-readout__anomaly";
    badge.textContent = point.aiEvent ? "AI 事件" : "异常点";
    row.appendChild(badge);
  }
  return row;
}

export function TimeSeriesChart({
  data,
  height = 240,
  unit = "MW",
  precision = 1,
  threshold,
  secondaryData,
  secondaryName,
  primaryName = "当前值",
  compact = false,
  dashboard = false,
  signalColor,
}: {
  data: TimeSeriesPoint[];
  height?: number | string;
  unit?: string;
  precision?: number;
  threshold?: number;
  secondaryData?: TimeSeriesPoint[];
  secondaryName?: string;
  primaryName?: string;
  compact?: boolean;
  dashboard?: boolean;
  signalColor?: string;
}) {
  const elementRef = useRef<HTMLDivElement>(null);
  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    const handleTheme = () => setThemeRevision((value) => value + 1);
    window.addEventListener("openvigil-theme-change", handleTheme);
    return () => window.removeEventListener("openvigil-theme-change", handleTheme);
  }, []);

  useEffect(() => {
    if (!elementRef.current) return;
    const chart = init(elementRef.current);
    const signalSize =
      signalColor && typeof height === "number" && height < 160
        ? height < 120
          ? "mini"
          : "small"
        : "full";
    const miniSignal = signalSize === "mini";
    const smallSignal = signalSize === "small";
    const text = css("--foreground-muted", "#647179");
    const grid = css("--chart-grid", "#e9edef");
    const primary = signalColor ?? css("--chart-line", "#00a4ee");
    const critical = css("--critical", "#c84545");
    const surface = css("--surface", "#fcfdff");
    const info = css("--info", "#3978b9");
    const warning = signalColor ? "#f59e0b" : css("--warning", "#b8790b");
    // Keep the selected signal's alarm line in view even for a quiet sample window.
    type Extent = { min: number; max: number };
    const bounds = ({ min, max }: Extent) => {
      if (signalColor && threshold !== undefined) {
        min = Math.min(min, threshold);
        max = Math.max(max, threshold);
      }
      const padding = (max - min) * 0.16 || 5;
      return { min: min - padding, max: max + padding };
    };

    chart.setOption({
      animationDuration:
        dashboard && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450,
      grid: miniSignal
        ? { left: 16, right: 16, top: 12, bottom: 20 }
        : smallSignal
          ? { left: 19, right: 19, top: 14, bottom: 24 }
          : compact
            ? { left: 4, right: 4, top: 6, bottom: 2, containLabel: false }
            : dashboard
              ? { left: 22, right: 22, top: 20, bottom: 26 }
              : { left: 12, right: 18, top: 36, bottom: 28, containLabel: true },
      legend:
        compact || !secondaryData
          ? undefined
          : {
              data: [primaryName, secondaryName ?? "对比值"],
              right: 10,
              top: 5,
              textStyle: { color: text, fontSize: 12 },
              itemWidth: 12,
              itemHeight: 3,
            },
      tooltip: compact
        ? undefined
        : {
            trigger: "axis",
            backgroundColor: css("--surface", "#fff"),
            borderColor: css("--border", "#dfe4e7"),
            borderWidth: 1,
            padding: 10,
            textStyle: { color: css("--foreground", "#182025"), fontSize: 12 },
            ...(dashboard && {
              confine: true,
              transitionDuration: 0,
              position: (
                [x]: number[],
                _params: unknown,
                _element: unknown,
                _rect: unknown,
                size: { contentSize: number[]; viewSize: number[] },
              ) => [Math.max(4, Math.min(x - 40, size.viewSize[0] - size.contentSize[0] - 4)), 4],
              backgroundColor: color.modifyAlpha(surface, 0.9),
              extraCssText:
                "border-radius:16px;backdrop-filter:blur(16px);box-shadow:var(--shadow-sm)",
              padding: [7, 12],
              formatter: ([sample]: { dataIndex: number }[]) =>
                sample && data[sample.dataIndex]
                  ? powerReadout(data[sample.dataIndex], unit, precision)
                  : "",
            }),
            valueFormatter: (value: unknown) => `${Number(value).toFixed(precision)} ${unit}`,
          },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: data.map((point) => point.timestamp),
        axisLine: { show: !dashboard, lineStyle: { color: grid } },
        axisTick: { show: false },
        axisLabel: compact
          ? { show: false }
          : {
              color: text,
              fontSize: 11,
              margin: 10,
              ...(dashboard && {
                interval: Math.max(0, Math.ceil((data.length - 1) / (miniSignal ? 3 : 6)) - 1),
                hideOverlap: true,
                showMinLabel: true,
                showMaxLabel: true,
              }),
            },
      },
      yAxis: {
        type: "value",
        show: !dashboard,
        scale: true,
        ...(dashboard && {
          min: (extent: Extent) => bounds(extent).min,
          max: (extent: Extent) => bounds(extent).max,
        }),
        splitNumber: compact ? 2 : 4,
        axisLabel: compact
          ? { show: false }
          : { color: text, fontSize: 11, formatter: `{value} ${unit}` },
        splitLine: { lineStyle: { color: grid, type: "dashed" } },
      },
      dataZoom: compact
        ? undefined
        : [
            { type: "inside", start: 0, end: 100 },
            { type: "slider", show: false, start: 0, end: 100 },
          ],
      series: [
        {
          name: primaryName,
          type: "line",
          data: data.map((point) => point.value),
          symbol: dashboard ? "emptyCircle" : "none",
          showSymbol: dashboard && data.length === 1,
          smooth: dashboard ? 0.4 : 0.28,
          smoothMonotone: dashboard && data.length <= 25 ? "x" : undefined,
          lineStyle: { color: primary, width: compact || miniSignal ? 1.5 : dashboard ? 2.5 : 2 },
          areaStyle: {
            color: new graphic.LinearGradient(0, 0, 0, 1, [
              {
                offset: 0,
                color: color.modifyAlpha(primary, compact ? 0.17 : dashboard ? 0.28 : 0.22),
              },
              ...(dashboard ? [{ offset: 0.7, color: color.modifyAlpha(primary, 0.06) }] : []),
              { offset: 1, color: color.modifyAlpha(primary, dashboard ? 0 : 0.01) },
            ]),
          },
          markLine:
            threshold === undefined
              ? undefined
              : {
                  silent: true,
                  symbol: "none",
                  label:
                    compact || miniSignal
                      ? { show: false }
                      : {
                          formatter: smallSignal
                            ? `阈值 ${threshold}`
                            : `阈值 ${threshold} ${unit}`,
                          color: warning,
                          fontSize: 11,
                          position: signalColor && !smallSignal ? "insideStartTop" : "insideEndTop",
                        },
                  lineStyle: { color: warning, type: "dashed", width: 1 },
                  data: [{ yAxis: threshold }],
                },
          markPoint: compact
            ? undefined
            : {
                symbol: "circle",
                silent: dashboard,
                symbolSize: 7,
                label: { show: false },
                data: dashboard
                  ? powerMarkers(data, primary, surface, Boolean(signalColor), signalSize)
                  : [
                      ...data
                        .filter((point) => point.anomaly)
                        .map((point) => ({
                          coord: [point.timestamp, point.value],
                          itemStyle: { color: critical },
                          name: "异常",
                        })),
                      ...data
                        .filter((point) => point.aiEvent)
                        .map((point) => ({
                          coord: [point.timestamp, point.value],
                          itemStyle: { color: info },
                          name: "AI 事件",
                        })),
                    ],
              },
        },
        ...(secondaryData
          ? [
              {
                name: secondaryName ?? "对比值",
                type: "line" as const,
                data: secondaryData.map((point) => point.value),
                symbol: "none",
                smooth: 0.28,
                lineStyle: { color: info, width: 1.5, type: "dashed" as const },
              },
            ]
          : []),
      ],
    });

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(elementRef.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [
    compact,
    dashboard,
    data,
    height,
    primaryName,
    precision,
    secondaryData,
    secondaryName,
    signalColor,
    themeRevision,
    threshold,
    unit,
  ]);

  return (
    <div
      ref={elementRef}
      role="img"
      aria-label={`${primaryName}时间序列图`}
      style={{ height, width: "100%" }}
    />
  );
}
