"use client";

import { useState } from "react";
import {
  Activity,
  TriangleAlert as AlarmTriangle,
  ArrowRight,
  Bot,
  CircleCheck,
  ClipboardCheck,
  FileText,
  Gauge,
  Radio,
  Thermometer,
  Wind,
  Wrench,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { AssetProfile, chartPoints, TelemetryPanel, TurbineHeader } from "./turbine-detail-panels";
import { Card, CardHeader, KeyValue, Progress } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/data-display/status-badge";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { getFeaturedMissionNarrative } from "@/lib/demo-workflow";
import { getTurbine, turbine023, windFarm } from "@/lib/farm-data";
import { knowledgeDocuments } from "@/lib/knowledge-data";
import { alarms, featuredMission, missions, workOrders } from "@/lib/operations-data";
import { scadaSeries, subsystemHealth } from "@/lib/telemetry-data";
import type { WindTurbine, WorkOrderStatus, SubsystemHealth } from "@/lib/types";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";
import { cn } from "@/lib/utils";
import {
  buildGenericSubsystemAssessments,
  type GenericSubsystemAssessment,
} from "@/lib/generic-subsystem-data";
import {
  subsystemStateLabel as stateLabel,
  turbineDetailTabLabels,
  turbineDetailTabs as tabs,
  type TurbineDetailTab as Tab,
} from "./turbine-detail-support";
import { ProductionTurbineDetailPage } from "./production-turbine-detail-page";

const statusLabels: Record<WindTurbine["status"], string> = {
  running: "运行中",
  warning: "预警运行",
  critical: "故障",
  maintenance: "维护中",
  offline: "离线",
  "communication-lost": "通信中断",
};

function series(metric: string) {
  return chartPoints(scadaSeries.find((item) => item.metric === metric));
}

function DemoTelemetry({ turbine, alarmRecords }: { turbine: WindTurbine; alarmRecords?: number }) {
  const featured = turbine.id === turbine023.id;
  return (
    <TelemetryPanel
      turbineId={turbine.id}
      detail={featured ? "数据质量良好 · 12 秒前更新" : "确定性场站快照 · 数据质量良好"}
      summary={featured ? "稳定输出，存在 6% 功率波动" : "SCADA 演示历史"}
    >
      <div className="live-metric-grid">
        <div>
          <span>
            <Activity size={14} /> 有功功率
          </span>
          <strong>
            {turbine.powerMW.toFixed(2)} <small>MW</small>
          </strong>
          <em>{Math.round((turbine.powerMW / turbine.ratedPowerMW) * 100)}% 额定功率</em>
        </div>
        <div>
          <span>
            <Wind size={14} /> 风速
          </span>
          <strong>
            {turbine.windSpeedMps.toFixed(1)} <small>m/s</small>
          </strong>
          <em>{featured ? "东南风 128°" : `机舱方向 ${turbine.nacelleDirectionDeg}°`}</em>
        </div>
        <div
          className={turbine.status === "running" || featured ? "live-metric--stable" : undefined}
        >
          <span>
            <Gauge size={14} /> 转子转速
          </span>
          <strong>
            {turbine.rotorSpeedRpm.toFixed(1)} <small>rpm</small>
          </strong>
          <em>
            {turbine.status === "running" || featured ? "稳定" : statusLabels[turbine.status]}
          </em>
        </div>
        {featured ? (
          <div className="live-metric--warning">
            <span>
              <Thermometer size={14} /> 主轴承温度
            </span>
            <strong>
              76.4 <small>°C</small>
            </strong>
            <em>+8.4°C 基线偏差</em>
          </div>
        ) : (
          <div>
            <span>
              <AlarmTriangle size={14} /> 活跃告警
            </span>
            <strong>{turbine.activeAlarmCount}</strong>
            <em>{alarmRecords} 条关联记录</em>
          </div>
        )}
      </div>
    </TelemetryPanel>
  );
}

const subsystemTones = {
  healthy: "success",
  watch: "warning",
  degraded: "critical",
  critical: "critical",
  maintenance: "info",
  offline: "offline",
} as const;
function Subsystems({
  turbineId,
  items,
  description,
}: {
  turbineId: string;
  items: readonly (SubsystemHealth | GenericSubsystemAssessment)[];
  description: string;
}) {
  const id = encodeURIComponent(turbineId);
  return (
    <Card className="subsystem-panel" id="health">
      <CardHeader
        title={`${items.length} 大子系统健康状态`}
        description={description}
        action={
          <a className="text-link" href={`/scada?turbineId=${id}`}>
            查看测点监测 <ArrowRight size={13} />
          </a>
        }
      />
      <div className="subsystem-grid">
        {items.map((item) => {
          const tone = subsystemTones[item.state];
          return (
            <a
              className={cn("subsystem-item", tone === "critical" && "subsystem-item--focus")}
              key={item.key}
              href={`/digital-twin?turbineId=${id}&subsystem=${encodeURIComponent(item.key)}`}
              title={`在数字孪生中查看${item.name}`}
            >
              <div className="subsystem-item__top">
                <strong>{item.name}</strong>
                <StatusBadge
                  value={item.state}
                  label={stateLabel(item.state)}
                  tone={tone}
                  compact
                />
              </div>
              <div className="subsystem-score">
                <strong>{item.healthScore}</strong>
                <span>/ 100</span>
              </div>
              <Progress value={item.healthScore} tone={tone} label={`${item.name}健康度`} />
              <div className="subsystem-item__footer">
                {"anomalyScore" in item ? (
                  <>
                    <span>异常 {item.anomalyScore.toFixed(2)}</span>
                    <span>告警 {item.activeAlarmCount}</span>
                  </>
                ) : (
                  <>
                    <span>资产快照</span>
                    <span>告警 {item.alertCount}</span>
                  </>
                )}
              </div>
            </a>
          );
        })}
      </div>
    </Card>
  );
}

const assetEvents = [
  { title: "主轴承振动告警升级", meta: "ALM-2026-0031 · 今天 09:42", tone: "critical" },
  { title: "多 Agent 诊断完成", meta: "四类证据已汇总 · 今天 09:31", tone: "info" },
  { title: "季度润滑系统巡检", meta: "WO-20260702-008 · 2026/07/02", tone: "offline" },
  { title: "振动传感器校准", meta: "结果正常 · 2026/06/18", tone: "success" },
] as const;

function OverviewTab({
  turbineHealthScore,
  mainBearingHealthScore,
  closed,
}: {
  turbineHealthScore: number;
  mainBearingHealthScore: number;
  closed: boolean;
}) {
  const assessments = subsystemHealth.map((item) => {
    if (item.key === "main-bearing")
      return {
        ...item,
        healthScore: mainBearingHealthScore,
        ...(closed && { state: "watch" as const, anomalyScore: 0.42, activeAlarmCount: 0 }),
      };
    return item;
  });
  const bearing = assessments.find((item) => item.key === "main-bearing");
  return (
    <div className="asset-overview-grid">
      <AssetProfile
        id={turbine023.id}
        manufacturer={turbine023.manufacturer}
        model={turbine023.model}
        assessment={
          <section className="bearing-focus-card" data-tone={closed ? "success" : "critical"}>
            <div className="bearing-focus-card__header">
              <h2>
                {closed ? <CircleCheck size={16} /> : <AlarmTriangle size={16} />} 主要风险 ·
                主轴承早期退化
              </h2>
              <StatusBadge
                value={closed ? "verified" : "high"}
                label={closed ? "已复测" : "高风险"}
                tone={closed ? "success" : "critical"}
              />
            </div>
            <p>
              {closed
                ? "现场检查与复测已经完成，振动及温升回落。结果已回写健康评估并形成知识案例。"
                : "振动 RMS 持续升高并与温升、功率波动呈相关性，四类证据已进入人工复核。"}
            </p>
            <div className="risk-stat-grid">
              <div>
                <small>主轴承健康度</small>
                <strong>{mainBearingHealthScore} / 100</strong>
              </div>
              <div>
                <small>异常得分</small>
                <strong>{bearing?.anomalyScore.toFixed(2) ?? "—"}</strong>
              </div>
            </div>
            <div className="bearing-focus-card__action">
              <span>
                {closed ? "Knowledge Agent 已完成闭环案例向量化" : "AI 建议降载运行，72 小时内检查"}
              </span>
              <a href={closed ? `/missions/${featuredMission.id}` : "/decisions"}>
                {closed ? "查看闭环" : "审批"} <ArrowRight size={13} />
              </a>
            </div>
          </section>
        }
      >
        <KeyValue label="额定功率" value={`${turbine023.ratedPowerMW.toFixed(1)} MW`} />
        <KeyValue label="投运年限" value="4.7 年" />
        <KeyValue label="全周期可利用率" value={<span className="success-text">97.2%</span>} />
      </AssetProfile>
      <DemoTelemetry turbine={turbine023} />
      <Subsystems
        turbineId={turbine023.id}
        items={assessments}
        description="基于 SCADA、振动和维护数据的综合评估"
      />
      <Card className="asset-history-card">
        <CardHeader title="最近资产事件" description="维护、告警与 AI 分析闭环记录" />
        <div className="asset-history-list">
          {assetEvents.map((event) => (
            <div key={event.title}>
              <span className="history-icon">
                <CircleCheck size={16} />
              </span>
              <span>
                <strong>{event.title}</strong>
                <small>{event.meta}</small>
              </span>
              <StatusBadge value="record" label="记录" tone={event.tone} compact />
            </div>
          ))}
        </div>
        <div className="asset-history-context">
          <KeyValue label="序列号" value={turbine023.serialNumber} mono />
          <KeyValue label="整机健康度" value={`${turbineHealthScore} / 100`} />
          <KeyValue
            label="主轴承关联告警"
            value={`${bearing?.activeAlarmCount ?? 0} · ${closed ? "现场复测已关闭" : "需联合核验"}`}
          />
          <KeyValue label="异常得分" value={closed ? "回落至关注区" : "高于阈值"} />
          <a className="text-link" href={`/missions/${featuredMission.id}`}>
            {closed ? "查看闭环" : "查看决策"} <ArrowRight size={13} />
          </a>
        </div>
      </Card>
    </div>
  );
}

function ScadaTab() {
  return (
    <div className="two-column-content">
      <Card>
        <CardHeader
          eyebrow="SCADA · 24H"
          title="主轴承振动 RMS"
          description="阈值、异常点与 AI 事件联动"
        />
        <TimeSeriesChart
          data={series("main-bearing-vibration-rms")}
          height={300}
          unit="mm/s"
          threshold={4.5}
          primaryName="振动 RMS"
        />
      </Card>
      <Card>
        <CardHeader
          eyebrow="关联信号"
          title="主轴承温度"
          description="与振动异常存在 0.79 相关度"
        />
        <TimeSeriesChart
          data={series("main-bearing-temperature")}
          height={300}
          unit="°C"
          threshold={75}
          primaryName="轴承温度"
        />
      </Card>
    </div>
  );
}

function HealthTab() {
  return (
    <div className="health-detail-layout">
      <Card className="health-matrix-card">
        <CardHeader
          eyebrow="资产健康"
          title="子系统风险矩阵"
          description="证据等级 × 后果的综合风险排序"
        />
        <div className="risk-matrix">
          <div className="risk-axis risk-axis--y">证据等级 ↑</div>
          {[5, 4, 3, 2, 1].flatMap((row) =>
            [1, 2, 3, 4, 5].map((column) => {
              const level =
                row * column >= 16
                  ? "critical"
                  : row * column >= 10
                    ? "high"
                    : row * column >= 5
                      ? "medium"
                      : "low";
              const bearing = row === 4 && column === 4;
              return (
                <div key={`${row}-${column}`} className={cn("risk-cell", `risk-cell--${level}`)}>
                  {bearing ? <span>主轴承</span> : null}
                </div>
              );
            }),
          )}
          <div className="risk-axis risk-axis--x">后果严重度 →</div>
        </div>
      </Card>
      <Card>
        <CardHeader eyebrow="退化趋势" title="健康趋势" description="过去 90 天持续下降" />
        <TimeSeriesChart
          data={series("anomaly-score")}
          height={290}
          unit="score"
          threshold={0.7}
          primaryName="异常得分"
        />
      </Card>
    </div>
  );
}

function RelatedList({
  type,
  knowledgeCaseId,
  workflowWorkOrderStatus,
}: {
  type: "alarms" | "maintenance" | "documents";
  knowledgeCaseId?: string | null;
  workflowWorkOrderStatus?: WorkOrderStatus;
}) {
  const items =
    type === "alarms"
      ? alarms
          .filter((item) => item.turbineId === turbine023.id)
          .map((item) => ({
            id: item.id,
            title: item.title,
            meta: `${item.code} · ${item.severity.toUpperCase()}`,
            status: item.status,
            ...(item.missionId === featuredMission.id && workflowWorkOrderStatus === "completed"
              ? { status: "resolved" }
              : {}),
          }))
      : type === "maintenance"
        ? workOrders
            .filter((item) => item.turbineId === turbine023.id)
            .map((item) => ({
              id: item.id,
              title: item.issue,
              meta: `${item.assignedTeam} · ${new Date(item.plannedStart).toLocaleDateString("zh-CN")}`,
              status:
                item.id === "WO-20260823-017" && workflowWorkOrderStatus
                  ? workflowWorkOrderStatus
                  : item.status,
            }))
        : knowledgeDocuments
            .filter((item) => item.relatedTurbineIds.includes(turbine023.id))
            .map((item) => ({
              id: item.id,
              title: item.title,
              meta: `${item.type} · ${item.version}`,
              status: item.vectorized ? "vectorized" : "pending",
            }));
  const displayItems =
    knowledgeCaseId && type === "documents"
      ? [
          {
            id: knowledgeCaseId,
            title: "WT-023 主轴承退化诊断与现场复测闭环案例",
            meta: "failure-case · Closed-loop v1.0",
            status: "vectorized",
          },
          ...items,
        ]
      : items;
  return (
    <Card className="related-records">
      <CardHeader
        eyebrow="关联记录"
        title={type === "alarms" ? "相关告警" : type === "maintenance" ? "维护记录" : "关联文档"}
        description={`与 ${turbine023.id} 资产关联的可追溯记录`}
      />
      <div className="related-list">
        {displayItems.map((item) => (
          <div key={item.id}>
            <span className="related-list__icon">
              {type === "alarms" ? (
                <AlarmTriangle size={15} />
              ) : type === "maintenance" ? (
                <ClipboardCheck size={15} />
              ) : (
                <FileText size={15} />
              )}
            </span>
            <span>
              <strong>{item.title}</strong>
              <small>
                {item.id} · {item.meta}
              </small>
            </span>
            <StatusBadge value={item.status} compact />
          </div>
        ))}
      </div>
    </Card>
  );
}

function GenericTurbineDetailPage({ turbine }: { turbine: WindTurbine }) {
  const relatedAlarms = alarms.filter((item) => item.turbineId === turbine.id);
  const relatedWorkOrders = workOrders.filter((item) => item.turbineId === turbine.id);
  const relatedMissions = missions.filter((item) => item.turbineId === turbine.id);
  const relatedDocuments = knowledgeDocuments
    .filter((document) => !document.equipment.startsWith("WT-023"))
    .slice(0, 4);
  const assessments = buildGenericSubsystemAssessments(turbine);

  return (
    <AppShell runtimeMode="demo" activePath={`/turbines/${turbine.id}`}>
      <TurbineHeader
        turbineId={turbine.id}
        farmName={windFarm.name}
        model={turbine.model}
        description={`机组实时状态、健康评估、告警与维护记录 · 资产记录 ${turbine.serialNumber}`}
        status={<StatusBadge value={turbine.status} label={statusLabels[turbine.status]} />}
        healthScore={turbine.healthScore}
        diagnosis={
          turbine.currentMissionId
            ? { href: `/missions/${turbine.currentMissionId}`, label: "打开 AI 诊断" }
            : undefined
        }
        dataLink
      >
        <nav className="detail-tabs" aria-label="机组详情标签页">
          <a className="active" href="#overview">
            概览
          </a>
          <a href={`/scada?turbineId=${turbine.id}`}>SCADA</a>
          <a href="#health">健康</a>
          <a href={`/alarms?turbineId=${turbine.id}`}>
            告警 <span>{relatedAlarms.length}</span>
          </a>
          <a
            href={
              turbine.currentMissionId
                ? `/missions/${turbine.currentMissionId}`
                : `/missions?turbineId=${turbine.id}`
            }
          >
            Mission <span>{relatedMissions.length}</span>
          </a>
          <a href={`/work-orders?turbineId=${turbine.id}`}>
            维护 <span>{relatedWorkOrders.length}</span>
          </a>
          <a href="#documents">文档</a>
        </nav>
      </TurbineHeader>
      <div className="asset-overview-grid asset-overview-grid--generic" id="overview">
        <AssetProfile
          id={turbine.id}
          manufacturer={turbine.manufacturer}
          model={turbine.model}
          assessment={
            <section
              className="bearing-focus-card"
              data-tone={
                turbine.healthScore >= 90
                  ? "success"
                  : turbine.healthScore >= 75
                    ? "warning"
                    : "critical"
              }
            >
              <div className="bearing-focus-card__header">
                <h2>
                  <Activity size={16} /> 资产评估 ·{" "}
                  {turbine.healthScore >= 90
                    ? "运行状态健康"
                    : turbine.healthScore >= 75
                      ? "建议持续关注"
                      : "需要优先处置"}
                </h2>
                <StatusBadge value={turbine.status} label={statusLabels[turbine.status]} />
              </div>
              <p>综合 SCADA 运行状态、活跃告警和最近维护记录形成当前健康快照。</p>
              <div className="risk-stat-grid">
                <div>
                  <small>健康度</small>
                  <strong>{turbine.healthScore} / 100</strong>
                </div>
                <div>
                  <small>可利用率</small>
                  <strong>{turbine.availabilityPercent.toFixed(1)}%</strong>
                </div>
              </div>
              <div className="bearing-focus-card__action">
                <a href={`/alarms?turbineId=${turbine.id}`}>
                  活跃告警 {turbine.activeAlarmCount} 条
                </a>
                <a href={`/work-orders?turbineId=${turbine.id}`}>
                  维护记录 {relatedWorkOrders.length} 张工单
                </a>
              </div>
            </section>
          }
        >
          <KeyValue label="额定功率" value={`${turbine.ratedPowerMW.toFixed(1)} MW`} />
          <KeyValue label="序列号" value={turbine.serialNumber} mono />
          <KeyValue label="可利用率" value={`${turbine.availabilityPercent.toFixed(1)}%`} />
          <KeyValue label="当前 Mission" value={turbine.currentMissionId ?? "—"} mono />
        </AssetProfile>
        <DemoTelemetry turbine={turbine} alarmRecords={relatedAlarms.length} />
        <Subsystems
          turbineId={turbine.id}
          items={assessments}
          description={`${turbine.id} · 资产快照的确定性演示映射`}
        />
        <Card className="asset-history-card">
          <CardHeader
            eyebrow="维护历史"
            title="关联工单"
            description={`与 ${turbine.id} 关联的可追溯维护记录`}
          />
          <div className="asset-history-list">
            {relatedWorkOrders.length ? (
              relatedWorkOrders.map((item) => (
                <div key={item.id}>
                  <span className="history-icon history-icon--maintenance">
                    <Wrench size={14} />
                  </span>
                  <span>
                    <strong>{item.issue}</strong>
                    <small>
                      {item.id} · {item.assignedTeam}
                    </small>
                  </span>
                  <StatusBadge value={item.status} compact />
                </div>
              ))
            ) : (
              <div>
                <span className="history-icon">
                  <ClipboardCheck size={14} />
                </span>
                <span>
                  <strong>暂无维护工单</strong>
                  <small>可从工单中心创建新的计划任务</small>
                </span>
              </div>
            )}
          </div>
        </Card>
        <Card className="asset-history-card">
          <CardHeader
            eyebrow="告警与 Mission"
            title="事件与诊断任务"
            description={`${turbine.id} 的关联告警及诊断任务`}
          />
          <div className="asset-history-list">
            {relatedAlarms.map((item) => (
              <a href={`/alarms?alarm=${item.id}`} key={item.id}>
                <span className="history-icon">
                  <AlarmTriangle size={14} />
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <small>
                    {item.id} · {item.subsystem}
                  </small>
                </span>
                <StatusBadge value={item.status} compact />
              </a>
            ))}
            {relatedMissions.map((item) => (
              <a href={`/missions/${item.id}`} key={item.id}>
                <span className="history-icon">
                  <Bot size={14} />
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <small>
                    {item.id} · lead {item.leadAgentId}
                  </small>
                </span>
                <StatusBadge value={item.status} compact />
              </a>
            ))}
            {!relatedAlarms.length && !relatedMissions.length ? (
              <div>
                <span className="history-icon">
                  <Radio size={14} />
                </span>
                <span>
                  <strong>当前没有关联事件</strong>
                  <small>告警中心和 Mission 中心均保留该资产筛选入口</small>
                </span>
              </div>
            ) : null}
          </div>
        </Card>
        <Card className="asset-history-card" id="documents">
          <CardHeader
            eyebrow="文档"
            title="适用文档"
            description="设备手册、维护规程与技术标准，点击查看知识库来源"
          />
          <div className="asset-history-list">
            {relatedDocuments.map((document) => (
              <a href={`/knowledge?document=${document.id}`} key={document.id}>
                <span className="history-icon">
                  <FileText size={14} />
                </span>
                <span>
                  <strong>{document.title}</strong>
                  <small>
                    {document.id} · {document.type} · {document.version}
                  </small>
                </span>
                <StatusBadge
                  value={document.vectorized ? "vectorized" : "indexed"}
                  label={document.vectorized ? "已索引" : "已编目"}
                  compact
                />
              </a>
            ))}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}

function FeaturedTurbineDetailPage() {
  const [tab, setTab] = useState<Tab>("Overview");
  const workflow = useDemoWorkflow();
  const closed = workflow.missionStatus === "completed";
  const featuredNarrative = getFeaturedMissionNarrative(workflow);
  return (
    <AppShell runtimeMode="demo" activePath="/turbines/WT-023">
      <TurbineHeader
        turbineId={turbine023.id}
        model={turbine023.model}
        farmName={windFarm.name}
        description={
          closed
            ? "现场执行、结果验证和知识沉淀均已完成 · 状态跨页面同步"
            : "主轴承异常已进入多 Agent 协同诊断与人工审批流程 · 状态跨页面同步"
        }
        status={
          <StatusBadge
            value={closed ? "verified" : turbine023.status}
            label={closed ? "已验证运行" : "预警运行"}
            tone={closed ? "success" : "warning"}
          />
        }
        healthScore={workflow.turbineHealthScore}
        scadaMetric="main-bearing-vibration-rms"
        diagnosis={{ href: `/missions/${featuredMission.id}`, label: "打开 AI 诊断" }}
      >
        <nav className="detail-tabs" aria-label="机组详情标签页">
          {tabs.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={tab === item}
              className={cn(tab === item && "active")}
              onClick={() => setTab(item)}
            >
              {turbineDetailTabLabels[item]}
              {item === "Alarms" ? <span>3</span> : null}
              {item === "Missions" ? <span>1</span> : null}
            </button>
          ))}
        </nav>
      </TurbineHeader>
      {tab === "Overview" ? (
        <OverviewTab
          turbineHealthScore={workflow.turbineHealthScore}
          mainBearingHealthScore={workflow.mainBearingHealthScore}
          closed={closed}
        />
      ) : null}
      {tab === "SCADA" ? <ScadaTab /> : null}
      {tab === "Health" ? <HealthTab /> : null}
      {tab === "Alarms" ? (
        <RelatedList type="alarms" workflowWorkOrderStatus={workflow.workOrderStatus} />
      ) : null}
      {tab === "Missions" ? (
        <Card className="mission-callout">
          <span className="mission-callout__icon">
            <Bot size={24} />
          </span>
          <span>
            <span className="eyebrow">{closed ? "CLOSED MISSION" : "ACTIVE MISSION"}</span>
            <h2>{featuredMission.title}</h2>
            <p>{featuredNarrative.summary}</p>
            <div>
              <StatusBadge
                value={workflow.missionStatus}
                label={
                  workflow.missionStatus === "under-review"
                    ? "审核中"
                    : workflow.missionStatus === "executing"
                      ? "执行中"
                      : workflow.missionStatus === "completed"
                        ? "已完成"
                        : "已诊断"
                }
                tone={closed ? "success" : "info"}
                pulse={!closed}
              />
              <strong>{workflow.missionProgress}%</strong>
            </div>
          </span>
          <a className="button button--primary button--md" href={`/missions/${featuredMission.id}`}>
            打开 Mission <ArrowRight size={14} />
          </a>
        </Card>
      ) : null}
      {tab === "Maintenance" ? (
        <RelatedList type="maintenance" workflowWorkOrderStatus={workflow.workOrderStatus} />
      ) : null}
      {tab === "Documents" ? (
        <RelatedList type="documents" knowledgeCaseId={workflow.knowledgeCaseId} />
      ) : null}
    </AppShell>
  );
}

export function TurbineDetailPage({
  turbineId = "WT-023",
  runtimeMode = "demo",
}: {
  turbineId?: string;
  runtimeMode?: OpenVigilRuntimeMode;
}) {
  if (runtimeMode === "production") {
    return <ProductionTurbineDetailPage turbineId={turbineId} />;
  }
  const turbine = getTurbine(turbineId);
  if (!turbine) return null;
  return turbine.id === turbine023.id ? (
    <FeaturedTurbineDetailPage />
  ) : (
    <GenericTurbineDetailPage turbine={turbine} />
  );
}
