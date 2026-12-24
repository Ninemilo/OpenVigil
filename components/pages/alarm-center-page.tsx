"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  TriangleAlert as AlarmTriangle,
  ListChecks,
  ChevronDown,
  Clock3,
  Filter,
  RotateCcw,
  X,
} from "lucide-react";
import { DataTable } from "@/components/data-display/data-table";
import { AppShell } from "@/components/layout/app-shell";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/data-display/status-badge";
import { localizedStatusLabel, localizedSubsystemLabel } from "@/lib/ui-localization";
import { windFarm } from "@/lib/farm-data";
import { alarms } from "@/lib/operations-data";
import type { Alarm, AlarmSeverity } from "@/lib/types";
import { apiGet, apiPost } from "@/lib/api-client";
import { useRealtimeChannel } from "@/lib/use-realtime-channel";
import { useProductionEvents } from "@/lib/use-production-events";
import { asText, cn } from "@/lib/utils";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";
import { overlayClientAlarms } from "@/lib/client-workflow-overlays";
import { AlarmDrawer } from "./alarm-center-drawer";
import { AlarmGroupsPanel } from "./alarm-groups-panel";
import {
  alarmColumns,
  alarmCsvExport,
  alarmRowId,
  alarmSearchText,
  productionAlarmEventTypes,
  severityLabel,
} from "./alarm-center-support";

export function AlarmCenterPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const { can } = useOpenVigilIdentity();
  const canCommandAlarms = runtimeMode === "demo" || can("alarm.command");
  const queryClient = useQueryClient();
  const workflow = useDemoWorkflow();
  const [showGroups, setShowGroups] = useState(false);
  const [selectedAlarmId, setSelectedAlarmId] = useState<string | null>(null);
  const [severity, setSeverity] = useState<"all" | AlarmSeverity>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | Alarm["status"]>("all");
  const [timeWindowHours, setTimeWindowHours] = useState<0 | 1 | 6 | 24>(0);
  const [turbineScope, setTurbineScope] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const alarmQuery = useQuery({
    queryKey: ["alarms", workflow.serverRevision],
    queryFn: ({ signal }) =>
      apiGet<{
        readonly data: readonly Alarm[];
        readonly meta: { readonly alarmMutationPersistence: string };
      }>("/api/alarms", signal),
    initialData:
      runtimeMode === "demo"
        ? { data: alarms, meta: { alarmMutationPersistence: "unavailable" } }
        : undefined,
  });
  useEffect(() => {
    const parameters = new URLSearchParams(window.location.search);
    const turbineId = parameters.get("turbineId")?.toUpperCase();
    const alarmId = parameters.get("alarm")?.toUpperCase();
    const groupView = runtimeMode === "production" && parameters.get("view") === "groups";
    const timer = window.setTimeout(() => {
      setShowGroups(groupView);
      if (turbineId) setTurbineScope(turbineId);
      if (!groupView && alarmId && alarmQuery.data?.data.some((alarm) => alarm.id === alarmId)) {
        setSelectedAlarmId(alarmId);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [alarmQuery.data?.data, runtimeMode]);
  const alarmStream = useRealtimeChannel("alarms", runtimeMode === "demo");
  const productionStream = useProductionEvents({
    enabled: runtimeMode === "production",
    eventTypes: productionAlarmEventTypes,
    cursorKey: "windops.production-events.alarms.v1",
    onReady: () => void queryClient.invalidateQueries({ queryKey: ["alarms"] }),
    onEvent: () => void queryClient.invalidateQueries({ queryKey: ["alarms"] }),
  });
  const visibleAlarms = useMemo(
    () =>
      runtimeMode === "demo"
        ? overlayClientAlarms(alarmQuery.data?.data ?? [], workflow)
        : (alarmQuery.data?.data ?? []),
    [alarmQuery.data?.data, runtimeMode, workflow],
  );
  const mutateAlarm = useCallback(
    async (
      alarm: Pick<Alarm, "id" | "assignee" | "revision">,
      action: "acknowledge" | "assign",
    ) => {
      if (!canCommandAlarms) {
        setMutationError("当前角色可查看告警，但没有确认或指派权限。");
        return;
      }
      const operationId = crypto.randomUUID();
      setMutationError(null);
      try {
        await apiPost("/api/alarms", {
          alarmId: alarm.id,
          action,
          ...(action === "assign"
            ? {
                assignee: alarm.assignee ? null : runtimeMode === "demo" ? "值班工程师" : undefined,
              }
            : {}),
          correlationId: `alarm-${operationId}`,
          idempotencyKey: `alarm-${alarm.id}-${operationId}`,
          ...(runtimeMode === "production"
            ? {
                expectedRevision: alarm.revision,
                reason:
                  action === "acknowledge"
                    ? "Alarm Center operator acknowledgement"
                    : alarm.assignee
                      ? "Alarm Center operator self-unassignment"
                      : "Alarm Center operator self-assignment",
              }
            : {}),
        });
      } catch (error) {
        setMutationError(error instanceof Error ? error.message : "告警持久化失败");
      } finally {
        await queryClient.invalidateQueries({ queryKey: ["alarms"] });
      }
    },
    [canCommandAlarms, queryClient, runtimeMode],
  );
  const selectedAlarm = visibleAlarms.find((alarm) => alarm.id === selectedAlarmId) ?? null;
  const featuredAlarm =
    visibleAlarms.find((alarm) => alarm.turbineId === "WT-023") ?? visibleAlarms[0];
  const filtered = useMemo(
    () =>
      visibleAlarms.filter(
        (alarm) =>
          (turbineScope === null || alarm.turbineId === turbineScope) &&
          (severity === "all" || alarm.severity === severity) &&
          (statusFilter === "all" || alarm.status === statusFilter) &&
          (timeWindowHours === 0 ||
            new Date(windFarm.lastUpdatedAt).getTime() - new Date(alarm.triggeredAt).getTime() <=
              timeWindowHours * 3_600_000),
      ),
    [severity, statusFilter, timeWindowHours, turbineScope, visibleAlarms],
  );
  const counts = {
    critical: visibleAlarms.filter((item) => item.severity === "critical").length,
    major: visibleAlarms.filter((item) => item.severity === "major").length,
    warning: visibleAlarms.filter((item) => item.severity === "warning").length,
    diagnosed: visibleAlarms.filter(
      (item) => item.aiStatus === "diagnosed" || item.aiStatus === "action-created",
    ).length,
  };
  const unresolvedCount = visibleAlarms.filter((alarm) => alarm.status !== "resolved").length;
  const analyzingCount = visibleAlarms.filter((alarm) =>
    ["queued", "analyzing"].includes(alarm.aiStatus),
  ).length;
  const liveAlarmId =
    runtimeMode === "production"
      ? (productionStream.lastEvent?.aggregate_id ?? "")
      : alarmStream.frame?.event === "alarm-update"
        ? asText(alarmStream.frame.data.id)
        : "";
  const hasFilters =
    turbineScope !== null || severity !== "all" || statusFilter !== "all" || timeWindowHours !== 0;

  function selectView(groupView: boolean) {
    const url = new URL(window.location.href);
    if (groupView) url.searchParams.set("view", "groups");
    else {
      for (const key of ["view", "start", "end"]) url.searchParams.delete(key);
    }
    url.searchParams.delete("alarm");
    window.history.replaceState(window.history.state, "", url);
    setSelectedAlarmId(null);
    setMutationError(null);
    setShowGroups(groupView);
  }

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/alarms">
      <div className="alarm-heading">
        <PageHeader
          actions={
            runtimeMode === "demo" &&
            featuredAlarm && (
              <Button variant="primary" onClick={() => setSelectedAlarmId(featuredAlarm.id)}>
                <span>
                  查看 {featuredAlarm.turbineId}{" "}
                  <span aria-hidden="true">{localizedSubsystemLabel(featuredAlarm.subsystem)}</span>
                  告警详情
                </span>{" "}
                <ArrowRight size={16} />
              </Button>
            )
          }
          title="告警中心"
          description={<span className="sr-only">工业级告警分级、关联分析与 AI 诊断闭环</span>}
          breadcrumb={["智能运维", "告警中心"]}
          meta={
            <>
              {!showGroups ? (
                <StatusBadge
                  value="critical"
                  label={`${counts.critical} 条严重告警`}
                  tone="critical"
                  pulse
                />
              ) : null}
              <span className="page-meta-text">
                {!showGroups
                  ? `${unresolvedCount} 个活跃告警 · ${analyzingCount} 个正在 AI 分析 · 点击任意行查看告警溯源抽屉 · `
                  : ""}
                {runtimeMode === "production"
                  ? productionStream.status === "connected"
                    ? `SSE 实时 · 游标 ${productionStream.cursor ?? "同步中"}${liveAlarmId ? ` · ${liveAlarmId}` : ""}`
                    : "SSE 正在重连 · 权威快照"
                  : alarmStream.status === "connected"
                    ? `WS 实时 · ${liveAlarmId}`
                    : "数据快照"}
              </span>
              {mutationError ? <span role="alert">写入失败 · {mutationError}</span> : null}
            </>
          }
        />
      </div>

      {runtimeMode === "production" ? (
        <div className="alarm-views" role="group" aria-label="告警视图">
          <Button
            variant={showGroups ? "secondary" : "primary"}
            aria-pressed={!showGroups}
            onClick={() => selectView(false)}
          >
            原始告警
          </Button>
          <Button
            variant={showGroups ? "primary" : "secondary"}
            aria-pressed={showGroups}
            onClick={() => selectView(true)}
          >
            聚合事件
          </Button>
        </div>
      ) : null}
      {showGroups ? (
        <AlarmGroupsPanel canCommand={canCommandAlarms} onCommand={mutateAlarm} />
      ) : (
        <>
          <section className="alarm-summary-grid" aria-label="告警概览">
            {(
              [
                ["critical", "严重", counts.critical, "需立即处理"],
                ["major", "重要", counts.major, "重点关注"],
                ["warning", "警告", counts.warning, "趋势观察"],
                ["all", "AI 已诊断", counts.diagnosed, "已形成结构化判断"],
              ] as const
            ).map(([level, label, count, hint]) => (
              <button
                key={level}
                type="button"
                onClick={() => setSeverity(level)}
                aria-pressed={level === "all" ? undefined : severity === level}
                title={level === "all" ? "显示全部严重度" : undefined}
              >
                <span>
                  <small>{label}</small>
                  <strong>{count}</strong>
                  <em>{hint}</em>
                </span>
                <span className={`summary-icon summary-icon--${level}`} aria-hidden="true">
                  <AlarmTriangle size={20} />
                </span>
              </button>
            ))}
          </section>

          {alarmQuery.isError && (
            <div role="alert" className="alarm-query-error">
              {alarmQuery.data ? "告警刷新失败，当前显示上次快照" : "告警加载失败"}
              <Button
                size="sm"
                disabled={alarmQuery.isFetching}
                onClick={() => void alarmQuery.refetch()}
              >
                重试
              </Button>
            </div>
          )}
          <div className="alarm-stream">
            <DataTable
              quickFilters={
                <div className="alarm-severity" role="group" aria-label="按告警严重度筛选">
                  {(["all", "critical", "major", "warning", "minor", "info"] as const).map(
                    (level) => (
                      <button
                        type="button"
                        key={level}
                        className={cn(severity === level && "active")}
                        aria-pressed={severity === level}
                        onClick={() => setSeverity(level)}
                      >
                        {level === "all" ? "全部" : severityLabel[level]}
                      </button>
                    ),
                  )}
                </div>
              }
              columnPairs={{ code: "title", triggeredAt: "durationMinutes" }}
              columns={alarmColumns}
              csvExport={alarmCsvExport}
              data={filtered}
              emptyMessage={
                alarmQuery.isPending
                  ? "正在加载告警…"
                  : alarmQuery.isError && !alarmQuery.data
                    ? "暂时无法获取告警"
                    : "没有符合当前筛选条件的告警"
              }
              getRowId={alarmRowId}
              initialSorting={[{ id: "triggeredAt", desc: true }]}
              onRowActivate={(alarm) => setSelectedAlarmId(alarm.id)}
              pageSize={8}
              searchPlaceholder="搜索告警、机组或代码…"
              searchTextForRow={alarmSearchText}
              selectedRowId={selectedAlarmId ?? featuredAlarm?.id}
              bulkActions={
                canCommandAlarms
                  ? [
                      {
                        label: "确认所选活跃告警",
                        icon: <ListChecks size={16} aria-hidden="true" />,
                        onActivate: (rows: readonly Alarm[]) => {
                          void Promise.all(
                            rows
                              .filter((alarm) => alarm.status === "active")
                              .map((alarm) => mutateAlarm(alarm, "acknowledge")),
                          );
                        },
                      },
                    ]
                  : []
              }
              filterControls={
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const options: readonly ("all" | Alarm["status"])[] = [
                        "all",
                        "active",
                        "acknowledged",
                        "suppressed",
                        "resolved",
                      ];
                      setStatusFilter(
                        options[(options.indexOf(statusFilter) + 1) % options.length],
                      );
                    }}
                  >
                    <Filter size={14} /> 状态{" "}
                    {statusFilter === "all" ? "全部" : localizedStatusLabel(statusFilter)}{" "}
                    <ChevronDown size={12} />
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const options = [0, 1, 6, 24] as const;
                      setTimeWindowHours(
                        options[(options.indexOf(timeWindowHours) + 1) % options.length],
                      );
                    }}
                  >
                    <Clock3 size={14} /> 触发时间 {timeWindowHours ? `${timeWindowHours}H` : "全部"}{" "}
                    <ChevronDown size={12} />
                  </Button>
                  {turbineScope ? (
                    <Button variant="secondary" onClick={() => setTurbineScope(null)}>
                      机组 {turbineScope} <X size={12} />
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    disabled={!hasFilters}
                    aria-label="清除筛选"
                    title="清除筛选"
                    onClick={() => {
                      setSeverity("all");
                      setStatusFilter("all");
                      setTimeWindowHours(0);
                      setTurbineScope(null);
                    }}
                  >
                    <RotateCcw size={14} />
                  </Button>
                </>
              }
            />
          </div>
          {selectedAlarm ? (
            <AlarmDrawer
              alarm={selectedAlarm}
              production={runtimeMode === "production"}
              onClose={() => setSelectedAlarmId(null)}
              onAcknowledge={() => void mutateAlarm(selectedAlarm, "acknowledge")}
              onToggleAssignment={(alarm) => void mutateAlarm(alarm, "assign")}
              commandsAllowed={canCommandAlarms}
            />
          ) : null}
        </>
      )}
    </AppShell>
  );
}
