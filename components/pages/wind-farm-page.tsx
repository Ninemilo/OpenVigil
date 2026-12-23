"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Bot,
  BrainCircuit,
  CalendarDays,
  ClipboardPlus,
  Grid2X2,
  List,
  Map,
  Network,
  Search,
  SlidersHorizontal,
  TowerControl,
  Wind,
  Wrench,
  X,
} from "lucide-react";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import { AppShell } from "@/components/layout/app-shell";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { PageHeader } from "@/components/layout/page-header";
import { DataTable } from "@/components/data-display/data-table";
import { Button, Card, KeyValue, Progress } from "@/components/ui/primitives";
import { HealthBadge, StatusBadge, type StatusTone } from "@/components/data-display/status-badge";
import { agents } from "@/lib/agent-data";
import { turbines, windFarm } from "@/lib/farm-data";
import { alarms, missions } from "@/lib/operations-data";
import type { TurbineStatus, WindTurbine } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAccessibleDialog } from "@/lib/use-accessible-dialog";
import {
  FEATURED_TURBINE_ID,
  deriveWorkflowKpis,
  overlayClientAgents,
  overlayClientAlarms,
  overlayClientMissions,
  overlayClientTurbines,
} from "@/lib/client-workflow-overlays";
import { useDemoWorkflow } from "@/lib/use-demo-workflow";
import { apiGet } from "@/lib/api-client";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";

type ViewMode = (typeof fleetViews)[number]["id"];

type FleetTurbine = WindTurbine & {
  readonly updatedAt?: string;
  readonly telemetryObservedAt?: string | null;
  readonly telemetryAvailable?: boolean;
  readonly availabilityAvailable?: boolean;
  readonly coordinatesConfigured?: boolean;
  readonly lastMaintenanceRecorded?: boolean;
  readonly nextInspectionRecorded?: boolean;
};

type FleetResponse = {
  readonly data: readonly FleetTurbine[];
  readonly meta: {
    readonly snapshotAt: string;
    readonly farms: readonly {
      readonly id: string;
      readonly name: string;
      readonly capacityMW: number;
    }[];
    readonly fleet: {
      readonly currentPowerMW: number;
      readonly averageHealthScore: number;
      readonly activeAlarmCount: number;
      readonly activeMissionCount: number;
      readonly averageAvailabilityPercent: number | null;
      readonly telemetryAssetCount: number;
    };
  };
};

const statusMeta: Record<TurbineStatus, { label: string; tone: StatusTone }> = {
  running: { label: "运行", tone: "success" },
  warning: { label: "预警", tone: "warning" },
  critical: { label: "故障", tone: "critical" },
  maintenance: { label: "维护", tone: "info" },
  offline: { label: "离线", tone: "offline" },
  "communication-lost": { label: "通信中断", tone: "offline" },
};

const fleetViews = [
  { id: "cards", label: "卡片视图", icon: Grid2X2 },
  { id: "list", label: "列表视图", icon: List },
  { id: "topology", label: "拓扑视图", icon: Network },
  { id: "map", label: "地图视图", icon: Map },
] as const;

const filterStatuses: readonly ("all" | TurbineStatus)[] = [
  "all",
  "running",
  "warning",
  "critical",
  "maintenance",
  "offline",
  "communication-lost",
];

function TurbineBadge({ status }: { status: TurbineStatus }) {
  return (
    <StatusBadge
      compact
      value={status}
      label={statusMeta[status].label}
      tone={statusMeta[status].tone}
    />
  );
}

function healthTone(score: number) {
  return score >= 90 ? "success" : score >= 75 ? "warning" : "critical";
}

function turbineSummary(turbine: FleetTurbine, production: boolean) {
  if (turbine.currentMissionId) return "AI Mission 进行中";
  if (production) return "无活跃 Mission";
  return turbine.status === "running" ? "运行稳定" : statusMeta[turbine.status].label;
}

// Keep the selected asset in the URL when navigating from the production build.
function FarmLink({
  href,
  variant = "secondary",
  title,
  children,
}: {
  href: string;
  variant?: "primary" | "secondary" | "text";
  title?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      title={title}
      className={variant === "text" ? "text-link" : `button button--${variant} button--md`}
    >
      {children}
    </a>
  );
}

function TurbineDrawer({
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
  const telemetry = demo || turbine.telemetryAvailable;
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

export function WindFarmPage({ runtimeMode }: { readonly runtimeMode: OpenVigilRuntimeMode }) {
  const workflow = useDemoWorkflow();
  const { can } = useOpenVigilIdentity();
  const isProduction = runtimeMode === "production";
  const [view, setView] = useState<ViewMode>("cards");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | TurbineStatus>("all");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [minimumHealth, setMinimumHealth] = useState("0");
  const [maximumHealth, setMaximumHealth] = useState("100");
  const [alarmOnly, setAlarmOnly] = useState(false);
  const [missionOnly, setMissionOnly] = useState(false);
  const [geolocatedOnly, setGeolocatedOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const fleetQuery = useQuery({
    queryKey: ["production-fleet"],
    queryFn: ({ signal }) => apiGet<FleetResponse>("/api/turbines", signal),
    enabled: isProduction,
    retry: false,
  });
  const displayTurbines = useMemo<readonly FleetTurbine[]>(
    () =>
      isProduction ? [...(fleetQuery.data?.data ?? [])] : overlayClientTurbines(turbines, workflow),
    [fleetQuery.data?.data, isProduction, workflow],
  );
  const displayAlarms = useMemo(
    () => (isProduction ? [] : overlayClientAlarms(alarms, workflow)),
    [isProduction, workflow],
  );
  const displayMissions = useMemo(
    () => (isProduction ? [] : overlayClientMissions(missions, workflow)),
    [isProduction, workflow],
  );
  const displayAgents = useMemo(
    () => (isProduction ? [] : overlayClientAgents(agents, workflow)),
    [isProduction, workflow],
  );
  const workflowKpis = useMemo(() => {
    if (isProduction && fleetQuery.data) {
      return {
        averageHealth: fleetQuery.data.meta.fleet.averageHealthScore,
        activeAlarmCount: fleetQuery.data.meta.fleet.activeAlarmCount,
        activeMissionCount: fleetQuery.data.meta.fleet.activeMissionCount,
        activeAgentCount: 0,
        onlineAgentCount: 0,
      };
    }
    return deriveWorkflowKpis(displayTurbines, displayAlarms, displayMissions, displayAgents);
  }, [
    displayAgents,
    displayAlarms,
    displayMissions,
    displayTurbines,
    fleetQuery.data,
    isProduction,
  ]);
  const productionFarm = fleetQuery.data?.meta.farms[0];
  const farmName = isProduction ? productionFarm?.name || "生产风场" : windFarm.name;
  const farmCode = isProduction ? productionFarm?.id || "未配置" : windFarm.code;
  const farmCapacityMW = isProduction ? productionFarm?.capacityMW : windFarm.totalCapacityMW;
  const turbineCount = displayTurbines.length;
  const productionFleet = fleetQuery.data?.meta.fleet;
  const searchTerm = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      displayTurbines.filter((turbine) => {
        const matchesQuery =
          turbine.id.toLowerCase().includes(searchTerm) ||
          turbineSummary(turbine, isProduction).toLowerCase().includes(searchTerm);
        const matchesStatus = status === "all" || turbine.status === status;
        const matchesHealth =
          turbine.healthScore >= Number(minimumHealth || 0) &&
          turbine.healthScore <= Number(maximumHealth || 100);
        const matchesAlarm = !alarmOnly || turbine.activeAlarmCount > 0;
        const matchesMission = !missionOnly || Boolean(turbine.currentMissionId);
        const matchesGeo = !geolocatedOnly || turbine.coordinatesConfigured === true;
        return (
          matchesQuery &&
          matchesStatus &&
          matchesHealth &&
          matchesAlarm &&
          matchesMission &&
          matchesGeo
        );
      }),
    [
      alarmOnly,
      displayTurbines,
      geolocatedOnly,
      maximumHealth,
      minimumHealth,
      missionOnly,
      searchTerm,
      isProduction,
      status,
    ],
  );
  const positionedMapTurbines = useMemo(() => {
    const candidates = isProduction
      ? filtered.filter((turbine) => turbine.coordinatesConfigured)
      : filtered;
    if (!isProduction) {
      return candidates.map((turbine) => ({
        turbine,
        left: 7 + turbine.gridPosition.column * 10.7,
        top: 9 + turbine.gridPosition.row * 10.3,
      }));
    }
    const latitudes = candidates.map((turbine) => turbine.coordinates.latitude);
    const longitudes = candidates.map((turbine) => turbine.coordinates.longitude);
    const minimumLatitude = Math.min(...latitudes);
    const maximumLatitude = Math.max(...latitudes);
    const minimumLongitude = Math.min(...longitudes);
    const maximumLongitude = Math.max(...longitudes);
    const latitudeSpan = maximumLatitude - minimumLatitude || 1;
    const longitudeSpan = maximumLongitude - minimumLongitude || 1;
    return candidates.map((turbine) => ({
      turbine,
      left: 8 + ((turbine.coordinates.longitude - minimumLongitude) / longitudeSpan) * 84,
      top: 8 + ((maximumLatitude - turbine.coordinates.latitude) / latitudeSpan) * 84,
    }));
  }, [filtered, isProduction]);
  const columns = useMemo<LegacyColumnDef<FleetTurbine, unknown>[]>(
    () => [
      {
        accessorKey: "id",
        header: "机组",
        cell: ({ row }) => (
          <span className="asset-cell">
            <span>
              <strong>{row.original.id}</strong>
              <small>{row.original.model}</small>
            </span>
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "状态",
        cell: ({ row }) => <TurbineBadge status={row.original.status} />,
      },
      {
        accessorKey: "powerMW",
        header: "有功功率",
        cell: ({ row }) => (
          <strong>
            {!isProduction || row.original.telemetryAvailable
              ? `${row.original.powerMW.toFixed(2)} MW`
              : "—"}
          </strong>
        ),
      },
      {
        accessorKey: "windSpeedMps",
        header: "风速",
        cell: ({ row }) =>
          !isProduction || row.original.telemetryAvailable
            ? `${row.original.windSpeedMps.toFixed(1)} m/s`
            : "—",
      },
      {
        accessorKey: "rotorSpeedRpm",
        header: "转子转速",
        cell: ({ row }) =>
          !isProduction || row.original.telemetryAvailable
            ? `${row.original.rotorSpeedRpm.toFixed(1)} rpm`
            : "—",
      },
      {
        accessorKey: "healthScore",
        header: "健康度",
        cell: ({ row }) => <HealthBadge score={row.original.healthScore} />,
      },
      { accessorKey: "activeAlarmCount", header: "告警" },
      {
        accessorKey: "currentMissionId",
        header: "当前 Mission",
        cell: ({ row }) => (
          <span className="mono fleet-mission">{row.original.currentMissionId ?? "—"}</span>
        ),
      },
      {
        accessorKey: "lastMaintenanceAt",
        header: "最近维护",
        cell: ({ row }) =>
          !isProduction || row.original.lastMaintenanceRecorded
            ? new Date(row.original.lastMaintenanceAt).toLocaleDateString("zh-CN")
            : "未记录",
      },
    ],
    [isProduction],
  );

  if (isProduction && !fleetQuery.data) {
    return (
      <AppShell runtimeMode={runtimeMode} activePath="/wind-farms">
        <PageHeader title="风场概览" description="资产与监测" />
        {fleetQuery.isError ? (
          <Card className="view-empty-state" role="alert">
            生产风场数据读取失败，未加载演示资产。
            <Button onClick={() => void fleetQuery.refetch()} disabled={fleetQuery.isFetching}>
              重试
            </Button>
          </Card>
        ) : (
          <Card className="view-empty-state" role="status">
            正在读取生产资产、遥测、告警和任务快照…
          </Card>
        )}
      </AppShell>
    );
  }

  const selected = displayTurbines.find((item) => item.id === selectedId);
  const focusAsset = displayTurbines.find((item) => item.id === FEATURED_TURBINE_ID);
  const operating = displayTurbines.filter(
    (item) => !["maintenance", "offline", "communication-lost"].includes(item.status),
  ).length;
  const availability = isProduction ? productionFleet?.averageAvailabilityPercent : 96.8;
  const power = isProduction
    ? productionFleet?.telemetryAssetCount
      ? productionFleet.currentPowerMW
      : null
    : windFarm.currentPowerMW;
  const summary = [
    { label: "当前功率", value: power?.toFixed(1) ?? "—", unit: "MW" },
    {
      label: "今日发电",
      value: isProduction ? "未接入" : windFarm.todayGenerationGWh.toFixed(2),
      unit: isProduction ? "" : "GWh",
    },
    { label: "并网机组", value: `${operating} / ${turbineCount}`, unit: "台" },
    {
      label: "平均健康度",
      value: turbineCount ? workflowKpis.averageHealth.toFixed(1) : "—",
      unit: "%",
    },
    { label: "活跃告警", value: workflowKpis.activeAlarmCount, unit: "条", tone: "critical-text" },
    { label: "AI Mission", value: workflowKpis.activeMissionCount, unit: "项", tone: "info-text" },
  ];
  const activeFilters = [
    Number(minimumHealth || 0) > 0,
    Number(maximumHealth || 100) < 100,
    alarmOnly,
    missionOnly,
    geolocatedOnly,
  ].filter(Boolean).length;
  const resetAdvanced = () => {
    setMinimumHealth("0");
    setMaximumHealth("100");
    setAlarmOnly(false);
    setMissionOnly(false);
    setGeolocatedOnly(false);
  };
  const resetAll = () => {
    resetAdvanced();
    setQuery("");
    setStatus("all");
  };

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/wind-farms">
      <div className="farm-heading">
        <PageHeader
          title={farmName}
          breadcrumb={["资产与监测", `${farmCode} · ${farmName}`]}
          description={
            <>
              <StatusBadge
                value={fleetQuery.isError ? "degraded" : "running"}
                label={fleetQuery.isError ? "生产数据不可用" : "场站资产已连接"}
                tone={fleetQuery.isError ? "critical" : "success"}
              />
              <span>
                {farmCapacityMW ?? "—"} MW · {turbineCount} 台风电机组 ·{" "}
                {availability == null ? "可利用率未接入" : `可利用率 ${availability.toFixed(1)}%`} ·{" "}
                {isProduction
                  ? `遥测资产 ${productionFleet?.telemetryAssetCount ?? 0}/${turbineCount}`
                  : "数据延迟 12s"}
              </span>
              {focusAsset && can("view.work_orders") && (
                <FarmLink href="/maintenance" variant="text">
                  <CalendarDays size={13} /> 查看维护计划
                </FarmLink>
              )}
            </>
          }
          actions={
            <>
              <FarmLink href="/health">设备健康矩阵</FarmLink>
              {focusAsset ? (
                <FarmLink href={`/turbines/${focusAsset.id}`} variant="primary">
                  聚焦 {focusAsset.id} 详情 <ArrowRight size={16} />
                </FarmLink>
              ) : (
                can("view.work_orders") && (
                  <FarmLink href="/maintenance" variant="primary">
                    <CalendarDays size={15} /> 查看维护计划
                  </FarmLink>
                )
              )}
            </>
          }
        />
      </div>
      <section className="farm-summary-bar" aria-label="风场运行指标">
        {summary.map(({ label, value, unit, tone }) => (
          <Card key={label}>
            <small>{label}</small>
            <strong className={tone}>
              {value} {unit && <span>{unit}</span>}
            </strong>
          </Card>
        ))}
      </section>

      <section className="data-toolbar farm-toolbar" aria-label="机组筛选和视图">
        <label className="search-field">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={isProduction ? "搜索机组编号…" : "搜索机组编号 (如 WT-023)…"}
            aria-label="搜索机组"
          />
        </label>
        <div className="farm-status-filter" role="group" aria-label="按状态筛选">
          {filterStatuses.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={status === item}
              onClick={() => setStatus(item)}
            >
              {item === "all" ? "全部" : statusMeta[item].label}
            </button>
          ))}
        </div>
        <Button
          variant="secondary"
          onClick={() => setAdvancedOpen((open) => !open)}
          aria-expanded={advancedOpen}
          aria-controls="wind-farm-advanced-filters"
        >
          <SlidersHorizontal size={14} /> 更多筛选{activeFilters > 0 && ` (${activeFilters})`}
        </Button>
        <span className="toolbar-result" role="status">
          显示 {filtered.length} / {turbineCount} 台机组
        </span>
        <div className="view-switcher" role="group" aria-label="视图切换">
          {fleetViews.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={view === id}
              onClick={() => setView(id)}
              aria-label={label}
              title={label}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      </section>

      {advancedOpen ? (
        <section
          id="wind-farm-advanced-filters"
          className="advanced-filter-panel"
          aria-label="风场高级筛选"
        >
          <label>
            <span>最低健康度</span>
            <input
              type="number"
              min="0"
              max="100"
              value={minimumHealth}
              onChange={(event) => setMinimumHealth(event.target.value)}
            />
          </label>
          <label>
            <span>最高健康度</span>
            <input
              type="number"
              min="0"
              max="100"
              value={maximumHealth}
              onChange={(event) => setMaximumHealth(event.target.value)}
            />
          </label>
          <label className="advanced-filter-panel__check">
            <input
              type="checkbox"
              checked={alarmOnly}
              onChange={(event) => setAlarmOnly(event.target.checked)}
            />
            <span>仅活跃告警</span>
          </label>
          <label className="advanced-filter-panel__check">
            <input
              type="checkbox"
              checked={missionOnly}
              onChange={(event) => setMissionOnly(event.target.checked)}
            />
            <span>仅活跃 Mission</span>
          </label>
          {isProduction ? (
            <label className="advanced-filter-panel__check">
              <input
                type="checkbox"
                checked={geolocatedOnly}
                onChange={(event) => setGeolocatedOnly(event.target.checked)}
              />
              <span>仅已配置坐标</span>
            </label>
          ) : null}
          <Button variant="ghost" onClick={resetAdvanced}>
            清除高级筛选
          </Button>
        </section>
      ) : null}

      {view === "cards" ? (
        filtered.length ? (
          <section className="turbine-card-grid">
            {filtered.map((turbine) => (
              <button
                className={cn(
                  "card turbine-card",
                  !isProduction && turbine.id === FEATURED_TURBINE_ID && "turbine-card--featured",
                  turbine.status === "critical" && "turbine-card--critical",
                )}
                aria-haspopup="dialog"
                onClick={() => setSelectedId(turbine.id)}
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
                    {!isProduction || turbine.telemetryAvailable ? turbine.powerMW.toFixed(2) : "—"}
                  </strong>
                  <small>MW</small>
                </span>
                <span className="turbine-card__metrics">
                  <span>
                    <small>风速</small>
                    <strong>
                      {!isProduction || turbine.telemetryAvailable
                        ? `${turbine.windSpeedMps.toFixed(1)} m/s`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    <small>健康度</small>
                    <strong data-health={healthTone(turbine.healthScore)}>
                      {turbine.healthScore}
                    </strong>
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
        ) : (
          <Card className="view-empty-state" role="status">
            {turbineCount ? (
              <>
                当前筛选下没有机组卡片。
                <Button onClick={resetAll}>清除筛选</Button>
              </>
            ) : (
              "当前风场暂无机组。"
            )}
          </Card>
        )
      ) : null}

      {view === "list" ? (
        <Card className="data-table-card farm-ledger">
          <DataTable
            bulkActions={[
              {
                label: "复制资产 ID",
                onActivate: async (rows) =>
                  navigator.clipboard.writeText(rows.map((row) => row.id).join(", ")),
              },
            ]}
            columns={columns}
            csvExport={{
              filename: "openvigil-turbines.csv",
              columns: [
                { label: "风机", value: (row) => row.id },
                { label: "状态", value: (row) => statusMeta[row.status].label },
                { label: "功率 MW", value: (row) => row.powerMW },
                { label: "风速 m/s", value: (row) => row.windSpeedMps },
                { label: "健康度", value: (row) => row.healthScore },
                { label: "告警数", value: (row) => row.activeAlarmCount },
                { label: "Mission", value: (row) => row.currentMissionId },
                { label: "最近维护", value: (row) => row.lastMaintenanceAt },
              ],
            }}
            data={filtered}
            emptyMessage="没有符合当前状态筛选的机组"
            getRowId={(turbine) => turbine.id}
            initialSorting={[{ id: "id", desc: false }]}
            pageSize={8}
            searchPlaceholder="在当前结果中搜索机组、状态或 Mission…"
            searchTextForRow={(turbine) =>
              [turbine.id, turbine.status, turbine.model, turbine.currentMissionId ?? ""].join(" ")
            }
            selectedRowId={selected?.id}
            onRowActivate={(row) => setSelectedId(row.id)}
          />
        </Card>
      ) : null}

      {view === "topology" ? (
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
                    !isProduction &&
                      turbine.id === FEATURED_TURBINE_ID &&
                      "topology-node--selected",
                  )}
                  key={turbine.id}
                  onClick={() => setSelectedId(turbine.id)}
                >
                  <TowerControl size={14} />
                  <strong>{turbine.id}</strong>
                  <small>
                    {!isProduction || turbine.telemetryAvailable ? turbine.powerMW.toFixed(1) : "—"}{" "}
                    MW · H{turbine.healthScore}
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
      ) : null}

      {view === "map" ? (
        <Card className="farm-map">
          <div className="farm-map__labels">
            <span>
              <Map size={15} /> {isProduction ? `${farmName} · GIS 资产位置` : "近海阵列 A 区"}
            </span>
            <small>
              {isProduction
                ? `${positionedMapTurbines.length}/${filtered.length} 台资产已配置经纬度`
                : "121.3°E · 31.0°N · 示意视图"}
            </small>
          </div>
          {!isProduction && <div className="farm-map__watermark">东海</div>}
          {positionedMapTurbines.length ? (
            <div className="farm-map__plot">
              {positionedMapTurbines.map(({ turbine, left, top }) => (
                <button
                  key={turbine.id}
                  onClick={() => setSelectedId(turbine.id)}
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
      ) : null}

      {selected ? (
        <TurbineDrawer
          turbine={selected}
          demo={runtimeMode === "demo"}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </AppShell>
  );
}
