"use client";

import type { ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  CircleGauge,
  Copy,
  Database,
  Filter,
  Info,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import { localizedStatusLabel } from "@/lib/ui-localization";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { DataTable } from "@/components/data-display/data-table";
import { StatusBadge } from "@/components/data-display/status-badge";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { Button, EmptyState } from "@/components/ui/primitives";
import {
  OperationStateNotice,
  QueryStateNotice,
  RuntimeHealthBadge,
} from "@/components/ui/query-state";
import { createIdempotencyKey } from "@/lib/api-client";
import styles from "./predictive-maintenance-page.module.css";
import {
  windows,
  type RiskFilter,
  type TrendFilter,
  riskLabels,
  trendLabels,
  riskTone,
} from "./predictive-maintenance-support";
import { assessmentColumns } from "./predictive-maintenance-columns";
import { usePredictiveMaintenance } from "./use-predictive-maintenance";

function MaintenanceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="button button--primary button--md" href={href}>
      {children}
    </a>
  );
}

export function PredictiveMaintenancePage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const {
    setSelectedId,
    timeWindow,
    setTimeWindow,
    riskFilter,
    setRiskFilter,
    trendFilter,
    setTrendFilter,
    inferenceOperation,
    assessmentsQuery,
    assessmentState,
    pageHealth,
    fleet,
    visible,
    selected,
    closedLoop,
    recommendation,
    trendData,
    matrix,
    fleetHighRisk,
    modelMeta,
    runOnlineInference,
  } = usePredictiveMaintenance({ runtimeMode });

  if (!selected || !recommendation) {
    const queryBlocked =
      assessmentState.lifecycle === "initial-loading" ||
      assessmentState.lifecycle === "error-no-data";
    const filteredEmpty =
      !queryBlocked &&
      (assessmentsQuery.data?.meta.total ?? 0) > 0 &&
      (riskFilter !== "all" || trendFilter !== "all");
    return (
      <AppShell
        runtimeMode={runtimeMode}
        activePath="/predictive-maintenance"
        pageHealth={pageHealth}
      >
        <PageHeader
          eyebrow="智能运维"
          title="预测性维护"
          description="在线状态评估仅来自通过治理门禁的模型部署。"
          breadcrumb={["智能运维", "预测性维护"]}
          meta={<RuntimeHealthBadge health={pageHealth} />}
        />
        {queryBlocked ? (
          <QueryStateNotice
            state={assessmentState}
            target="在线状态评估"
            impact="评估数量、证据排序、模型元数据与运行入口"
            onRetry={() => void assessmentsQuery.refetch()}
          />
        ) : (
          <EmptyState
            icon={<CircleGauge size={22} />}
            title={filteredEmpty ? "筛选结果为空" : "尚无成功的在线状态评估"}
            description={
              filteredEmpty
                ? "在线结果中存在记录，但当前风险或趋势筛选没有匹配项。"
                : "权威服务已成功返回空结果；请先登记并激活合格模型，再运行状态评估。"
            }
            action={
              filteredEmpty ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setRiskFilter("all");
                    setTrendFilter("all");
                  }}
                >
                  清除筛选
                </Button>
              ) : undefined
            }
          />
        )}
      </AppShell>
    );
  }

  const aboveThreshold = selected.anomalyScore >= 0.65;
  const isFiltered = riskFilter !== "all" || trendFilter !== "all";
  return (
    <AppShell
      runtimeMode={runtimeMode}
      activePath="/predictive-maintenance"
      pageHealth={pageHealth}
    >
      <div className={styles.page}>
        <PageHeader
          title="预测性维护"
          description={`用健康度、异常、告警与运营后果对 ${fleet.length} 台有状态结果的机组进行可解释优先级排序`}
          breadcrumb={["智能运维", "预测性维护"]}
          actions={
            <>
              <div className={styles.windowControl} role="group" aria-label="健康趋势时间窗口">
                {windows.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={timeWindow === item}
                    onClick={() => setTimeWindow(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
              {runtimeMode === "production" ? (
                <Button
                  onClick={() => void runOnlineInference()}
                  disabled={
                    inferenceOperation.lifecycle === "running" || assessmentState.health !== "ready"
                  }
                >
                  <RefreshCcw size={15} />
                  {inferenceOperation.lifecycle === "running" ? "评估中…" : "运行在线评估"}
                </Button>
              ) : null}
              <MaintenanceLink href="/health">查看设备健康矩阵</MaintenanceLink>
            </>
          }
        />
        <QueryStateNotice
          state={assessmentState}
          target="在线状态评估"
          impact="当前显示的证据排序与模型数据"
          onRetry={() => void assessmentsQuery.refetch()}
        />

        <OperationStateNotice
          state={inferenceOperation}
          target="在线评估"
          onRetry={() => void runOnlineInference()}
          onReconcile={() =>
            void runOnlineInference(
              inferenceOperation.operationKey ??
                createIdempotencyKey("predictive-assessment-reconcile"),
            )
          }
        />

        <section className={styles.modelNotice} aria-label="模型说明">
          <Info size={16} aria-hidden="true" />
          <p>
            <strong>{modelMeta.label}</strong> · {modelMeta.notice}
          </p>
          <StatusBadge
            value="info"
            label={`评估时间 ${modelMeta.evaluatedAt.replace("T", " ").slice(0, 16)}`}
          />
        </section>

        <section className={styles.heroGrid} aria-label={`${selected.turbineId} 预测摘要`}>
          <article className={styles.assetHero} data-risk={selected.matrixRisk}>
            <div className={styles.assetHeroTop}>
              <span>已选部件</span>
              <StatusBadge
                value={selected.matrixRisk}
                label={`${riskLabels[selected.matrixRisk]}风险`}
                tone={riskTone(selected.matrixRisk)}
              />
            </div>
            <div>
              <div className={styles.assetSelect} title="切换分析对象">
                <h2>{selected.turbineId}</h2>
                <ChevronDown size={16} aria-hidden="true" />
                <select
                  aria-label="分析对象"
                  value={selected.turbineId}
                  onChange={(event) => setSelectedId(event.target.value)}
                >
                  {fleet.map((item) => (
                    <option key={item.turbineId} value={item.turbineId}>
                      {item.turbineId} · {item.component}
                    </option>
                  ))}
                </select>
              </div>
              <p>
                {selected.component} · {selected.primaryFinding}
              </p>
            </div>
            <div className={styles.assetHealth}>
              <div className={styles.healthRing}>
                <b>{selected.componentHealth}</b>
                <small>/100</small>
              </div>
              <div>
                <strong>部件健康度 · {trendLabels[selected.trend]}</strong>
                <p>
                  {closedLoop ? "现场复测已回写" : `最近评估 ${selected.assessedAt.slice(11, 16)}`}{" "}
                  · 证据等级 {selected.evidenceBand}/5
                </p>
              </div>
            </div>
            <div className={styles.storyStatus} data-complete={closedLoop || undefined}>
              <strong>{recommendation.title}</strong> · {recommendation.detail}
            </div>
          </article>
          <div className={styles.metricGrid}>
            <article className={styles.metricCard}>
              <span>异常分数</span>
              <strong>{selected.anomalyScore.toFixed(2)}</strong>
              <p data-alert={aboveThreshold || undefined}>
                阈值 0.65 · 证据等级 {selected.evidenceBand}/5
              </p>
            </article>
            <article className={styles.metricCard}>
              <span>关联告警</span>
              <strong>{selected.activeAlarmCount}</strong>
              <p>权威告警记录 · 非寿命预测</p>
            </article>
            <article className={styles.metricCard}>
              <span>健康趋势</span>
              <strong data-trend={selected.trend}>{trendLabels[selected.trend]}</strong>
              <p>
                {selected.component}健康度 {selected.componentHealth} / 100
              </p>
            </article>
            <article className={styles.metricCard}>
              <span>{isFiltered ? "筛选内优先级" : "全场优先级"}</span>
              <strong className={styles.priority}>#{fleet.indexOf(selected) + 1}</strong>
              <p>{fleetHighRisk} 台高风险 · 基于状态证据</p>
            </article>
          </div>
        </section>

        {runtimeMode === "demo" ? (
          <section className={styles.chartGrid} aria-label="健康与异常趋势">
            <article className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h3>
                    {selected.component}健康趋势 ({timeWindow})
                  </h3>
                  <p>低于 75 进入退化观察区</p>
                </div>
                <StatusBadge
                  value={selected.trend}
                  label={trendLabels[selected.trend]}
                  tone={
                    selected.trend === "declining"
                      ? "warning"
                      : selected.trend === "improving"
                        ? "success"
                        : "info"
                  }
                />
              </div>
              <TimeSeriesChart
                dashboard
                signalColor="#0ea5e9"
                data={trendData.health}
                height={126}
                unit="pts"
                threshold={75}
                primaryName="健康分数"
              />
            </article>
            <article className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h3>异常分数与 AI 事件轨迹</h3>
                  <p>
                    {selected.turbineId} · {timeWindow}{" "}
                    {timeWindow === "24H" && selected.turbineId === "WT-023" && !closedLoop
                      ? "SCADA anomaly-score 测点"
                      : "异常分数演变曲线"}
                  </p>
                </div>
                <StatusBadge
                  value={aboveThreshold ? "critical" : "normal"}
                  label={aboveThreshold ? "越过阈值" : "低于阈值"}
                />
              </div>
              <TimeSeriesChart
                dashboard
                signalColor="#f43f5e"
                data={trendData.anomaly}
                height={126}
                precision={2}
                unit="score"
                threshold={0.65}
                primaryName="异常分数"
              />
            </article>
          </section>
        ) : (
          <section className={styles.inferenceProvenance}>
            <div>
              <span>推理证据</span>
              <h3>权威在线预测记录</h3>
              <p>生产模式不生成合成趋势；这里只展示已持久化的本次推理来源。</p>
            </div>
            <dl>
              <div>
                <dt>模型</dt>
                <dd>{selected.modelId ?? modelMeta.id}</dd>
              </div>
              <div>
                <dt>部署</dt>
                <dd>{selected.deploymentId ?? "—"}</dd>
              </div>
              <div>
                <dt>特征时点</dt>
                <dd>{selected.featureObservedAt ?? selected.assessedAt}</dd>
              </div>
              <div>
                <dt>推理延迟</dt>
                <dd>{selected.latencyMs ?? 0} ms</dd>
              </div>
            </dl>
          </section>
        )}

        <section className={styles.analysisGrid} aria-label="风险分析">
          <article className={styles.panel}>
            <div className={styles.panelHeader}>
              <div>
                <span>证据 × 后果</span>
                <h3>{isFiltered ? "已筛选" : "全场"}部件风险矩阵 (5 × 5)</h3>
              </div>
              <div className={styles.matrixLegend}>
                <i data-risk="low" />低 <i data-risk="medium" />中 <i data-risk="high" />高{" "}
                <i data-risk="critical" />
                严重
              </div>
            </div>
            <div
              className={styles.matrixGrid}
              role="group"
              aria-label="按证据等级和后果等级选择机组"
            >
              {matrix.flat().map(({ consequence, evidence, risk, records }) => {
                const current = records.find((item) => item.turbineId === selected.turbineId);
                const label = `证据等级 ${evidence}，后果 ${consequence}，${records.length} 台机组`;
                const single = records.length === 1 ? records[0] : undefined;
                return (
                  <div
                    key={`${consequence}-${evidence}`}
                    className={styles.matrixCell}
                    data-risk={risk}
                    data-active={current ? true : undefined}
                  >
                    <span className={styles.coordinate}>
                      E{evidence}·C{consequence}
                    </span>
                    {records.length > 0 && (
                      <span className={styles.count}>
                        {records.length}
                        {records.length > 1 && <ChevronDown aria-hidden="true" size={12} />}
                      </span>
                    )}
                    {single ? (
                      <button
                        type="button"
                        aria-pressed={Boolean(current)}
                        aria-label={`选择 ${single.turbineId} ${single.component}`}
                        title={`${label} · ${single.component}`}
                        onClick={() => setSelectedId(single.turbineId)}
                      >
                        {single.turbineId}
                      </button>
                    ) : records.length > 1 ? (
                      <>
                        {current && <span className={styles.cellId}>{current.turbineId}</span>}
                        <select
                          aria-label={label}
                          title="选择机组"
                          value={current?.turbineId ?? ""}
                          onChange={(event) => setSelectedId(event.target.value)}
                        >
                          <option value="" disabled>
                            选择机组
                          </option>
                          {records.map((item) => (
                            <option key={item.turbineId} value={item.turbineId}>
                              {item.turbineId} · {item.component}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </article>
          <aside className={styles.explanation} aria-label="评分依据">
            <span>风险可解释性</span>
            <h3>{selected.turbineId} 评分依据</h3>
            <div className={styles.explainScore}>
              <div>
                <small>证据等级</small>
                <strong>{selected.evidenceBand} / 5</strong>
              </div>
              <div>
                <small>后果等级</small>
                <strong>{selected.consequenceBand} / 5</strong>
              </div>
              <div>
                <small>矩阵分数</small>
                <strong data-risk={selected.matrixRisk}>{selected.riskScore} / 25</strong>
              </div>
            </div>
            <ol className={styles.evidenceList}>
              <li>
                <strong>01 · 健康评估</strong>
                <p>
                  {selected.component} {selected.componentHealth}/100，趋势
                  {trendLabels[selected.trend]}
                </p>
              </li>
              <li>
                <strong>02 · 异常证据</strong>
                <p>
                  异常分数 {selected.anomalyScore.toFixed(2)}，证据等级 {selected.evidenceBand}/5
                </p>
              </li>
              <li>
                <strong>03 · 运营后果</strong>
                <p>
                  {selected.activeAlarmCount} 条活跃告警 · 机组状态{" "}
                  {localizedStatusLabel(selected.turbineStatus)}
                </p>
              </li>
            </ol>
            <MaintenanceLink href={`/turbines/${selected.turbineId}`}>
              打开数字资产 <ArrowRight size={14} />
            </MaintenanceLink>
          </aside>
        </section>

        <section className={styles.rankingPanel} aria-label="维护优先级排名">
          <div className={styles.panelHeader}>
            <div>
              <h3>{fleet.length} 台机组维护优先级排名</h3>
              <p>默认按风险优先分降序排列 · 点击行切换上方分析对象</p>
            </div>
            <StatusBadge
              value={assessmentState.health}
              label={
                assessmentState.lifecycle === "error-stale"
                  ? "Stale · 刷新失败"
                  : assessmentsQuery.isFetching
                    ? "同步中"
                    : assessmentState.health === "stale"
                      ? "数据已过期"
                      : "API 已同步"
              }
              tone={
                assessmentState.health === "stale"
                  ? "warning"
                  : assessmentsQuery.isFetching
                    ? "info"
                    : "success"
              }
            />
          </div>
          <div className={styles.tableScroll}>
            <DataTable
              data={visible}
              columns={assessmentColumns}
              getRowId={(assessment) => assessment.turbineId}
              selectedRowId={selected.turbineId}
              onRowActivate={(assessment) => setSelectedId(assessment.turbineId)}
              initialSorting={[{ id: "priorityScore", desc: true }]}
              pageSize={8}
              emptyMessage="没有匹配的预测评估"
              searchTextForRow={(assessment) =>
                `${assessment.turbineId} ${assessment.component} ${assessment.primaryFinding}`
              }
              searchPlaceholder="搜索机组、部件或发现…"
              quickFilters={
                <div className={styles.filters}>
                  <label>
                    <Filter size={14} />
                    <select
                      aria-label="筛选风险"
                      value={riskFilter}
                      onChange={(event) => setRiskFilter(event.target.value as RiskFilter)}
                    >
                      <option value="all">全部风险</option>
                      <option value="critical">严重风险</option>
                      <option value="high">高风险</option>
                      <option value="medium">中风险</option>
                      <option value="low">低风险</option>
                    </select>
                  </label>
                  <label>
                    <Activity size={14} />
                    <select
                      aria-label="筛选趋势"
                      value={trendFilter}
                      onChange={(event) => setTrendFilter(event.target.value as TrendFilter)}
                    >
                      <option value="all">全部趋势</option>
                      <option value="declining">下降</option>
                      <option value="stable">稳定</option>
                      <option value="improving">改善</option>
                    </select>
                  </label>
                  <span>
                    {visible.length} / {assessmentsQuery.data?.meta.total ?? fleet.length} 台风机
                  </span>
                </div>
              }
              bulkActions={[
                {
                  label: "复制机组编号",
                  icon: <Copy size={14} aria-hidden="true" />,
                  onActivate: (assessments) =>
                    navigator.clipboard.writeText(
                      assessments.map((assessment) => assessment.turbineId).join("\n"),
                    ),
                },
              ]}
              csvExport={{
                filename: "openvigil-predictive-assessments.csv",
                columns: [
                  { label: "机组", value: (assessment) => assessment.turbineId },
                  { label: "部件", value: (assessment) => assessment.component },
                  { label: "优先分", value: (assessment) => assessment.priorityScore },
                  { label: "部件健康度", value: (assessment) => assessment.componentHealth },
                  {
                    label: "证据等级",
                    value: (assessment) => assessment.evidenceBand,
                  },
                  { label: "异常分数", value: (assessment) => assessment.anomalyScore },
                  { label: "矩阵风险", value: (assessment) => assessment.matrixRisk },
                ],
              }}
            />
          </div>
        </section>

        <footer className={styles.methodFooter}>
          <div>
            <RuntimeHealthBadge health={pageHealth} />
            <span>
              <strong>
                {runtimeMode === "production" ? "在线评估" : "隔离演示"} ·{" "}
                {closedLoop ? "维护后" : "监测中"}
              </strong>
              {runtimeMode === "production" ? "Schema 已校验 · 结果已持久化" : "确定性数据 · 只读"}
            </span>
          </div>

          <div>
            <CalendarClock size={15} />
            <span>
              <strong>{runtimeMode === "production" ? "最近评估" : "固定评估时点"}</strong>
              {modelMeta.evaluatedAt}
            </span>
          </div>
          <div>
            <Database size={15} />
            <span>
              <strong>数据来源 · {fleet.length} 台机组的最新良好质量特征</strong>
              {runtimeMode === "production"
                ? "良好质量 SCADA、告警、资产健康与受治理外部推理"
                : "SCADA、告警、健康与维护演示数据"}
            </span>
          </div>
          <div>
            <ShieldCheck size={15} />
            <span>
              <strong>运行边界</strong>
              {runtimeMode === "production"
                ? "受治理状态评估、无自动控制、输出契约失败关闭"
                : "隔离的确定性状态演示、无自动控制、只读 API"}
            </span>
          </div>
        </footer>
      </div>
    </AppShell>
  );
}
