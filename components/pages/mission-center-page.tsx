"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  GitBranch,
  LayoutGrid,
  List,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { Button, EmptyState } from "@/components/ui/primitives";
import { QueryStateNotice, RuntimeHealthBadge } from "@/components/ui/query-state";
import { agents } from "@/lib/agent-data";
import { getFeaturedMissionNarrative } from "@/lib/demo-workflow";
import { featuredMission, missions } from "@/lib/operations-data";
import type { Alarm, Mission } from "@/lib/types";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";

import { localizedMissionTitle, localizedSeverityLabel } from "@/lib/ui-localization";
import { agentDisplayName } from "@/lib/agent-control-meta";
import { apiGet } from "@/lib/api-client";
import {
  deriveQueryViewState,
  latestValidTimestamp,
  mergeRuntimeHealth,
  queryRuntimeHealth,
} from "@/lib/query-state";
import { columns, formatResolutionDuration, severityOptions } from "./mission-center-support";
import type { MissionView, SeverityFilter } from "./mission-center-support";
import { MissionCard, MissionList, MissionTimeline } from "./mission-center-views";
import { CreateMissionDrawer } from "./mission-create-drawer";

const viewOptions = [
  { value: "kanban", label: "看板视图", icon: LayoutGrid },
  { value: "list", label: "列表视图", icon: List },
  { value: "timeline", label: "时间线视图", icon: CalendarDays },
] as const;
// The six reference lanes stay in place. Keep the remaining workflow states
// distinct in the last lane whenever they have matching records.
const additionalColumns = columns.filter(({ status }) =>
  ["approved", "executing", "rejected"].includes(status),
);
const primaryColumns = columns.filter(
  (column) => column.status !== "completed" && !additionalColumns.includes(column),
);
const completedColumn = columns.find((column) => column.status === "completed")!;

export function MissionCenterPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const workflow = useDemoWorkflow();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"active" | "all">("active");
  const [view, setView] = useState<MissionView>("kanban");
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [leadAgentId, setLeadAgentId] = useState("all");
  const [turbineScope, setTurbineScope] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [diagnosisIntent, setDiagnosisIntent] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const missionQuery = useQuery({
    queryKey: ["missions", workflow.serverRevision, runtimeMode],
    queryFn: ({ signal }) => apiGet<{ readonly data: readonly Mission[] }>("/api/missions", signal),
    initialData: runtimeMode === "demo" ? { data: missions } : undefined,
    initialDataUpdatedAt: 0,
    retry: false,
    staleTime: 60_000,
  });
  const alarmQuery = useQuery({
    queryKey: ["mission-create-alarms", runtimeMode],
    queryFn: ({ signal }) => apiGet<{ readonly data: readonly Alarm[] }>("/api/alarms", signal),
    initialData: runtimeMode === "demo" ? { data: [] } : undefined,
    enabled: runtimeMode === "production",
    retry: false,
    staleTime: 60_000,
  });
  const missionState = deriveQueryViewState({
    data: missionQuery.data?.data,
    dataUpdatedAt: missionQuery.dataUpdatedAt,
    error: missionQuery.error,
    isError: missionQuery.isError,
    isFetching: missionQuery.isFetching,
    isPending: missionQuery.isPending,
    isStale: missionQuery.isStale,
    isEmpty: (data) => data.length === 0,
    sourceUpdatedAt:
      runtimeMode === "production"
        ? latestValidTimestamp(missionQuery.data?.data.map((mission) => mission.updatedAt) ?? [])
        : null,
    staleAfterMs: 60_000,
  });
  const alarmState = deriveQueryViewState({
    data: alarmQuery.data?.data,
    dataUpdatedAt: alarmQuery.dataUpdatedAt,
    error: alarmQuery.error,
    isError: alarmQuery.isError,
    isFetching: alarmQuery.isFetching,
    isPending: alarmQuery.isPending,
    isStale: alarmQuery.isStale,
    isEmpty: (data) => data.length === 0,
  });
  const pageHealth = mergeRuntimeHealth(
    queryRuntimeHealth(missionState, "Mission 台账"),
    runtimeMode === "production"
      ? queryRuntimeHealth(alarmState, "告警选择器", { partial: true })
      : null,
  );
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search)
      .get("turbineId")
      ?.trim()
      .toUpperCase();
    const intent = new URLSearchParams(window.location.search).get("intent");
    if (!requested) return;
    const timer = window.setTimeout(() => {
      setTurbineScope(requested);
      setFiltersOpen(true);
      setDiagnosisIntent(intent === "diagnosis");
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const featuredNarrative = getFeaturedMissionNarrative(workflow);
  const displayMissions = useMemo(
    () =>
      (missionQuery.data?.data ?? []).map((mission) =>
        runtimeMode === "demo" && mission.id === featuredMission.id
          ? {
              ...mission,
              status: workflow.missionStatus,
              progressPercent: workflow.missionProgress,
              summary: featuredNarrative.summary,
              nextAction: featuredNarrative.nextAction,
            }
          : mission,
      ),
    [
      featuredNarrative.nextAction,
      featuredNarrative.summary,
      workflow.missionProgress,
      workflow.missionStatus,
      missionQuery.data?.data,
      runtimeMode,
    ],
  );
  const leadOptions = useMemo<readonly { id: string; shortName: string }[]>(
    () =>
      runtimeMode === "production"
        ? [
            ...new Set(
              displayMissions.map((mission) => mission.leadAgentId).filter((id) => id !== ""),
            ),
          ].map((id) => ({ id, shortName: id }))
        : agents.filter((agent) =>
            displayMissions.some((mission) => mission.leadAgentId === agent.id),
          ),
    [displayMissions, runtimeMode],
  );
  const filteredByControls = useMemo(
    () =>
      displayMissions.filter(
        (mission) =>
          (scope === "all" || !["completed", "rejected"].includes(mission.status)) &&
          (turbineScope === null || mission.turbineId === turbineScope) &&
          (severity === "all" || mission.severity === severity) &&
          (leadAgentId === "all" || mission.leadAgentId === leadAgentId),
      ),
    [displayMissions, leadAgentId, scope, severity, turbineScope],
  );
  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return filteredByControls.filter((mission) =>
      `${mission.id} ${mission.title} ${localizedMissionTitle(mission.title)} ${mission.turbineId} ${mission.summary} ${mission.diagnosis ?? ""}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [filteredByControls, query]);
  const activeCount = displayMissions.filter(
    (mission) => !["completed", "rejected"].includes(mission.status),
  ).length;
  const reviewCount = displayMissions.filter((mission) => mission.status === "under-review").length;
  const executionCount = displayMissions.filter((mission) => mission.status === "executing").length;
  const completedCount = displayMissions.filter((mission) => mission.status === "completed").length;
  // production 下统计真实 Mission 数据；demo 保持 fixture agents 的演示口径。
  const participatingAgentCount =
    runtimeMode === "production"
      ? new Set(
          displayMissions
            .filter((mission) => !["completed", "rejected"].includes(mission.status))
            .map((mission) => mission.leadAgentId)
            .filter((id) => id !== ""),
        ).size
      : agents.filter((agent) => agent.currentMissionId).length;
  const resolutionMinutes = displayMissions
    .filter((mission) => mission.status === "completed")
    .map(
      (mission) =>
        (new Date(mission.updatedAt).getTime() - new Date(mission.createdAt).getTime()) / 60_000,
    )
    .filter((minutes) => Number.isFinite(minutes) && minutes >= 0);
  const averageResolutionMinutes = resolutionMinutes.length
    ? resolutionMinutes.reduce((total, minutes) => total + minutes, 0) / resolutionMinutes.length
    : null;
  const selectView = (nextView: MissionView) => {
    if (nextView === "list") setQuery("");
    setView(nextView);
  };
  const focusMission =
    (runtimeMode === "demo" && filtered.find((mission) => mission.id === featuredMission.id)) ||
    filtered[0];
  const filterCount =
    Number(severity !== "all") + Number(leadAgentId !== "all") + Number(!!turbineScope);
  const scopeControl = (
    <div className="mission-pills" role="group" aria-label="Mission 范围">
      <button aria-pressed={scope === "active"} onClick={() => setScope("active")}>
        活跃
      </button>
      <button aria-pressed={scope === "all"} onClick={() => setScope("all")}>
        全部 Mission
      </button>
    </div>
  );
  const queryBlocked =
    missionState.lifecycle === "initial-loading" || missionState.lifecycle === "error-no-data";
  const resetMissionFilters = () => {
    setQuery("");
    setScope("all");
    setSeverity("all");
    setLeadAgentId("all");
    setTurbineScope(null);
  };

  const renderColumn = (column: (typeof columns)[number]) => {
    const items = filtered.filter((mission) => mission.status === column.status);
    if (!items.length && additionalColumns.includes(column)) return null;
    return (
      <section className="card kanban-column" key={column.status} aria-label={column.label}>
        <header title={column.description}>
          <h2>{column.label}</h2>
          <span>{items.length}</span>
        </header>
        <div className="kanban-column__body">
          {items.map((mission) => (
            <MissionCard
              key={mission.id}
              mission={mission}
              focused={mission.id === focusMission?.id}
              expanded={expanded}
            />
          ))}
          {!items.length && (
            <div className="kanban-empty">
              <Sparkles size={20} />
              <span>暂无 Mission</span>
            </div>
          )}
        </div>
      </section>
    );
  };

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/missions" pageHealth={pageHealth}>
      <div className="mission-center">
        <PageHeader
          title="Mission 中心"
          description="跟踪多 Agent 从异常发现、诊断决策到运维执行的完整闭环生命周期"
          breadcrumb={["AI 运营", "Mission 中心"]}
          actions={
            <>
              {!queryBlocked && (
                <div className="mission-toolbar">
                  {view !== "list" && (
                    <>
                      <label className="search-field">
                        <Search size={14} />
                        <input
                          value={query}
                          onChange={(event) => setQuery(event.target.value)}
                          placeholder="搜索 Mission、机组…"
                          aria-label="搜索 Mission"
                        />
                      </label>
                      {scopeControl}
                    </>
                  )}
                  <Button
                    size="sm"
                    aria-expanded={filtersOpen}
                    aria-controls="mission-filters"
                    onClick={() => setFiltersOpen((open) => !open)}
                  >
                    <SlidersHorizontal size={14} /> 筛选{filterCount > 0 ? ` (${filterCount})` : ""}
                  </Button>
                  <div className="mission-pills" role="group" aria-label="Mission 视图切换">
                    {viewOptions.map(({ value, label, icon: Icon }) => (
                      <button
                        key={value}
                        title={label}
                        aria-label={label}
                        aria-pressed={view === value}
                        onClick={() => selectView(value)}
                      >
                        <Icon size={15} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="mission-actions">
                <span
                  title={
                    runtimeMode === "production"
                      ? "创建受控 Mission"
                      : "演示环境未连接 Mission 写入后端"
                  }
                >
                  <Button
                    variant={focusMission ? "secondary" : "primary"}
                    disabled={
                      runtimeMode !== "production" ||
                      missionState.health !== "ready" ||
                      alarmState.health !== "ready"
                    }
                    aria-describedby="create-mission-help"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus size={15} /> 创建 Mission
                  </Button>
                </span>
                <span id="create-mission-help" className="sr-only">
                  {runtimeMode === "production"
                    ? "创建命令将写入权威后端并启动受控分析。"
                    : "创建 Mission 在当前只读演示环境中不可用，因为尚未连接写入后端。"}
                </span>
                {focusMission && (
                  <a
                    className="button button--primary button--md"
                    href={`/missions/${encodeURIComponent(focusMission.id)}`}
                  >
                    <span>打开焦点任务 {focusMission.id}</span>
                    <ArrowRight size={16} />
                  </a>
                )}
              </div>
            </>
          }
        />

        {queryBlocked ? (
          <QueryStateNotice
            state={missionState}
            target="Mission 台账"
            impact="Mission 数量、阶段、筛选结果与创建入口"
            onRetry={() => void missionQuery.refetch()}
          />
        ) : (
          <>
            <QueryStateNotice
              state={missionState}
              target="Mission 台账"
              impact="现有 Mission 内容"
              onRetry={() => void missionQuery.refetch()}
            />
            {runtimeMode === "production" ? (
              <QueryStateNotice
                state={alarmState}
                target="Mission 创建所需的告警数据"
                impact="创建入口"
                onRetry={() => void alarmQuery.refetch()}
                partial
              />
            ) : null}

            {diagnosisIntent ? (
              <section className="controlled-entry-note" role="status">
                <ShieldCheck size={16} />
                <span>
                  <strong>已打开受控诊断入口</strong>
                  <small>
                    资产范围：{turbineScope ?? "未指定"}。
                    {runtimeMode === "production"
                      ? "可从未关联告警创建持久化 Mission，并启动受控 Agent 分析。"
                      : "演示模式只展示现有诊断 Mission，不会假启动 Agent 流程。"}
                  </small>
                </span>
                <Button
                  variant="ghost"
                  onClick={() => setDiagnosisIntent(false)}
                  aria-label="关闭受控入口提示"
                >
                  <X size={14} />
                </Button>
              </section>
            ) : null}

            <section className="mission-summary" aria-label="Mission 运行指标">
              <div className="card">
                <small>活跃 Mission</small>
                <strong>{activeCount}</strong>
              </div>
              <div className="card">
                <small>等待人工审核</small>
                <strong className="warning-text">{reviewCount}</strong>
              </div>
              <div className="card">
                <small>参与 Agent</small>
                <strong>{participatingAgentCount}</strong>
              </div>
              <div className="card">
                <small>已完成 Mission</small>
                <strong className="success-text">{completedCount}</strong>
              </div>
              <div className="card" aria-describedby="mission-duration-note">
                <small>平均解决时长</small>
                <strong>
                  {runtimeMode === "production"
                    ? averageResolutionMinutes === null
                      ? "—"
                      : formatResolutionDuration(averageResolutionMinutes)
                    : "4h 18m"}
                </strong>
              </div>
            </section>

            <section
              className="card mission-filters"
              id="mission-filters"
              hidden={!filtersOpen}
              aria-label="Mission 筛选条件"
            >
              <label>
                <span className="sr-only">按严重程度筛选</span>
                <select
                  className="select-field"
                  value={severity}
                  onChange={(event) => setSeverity(event.target.value as SeverityFilter)}
                >
                  <option value="all">严重度 · 全部</option>
                  {severityOptions.map((option) => (
                    <option value={option} key={option}>
                      严重度 · {localizedSeverityLabel(option)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">按主导 Agent 筛选</span>
                <select
                  className="select-field"
                  value={leadAgentId}
                  onChange={(event) => setLeadAgentId(event.target.value)}
                >
                  <option value="all">主导 Agent · 全部</option>
                  {leadOptions.map((agent) => (
                    <option value={agent.id} key={agent.id}>
                      主导 Agent · {agentDisplayName(agent.id, agent.shortName)}
                    </option>
                  ))}
                </select>
              </label>

              {view === "kanban" && (
                <label className="mission-detail-toggle">
                  <input
                    type="checkbox"
                    checked={expanded}
                    onChange={(event) => setExpanded(event.target.checked)}
                  />
                  显示诊断和更新时间
                </label>
              )}
              {turbineScope && (
                <Button variant="secondary" onClick={() => setTurbineScope(null)}>
                  机组 {turbineScope}
                  <X size={12} />
                </Button>
              )}
              <Button
                size="sm"
                disabled={!query && !filterCount && scope === "all"}
                onClick={resetMissionFilters}
              >
                重置筛选
              </Button>
            </section>

            {displayMissions.length === 0 ? (
              <EmptyState
                icon={<GitBranch size={22} />}
                title="当前范围内没有 Mission"
                description="权威 Mission 台账已成功返回空结果；这不是加载或服务错误。"
              />
            ) : filtered.length === 0 && view !== "list" ? (
              <EmptyState
                icon={<Search size={22} />}
                title="筛选结果为空"
                description="Mission 台账中存在记录，但当前搜索或筛选条件没有匹配项。"
                action={
                  <Button variant="secondary" onClick={resetMissionFilters}>
                    清除筛选
                  </Button>
                }
              />
            ) : view === "kanban" ? (
              <section className="mission-kanban" aria-label="Mission 状态看板">
                {primaryColumns.map(renderColumn)}
                <div className="kanban-outcomes">
                  {renderColumn(completedColumn)}
                  {additionalColumns.map(renderColumn)}
                </div>
              </section>
            ) : view === "list" ? (
              <MissionList
                items={filteredByControls}
                filterControls={scopeControl}
                focusedId={focusMission?.id}
              />
            ) : (
              <MissionTimeline items={filtered} />
            )}
          </>
        )}
        <div className="mission-ledger-meta">
          <RuntimeHealthBadge health={pageHealth} />
          <span>
            {missionState.hasData
              ? `${activeCount} 活跃 · ${reviewCount} 待审核 · ${executionCount} 执行中 · ${completedCount} 已完成`
              : "等待 Mission 权威台账"}
          </span>
          {!queryBlocked && view !== "list" && (
            <span role="status">共 {filtered.length} 个 Mission</span>
          )}
          {!queryBlocked && (
            <span id="mission-duration-note">
              平均解决时长 ·{" "}
              {runtimeMode === "production"
                ? averageResolutionMinutes === null
                  ? "暂无已闭环 Mission，无法计算"
                  : `基于 ${resolutionMinutes.length} 个已闭环 Mission 计算`
                : "较 7 日均值下降 12%"}
            </span>
          )}
        </div>
      </div>
      {createOpen && !queryBlocked ? (
        <CreateMissionDrawer
          alarms={alarmQuery.data?.data ?? []}
          preferredTurbineId={turbineScope}
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            await Promise.all([missionQuery.refetch(), alarmQuery.refetch()]);
          }}
        />
      ) : null}
    </AppShell>
  );
}
