import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button, Card, EmptyState } from "@/components/ui/primitives";
import type { ScadaSeries } from "@/lib/types";
import { localizedMetricLabel } from "@/lib/ui-localization";
import { cn } from "@/lib/utils";
import { goodQualityPercent, signalState } from "./scada-model";

const signalOrder: readonly string[] = [
  "main-bearing-vibration-rms",
  "main-bearing-temperature",
  "active-power",
  "wind-speed",
  "rotor-speed",
  "generator-temperature",
  "gearbox-oil-temperature",
  "tower-acceleration",
];

function signalRank(metric: string) {
  const index = signalOrder.indexOf(metric);
  return index === -1 ? signalOrder.length : index;
}

export function SignalPicker({
  series,
  selected,
  onSelect,
  source,
}: {
  series: readonly ScadaSeries[];
  selected: ScadaSeries;
  onSelect: (id: string) => void;
  source: string;
}) {
  const [query, setQuery] = useState("");
  const quality = useMemo(() => goodQualityPercent(series), [series]);
  const search = query.trim().toLowerCase();
  const filtered = series
    .filter((item) =>
      [item.label, item.metric, localizedMetricLabel(item.metric, item.label)].some((text) =>
        text.toLowerCase().includes(search),
      ),
    )
    .sort((a, b) => signalRank(a.metric) - signalRank(b.metric));
  return (
    <Card className="signals-panel">
      <div className="signals-panel__header">
        <div>
          <h2>测点变量</h2>
          <p>SCADA 实时测点</p>
        </div>
        <span>{series.length} 个信号</span>
      </div>
      <label className="signal-search">
        <Search size={14} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索测点名称…"
          aria-label="搜索测点"
        />
      </label>
      <div className="signal-list">
        {filtered.length ? (
          filtered.map((item) => {
            const warning = signalState(item) === "warning";
            const active = item.id === selected.id;
            return (
              <button
                key={item.id}
                aria-pressed={active}
                className={cn(
                  "signal-row",
                  active && "signal-row--active",
                  warning && "signal-row--warning",
                )}
                onClick={() => onSelect(item.id)}
              >
                <span className="signal-row__copy">
                  <strong>{localizedMetricLabel(item.metric, item.label)}</strong>
                  <small>{item.metric}</small>
                </span>
                <span className="signal-row__value">
                  <strong>{item.currentValue.toFixed(item.precision)}</strong>
                  <small>{item.unit}</small>
                </span>
                <i
                  className="signal-quality"
                  aria-label={warning ? "告警越限" : "正常"}
                  role="img"
                />
              </button>
            );
          })
        ) : (
          <EmptyState
            icon={<Search size={20} />}
            title="没有匹配测点"
            description="尝试搜索风速、功率、温度或清空条件。"
            action={
              <Button size="sm" onClick={() => setQuery("")}>
                清空搜索
              </Button>
            }
          />
        )}
      </div>
      <div className="signals-panel__footer">
        <span>数据质量 {quality === null ? "—" : quality.toFixed(2) + "%"}</span>
        <span>{source}</span>
      </div>
    </Card>
  );
}
