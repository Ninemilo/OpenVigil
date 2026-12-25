import { useEffect, useMemo, useState } from "react";
import { Activity, List, Maximize2, Minimize2 } from "lucide-react";
import { TimeSeriesChart, type TimeSeriesPoint } from "@/components/charts/time-series-chart";
import { StatusBadge } from "@/components/data-display/status-badge";
import { Button, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import type { ScadaHistorySnapshot } from "@/lib/scada-history";
import type { ScadaSeries } from "@/lib/types";
import { localizedMetricLabel } from "@/lib/ui-localization";
import { correlation, signalState } from "./scada-model";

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

export function MainTrend({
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

export function CorrelatedTrends({
  availableSeries,
  displayRange,
}: {
  availableSeries: readonly ScadaSeries[];
  displayRange: ScadaHistorySnapshot["meta"]["range"];
}) {
  const bearingVibration = availableSeries.find(
    (item) => item.metric === "main-bearing-vibration-rms",
  );
  const bearingTemperature = availableSeries.find(
    (item) => item.metric === "main-bearing-temperature",
  );
  const anomalyScore = availableSeries.find((item) => item.metric === "anomaly-score");
  const correlationScore = correlation(bearingTemperature, bearingVibration);
  return (
    <Card className="scada-correlation">
      <CardHeader
        title="关联信号趋势"
        description="主轴承温度与振动异常的时间相关性"
        action={
          <StatusBadge value="info" label={"相关度 " + (correlationScore?.toFixed(2) ?? "—")} />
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
            <SignalTrend series={anomalyScore} height={62} range={displayRange} color="#f43f5e" />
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
  );
}
