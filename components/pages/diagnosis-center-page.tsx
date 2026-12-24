"use client";

import { evidenceItems, featuredMission } from "@/lib/operations-data";
import { localizedStatusLabel } from "@/lib/ui-localization";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Check,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  CircleGauge,
  Database,
  ExternalLink,
  FileSearch,
  Filter,
  X,
  LockKeyhole,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { StatusBadge } from "@/components/data-display/status-badge";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import styles from "./diagnosis-center-page.module.css";
import {
  type StatusFilter,
  type RiskFilter,
  statusLabels,
  riskLabels,
  riskTone,
  statusTone,
  sourceLabels,
} from "./diagnosis-center-support";
import { useDiagnosisCenter } from "./use-diagnosis-center";

export function DiagnosisCenterPage({ runtimeMode }: { runtimeMode: OpenVigilRuntimeMode }) {
  const {
    isProduction,
    setSelectedId,
    query,
    setQuery,
    statusFilter,
    setStatusFilter,
    riskFilter,
    setRiskFilter,
    setSelectedBenchmarkReplayId,
    revealBenchmarkTruth,
    setRevealBenchmarkTruth,
    benchmarkDiagnosisQuery,
    benchmarkDiagnoses,
    selectedBenchmarkDiagnosis,
    diagnosisQuery,
    records,
    selected,
    highRiskCount,
    reviewCount,
    topCandidate,
  } = useDiagnosisCenter({ runtimeMode });

  // Production Missions can report confidence without a separate evidence support score.
  const supportTotal = selected?.candidates.every((item) =>
    Number.isFinite(item.supportScorePercent),
  )
    ? selected.candidates.reduce((sum, item) => sum + item.supportScorePercent, 0)
    : null;
  const waiting = diagnosisQuery.isFetching && !records.length;

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/diagnosis">
      <div className={styles.page}>
        <PageHeader
          title="智能诊断中心"
          description="从异常接入到差分诊断、Agent 协作与 HITL 人工门禁，用结构化证据解释每一条诊断结论"
          breadcrumb={["智能运维", "智能诊断中心"]}
          actions={
            <>
              <StatusBadge
                value="info"
                label={`${isProduction ? "生产 Mission 诊断" : "确定性演示"} · ${diagnosisQuery.data.meta.total} 条权威诊断`}
                tone="info"
              />
              {isProduction ? (
                selected?.missionId ? (
                  <a
                    className="button button--primary button--md"
                    href={`/missions/${selected.missionId}`}
                  >
                    查看 {selected.turbineId} Mission <ArrowRight size={16} />
                  </a>
                ) : null
              ) : (
                <a
                  className="button button--primary button--md"
                  href={`/missions/${featuredMission.id}`}
                >
                  查看 {featuredMission.turbineId} Mission <ArrowRight size={16} />
                </a>
              )}
            </>
          }
        />
        {diagnosisQuery.isError ? (
          <div className={styles.errorBanner} role="status">
            <AlertTriangle size={15} /> 诊断 API 暂不可用；
            {isProduction ? "生产模式不会回退到演示诊断。" : "当前显示内置只读快照。"}
            <button
              type="button"
              className="button button--secondary button--sm"
              disabled={diagnosisQuery.isFetching}
              onClick={() => void diagnosisQuery.refetch()}
            >
              重试
            </button>
          </div>
        ) : null}

        <div className={styles.workspace}>
          <aside className={styles.rail}>
            <section className={styles.inboxPanel} aria-label="机组诊断记录">
              <div className={styles.panelHeader}>
                <h2>诊断收件箱</h2>
                <span
                  className={styles.syncState}
                  data-fetching={diagnosisQuery.isFetching || undefined}
                >
                  {diagnosisQuery.isFetching
                    ? "同步中"
                    : `${diagnosisQuery.data.meta.filteredTotal} 条`}
                </span>
              </div>
              <div className={styles.recordList}>
                {records.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    className={
                      record.turbineId === selected?.turbineId ? styles.selectedRecord : undefined
                    }
                    onClick={() => setSelectedId(record.turbineId)}
                    aria-pressed={record.turbineId === selected?.turbineId}
                  >
                    <span className={styles.recordTopline}>
                      <strong>{record.turbineId}</strong>
                      <StatusBadge
                        value={record.risk}
                        label={riskLabels[record.risk]}
                        tone={riskTone(record.risk)}
                        compact
                      />
                    </span>
                    <span className={styles.recordHeadline} title={record.headline}>
                      {record.headline}
                    </span>
                    <span className={styles.recordMeta}>
                      <span>{statusLabels[record.status]}</span>
                      <span>
                        异常 {record.anomaly.anomalyScore.toFixed(2)} · 置信{" "}
                        {record.overallConfidencePercent}%
                      </span>
                    </span>
                  </button>
                ))}
                {!records.length ? (
                  <div className={styles.emptyState}>
                    <Search size={20} />
                    <strong>{waiting ? "正在读取诊断记录…" : "没有匹配的诊断记录"}</strong>
                  </div>
                ) : null}
              </div>
            </section>
            <section className={styles.toolbar} aria-label="诊断筛选">
              <h2>诊断筛选</h2>
              <label className={styles.assetSelect}>
                <span>分析对象</span>
                <select
                  aria-label="分析对象"
                  value={selected?.turbineId ?? ""}
                  disabled={!records.length}
                  onChange={(event) => setSelectedId(event.target.value)}
                >
                  {records.length ? (
                    records.map((record) => (
                      <option key={record.turbineId} value={record.turbineId}>
                        {record.turbineId} · {record.headline}
                      </option>
                    ))
                  ) : (
                    <option value="">无匹配资产</option>
                  )}
                </select>
              </label>
              <label className={styles.searchBox}>
                <Search size={15} aria-hidden="true" />
                <input
                  aria-label="搜索诊断记录"
                  placeholder="搜索机组、发现或故障模式…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className={styles.filterSelect}>
                <Filter size={14} aria-hidden="true" />
                <select
                  aria-label="按诊断状态筛选"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                >
                  <option value="all">全部状态</option>
                  {Object.entries(statusLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.filterSelect}>
                <CircleGauge size={14} aria-hidden="true" />
                <select
                  aria-label="按风险筛选"
                  value={riskFilter}
                  onChange={(event) => setRiskFilter(event.target.value as RiskFilter)}
                >
                  <option value="all">全部风险</option>
                  {Object.entries(riskLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}风险
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.toolbarStats}>
                <span>
                  <strong>{highRiskCount}</strong> 高风险
                </span>
                <span>
                  <strong>{reviewCount}</strong> 人工复核
                </span>
                <span>
                  <strong>{records.length}</strong> / {diagnosisQuery.data.meta.total}
                </span>
              </div>
              <a href="#diagnosis-model" className={styles.replayLink}>
                <Database size={14} /> 模型说明与 CARE 回放 <ArrowRight size={13} />
              </a>
            </section>
          </aside>

          {selected && topCandidate ? (
            <section className={styles.detailPanel} aria-label={`${selected.turbineId} 诊断详情`}>
              <section className={styles.detailHero}>
                <div className={styles.heroCopy}>
                  <div className={styles.heroTitleRow}>
                    <span className={styles.heroEyebrow}>{selected.id}</span>
                    <StatusBadge
                      value={selected.status}
                      label={statusLabels[selected.status]}
                      tone={statusTone(selected.status)}
                    />
                    <StatusBadge
                      value={selected.risk}
                      label={`${riskLabels[selected.risk]}风险`}
                      tone={selected.risk === "high" ? "critical" : riskTone(selected.risk)}
                    />
                  </div>
                  <h2>
                    {selected.turbineId} · {selected.headline}
                  </h2>
                  <p>
                    主候选：{topCandidate.faultMode}
                    {Number.isFinite(topCandidate.supportScorePercent) && (
                      <> · 证据支持率 {topCandidate.supportScorePercent}%</>
                    )}{" "}
                    · 结论置信度 {selected.overallConfidencePercent}%
                  </p>
                  <div className={styles.heroActions}>
                    {selected.missionId ? (
                      <a
                        className="button button--primary button--sm"
                        href={`/missions/${selected.missionId}`}
                      >
                        查看现有 Mission <ArrowRight size={13} />
                      </a>
                    ) : (
                      <button
                        className="button button--secondary button--sm"
                        type="button"
                        disabled
                        title="当前诊断未关联 Mission"
                      >
                        未关联 Mission
                      </button>
                    )}
                    <a
                      className="button button--secondary button--sm"
                      href={`/turbines/${selected.turbineId}`}
                    >
                      打开数字资产
                    </a>
                  </div>
                </div>
                <div className={styles.heroMetrics}>
                  <span>
                    <small>健康度</small>
                    <strong data-risk={selected.risk}>{selected.healthScore}</strong>
                  </span>
                  <span>
                    <small>异常分数</small>
                    <strong>{selected.anomaly.anomalyScore.toFixed(2)}</strong>
                  </span>
                  <span>
                    <small>引用证据</small>
                    <strong>{selected.citations.length}</strong>
                  </span>
                </div>
              </section>

              <div className={styles.summaryGrid}>
                <article className={styles.anomalyPanel}>
                  <div className={styles.sectionHeader}>
                    <h3>
                      {selected.anomaly.source === "scada-anomaly"
                        ? "SCADA 异常输入摘要"
                        : sourceLabels[selected.anomaly.source]}
                    </h3>
                    <StatusBadge
                      value={
                        selected.anomaly.anomalyScore >= selected.anomaly.threshold
                          ? "warning"
                          : "normal"
                      }
                      label={`分数 ${selected.anomaly.anomalyScore.toFixed(2)}`}
                      compact
                    />
                  </div>
                  <p className={styles.anomalySummary}>{selected.anomaly.summary}</p>
                  <div className={styles.signalGrid}>
                    {selected.anomaly.signals.map((signal) => {
                      const relative = signal.unit.startsWith("% ");
                      return (
                        <div key={signal.id} data-abnormal={signal.abnormal || undefined}>
                          <span>{signal.label}</span>
                          <strong>
                            {relative
                              ? `${signal.value > 0 ? "+" : ""}${signal.value}%`
                              : `${signal.value} ${signal.unit}`}
                          </strong>
                          <small>
                            基线 {signal.baseline} ·{" "}
                            {relative && signal.deltaPercent === signal.value
                              ? signal.unit.slice(2)
                              : `${signal.deltaPercent > 0 ? "+" : ""}${signal.deltaPercent}%`}
                          </small>
                        </div>
                      );
                    })}
                  </div>
                </article>

                <article className={styles.gatePanel} data-state={selected.gate.state}>
                  <div className={styles.sectionHeader}>
                    <h3>
                      <LockKeyhole size={16} /> 风险与 HITL 门禁
                    </h3>
                    {selected.gate.decisionStatus ? (
                      <div className={styles.gateStateRow}>
                        <span>决策 · {localizedStatusLabel(selected.gate.decisionStatus)}</span>
                        <span>
                          工单 ·{" "}
                          {selected.gate.workOrderStatus
                            ? localizedStatusLabel(selected.gate.workOrderStatus)
                            : "—"}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <div className={styles.gateMessage}>
                    <strong>{selected.gate.title}</strong> · {selected.gate.explanation}
                  </div>
                  <div className={styles.gateColumns}>
                    <div>
                      <span>允许操作</span>
                      <ul>
                        {selected.gate.allowedActions.map((item) => (
                          <li key={item}>
                            <Check size={12} /> {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <span>受限操作</span>
                      <ul>
                        {selected.gate.blockedActions.map((item) => (
                          <li key={item}>
                            <X size={12} /> {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </article>
              </div>

              <section className={styles.differentialPanel}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h3>结构化鉴别诊断（候选故障模式）</h3>
                    <p>支持证据、反证与下一步处置边界</p>
                  </div>
                  <StatusBadge
                    value="summary"
                    tone={supportTotal === 100 ? "success" : "info"}
                    label={
                      supportTotal !== null
                        ? `支持分合计 ${supportTotal}%`
                        : `${selected.candidates.length} 个候选`
                    }
                  />
                </div>
                <div className={styles.candidateList}>
                  {selected.candidates.map((candidate, index) => (
                    <article key={candidate.id} className={styles.candidateCard}>
                      <div className={styles.candidateTitle}>
                        <span className={styles.candidateRank}>
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <h4>{candidate.faultMode}</h4>
                          <small>{candidate.subsystem}</small>
                        </div>
                        <div className={styles.probability}>
                          {Number.isFinite(candidate.supportScorePercent) && (
                            <strong>{candidate.supportScorePercent}%</strong>
                          )}
                          <span>置信 {candidate.confidencePercent}%</span>
                        </div>
                      </div>
                      <div className={styles.evidenceColumns}>
                        <div>
                          <span>支持证据</span>
                          <ul>
                            {candidate.supportingSummary.map((item) => (
                              <li key={item}>
                                <CheckCircle2 size={14} /> {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <span>反证 / 不确定性</span>
                          <ul>
                            {candidate.counterEvidence.map((item) => (
                              <li key={item}>
                                <AlertTriangle size={14} /> {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <div className={styles.nextStep}>
                        <ArrowRight size={13} />
                        <span>
                          <strong>建议下一步</strong> · {candidate.recommendedNextStep}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              <div className={styles.lowerGrid}>
                <article className={styles.collaborationPanel}>
                  <div className={styles.sectionHeader}>
                    <h3>
                      <Sparkles size={16} /> Agent 协作记录（可审计结论）
                    </h3>
                  </div>
                  <ol className={styles.agentFlow}>
                    {selected.collaboration.map((step) => (
                      <li key={step.id}>
                        <details>
                          <summary>
                            <span>
                              <strong>
                                {step.sequence}. {step.agentName}
                              </strong>{" "}
                              · {step.role}
                              <code>
                                {step.toolResults.map((result) => result.tool).join(" · ")}
                              </code>
                            </span>
                            <StatusBadge
                              value={step.status}
                              label={
                                step.status === "complete"
                                  ? "完成"
                                  : step.status === "waiting-human"
                                    ? "等待人工"
                                    : "监测"
                              }
                              tone={
                                step.status === "complete"
                                  ? "success"
                                  : step.status === "waiting-human"
                                    ? "warning"
                                    : "info"
                              }
                              compact
                            />
                            <ChevronDown size={14} aria-hidden="true" />
                          </summary>
                          <div className={styles.toolResults}>
                            <p>{step.publicOutput}</p>
                            {step.toolResults.map((result) => (
                              <span key={`${step.id}-${result.tool}`}>
                                <code>{result.tool}</code> {result.result}
                              </span>
                            ))}
                          </div>
                        </details>
                      </li>
                    ))}
                  </ol>
                  {!selected.collaboration.length && <p>当前诊断暂无公开协作记录。</p>}
                </article>

                <aside className={styles.citationPanel}>
                  <div className={styles.sectionHeader}>
                    <h3>
                      <FileSearch size={16} /> 证据引用（{selected.citations.length} 项）
                    </h3>
                  </div>
                  <div className={styles.citationList}>
                    {selected.citations.map((citation, index) => {
                      const confidence = isProduction
                        ? undefined
                        : evidenceItems.find((item) => item.id === citation.id)?.confidencePercent;
                      return (
                        <a key={citation.id} href={citation.href}>
                          <span>
                            <strong>
                              [{index + 1}] {citation.title}
                            </strong>
                            {confidence != null ? <b>{confidence}%</b> : <ExternalLink size={13} />}
                          </span>
                          <small>{citation.sourceLabel}</small>
                          <p>{citation.summary}</p>
                        </a>
                      );
                    })}
                    {!selected.citations.length && <p>当前诊断暂无引用证据。</p>}
                  </div>
                </aside>
              </div>
            </section>
          ) : (
            <section className={styles.detailPanel} aria-label="诊断详情空状态">
              <div className={styles.emptyState} role="status">
                <Search size={20} />
                <strong>{waiting ? "正在读取诊断详情…" : "没有可显示的诊断详情"}</strong>
                {!waiting && !diagnosisQuery.isError && (
                  <p>当前筛选没有匹配记录，调整关键词、状态或风险后重试。</p>
                )}
              </div>
            </section>
          )}
        </div>
        <section id="diagnosis-model" className={styles.modelNotice} aria-label="诊断模型边界">
          <span className={styles.noticeIcon}>
            <Sparkles size={18} aria-hidden="true" />
          </span>
          <div>
            <strong>
              {isProduction
                ? "受治理模型诊断 · 证据与执行可追溯"
                : "AI 原生诊断工作台 · 只读演示 · 无真实推理"}
            </strong>
            <p>{diagnosisQuery.data.meta.model.notice}</p>
          </div>
          <span className={styles.noticeFact}>
            <Database size={13} /> {isProduction ? "持久化证据" : "固定证据快照"}
          </span>
          <span className={styles.noticeFact}>
            <BadgeCheck size={13} /> 公开可审计输出 · 只读推理输出
          </span>
        </section>

        <section
          id="diagnosis-replay"
          className={styles.benchmarkPanel}
          aria-label="CARE 回放诊断证据"
        >
          <header className={styles.benchmarkHeader}>
            <div>
              <span>CARE v6 · GOVERNED REPLAY</span>
              <h2>异常预测与业务闭环</h2>
              <p>合成回放时间、匿名来源时间、质量 mask、模型预测、告警与 Mission 同链核验。</p>
            </div>
            <div className={styles.benchmarkActions}>
              <button
                type="button"
                className="button button--secondary button--sm"
                onClick={() => void benchmarkDiagnosisQuery.refetch()}
                disabled={runtimeMode !== "production" || benchmarkDiagnosisQuery.isFetching}
              >
                {benchmarkDiagnosisQuery.isFetching ? "同步中…" : "刷新证据"}
              </button>
              <button
                type="button"
                className="button button--secondary button--sm"
                onClick={() => setRevealBenchmarkTruth((current) => !current)}
                disabled={
                  runtimeMode !== "production" ||
                  benchmarkDiagnosisQuery.isFetching ||
                  !benchmarkDiagnosisQuery.data?.meta.truth_reveal_allowed
                }
                title={
                  benchmarkDiagnosisQuery.data?.meta.truth_reveal_allowed
                    ? undefined
                    : "当前身份没有 benchmark_truth 数据范围"
                }
              >
                {revealBenchmarkTruth ? "隐藏真值" : "按权限揭示真值"}
              </button>
            </div>
          </header>

          {runtimeMode !== "production" ? (
            <div className={styles.benchmarkState}>
              演示模式不加载 CARE fixture，也不把固定诊断、提前量或模型分数冒充真实评估。
            </div>
          ) : benchmarkDiagnosisQuery.isLoading ? (
            <div className={styles.benchmarkState}>正在读取 PostgreSQL 回放与诊断证据…</div>
          ) : benchmarkDiagnosisQuery.isError ? (
            <div className={styles.benchmarkState} data-tone="error" role="alert">
              <AlertTriangle size={15} /> CARE 诊断 API、数据域或真值权限校验失败；未回退演示数据。
            </div>
          ) : !selectedBenchmarkDiagnosis ? (
            <div className={styles.benchmarkState}>
              当前授权范围没有 CARE replay diagnosis；不会生成占位预测或 Mission。
            </div>
          ) : (
            <div className={styles.benchmarkWorkspace}>
              <aside className={styles.benchmarkRuns}>
                {benchmarkDiagnoses.map((diagnosis) => (
                  <button
                    type="button"
                    key={diagnosis.replay_run_id}
                    aria-pressed={
                      diagnosis.replay_run_id === selectedBenchmarkDiagnosis.replay_run_id
                    }
                    onClick={() => setSelectedBenchmarkReplayId(diagnosis.replay_run_id)}
                  >
                    <span>
                      <strong>
                        {diagnosis.event.farm}
                        {diagnosis.event.event_id} · {diagnosis.event.online_turbine_id}
                      </strong>
                      <small>{diagnosis.replay_run_id}</small>
                    </span>
                    <StatusBadge
                      value={diagnosis.replay.status}
                      label={diagnosis.replay.status}
                      tone={diagnosis.replay.status === "completed" ? "success" : "warning"}
                      compact
                    />
                  </button>
                ))}
              </aside>

              <div className={styles.benchmarkDetail}>
                <div className={styles.benchmarkFacts}>
                  <span>
                    <small>时间轴</small>
                    <strong>合成回放时间</strong>
                    <em>{selectedBenchmarkDiagnosis.replay.time_rule_version}</em>
                  </span>
                  <span data-alert={selectedBenchmarkDiagnosis.deployment.stale}>
                    <small>部署</small>
                    <strong>
                      {selectedBenchmarkDiagnosis.deployment.deployment_id ?? "未绑定"}
                    </strong>
                    <em>
                      {selectedBenchmarkDiagnosis.deployment.stale
                        ? "已陈旧"
                        : (selectedBenchmarkDiagnosis.deployment.status ?? "缺失")}
                    </em>
                  </span>
                  <span data-alert={!selectedBenchmarkDiagnosis.model.artifact_present}>
                    <small>anomaly 模型制品</small>
                    <strong>
                      {selectedBenchmarkDiagnosis.model.name ??
                        selectedBenchmarkDiagnosis.model.model_id ??
                        "缺失"}
                    </strong>
                    <em>
                      {selectedBenchmarkDiagnosis.model.artifact_present
                        ? selectedBenchmarkDiagnosis.model.artifact_sha256?.slice(0, 12)
                        : "artifact missing"}
                    </em>
                  </span>
                  <span
                    data-alert={!selectedBenchmarkDiagnosis.quality_report.mask_artifact.present}
                  >
                    <small>质量 mask</small>
                    <strong>
                      {selectedBenchmarkDiagnosis.quality_report.mask_count} 条 ·{" "}
                      {selectedBenchmarkDiagnosis.quality_report.status}
                    </strong>
                    <em>
                      {selectedBenchmarkDiagnosis.quality_report.quality_rule_version ?? "缺失"}
                    </em>
                  </span>
                </div>

                <div className={styles.truthStrip} data-revealed={revealBenchmarkTruth}>
                  <LockKeyhole size={14} />
                  <span>
                    <strong>
                      真值：
                      {selectedBenchmarkDiagnosis.truth.access === "revealed"
                        ? selectedBenchmarkDiagnosis.truth.event_label
                        : "评估前隐藏 / 当前受限"}
                    </strong>
                    <small>
                      {selectedBenchmarkDiagnosis.truth.access === "revealed"
                        ? (selectedBenchmarkDiagnosis.truth.description ?? "无故障描述")
                        : "只有 benchmark_truth 授权可揭示事件区间和故障描述。"}
                    </small>
                  </span>
                </div>

                {selectedBenchmarkDiagnosis.first_alert ? (
                  <div className={styles.firstAlert}>
                    <Activity size={15} />
                    <span>
                      <strong>
                        最早模型告警 · {selectedBenchmarkDiagnosis.first_alert.alarm_id}
                      </strong>
                      <small>
                        合成时间 {selectedBenchmarkDiagnosis.first_alert.synthetic_observed_at} ·
                        匿名来源时间{" "}
                        {selectedBenchmarkDiagnosis.first_alert.anonymous_observed_at ?? "未记录"} ·
                        提前行数（非 RUL）{" "}
                        {selectedBenchmarkDiagnosis.first_alert.lead_source_rows ?? "真值受限"}
                      </small>
                    </span>
                    {selectedBenchmarkDiagnosis.first_alert.mission_id ? (
                      <a href={"/missions/" + selectedBenchmarkDiagnosis.first_alert.mission_id}>
                        Mission <ArrowRight size={12} />
                      </a>
                    ) : (
                      <em>未关联 Mission</em>
                    )}
                  </div>
                ) : (
                  <div className={styles.benchmarkState}>
                    此 replay 未形成模型告警；正常抑制或连续窗口不足不会伪造 Mission。
                  </div>
                )}

                <div className={styles.predictionList}>
                  {selectedBenchmarkDiagnosis.predictions.map((prediction) => (
                    <article key={prediction.prediction_id} data-status={prediction.status}>
                      <div className={styles.predictionHeadline}>
                        <span>
                          <strong>
                            score {prediction.anomaly_score ?? "—"} · binary{" "}
                            {prediction.binary_prediction === null
                              ? "—"
                              : prediction.binary_prediction
                                ? "true"
                                : "false"}
                          </strong>
                          <small>
                            threshold {prediction.threshold.value ?? "—"} ·{" "}
                            {prediction.threshold.policy_version ?? "策略缺失"}
                          </small>
                        </span>
                        <StatusBadge
                          value={prediction.status}
                          label={prediction.error_code ?? prediction.status}
                          tone={prediction.status === "succeeded" ? "success" : "critical"}
                          compact
                        />
                      </div>
                      <div className={styles.predictionEvidence}>
                        <span>
                          <small>特征窗口 / sequence</small>
                          <strong>
                            {prediction.feature_window.start ?? "—"} →{" "}
                            {prediction.feature_window.end ?? "—"}
                          </strong>
                          <em>
                            {prediction.feature_window.start_sequence ?? "—"} →{" "}
                            {prediction.feature_window.end_sequence ?? "—"}
                          </em>
                        </span>
                        <span>
                          <small>时间证据</small>
                          <strong>合成 {prediction.time_evidence.synthetic_observed_at}</strong>
                          <em>
                            匿名 {prediction.time_evidence.anonymous_observed_at ?? "未记录"} · row{" "}
                            {prediction.time_evidence.source_row_id ?? "—"}
                          </em>
                        </span>
                        <span>
                          <small>质量 / mask</small>
                          <strong>
                            good {prediction.quality.quality_counts.good ?? 0} · uncertain{" "}
                            {prediction.quality.quality_counts.uncertain ?? 0} · bad{" "}
                            {prediction.quality.quality_counts.bad ?? 0}
                          </strong>
                          <em>
                            {prediction.quality.quality_mask_refs.length
                              ? prediction.quality.quality_mask_refs.join(" · ")
                              : "无 mask 引用"}
                          </em>
                        </span>
                        <span data-alert={!prediction.evidence_artifact.present}>
                          <small>闭环链接 / evidence</small>
                          <strong>
                            Prediction {prediction.prediction_id.slice(0, 12)} · Alarm{" "}
                            {prediction.links.alarm_id ?? "—"}
                          </strong>
                          <em>
                            Mission {prediction.links.mission_id ?? "—"} · Decision{" "}
                            {prediction.links.decision_id ?? "—"} ·{" "}
                            {prediction.evidence_artifact.present ? "artifact verified" : "缺制品"}
                          </em>
                        </span>
                      </div>
                    </article>
                  ))}
                  {!selectedBenchmarkDiagnosis.predictions.length ? (
                    <div className={styles.benchmarkState}>
                      此 replay 没有持久化 ModelPrediction；页面不会根据 SCADA 属性合成分数。
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </section>

        <footer className={styles.methodFooter}>
          <span>
            <Database size={14} /> <strong>数据边界</strong>{" "}
            {isProduction ? "生产 Mission 与持久化证据" : "固定 SCADA、告警、健康和知识证据"}
          </span>
          <span>
            <BrainCircuit size={14} /> <strong>解释边界</strong> 结构化结论、反证、工具结果
          </span>
          <span>
            <ShieldCheck size={14} /> <strong>控制边界</strong> 只读；高风险动作必须人工授权
          </span>
        </footer>
      </div>
    </AppShell>
  );
}
