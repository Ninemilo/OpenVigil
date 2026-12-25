"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Grid2X2,
  List,
  Map,
  Network,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { DataTable } from "@/components/data-display/data-table";
import { StatusBadge } from "@/components/data-display/status-badge";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { Button, Card } from "@/components/ui/primitives";
import type { OpenVigilRuntimeMode } from "@/lib/production-runtime";
import type { TurbineStatus } from "@/lib/types";
import { useWindFarm } from "./use-wind-farm";
import { FarmLink, useFleetColumns } from "./wind-farm-display";
import { TurbineDrawer } from "./wind-farm-drawer";
import { filterFleetTurbines, positionMapTurbines, statusMeta } from "./wind-farm-model";
import { TurbineCards, TurbineMap, TurbineTopology } from "./wind-farm-views";

type ViewMode = (typeof fleetViews)[number]["id"];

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

export function WindFarmPage({ runtimeMode }: { readonly runtimeMode: OpenVigilRuntimeMode }) {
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
  const { fleetQuery, displayTurbines, overview } = useWindFarm(isProduction);
  const searchTerm = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      filterFleetTurbines(displayTurbines, isProduction, {
        searchTerm,
        status,
        minimumHealth,
        maximumHealth,
        alarmOnly,
        missionOnly,
        geolocatedOnly,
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
  const positionedMapTurbines = useMemo(
    () => positionMapTurbines(filtered, isProduction),
    [filtered, isProduction],
  );
  const columns = useFleetColumns(isProduction);

  if (!overview) {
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

  const {
    farmName,
    farmCode,
    farmCapacityMW,
    turbineCount,
    telemetryAssetCount,
    focusAsset,
    availability,
    summary,
  } = overview;
  const selected = displayTurbines.find((item) => item.id === selectedId);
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
                {isProduction ? `遥测资产 ${telemetryAssetCount}/${turbineCount}` : "数据延迟 12s"}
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
          <TurbineCards filtered={filtered} isProduction={isProduction} onSelect={setSelectedId} />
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
        <TurbineTopology filtered={filtered} isProduction={isProduction} onSelect={setSelectedId} />
      ) : null}

      {view === "map" ? (
        <TurbineMap
          farmName={farmName}
          isProduction={isProduction}
          positionedMapTurbines={positionedMapTurbines}
          filteredCount={filtered.length}
          onSelect={setSelectedId}
        />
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
