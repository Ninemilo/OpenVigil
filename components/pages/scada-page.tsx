"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowRight, CalendarDays, Download, RefreshCw, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button, Card, EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/data-display/status-badge";
import { getTurbine, turbine023, windFarm } from "@/lib/farm-data";
import { apiGet } from "@/lib/api-client";
import {
  getScadaHistory,
  SCADA_HISTORY_RANGES,
  type ScadaHistoryRange,
  type ScadaHistorySnapshot,
} from "@/lib/scada-history";
import { useRealtimeChannel } from "@/lib/use-realtime-channel";
import { useProductionEvents } from "@/lib/use-production-events";
import { cn } from "@/lib/utils";
import {
  buildScadaRequest,
  fallbackSnapshot,
  selectScadaSeries,
  signalState,
  type ScadaDateWindow,
} from "./scada-model";
import { SignalPicker } from "./scada-signal-picker";
import { CorrelatedTrends, MainTrend } from "./scada-trends";

interface ScadaAsset {
  readonly id: string;
  readonly model: string;
}

const snapshots = [
  { metric: "wind-speed", name: "风速", unit: "m/s", status: "正常范围" },
  { metric: "active-power", name: "有功功率", unit: "MW", status: "已接收" },
  { metric: "rotor-speed", name: "转子转速", unit: "rpm", status: "稳定" },
  { metric: "generator-temperature", name: "发电机温度", unit: "°C", status: "正常" },
  { metric: "main-bearing-vibration-rms", name: "主轴承振动", unit: "mm/s", status: "治理范围内" },
] as const;

export function ScadaPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const queryClient = useQueryClient();
  const [turbineId, setTurbineId] = useState(runtimeMode === "demo" ? turbine023.id : "");
  const [range, setRange] = useState<ScadaHistoryRange>("24H");
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState("2026-08-06");
  const [customTo, setCustomTo] = useState("2026-08-13");
  const [customWindow, setCustomWindow] = useState<ScadaDateWindow | null>(null);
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
  const liveFrame = isLive ? scadaStream.frame : null;
  const { endpoint, requestRange, demoWindow } = useMemo(
    () =>
      buildScadaRequest(
        turbineId,
        range,
        customWindow,
        runtimeMode === "demo" ? windFarm.lastUpdatedAt : null,
      ),
    [turbineId, range, customWindow, runtimeMode],
  );
  const scadaQuery = useQuery({
    queryKey: ["scada-history", turbineId, range, customWindow, runtimeMode],
    queryFn: ({ signal }) => apiGet<ScadaHistorySnapshot>(endpoint, signal),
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
  const availableSeries = useMemo(
    () => selectScadaSeries(scadaSnapshot.data, turbineId, demoWindow, liveFrame),
    [scadaSnapshot.data, turbineId, demoWindow, liveFrame],
  );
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
                <CorrelatedTrends availableSeries={availableSeries} displayRange={displayRange} />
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
                source={selected.sourceId || (isProduction ? "—" : "SCADA Gateway 01")}
              />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
