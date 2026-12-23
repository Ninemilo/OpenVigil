"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Download,
  List,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/data-display/status-badge";
import { TimeSeriesChart, type TimeSeriesPoint } from "@/components/charts/time-series-chart";
import { getTurbine, turbine023, windFarm } from "@/lib/farm-data";
import { apiGet } from "@/lib/api-client";
import {
  getScadaHistory,
  SCADA_HISTORY_RANGES,
  type ScadaHistoryRange,
  type ScadaHistorySnapshot,
} from "@/lib/scada-history";
import type { ScadaSeries } from "@/lib/types";
import { useRealtimeChannel } from "@/lib/use-realtime-channel";
import { useProductionEvents } from "@/lib/use-production-events";
import { cn } from "@/lib/utils";
import { localizedMetricLabel } from "@/lib/ui-localization";

interface LiveScadaValue {
  readonly seriesId: string;
  readonly turbineId: string;
  readonly metric: string;
  readonly value: number;
  readonly quality: "good" | "uncertain" | "bad";
  readonly isAnomaly: boolean;
}

interface ScadaAsset {
  readonly id: string;
  readonly model: string;
}

const fallbackSnapshot = (turbineId: string): ScadaHistorySnapshot => ({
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

function toChartData(
  series: ScadaSeries,
  range: ScadaHistorySnapshot["meta"]["range"],
): TimeSeriesPoint[] {
  return series.points.map((point) => ({
    timestamp: new Date(point.timestamp).toLocaleString("zh-CN", {
      month: range === "7D" || range === "30D" || range === "CUSTOM" ? "2-digit" : undefined,
      day: range === "7D" || range === "30D" || range === "CUSTOM" ? "2-digit" : undefined,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }),
    value: point.value,
    anomaly: point.isAnomaly,
    aiEvent: Boolean(point.aiEvent),
  }));
}

const snapshots = [
  { metric: "wind-speed", name: "风速", unit: "m/s", status: "正常范围" },
  { metric: "active-power", name: "有功功率", unit: "MW", status: "已接收" },
  { metric: "rotor-speed", name: "转子转速", unit: "rpm", status: "稳定" },
  { metric: "generator-temperature", name: "发电机温度", unit: "°C", status: "正常" },
  { metric: "main-bearing-vibration-rms", name: "主轴承振动", unit: "mm/s", status: "治理范围内" },
] as const;

const signalOrder: readonly string[] = [
  "main-bearing-vibration-rms",
  "main-bearing-temperature",
  "active-power",
  "wind-speed",
  "rotor-speed",
  "generator-temperature",
  "gearbox-oil-temperature",
  "tower-acceleration",
];

function signalRank(metric: string) {
  const index = signalOrder.indexOf(metric);
  return index === -1 ? signalOrder.length : index;
}

function SignalTrend({
  series,
  range,
  height,
  color,
}: {
  series: ScadaSeries;
  range: ScadaHistorySnapshot["meta"]["range"];
  height: number | string;
  color: string;
}) {
  const points = useMemo(() => toChartData(series, range), [series, range]);
  return (
    <TimeSeriesChart
      dashboard
      data={points}
      height={height}
      signalColor={color}
      unit={series.unit}
      precision={series.precision}
      threshold={series.thresholds[0]?.value}
      primaryName={localizedMetricLabel(series.metric, series.label)}
    />
  );
}

function SignalPicker({
  series,
  selected,
  onSelect,
  quality,
  source,
}: {
  series: readonly ScadaSeries[];
  selected: ScadaSeries;
  onSelect: (id: string) => void;
  quality: number | null;
  source: string;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const filtered = series
    .filter((item) =>
      [item.label, item.metric, localizedMetricLabel(item.metric, item.label)].some((text) =>
        text.toLowerCase().includes(search),
      ),
    )
    .sort((a, b) => signalRank(a.metric) - signalRank(b.metric));
  return (
    <Card className="signals-panel">
      <div className="signals-panel__header">
        <div>
          <h2>测点变量</h2>
          <p>SCADA 实时测点</p>
        </div>
        <span>{series.length} 个信号</span>
      </div>
      <label className="signal-search">
        <Search size={14} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索测点名称…"
          aria-label="搜索测点"
        />
      </label>
      <div className="signal-list">
        {filtered.length ? (
          filtered.map((item) => {
            const warning = signalState(item) === "warning";
            const active = item.id === selected.id;
            return (
              <button
                key={item.id}
                aria-pressed={active}
                className={cn(
                  "signal-row",
                  active && "signal-row--active",
                  warning && "signal-row--warning",
                )}
                onClick={() => onSelect(item.id)}
              >
                <span className="signal-row__copy">
                  <strong>{localizedMetricLabel(item.metric, item.label)}</strong>
                  <small>{item.metric}</small>
                </span>
                <span className="signal-row__value">
                  <strong>{item.currentValue.toFixed(item.precision)}</strong>
                  <small>{item.unit}</small>
                </span>
                <i
                  className="signal-quality"
                  aria-label={warning ? "告警越限" : "正常"}
                  role="img"
                />
              </button>
            );
          })
        ) : (
          <EmptyState
            icon={<Search size={20} />}
            title="没有匹配测点"
            description="尝试搜索风速、功率、温度或清空条件。"
            action={
              <Button size="sm" onClick={() => setQuery("")}>
                清空搜索
              </Button>
            }
          />
        )}
      </div>
      <div className="signals-panel__footer">
        <span>数据质量 {quality === null ? "—" : quality.toFixed(2) + "%"}</span>
        <span>{source}</span>
      </div>
    </Card>
  );
}

function MainTrend({
  selected,
  range,
}: {
  selected: ScadaSeries;
  range: ScadaHistorySnapshot["meta"]["range"];
}) {
  const [showLegend, setShowLegend] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const name = localizedMetricLabel(selected.metric, selected.label);
  const warning = signalState(selected) === "warning";
  const threshold = selected.thresholds[0]?.value;
  const lineColor = warning ? "#0ea5e9" : "#10b981";
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement?.id === "scada-main-chart");
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  async function toggleFullscreen() {
    setFullscreenError(false);
    try {
      if (fullscreen) await document.exitFullscreen();
      else await document.getElementById("scada-main-chart")?.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }
  return (
    <Card className="scada-main-chart" id="scada-main-chart">
      <CardHeader
        eyebrow={selected.metric.toUpperCase() + " · " + range}
        title={name}
        description={
          <>
            当前 {selected.currentValue.toFixed(selected.precision)} {selected.unit}
            {threshold !== undefined && (
              <>
                {" "}
                · 告警阈值 {threshold} {selected.unit}
              </>
            )}{" "}
            · 正常范围 {selected.normalRange[0]}–{selected.normalRange[1]} {selected.unit}
          </>
        }
        action={
          <div className="chart-actions">
            <StatusBadge
              value={warning ? "warning" : "normal"}
              label={warning ? "告警越限" : "运行正常"}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-expanded={showLegend}
              title="图例"
              aria-label="图例"
              onClick={() => setShowLegend((value) => !value)}
            >
              <List size={14} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title={fullscreen ? "退出全屏" : "全屏"}
              aria-label={fullscreen ? "退出全屏" : "全屏"}
              onClick={() => void toggleFullscreen()}
            >
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </Button>
          </div>
        }
      />
      {fullscreenError && <p role="alert">浏览器无法切换全屏，请检查全屏权限。</p>}
      {showLegend && (
        <div className="scada-chart-context">
          <span>
            <i style={{ background: lineColor }} />
            {name}
          </span>
          {threshold !== undefined && (
            <span>
              <i className="legend-line--threshold" />
              告警阈值
            </span>
          )}
          <span>
            <i className="legend-marker--anomaly" />
            异常点
          </span>
          <span>
            <i style={{ background: lineColor }} />
            AI 事件
          </span>
        </div>
      )}
      <SignalTrend series={selected} height="var(--trend-height)" color={lineColor} range={range} />
    </Card>
  );
}

function signalState(series: ScadaSeries) {
  const warning = series.thresholds.some((threshold) =>
    threshold.direction === "above"
      ? series.currentValue >= threshold.value
      : series.currentValue <= threshold.value,
  );
  return warning ? "warning" : "normal";
}

function correlation(left: ScadaSeries | undefined, right: ScadaSeries | undefined): number | null {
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

export function ScadaPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const queryClient = useQueryClient();
  const [turbineId, setTurbineId] = useState(runtimeMode === "demo" ? turbine023.id : "");
  const [range, setRange] = useState<ScadaHistoryRange>("24H");
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState("2026-08-06");
  const [customTo, setCustomTo] = useState("2026-08-13");
  const [customWindow, setCustomWindow] = useState<{ from: string; to: string } | null>(null);
  const assetQuery = useQuery({
    queryKey: ["scada-assets", runtimeMode],
    queryFn: ({ signal }) =>
      apiGet<{ readonly data: readonly ScadaAsset[] }>("/api/turbines", signal),
    initialData:
      runtimeMode === "demo"
        ? { data: [{ id: turbine023.id, model: turbine023.model }] }
        : undefined,
    enabled: runtimeMode === "production",
  });
  useEffect(() => {
    if (!turbineId && assetQuery.data?.data[0]) {
      const timer = window.setTimeout(() => setTurbineId(assetQuery.data.data[0].id), 0);
      return () => window.clearTimeout(timer);
    }
  }, [assetQuery.data, turbineId]);
  const isLive = range === "LIVE" && !customWindow;
  const scadaStream = useRealtimeChannel(
    "scada",
    runtimeMode === "demo" && isLive && turbineId === turbine023.id,
  );
  const streamStatus = scadaStream.status;
  const liveFrame = scadaStream.frame;

  // Demo archives have fixed windows. Request the shortest one covering the start date.
  const from = customWindow ? Date.parse(customWindow.from + "T00:00:00+08:00") : null;
  const to = customWindow ? Date.parse(customWindow.to + "T23:59:59+08:00") : null;
  const archiveDays = from === null ? 0 : (Date.parse(windFarm.lastUpdatedAt) - from) / 86_400_000;
  const requestRange = !customWindow
    ? range
    : runtimeMode === "production" || archiveDays <= 1
      ? "24H"
      : archiveDays <= 7
        ? "7D"
        : "30D";
  const queryParameters = new URLSearchParams({ turbineId, range: requestRange });
  if (customWindow) {
    queryParameters.set("from", `${customWindow.from}T00:00:00+08:00`);
    queryParameters.set("to", `${customWindow.to}T23:59:59+08:00`);
  }
  const scadaQuery = useQuery({
    queryKey: ["scada-history", turbineId, range, customWindow, runtimeMode],
    queryFn: ({ signal }) =>
      apiGet<ScadaHistorySnapshot>(`/api/scada-history?${queryParameters}`, signal),
    initialData:
      runtimeMode === "demo" ? () => getScadaHistory(requestRange, turbineId) : undefined,
    enabled: Boolean(turbineId),
    refetchInterval: runtimeMode === "production" && isLive ? 30_000 : false,
    // Always refresh the matching demo snapshot against the API.
    initialDataUpdatedAt: 0,
    staleTime: 0,
  });
  const productionStream = useProductionEvents({
    enabled: runtimeMode === "production" && isLive && Boolean(turbineId),
    eventTypes: ["scada.sample.accepted"],
    cursorKey: "windops.production-events.scada.v1",
    minimumDispatchIntervalMs: 1_000,
    onReady: () => void queryClient.invalidateQueries({ queryKey: ["scada-history", turbineId] }),
    onEvent: (event) => {
      if (event.aggregate_id === turbineId || event.payload.turbine_id === turbineId) {
        void queryClient.invalidateQueries({ queryKey: ["scada-history", turbineId] });
      }
    },
  });
  const scadaSnapshot = scadaQuery.data ?? fallbackSnapshot(turbineId);
  const availableSeries = useMemo(() => {
    const seriesForAsset = scadaSnapshot.data.filter(
      (item) => item.turbineId === turbineId && item.points.length > 0,
    );
    if (runtimeMode === "demo" && from !== null && to !== null) {
      return seriesForAsset.flatMap((item) => {
        const points = item.points.filter((point) => {
          const time = Date.parse(point.timestamp);
          return time >= from && time <= to;
        });
        const last = points.at(-1);
        return last ? [{ ...item, points, currentValue: last.value }] : [];
      });
    }
    if (!isLive || !liveFrame || !Array.isArray(liveFrame.data.values)) return seriesForAsset;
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
  }, [liveFrame, isLive, runtimeMode, scadaSnapshot.data, from, to, turbineId]);
  const initial =
    availableSeries.find((item) => item.metric === "main-bearing-vibration-rms") ??
    availableSeries[0];
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  const deepLinkApplied = useRef(false);
  useEffect(() => {
    if (deepLinkApplied.current) return;
    const parameters = new URLSearchParams(window.location.search);
    const requested = parameters.get("turbineId");
    const requestedTurbineId = runtimeMode === "demo" ? requested?.toUpperCase() : requested;
    const metric = parameters.get("metric");
    const requestedAssetAvailable = requestedTurbineId
      ? runtimeMode === "demo"
        ? Boolean(getTurbine(requestedTurbineId))
        : Boolean(assetQuery.data?.data.some((asset) => asset.id === requestedTurbineId))
      : true;
    if (runtimeMode === "production" && requestedTurbineId && !assetQuery.data) return;
    // Series IDs belong to one turbine. Resolve the signal after the target asset loads.
    if (requestedTurbineId && requestedAssetAvailable && requestedTurbineId !== turbineId) {
      const timer = window.setTimeout(() => setTurbineId(requestedTurbineId), 0);
      return () => window.clearTimeout(timer);
    }
    if (metric && !availableSeries.length) return;
    const matchingSeries = availableSeries.find(
      (series) => series.metric === metric || series.id === metric,
    );
    const timer = window.setTimeout(() => {
      if (matchingSeries) setSelectedId(matchingSeries.id);
      deepLinkApplied.current = true;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [assetQuery.data, availableSeries, runtimeMode, turbineId]);
  const turbine =
    runtimeMode === "demo"
      ? (getTurbine(turbineId) ?? turbine023)
      : (assetQuery.data?.data.find((asset) => asset.id === turbineId) ?? {
          id: turbineId,
          model: "权威资产台账",
        });
  const missionId = runtimeMode === "demo" ? getTurbine(turbineId)?.currentMissionId : null;
  const selected = availableSeries.find((item) => item.id === selectedId) ?? initial;
  const bearingVibration = availableSeries.find(
    (item) => item.metric === "main-bearing-vibration-rms",
  );
  const bearingTemperature = availableSeries.find(
    (item) => item.metric === "main-bearing-temperature",
  );
  const anomalyScore = availableSeries.find((item) => item.metric === "anomaly-score");
  const correlationScore = correlation(bearingTemperature, bearingVibration);
  const allPoints = availableSeries.flatMap((series) => series.points);
  const goodQualityPercent = allPoints.length
    ? (allPoints.filter((point) => point.quality === "good").length / allPoints.length) * 100
    : null;

  function exportCsv() {
    if (!selected) return;
    const rows = [
      "timestamp,value,quality,is_anomaly,ai_event",
      ...selected.points.map((point) =>
        [
          point.timestamp,
          point.value,
          point.quality,
          point.isAnomaly,
          JSON.stringify(point.aiEvent ?? ""),
        ].join(","),
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${selected.turbineId}-${selected.metric}-${displayRange}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const isProduction = runtimeMode === "production";
  const loading = assetQuery.isLoading || scadaQuery.isLoading;
  const failed = assetQuery.isError || scadaQuery.isError;
  const displayRange = customWindow ? "CUSTOM" : range;
  const streamDegraded =
    isLive &&
    (isProduction ? productionStream.status !== "connected" : streamStatus === "fallback");
  const streamLabel = failed
    ? isProduction
      ? "权威时序服务不可用"
      : "接口降级 · 本地快照"
    : loading
      ? "正在读取 SCADA"
      : !selected
        ? "暂无测点"
        : isLive && isProduction
          ? productionStream.status === "connected"
            ? `TIMESCALEDB · SSE 游标 ${productionStream.cursor ?? "同步中"}`
            : "TIMESCALEDB · SSE 重连中"
          : isLive && streamStatus === "connected"
            ? "WEBSOCKET 实时"
            : isLive && streamStatus === "fallback"
              ? "WEBSOCKET 回退 · API 快照"
              : isProduction
                ? "权威时序数据"
                : "数据流正常";
  const streamDetail =
    isLive && isProduction
      ? productionStream.status === "connected"
        ? "权威事件驱动快照 · SSE"
        : "权威快照 · 30 秒对账轮询"
      : isLive && turbineId === turbine023.id
        ? streamStatus === "connected"
          ? "WebSocket 实时 · 1 秒"
          : "实时快照 · 正在重连"
        : (customWindow ? customWindow.from + " 至 " + customWindow.to : range) +
          " · " +
          scadaSnapshot.meta.interval;
  const retry = () => {
    if (assetQuery.isError || !turbineId) void assetQuery.refetch();
    else void scadaQuery.refetch();
  };

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/scada">
      <div className="scada-monitor">
        <header className="scada-heading">
          <div className="page-header__copy">
            <nav aria-label="面包屑导航">
              资产与监测 <span>/</span>{" "}
              <strong aria-current="page">实时监测{!isProduction && " · " + turbine.id}</strong>
              {isProduction && assetQuery.data?.data.length ? (
                <select
                  aria-label="选择生产监测资产"
                  value={turbineId}
                  onChange={(event) => {
                    deepLinkApplied.current = true;
                    setTurbineId(event.target.value);
                    setSelectedId("");
                    setCustomWindow(null);
                  }}
                >
                  {assetQuery.data.data.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.id}
                    </option>
                  ))}
                </select>
              ) : null}
              {selected && (
                <span className="stream-indicator">
                  快照{" "}
                  {new Date(scadaSnapshot.meta.snapshotAt).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  })}{" "}
                  · {streamDetail}
                </span>
              )}
            </nav>
            <h1>实时监测</h1>
            <p>
              <StatusBadge
                value={failed || streamDegraded ? "degraded" : selected ? "running" : "offline"}
                label={
                  streamLabel +
                  (selected
                    ? ` · ${availableSeries.length}/${availableSeries.length} 测点在线`
                    : "")
                }
                pulse={Boolean(selected) && !failed && !streamDegraded}
              />
              <span>
                {turbine.id && turbine.id + " · "}
                {turbine.model} · 高频测点、阈值与 AI 事件联合监控
              </span>
            </p>
          </div>
          <div className="scada-actions">
            <div className="range-switcher" role="group" aria-label="监测时段">
              {SCADA_HISTORY_RANGES.map((item) => (
                <button
                  key={item}
                  aria-pressed={displayRange === item}
                  className={cn(displayRange === item && "active")}
                  onClick={() => {
                    setCustomWindow(null);
                    setCustomOpen(false);
                    setRange(item);
                  }}
                >
                  {item}
                </button>
              ))}
              <button
                aria-label="自定义时段"
                title="自定义时段"
                aria-expanded={customOpen}
                className={cn(customWindow && "active")}
                onClick={() => setCustomOpen((value) => !value)}
              >
                <CalendarDays size={14} />
              </button>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={exportCsv}
              disabled={!selected || scadaQuery.isFetching}
            >
              <Download size={14} /> 导出 CSV
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={scadaQuery.isFetching || assetQuery.isFetching}
              onClick={retry}
            >
              <RefreshCw size={14} /> 刷新数据
            </Button>
          </div>
        </header>

        {customOpen ? (
          <Card className="scada-custom-range" role="region" aria-label="自定义 SCADA 时段">
            <label>
              开始日期
              <input
                type="date"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
              />
            </label>
            <span>→</span>
            <label>
              结束日期
              <input
                type="date"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
              />
            </label>
            <Button
              variant="primary"
              onClick={() => {
                if (!customFrom || !customTo || customFrom > customTo) return;
                setCustomWindow({ from: customFrom, to: customTo });
                setCustomOpen(false);
              }}
              disabled={!customFrom || !customTo || customFrom > customTo}
            >
              应用范围
            </Button>
            <small>
              {runtimeMode === "production"
                ? "将按所选起止时间查询权威时序；后端依据跨度自动聚合。"
                : "演示数据覆盖快照前 30 天，按所选日期筛选已有的采样点。"}
            </small>
          </Card>
        ) : null}

        {!selected ? (
          <Card className="scada-empty">
            <EmptyState
              icon={<Activity size={24} />}
              title={loading ? "正在读取 SCADA" : "SCADA 数据不可用"}
              description={
                failed
                  ? isProduction
                    ? "权威时序服务当前不可用，生产模式不会回退到演示曲线。"
                    : "监测数据暂时不可用，请刷新重试。"
                  : loading
                    ? "正在获取监测资产与测点。"
                    : "所选机组和时段内没有可渲染的受治理测点。"
              }
            />
          </Card>
        ) : (
          <>
            <section className="scada-live-grid" aria-label="监测快照">
              {snapshots.map(({ metric, unit, name, status }) => {
                const item = availableSeries.find((series) => series.metric === metric);
                const warning = item && signalState(item) === "warning";
                return (
                  <button
                    className={cn("card", warning && "scada-live--warning")}
                    key={metric}
                    disabled={!item}
                    aria-pressed={selected.metric === metric}
                    onClick={() => item && setSelectedId(item.id)}
                  >
                    <span>{name}</span>
                    <strong>
                      {item?.currentValue.toFixed(item.precision) ?? "—"}
                      <small>{item?.unit ?? unit}</small>
                    </strong>
                    <em>{!item ? "无测点" : warning ? "超过告警阈值" : status}</em>
                  </button>
                );
              })}
            </section>
            <section className="scada-layout">
              <div className="scada-chart-stack">
                <MainTrend selected={selected} range={displayRange} />
                <Card className="scada-correlation">
                  <CardHeader
                    title="关联信号趋势"
                    description="主轴承温度与振动异常的时间相关性"
                    action={
                      <StatusBadge
                        value="info"
                        label={"相关度 " + (correlationScore?.toFixed(2) ?? "—")}
                      />
                    }
                  />
                  {bearingTemperature && anomalyScore ? (
                    <div className="correlation-chart-grid">
                      <div>
                        <strong>主轴承温度 ({bearingTemperature.unit})</strong>
                        <SignalTrend
                          series={bearingTemperature}
                          height={62}
                          range={displayRange}
                          color="#f59e0b"
                        />
                      </div>
                      <div>
                        <strong>异常得分 (Anomaly Score)</strong>
                        <SignalTrend
                          series={anomalyScore}
                          height={62}
                          range={displayRange}
                          color="#f43f5e"
                        />
                      </div>
                    </div>
                  ) : (
                    <EmptyState
                      icon={<Activity size={20} />}
                      title="关联信号不足"
                      description="需要主轴承温度和异常得分测点后才能计算关联趋势。"
                    />
                  )}
                </Card>
                {missionId ? (
                  <section className="card event-ribbon">
                    <span className="event-ribbon__icon">
                      <Sparkles size={18} />
                    </span>
                    <div>
                      <strong>
                        {turbine.id === turbine023.id ? "AI 事件 · 09:14:32" : "关联 Mission"}
                      </strong>
                      <div>
                        {turbine.id === turbine023.id
                          ? "振动与温升关联异常持续 37 分钟，已升级为 "
                          : turbine.id + " · "}
                        <strong>{missionId}</strong>
                      </div>
                    </div>
                    <a
                      className="button button--primary button--sm"
                      href={`/missions/${encodeURIComponent(missionId)}`}
                    >
                      查看分析证据 <ArrowRight size={14} />
                    </a>
                  </section>
                ) : null}
              </div>
              <SignalPicker
                series={availableSeries}
                selected={selected}
                onSelect={setSelectedId}
                quality={goodQualityPercent}
                source={selected.sourceId || (isProduction ? "—" : "SCADA Gateway 01")}
              />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
