import { useMemo, type ReactNode } from "react";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import { HealthBadge, StatusBadge } from "@/components/data-display/status-badge";
import type { TurbineStatus } from "@/lib/types";
import { hasTelemetry, statusMeta, type FleetTurbine } from "./wind-farm-model";

export function TurbineBadge({ status }: { status: TurbineStatus }) {
  return (
    <StatusBadge
      compact
      value={status}
      label={statusMeta[status].label}
      tone={statusMeta[status].tone}
    />
  );
}

// Keep the selected asset in the URL when navigating from the production build.
export function FarmLink({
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

export function useFleetColumns(isProduction: boolean) {
  return useMemo<LegacyColumnDef<FleetTurbine, unknown>[]>(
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
            {hasTelemetry(row.original, isProduction)
              ? `${row.original.powerMW.toFixed(2)} MW`
              : "—"}
          </strong>
        ),
      },
      {
        accessorKey: "windSpeedMps",
        header: "风速",
        cell: ({ row }) =>
          hasTelemetry(row.original, isProduction)
            ? `${row.original.windSpeedMps.toFixed(1)} m/s`
            : "—",
      },
      {
        accessorKey: "rotorSpeedRpm",
        header: "转子转速",
        cell: ({ row }) =>
          hasTelemetry(row.original, isProduction)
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
}
