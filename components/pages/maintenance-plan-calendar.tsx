import { useMemo } from "react";
import { ArrowDown, Clock3 } from "lucide-react";
import type { MaintenancePlan } from "@/lib/maintenance-plans/contracts";
import {
  ConflictCount,
  PlanStatus,
  formatDate,
  formatTime,
  windowLabels,
  windowTones,
} from "./maintenance-plan-display";

import styles from "./maintenance-plan-page.module.css";

function PlanCard({
  plan,
  selected,
  onSelect,
}: {
  plan: MaintenancePlan;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className={styles.planCard}
        data-selected={selected}
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`查看 ${plan.workOrderId} 维护计划`}
      >
        <span className={styles.cardHeader}>
          <strong>{plan.turbineId}</strong>
          <PlanStatus plan={plan} />
        </span>
        <span className={styles.cardTitle}>{plan.issue}</span>
        <span className={styles.cardTime}>
          <Clock3 size={11} /> {formatTime(plan.startsAt)}–{formatTime(plan.endsAt)} ·{" "}
          {plan.durationHours}h
        </span>
        <span className={styles.cardMeta}>
          <span>{plan.crew.label}</span>
          <span data-tone={windowTones[plan.weather.state]}>
            {windowLabels[plan.weather.state]}
          </span>
        </span>
        <span className={styles.cardFooter}>
          <span className={styles.readinessMini}>就绪 {plan.readinessPercent}%</span>
          <ConflictCount plan={plan} />
        </span>
      </button>
      {selected ? (
        <a className={styles.compactLink} href="#selected-plan">
          查看 {plan.turbineId} 计划详情 <ArrowDown size={14} />
        </a>
      ) : null}
    </>
  );
}

export function PlanCalendar({
  plans,
  selectedId,
  onSelect,
}: {
  plans: readonly MaintenancePlan[];
  selectedId: string | undefined;
  onSelect: (workOrderId: string) => void;
}) {
  const days = useMemo(() => {
    const groups = new Map<string, MaintenancePlan[]>();
    for (const plan of plans) {
      const day = groups.get(plan.dayKey);
      if (day) day.push(plan);
      else groups.set(plan.dayKey, [plan]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }, [plans]);

  return (
    <div className={styles.calendarGrid}>
      {days.map(([day, dayPlans]) => (
        <section key={day} className={styles.dayColumn}>
          <header>
            <strong>{formatDate(`${day}T12:00:00+08:00`)}</strong>
            <span>{dayPlans.length} 项</span>
          </header>
          <div>
            {dayPlans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                selected={selectedId === plan.id}
                onSelect={() => onSelect(plan.workOrderId)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
