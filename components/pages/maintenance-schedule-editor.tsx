import { useState } from "react";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Card, CardHeader } from "@/components/ui/primitives";
import { apiPost } from "@/lib/api-client";
import type { MaintenancePlan } from "@/lib/maintenance-plans/contracts";
import { maintenancePlanQueryKey } from "./use-maintenance-plans";

import styles from "./maintenance-plan-page.module.css";

const scheduleMutationKey = ["work-order-schedule"] as const;

const toLocalDateTimeInput = (value: string): string => {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

interface ScheduleChange {
  workOrderId: string;
  expected_updated_at: string;
  planned_start: string;
  deadline: string;
  assigned_team: string | null;
  reason: string;
}

export function ScheduleEditor({
  plan,
  readFailed,
}: {
  plan: MaintenancePlan | null;
  readFailed: boolean;
}) {
  const queryClient = useQueryClient();
  const submitting = useIsMutating({ mutationKey: scheduleMutationKey }) > 0;
  const mutation = useMutation({
    mutationKey: scheduleMutationKey,
    mutationFn: ({ workOrderId, ...body }: ScheduleChange) =>
      apiPost(`/api/backend/work-orders/${encodeURIComponent(workOrderId)}/schedule`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: maintenancePlanQueryKey }),
  });

  if (!plan || plan.readOnly) return null;
  // Keep observing the request across selection changes. Only its original revision owns the error.
  const appliesToPlan =
    mutation.variables?.workOrderId === plan.workOrderId &&
    mutation.variables.expected_updated_at === plan.updatedAt;

  function save(change: ScheduleChange, clearReason: () => void) {
    if (queryClient.isMutating({ mutationKey: scheduleMutationKey })) return;
    mutation.mutate(change, { onSuccess: clearReason });
  }

  return (
    <Card className={styles.scheduleEditor}>
      <CardHeader
        eyebrow="受治理排期写入"
        title={`调整 ${plan.workOrderId}`}
        description="后端使用工单更新时间进行 CAS 校验，并要求新的起止时间完全落在合规天气窗口内；变更会进入领域事件与 EAM Outbox。"
      />
      <ScheduleFields
        key={`${plan.workOrderId}:${plan.updatedAt}`}
        plan={plan}
        readFailed={readFailed}
        submitting={submitting}
        save={save}
      />
      {appliesToPlan && mutation.error ? <p role="alert">{mutation.error.message}</p> : null}
    </Card>
  );
}

function ScheduleFields({
  plan,
  readFailed,
  submitting,
  save,
}: {
  plan: MaintenancePlan;
  readFailed: boolean;
  submitting: boolean;
  save: (change: ScheduleChange, clearReason: () => void) => void;
}) {
  const [scheduleStart, setScheduleStart] = useState(() => toLocalDateTimeInput(plan.startsAt));
  const [scheduleDeadline, setScheduleDeadline] = useState(() =>
    toLocalDateTimeInput(plan.deadline),
  );
  const [scheduleTeam, setScheduleTeam] = useState(plan.assignedTeam ?? "");
  const [scheduleReason, setScheduleReason] = useState("");

  function submit() {
    save(
      {
        workOrderId: plan.workOrderId,
        expected_updated_at: plan.updatedAt,
        planned_start: new Date(scheduleStart).toISOString(),
        deadline: new Date(scheduleDeadline).toISOString(),
        assigned_team: scheduleTeam.trim() || null,
        reason: scheduleReason.trim(),
      },
      () => setScheduleReason(""),
    );
  }

  return (
    <fieldset disabled={submitting || readFailed} aria-label="调整工单排期">
      <label>
        <span>计划开始</span>
        <input
          type="datetime-local"
          value={scheduleStart}
          onChange={(event) => setScheduleStart(event.target.value)}
        />
      </label>
      <label>
        <span>截止时间</span>
        <input
          type="datetime-local"
          value={scheduleDeadline}
          onChange={(event) => setScheduleDeadline(event.target.value)}
        />
      </label>
      <label>
        <span>执行班组</span>
        <input value={scheduleTeam} onChange={(event) => setScheduleTeam(event.target.value)} />
      </label>
      <label>
        <span>变更原因</span>
        <input
          value={scheduleReason}
          onChange={(event) => setScheduleReason(event.target.value)}
          placeholder="说明天气、资源或安全约束变化"
        />
      </label>
      <Button
        variant="primary"
        loading={submitting}
        disabled={
          !scheduleStart ||
          !scheduleDeadline ||
          scheduleReason.trim().length < 3 ||
          Date.parse(scheduleStart) >= Date.parse(scheduleDeadline)
        }
        onClick={submit}
      >
        提交排期修订
      </Button>
    </fieldset>
  );
}
