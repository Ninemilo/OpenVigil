"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  ChevronDown,
  HeartPulse,
  MoveRight,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  TriangleAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { AppShell } from "@/components/layout/app-shell";
import { HealthBadge, StatusBadge } from "@/components/data-display/status-badge";
import { Button, Card, CardHeader, EmptyState, Progress } from "@/components/ui/primitives";
import { apiGet } from "@/lib/api-client";
import { turbines, windFarm } from "@/lib/farm-data";
import { featuredMission } from "@/lib/operations-data";
import { healthAssessments } from "@/lib/health-data";
import { subsystemHealth } from "@/lib/telemetry-data";
import type { HealthAssessment } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";
import { localizedStatusLabel } from "@/lib/ui-localization";

type HealthResponse = {
  data: readonly HealthAssessment[];
  meta: {
    count: number;
    total: number;
    snapshotAt: string;
    predictionProvider?: string | null;
    deterministic?: boolean;
  };
};

const trendLabel = {
  improving: "改善",
  stable: "稳定",
  declining: "下降",
} as const;

const stateLabel = {
  healthy: "健康",
  watch: "关注",
  degraded: "退化",
  critical: "严重",
  maintenance: "维护",
  offline: "离线",
} as const;

const riskLabels = { critical: "严重", high: "高风险", medium: "中风险", low: "低风险" } as const;
const riskOrder = ["critical", "high", "medium", "low"] as const;
const stateTones = {
  healthy: "success",
  watch: "warning",
  degraded: "critical",
  critical: "critical",
  maintenance: "warning",
  offline: "offline",
} as const;
const riskTones = {
  critical: "critical",
  high: "critical",
  medium: "warning",
  low: "info",
} as const;

function isHighRisk(assessment: HealthAssessment) {
  return assessment.riskLevel === "critical" || assessment.riskLevel === "high";
}

function AssetInspector({ selected, demo }: { selected: HealthAssessment; demo: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const workflow = useDemoWorkflow();
  const turbine = demo ? turbines.find((item) => item.id === selected.turbineId) : undefined;
  const model =
    selected.turbineModel || (turbine ? turbine.manufacturer + " " + turbine.model : "型号未登记");
  const featured = demo && selected.turbineId === "WT-023";
  const alarmCount = selected.activeAlarmCount ?? turbine?.activeAlarmCount;
  const status = turbine ? localizedStatusLabel(turbine.status) : stateLabel[selected.state];
  const TrendIcon =
    selected.trend === "improving"
      ? TrendingUp
      : selected.trend === "declining"
        ? TrendingDown
        : MoveRight;

  return (
    <Card
      className="health-selected-panel"
      id="health-selection"
      tabIndex={-1}
      role="region"
      aria-label="已选资产"
    >
      <div className="health-selected-title">
        <span>已选资产</span>
        <h2 aria-live="polite">{selected.turbineId}</h2>
        <p>
          {model} · {selected.primaryFinding}
        </p>
        <HealthBadge score={selected.healthScore} />
      </div>
      <div className="health-selected-status">
        <StatusBadge
          value={selected.state}
          tone={stateTones[selected.state]}
          label={selected.state === "degraded" ? "退化风险" : stateLabel[selected.state]}
        />
        <StatusBadge
          value={selected.riskLevel}
          tone={riskTones[selected.riskLevel]}
          label={selected.riskLevel === "critical" ? "严重风险" : riskLabels[selected.riskLevel]}
        />
        <span className={cn("health-trend", "health-trend--" + selected.trend)}>
          <TrendIcon size={13} />
          {trendLabel[selected.trend]}
        </span>
        {featured && (
          <button
            className="health-subsystem-toggle"
            aria-expanded={expanded}
            aria-controls="health-subsystems"
            onClick={() => setExpanded((value) => !value)}
          >
            子系统 <ChevronDown size={13} />
          </button>
        )}
      </div>
      <div className="health-selected-metrics">
        <div>
          <small>异常分数</small>
          <strong>
            {selected.predictionAvailable === false ? "—" : selected.anomalyScore.toFixed(2)}
          </strong>
          {selected.predictionAvailable === false ? (
            <small>未接通状态评估</small>
          ) : (
            <Progress
              value={selected.anomalyScore * 100}
              label="异常分数"
              tone={selected.anomalyScore >= 0.65 ? "critical" : "warning"}
            />
          )}
        </div>
        <div>
          <small>健康评分</small>
          <strong>{selected.healthScore}</strong>
        </div>
        <div>
          <small>评估状态</small>
          <strong className="health-state">{stateLabel[selected.state]}</strong>
        </div>
        <div>
          <small>活动告警</small>
          <strong>
            {alarmCount ?? "—"}
            {turbine && <small>{status}</small>}
          </strong>
        </div>
      </div>
      {featured && (
        <div id="health-subsystems" className="health-subsystem-list" hidden={!expanded}>
          {subsystemHealth.slice(0, 6).map((subsystem) => {
            const verified =
              workflow.workOrderStatus === "completed" && subsystem.key === "main-bearing";
            return (
              <div key={subsystem.id}>
                <span>
                  <strong>{subsystem.name}</strong>
                  <small>{verified ? selected.primaryFinding : subsystem.primaryFinding}</small>
                </span>
                <HealthBadge
                  score={verified ? workflow.mainBearingHealthScore : subsystem.healthScore}
                />
              </div>
            );
          })}
        </div>
      )}
      <a
        className="health-detail-link button button--primary button--md"
        href={`/turbines/${encodeURIComponent(selected.turbineId)}`}
      >
        打开 {selected.turbineId} 数字资产详情 <ArrowRight size={16} />
      </a>
      <Button
        className="health-return"
        size="sm"
        onClick={() => {
          const target =
            document.querySelector<HTMLElement>(".health-turbine-cell--selected") ??
            document.querySelector<HTMLElement>(".health-toolbar input");
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: "center" });
        }}
      >
        返回健康矩阵
      </Button>
    </Card>
  );
}

export function AssetHealthPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const workflow = useDemoWorkflow();
  const { can } = useOpenVigilIdentity();
  const [selectedId, setSelectedId] = useState(runtimeMode === "demo" ? "WT-023" : "");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "at-risk" | "declining">("all");
  const healthQuery = useQuery({
    queryKey: ["health-assessments", runtimeMode],
    queryFn: ({ signal }) => apiGet<HealthResponse>("/api/health-assessments", signal),
    initialData:
      runtimeMode === "demo"
        ? {
            data: healthAssessments,
            meta: {
              count: healthAssessments.length,
              total: healthAssessments.length,
              snapshotAt: windFarm.lastUpdatedAt,
            },
          }
        : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
  });

  // Resolve a link once. A background refresh must not undo a later matrix selection.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("turbineId");
    if (!requested) return;
    const timer = window.setTimeout(
      () => setSelectedId(runtimeMode === "demo" ? requested.toUpperCase() : requested),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [runtimeMode]);

  const assessments = useMemo(
    () =>
      (healthQuery.data?.data ?? []).map((assessment) =>
        runtimeMode === "demo" &&
        assessment.turbineId === "WT-023" &&
        workflow.workOrderStatus === "completed"
          ? {
              ...assessment,
              healthScore: workflow.turbineHealthScore,
              state: "watch" as const,
              trend: "improving" as const,
              riskLevel: "medium" as const,
              anomalyScore: 0.42,
              primaryFinding: "现场复测后振动与温升回落，继续趋势观察",
            }
          : assessment,
      ),
    [healthQuery.data, runtimeMode, workflow.turbineHealthScore, workflow.workOrderStatus],
  );

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return assessments.filter(
      (assessment) =>
        (!normalized ||
          `${assessment.turbineId} ${assessment.primaryFinding}`
            .toLowerCase()
            .includes(normalized)) &&
        (filter === "all" ||
          (filter === "at-risk" && isHighRisk(assessment)) ||
          (filter === "declining" && assessment.trend === "declining")),
    );
  }, [assessments, filter, query]);

  const selected =
    assessments.find((assessment) => assessment.turbineId === selectedId) ?? assessments[0];
  if (!selected) {
    return (
      <AppShell runtimeMode={runtimeMode} activePath="/health">
        <EmptyState
          icon={<HeartPulse size={24} />}
          title={healthQuery.isLoading ? "正在读取设备健康" : "设备健康数据不可用"}
          description={
            healthQuery.isError
              ? runtimeMode === "production"
                ? "权威健康服务当前不可用，生产模式不会回退到演示评估。"
                : "健康评估暂时不可用，请重新读取。"
              : healthQuery.isLoading
                ? "正在读取机组评估记录。"
                : "当前资产台账没有可展示的健康评估。"
          }
          action={
            !healthQuery.isLoading && (
              <Button loading={healthQuery.isFetching} onClick={() => void healthQuery.refetch()}>
                刷新评估
              </Button>
            )
          }
        />
      </AppShell>
    );
  }
  const average =
    assessments.reduce((sum, assessment) => sum + assessment.healthScore, 0) / assessments.length;
  const highRisk = assessments.filter(isHighRisk);
  const priorityIds = [...highRisk]
    .sort((a, b) => a.healthScore - b.healthScore)
    .slice(0, 2)
    .map((item) => item.turbineId)
    .join(" · ");
  const declining = assessments.filter((item) => item.trend === "declining").length;
  const anomalyCoverage = assessments.filter((item) => item.predictionAvailable !== false).length;
  const demo = runtimeMode === "demo";
  const assessedAt = new Date(healthQuery.data?.meta.snapshotAt || selected.assessedAt);
  const filters = [
    { key: "all", label: "全部", count: assessments.length },
    { key: "at-risk", label: "高风险", count: highRisk.length },
    { key: "declining", label: "下降趋势", count: declining },
  ] as const;
  const stats = [
    {
      key: "good",
      label: "全场健康度",
      value: average.toFixed(1),
      note: "全场平均 / 100",
      icon: HeartPulse,
    },
    {
      key: "risk",
      label: "高风险机组",
      value: highRisk.length,
      note: priorityIds
        ? priorityIds + (highRisk.length > 2 ? " 等" : "") + " 需优先处置"
        : "暂无高风险机组",
      icon: TriangleAlert,
    },
    {
      key: "trend",
      label: "健康下降",
      value: declining,
      note: declining ? "趋势持续下降" : "暂无下降趋势",
      icon: TrendingDown,
    },
    {
      key: "ai",
      label: "异常证据覆盖",
      value: `${anomalyCoverage} / ${assessments.length}`,
      note: demo ? "Demo 状态证据完整" : anomalyCoverage ? "已接通状态评估" : "未接通状态评估",
      icon: ShieldCheck,
    },
  ];
  function resetFilters() {
    setQuery("");
    setFilter("all");
  }
  function selectTurbine(id: string) {
    setSelectedId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("turbineId", id);
    window.history.replaceState(window.history.state, "", url);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      window.requestAnimationFrame(() => {
        const panel = document.getElementById("health-selection");
        panel?.focus({ preventScroll: true });
        panel?.scrollIntoView({ block: "start" });
      });
    }
  }

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/health">
      <div className="asset-health">
        <header className="health-heading">
          <div>
            <nav aria-label="面包屑导航">
              资产与监测 <span>/</span> <strong aria-current="page">设备健康</strong>
              <Button
                variant="ghost"
                size="sm"
                loading={healthQuery.isFetching}
                onClick={() => void healthQuery.refetch()}
              >
                <Activity size={13} /> 刷新评估
              </Button>
            </nav>
            <h1>设备健康</h1>
            <div className="health-meta">
              <StatusBadge
                value={healthQuery.isError ? "degraded" : "healthy"}
                label={
                  healthQuery.isError
                    ? demo
                      ? "降级快照"
                      : "权威健康服务不可用"
                    : "评估数据已更新"
                }
              />
              <span>
                {assessments.length} 台机组健康矩阵、告警风险与现场核验状态
                {Number.isFinite(assessedAt.getTime()) && (
                  <>
                    {" "}
                    · 评估于{" "}
                    <time
                      dateTime={assessedAt.toISOString()}
                      title={assessedAt.toLocaleString("zh-CN")}
                    >
                      {assessedAt.toLocaleDateString("zh-CN")}{" "}
                      {assessedAt.toLocaleTimeString("zh-CN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </time>
                  </>
                )}
              </span>
            </div>
          </div>
          <div className="health-actions">
            <a className="button button--secondary button--md" href="/wind-farms">
              <RefreshCw size={14} />
              返回风场总览
            </a>
            {can("view.models") && (
              <a className="button button--primary button--md" href="/predictive-maintenance">
                进入预测性维护
                <ArrowRight size={16} />
              </a>
            )}
          </div>
        </header>

        <section className="health-kpi-grid" aria-label="健康评估摘要">
          {stats.map(({ key, label, value, note, icon: Icon }) => (
            <Card key={key} data-tone={key}>
              <div>
                <small>{label}</small>
                <strong>{value}</strong>
                <em>{note}</em>
              </div>
              <span className="health-kpi__icon">
                <Icon size={20} />
              </span>
            </Card>
          ))}
        </section>
        <Card className="health-toolbar" role="search" aria-label="筛选健康评估">
          <label className="health-search">
            <Search size={14} />
            <input
              type="search"
              aria-label="搜索健康评估"
              placeholder="搜索机组或健康发现…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="health-filters" role="group" aria-label="风险与趋势">
            {filters.map((item) => (
              <button
                key={item.key}
                aria-pressed={item.key === filter}
                onClick={() => setFilter(item.key)}
              >
                {item.label} {item.count}
              </button>
            ))}
          </div>
          <div className="health-results">
            {(filter !== "all" || query) && (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw size={13} />
                重置筛选
              </Button>
            )}
            <span role="status">显示 {visible.length} 台风机</span>
          </div>
        </Card>

        <section className="health-dashboard-grid">
          <Card className="fleet-health-map">
            <CardHeader
              eyebrow="全场热力图"
              title={`${assessments.length} 台风机健康矩阵`}
              description="颜色与评分使用全平台统一健康语义，点击机组查看评估"
              action={
                <div className="health-map-legend">
                  <span>健康</span>
                  <span>关注</span>
                  <span>风险</span>
                </div>
              }
            />
            {visible.length ? (
              <div className="health-turbine-grid">
                {visible.map((assessment) => {
                  const active = selected.turbineId === assessment.turbineId;
                  return (
                    <button
                      key={assessment.turbineId}
                      className={cn(
                        "health-turbine-cell",
                        `health-turbine-cell--${assessment.state}`,
                        active && "health-turbine-cell--selected",
                      )}
                      onClick={() => selectTurbine(assessment.turbineId)}
                      aria-pressed={active}
                      aria-controls="health-selection"
                      aria-label={`${assessment.turbineId} 健康度 ${assessment.healthScore}`}
                      title={
                        assessment.turbineId +
                        " · " +
                        stateLabel[assessment.state] +
                        " · " +
                        assessment.primaryFinding
                      }
                    >
                      <span>{assessment.turbineId.replace(/^WT-/, "")}</span>
                      <strong>{assessment.healthScore}</strong>
                      <small>
                        {assessment.predictionAvailable === false
                          ? "无异常证据"
                          : `异常 ${assessment.anomalyScore.toFixed(2)}`}
                      </small>
                    </button>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={<Search size={20} />}
                title="没有匹配的健康评估"
                description="调整搜索或筛选条件后重试。"
                action={<Button onClick={resetFilters}>显示全部机组</Button>}
              />
            )}
          </Card>
          <div className="health-aside">
            <AssetInspector key={selected.turbineId} selected={selected} demo={demo} />
            <Card className="health-risk-panel">
              <h2 title="证据等级与运营后果综合等级">全场风险分布</h2>
              <div className="health-risk-bars">
                {riskOrder.map((risk) => {
                  const count = assessments.filter((item) => item.riskLevel === risk).length;
                  const tone =
                    risk === "critical" ? "critical" : risk === "low" ? "success" : "warning";
                  return (
                    <div key={risk} data-risk={risk}>
                      <div>
                        <StatusBadge value={risk} tone={tone} compact label={riskLabels[risk]} />
                        <strong>{count}</strong>
                      </div>
                      <Progress
                        value={(count / assessments.length) * 100}
                        tone={tone}
                        label={riskLabels[risk] + "占比"}
                      />
                    </div>
                  );
                })}
              </div>
              {demo ? (
                <div className="health-featured-story">
                  <h3>闭环案例 · WT-023 主轴承退化</h3>
                  <p className="health-story-flow">
                    0.86 异常 → 87% 诊断 → 方案 B →{" "}
                    {workflow.workOrderStatus === "completed" ? "已闭环" : "待执行"}{" "}
                    (WO-20260823-017)
                  </p>
                  {workflow.workOrderStatus === "completed" && (
                    <p>
                      健康度已恢复至 {workflow.turbineHealthScore}，{workflow.knowledgeCaseId}{" "}
                      已形成。
                    </p>
                  )}
                  <a
                    href={`/missions/${encodeURIComponent(featuredMission.id)}`}
                    title="查看 SCADA、告警、审批、五项现场任务与知识沉淀"
                  >
                    查看完整 Mission <ArrowRight size={13} />
                  </a>
                </div>
              ) : (
                <div className="health-featured-story">
                  <h3>权威健康记录 · {selected.turbineId}</h3>
                  <p>健康评分来自资产状态与已验证现场闭环，预测指标未接通时明确留空。</p>
                  <p>{selected.primaryFinding}</p>
                  {selected.missionId && can("view.missions") && (
                    <a href={`/missions/${encodeURIComponent(selected.missionId)}`}>
                      查看关联 Mission <ArrowRight size={13} />
                    </a>
                  )}
                </div>
              )}
            </Card>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
