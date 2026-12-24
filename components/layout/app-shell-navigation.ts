import {
  Activity,
  TriangleAlert as AlarmTriangle,
  Archive,
  Bot,
  Boxes,
  BrainCircuit,
  CircleGauge,
  ClipboardCheck,
  Database,
  FileBarChart,
  GitBranch,
  HeartPulse,
  LayoutDashboard,
  Library,
  Monitor,
  PackageSearch,
  Settings2,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { WindFarmIcon, WindTurbineIcon } from "@/components/ui/wind-icons";
import { agents } from "@/lib/agent-data";
import { windFarm } from "@/lib/farm-data";
import { alarms } from "@/lib/operations-data";
import type { OpenVigilCapability } from "@/lib/identity-session";

type NavigationItem = {
  label: string;
  enLabel: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  disabled?: boolean;
  capability?: OpenVigilCapability;
};

export type RuntimeMode = "demo" | "production";

type NavigationGroup = {
  label: string;
  enLabel: string;
  items: NavigationItem[];
};

export const activeAgentCount = agents.filter((agent) =>
  ["thinking", "working", "reviewing"].includes(agent.status),
).length;
export const visibleAlarmCount = alarms.filter(
  (alarm) => alarm.status !== "resolved" && alarm.status !== "suppressed",
).length;
export const navigation: NavigationGroup[] = [
  {
    label: "概览",
    enLabel: "Overview",
    items: [
      {
        label: "运营指挥中心",
        enLabel: "Dashboard",
        href: "/",
        icon: LayoutDashboard,
        capability: "view.dashboard",
      },
    ],
  },
  {
    label: "资产与监测",
    enLabel: "Assets",
    items: [
      {
        label: "风场",
        enLabel: "Wind Farm",
        href: "/wind-farms",
        icon: WindFarmIcon,
        capability: "view.assets",
      },
      {
        label: "风机",
        enLabel: "Turbine Detail",
        href: "/turbines/WT-023",
        icon: WindTurbineIcon,
        capability: "view.assets",
      },
      {
        label: "实时监测",
        enLabel: "SCADA Live",
        href: "/scada",
        icon: Activity,
        capability: "view.telemetry",
      },
      {
        label: "设备健康",
        enLabel: "Health Matrix",
        href: "/health",
        icon: HeartPulse,
        capability: "view.assets",
      },
      {
        label: "混塔结构",
        enLabel: "Hybrid Tower",
        href: "/structural",
        icon: GitBranch,
        capability: "view.assets",
      },
    ],
  },
  {
    label: "智能运维",
    enLabel: "Smart O&M",
    items: [
      {
        label: "告警中心",
        enLabel: "Alarms",
        href: "/alarms",
        icon: AlarmTriangle,
        badge: String(visibleAlarmCount),
        capability: "view.alarms",
      },
      {
        label: "智能诊断",
        enLabel: "Diagnosis",
        href: "/diagnosis",
        icon: BrainCircuit,
        capability: "view.missions",
      },
      {
        label: "预测性维护",
        enLabel: "Predictive",
        href: "/predictive-maintenance",
        icon: CircleGauge,
        capability: "view.models",
      },
    ],
  },
  {
    label: "AI 运营",
    enLabel: "AI Ops",
    items: [
      {
        label: "Agent 控制中心",
        enLabel: "Agents",
        href: "/agents",
        icon: Bot,
        badge: String(activeAgentCount),
        capability: "view.agents",
      },
      {
        label: "Mission 中心",
        enLabel: "Missions",
        href: "/missions",
        icon: GitBranch,
        badge: String(windFarm.activeMissionCount),
        capability: "view.missions",
      },
      {
        label: "决策中心",
        enLabel: "Decisions",
        href: "/decisions",
        icon: ShieldCheck,
        badge: "2",
        capability: "view.decisions",
      },
    ],
  },
  {
    label: "运维执行",
    enLabel: "Execution",
    items: [
      {
        label: "工单中心",
        enLabel: "Work Orders",
        href: "/work-orders",
        icon: ClipboardCheck,
        capability: "view.work_orders",
      },
      {
        label: "维护计划",
        enLabel: "Schedule",
        href: "/maintenance",
        icon: Wrench,
        capability: "view.work_orders",
      },
      {
        label: "运维资源",
        enLabel: "Resources",
        href: "/resources",
        icon: PackageSearch,
        capability: "view.resources",
      },
    ],
  },
  {
    label: "知识与数据",
    enLabel: "Knowledge & Data",
    items: [
      {
        label: "知识库",
        enLabel: "Knowledge Base",
        href: "/knowledge",
        icon: Library,
        capability: "view.knowledge",
      },
      {
        label: "数字孪生",
        enLabel: "Digital Twin",
        href: "/digital-twin",
        icon: Monitor,
        capability: "view.assets",
      },
      {
        label: "故障知识图谱",
        enLabel: "Fault Graph",
        href: "/knowledge-graph",
        icon: Boxes,
        capability: "view.knowledge",
      },
      {
        label: "数据中心",
        enLabel: "Data Center",
        href: "/data",
        icon: Database,
        capability: "view.platform",
      },
      {
        label: "运维报告",
        enLabel: "Reports",
        href: "/reports",
        icon: FileBarChart,
        capability: "view.reports",
      },
    ],
  },
  {
    label: "系统",
    enLabel: "System",
    items: [
      {
        label: "模型管理",
        enLabel: "Models",
        href: "/models",
        icon: Archive,
        capability: "view.models",
      },
      {
        label: "系统设置",
        enLabel: "Settings",
        href: "/settings",
        icon: Settings2,
        capability: "view.platform",
      },
    ],
  },
];

export function visibleNavigationFor(
  runtimeMode: RuntimeMode,
  can: (capability: OpenVigilCapability) => boolean,
) {
  const isProduction = runtimeMode === "production";
  return navigation
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !isProduction || !item.capability || can(item.capability),
      ),
    }))
    .filter((group) => group.items.length > 0);
}
