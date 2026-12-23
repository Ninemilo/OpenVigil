"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, ClipboardCheck, FileText, MapPin, Radio } from "lucide-react";

import { HealthBadge, StatusBadge } from "@/components/data-display/status-badge";
import { AppShell } from "@/components/layout/app-shell";
import { AssetProfile, TelemetryPanel, TurbineHeader } from "./turbine-detail-panels";
import { Button, Card, CardHeader, KeyValue } from "@/components/ui/primitives";
import { apiGet } from "@/lib/api-client";

type AssetDetailEnvelope = {
  readonly data: {
    readonly asset: {
      readonly id: string;
      readonly model: string;
      readonly manufacturer: string;
      readonly status: string;
      readonly healthScore: number;
      readonly latitude: number | null;
      readonly longitude: number | null;
      readonly windFarmId: string;
      readonly windFarmName: string | null;
      readonly updatedAt: string;
    };
    readonly telemetry: readonly {
      readonly metric: string;
      readonly label: string;
      readonly value: number;
      readonly unit: string;
      readonly quality: string;
      readonly isAnomaly: boolean;
      readonly observedAt: string;
      readonly sourceId: string;
    }[];
    readonly healthEvents: readonly {
      readonly id: string;
      readonly score: number;
      readonly status: string;
      readonly reason: string;
      readonly missionId: string | null;
      readonly recordedAt: string;
    }[];
    readonly alarms: readonly {
      readonly id: string;
      readonly code: string;
      readonly subsystem: string;
      readonly title: string;
      readonly severity: string;
      readonly status: string;
      readonly triggeredAt: string;
    }[];
    readonly missions: readonly {
      readonly id: string;
      readonly title: string;
      readonly status: string;
      readonly revision: number;
      readonly updatedAt: string;
    }[];
    readonly workOrders: readonly {
      readonly id: string;
      readonly title: string;
      readonly status: string;
      readonly priority: string;
      readonly assignedTeam: string | null;
      readonly plannedStart: string | null;
      readonly deadline: string | null;
      readonly updatedAt: string;
    }[];
    readonly documents: readonly {
      readonly id: string;
      readonly title: string;
      readonly type: string;
      readonly version: string;
      readonly citationUri: string;
      readonly artifactSha256: string | null;
      readonly vectorized: boolean;
      readonly updatedAt: string;
    }[];
    readonly context: {
      readonly activeAlarmCount: number;
      readonly missionId: string | null;
      readonly missionStatus: string | null;
      readonly workOrderId: string | null;
      readonly workOrderStatus: string | null;
      readonly nextWeatherWindowId: string | null;
      readonly nextWeatherWindowSuitability: string | null;
    };
    readonly twinProfile: {
      readonly geometryConfigured: boolean;
      readonly geometryUri: string | null;
      readonly geometrySha256: string | null;
      readonly gisConfigured: boolean;
      readonly coordinateReferenceSystem: string | null;
      readonly profileUpdatedAt: string | null;
    };
    readonly snapshotAt: string;
  };
};

const dateTime = (value: string | null): string =>
  value ? new Date(value).toLocaleString("zh-CN") : "未记录";

export function ProductionTurbineDetailPage({ turbineId }: { readonly turbineId: string }) {
  const detailQuery = useQuery({
    queryKey: ["production-turbine-detail", turbineId],
    queryFn: ({ signal }) =>
      apiGet<AssetDetailEnvelope>(`/api/backend/turbines/${encodeURIComponent(turbineId)}`, signal),
    retry: false,
  });
  const snapshot = detailQuery.data?.data;
  const asset = snapshot?.asset;

  return (
    <AppShell runtimeMode="production" activePath={`/turbines/${turbineId}`}>
      <TurbineHeader
        turbineId={turbineId}
        model={asset?.model}
        farmName={asset?.windFarmName ?? "生产风场"}
        description={
          snapshot
            ? `生产资产、遥测与关联记录 · 快照 ${dateTime(snapshot.snapshotAt)}`
            : "生产资产、遥测与关联记录 · 不回退到演示资产"
        }
        status={
          <StatusBadge
            value={detailQuery.isError ? "degraded" : (asset?.status ?? "loading")}
            label={detailQuery.isError ? "资产读取失败" : (asset?.status ?? "读取中")}
            tone={detailQuery.isError ? "critical" : undefined}
          />
        }
        healthScore={asset?.healthScore}
        diagnosis={
          snapshot?.context.missionId
            ? {
                href: `/missions/${encodeURIComponent(snapshot.context.missionId)}`,
                label: "打开关联 Mission",
              }
            : { href: "/missions", label: "Mission 中心" }
        }
      >
        {snapshot && (
          <nav className="detail-tabs" aria-label="机组详情标签页">
            <a className="active" href="#overview">
              概览
            </a>
            <a href="#telemetry">
              遥测 <span>{snapshot.telemetry.length}</span>
            </a>
            <a href="#health">
              健康 <span>{snapshot.healthEvents.length}</span>
            </a>
            <a href="#alarms">
              告警 <span>{snapshot.alarms.length}</span>
            </a>
            <a href="#missions">
              Mission <span>{snapshot.missions.length}</span>
            </a>
            <a href="#maintenance">
              维护 <span>{snapshot.workOrders.length}</span>
            </a>
            <a href="#documents">
              文档 <span>{snapshot.documents.length}</span>
            </a>
          </nav>
        )}
      </TurbineHeader>
      {detailQuery.isPending ? (
        <Card className="view-empty-state" role="status">
          正在读取生产资产快照…
        </Card>
      ) : null}
      {detailQuery.isError ? (
        <Card className="view-empty-state" role="alert">
          资产不存在或生产后端不可用，未加载演示机组。{" "}
          <Button disabled={detailQuery.isFetching} onClick={() => void detailQuery.refetch()}>
            重试读取资产
          </Button>
        </Card>
      ) : null}

      {snapshot && asset ? (
        <>
          <div className="asset-overview-grid asset-overview-grid--production" id="overview">
            <AssetProfile
              id={asset.id}
              model={asset.model}
              manufacturer={
                asset.manufacturer === "unconfigured" ? "制造商未配置" : asset.manufacturer
              }
              assessment={
                <section
                  className="bearing-focus-card"
                  data-tone={snapshot.context.activeAlarmCount > 0 ? "warning" : "neutral"}
                >
                  <div className="bearing-focus-card__header">
                    <h2>资产运行状态</h2>
                    <StatusBadge value={asset.status} />
                  </div>
                  <div className="risk-stat-grid">
                    <div>
                      <small>整机健康度</small>
                      <strong>{asset.healthScore} / 100</strong>
                    </div>
                    <div>
                      <small>活跃告警</small>
                      <strong>{snapshot.context.activeAlarmCount} 条</strong>
                    </div>
                  </div>
                  <KeyValue label="关联 Mission" value={snapshot.context.missionId ?? "—"} mono />
                  <KeyValue label="关联工单" value={snapshot.context.workOrderId ?? "—"} mono />
                </section>
              }
            >
              <KeyValue label="风场" value={asset.windFarmName ?? asset.windFarmId} />
              <KeyValue label="资产状态" value={asset.status} />
              <KeyValue label="主数据更新" value={dateTime(asset.updatedAt)} />
            </AssetProfile>
            <TelemetryPanel
              turbineId={asset.id}
              production
              detail={`${snapshot.telemetry.length} 个真实变量 · 缺失变量不补演示值`}
            >
              <div className="live-metric-grid">
                {snapshot.telemetry.slice(0, 8).map((signal) => (
                  <div
                    className={signal.isAnomaly ? "live-metric--warning" : undefined}
                    key={signal.metric}
                  >
                    <span>
                      <Radio size={14} /> {signal.label}
                    </span>
                    <strong>
                      {signal.value} <small>{signal.unit}</small>
                    </strong>
                    <em>
                      {signal.sourceId} · {signal.quality} · {dateTime(signal.observedAt)}
                    </em>
                  </div>
                ))}
              </div>
              {!snapshot.telemetry.length ? (
                <div className="view-empty-state">尚无质量合格遥测。</div>
              ) : null}
            </TelemetryPanel>

            <Card id="health" className="asset-history-card">
              <CardHeader eyebrow="健康台账" title="健康评估事件" description="按记录时间倒序" />
              <div className="asset-history-list">
                {snapshot.healthEvents.map((event) => (
                  <div key={event.id}>
                    <span className="history-icon">
                      <Activity size={14} />
                    </span>
                    <span>
                      <strong>{event.reason}</strong>
                      <small>
                        {event.id} · {dateTime(event.recordedAt)} ·{" "}
                        {event.missionId ?? "无 Mission"}
                      </small>
                    </span>
                    <HealthBadge score={event.score} />
                  </div>
                ))}
                {!snapshot.healthEvents.length ? (
                  <div className="view-empty-state">尚无健康事件。</div>
                ) : null}
              </div>
            </Card>

            <Card className="asset-history-card">
              <CardHeader
                eyebrow="GIS / 3D"
                title="受治理孪生档案"
                description="经哈希校验的模型与坐标配置"
              />
              <div className="key-value-list">
                <KeyValue
                  label="坐标"
                  value={
                    asset.latitude == null || asset.longitude == null
                      ? "未配置"
                      : `${asset.latitude}, ${asset.longitude}`
                  }
                />
                <KeyValue
                  label="坐标系"
                  value={snapshot.twinProfile.coordinateReferenceSystem ?? "未配置"}
                />
                <KeyValue
                  label="3D 制品"
                  value={snapshot.twinProfile.geometryConfigured ? "已验证" : "未配置"}
                />
                <KeyValue label="SHA-256" value={snapshot.twinProfile.geometrySha256 ?? "—"} mono />
              </div>
            </Card>
          </div>

          <section className="turbine-ledgers">
            <Card className="asset-history-card" id="alarms">
              <CardHeader eyebrow="告警" title="资产告警历史" description="权威告警台账" />
              <div className="compact-list">
                {snapshot.alarms.map((alarm) => (
                  <a
                    className="compact-row alarm-row"
                    href={`/alarms?turbineId=${encodeURIComponent(turbineId)}`}
                    key={alarm.id}
                  >
                    <span className={`severity-rail severity-rail--${alarm.severity}`} />
                    <span className="compact-row__main">
                      <strong>{alarm.title}</strong>
                      <small>
                        {alarm.code} · {alarm.subsystem} · {dateTime(alarm.triggeredAt)}
                      </small>
                    </span>
                    <StatusBadge value={alarm.status} compact />
                  </a>
                ))}
                {!snapshot.alarms.length ? (
                  <div className="view-empty-state">没有告警记录。</div>
                ) : null}
              </div>
            </Card>

            <Card className="asset-history-card" id="missions">
              <CardHeader eyebrow="Mission" title="诊断与决策流程" description="全部关联 Mission" />
              <div className="asset-history-list">
                {snapshot.missions.map((mission) => (
                  <a
                    className="turbine-mission"
                    href={`/missions/${encodeURIComponent(mission.id)}`}
                    key={mission.id}
                  >
                    <span>
                      <strong>{mission.title}</strong>
                      <small>
                        {mission.id} · REV {mission.revision} · {dateTime(mission.updatedAt)}
                      </small>
                    </span>
                    <StatusBadge value={mission.status} compact />
                  </a>
                ))}
                {!snapshot.missions.length ? (
                  <div className="view-empty-state">没有关联 Mission。</div>
                ) : null}
              </div>
            </Card>

            <Card className="asset-history-card" id="maintenance">
              <CardHeader eyebrow="维护" title="工单历史" description="计划、执行与闭环记录" />
              <div className="asset-history-list">
                {snapshot.workOrders.map((order) => (
                  <a
                    href={`/work-orders?turbineId=${encodeURIComponent(turbineId)}`}
                    key={order.id}
                  >
                    <span className="history-icon">
                      <ClipboardCheck size={14} />
                    </span>
                    <span>
                      <strong>{order.title}</strong>
                      <small>
                        {order.id} · {order.assignedTeam ?? "未分配"} ·{" "}
                        {dateTime(order.plannedStart)}
                      </small>
                    </span>
                    <StatusBadge value={order.status} compact />
                  </a>
                ))}
                {!snapshot.workOrders.length ? (
                  <div className="view-empty-state">没有工单记录。</div>
                ) : null}
              </div>
            </Card>

            <Card className="asset-history-card" id="documents">
              <CardHeader
                eyebrow="知识"
                title="关联受控文档"
                description="仅显示明确关联该资产的已就绪文档"
              />
              <div className="asset-history-list">
                {snapshot.documents.map((document) => (
                  <a
                    href={`/knowledge?document=${encodeURIComponent(document.id)}`}
                    key={document.id}
                  >
                    <span className="history-icon">
                      <FileText size={14} />
                    </span>
                    <span>
                      <strong>{document.title}</strong>
                      <small>
                        {document.id} · {document.type} · v{document.version}
                      </small>
                    </span>
                    <StatusBadge value={document.vectorized ? "vectorized" : "indexed"} compact />
                  </a>
                ))}
                {!snapshot.documents.length ? (
                  <div className="view-empty-state">没有明确关联的已就绪文档。</div>
                ) : null}
              </div>
            </Card>
          </section>

          <Card className="resource-check">
            <MapPin size={14} />
            <span>
              <strong>数据来源：PostgreSQL / TimescaleDB</strong>
              <small>对象、遥测、业务状态和关联记录均为持久化生产数据。</small>
            </span>
          </Card>
        </>
      ) : null}
    </AppShell>
  );
}
