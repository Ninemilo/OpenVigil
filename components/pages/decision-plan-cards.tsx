import { Waves } from "lucide-react";
import { StatusBadge } from "@/components/data-display/status-badge";
import { Card, KeyValue } from "@/components/ui/primitives";
import { decisionMoney, decisionQuantity } from "@/lib/decision-values";
import { deteriorationRiskLabel } from "@/lib/deterioration-risk";
import type { DecisionAlternative, WeatherWindow } from "@/lib/types";
import { localizedSeverityLabel } from "@/lib/ui-localization";
import { cn } from "@/lib/utils";

export function AlternativeCard({
  option,
  selected,
  onSelect,
  disabled,
}: {
  option: DecisionAlternative;
  selected: boolean;
  onSelect: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(
        "alternative-card",
        selected && "alternative-card--selected",
        option.recommended && "alternative-card--recommended",
      )}
      aria-pressed={selected}
      title={`发电损失 ${decisionQuantity(option.estimatedEnergyLossMWh, "MWh")}`}
      disabled={disabled}
      onClick={onSelect}
    >
      <span className="alternative-card__header">
        <StatusBadge
          value={option.recommended ? "info" : option.safetyRisk}
          label={option.recommended ? "AI 推荐" : "备选"}
        />
        <span className="radio-mark" aria-hidden="true" />
      </span>
      <strong className="alternative-title">
        {option.label} · {option.title}
      </strong>
      <span className="alternative-description">{option.description}</span>
      <span className="alternative-metrics">
        <span>
          <small>安全风险</small>
          <strong>{localizedSeverityLabel(option.safetyRisk)}</strong>
        </span>
        <span>
          <small>停机时间</small>
          <strong>{decisionQuantity(option.estimatedDowntimeHours, "h")}</strong>
        </span>
        <span>
          <small>预计成本</small>
          <strong>{decisionMoney(option.estimatedCostCny)}</strong>
        </span>
        <span>
          <small>恶化概率</small>
          <strong
            className={cn(
              option.deteriorationRiskPercent !== null &&
                option.deteriorationRiskPercent > 30 &&
                "critical-text",
            )}
          >
            {deteriorationRiskLabel(option.deteriorationRiskPercent)}
          </strong>
        </span>
      </span>
      <span className="alternative-rationale">{option.rationale}</span>
    </button>
  );
}

const windowTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

interface PlanProps {
  selected: DecisionAlternative;
  weatherWindow?: WeatherWindow;
}

export function SelectedPlan({ selected, weatherWindow }: PlanProps) {
  const starts = weatherWindow && new Date(weatherWindow.startsAt);
  const windowLabel = starts
    ? `${starts.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "Asia/Shanghai" })} ${windowTime.format(starts)}`
    : selected.weatherWindowId;
  return (
    <Card className="selected-plan-card">
      <div className="decision-heading">
        <span>已选方案</span>
        <StatusBadge
          value={selected.safetyRisk}
          label={`安全风险 · ${localizedSeverityLabel(selected.safetyRisk)}`}
        />
      </div>
      <h2 id="selected-plan-title">
        {selected.label} · {selected.title}
      </h2>
      <div className="selected-plan-facts">
        <KeyValue label="预计成本" value={decisionMoney(selected.estimatedCostCny)} />
        <KeyValue label="停机时间" value={decisionQuantity(selected.estimatedDowntimeHours, "h")} />
        <KeyValue
          label="发电损失"
          value={decisionQuantity(selected.estimatedEnergyLossMWh, "MWh")}
        />
        <KeyValue
          label="恶化概率"
          value={deteriorationRiskLabel(selected.deteriorationRiskPercent)}
        />
      </div>
      <div className="execution-readiness">
        <strong>
          <Waves size={14} />
          {windowLabel ? `窗口待复核 · ${windowLabel}` : "无需现场天气窗口"}
        </strong>
        <div>{selected.requiredResources.join(" · ") || "无需额外现场资源"}</div>
      </div>
    </Card>
  );
}

export function PlanExplanation({ selected, weatherWindow }: PlanProps) {
  return (
    <Card className="decision-explain">
      <h2>AI 推荐依据（公开可审计）</h2>
      <div className="decision-factor-grid">
        <div>
          <strong>恶化概率评估</strong>
          <p>
            所选方案恶化概率：
            {deteriorationRiskLabel(selected.deteriorationRiskPercent)}
          </p>
        </div>
        <div>
          <strong>海况作业窗口匹配</strong>
          <p>
            {weatherWindow ? (
              <>
                {new Date(weatherWindow.startsAt).toLocaleDateString("zh-CN", {
                  month: "short",
                  day: "numeric",
                  timeZone: "Asia/Shanghai",
                })}{" "}
                {windowTime.format(new Date(weatherWindow.startsAt))}–
                {windowTime.format(new Date(weatherWindow.endsAt))}（风速{" "}
                {weatherWindow.windSpeedMps} m/s · 浪高 {weatherWindow.waveHeightM} m）
              </>
            ) : selected.weatherWindowId ? (
              "批准时由后端再次校验并原子预留窗口"
            ) : (
              "该方案不依赖现场气象窗口"
            )}
          </p>
        </div>
      </div>
    </Card>
  );
}
