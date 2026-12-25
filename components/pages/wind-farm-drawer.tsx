import { Activity, ArrowRight, Bot, BrainCircuit, ClipboardPlus, Wrench, X } from "lucide-react";
import { HealthBadge } from "@/components/data-display/status-badge";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { Button, KeyValue, Progress } from "@/components/ui/primitives";
import { FEATURED_TURBINE_ID } from "@/lib/client-workflow-overlays";
import { useAccessibleDialog } from "@/lib/use-accessible-dialog";
import { FarmLink, TurbineBadge } from "./wind-farm-display";
import { hasTelemetry, healthTone, type FleetTurbine } from "./wind-farm-model";

export function TurbineDrawer({
  turbine,
  onClose,
  demo,
}: {
  turbine: FleetTurbine;
  onClose: () => void;
  demo: boolean;
}) {
  const { can } = useOpenVigilIdentity();
  const anomaly = demo && turbine.id === FEATURED_TURBINE_ID;
  const dialogRef = useAccessibleDialog<HTMLElement>(onClose);
  const id = encodeURIComponent(turbine.id);
  const missionPath = turbine.currentMissionId
    ? `/missions/${encodeURIComponent(turbine.currentMissionId)}`
    : "/missions";
  const telemetry = hasTelemetry(turbine, !demo);
  const metrics = [
    ["有功功率", telemetry ? turbine.powerMW.toFixed(2) : null, "MW"],
    ["风速", telemetry ? turbine.windSpeedMps.toFixed(1) : null, "m/s"],
    ["转子转速", telemetry ? turbine.rotorSpeedRpm.toFixed(1) : null, "rpm"],
    [
      "可利用率",
      demo || turbine.availabilityAvailable ? turbine.availabilityPercent.toFixed(1) : null,
      "%",
    ],
    [
      "轴承振动",
      demo
        ? anomaly
          ? "4.81"
          : (2.1 + (turbine.gridPosition.column % 5) * 0.18).toFixed(2)
        : null,
      "mm/s",
    ],
    [
      "轴承温度",
      demo ? (anomaly ? "76.4" : (59 + turbine.gridPosition.row * 0.8).toFixed(1)) : null,
      "°C",
    ],
  ] as const;
  return (
    <>
      <button
        className="drawer-backdrop farm-backdrop"
        onClick={onClose}
        aria-label="关闭机组概览"
      />
      <aside
        ref={dialogRef}
        tabIndex={-1}
        className="detail-drawer farm-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${turbine.id} 快速概览`}
      >
        <header className="detail-drawer__header">
          <div>
            <p>
              {turbine.manufacturer} · {turbine.model}
            </p>
            <h2>{turbine.id}</h2>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </Button>
        </header>
        <div className="detail-drawer__status">
          <TurbineBadge status={turbine.status} />
          <HealthBadge score={turbine.healthScore} />
          <span>
            {demo
              ? "演示快照"
              : turbine.updatedAt
                ? `更新于 ${new Date(turbine.updatedAt).toLocaleString("zh-CN")}`
                : "更新时间未记录"}
          </span>
        </div>
        {anomaly && (
          <div className="drawer-alert">
            <Activity size={16} />
            <span>
              <strong>AI 检测到主轴承早期退化</strong>
              <small>置信度 87% · 建议 72 小时内检查</small>
            </span>
            <a href={missionPath}>查看</a>
          </div>
        )}
        <section className="drawer-section">
          <h3>实时运行参数</h3>
          <div className="drawer-metrics">
            {metrics.map(([label, value, unit]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value == null ? "—" : `${value}${unit === "%" ? "" : " "}${unit}`}</strong>
              </div>
            ))}
          </div>
        </section>
        <section className="farm-drawer__health">
          <div className="drawer-section__title">
            <h3>整机健康状态</h3>
            <strong>{turbine.healthScore} / 100</strong>
          </div>
          <Progress
            value={turbine.healthScore}
            label="整机健康度"
            tone={healthTone(turbine.healthScore)}
          />
          <div className="farm-drawer__history">
            <span>
              上次维护{" "}
              {demo || turbine.lastMaintenanceRecorded
                ? new Date(turbine.lastMaintenanceAt).toLocaleDateString("zh-CN")
                : "未记录"}
            </span>
            <span>活跃告警 {turbine.activeAlarmCount} 条</span>
          </div>
          <details>
            <summary>部件健康与维护信息</summary>
            <div className="key-value-list">
              <KeyValue
                label="主轴承"
                value={
                  demo
                    ? anomaly
                      ? "63 · 退化"
                      : `${Math.min(98, turbine.healthScore + 1)} · 正常`
                    : "未配置部件健康数据"
                }
              />
              <KeyValue
                label="齿轮箱"
                value={
                  demo ? `${Math.min(98, turbine.healthScore + 10)} · 正常` : "未配置部件健康数据"
                }
              />
              <KeyValue
                label="发电机"
                value={
                  demo ? `${Math.min(99, turbine.healthScore + 12)} · 正常` : "未配置部件健康数据"
                }
              />
              <KeyValue
                label="下次巡检"
                value={
                  demo || turbine.nextInspectionRecorded
                    ? new Date(turbine.nextInspectionAt).toLocaleDateString("zh-CN")
                    : "未排期"
                }
              />
              <KeyValue label="当前 Mission" value={turbine.currentMissionId ?? "—"} mono />
            </div>
          </details>
        </section>
        <footer className="detail-drawer__footer">
          {can("view.missions") && (
            <FarmLink
              href={`/diagnosis?turbineId=${id}`}
              title="打开该资产的诊断工作台，创建新 Mission 仍受服务器写入与人工门禁约束"
            >
              <BrainCircuit size={15} /> AI 诊断入口
            </FarmLink>
          )}
          {can("view.telemetry") && (
            <FarmLink href={`/scada?turbineId=${id}&metric=main-bearing-vibration-rms`}>
              <Activity size={15} /> SCADA 趋势
            </FarmLink>
          )}
          {can("view.missions") && (
            <FarmLink href={missionPath}>
              <Bot size={15} /> {turbine.currentMissionId ? "关联 Mission" : "Mission 队列"}
            </FarmLink>
          )}
          {can("view.work_orders") && (
            <>
              <FarmLink href={`/work-orders?turbineId=${id}`}>
                <Wrench size={15} /> 相关工单
              </FarmLink>
              <FarmLink
                variant="text"
                href={`/work-orders?turbineId=${id}&intent=create`}
                title={
                  demo
                    ? "打开该资产的工单工作台，演示状态机管理 WT-023 主工单"
                    : "打开该资产的生产工单工作台"
                }
              >
                <ClipboardPlus size={15} /> 工单创建入口
              </FarmLink>
            </>
          )}
          <FarmLink variant="primary" href={`/turbines/${id}`}>
            进入 {turbine.id} 完整详情页 <ArrowRight size={15} />
          </FarmLink>
        </footer>
      </aside>
    </>
  );
}
