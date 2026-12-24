"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Bot,
  Layers3,
  RotateCcw,
  Search,
  TerminalSquare,
} from "lucide-react";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { AgentControlTable } from "@/components/pages/agent-control-table";
import { Avatar, Button } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/data-display/status-badge";
import { agents } from "@/lib/agent-data";
import { activityEvents } from "@/lib/operations-data";
import { apiGet } from "@/lib/api-client";
import type { Agent, AgentLayer, AgentStatus } from "@/lib/types";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import { useRealtimeChannel } from "@/lib/use-realtime-channel";
import { useProductionEvents } from "@/lib/use-production-events";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";
import { asText, cn } from "@/lib/utils";
import { overlayClientAgents } from "@/lib/client-workflow-overlays";
import {
  agentDisplayName,
  agentLayerMeta as layerMeta,
  agentStatusLabel as statusLabel,
} from "@/lib/agent-control-meta";
import { AgentDrawer } from "./agent-control-drawer";
import { AgentMetric } from "./agent-control-metrics";
import {
  currentWorkflowActivity,
  isFeaturedPostHitlActivity,
  workflowAwareTask,
  type AgentCollectionResponse,
  type AgentLedgerResponse,
} from "./agent-control-support";

const layers = ["decision", "review", "execution"] as const;

export function AgentControlPage({ runtimeMode }: { runtimeMode: OpenVigilRuntimeMode }) {
  const { can } = useOpenVigilIdentity();
  const queryClient = useQueryClient();
  const workflow = useDemoWorkflow();
  const [layer, setLayer] = useState<"all" | AgentLayer>("all");
  const [status, setStatus] = useState<"all" | AgentStatus>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const openedFromUrl = useRef(false);
  const isProduction = runtimeMode === "production";
  const agentStream = useRealtimeChannel("agent-events", !isProduction);
  const productionStream = useProductionEvents({
    enabled: isProduction,
    eventTypes: [
      "agent.execution.succeeded",
      "agent.started",
      "agent.stopped",
      "agent.release.deployed",
      "agent.tool.succeeded",
      "agent.tool.failed",
    ],
    cursorKey: "windops.production-events.agents.v1",
    onReady: () => {
      void queryClient.invalidateQueries({ queryKey: ["governed-agents"] });
      void queryClient.invalidateQueries({ queryKey: ["agent-tool-ledger"] });
    },
    onEvent: () => {
      void queryClient.invalidateQueries({ queryKey: ["governed-agents"] });
      void queryClient.invalidateQueries({ queryKey: ["agent-tool-ledger"] });
    },
  });
  const agentsQuery = useQuery({
    queryKey: ["governed-agents", runtimeMode],
    queryFn: ({ signal }) => apiGet<AgentCollectionResponse>("/api/agents", signal),
    enabled: isProduction,
    refetchInterval: isProduction ? 60_000 : false,
  });
  const demoAgents = useMemo(() => overlayClientAgents(agents, workflow), [workflow]);
  const displayAgents = useMemo(
    () => (isProduction ? (agentsQuery.data?.data ?? []) : demoAgents),
    [agentsQuery.data?.data, demoAgents, isProduction],
  );
  const taskFor = useCallback(
    (agent: Agent): string | null =>
      isProduction ? agent.currentTask : workflowAwareTask(agent, workflow),
    [isProduction, workflow],
  );

  const selected = displayAgents.find((agent) => agent.id === selectedId);
  const setSelected = (agent: Agent | null) => setSelectedId(agent?.id ?? null);
  useEffect(() => {
    if (openedFromUrl.current) return;
    const requestedAgentId = new URLSearchParams(window.location.search)
      .get("agent")
      ?.trim()
      .toLowerCase();
    const requestedAgent = requestedAgentId
      ? displayAgents.find((agent) => agent.id === requestedAgentId)
      : undefined;
    if (!requestedAgent) return;

    const timer = window.setTimeout(() => {
      openedFromUrl.current = true;
      setSelectedId(requestedAgent.id);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [displayAgents]);

  const ledgerQuery = useQuery({
    queryKey: ["agent-tool-ledger"],
    queryFn: ({ signal }) => apiGet<AgentLedgerResponse>("/api/agent-tools?limit=100", signal),
    refetchInterval: isProduction ? 60_000 : 15_000,
  });
  const executions = ledgerQuery.data?.data.executionHistory ?? [];
  const publicActivityEvents = useMemo(
    () =>
      isProduction
        ? []
        : [
            ...currentWorkflowActivity(workflow.auditTrail),
            ...activityEvents.filter(
              (event) => !isFeaturedPostHitlActivity(event.missionId, event.kind),
            ),
          ].sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp)),
    [isProduction, workflow.auditTrail],
  );
  const active = displayAgents.filter((agent) =>
    ["working", "thinking", "reviewing"].includes(agent.status),
  ).length;
  const online = displayAgents.filter(
    (agent) => agent.status !== "offline" && agent.status !== "failed",
  ).length;
  const filtered = useMemo(
    () =>
      displayAgents.filter(
        (agent) =>
          (layer === "all" || agent.layer === layer) &&
          (status === "all" || agent.status === status) &&
          [
            agent.id,
            agent.name,
            agent.shortName,
            agentDisplayName(agent.id, agent.name),
            agent.role,
            taskFor(agent),
            agent.currentMissionId,
            ...agent.skills,
            ...agent.tools,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [displayAgents, layer, query, status, taskFor],
  );
  const totalRequests = displayAgents.reduce((sum, agent) => sum + agent.metrics.requests24h, 0);
  const totalTools = displayAgents.reduce((sum, agent) => sum + agent.metrics.toolCalls24h, 0);
  const avgSuccess =
    displayAgents.reduce((sum, agent) => sum + agent.metrics.successRate, 0) /
    Math.max(displayAgents.length, 1);
  const avgLatency =
    displayAgents.reduce((sum, agent) => sum + agent.metrics.averageLatencySeconds, 0) /
    Math.max(displayAgents.length, 1);
  const totalTokens = displayAgents.reduce((sum, agent) => sum + agent.metrics.tokenUsage24h, 0);
  const missionsCompleted = displayAgents.reduce(
    (sum, agent) => sum + agent.metrics.missionsCompleted,
    0,
  );
  const durableRequests =
    ledgerQuery.data?.meta.totalHistoryCount ?? ledgerQuery.data?.meta.historyCount ?? 0;
  const durableTools = executions.length;
  const durableSuccess = durableTools
    ? (executions.filter((execution) => execution.status === "succeeded").length / durableTools) *
      100
    : null;
  const durableLatency = durableTools
    ? executions.reduce((sum, execution) => sum + execution.latencyMs, 0) / durableTools / 1_000
    : null;
  const durableTokens = executions.reduce(
    (sum, execution) => sum + (execution.tokenEstimate?.total ?? 0),
    0,
  );
  const liveAgentEvent =
    agentStream.frame?.event === "agent-activity" &&
    !isFeaturedPostHitlActivity(
      asText(agentStream.frame.data.missionId),
      asText(agentStream.frame.data.kind),
    )
      ? {
          id: agentStream.frame.correlationId,
          agentId: asText(agentStream.frame.data.agentId),
          actorLabel: asText(agentStream.frame.data.actorLabel, "OpenVigil Agent"),
          title: asText(agentStream.frame.data.title, "收到 Agent 活动"),
          outcome: asText(agentStream.frame.data.outcome, "neutral"),
          timestamp: agentStream.frame.emittedAt,
        }
      : null;

  const loading = isProduction && agentsQuery.isPending;
  const unavailable = isProduction && !agentsQuery.data;
  const samples = displayAgents.map((agent) => agent.metrics);
  const success = durableSuccess ?? avgSuccess;
  const tokens = durableTokens || totalTokens;
  const tokenLabel =
    !durableTokens && tokens >= 1_000_000
      ? `${(tokens / 1_000_000).toFixed(2)}M`
      : tokens.toLocaleString("zh-CN");
  const missionId = filtered.find((agent) => agent.currentMissionId)?.currentMissionId;
  const missionHref = missionId ? `/missions/${encodeURIComponent(missionId)}` : "/missions";
  const connected = (isProduction ? productionStream : agentStream).status === "connected";
  const connection = isProduction
    ? connected
      ? `SSE 实时 · 游标 ${productionStream.cursor ?? "同步中"}`
      : "SSE 重连中 · 60 秒对账"
    : connected
      ? "WS 实时"
      : "数据快照";

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/agents">
      <div className="agent-control">
        <PageHeader
          title="Agent 控制中心"
          description={
            unavailable
              ? loading
                ? "正在加载生产 Agent 注册表…"
                : "生产 Agent 注册表不可用"
              : `${displayAgents.length} 个受版本治理的风电运维专业 Agent · 分层实时运行态与持久化执行账本`
          }
          breadcrumb={["AI 运营", "Agent 控制中心"]}
          actions={
            <>
              {!unavailable && (
                <StatusBadge
                  value="online"
                  tone={
                    !displayAgents.length
                      ? "neutral"
                      : online === displayAgents.length
                        ? "success"
                        : "warning"
                  }
                  label={`${online} / ${displayAgents.length} Agent 在线`}
                />
              )}
              {can("view.missions") && (
                <a
                  className="button button--primary button--md"
                  href={missionHref}
                  title={missionId ?? undefined}
                >
                  {missionId ? "追踪协同 Mission" : "打开 Mission 中心"} <ArrowRight size={16} />
                </a>
              )}
            </>
          }
        />
        {isProduction && agentsQuery.isError ? (
          <section className="card agent-message critical-text" role="alert">
            生产 Agent 注册表不可用：
            {agentsQuery.error instanceof Error ? agentsQuery.error.message : "未知错误"}
            。演示 Agent 已禁用，不会作为降级数据展示。
            <Button
              variant="secondary"
              disabled={agentsQuery.isFetching}
              onClick={() => void agentsQuery.refetch()}
            >
              重试
            </Button>
          </section>
        ) : null}

        <section className="agent-observability" aria-label="Agent 运行指标" aria-busy={loading}>
          <AgentMetric
            metric="requests24h"
            samples={samples}
            value={
              unavailable && !ledgerQuery.data
                ? "—"
                : (isProduction
                    ? durableRequests + totalRequests
                    : durableRequests || totalRequests
                  ).toLocaleString("zh-CN")
            }
            hint={isProduction ? "持久化执行统计" : "+12.4%"}
          />
          <AgentMetric
            metric="toolCalls24h"
            samples={samples}
            value={
              unavailable && !ledgerQuery.data
                ? "—"
                : (isProduction
                    ? durableTools + totalTools
                    : durableTools || totalTools
                  ).toLocaleString("zh-CN")
            }
            hint={isProduction ? "治理工具账本" : "3.1 次/请求"}
          />
          <AgentMetric
            metric="successRate"
            samples={samples}
            value={!samples.length && !durableTools ? "—" : success.toFixed(1) + "%"}
            hint={isProduction ? "按已完成执行计算" : "目标 ≥95%"}
          />
          <AgentMetric
            metric="averageLatencySeconds"
            samples={samples}
            value={
              !samples.length && !durableTools
                ? "—"
                : (durableLatency ?? avgLatency).toFixed(1) + "s"
            }
            hint={isProduction ? "端到端实测" : "-0.8s"}
          />
          <AgentMetric
            metric="tokenUsage24h"
            samples={samples}
            value={unavailable && !durableTokens ? "—" : tokenLabel}
            hint={isProduction ? "未接入计费时为 0" : "预算 63%"}
          />
        </section>

        <section className="card agent-toolbar" aria-label="筛选 Agent">
          <label className="agent-search">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索 Agent 名称、角色或任务…"
              aria-label="搜索 Agent"
            />
          </label>
          <div className="agent-layers" role="group" aria-label="组织层级">
            {(["all", ...layers] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={layer === item}
                onClick={() => setLayer(item)}
              >
                {item === "all" ? "全部" : layerMeta[item].label}
              </button>
            ))}
          </div>
          <div className="agent-actions">
            <select
              value={status}
              aria-label="Agent 状态"
              onChange={(event) => setStatus(event.target.value as AgentStatus | "all")}
            >
              <option value="all">全部状态 {displayAgents.length}</option>
              {Object.entries(statusLabel).map(([value, label]) => (
                <option key={value} value={value}>
                  {label} {displayAgents.filter((agent) => agent.status === value).length}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="icon"
              disabled={layer === "all" && status === "all" && !query}
              onClick={() => {
                setLayer("all");
                setStatus("all");
                setQuery("");
              }}
              title="重置筛选"
              aria-label="重置筛选"
            >
              <RotateCcw size={14} />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() =>
                document
                  .getElementById("agent-live-activity")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              title="实时日志"
              aria-label="实时日志"
            >
              <TerminalSquare size={15} />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() =>
                document
                  .getElementById("agent-organization")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              title="组织视图"
              aria-label="组织视图"
            >
              <Layers3 size={15} />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              disabled={!displayAgents.length}
              onClick={() => setSelected(displayAgents[0] ?? null)}
              title="查看 Agent"
              aria-label="查看 Agent"
            >
              <Bot size={16} />
            </Button>
          </div>
          <span role="status">{loading ? "正在加载…" : `共 ${filtered.length} 个专业 Agent`}</span>
        </section>

        <section className="agent-organization" id="agent-organization" aria-label="Agent 组织视图">
          {!filtered.length && !unavailable && (
            <p className="card agent-message">
              {displayAgents.length ? "没有符合当前条件的 Agent。" : "暂无已注册的 Agent。"}
            </p>
          )}
          {layers.map((agentLayer) => {
            const meta = layerMeta[agentLayer];
            const layerAgents = filtered.filter((agent) => agent.layer === agentLayer);
            if (!layerAgents.length) return null;
            return (
              <div className="agent-layer" key={agentLayer}>
                <h2>
                  <button
                    type="button"
                    className="agent-layer__header"
                    aria-pressed={layer === agentLayer}
                    onClick={() => setLayer(layer === agentLayer ? "all" : agentLayer)}
                  >
                    <strong>{meta.label}</strong>
                    <StatusBadge
                      value={agentLayer}
                      tone={
                        agentLayer === "decision"
                          ? "info"
                          : agentLayer === "review"
                            ? "warning"
                            : "success"
                      }
                      label={`${layerAgents.length} 个 Agent`}
                    />
                    <small>{meta.description}</small>
                  </button>
                </h2>
                <div className="agent-card-grid">
                  {layerAgents.map((agent) => {
                    const name = agentDisplayName(agent.id, agent.shortName);
                    const task = taskFor(agent) ?? "等待新任务";
                    return (
                      <button
                        className="card agent-card"
                        aria-haspopup="dialog"
                        onClick={() => setSelected(agent)}
                        key={agent.id}
                      >
                        <span className="agent-card__top">
                          <Avatar label={name} />
                          <span title={`${name} · ${agent.role}`}>
                            <strong>{name}</strong>
                            <small>{agent.role}</small>
                          </span>
                          <StatusBadge
                            value={agent.status}
                            label={statusLabel[agent.status]}
                            pulse={["working", "thinking", "reviewing"].includes(agent.status)}
                          />
                        </span>
                        <span className="agent-card__task">
                          <small>
                            当前任务
                            <span>
                              {agent.tools.length} 个工具 ·{" "}
                              {agent.lastActiveAt
                                ? new Date(agent.lastActiveAt).toLocaleTimeString("zh-CN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    hour12: false,
                                  })
                                : "暂无执行"}
                            </span>
                          </small>
                          <strong title={task}>{task}</strong>
                          <em className="mono">{agent.currentMissionId ?? "暂无活动 Mission"}</em>
                        </span>
                        <span className="agent-card__metrics">
                          <span>队列 {agent.queueDepth}</span>
                          <span>
                            成功率 <strong>{agent.metrics.successRate}%</strong>
                          </span>
                          <span>
                            延迟 <strong>{agent.metrics.averageLatencySeconds}s</strong>
                          </span>
                        </span>
                        <span className="sr-only">查看详情</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>
        <section className="agent-history" id="agent-live-activity" aria-label="实时日志">
          <div className="agent-history__meta">
            <StatusBadge
              value="working"
              label={`${active} 个 Agent 活跃 · ${connection}`}
              tone="info"
              pulse={connected}
            />
            <span>
              执行账本{" "}
              {ledgerQuery.isError
                ? isProduction
                  ? "不可用 · 已停止展示"
                  : "不可用 · 使用快照"
                : (ledgerQuery.data?.meta.persistence ?? "加载中")}
            </span>
            {(samples.length > 0 || durableTools > 0) && (
              <span>失败率 {(100 - success).toFixed(1)}%</span>
            )}
            <span>
              已完成 Mission <strong>{unavailable ? "—" : missionsCompleted}</strong> ·{" "}
              {isProduction ? "仅统计持久化闭环" : "全周期演示数据"}
            </span>
          </div>
          <section className="card agent-live-strip" aria-label="过去 24 小时 Agent 活动">
            <span className="agent-live-strip__title">
              <Activity size={14} />
              <span>
                <strong>24 小时 Agent 活动</strong>
                <small>公开结构化事件</small>
              </span>
            </span>
            {liveAgentEvent ? (
              <span className="agent-live-strip__event" key={liveAgentEvent.id}>
                <i className={cn(`agent-live-strip__dot--${liveAgentEvent.outcome}`)} />
                <span>
                  <strong>
                    {agentDisplayName(liveAgentEvent.agentId, liveAgentEvent.actorLabel)}
                  </strong>
                  <small>{liveAgentEvent.title}</small>
                </span>
                <time>
                  {new Date(liveAgentEvent.timestamp).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  })}
                </time>
              </span>
            ) : null}
            {isProduction && !executions.length ? (
              <span className="agent-live-strip__event">
                <span>
                  <strong>暂无持久化工具执行</strong>
                  <small>生产模式不会用演示活动补位</small>
                </span>
              </span>
            ) : null}
            {isProduction
              ? executions.slice(0, 5).map((execution) => (
                  <span className="agent-live-strip__event" key={execution.executionId}>
                    <i
                      className={cn(
                        `agent-live-strip__dot--${execution.status === "succeeded" ? "success" : "attention"}`,
                      )}
                    />
                    <span>
                      <strong>
                        {agentDisplayName(
                          execution.agentId,
                          execution.agentId.replaceAll("_", " "),
                        )}
                      </strong>
                      <small>
                        {execution.request.tool} · {execution.latencyMs} ms
                      </small>
                    </span>
                    <time>
                      {new Date(execution.completedAt).toLocaleTimeString("zh-CN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </time>
                  </span>
                ))
              : null}
            {publicActivityEvents.slice(0, 5).map((event) => (
              <span className="agent-live-strip__event" key={event.id}>
                <i className={cn(`agent-live-strip__dot--${event.outcome}`)} />
                <span>
                  <strong>{agentDisplayName(event.agentId ?? "", event.actorLabel)}</strong>
                  <small>{event.title}</small>
                </span>
                <time>
                  {new Date(event.timestamp).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  })}
                </time>
              </span>
            ))}
          </section>
        </section>
        <section aria-labelledby="agent-table-title" id="agent-table">
          <div className="page-header__copy">
            <span className="eyebrow">运营执行账本</span>
            <h2 id="agent-table-title">Agent 表格</h2>
            <p>统一的搜索、排序、列显隐、分页、行选择、批量检查与 CSV 导出视图。</p>
          </div>
          <AgentControlTable
            rows={filtered.map((agent) => ({
              agent,
              currentTask: taskFor(agent) ?? "等待新任务",
            }))}
            selectedAgentId={selected?.id ?? null}
            onInspect={setSelected}
          />
        </section>
      </div>
      {selected ? (
        <AgentDrawer
          agent={selected}
          onClose={() => setSelected(null)}
          executions={executions.filter(
            (execution) =>
              execution.agentId === selected.id || execution.agentId === selected.agentKey,
          )}
          publicEvents={publicActivityEvents}
          currentTask={taskFor(selected)}
          runtimeMode={runtimeMode}
          onChanged={() => agentsQuery.refetch()}
        />
      ) : null}
    </AppShell>
  );
}
