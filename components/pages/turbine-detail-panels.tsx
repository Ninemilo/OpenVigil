import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowRight, CalendarClock, Database } from "lucide-react";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { StatusBadge } from "@/components/data-display/status-badge";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { Button, Card } from "@/components/ui/primitives";
import { apiGet } from "@/lib/api-client";
import { getScadaHistory, type ScadaHistorySnapshot } from "@/lib/scada-history";
import type { ScadaSeries } from "@/lib/types";

export function TurbineHeader({
  turbineId,
  farmName,
  model,
  status,
  healthScore,
  description,
  diagnosis,
  dataLink,
  scadaMetric,
  children,
}: {
  turbineId: string;
  farmName: string;
  model?: string;
  status: ReactNode;
  healthScore?: number;
  description: string;
  diagnosis?: { label: string; href: string };
  dataLink?: boolean;
  scadaMetric?: string;
  children?: ReactNode;
}) {
  const { can } = useOpenVigilIdentity();
  const id = encodeURIComponent(turbineId);
  return (
    <header className="turbine-heading">
      <div className="turbine-heading__copy">
        <nav aria-label="面包屑导航">
          <a href="/wind-farms">{farmName}</a>
          <span aria-hidden="true">/</span>
          <strong aria-current="page">{turbineId}</strong>
          {can("view.work_orders") && (
            <a className="text-link" href={`/work-orders?turbineId=${id}`}>
              <CalendarClock size={13} /> 维护计划
            </a>
          )}
          {dataLink && (
            <a className="text-link" href={`/api/turbines/${id}/scada`}>
              <Database size={13} /> 数据接口
            </a>
          )}
        </nav>
        <div className="turbine-heading__title">
          <h1>
            {turbineId}
            {model && ` · ${model}`}
          </h1>
          {status}
          {healthScore != null && (
            <StatusBadge
              value={String(healthScore)}
              label={`${healthScore} / 100 健康度`}
              tone={healthScore >= 90 ? "success" : healthScore >= 75 ? "warning" : "critical"}
            />
          )}
        </div>
        <p>{description}</p>
      </div>
      <div className="turbine-heading__controls">
        {children}
        <div className="turbine-actions">
          {can("view.assets") && (
            <a
              className="button button--secondary button--md"
              href={`/digital-twin?turbineId=${id}`}
            >
              打开数字孪生
            </a>
          )}
          {can("view.telemetry") && (
            <a
              className="button button--secondary button--md"
              href={`/scada?turbineId=${id}${scadaMetric ? "&metric=" + scadaMetric : ""}`}
            >
              <Activity size={14} />
              SCADA 历史趋势
            </a>
          )}
          {can("view.missions") &&
            (diagnosis ? (
              <a className="button button--primary button--md" href={diagnosis.href}>
                {diagnosis.label}
                <ArrowRight size={16} />
              </a>
            ) : (
              <Button variant="primary" disabled title="当前机组没有可打开的诊断 Mission">
                暂无诊断 Mission
              </Button>
            ))}
        </div>
      </div>
    </header>
  );
}

export function AssetProfile({
  id,
  model,
  manufacturer,
  children,
  assessment,
}: {
  id: string;
  model: string;
  manufacturer: string;
  children: ReactNode;
  assessment: ReactNode;
}) {
  return (
    <Card className="asset-hero-card">
      <div className="asset-profile">
        <div className="asset-hero-card__visual" aria-hidden="true">
          <svg
            viewBox="0 0 80 100"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinecap="round"
          >
            <path d="M40 36V88 M26 88H54" />
            <circle cx="40" cy="36" r="5" fill="#facc15" stroke="#0f172a" strokeWidth="1.8" />
            <path d="M40 36V10 M16 52L40 36L64 52" />
          </svg>
        </div>
        <div className="asset-hero-card__content">
          <small>资产档案</small>
          <h2>{id}</h2>
          <p>
            {manufacturer} {model}
          </p>
          <div className="asset-profile-list">{children}</div>
        </div>
      </div>
      {assessment}
    </Card>
  );
}

function PowerTrend({
  turbineId,
  production,
  summary,
}: {
  turbineId: string;
  production: boolean;
  summary?: string;
}) {
  const params = new URLSearchParams({ turbineId, range: "6H", metric: "active-power" });
  const history = useQuery({
    queryKey: ["turbine-power", turbineId, production],
    enabled: production,
    queryFn: ({ signal }) => apiGet<ScadaHistorySnapshot>(`/api/scada-history?${params}`, signal),
    retry: false,
  });
  const signal = useMemo(() => {
    const snapshot = production ? history.data : getScadaHistory("6H", turbineId);
    return snapshot?.data.find(
      (row) => row.turbineId === turbineId && row.metric === "active-power",
    );
  }, [history.data, production, turbineId]);
  const points = useMemo(() => chartPoints(signal), [signal]);
  return (
    <div className="asset-mini-chart">
      <div className="asset-mini-chart__title">
        <strong>有功功率 · 6H{summary && ` · ${summary}`}</strong>
        <a
          className="text-link"
          href={`/scada?turbineId=${encodeURIComponent(turbineId)}&metric=active-power`}
        >
          进入完整 SCADA 监测 <ArrowRight size={13} />
        </a>
      </div>
      {production && history.isPending ? (
        <div className="view-empty-state" role="status">
          正在读取功率历史…
        </div>
      ) : production && history.isError ? (
        <div className="view-empty-state" role="alert">
          功率历史读取失败{" "}
          <Button onClick={() => void history.refetch()} disabled={history.isFetching}>
            重试功率曲线
          </Button>
        </div>
      ) : points.length ? (
        <TimeSeriesChart
          data={points}
          height={175}
          unit={signal?.unit || "MW"}
          precision={Math.max(0, Math.min(100, signal?.precision ?? 2))}
          primaryName="有功功率"
          dashboard
        />
      ) : (
        <div className="view-empty-state" role="status">
          近 6 小时暂无有效功率数据。
        </div>
      )}
    </div>
  );
}

export function chartPoints(signal?: ScadaSeries) {
  return (
    signal?.points
      .filter((point) => point.quality !== "bad")
      .map((point) => ({
        timestamp: new Date(point.timestamp).toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
        value: point.value,
        anomaly: point.isAnomaly,
        aiEvent: Boolean(point.aiEvent),
      })) ?? []
  );
}

export function TelemetryPanel({
  turbineId,
  detail,
  children,
  production = false,
  summary,
}: {
  turbineId: string;
  detail: string;
  children: ReactNode;
  production?: boolean;
  summary?: string;
}) {
  const { can } = useOpenVigilIdentity();
  return (
    <Card className="asset-live-card" id="telemetry">
      <div className="asset-live-card__heading">
        <div>
          <span className="eyebrow">REAL-TIME TELEMETRY SNAPSHOT</span>
          <h2>{production ? "质量感知运行参数" : "实时运行参数"}</h2>
        </div>
        <span>{detail}</span>
      </div>
      {children}
      {can("view.telemetry") && (
        <PowerTrend turbineId={turbineId} production={production} summary={summary} />
      )}
    </Card>
  );
}
