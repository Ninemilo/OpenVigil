"use client";

import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { StatusBadge } from "@/components/data-display/status-badge";
import { Card, CardHeader } from "@/components/ui/primitives";
import { localizedStatusLabel } from "@/lib/ui-localization";
import { formatDurationMinutes } from "./dashboard-shared";

// Use document navigation like the incident strip: vinext can intercept a client link
// without opening the target page in a production build.
export function DashboardShortcut({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="text-link" href={href}>
      {children} <ArrowRight size={12} aria-hidden="true" />
    </a>
  );
}

export function MetricBars({
  values,
  label,
  striped = false,
  paired = false,
}: {
  values: (number | null)[];
  label: string;
  striped?: boolean;
  paired?: boolean;
}) {
  if (!values.length) return null;
  const max = Math.max(0, ...values.filter((v) => v != null)) || 1;
  return (
    <div
      className={striped ? "metric-bars metric-bars--striped" : "metric-bars"}
      data-paired={paired || undefined}
      title={label}
      aria-hidden="true"
    >
      {values.map((value, i) => (
        <span
          key={i}
          style={{ height: value == null ? 0 : `${(100 * Math.max(0, value)) / max}%` }}
        />
      ))}
    </div>
  );
}

export function PowerSparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const range = Math.max(1, Math.max(...values) - min);
  const points = values
    .map(
      (value, index) =>
        `${(index * 150) / (values.length - 1)},${30 - (27 * (value - min)) / range}`,
    )
    .join(" ");
  return (
    <svg
      className="power-sparkline"
      viewBox="0 0 150 34"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="power-fill" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".32" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,34 ${points} 150,34`} fill="url(#power-fill)" />
      <circle
        cx="150"
        cy={30 - (27 * (values[values.length - 1] - min)) / range}
        r="2.7"
        fill="currentColor"
      />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

type FleetCounts = {
  running: number;
  warning: number;
  critical: number;
  maintenance: number;
  offline: number;
};

const ticks = 24;
function tickColor(index: number) {
  if (index < 11) return "#10b981";
  if (index < 17) return "#0ea5e9";
  if (index < 21) return "#facc15";
  return "#fb923c";
}

export function FleetHealth({
  score,
  availability,
  count,
  status,
  change,
}: {
  score: number | null;
  availability: number | null;
  count: number;
  status: FleetCounts;
  change?: string;
}) {
  const { can } = useOpenVigilIdentity();
  const filled = score == null ? 0 : Math.round((Math.min(100, Math.max(0, score)) * ticks) / 100);
  const groups = [
    { label: "正常并网", value: status.running, tone: "success" },
    { label: "机组预警", value: status.warning, tone: "warning" },
    { label: "高危故障", value: status.critical, tone: "critical" },
    { label: "维护 / 离线", value: status.maintenance + status.offline, tone: "offline" },
  ];

  return (
    <Card className="panel panel--health">
      <CardHeader
        eyebrow="Fleet health pulse"
        title="全场健康与机组状态"
        description={
          score == null ? "健康模块未返回可计算值" : `基于 ${count} 台机组的健康评分与运行状态`
        }
        action={
          can("view.assets") && <DashboardShortcut href="/health">健康矩阵</DashboardShortcut>
        }
      />
      <div className="health-gauge">
        <div className="health-gauge__arc">
          <svg viewBox="0 0 240 136" aria-hidden="true">
            {Array.from({ length: ticks }, (_, i) => (
              <line
                key={i}
                x1="120"
                x2="120"
                y1="16"
                y2="31"
                strokeWidth="6"
                strokeLinecap="round"
                transform={`rotate(${-108 + (216 * i) / (ticks - 1)} 120 106)`}
                stroke={i >= filled ? "var(--border)" : tickColor(i)}
              />
            ))}
          </svg>
          <div className="health-gauge__reading">
            <strong>
              {score == null ? (
                "—"
              ) : (
                <>
                  {score.toFixed(1)}
                  <small>%</small>
                </>
              )}
            </strong>
            <span>平均健康指数</span>
          </div>
        </div>
        <div className="health-gauge__context">
          全场可利用率 {availability == null ? "—" : `${availability.toFixed(1)}%`}
          {change && <> · {change}</>}
        </div>
      </div>
      <dl className="health-counts">
        {groups.map((group) => (
          <div
            key={group.tone}
            data-tone={group.tone}
            title={
              group.tone === "offline"
                ? `维护 ${status.maintenance} 台 · 离线 ${status.offline} 台`
                : undefined
            }
          >
            <dt>{group.label}</dt>
            <dd>{group.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

type PriorityItem = {
  id: string;
  title: string;
  turbineId: string;
  code: string;
  severity: string;
  durationMinutes: number;
  assignee: string;
  status: string;
  statusLabel?: string;
  missionId?: string | null;
};

export function PriorityQueue({
  items,
  alarmCount,
  missionCount,
  featured,
}: {
  items: readonly PriorityItem[];
  alarmCount: number;
  missionCount: number;
  featured?: { id: string; turbineId: string };
}) {
  const { can } = useOpenVigilIdentity();
  return (
    <Card className="panel panel--priority">
      <CardHeader
        eyebrow="Live priority stream"
        title="优先处置队列与实时任务流"
        action={
          <div className="priority-actions">
            <DashboardShortcut href="/alarms">告警中心</DashboardShortcut>
            {can("view.missions") && (
              <DashboardShortcut href="/missions">Mission 中心</DashboardShortcut>
            )}
          </div>
        }
      />
      {items.length ? (
        <table className="priority-table" aria-label="优先处置队列">
          <thead>
            <tr>
              <th scope="col">事件 / 告警代码</th>
              <th scope="col">机组</th>
              <th scope="col">AI 协同状态</th>
              <th scope="col">持续 / 负责人</th>
              <th scope="col">等级</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const label = item.statusLabel ?? localizedStatusLabel(item.status);
              const status = (
                <StatusBadge
                  compact
                  value={item.status}
                  label={label}
                  tone={
                    ["diagnosed", "action-created"].includes(item.status)
                      ? "success"
                      : item.status === "analyzing"
                        ? "info"
                        : undefined
                  }
                />
              );
              return (
                <tr className="alarm-row" key={item.id}>
                  <td>
                    <a
                      className="priority-event"
                      href={`/alarms?alarm=${encodeURIComponent(item.id)}`}
                    >
                      <strong>{item.title}</strong>
                      <small className="mono">{item.code}</small>
                    </a>
                  </td>
                  <td>
                    <span className="priority-asset">{item.turbineId}</span>
                  </td>
                  <td>
                    {item.missionId && can("view.missions") ? (
                      <a
                        className="priority-mission"
                        aria-label={`${item.turbineId} · ${label} · 查看关联 Mission`}
                        href={`/missions/${encodeURIComponent(item.missionId)}`}
                      >
                        {status}
                      </a>
                    ) : (
                      status
                    )}
                  </td>
                  <td>
                    <time
                      dateTime={`PT${item.durationMinutes}M`}
                      title={formatDurationMinutes(item.durationMinutes)}
                    >
                      {item.durationMinutes >= 60 && `${Math.floor(item.durationMinutes / 60)}h `}
                      {item.durationMinutes % 60 !== 0 && `${item.durationMinutes % 60}m`}
                    </time>
                    <small>{item.assignee}</small>
                  </td>
                  <td>
                    <StatusBadge value={item.severity} compact />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="view-empty-state">没有未关闭告警。</div>
      )}
      <div className="priority-summary">
        <span>
          共 {alarmCount} 条活跃告警 · {missionCount} 个活跃 Missions
        </span>
        {featured && can("view.missions") && (
          <DashboardShortcut href={`/missions/${featured.id}`}>
            聚焦 {featured.turbineId} 闭环案例
          </DashboardShortcut>
        )}
      </div>
    </Card>
  );
}
