import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Package,
  Ship,
  UsersRound,
  Waves,
  Wrench,
} from "lucide-react";
import { StatusBadge, type StatusTone } from "@/components/data-display/status-badge";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { Card, Progress } from "@/components/ui/primitives";
import type {
  MaintenancePlan,
  MaintenancePlanConflict,
  MaintenanceResourceRef,
} from "@/lib/maintenance-plans/contracts";
import { hasCriticalConflict } from "@/lib/maintenance-plans/assessment";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import {
  PlanStatus,
  formatDate,
  formatDateTime,
  formatTime,
  resourceStateLabels,
  riskLabels,
  windowLabels,
  windowTones,
} from "./maintenance-plan-display";

import styles from "./maintenance-plan-page.module.css";

const conflictCodeLabels: Readonly<Record<MaintenancePlanConflict["code"], string>> = {
  APPROVAL_GATE: "审批门禁",
  HIGH_OPERATIONAL_RISK: "高作业风险",
  WEATHER_CONDITIONAL: "天气条件受限",
  WEATHER_UNSAFE: "天气条件不安全",
  WEATHER_UNMATCHED: "未匹配天气窗口",
  CREW_CONFLICT: "班组冲突",
  CREW_UNTRACKED: "班组未纳入台账",
  VESSEL_CONFLICT: "船舶冲突",
  TOOL_CONFLICT: "工具冲突",
  TOOL_UNTRACKED: "工具未纳入台账",
  PART_SHORTAGE: "备件短缺",
  PART_UNTRACKED: "备件未纳入台账",
  RESOURCE_OVERLAP: "资源占用重叠",
};

const resourceTones: Readonly<Record<MaintenanceResourceRef["state"], StatusTone>> = {
  confirmed: "success",
  reserved: "success",
  available: "info",
  conflict: "critical",
  untracked: "warning",
};

function ResourceState({ state }: { state: MaintenanceResourceRef["state"] }) {
  return (
    <StatusBadge
      value={state}
      label={resourceStateLabels[state]}
      tone={resourceTones[state] ?? "success"}
      compact
    />
  );
}

function ResourceRows({
  icon,
  title,
  items,
  empty,
}: {
  icon: React.ReactNode;
  title: string;
  items: readonly MaintenanceResourceRef[];
  empty: string;
}) {
  return (
    <section className={styles.resourceSection} aria-label={title}>
      {items.length ? (
        items.map((item) => (
          <div key={item.id + "-" + item.label}>
            <div>
              <strong>
                {icon}
                {item.label}
              </strong>
              <small>{item.detail}</small>
            </div>
            <ResourceState state={item.state} />
          </div>
        ))
      ) : (
        <div>
          <strong>
            {icon}
            {title}
          </strong>
          <small>{empty}</small>
        </div>
      )}
    </section>
  );
}

function Equipment({ plan }: { plan: MaintenancePlan }) {
  const resources = [...plan.spareParts, ...plan.tools];
  const states = new Set(resources.map((item) => item.state));
  const state = states.has("conflict")
    ? "conflict"
    : states.has("untracked")
      ? "untracked"
      : states.size === 1
        ? resources[0].state
        : null;
  return (
    <details className={styles.equipment}>
      <summary>
        <span>
          <strong>
            <Wrench size={14} />
            备件与专用工具
          </strong>
          <small>
            {plan.spareParts.length} 项备件 · {plan.tools.length} 项工具 · 查看清单
          </small>
        </span>
        {state ? <ResourceState state={state} /> : null}
        <ChevronDown size={14} />
      </summary>
      <ResourceRows
        icon={<Package size={14} />}
        title="备件"
        items={plan.spareParts}
        empty="本次计划无备件需求"
      />
      <ResourceRows
        icon={<Wrench size={14} />}
        title="工具"
        items={plan.tools}
        empty="本次计划无专业工具需求"
      />
    </details>
  );
}

export function PlanDetail({
  plan,
  runtimeMode,
}: {
  plan: MaintenancePlan;
  runtimeMode: OpenVigilRuntimeMode;
}) {
  const readinessTone = hasCriticalConflict(plan)
    ? "critical"
    : plan.readinessPercent >= 85
      ? "success"
      : "warning";
  const orderUrl = `/work-orders?workOrder=${encodeURIComponent(plan.workOrderId)}`;
  const { can } = useOpenVigilIdentity();
  return (
    <aside
      className={styles.detailPanel}
      id="selected-plan"
      aria-label={`${plan.workOrderId} 计划详情`}
    >
      <Card className={styles.inspector}>
        <header className={styles.detailHeader}>
          <div>
            <span>已选计划 · {runtimeMode === "production" ? "权威排程" : "只读"}</span>
            <h2>{plan.turbineId}</h2>
            <p>{plan.issue}</p>
          </div>
          <PlanStatus plan={plan} />
        </header>
        <div className={styles.detailSchedule}>
          <span>
            <small>计划时段 · {formatDate(plan.startsAt)}</small>
            <strong>
              {formatTime(plan.startsAt)}–
              {formatDate(plan.endsAt) === formatDate(plan.startsAt)
                ? formatTime(plan.endsAt)
                : formatDateTime(plan.endsAt)}
            </strong>
          </span>
          <span>
            <small>关联工单</small>
            <a href={orderUrl} className="mono">
              {plan.workOrderId}
            </a>
          </span>
        </div>
        <div className={styles.readinessBlock} data-tone={readinessTone}>
          <span>
            资源就绪度<strong>{plan.readinessPercent}%</strong>
          </span>
          <Progress
            value={plan.readinessPercent}
            tone={readinessTone}
            label={`${plan.workOrderId} 资源就绪度 ${plan.readinessPercent}%`}
          />
        </div>
        <div className={styles.resources}>
          <section className={styles.weatherBlock}>
            <header>
              <strong>
                <Waves size={14} />
                天气窗口
              </strong>
              <StatusBadge
                value={plan.weather.state}
                label={windowLabels[plan.weather.state]}
                tone={windowTones[plan.weather.state]}
                compact
              />
            </header>
            {plan.weather.id ? (
              <div className={styles.weatherMetrics}>
                <span>
                  <strong>{plan.weather.windSpeedMps ?? "—"} m/s</strong>
                  <small>风速</small>
                </span>
                <span>
                  <strong>{plan.weather.waveHeightM ?? "—"} m</strong>
                  <small>浪高</small>
                </span>
                <span>
                  <strong>{plan.weather.visibilityKm ?? "—"} km</strong>
                  <small>能见度</small>
                </span>
              </div>
            ) : (
              <p>{plan.weather.reason}</p>
            )}
          </section>
          <ResourceRows
            icon={<UsersRound size={14} />}
            title="维护班组"
            items={[plan.crew]}
            empty="未指定班组"
          />
          <ResourceRows
            icon={<Ship size={14} />}
            title="作业船舶"
            items={plan.vessels}
            empty="远程任务或历史工单无需船舶"
          />
          <Equipment plan={plan} />
        </div>
        <a className="button button--primary button--md" href={orderUrl}>
          在工单中心查看 {plan.workOrderId} <ArrowRight size={14} />
        </a>
      </Card>
      <section className={`card ${styles.conflictSection}`}>
        <header>
          <strong>
            <AlertTriangle size={14} />
            冲突与风险 · {plan.conflicts.length}
          </strong>
          <span>
            {riskLabels[plan.risk]}风险 · 任务完成 {plan.taskProgressPercent}%
          </span>
        </header>
        {plan.weather.id ? <p>{plan.weather.reason}</p> : null}
        {plan.conflicts.length ? (
          <ul>
            {plan.conflicts.map((conflict) => (
              <li key={`${conflict.code}-${conflict.message}`} data-severity={conflict.severity}>
                <span />
                <div>
                  <strong>{conflictCodeLabels[conflict.code] ?? conflict.code}</strong>
                  <p>{conflict.message}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.noConflict}>
            <CheckCircle2 size={14} /> 未发现资源或窗口冲突
          </p>
        )}
        {can("view.assets") ? (
          <a
            className="button button--secondary button--sm"
            href={`/turbines/${encodeURIComponent(plan.turbineId)}`}
          >
            查看机组 <ChevronRight size={13} />
          </a>
        ) : null}
      </section>
      <a className={styles.compactLink} href="#maintenance-schedule">
        <ArrowUp size={14} />
        返回维护排程
      </a>
    </aside>
  );
}
