"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  FileSearch,
  RefreshCcw,
  Scale,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { QueryStateNotice, RuntimeHealthBadge } from "@/components/ui/query-state";
import { Button, Card, CardHeader } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/data-display/status-badge";
import { decisions, evidenceItems, featuredDecision } from "@/lib/operations-data";
import { weatherWindows } from "@/lib/telemetry-data";
import type { Decision } from "@/lib/types";
import { apiGet } from "@/lib/api-client";
import {
  localizedEvidenceType,
  localizedSeverityLabel,
  localizedStatusLabel,
} from "@/lib/ui-localization";
import { cn } from "@/lib/utils";
import { decisionConfidence } from "@/lib/decision-values";
import { deriveQueryViewState, latestValidTimestamp, queryRuntimeHealth } from "@/lib/query-state";
import { AlternativeCard, PlanExplanation, SelectedPlan } from "./decision-plan-cards";
import { useDecisionApproval } from "./use-decision-approval";

export function DecisionCenterPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const productionMode = runtimeMode === "production";
  const [showAllEvidence, setShowAllEvidence] = useState(false);
  const decisionQuery = useQuery({
    queryKey: ["decisions", runtimeMode],
    queryFn: ({ signal }) =>
      apiGet<{ readonly data: readonly Decision[] }>("/api/decisions", signal),
    initialData: productionMode ? undefined : { data: decisions },
    initialDataUpdatedAt: 0,
    retry: false,
    staleTime: 60_000,
  });
  const decisionState = deriveQueryViewState({
    data: decisionQuery.data?.data,
    dataUpdatedAt: decisionQuery.dataUpdatedAt,
    error: decisionQuery.error,
    isError: decisionQuery.isError,
    isFetching: decisionQuery.isFetching,
    isPending: decisionQuery.isPending,
    isStale: decisionQuery.isStale,
    isEmpty: (data) => data.length === 0,
    sourceUpdatedAt: productionMode
      ? latestValidTimestamp(decisionQuery.data?.data.map((decision) => decision.updatedAt) ?? [])
      : null,
    staleAfterMs: 60_000,
  });
  const pageHealth = queryRuntimeHealth(decisionState, "决策台账");
  const queryWritable =
    decisionState.lifecycle === "success-data" && decisionState.health === "ready";
  const decisionItems = useMemo(() => decisionQuery.data?.data ?? [], [decisionQuery.data?.data]);
  const {
    currentDecision,
    selected,
    isFeaturedDecision,
    selectDecision,
    selectAlternative,
    busy,
    approval,
    approvalError,
    approvalWritable,
    comment,
    changeComment,
    invalidReason,
    disabledFor,
    submitApproval,
    replayApproval,
    workflow,
  } = useDecisionApproval({
    productionMode,
    decisionItems,
    queryWritable,
    refresh: () => decisionQuery.refetch(),
  });
  const weatherWindow = productionMode
    ? undefined
    : weatherWindows.find((item) => item.id === selected?.weatherWindowId);
  const relatedEvidence = productionMode
    ? (currentDecision?.evidenceIds ?? []).map((id) => ({ id, label: id }))
    : evidenceItems
        .filter((item) => currentDecision?.evidenceIds.includes(item.id))
        .map((item) => ({ id: item.id, label: localizedEvidenceType(item.type) }));

  const header = (
    <PageHeader
      title="决策中心"
      breadcrumb={["AI 运营", "决策中心"]}
      description="基于安全风险、运维成本、停机损失、海况窗口与运维资源的可解释多目标决策工作台"
      actions={
        currentDecision && (
          <>
            <div className="decision-shortcuts">
              {productionMode && <RuntimeHealthBadge health={pageHealth} />}
              <Button
                size="sm"
                onClick={() => document.getElementById("decision-evidence")?.scrollIntoView()}
              >
                <FileSearch size={14} /> 证据策略
              </Button>
              <Button
                size="sm"
                onClick={() => document.getElementById("decision-review-queue")?.scrollIntoView()}
              >
                <ShieldCheck size={14} /> 审核队列
              </Button>
            </div>
            <div className="decision-shortcuts">
              <StatusBadge value="warning" label="人工审批策略 · 所有动作写入审计记录" />
              <a
                className="button button--secondary button--md"
                href={`/missions/${encodeURIComponent(currentDecision.missionId)}`}
              >
                返回 Mission 详情
              </a>
            </div>
          </>
        )
      }
      meta={productionMode && !currentDecision && <RuntimeHealthBadge health={pageHealth} />}
    />
  );

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/decisions" pageHealth={pageHealth}>
      <div className="decision-center">
        {header}
        <QueryStateNotice
          state={decisionState}
          target="决策台账"
          impact={currentDecision ? "审批队列和依赖最新 revision 的审批动作" : "审批队列和审批动作"}
          onRetry={() => void decisionQuery.refetch()}
        />
        {decisionState.lifecycle === "success-empty" && (
          <Card>
            <CardHeader
              eyebrow={productionMode ? "生产数据" : "审核队列"}
              title="当前没有待处理决策"
              description="新 Mission 完成分析与多 Agent 复核后，决策会进入这里。"
            />
          </Card>
        )}
        {currentDecision && (
          <section className="decision-layout">
            <aside
              className="card decision-queue"
              id="decision-review-queue"
              aria-label="待决策队列"
            >
              <div className="decision-heading">
                <h2>待决策队列</h2>
                <StatusBadge value="info" label={`${decisionItems.length} 项`} />
              </div>
              {decisionItems.map((decision, index) => {
                const state =
                  !productionMode && decision.id === featuredDecision.id
                    ? workflow.decisionStatus
                    : decision.status;
                const active = decision.id === currentDecision.id;
                return (
                  <button
                    type="button"
                    className="decision-queue-item"
                    disabled={busy}
                    key={decision.id}
                    onClick={() => {
                      if (active) return;
                      selectDecision(decision);
                      setShowAllEvidence(false);
                    }}
                    aria-pressed={active}
                    title={`${index + 1} · ${localizedSeverityLabel(decision.risk)}风险 · ${localizedStatusLabel(state)}`}
                  >
                    <span className="decision-heading">
                      <b className="mono">{decision.id}</b>
                      <span
                        className={cn(
                          "decision-status",
                          decision.risk === "critical" && "critical-text",
                        )}
                      >
                        {localizedStatusLabel(state)}
                      </span>
                    </span>
                    <span>
                      {decision.turbineId} · {decision.incident}
                    </span>
                  </button>
                );
              })}
              <div className="decision-queue__footer">
                <strong>
                  {productionMode
                    ? `${decisionItems.filter((item) => item.status === "approved").length} 项已批准`
                    : "12 项今日已完成审批"}
                </strong>
                <small>{productionMode ? "来自权威审批记录" : "平均审批响应时间 18 分钟"}</small>
              </div>
            </aside>

            <div className="decision-workspace">
              <Card className="decision-incident">
                <div>
                  <span>事件 · {currentDecision.missionId}</span>
                  <h2>{currentDecision.incident}</h2>
                  <p>
                    <a href="#decision-evidence">{relatedEvidence.length} 项结构化证据</a> ·{" "}
                    {currentDecision.diagnosis}
                  </p>
                </div>
                <div className="decision-confidence">
                  <small>AI 置信度</small>
                  <strong>{decisionConfidence(currentDecision.confidencePercent)}</strong>
                </div>
              </Card>

              <Card className="alternative-panel">
                <div className="decision-heading">
                  <h2>候选运维方案对比</h2>
                  <span className="comparison-label">
                    <Scale size={14} /> 多目标权衡模型{!productionMode && " v3.2"}
                  </span>
                </div>
                {currentDecision.alternatives.length ? (
                  <div className="alternative-grid" role="group" aria-label="候选运维方案">
                    {currentDecision.alternatives.map((option) => (
                      <AlternativeCard
                        key={option.id}
                        option={option}
                        selected={option.id === selected?.id}
                        disabled={busy}
                        onSelect={() => selectAlternative(option.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <p>当前决策暂无候选方案。</p>
                )}
              </Card>

              {selected && <PlanExplanation selected={selected} weatherWindow={weatherWindow} />}

              <Card className="decision-evidence-bar" id="decision-evidence">
                <div className="decision-heading">
                  <h2>结构化证据 · {relatedEvidence.length} 项</h2>
                  {relatedEvidence.length > 4 && (
                    <Button
                      size="sm"
                      onClick={() => setShowAllEvidence((v) => !v)}
                      aria-expanded={showAllEvidence}
                      aria-controls="decision-evidence-items"
                    >
                      {showAllEvidence ? "收起证据" : "查看全部"} <ArrowRight size={12} />
                    </Button>
                  )}
                </div>
                <div id="decision-evidence-items">
                  {relatedEvidence
                    .slice(0, showAllEvidence ? relatedEvidence.length : 4)
                    .map((item) => (
                      <span className="evidence-source-chip" key={item.id} title={item.id}>
                        {item.label}
                      </span>
                    ))}
                  {relatedEvidence.length === 0 && <span>暂无关联证据</span>}
                </div>
              </Card>
            </div>

            <aside className="decision-review-column" aria-label="方案与审批">
              {selected && <SelectedPlan selected={selected} weatherWindow={weatherWindow} />}
              <Card
                className={cn(
                  "decision-approval",
                  approval !== "pending" && "decision-approval--done",
                )}
              >
                <div className="decision-heading">
                  <h2>
                    <ShieldCheck size={16} />
                    人工审批 · 授权执行
                  </h2>
                  {(productionMode || isFeaturedDecision) && approval === "pending" && (
                    <Button
                      className="decision-escalate"
                      size="sm"
                      onClick={() => void submitApproval("escalate")}
                      disabled={disabledFor("escalate")}
                    >
                      <ArrowUpRight size={13} />
                      升级处理
                    </Button>
                  )}
                </div>
                {!productionMode && !isFeaturedDecision ? (
                  <div className="approval-policy" role="note">
                    <strong>只读决策快照 · {localizedStatusLabel(currentDecision.status)}</strong>
                    <p>
                      当前演示仅允许 {featuredDecision.id} 写入服务器审计状态，该决策不会误改 WT-023
                      闭环。
                    </p>
                  </div>
                ) : approval === "pending" ? (
                  <>
                    <label className="approval-field">
                      <span className="sr-only">审批理由</span>
                      <textarea
                        rows={3}
                        aria-describedby="approval-policy"
                        value={comment}
                        onChange={(event) => changeComment(event.target.value)}
                        disabled={!approvalWritable || busy || !selected}
                        placeholder={
                          productionMode ? "请显式填写审批意见，提交后写入生产审计记录" : undefined
                        }
                      />
                    </label>
                    {(approvalError || (isFeaturedDecision && workflow.lastSyncError)) && (
                      <p className="decision-error" role="alert">
                        {approvalError || workflow.lastSyncError}
                      </p>
                    )}
                    <div className="decision-approval__actions">
                      <Button
                        size="sm"
                        onClick={() => void submitApproval("reject")}
                        disabled={disabledFor("reject")}
                      >
                        <XCircle size={14} />
                        拒绝
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void submitApproval("request-revision")}
                        disabled={disabledFor("request-revision")}
                      >
                        要求修订
                      </Button>
                      <Button
                        variant="primary"
                        aria-label="批准方案"
                        aria-describedby={selected ? "selected-plan-title" : undefined}
                        onClick={() => void submitApproval("approve")}
                        disabled={!comment.trim() || disabledFor("approve")}
                      >
                        <CheckCircle2 size={16} />
                        {isFeaturedDecision && selected
                          ? `批准${selected.label}并下发工单`
                          : "批准方案"}
                      </Button>
                    </div>
                    <div className="approval-policy" id="approval-policy" role="status">
                      <strong>审批策略 HITL-HIGH-02</strong>
                      <p>
                        {busy
                          ? "正在提交审批…"
                          : !selected
                            ? "暂无方案可供审批"
                            : !approvalWritable
                              ? productionMode
                                ? "当前身份或台账状态不允许审批"
                                : "D1 当前不可写，审批动作已切换为只读"
                              : invalidReason
                                ? "审批理由至少需要 3 个字符"
                                : `将${selected.label}（${selected.id}）写入审批、审计与工单状态`}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="decision-approved-result" role="status" data-action={approval}>
                    <span>
                      {approval === "approve" ? (
                        <CheckCircle2 size={26} />
                      ) : approval === "request-revision" ? (
                        <RefreshCcw size={26} />
                      ) : approval === "escalate" ? (
                        <ArrowUpRight size={26} />
                      ) : (
                        <XCircle size={26} />
                      )}
                    </span>
                    <h3>
                      {approval === "approve"
                        ? `${productionMode ? currentDecision.approval.selectedAlternativeId : (workflow.approval?.selectedAlternativeId ?? "所选方案")} 已批准`
                        : approval === "request-revision"
                          ? "已请求 AI 修订"
                          : approval === "escalate"
                            ? "已升级至场站经理"
                            : "方案已拒绝"}
                    </h3>
                    <p>
                      {productionMode
                        ? currentDecision.approval.comment ||
                          currentDecision.approval.reason ||
                          "审批记录已写入权威后端。"
                        : approval === "approve"
                          ? workflow.workOrderStatus === "scheduled"
                            ? `${selected?.label ?? "所选方案"}「${selected?.title ?? ""}」已写入工单 WO-20260823-017 并排程。`
                            : workflow.workOrderStatus === "in-progress"
                              ? "审批门禁已解除；工单 WO-20260823-017 正在现场执行。"
                              : workflow.workOrderStatus === "completed"
                                ? "审批门禁已解除；工单 WO-20260823-017 已完成并验证。"
                                : "审批记录已写入，等待工单状态同步。"
                          : workflow.approval?.comment}
                    </p>
                    <small>
                      {productionMode
                        ? `${currentDecision.approval.approver ?? "—"} · ${
                            currentDecision.approval.timestamp
                              ? new Date(currentDecision.approval.timestamp).toLocaleString("zh-CN")
                              : "—"
                          }`
                        : `${workflow.approval?.approver ?? "—"} · ${
                            workflow.approval?.approverRole ?? "—"
                          } · ${
                            workflow.approval
                              ? new Date(workflow.approval.timestamp).toLocaleString("zh-CN")
                              : "—"
                          }`}
                    </small>
                    {!productionMode ? (
                      <Button
                        variant="secondary"
                        disabled={!workflow.writable || busy}
                        onClick={replayApproval}
                      >
                        重放审批环节
                      </Button>
                    ) : null}
                  </div>
                )}
              </Card>
            </aside>
          </section>
        )}
      </div>
    </AppShell>
  );
}
