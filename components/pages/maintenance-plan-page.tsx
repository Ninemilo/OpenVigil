"use client";

import { useState } from "react";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CircleGauge,
  Copy,
  FilterX,
  Package,
  Search,
  Waves,
} from "lucide-react";
import { DataTable } from "@/components/data-display/data-table";
import { StatusBadge } from "@/components/data-display/status-badge";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { Button, EmptyState } from "@/components/ui/primitives";
import { featuredWorkOrderId } from "@/lib/maintenance-plan-data";
import { hasCriticalConflict, isActivePlan } from "@/lib/maintenance-plans/assessment";
import type { MaintenancePlan } from "@/lib/maintenance-plans/contracts";
import { maintenancePlanSearchText } from "@/lib/maintenance-plans/query";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import { PlanCalendar } from "./maintenance-plan-calendar";
import { PlanDetail } from "./maintenance-plan-detail";
import {
  ConflictCount,
  PlanStatus,
  formatDate,
  formatTime,
  resourceStateLabels,
  riskLabels,
  statusLabels,
  windowLabels,
  windowTones,
} from "./maintenance-plan-display";
import { ScheduleEditor } from "./maintenance-schedule-editor";
import { defaultPlanFilters, useMaintenancePlans } from "./use-maintenance-plans";

import styles from "./maintenance-plan-page.module.css";

type ViewMode = "calendar" | "list";

const planColumns: readonly LegacyColumnDef<MaintenancePlan, unknown>[] = [
  {
    accessorKey: "startsAt",
    header: "日期 / 时段",
    cell: ({ row }) => (
      <span>
        {formatDate(row.original.startsAt)}
        <small>
          {formatTime(row.original.startsAt)}–{formatTime(row.original.endsAt)}
        </small>
      </span>
    ),
  },
  {
    accessorKey: "turbineId",
    header: "机组",
    cell: ({ row }) => <strong>{row.original.turbineId}</strong>,
  },
  {
    id: "plan",
    header: "作业内容",
    accessorFn: (plan) => `${plan.turbineId} ${plan.issue} ${plan.workOrderId}`,
    cell: ({ row }) => (
      <span>
        <strong>{row.original.issue}</strong>
        <small>{row.original.workOrderId}</small>
      </span>
    ),
  },
  {
    id: "crew",
    header: "班组",
    accessorFn: (plan) => plan.crew.label,
    cell: ({ row }) => (
      <span>
        {row.original.crew.label}
        <small>{resourceStateLabels[row.original.crew.state]}</small>
      </span>
    ),
  },
  {
    id: "weather",
    header: "海况窗口",
    accessorFn: (plan) => plan.weather.state,
    cell: ({ row }) => (
      <span data-tone={windowTones[row.original.weather.state]}>
        {windowLabels[row.original.weather.state]}
      </span>
    ),
  },
  {
    accessorKey: "readinessPercent",
    header: "就绪度",
    cell: ({ row }) => <strong>{row.original.readinessPercent}%</strong>,
  },
  {
    id: "conflicts",
    header: "提示",
    accessorFn: (plan) => plan.conflicts.length,
    cell: ({ row }) => <ConflictCount plan={row.original} />,
  },
  { accessorKey: "status", header: "状态", cell: ({ row }) => <PlanStatus plan={row.original} /> },
];

function PlanSummary({ plans }: { plans: readonly MaintenancePlan[] }) {
  const activePlans = plans.filter(isActivePlan).length;
  const conflictPlans = plans.filter(hasCriticalConflict).length;
  const averageReadiness = plans.length
    ? Math.round(plans.reduce((total, plan) => total + plan.readinessPercent, 0) / plans.length)
    : 0;
  const nextSafeWindow = plans.find(
    (plan) => plan.weather.state === "suitable" && plan.status !== "completed",
  );

  return (
    <section className={styles.metricGrid} aria-label="维护计划摘要">
      <article className="card">
        <CalendarDays size={16} />
        <span>
          <small>筛选计划</small>
          <strong>{plans.length}</strong>
        </span>
      </article>
      <article className="card">
        <CheckCircle2 size={16} />
        <span>
          <small>可执行 / 执行中</small>
          <strong>{activePlans}</strong>
        </span>
      </article>
      <article className="card" data-tone={conflictPlans ? "critical" : "success"}>
        <AlertTriangle size={16} />
        <span>
          <small>关键冲突</small>
          <strong>{conflictPlans}</strong>
        </span>
      </article>
      <article className="card">
        <CircleGauge size={16} />
        <span>
          <small>平均就绪度</small>
          <strong>{averageReadiness}%</strong>
        </span>
      </article>
      <article className="card" data-tone={nextSafeWindow ? "success" : undefined}>
        <Waves size={16} />
        <span>
          <small>下一安全窗口</small>
          <strong>{nextSafeWindow ? formatDate(nextSafeWindow.startsAt) : "—"}</strong>
        </span>
      </article>
    </section>
  );
}

export function MaintenancePlanPage({ runtimeMode }: { runtimeMode: OpenVigilRuntimeMode }) {
  const { can } = useOpenVigilIdentity();
  const isProduction = runtimeMode === "production";
  const [view, setView] = useState<ViewMode>("calendar");
  const [filters, setFilters] = useState(defaultPlanFilters);
  const { query, status, risk, team, windowState } = filters;
  const { planQuery, visiblePlans, teamFacets, hasFilters, sourceLabel } = useMaintenancePlans(
    runtimeMode,
    filters,
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    isProduction ? null : featuredWorkOrderId,
  );
  const selectedPlan =
    visiblePlans.find((plan) => plan.workOrderId === selectedId) ?? visiblePlans[0] ?? null;

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/maintenance">
      <div className={styles.page} data-workspace="maintenance">
        <PageHeader
          eyebrow="运维执行"
          title="维护计划"
          description={
            <>
              <StatusBadge
                value={planQuery.isError ? "degraded" : "healthy"}
                label={
                  planQuery.isError
                    ? isProduction
                      ? "生产排程不可用"
                      : "降级快照"
                    : isProduction
                      ? "权威排程"
                      : "演示数据 · 只读"
                }
              />
              <span>把工单、天气窗口、班组、船舶、备件与工具编排到同一份可审计计划</span>
            </>
          }
          breadcrumb={["运维执行", "维护计划"]}
          actions={
            <>
              {can("view.resources") ? (
                <a className="button button--secondary button--md" href="/resources">
                  <Package size={14} /> 资源中心
                </a>
              ) : null}
              <a className="button button--primary button--md" href="/work-orders">
                工单中心 <ArrowRight size={16} />
              </a>
            </>
          }
        />
        {planQuery.isError ? (
          <div className={styles.error} role="alert">
            <span>
              {isProduction ? "维护计划读取失败" : "无法更新计划，正在显示演示快照"} ·{" "}
              {planQuery.error.message}
            </span>
            <Button
              size="sm"
              loading={planQuery.isFetching}
              onClick={() => void planQuery.refetch()}
            >
              重试
            </Button>
          </div>
        ) : null}

        <PlanSummary plans={visiblePlans} />

        <section className={`card ${styles.toolbar}`} aria-label="维护计划筛选">
          <label className={styles.searchBox}>
            <Search size={14} />
            <span className={styles.visuallyHidden}>搜索维护计划</span>
            <input
              type="search"
              maxLength={100}
              value={query}
              onChange={(event) => setFilters({ ...filters, query: event.target.value })}
              placeholder="搜索机组、工单、班组或作业内容..."
            />
          </label>
          <div className={styles.filters}>
            <label>
              <span>状态</span>
              <select
                value={status}
                onChange={(event) =>
                  setFilters({ ...filters, status: event.target.value as typeof status })
                }
              >
                <option value="all">全部状态</option>
                {Object.entries(statusLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>风险</span>
              <select
                value={risk}
                onChange={(event) =>
                  setFilters({ ...filters, risk: event.target.value as typeof risk })
                }
              >
                <option value="all">全部风险</option>
                {Object.entries(riskLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>班组</span>
              <select
                value={team}
                onChange={(event) => setFilters({ ...filters, team: event.target.value })}
              >
                <option value="all">全部班组</option>
                {team !== "all" && !teamFacets.some((facet) => facet.value === team) ? (
                  <option value={team}>{team}</option>
                ) : null}
                {teamFacets.map((facet) => (
                  <option key={facet.value} value={facet.value}>
                    {facet.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>窗口</span>
              <select
                value={windowState}
                onChange={(event) =>
                  setFilters({ ...filters, windowState: event.target.value as typeof windowState })
                }
              >
                <option value="all">全部窗口</option>
                {Object.entries(windowLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.resetButton}
              onClick={() => setFilters(defaultPlanFilters)}
              disabled={!hasFilters}
            >
              <FilterX size={14} /> 清除
            </button>
          </div>
          <div className={styles.viewToggle} role="group" aria-label="计划视图">
            <button
              type="button"
              aria-pressed={view === "calendar"}
              onClick={() => setView("calendar")}
            >
              日历
            </button>
            <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
              列表
            </button>
          </div>
        </section>

        {isProduction && can("work_order.schedule") ? (
          <ScheduleEditor plan={selectedPlan} readFailed={planQuery.isError} />
        ) : null}

        <div className={styles.workspace}>
          <section
            className={`card ${styles.schedulePanel}`}
            id="maintenance-schedule"
            aria-label="维护计划排程"
          >
            {view === "calendar" ? (
              <header className={styles.panelHeader}>
                <div>
                  <span>维护排程</span>
                  <h2>计划日历 · Asia/Shanghai</h2>
                </div>
                <small>
                  {visiblePlans.length}
                  {visiblePlans.length !== planQuery.data.meta.total
                    ? " / " + planQuery.data.meta.total
                    : null}{" "}
                  项计划
                </small>
              </header>
            ) : null}
            {!visiblePlans.length ? (
              <EmptyState
                icon={<Search size={20} />}
                title={
                  planQuery.isError
                    ? "计划暂不可用"
                    : planQuery.isFetching
                      ? "正在加载维护计划"
                      : hasFilters
                        ? "没有匹配计划"
                        : "暂无维护计划"
                }
                description={
                  planQuery.isError
                    ? "请重试读取计划。"
                    : planQuery.isFetching
                      ? "正在核对计划快照"
                      : hasFilters
                        ? "调整筛选条件或清除筛选后重试。"
                        : "当前范围内没有已排期的工单。"
                }
              />
            ) : view === "calendar" ? (
              <PlanCalendar
                plans={visiblePlans}
                selectedId={selectedPlan?.id}
                onSelect={setSelectedId}
              />
            ) : (
              <div className={styles.tableScroll}>
                <DataTable
                  quickFilters={<h2>计划清单</h2>}
                  columnPairs={{ readinessPercent: "conflicts" }}
                  data={visiblePlans}
                  columns={planColumns}
                  getRowId={(plan) => plan.id}
                  selectedRowId={selectedPlan?.id}
                  onRowActivate={(plan) => setSelectedId(plan.workOrderId)}
                  initialSorting={[{ id: "startsAt", desc: false }]}
                  pageSize={6}
                  searchTextForRow={maintenancePlanSearchText}
                  searchPlaceholder="在当前计划清单内搜索…"
                  bulkActions={[
                    {
                      label: "复制工单编号",
                      icon: <Copy size={14} />,
                      onActivate: (plans) =>
                        navigator.clipboard.writeText(
                          plans.map((plan) => plan.workOrderId).join("\n"),
                        ),
                    },
                  ]}
                  csvExport={{
                    filename: "openvigil-maintenance-plans.csv",
                    columns: [
                      { label: "计划ID", value: (plan) => plan.id },
                      { label: "工单", value: (plan) => plan.workOrderId },
                      { label: "机组", value: (plan) => plan.turbineId },
                      { label: "作业内容", value: (plan) => plan.issue },
                      { label: "开始时间", value: (plan) => plan.startsAt },
                      { label: "结束时间", value: (plan) => plan.endsAt },
                      { label: "状态", value: (plan) => statusLabels[plan.status] },
                      { label: "班组", value: (plan) => plan.crew.label },
                      { label: "就绪度", value: (plan) => plan.readinessPercent },
                    ],
                  }}
                />
                {selectedPlan ? (
                  <a className={styles.compactLink} href="#selected-plan">
                    查看 {selectedPlan.turbineId} 计划详情 <ArrowDown size={14} />
                  </a>
                ) : null}
              </div>
            )}
          </section>

          {selectedPlan ? (
            <PlanDetail key={selectedPlan.id} plan={selectedPlan} runtimeMode={runtimeMode} />
          ) : null}
        </div>
        <footer
          className={styles.demoNotice}
          aria-label={isProduction ? "生产排程来源" : "演示数据声明"}
        >
          <strong>{isProduction ? "受治理生产排程" : "确定性演示排程"}</strong>
          <span>{sourceLabel}</span>
          {!isProduction || planQuery.dataUpdatedAt ? (
            <span>{planQuery.data.meta.model.notice}</span>
          ) : null}
          <span role="status">
            {planQuery.isFetching
              ? "正在核对计划快照"
              : planQuery.isError
                ? "快照核对失败"
                : "计划快照已核对"}
          </span>
        </footer>
      </div>
    </AppShell>
  );
}
