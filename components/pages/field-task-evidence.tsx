"use client";

import { Button } from "@/components/ui/primitives";
import type { WorkOrderTask } from "@/lib/types";
import { FieldConflictEvidence } from "./field-conflict-evidence";
import { FieldTaskCompletionForm } from "./field-task-completion-form";
import { useFieldEvidenceSync } from "./use-field-evidence-sync";
import styles from "./field-task-evidence.module.css";

export function FieldTaskEvidence({
  workOrderId,
  subject,
  tasks,
  task,
  onRefresh,
}: {
  workOrderId: string;
  subject: string;
  tasks: readonly WorkOrderTask[];
  task?: WorkOrderTask;
  onRefresh: () => Promise<void>;
}) {
  const {
    entries,
    active,
    syncing,
    online,
    storageError,
    refreshError,
    refreshingLedger,
    hasPilotSample,
    refreshLedger,
    synchronize,
    save,
    discard,
    compactConflict,
    downloadPilotReport,
  } = useFieldEvidenceSync({ subject, workOrderId, taskId: task?.id, onRefresh });
  const form =
    task &&
    entries &&
    !active?.receipt &&
    !active?.command &&
    (!active || active.schemaVersion === task.schemaVersion);

  return (
    <>
      {storageError ? <p role="alert">{storageError}</p> : null}
      {refreshError ? (
        <div className={styles.state}>
          <p role="status">工单台账刷新失败，现场证据记录已保留。</p>
          <div className={styles.actions}>
            <Button
              type="button"
              size="sm"
              disabled={!online}
              loading={refreshingLedger}
              onClick={() => void refreshLedger()}
            >
              重试刷新工单台账
            </Button>
          </div>
        </div>
      ) : null}
      {!online &&
      ((task && !active?.receipt) || entries?.some((entry) => !entry.receipt && entry.command)) ? (
        <p role="status">当前离线，待上传的证据会在工单打开且恢复连接时继续提交。</p>
      ) : null}
      {hasPilotSample ? (
        <Button type="button" variant="secondary" onClick={downloadPilotReport}>
          导出本次弱网统计
        </Button>
      ) : null}
      {entries?.map((entry) => {
        const taskDefinition = tasks.find((item) => item.id === entry.key[2]);
        const taskTitle = taskDefinition?.title ?? entry.key[2];
        const busy = syncing === entry.key[2];
        if (entry.receipt) {
          const verified = "digest" in entry.receipt;
          return (
            <div key={entry.key[2]} className={styles.state}>
              <div role="status">
                <strong>{taskTitle}</strong> ·{" "}
                <span>{verified ? "已收到权威证据回执" : "任务已完成，请核对提交归属。"}</span>
              </div>
              {!verified && entry.input && taskDefinition ? (
                <FieldConflictEvidence
                  fieldKey={entry.key}
                  input={entry.input}
                  task={taskDefinition}
                  schemaVersion={entry.schemaVersion}
                  onCompact={() => compactConflict(entry)}
                />
              ) : null}
            </div>
          );
        }
        if (entry === active && form) return null;
        const status = entry.issue?.blocked
          ? "需处理"
          : entry.command?.artifactUri
            ? "待确认"
            : busy
              ? "上传中"
              : entry.command
                ? "待上传"
                : "任务或测量版本已变化";
        return (
          <div key={entry.key[2]} className={styles.state} aria-busy={busy}>
            <div role="status">
              {taskTitle} · {status}
            </div>
            {entry.issue ? (
              <p className="field-evidence-form__error">{entry.issue.message}</p>
            ) : null}
            <div className={styles.actions}>
              {entry.command ? (
                <Button
                  type="button"
                  variant="primary"
                  disabled={!online || syncing !== null}
                  onClick={() => void synchronize(entry)}
                >
                  {entry.command.artifactUri ? "核验提交回执" : "继续上传"}
                </Button>
              ) : null}
              {!entry.command?.artifactUri && (entry.issue?.blocked || !entry.command) ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void discard(entry)}
                >
                  删除本机草稿
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
      {task && entries === null && !storageError ? <p role="status">正在读取本机草稿…</p> : null}
      {form ? (
        <FieldTaskCompletionForm
          key={`${task.id}:${active?.revision ?? 0}`}
          task={task}
          draft={active}
          online={online}
          onSave={(input, submit, original) => save(task, input, submit, original)}
          onDiscard={active ? () => void discard(active) : undefined}
        />
      ) : null}
    </>
  );
}
