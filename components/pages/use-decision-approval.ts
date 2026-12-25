import { useEffect, useState } from "react";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { apiPost } from "@/lib/api-client";
import type { OpenVigilCapability } from "@/lib/identity-session";
import { featuredDecision } from "@/lib/operations-data";
import { isServerWorkflowAlternativeId } from "@/lib/server-workflow-contract";
import type { ApprovalAction, Decision } from "@/lib/types";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";

const approvalCapabilities: Readonly<Record<ApprovalAction, OpenVigilCapability>> = {
  approve: "mission.approve",
  reject: "mission.reject",
  "request-revision": "mission.request_revision",
  escalate: "mission.escalate",
};

function preferredAlternative(decision: Decision): string {
  return decision.approval.selectedAlternativeId ?? decision.recommendedAlternativeId;
}

export function useDecisionApproval({
  productionMode,
  decisionItems,
  queryWritable,
  refresh,
}: {
  productionMode: boolean;
  decisionItems: readonly Decision[];
  queryWritable: boolean;
  refresh: () => Promise<unknown>;
}) {
  const { can } = useOpenVigilIdentity();
  const [activeDecisionId, setActiveDecisionId] = useState(
    productionMode ? "" : featuredDecision.id,
  );
  const [selectedId, setSelectedId] = useState(
    productionMode ? "" : featuredDecision.recommendedAlternativeId,
  );
  const defaultComment = productionMode ? "" : "同意执行方案 B。已确认安全措施、资源和气象窗口。";
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  const workflow = useDemoWorkflow();
  const [submitting, setSubmitting] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const approvalWritable = productionMode
    ? queryWritable && Object.values(approvalCapabilities).some((capability) => can(capability))
    : workflow.writable;
  const canSubmitApproval = (action: ApprovalAction) =>
    productionMode ? queryWritable && can(approvalCapabilities[action]) : workflow.writable;
  const currentDecision =
    decisionItems.find((decision) => decision.id === activeDecisionId) ?? decisionItems[0];
  const isFeaturedDecision = !productionMode && currentDecision?.id === featuredDecision.id;
  const approval = isFeaturedDecision
    ? (workflow.approval?.action ?? "pending")
    : (currentDecision?.approval.action ?? "pending");
  const effectiveSelectedId = productionMode
    ? selectedId ||
      currentDecision?.approval.selectedAlternativeId ||
      currentDecision?.recommendedAlternativeId
    : isFeaturedDecision && workflow.approval?.selectedAlternativeId
      ? workflow.approval.selectedAlternativeId
      : selectedId;
  const selected =
    currentDecision?.alternatives.find((option) => option.id === effectiveSelectedId) ??
    currentDecision?.alternatives[0];
  const comment =
    drafts.get(currentDecision?.id) ??
    (isFeaturedDecision && selected
      ? selected.id === featuredDecision.recommendedAlternativeId
        ? defaultComment
        : `同意执行${selected.label}。`
      : "");

  useEffect(() => {
    if (!currentDecision) return;
    const timer = window.setTimeout(() => {
      if (!activeDecisionId || !decisionItems.some((item) => item.id === activeDecisionId)) {
        setActiveDecisionId(currentDecision.id);
      }
      if (!selectedId || !currentDecision.alternatives.some((item) => item.id === selectedId)) {
        setSelectedId(preferredAlternative(currentDecision));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeDecisionId, currentDecision, decisionItems, selectedId]);

  function selectAlternative(id: string) {
    setSelectedId(id);
    setApprovalError(null);
  }

  function selectDecision(decision: Decision) {
    setActiveDecisionId(decision.id);
    selectAlternative(preferredAlternative(decision));
  }

  function changeComment(value: string) {
    if (currentDecision) {
      setDrafts((previous) => new Map(previous).set(currentDecision.id, value));
    }
  }

  function replayApproval() {
    workflow.dispatch({
      type: "replay-approval",
      timestamp: new Date().toISOString(),
    });
  }

  const busy = submitting || (!productionMode && workflow.syncStatus === "saving");
  const invalidReason = productionMode && comment.trim().length < 3;
  const disabledFor = (action: ApprovalAction) =>
    busy || !selected || invalidReason || !canSubmitApproval(action);

  async function submitApproval(action: ApprovalAction) {
    if (!currentDecision || !selected || busy) return;
    if (!canSubmitApproval(action)) {
      setApprovalError("当前身份或数据状态不允许执行此审批动作。");
      return;
    }
    if (productionMode) {
      if (!currentDecision.missionRevision) {
        setApprovalError("当前决策缺少 Mission 修订号，无法安全提交审批。");
        return;
      }
      if (invalidReason) {
        setApprovalError("请显式填写至少 3 个字符的审批理由，不会代入演示文案。");
        return;
      }
      setSubmitting(true);
      setApprovalError(null);
      try {
        await apiPost(
          `/api/backend/missions/${encodeURIComponent(currentDecision.missionId)}/approvals`,
          {
            action: action.replaceAll("-", "_"),
            expected_revision: currentDecision.missionRevision,
            selected_alternative_id: action === "approve" ? selected.id : null,
            reason: comment.trim(),
            comment: comment.trim(),
          },
        );
        await refresh();
      } catch (reason) {
        setApprovalError(reason instanceof Error ? reason.message : "审批提交失败，请重试。");
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!isFeaturedDecision || !isServerWorkflowAlternativeId(selected.id)) return;
    workflow.dispatch({
      type: "submit-approval",
      action,
      selectedAlternativeId: selected.id,
      approver: "李明远",
      approverRole: "值班总工程师",
      timestamp: new Date().toISOString(),
      reason:
        action === "approve"
          ? "已核验安全、资源与天气窗口"
          : action === "escalate"
            ? "故障后果需要场站经理共同决策"
            : action === "request-revision"
              ? "候选方案需要补充降载曲线"
              : "当前方案风险不可接受",
      comment: comment.trim() || "未填写补充意见",
    });
  }

  return {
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
    workflow: {
      approval: workflow.approval,
      decisionStatus: workflow.decisionStatus,
      lastSyncError: workflow.lastSyncError,
      workOrderStatus: workflow.workOrderStatus,
      writable: workflow.writable,
    },
  };
}
