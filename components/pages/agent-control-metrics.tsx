import type { AgentMetrics } from "@/lib/types";

type Metric = Exclude<keyof AgentMetrics, "missionsCompleted">;

const labels = {
  requests24h: "执行记录 · 24h",
  toolCalls24h: "工具调用 · 24h",
  successRate: "任务成功率",
  averageLatencySeconds: "平均协同延迟",
  tokenUsage24h: "Token 用量 · 24h",
};

// The registry returns one snapshot per Agent, not a time series. Sample the
// observed distribution at evenly spaced ranks without inventing past values.
function MetricDistribution({
  metric,
  samples,
}: {
  metric: Metric;
  samples: readonly AgentMetrics[];
}) {
  const descending = metric === "averageLatencySeconds";
  const sorted = samples
    .map((sample) => sample[metric])
    .sort((a, b) => (descending ? b - a : a - b));
  const count = Math.min(7, sorted.length);
  if (!count) return null;
  const values = Array.from(
    { length: count },
    (_, i) => sorted[Math.round((i * (sorted.length - 1)) / Math.max(1, count - 1))],
  );
  // SCADA request and tool counts can exceed the other specialists by orders of magnitude.
  const logScale = metric === "requests24h" || metric === "toolCalls24h";
  const plotted = logScale ? values.map(Math.log1p) : values;
  const min = Math.min(...plotted);
  const max = Math.max(...plotted);
  const label = `各 Agent 的${labels[metric]}分布（${descending ? "从高到低" : "从低到高"}${logScale ? "，对数刻度" : ""}） · ${values.join(" / ")}`;
  if ((metric === "requests24h" || descending) && count > 1) {
    const points = plotted.map((v, i) => [
      (i * 160) / (count - 1),
      32 - ((v - min) * 26) / (max - min || 1),
    ]);
    const path = points.reduce((d, [x, y], i) => {
      if (!i) return `M0 ${y}`;
      const [prevX, prevY] = points[i - 1];
      const mid = (prevX + x) / 2;
      return d + ` C${mid} ${prevY} ${mid} ${y} ${x} ${y}`;
    }, "");
    const id = "agent-fill-" + metric;
    return (
      <svg viewBox="0 0 160 36" role="img" aria-label={label}>
        <title>{label}</title>
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".32" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={path + " L160 36 H0 Z"} fill={`url(#${id})`} />
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="160" cy={points[count - 1][1]} r="3" fill="currentColor" />
      </svg>
    );
  }
  const ceiling = metric === "successRate" ? 100 : max || 1;
  return (
    <div className="agent-metric__bars" role="img" aria-label={label} title={label}>
      {plotted.map((value, index) => (
        <i key={index} style={{ height: `${(value * 100) / ceiling}%` }} />
      ))}
    </div>
  );
}

export function AgentMetric({
  metric,
  value,
  hint,
  samples,
}: {
  metric: Metric;
  value: string;
  hint: string;
  samples: readonly AgentMetrics[];
}) {
  return (
    <article className="card agent-metric" data-metric={metric}>
      <small>{labels[metric]}</small>
      <div className="agent-metric__value">
        <strong>{value}</strong>
        <span>{hint}</span>
      </div>
      <MetricDistribution metric={metric} samples={samples} />
    </article>
  );
}
