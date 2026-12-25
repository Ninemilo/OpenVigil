import { AlertTriangle } from "lucide-react";
import { StatusBadge, type StatusTone } from "@/components/data-display/status-badge";
import type {
  MaintenancePlan,
  MaintenancePlanStatus,
  MaintenancePlanWindowState,
  MaintenanceResourceRef,
} from "@/lib/maintenance-plans/contracts";
import { hasCriticalConflict } from "@/lib/maintenance-plans/assessment";
import type { RiskLevel } from "@/lib/types";

import styles from "./maintenance-plan-page.module.css";

export const statusLabels: Readonly<Record<MaintenancePlanStatus, string>> = {
  "approval-gated": "待审批",
  ready: "可执行",
  "at-risk": "存在冲突",
  "in-progress": "执行中",
  paused: "已暂停",
  completed: "已完成",
};

const statusTones: Readonly<Record<MaintenancePlanStatus, StatusTone>> = {
  "approval-gated": "warning",
  ready: "success",
  "at-risk": "critical",
  "in-progress": "info",
  paused: "neutral",
  completed: "success",
};

export const riskLabels: Readonly<Record<RiskLevel, string>> = {
  critical: "严重",
  high: "高",
  medium: "中",
  low: "低",
};

export const windowLabels: Readonly<Record<MaintenancePlanWindowState, string>> = {
  suitable: "适宜窗口",
  conditional: "条件窗口",
  unsafe: "不可作业",
  unmatched: "未匹配",
  "not-required": "无需海况",
};

export const windowTones: Readonly<Record<MaintenancePlanWindowState, StatusTone>> = {
  suitable: "success",
  conditional: "warning",
  unsafe: "critical",
  unmatched: "neutral",
  "not-required": "success",
};

export const resourceStateLabels: Readonly<Record<MaintenanceResourceRef["state"], string>> = {
  confirmed: "已确认",
  reserved: "已预留",
  available: "可用",
  conflict: "冲突",
  untracked: "台账外",
};

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "short",
  day: "numeric",
  weekday: "short",
});
const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const timeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const formatDate = (value: string): string => dateFormatter.format(new Date(value));
export const formatDateTime = (value: string): string => dateTimeFormatter.format(new Date(value));
export const formatTime = (value: string): string => timeFormatter.format(new Date(value));

export function PlanStatus({ plan }: { plan: MaintenancePlan }) {
  return (
    <StatusBadge
      value={plan.status}
      label={statusLabels[plan.status]}
      tone={statusTones[plan.status]}
    />
  );
}

export function ConflictCount({ plan }: { plan: MaintenancePlan }) {
  return (
    <span className={styles.conflictCount} data-critical={hasCriticalConflict(plan)}>
      <AlertTriangle size={11} />
      {plan.conflicts.length}
    </span>
  );
}
