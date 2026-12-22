"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/data-display/status-badge";
import { Button, Card } from "@/components/ui/primitives";
import { apiGet, auditedReadRetry } from "@/lib/api-client";
import type { Alarm, AlarmSeverity } from "@/lib/types";
import { localizedStatusLabel } from "@/lib/ui-localization";
import { asText } from "@/lib/utils";
import { severityLabel, severityTone, type ProductionAlarmDetail } from "./alarm-center-support";
import styles from "./alarm-groups-panel.module.css";

type Group = {
  group_id: string;
  turbine_id: string;
  primary_alarm_id: string;
  primary_alarm_revision: number;
  primary_alarm_status: string;
  assigned_to: string | null;
  mission_id: string | null;
  mission_status: string | null;
  title: string;
  rule_version: string;
  first_observed_at: string;
  last_observed_at: string;
  closed_at: string | null;
  close_reason: string | null;
  closure_source_event_id: string | null;
  highest_severity: AlarmSeverity;
  member_count: number;
};

type GroupPage = {
  group_count: number;
  raw_member_count: number;
  groups: Group[];
  next_cursor: string | null;
};

type GroupDetail = Group & {
  needs_reacknowledgement?: boolean;
  next_cursor: string | null;
  next_change_cursor?: string | null;
  members: {
    alarm_id: string;
    source_event_id: string;
    reason: string;
    observed_at: string;
    received_at: string;
    quality_code: string | null;
    severity: AlarmSeverity;
  }[];
  changes: { revision: number; change: string; observed_at: string | null; recorded_at: string }[];
};

type Filters = { turbineId: string; start: string; end: string };
type Command = "acknowledge" | "assign";

const dateTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium" });
const reasons: Record<string, string> = {
  new_group: "首次触发",
  within_window: "同一故障时窗",
  late_within_window: "窗内补证",
  closed_group_evidence: "已关闭事件补证",
  severity_escalated: "严重度升级",
  window_elapsed: "时窗结束",
  trusted_recovery: "可信恢复观测",
  primary_resolved: "主告警已解决",
};

function showTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateTime.format(date) : value;
}

function initialFilters(): Filters {
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  return {
    turbineId: params.get("turbineId") ?? "",
    start: params.get("start") ?? "",
    end: params.get("end") ?? "",
  };
}

function localInput(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    : "";
}

function updateShareLocation(filters: Filters, alarmId: string | null) {
  const url = new URL(window.location.href);
  url.searchParams.set("view", "groups");
  for (const [key, value] of Object.entries({ ...filters, alarm: alarmId })) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state, "", url);
}

export function AlarmGroupsPanel({
  canCommand,
  onCommand,
}: {
  canCommand: boolean;
  onCommand: (
    target: Pick<Alarm, "id" | "assignee" | "revision">,
    action: Command,
  ) => Promise<void>;
}) {
  const [filters, setFilters] = useState(initialFilters);
  const [selected, setSelected] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("alarm"),
  );
  const [pages, setPages] = useState<string[]>([]);
  const [memberPages, setMemberPages] = useState<string[]>([]);
  const [changePages, setChangePages] = useState<string[]>([]);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [rawMember, setRawMember] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState<Command | null>(null);
  const busy = useRef(false);
  const cursor = pages.at(-1) ?? "";
  const memberCursor = memberPages.at(-1) ?? "";
  const changeCursor = changePages.at(-1) ?? "";
  const groups = useQuery({
    queryKey: ["alarms", "groups", filters, cursor],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ view: "groups", limit: "20" });
      if (filters.turbineId) params.set("turbine_id", filters.turbineId);
      if (filters.start) params.set("start", filters.start);
      if (filters.end) params.set("end", filters.end);
      if (cursor) params.set("cursor", cursor);
      return apiGet<GroupPage>(`/api/backend/alarms?${params}`, signal);
    },
    ...auditedReadRetry,
  });
  const detail = useQuery({
    queryKey: ["alarms", "group", selected, memberCursor, changeCursor],
    queryFn: ({ signal }) =>
      apiGet<GroupDetail>(
        `/api/backend/alarms/${encodeURIComponent(selected ?? "")}?view=group&group_mode=grouped&limit=10${memberCursor ? `&cursor=${encodeURIComponent(memberCursor)}` : ""}${changeCursor ? `&change_cursor=${encodeURIComponent(changeCursor)}` : ""}`,
        signal,
      ),
    enabled: selected !== null,
    ...auditedReadRetry,
  });
  const raw = useQuery({
    queryKey: ["alarms", "group-raw", rawMember],
    queryFn: ({ signal }) =>
      apiGet<ProductionAlarmDetail>(
        `/api/backend/alarms/${encodeURIComponent(rawMember ?? "")}`,
        signal,
      ),
    enabled: rawMember !== null,
    ...auditedReadRetry,
  });

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const absoluteBound = (name: "start" | "end") => {
      const value = asText(values.get(name));
      const current = filters[name];
      if (value && value === localInput(current)) return current;
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date.toISOString() : "";
    };
    const next = {
      turbineId: asText(values.get("turbineId")).trim(),
      start: absoluteBound("start"),
      end: absoluteBound("end"),
    };
    if (next.start && next.end && Date.parse(next.start) > Date.parse(next.end)) {
      setFeedback("起始时间须早于或等于结束时间。");
      return;
    }
    setFeedback("");
    setFilters(next);
    setPages([]);
    updateShareLocation(next, selected);
  }

  function inspect(alarmId: string | null) {
    setSelected(alarmId);
    setMemberPages([]);
    setChangePages([]);
    setTimelineOpen(false);
    setRawMember(null);
    setFeedback("");
    updateShareLocation(filters, alarmId);
  }

  async function command(group: Group, action: Command) {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    try {
      await onCommand(
        {
          id: group.primary_alarm_id,
          revision: group.primary_alarm_revision,
          assignee: group.assigned_to,
        },
        action,
      );
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  const group = detail.data;
  const canAct = canCommand && !detail.isFetching && !detail.isError && pending === null;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setFeedback("已复制当前筛选和聚合事件链接。");
    } catch {
      setFeedback("复制失败，可从地址栏复制链接。");
    }
  }
  return (
    <Card className={styles.panel}>
      <form className={styles.controls} onSubmit={filter} aria-label="聚合事件筛选">
        <label>
          机组
          <input name="turbineId" defaultValue={filters.turbineId} />
        </label>
        <label>
          开始
          <input name="start" type="datetime-local" defaultValue={localInput(filters.start)} />
        </label>
        <label>
          结束
          <input name="end" type="datetime-local" defaultValue={localInput(filters.end)} />
        </label>
        <Button type="submit">应用筛选</Button>
        <Button type="button" variant="ghost" onClick={() => void copyLink()}>
          复制链接
        </Button>
      </form>
      {feedback ? <p role="status">{feedback}</p> : null}
      {groups.isPending ? <p role="status">正在加载聚合事件…</p> : null}
      {groups.isError ? (
        <div role="alert">
          聚合事件刷新失败。<Button onClick={() => void groups.refetch()}>重试</Button>
        </div>
      ) : null}
      {groups.data ? (
        <>
          <p className={styles.count}>
            本页 {groups.data.group_count} 组 · {groups.data.raw_member_count} 条原始告警
            {groups.isRefetchError ? " · 上次读取结果" : ""}
          </p>
          {groups.data.groups.length === 0 ? <p>没有符合条件的聚合事件。</p> : null}
          <ul className={styles.list}>
            {groups.data.groups.map((item) => (
              <li key={item.group_id}>
                <button
                  type="button"
                  aria-expanded={selected === item.primary_alarm_id}
                  aria-controls={
                    selected === item.primary_alarm_id ? "alarm-group-detail" : undefined
                  }
                  onClick={() =>
                    inspect(selected === item.primary_alarm_id ? null : item.primary_alarm_id)
                  }
                >
                  <strong>{item.title}</strong>
                  <span>
                    {item.turbine_id} · {item.member_count} 条 · {showTime(item.last_observed_at)}
                    {item.closed_at ? " · 已关闭" : ""}
                  </span>
                  <StatusBadge
                    value={item.highest_severity}
                    label={severityLabel[item.highest_severity]}
                    tone={severityTone[item.highest_severity]}
                  />
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.controls}>
            <Button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>
              上一组页
            </Button>
            <Button
              disabled={!groups.data.next_cursor}
              onClick={() => setPages([...pages, groups.data?.next_cursor ?? ""])}
            >
              下一组页
            </Button>
          </div>
        </>
      ) : null}
      {selected ? (
        <section id="alarm-group-detail" className={styles.detail} aria-label="聚合事件详情">
          {detail.isPending ? <p role="status">正在加载事件成员…</p> : null}
          {detail.isError ? (
            <div role="alert">
              聚合事件详情不可用。<Button onClick={() => void detail.refetch()}>重试</Button>
              <Button onClick={() => inspect(null)}>收起</Button>
            </div>
          ) : null}
          {group ? (
            <>
              <div className={styles.controls}>
                <strong>{group.primary_alarm_id}</strong>
                <StatusBadge
                  value={
                    group.primary_alarm_status === "open" ? "active" : group.primary_alarm_status
                  }
                  compact
                />
                {group.mission_id ? (
                  <Link href={`/missions/${encodeURIComponent(group.mission_id)}`}>打开任务</Link>
                ) : null}
                {group.mission_status ? (
                  <span>任务状态 {localizedStatusLabel(group.mission_status)}</span>
                ) : null}
                {group.primary_alarm_status !== "resolved" ? (
                  <>
                    <Button
                      disabled={!canAct || group.primary_alarm_status !== "open"}
                      loading={pending === "acknowledge"}
                      onClick={() => void command(group, "acknowledge")}
                    >
                      确认主告警
                    </Button>
                    <Button
                      disabled={!canAct}
                      loading={pending === "assign"}
                      onClick={() => void command(group, "assign")}
                    >
                      {group.assigned_to ? "取消指派" : "指派给我"}
                    </Button>
                  </>
                ) : null}
                <Button variant="ghost" onClick={() => inspect(null)}>
                  收起
                </Button>
              </div>
              <p>
                {showTime(group.first_observed_at)} 至 {showTime(group.last_observed_at)} · 规则{" "}
                {group.rule_version}
              </p>
              {group.close_reason && group.closed_at ? (
                <p>
                  {showTime(group.closed_at)} 关闭 ·{" "}
                  {reasons[group.close_reason] ?? group.close_reason}
                  {group.closure_source_event_id ? ` · ${group.closure_source_event_id}` : ""}
                </p>
              ) : null}
              {group.needs_reacknowledgement ? (
                <p role="status">严重度已升级，需重新确认主告警。</p>
              ) : null}
              <ul className={styles.list}>
                {group.members.map((member) => (
                  <li key={member.alarm_id}>
                    <Button variant="ghost" onClick={() => setRawMember(member.alarm_id)}>
                      {member.alarm_id}
                    </Button>{" "}
                    <StatusBadge
                      value={member.severity}
                      label={severityLabel[member.severity]}
                      tone={severityTone[member.severity]}
                      compact
                    />{" "}
                    {reasons[member.reason] ?? member.reason} · {member.source_event_id} · 观测{" "}
                    {showTime(member.observed_at)} · 接收 {showTime(member.received_at)} ·{" "}
                    {member.quality_code ?? "无质量码"}
                  </li>
                ))}
              </ul>
              <div className={styles.controls}>
                <Button
                  disabled={!memberPages.length}
                  onClick={() => setMemberPages(memberPages.slice(0, -1))}
                >
                  上一成员页
                </Button>
                <Button
                  disabled={!group.next_cursor}
                  onClick={() => setMemberPages([...memberPages, group.next_cursor ?? ""])}
                >
                  下一成员页
                </Button>
              </div>
              {rawMember ? (
                <div aria-label="原始告警证据">
                  {raw.isPending ? <p role="status">正在加载原始告警…</p> : null}
                  {raw.isError ? <p role="alert">原始告警不可用。</p> : null}
                  {raw.data ? (
                    <p>
                      原始告警 {rawMember} · {asText(raw.data.evidence?.variable)}{" "}
                      {asText(raw.data.evidence?.value)} {asText(raw.data.evidence?.unit)}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {group.changes.length || changePages.length ? (
                <details
                  open={timelineOpen}
                  onToggle={(event) => setTimelineOpen(event.currentTarget.open)}
                >
                  <summary>事件时间线</summary>
                  <ul className={styles.list}>
                    {group.changes.map((event) => (
                      <li key={event.revision}>
                        {showTime(event.observed_at ?? event.recorded_at)} ·{" "}
                        {reasons[event.change] ?? event.change}
                      </li>
                    ))}
                  </ul>
                  {group.next_change_cursor || changePages.length ? (
                    <div className={styles.controls}>
                      <Button
                        disabled={!changePages.length}
                        onClick={() => setChangePages(changePages.slice(0, -1))}
                      >
                        较新记录
                      </Button>
                      <Button
                        disabled={!group.next_change_cursor}
                        onClick={() =>
                          setChangePages([...changePages, group.next_change_cursor ?? ""])
                        }
                      >
                        更早记录
                      </Button>
                    </div>
                  ) : null}
                </details>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </Card>
  );
}
