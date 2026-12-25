import { ArrowRight, Map, Network, TowerControl, Wind } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { FEATURED_TURBINE_ID } from "@/lib/client-workflow-overlays";
import { cn } from "@/lib/utils";
import { TurbineBadge } from "./wind-farm-display";
import {
  hasTelemetry,
  healthTone,
  statusMeta,
  turbineSummary,
  type FleetTurbine,
  type PositionedTurbine,
} from "./wind-farm-model";

interface FleetViewProps {
  filtered: readonly FleetTurbine[];
  isProduction: boolean;
  onSelect: (id: string) => void;
}

export function TurbineCards({ filtered, isProduction, onSelect }: FleetViewProps) {
  return (
    <section className="turbine-card-grid">
      {filtered.map((turbine) => (
        <button
          className={cn(
            "card turbine-card",
            !isProduction && turbine.id === FEATURED_TURBINE_ID && "turbine-card--featured",
            turbine.status === "critical" && "turbine-card--critical",
          )}
          aria-haspopup="dialog"
          onClick={() => onSelect(turbine.id)}
          key={turbine.id}
        >
          <span className="turbine-card__header">
            <span>
              <Wind size={15} />
              <strong>{turbine.id}</strong>
            </span>
            <TurbineBadge status={turbine.status} />
          </span>
          <span className="turbine-card__power">
            <strong>
              {hasTelemetry(turbine, isProduction) ? turbine.powerMW.toFixed(2) : "—"}
            </strong>
            <small>MW</small>
          </span>
          <span className="turbine-card__metrics">
            <span>
              <small>风速</small>
              <strong>
                {hasTelemetry(turbine, isProduction)
                  ? `${turbine.windSpeedMps.toFixed(1)} m/s`
                  : "—"}
              </strong>
            </span>
            <span>
              <small>健康度</small>
              <strong data-health={healthTone(turbine.healthScore)}>{turbine.healthScore}</strong>
            </span>
            <span>
              <small>告警</small>
              <strong className={turbine.activeAlarmCount > 0 ? "critical-text" : undefined}>
                {turbine.activeAlarmCount}
              </strong>
            </span>
          </span>
          <span className="turbine-card__footer">
            <span className={turbine.currentMissionId ? "fleet-mission" : undefined}>
              {turbineSummary(turbine, isProduction)}
            </span>
            <ArrowRight size={13} />
          </span>
        </button>
      ))}
    </section>
  );
}

export function TurbineTopology({ filtered, isProduction, onSelect }: FleetViewProps) {
  return (
    <Card className="topology-panel">
      <div className="topology-header">
        <span>
          <Network size={16} />
          <strong>风场阵列拓扑</strong>
        </span>
        <span className="topology-legend">
          <i className="summary-dot summary-dot--success" /> 运行{" "}
          <i className="summary-dot summary-dot--warning" /> 预警{" "}
          <i className="summary-dot summary-dot--critical" /> 故障
        </span>
      </div>
      {filtered.length ? (
        <div className="topology-grid">
          {filtered.map((turbine) => (
            <button
              className={cn(
                "topology-node",
                `topology-node--${statusMeta[turbine.status].tone}`,
                !isProduction && turbine.id === FEATURED_TURBINE_ID && "topology-node--selected",
              )}
              key={turbine.id}
              onClick={() => onSelect(turbine.id)}
            >
              <TowerControl size={14} />
              <strong>{turbine.id}</strong>
              <small>
                {hasTelemetry(turbine, isProduction) ? turbine.powerMW.toFixed(1) : "—"} MW · H
                {turbine.healthScore}
              </small>
            </button>
          ))}
        </div>
      ) : (
        <div className="view-empty-state" role="status">
          当前筛选下没有可绘制的拓扑节点。
        </div>
      )}
    </Card>
  );
}

export function TurbineMap({
  farmName,
  isProduction,
  positionedMapTurbines,
  filteredCount,
  onSelect,
}: {
  farmName: string;
  isProduction: boolean;
  positionedMapTurbines: readonly PositionedTurbine[];
  filteredCount: number;
  onSelect: (id: string) => void;
}) {
  return (
    <Card className="farm-map">
      <div className="farm-map__labels">
        <span>
          <Map size={15} /> {isProduction ? `${farmName} · GIS 资产位置` : "近海阵列 A 区"}
        </span>
        <small>
          {isProduction
            ? `${positionedMapTurbines.length}/${filteredCount} 台资产已配置经纬度`
            : "121.3°E · 31.0°N · 示意视图"}
        </small>
      </div>
      {!isProduction && <div className="farm-map__watermark">东海</div>}
      {positionedMapTurbines.length ? (
        <div className="farm-map__plot">
          {positionedMapTurbines.map(({ turbine, left, top }) => (
            <button
              key={turbine.id}
              onClick={() => onSelect(turbine.id)}
              className={cn("map-node", `map-node--${statusMeta[turbine.status].tone}`)}
              style={{
                left: `${left}%`,
                top: `${top}%`,
              }}
              title={`${turbine.id} · ${statusMeta[turbine.status].label}`}
            >
              <TowerControl size={12} />
              <span>{turbine.id}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="view-empty-state" role="status">
          当前筛选下没有可定位的地图资产。
        </div>
      )}
    </Card>
  );
}
