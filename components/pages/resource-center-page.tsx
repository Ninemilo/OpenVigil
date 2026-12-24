"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import {
  ArrowRight,
  Copy,
  Package,
  RefreshCw,
  Search,
  Ship,
  UsersRound,
  Waves,
} from "lucide-react";
import { StatusBadge } from "@/components/data-display/status-badge";
import { DataTable } from "@/components/data-display/data-table";
import { AppShell } from "@/components/layout/app-shell";
import { useOpenVigilIdentity } from "@/components/providers/identity-provider";
import { PageHeader } from "@/components/layout/page-header";
import { Button, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { apiGet, apiPost } from "@/lib/api-client";
import { resourceCenterSnapshot } from "@/lib/resource-data";
import type { ResourceCenterSnapshot, SparePart } from "@/lib/types";
import styles from "./resource-center-page.module.css";

type ResourceTab = "spare-parts" | "crews" | "vessels" | "tools" | "weather";

type ResourceResponse = {
  data: Omit<ResourceCenterSnapshot, "snapshotAt">;
  meta: {
    count: number;
    total: number;
    snapshotAt: string;
    deterministic: boolean;
    hasMore?: boolean;
  };
};

const tabs: readonly { id: ResourceTab; label: string }[] = [
  { id: "spare-parts", label: "备件库存" },
  { id: "crews", label: "维护班组" },
  { id: "vessels", label: "作业船舶" },
  { id: "tools", label: "专业工具" },
  { id: "weather", label: "天气窗口" },
];

const featuredOrder = "WO-20260823-017";
const timeZone = "Asia/Shanghai";
const shortDate = new Intl.DateTimeFormat("zh-CN", { timeZone, month: "short", day: "numeric" });
const time = new Intl.DateTimeFormat("zh-CN", {
  timeZone,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const fullDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function formatDate(value: string, formatter = fullDate) {
  const date = Date.parse(value);
  return Number.isFinite(date) ? formatter.format(date) : "—";
}

function OrderLink({
  id,
  children,
  className,
}: {
  id: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const { can } = useOpenVigilIdentity();
  if (!can("view.work_orders")) return children ? null : <span>{id}</span>;
  return (
    <a className={className} href={`/work-orders?workOrder=${encodeURIComponent(id)}`}>
      {children ?? id}
    </a>
  );
}

const availabilityLabel = {
  available: "可用",
  reserved: "已预留",
  assigned: "执行中",
  maintenance: "维护中",
} as const;

const sparePartColumns: readonly LegacyColumnDef<SparePart, unknown>[] = [
  {
    id: "part",
    header: "备件名称与编码",
    size: 246,
    accessorFn: (item) => `${item.name} ${item.partNumber} ${item.category}`,
    cell: ({ row }) => (
      <span>
        <strong>{row.original.name}</strong>
        <small>
          {row.original.partNumber} · {row.original.category}
        </small>
      </span>
    ),
  },
  { accessorKey: "warehouse", header: "库位", size: 226 },
  {
    accessorKey: "onHand",
    header: "在库",
    size: 85,
    cell: ({ row }) => `${row.original.onHand} ${row.original.unit}`,
  },
  { accessorKey: "reserved", header: "预留", size: 76 },
  {
    accessorKey: "available",
    header: "可用",
    size: 76,
    cell: ({ row }) => <strong>{row.original.available}</strong>,
  },
  {
    accessorKey: "status",
    header: "状态",
    size: 157,
    cell: ({ row }) => (
      <StatusBadge
        value={row.original.status}
        label={
          row.original.status === "in-stock"
            ? "库存正常"
            : row.original.status === "low-stock"
              ? "低库存"
              : "缺货"
        }
        tone={
          row.original.status === "in-stock"
            ? "success"
            : row.original.status === "low-stock"
              ? "warning"
              : "critical"
        }
        compact
      />
    ),
  },
  {
    id: "workOrders",
    header: "关联工单",
    size: 184,
    accessorFn: (item) => item.reservedForWorkOrderIds.join(" "),
    cell: ({ row }) => (
      <span>
        {row.original.reservedForWorkOrderIds.length
          ? [...new Set(row.original.reservedForWorkOrderIds)].map((id) => (
              <OrderLink key={id} id={id} />
            ))
          : "—"}
      </span>
    ),
  },
];

function ResourceCard({
  item,
  title,
  children,
}: {
  item: { availability: keyof typeof availabilityLabel; assignedWorkOrderId: string | null };
  title: string;
  children: React.ReactNode;
}) {
  return (
    <article>
      <header>
        <strong>{title}</strong>
        <StatusBadge
          value={item.availability}
          label={availabilityLabel[item.availability]}
          tone={item.availability === "available" ? "success" : "warning"}
          compact
        />
      </header>
      {children}
      {item.assignedWorkOrderId ? (
        <OrderLink id={item.assignedWorkOrderId} />
      ) : item.availability === "available" ? (
        <small>等待调度</small>
      ) : null}
    </article>
  );
}

function ResourceContent({
  tab,
  resources,
  query,
}: {
  tab: ResourceTab;
  resources: ResourceResponse["data"];
  query: string;
}) {
  const normalized = query.trim().toLowerCase();
  const matches = (...values: readonly string[]) =>
    !normalized || values.some((value) => value.toLowerCase().includes(normalized));

  if (tab === "spare-parts") {
    const parts = resources.spareParts.filter((item) =>
      matches(
        item.id,
        item.name,
        item.partNumber,
        item.category,
        item.warehouse,
        ...item.reservedForWorkOrderIds,
      ),
    );
    return parts.length ? (
      <div className={styles.inventory}>
        <DataTable
          toolbarPosition="bottom"
          quickFilters={<strong>备件台账</strong>}
          data={parts}
          columns={sparePartColumns}
          getRowId={(part) => part.id}
          initialSorting={[{ id: "available", desc: false }]}
          pageSize={6}
          searchTextForRow={(part) =>
            `${part.id} ${part.name} ${part.partNumber} ${part.category} ${part.warehouse}`
          }
          searchPlaceholder="在当前备件台账内搜索…"
          bulkActions={[
            {
              label: "复制备件编号",
              icon: <Copy size={14} />,
              onActivate: (selectedParts) =>
                navigator.clipboard.writeText(
                  selectedParts.map((part) => part.partNumber).join("\n"),
                ),
            },
          ]}
          csvExport={{
            filename: "openvigil-spare-parts.csv",
            columns: [
              { label: "备件ID", value: (part) => part.id },
              { label: "备件编号", value: (part) => part.partNumber },
              { label: "名称", value: (part) => part.name },
              { label: "类别", value: (part) => part.category },
              { label: "仓库", value: (part) => part.warehouse },
              { label: "在库", value: (part) => part.onHand },
              { label: "预留", value: (part) => part.reserved },
              { label: "可用", value: (part) => part.available },
              { label: "状态", value: (part) => part.status },
              {
                label: "关联工单",
                value: (part) => part.reservedForWorkOrderIds.join(";"),
              },
            ],
          }}
        />
      </div>
    ) : (
      <ResourceEmpty />
    );
  }

  if (tab === "crews") {
    const crews = resources.crews.filter((item) =>
      matches(
        item.id,
        item.name,
        item.currentLocation,
        ...item.specialties,
        ...item.certifications,
        item.assignedWorkOrderId ?? "",
      ),
    );
    return crews.length ? (
      <div className={styles.cards}>
        {crews.map((item) => (
          <ResourceCard key={item.id} title={`${item.name} (${item.memberCount}人)`} item={item}>
            <p>
              {[item.specialties.join(" / "), item.currentLocation].filter(Boolean).join(" · ")}
            </p>
            {item.certifications.length ? <small>{item.certifications.join(" · ")}</small> : null}
          </ResourceCard>
        ))}
      </div>
    ) : (
      <ResourceEmpty />
    );
  }

  if (tab === "vessels") {
    const vessels = resources.vessels.filter((item) =>
      matches(item.name, item.id, item.vesselType, item.berth, item.assignedWorkOrderId ?? ""),
    );
    return vessels.length ? (
      <div className={styles.cards}>
        {vessels.map((item) => (
          <ResourceCard key={item.id} title={item.name} item={item}>
            <p>
              {[item.vesselType, `浪高限制 ${item.maxWaveHeightM} m`, item.berth]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <small>
              载员 {item.capacity} 人
              {item.eta
                ? ` · 预计 ${formatDate(item.eta)} ${formatDate(item.eta, time)} 到达`
                : item.availability === "available"
                  ? " · 在港可调度"
                  : null}
            </small>
          </ResourceCard>
        ))}
      </div>
    ) : (
      <ResourceEmpty />
    );
  }

  if (tab === "tools") {
    const tools = resources.tools.filter((item) =>
      matches(item.id, item.name, item.category, item.location, item.assignedWorkOrderId ?? ""),
    );
    return tools.length ? (
      <div className={styles.cards}>
        {tools.map((item) => (
          <ResourceCard key={item.id} title={item.name} item={item}>
            <p>{[item.category, item.location].filter(Boolean).join(" · ")}</p>
            <small>校准到期 {formatDate(item.calibrationDueAt)}</small>
          </ResourceCard>
        ))}
      </div>
    ) : (
      <ResourceEmpty />
    );
  }

  const windows = resources.weatherWindows.filter((item) =>
    matches(item.id, item.reason, formatDate(item.startsAt, shortDate), ...item.recommendedFor),
  );
  return windows.length ? (
    <div className={styles.cards}>
      {windows.map((item) => (
        <article key={item.id}>
          <header>
            <strong>
              {formatDate(item.startsAt, shortDate)} {formatDate(item.startsAt, time)}–
              {formatDate(item.startsAt) !== formatDate(item.endsAt)
                ? formatDate(item.endsAt, shortDate) + " "
                : null}
              {formatDate(item.endsAt, time)}
            </strong>
            <StatusBadge
              value={item.suitability}
              label={
                item.suitability === "suitable"
                  ? "适合作业"
                  : item.suitability === "conditional"
                    ? "条件作业"
                    : "不可作业"
              }
              tone={
                item.suitability === "suitable"
                  ? "success"
                  : item.suitability === "conditional"
                    ? "warning"
                    : "critical"
              }
              compact
            />
          </header>
          <p>
            风速 {item.windSpeedMps} m/s · 浪高 {item.waveHeightM} m · 能见度 {item.visibilityKm} km
          </p>
          <small>
            降雨量 {item.precipitationMm} mm · 雷电风险 {item.lightningRisk.toUpperCase() || "—"} ·
            气温 {item.temperatureC}°C
          </small>
          {item.reason ? <small>{item.reason}</small> : null}
        </article>
      ))}
    </div>
  ) : (
    <ResourceEmpty />
  );
}

function ResourceEmpty() {
  return (
    <EmptyState
      icon={<Search size={20} />}
      title="没有匹配资源"
      description="调整搜索条件或切换资源类别后重试。"
    />
  );
}

const emptyResourceData: ResourceResponse["data"] = {
  spareParts: [],
  crews: [],
  vessels: [],
  tools: [],
  weatherWindows: [],
};

export function ResourceCenterPage({ runtimeMode }: { runtimeMode: "demo" | "production" }) {
  const { can } = useOpenVigilIdentity();
  const canManageResources = can("resource.manage");
  const [activeTab, setActiveTab] = useState<ResourceTab>("spare-parts");
  const [query, setQuery] = useState("");
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [stockResourceId, setStockResourceId] = useState("");
  const [stockDelta, setStockDelta] = useState("1");
  const [stockReason, setStockReason] = useState("");
  const [reassignFromId, setReassignFromId] = useState("");
  const [reassignToId, setReassignToId] = useState("");
  const [reassignReason, setReassignReason] = useState("");
  const queryClient = useQueryClient();
  const resourceQuery = useQuery({
    queryKey: ["resource-center"],
    queryFn: ({ signal }) => apiGet<ResourceResponse>("/api/resources", signal),
    initialData:
      runtimeMode === "demo"
        ? {
            data: resourceCenterSnapshot,
            meta: {
              count:
                resourceCenterSnapshot.spareParts.length +
                resourceCenterSnapshot.crews.length +
                resourceCenterSnapshot.vessels.length +
                resourceCenterSnapshot.tools.length +
                resourceCenterSnapshot.weatherWindows.length,
              total:
                resourceCenterSnapshot.spareParts.length +
                resourceCenterSnapshot.crews.length +
                resourceCenterSnapshot.vessels.length +
                resourceCenterSnapshot.tools.length +
                resourceCenterSnapshot.weatherWindows.length,
              snapshotAt: resourceCenterSnapshot.snapshotAt,
              deterministic: true,
            },
          }
        : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 0,
  });
  const resourceData = resourceQuery.data?.data ?? emptyResourceData;
  const dispatchableResources = useMemo(
    () => [
      ...resourceData.crews.map((item) => ({ ...item, resourceType: "crew" as const })),
      ...resourceData.vessels.map((item) => ({ ...item, resourceType: "vessel" as const })),
      ...resourceData.tools.map((item) => ({ ...item, resourceType: "tool" as const })),
    ],
    [resourceData.crews, resourceData.tools, resourceData.vessels],
  );
  const sourceResource = dispatchableResources.find((item) => item.id === reassignFromId);
  const targetResources = dispatchableResources.filter(
    (resource) =>
      resource.availability === "available" &&
      resource.resourceType === sourceResource?.resourceType &&
      resource.id !== sourceResource?.id,
  );
  const stockPart = resourceData.spareParts.find((item) => item.id === stockResourceId);
  const quantityDelta = Number(stockDelta);
  const validDelta =
    Number.isSafeInteger(quantityDelta) &&
    quantityDelta !== 0 &&
    Math.abs(quantityDelta) <= 1_000_000;
  const stockMutation = useMutation({
    mutationFn: () => {
      if (!canManageResources) throw new Error("当前角色没有调整库存的权限。");
      if (!stockPart || !validDelta) throw new Error("请选择备件并输入有效的数量变化。");
      return apiPost(
        `/api/backend/resources/${encodeURIComponent(stockPart.id)}/stock-adjustments`,
        {
          quantity_delta: quantityDelta,
          expected_updated_at: stockPart.updatedAt,
          reason: stockReason.trim(),
        },
      );
    },
    onSuccess: async () => {
      setStockReason("");
      await queryClient.invalidateQueries({ queryKey: ["resource-center"] });
    },
  });
  const reassignMutation = useMutation({
    mutationFn: () => {
      if (!canManageResources) throw new Error("当前角色没有改派资源的权限。");
      if (!sourceResource?.assignedMissionId) throw new Error("源资源没有可改派的 Mission 预留。");
      if (!targetResources.some((item) => item.id === reassignToId))
        throw new Error("请选择同类型可用目标。");
      return apiPost("/api/backend/resources/reassignments", {
        mission_id: sourceResource.assignedMissionId,
        from_resource_id: sourceResource.id,
        to_resource_id: reassignToId,
        reason: reassignReason.trim(),
      });
    },
    onSuccess: async () => {
      setReassignReason("");
      setReassignFromId("");
      setReassignToId("");
      await queryClient.invalidateQueries({ queryKey: ["resource-center"] });
    },
  });

  const resources = useMemo(() => {
    if (!featuredOnly) return resourceData;
    return {
      spareParts: resourceData.spareParts.filter((item) =>
        item.reservedForWorkOrderIds.includes(featuredOrder),
      ),
      crews: resourceData.crews.filter((item) => item.assignedWorkOrderId === featuredOrder),
      vessels: resourceData.vessels.filter((item) => item.assignedWorkOrderId === featuredOrder),
      tools: resourceData.tools.filter((item) => item.assignedWorkOrderId === featuredOrder),
      weatherWindows: resourceData.weatherWindows,
    };
  }, [featuredOnly, resourceData]);

  const lowStock = resourceData.spareParts.filter((item) => item.status !== "in-stock").length;
  const reservedResources = dispatchableResources.filter(
    (item) => item.availability === "reserved",
  ).length;
  const snapshot = resourceQuery.data?.meta.snapshotAt;
  const nextWindow = resourceData.weatherWindows
    .filter(
      (item) =>
        item.suitability === "suitable" &&
        (!snapshot || Date.parse(item.endsAt) > Date.parse(snapshot)),
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  const fleet = [
    ...new Set(resourceData.vessels.map((item) => item.vesselType).filter(Boolean)),
  ].join(" / ");
  const pending = resourceQuery.isPending;
  const loaded = !!resourceQuery.data;
  const writeDisabled =
    !canManageResources ||
    !loaded ||
    resourceQuery.isError ||
    resourceQuery.isFetching ||
    stockMutation.isPending ||
    reassignMutation.isPending;

  return (
    <AppShell runtimeMode={runtimeMode} activePath="/resources">
      <div className={styles.page} data-workspace="resources">
        <PageHeader
          eyebrow="运维执行"
          title="运维资源中心"
          description={
            <>
              <StatusBadge
                value={resourceQuery.isError ? "degraded" : pending ? "working" : "healthy"}
                label={
                  resourceQuery.isError
                    ? loaded
                      ? "降级快照"
                      : "台账不可用"
                    : pending
                      ? "读取资源台账"
                      : "资源账本已更新"
                }
              />
              <span>
                统一调度备件、班组、船舶、专业工具与海上作业窗口
                {snapshot ? (
                  <time dateTime={snapshot}>
                    · 快照 {formatDate(snapshot)} {formatDate(snapshot, time)}
                  </time>
                ) : null}
              </span>
            </>
          }
          breadcrumb={["运维执行", "运维资源"]}
          actions={
            can("view.work_orders") ? (
              <a className="button button--primary button--md" href="/work-orders">
                打开工单调度 <ArrowRight size={14} />
              </a>
            ) : null
          }
        />
        {resourceQuery.isError ? (
          <Card className={styles.error} role="alert">
            <span>
              {resourceQuery.error.message}
              {loaded ? " · 显示上次读取的台账" : null}
            </span>
            <Button
              size="sm"
              loading={resourceQuery.isFetching}
              onClick={() => void resourceQuery.refetch()}
            >
              重试
            </Button>
          </Card>
        ) : null}
        <section className={styles.metrics} aria-label="资源摘要">
          <article className="card">
            <div>
              <span>备件 SKU</span>
              <strong>{loaded ? resourceData.spareParts.length : "—"}</strong>
              <small>{loaded ? `${lowStock} 项需补货 / 低库存` : "—"}</small>
            </div>
            <Package size={20} />
          </article>
          <article className="card">
            <div>
              <span>维护班组</span>
              <strong>{loaded ? resourceData.crews.length : "—"}</strong>
              <small>{loaded ? `${reservedResources} 项资源已预留` : "—"}</small>
            </div>
            <UsersRound size={20} />
          </article>
          <article className="card">
            <div>
              <span>可用船舶</span>
              <strong>
                {loaded
                  ? `${resourceData.vessels.filter((item) => item.availability === "available").length} / ${resourceData.vessels.length}`
                  : "—"}
              </strong>
              <small>{fleet ? fleet + " 船队" : "—"}</small>
            </div>
            <Ship size={20} />
          </article>
          <article className="card">
            <div>
              <span>下一安全窗口</span>
              <strong>{nextWindow ? formatDate(nextWindow.startsAt, time) : "—"}</strong>
              <small>
                {nextWindow
                  ? `${formatDate(nextWindow.startsAt, shortDate)} · 浪高 ${nextWindow.waveHeightM} m`
                  : loaded
                    ? "暂无满足约束的安全窗口"
                    : "—"}
              </small>
            </div>
            <Waves size={20} />
          </article>
        </section>

        {runtimeMode === "demo" ? (
          <Card className={styles.featured}>
            <span className={styles.turbine}>WT-023</span>
            <div className={styles.planCopy}>
              <h2>{featuredOrder} · 主轴承联合检查资源方案</h2>
              <p>
                海维二组、CTV-03、4 件专业工具与主轴承总成已锁定；首选天气窗满足 1.8 m 靠泊限制。
              </p>
            </div>
            <div className={styles.readiness}>
              <strong>92%</strong>
              <small>等待船长最终确认</small>
            </div>
            <div className={styles.planActions}>
              <Button
                size="sm"
                variant={featuredOnly ? "primary" : "secondary"}
                aria-pressed={featuredOnly}
                onClick={() => setFeaturedOnly((value) => !value)}
              >
                {featuredOnly ? "显示全部资源" : "只看本工单"}
              </Button>
              <OrderLink id={featuredOrder} className="button button--secondary button--sm">
                查看工单
              </OrderLink>
            </div>
          </Card>
        ) : null}

        {runtimeMode === "production" ? (
          <section className={styles.governance} aria-label="资源治理写入">
            {!canManageResources ? (
              <Card role="status" data-capability="resource.manage">
                <CardHeader
                  eyebrow="只读权限"
                  title="资源台账可见，治理写入已停用"
                  description="库存调整和资源改派需要运维经理及对应资源范围授权。"
                />
              </Card>
            ) : null}
            <Card>
              <CardHeader
                eyebrow="库存治理"
                title="备件收发调整"
                description="使用资源更新时间进行 CAS 校验，库存不得低于已预留数量。"
              />
              <label>
                <span>备件</span>
                <select
                  disabled={writeDisabled}
                  value={stockResourceId}
                  onChange={(event) => setStockResourceId(event.target.value)}
                >
                  <option value="">选择备件</option>
                  {resourceData.spareParts.map((part) => (
                    <option value={part.id} key={part.id}>
                      {part.partNumber} · 在库 {part.onHand}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>数量变化</span>
                <input
                  disabled={writeDisabled}
                  type="number"
                  value={stockDelta}
                  onChange={(event) => setStockDelta(event.target.value)}
                />
              </label>
              <label>
                <span>调整原因</span>
                <input
                  maxLength={500}
                  disabled={writeDisabled}
                  value={stockReason}
                  onChange={(event) => setStockReason(event.target.value)}
                  placeholder="收货、领用或盘点差异原因"
                />
              </label>
              {stockMutation.error instanceof Error ? (
                <p role="alert">{stockMutation.error.message}</p>
              ) : null}
              <Button
                variant="primary"
                loading={stockMutation.isPending}
                disabled={
                  writeDisabled || !stockPart || !validDelta || stockReason.trim().length < 3
                }
                onClick={() => stockMutation.mutate()}
              >
                提交库存调整
              </Button>
            </Card>
            <Card>
              <CardHeader
                eyebrow="调度治理"
                title="改派已预留资源"
                description="仅允许同类型、可用且库存足够的目标资源，并同步更新关联工单与 EAM Outbox。"
              />
              <label>
                <span>源资源</span>
                <select
                  disabled={writeDisabled}
                  value={reassignFromId}
                  onChange={(event) => {
                    setReassignFromId(event.target.value);
                    setReassignToId("");
                  }}
                >
                  <option value="">选择已预留资源</option>
                  {dispatchableResources
                    .filter((resource) => resource.assignedMissionId)
                    .map((resource) => (
                      <option value={resource.id} key={resource.id}>
                        {resource.name} · {resource.assignedWorkOrderId}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                <span>目标资源</span>
                <select
                  disabled={writeDisabled}
                  value={reassignToId}
                  onChange={(event) => setReassignToId(event.target.value)}
                >
                  <option value="">选择可用目标</option>
                  {targetResources.map((resource) => (
                    <option value={resource.id} key={resource.id}>
                      {resource.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>改派原因</span>
                <input
                  maxLength={500}
                  disabled={writeDisabled}
                  value={reassignReason}
                  onChange={(event) => setReassignReason(event.target.value)}
                  placeholder="说明人员资质、天气或可用性变化"
                />
              </label>
              {reassignMutation.error instanceof Error ? (
                <p role="alert">{reassignMutation.error.message}</p>
              ) : null}
              <Button
                variant="primary"
                loading={reassignMutation.isPending}
                disabled={
                  writeDisabled ||
                  !sourceResource?.assignedMissionId ||
                  !targetResources.some((item) => item.id === reassignToId) ||
                  reassignReason.trim().length < 3
                }
                onClick={() => reassignMutation.mutate()}
              >
                提交资源改派
              </Button>
            </Card>
          </section>
        ) : null}

        <section className={`card ${styles.ledger}`} aria-label="资源与窗口">
          <div className={styles.toolbar}>
            <div className={styles.tabs} role="tablist" aria-label="资源类别">
              {tabs.map((tab, index) => (
                <button
                  key={tab.id}
                  id={`resource-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === tab.id}
                  aria-controls="resource-panel"
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(event) => {
                    const nextIndex = {
                      ArrowLeft: (index + tabs.length - 1) % tabs.length,
                      ArrowRight: (index + 1) % tabs.length,
                      Home: 0,
                      End: tabs.length - 1,
                    }[event.key];
                    if (nextIndex === undefined) return;
                    event.preventDefault();
                    const next = tabs[nextIndex].id;
                    setActiveTab(next);
                    document.getElementById(`resource-tab-${next}`)?.focus();
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className={styles.controls}>
              <span aria-live="polite">
                {resourceQuery.data
                  ? resourceQuery.data.meta.hasMore
                    ? `已加载 ${resourceQuery.data.meta.count} / ${resourceQuery.data.meta.total} 项资源`
                    : `${resourceQuery.data.meta.total} 项资源`
                  : null}
              </span>
              <Button
                size="sm"
                aria-label="刷新台账"
                title="刷新台账"
                loading={resourceQuery.isFetching}
                onClick={() => void resourceQuery.refetch()}
              >
                <RefreshCw size={14} />
              </Button>
              <label className={styles.search}>
                <Search size={14} />
                <input
                  type="search"
                  aria-label="搜索资源"
                  placeholder="在当前台账内搜索…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
            </div>
          </div>
          <div
            role="tabpanel"
            id="resource-panel"
            aria-labelledby={`resource-tab-${activeTab}`}
            tabIndex={0}
            aria-busy={resourceQuery.isFetching}
          >
            {loaded ? (
              <ResourceContent tab={activeTab} resources={resources} query={query} />
            ) : pending ? (
              <p role="status">正在读取资源台账…</p>
            ) : null}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
