import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function MetricCard({
  label,
  href,
  aside,
  value,
  unit,
  detail,
  change,
  changeLabel,
  visual,
  icon,
  tone = "neutral",
}: {
  label: string;
  href?: string;
  aside?: ReactNode;
  value: string;
  unit?: ReactNode;
  detail?: string;
  change?: number;
  changeLabel?: string;
  visual?: ReactNode;
  icon?: ReactNode;
  tone?: "neutral" | "success" | "warning" | "critical" | "info";
}) {
  const positive = typeof change === "number" && change >= 0;
  return (
    <Card className={cn("metric-card", `metric-card--${tone}`)}>
      <div className="metric-card__top">
        {href ? (
          <a className="metric-card__link" href={href}>
            {label}
          </a>
        ) : (
          <span>{label}</span>
        )}
        {icon ? <span className="metric-card__icon">{icon}</span> : null}
      </div>
      <div className="metric-card__value">
        {value} {unit ? <small>{unit}</small> : null}
      </div>
      {visual}
      <div className="metric-card__footer">
        {typeof change === "number" ? (
          <span className={cn("metric-card__change", positive ? "positive" : "negative")}>
            {positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            {positive ? "+" : "−"}
            {Math.abs(change)}% {changeLabel}
          </span>
        ) : null}
        {detail && <span>{detail}</span>}
        {aside && <span className="metric-card__aside">{aside}</span>}
      </div>
    </Card>
  );
}
