"use client";

import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { createIdempotencyKey, OpenVigilApiError } from "@/lib/api-client";
import { readFieldWorkOrder, sendFieldEvidence } from "@/lib/field-evidence-command";
import { createFieldReconnectPilot } from "@/lib/field-evidence-pilot";
import {
  changeFieldEvidence,
  compactFieldEvidenceConflict,
  hasFieldOriginal,
  loadFieldEvidence,
  readFieldOriginal,
  sha256Hex,
  type FieldEvidenceEntry,
  type FieldEvidenceInput,
  type FieldEvidenceKey,
} from "@/lib/field-evidence-store";
import type { WorkOrderTask } from "@/lib/types";
import { asText } from "@/lib/utils";
import {
  FIELD_ARTIFACT_ACCEPT,
  MAX_FIELD_ARTIFACT_BYTES,
  fieldContentType,
  recordValue,
  type SchemaProperty,
} from "./work-order-support";
import styles from "./field-task-evidence.module.css";

const FIELD_DRAFT_WAIT_HINT_MS = 2_000;

function storageMessage(error: unknown) {
  return error instanceof DOMException && error.name === "QuotaExceededError"
    ? "设备存储空间不足。此前保存的草稿仍可恢复。"
    : "无法更新此设备上的提交记录，请重试。";
}

function subscribeConnection(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

function releaseDownloadUrl(url: string) {
  // The browser can begin reading a download after the initiating event returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 1_200);
}

function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  releaseDownloadUrl(url);
}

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
  const [entries, setEntries] = useState<FieldEvidenceEntry[] | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [refreshingLedger, setRefreshingLedger] = useState(false);
  const [pilot] = useState(createFieldReconnectPilot);
  const [hasPilotSample, setHasPilotSample] = useState(false);
  const lifecycle = useRef<AbortController | null>(null);
  const foreground = useRef<AbortController | null>(null);
  const sending = useRef(false);
  const refreshSequence = useRef(0);
  const localWrites = useRef(0);
  const drainReconnect = useRef<(() => void) | null>(null);
  const online = useSyncExternalStore(
    subscribeConnection,
    () => navigator.onLine,
    () => true,
  );

  const startPilotAttempt = useCallback(
    (reconnectedAt: number | null) => {
      if (reconnectedAt === null) return;
      setHasPilotSample(true);
      return pilot.start(reconnectedAt);
    },
    [pilot],
  );

  const showEntry = useCallback((key: FieldEvidenceKey, value: FieldEvidenceEntry | null) => {
    if (lifecycle.current?.signal.aborted) return;
    localWrites.current += 1;
    setEntries((current) => [
      ...(current ?? []).filter((entry) => entry.key[2] !== key[2]),
      ...(value ? [value] : []),
    ]);
  }, []);

  const refreshLedger = useCallback(async () => {
    const controller = lifecycle.current;
    if (!controller || controller.signal.aborted) return;
    const attempt = ++refreshSequence.current;
    setRefreshingLedger(true);
    let failed = false;
    try {
      await onRefresh();
    } catch {
      failed = true;
    } finally {
      if (!controller.signal.aborted && refreshSequence.current === attempt) {
        setRefreshError(failed);
        setRefreshingLedger(false);
      }
    }
  }, [onRefresh]);

  const synchronize = useCallback(
    async (entry: FieldEvidenceEntry, reconnectedAt: number | null = null) => {
      const controller = lifecycle.current;
      const signal = foreground.current?.signal;
      if (
        !controller ||
        controller.signal.aborted ||
        !signal ||
        signal.aborted ||
        document.visibilityState !== "visible" ||
        !navigator.onLine ||
        sending.current
      )
        return;
      sending.current = true;
      const finish = startPilotAttempt(reconnectedAt);
      setStorageError(null);
      setSyncing(entry.key[2]);
      try {
        const updated = await sendFieldEvidence(entry.key, signal, (uploaded) => {
          if (!signal.aborted) showEntry(entry.key, uploaded);
        });
        if (signal.aborted) return;
        if (!updated) {
          const stored = await loadFieldEvidence(subject, workOrderId);
          if (!signal.aborted) setEntries(stored);
          return;
        }
        showEntry(entry.key, updated);
        if (updated.receipt) {
          finish?.("digest" in updated.receipt ? "verified" : "conflict");
          void refreshLedger();
        } else {
          finish?.(updated.issue?.blocked ? "blocked" : "pending");
        }
      } catch (error) {
        if (!signal.aborted) {
          finish?.("storage_error");
          setStorageError(storageMessage(error));
        }
      } finally {
        finish?.("censored");
        sending.current = false;
        if (!controller.signal.aborted) {
          setSyncing(null);
          drainReconnect.current?.();
        }
      }
    },
    [refreshLedger, showEntry, startPilotAttempt, subject, workOrderId],
  );

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    let retryLease: number | undefined;
    let restoring = false;
    // Null requests a foreground refresh without an online timing sample.
    let pendingRecovery: number | null | undefined;
    let readingRecovery: { reconnectedAt: number | null } | undefined;
    const drain = () => {
      if (pendingRecovery !== undefined && !restoring && !sending.current) {
        void restore();
      }
    };
    const restore = async () => {
      const signal = foreground.current?.signal;
      if (
        !signal ||
        signal.aborted ||
        controller.signal.aborted ||
        document.visibilityState !== "visible" ||
        restoring ||
        sending.current
      )
        return;
      restoring = true;
      const recovery = { reconnectedAt: pendingRecovery ?? null };
      readingRecovery = recovery;
      pendingRecovery = undefined;
      const writesAtLoad = localWrites.current;
      window.clearTimeout(retryLease);
      retryLease = undefined;
      const showDraftWait = (message: string) => {
        if (!controller.signal.aborted) setStorageError(message);
      };
      const draftWait = window.setTimeout(() => {
        showDraftWait("本机草稿读取时间较长。若旧标签页仍打开，请关闭后等待自动恢复。");
      }, FIELD_DRAFT_WAIT_HINT_MS);
      try {
        let stored = await loadFieldEvidence(subject, workOrderId, () => {
          window.clearTimeout(draftWait);
          showDraftWait("另一标签页仍在使用旧版本机草稿。关闭该标签页后，将自动继续读取。");
        }).finally(() => window.clearTimeout(draftWait));
        if (signal.aborted) return;
        const pending = stored.filter(
          (entry) => !entry.receipt && entry.command && !entry.issue?.blocked,
        );
        if (stored.length && navigator.onLine) {
          try {
            const authorized = await readFieldWorkOrder(subject, workOrderId, signal);
            stored = stored.filter(
              (entry) =>
                !entry.receipt ||
                "digest" in entry.receipt ||
                authorized.tasks.some((task) => task.task_id === entry.key[2]),
            );
          } catch (error) {
            if (signal.aborted) {
              if (!controller.signal.aborted) {
                pending.forEach(() => startPilotAttempt(recovery.reconnectedAt)?.("censored"));
              }
              return;
            }
            if (error instanceof OpenVigilApiError && [401, 403, 404].includes(error.status)) {
              if (recovery.reconnectedAt !== null) {
                pending.forEach(() => startPilotAttempt(recovery.reconnectedAt)?.("blocked"));
              }
              setEntries(null);
              setStorageError("当前会话无权读取此工单的本机草稿。请核对登录账号及任务授权。");
              return;
            }
          }
        }
        readingRecovery = undefined;
        const { reconnectedAt } = recovery;
        if (signal.aborted || sending.current) return;
        if (localWrites.current !== writesAtLoad) {
          pendingRecovery ??= reconnectedAt;
          return;
        }
        setEntries(stored);
        setStorageError(null);
        for (const entry of pending) {
          if (signal.aborted) return;
          const remaining = (entry.lease?.expiresAt ?? 0) - Date.now();
          if (!navigator.onLine || remaining > 0) {
            startPilotAttempt(reconnectedAt)?.("censored");
            if (remaining > 0) {
              retryLease ??= window.setTimeout(() => void restore(), remaining + 25);
            }
          } else {
            await synchronize(entry, reconnectedAt);
          }
        }
      } catch (error) {
        if (!signal.aborted) setStorageError(storageMessage(error));
      } finally {
        readingRecovery = undefined;
        restoring = false;
        if (!controller.signal.aborted) drain();
      }
    };
    const reconnect = () => {
      if (document.visibilityState !== "visible") return;
      // The foreground read can consume the draft before another recovery can start.
      if (readingRecovery?.reconnectedAt === null) {
        readingRecovery.reconnectedAt = performance.now();
      } else {
        pendingRecovery ??= performance.now();
      }
      drain();
    };
    const disconnect = () => {
      if (typeof pendingRecovery === "number") pendingRecovery = undefined;
    };
    const refreshOnFocus = () => void restore();
    const stopRecovery = () => {
      foreground.current?.abort();
      foreground.current = null;
      pendingRecovery = undefined;
      readingRecovery = undefined;
      window.clearTimeout(retryLease);
      retryLease = undefined;
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible" || controller.signal.aborted) {
        stopRecovery();
        return;
      }
      if (foreground.current) return;
      foreground.current = new AbortController();
      pendingRecovery ??= null;
      drain();
    };
    const leave = () => {
      controller.abort();
      stopRecovery();
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    drainReconnect.current = drain;
    onVisibility();
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", disconnect);
    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      leave();
      drainReconnect.current = null;
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [startPilotAttempt, subject, synchronize, workOrderId]);

  const active = entries?.find((entry) => entry.key[2] === task?.id);
  const form =
    task &&
    entries &&
    !active?.receipt &&
    !active?.command &&
    (!active || active.schemaVersion === task.schemaVersion);

  const save = async (
    currentTask: WorkOrderTask,
    input: FieldEvidenceInput,
    submit: boolean,
    original?: ArrayBuffer,
  ) => {
    const key: FieldEvidenceKey = [subject, workOrderId, currentTask.id];
    const saved = await changeFieldEvidence(
      key,
      (current) => {
        if (current?.revision !== active?.revision || current?.command || current?.receipt) {
          throw new Error("另一标签页已更新这项任务，请重新打开工单。");
        }
        return {
          key,
          schemaVersion: currentTask.schemaVersion ?? "",
          revision: (current?.revision ?? 0) + 1,
          input,
          command: submit
            ? {
                uploadKey: createIdempotencyKey("field-upload"),
                completeKey: createIdempotencyKey("field-complete"),
                artifactUri: null,
              }
            : undefined,
        };
      },
      original,
    );
    if (!saved) return;
    showEntry(key, saved);
    if (submit) await synchronize(saved);
  };

  const discard = async (entry: FieldEvidenceEntry) => {
    try {
      const removed = await changeFieldEvidence(entry.key, (current) =>
        current?.revision === entry.revision &&
        !current?.command?.artifactUri &&
        (current?.lease?.expiresAt ?? 0) <= Date.now()
          ? null
          : undefined,
      );
      if (removed === null) showEntry(entry.key, null);
      else setStorageError("草稿正在同步或已被更新，请重新打开工单。");
    } catch (error) {
      setStorageError(storageMessage(error));
    }
  };

  const compactConflict = async (entry: FieldEvidenceEntry) => {
    const controller = lifecycle.current;
    if (
      !controller ||
      controller.signal.aborted ||
      entry.key[0] !== subject ||
      entry.key[1] !== workOrderId
    ) {
      return;
    }
    try {
      const compacted = await compactFieldEvidenceConflict(entry.key, entry.revision);
      if (controller.signal.aborted) return;
      if (compacted) {
        showEntry(entry.key, compacted);
        setStorageError(null);
      } else {
        setStorageError("本机冲突记录已更新，请重新打开工单。");
      }
    } catch (error) {
      if (!controller.signal.aborted) setStorageError(storageMessage(error));
    }
  };

  const downloadPilotReport = () => {
    const file = new Blob([JSON.stringify(pilot.report(), null, 2)], { type: "application/json" });
    downloadFile(file, "openvigil-field-reconnect.json");
  };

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

function FieldConflictEvidence({
  fieldKey,
  input,
  task,
  schemaVersion,
  onCompact,
}: {
  fieldKey: FieldEvidenceKey;
  input: FieldEvidenceInput;
  task: WorkOrderTask;
  schemaVersion: string;
  onCompact: () => Promise<void>;
}) {
  const [compacting, setCompacting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [download, setDownload] = useState<{ input: FieldEvidenceInput; url: string | null }>();
  const properties =
    schemaVersion === task.schemaVersion
      ? recordValue(recordValue(task.measurementSchema).properties)
      : {};
  useEffect(() => {
    if (!reviewOpen || !hasFieldOriginal(input)) return;
    let closed = false;
    let url: string | undefined;
    void readFieldOriginal(fieldKey, input)
      .then((file) => {
        if (closed) return;
        if (file) url = URL.createObjectURL(file);
        setDownload({ input, url: url ?? null });
      })
      .catch(() => {
        if (!closed) setDownload({ input, url: null });
      });
    return () => {
      closed = true;
      if (url) releaseDownloadUrl(url);
    };
  }, [fieldKey, input, reviewOpen]);
  const compact = async () => {
    if (!window.confirm("清理本机原件、测量值和现场结论？工单仍会保留冲突状态。")) return;
    setCompacting(true);
    try {
      await onCompact();
    } finally {
      setCompacting(false);
    }
  };
  return (
    <details
      className={styles.conflictReview}
      onToggle={(event) => {
        const open = event.currentTarget.open;
        setReviewOpen(open);
        if (!open) setDownload(undefined);
      }}
    >
      <summary>核对本机记录</summary>
      <p>本机原件和测量值已保留，此记录不会再次发送。</p>
      <dl>
        <dt>测量版本</dt>
        <dd>{schemaVersion}</dd>
        {Object.entries(input.measurement).map(([name, value]) => (
          <Fragment key={name}>
            <dt>{asText(recordValue(properties[name]).title, name)}</dt>
            <dd>{asText(value, JSON.stringify(value))}</dd>
          </Fragment>
        ))}
        <dt>现场结论</dt>
        <dd>{input.result}</dd>
        <dt>本机原件</dt>
        <dd>{input.fileName}</dd>
      </dl>
      <div className={styles.actions}>
        {download?.input === input && download.url && !compacting ? (
          <a
            href={download.url}
            className="button button--secondary button--md"
            download={input.fileName}
          >
            <span className="button__content">下载本机原件</span>
          </a>
        ) : null}
        <Button type="button" variant="danger" loading={compacting} onClick={() => void compact()}>
          清理本机副本
        </Button>
      </div>
      {download?.input === input && download.url === null ? (
        <p role="alert">无法读取与本次提交匹配的本机原件。</p>
      ) : null}
    </details>
  );
}

function FieldTaskCompletionForm({
  task,
  draft,
  online,
  onSave,
  onDiscard,
}: {
  task: WorkOrderTask;
  draft: FieldEvidenceEntry | undefined;
  online: boolean;
  onSave: (input: FieldEvidenceInput, submit: boolean, original?: ArrayBuffer) => Promise<void>;
  onDiscard?: () => void;
}) {
  const schema = recordValue(task.measurementSchema);
  const properties = recordValue(schema.properties);
  const required = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((value): value is string => typeof value === "string")
      : [],
  );
  const initialMeasurement = Object.fromEntries(
    Object.entries(properties)
      .map(([name, value]) => [name, recordValue(value).const] as const)
      .filter((entry) => entry[1] !== undefined),
  );
  const [measurement, setMeasurement] = useState<Record<string, unknown>>(
    draft?.input?.measurement ?? initialMeasurement,
  );
  const [result, setResult] = useState(draft?.input?.result ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const draftInput = draft?.input;
  const hasSavedOriginal = hasFieldOriginal(draftInput);

  const updateMeasurement = (name: string, raw: string, property: SchemaProperty) => {
    setMeasurement((current) => {
      const next = { ...current };
      if (raw === "") {
        delete next[name];
        return next;
      }
      next[name] =
        property.type === "number" || property.type === "integer"
          ? Number(raw)
          : property.type === "boolean"
            ? raw === "true"
            : raw;
      return next;
    });
  };

  const submit = async (complete: boolean) => {
    if (inFlight.current) return;
    setError(null);
    const hasArtifact = Boolean(file) || hasSavedOriginal;
    if (complete && !hasArtifact) {
      setError("请选择现场证据文件。");
      return;
    }
    const artifactSize =
      file?.size ?? draftInput?.originalByteLength ?? draftInput?.file?.size ?? 0;
    if (hasArtifact && (artifactSize <= 0 || artifactSize > MAX_FIELD_ARTIFACT_BYTES)) {
      setError("现场证据文件必须在 1 Byte 到 50 MiB 之间。");
      return;
    }
    const contentType = (file ? fieldContentType(file) : draftInput?.contentType) ?? "";
    if (hasArtifact && !contentType) {
      setError("仅支持 JSON、PDF、JPEG、PNG、TXT 或 MP4 证据文件。");
      return;
    }
    const missing = [...required].filter(
      (name) => measurement[name] === undefined || measurement[name] === "",
    );
    if (complete && missing.length) {
      setError(`请填写必填测量字段：${missing.join("、")}。`);
      return;
    }
    const completionResult = result.trim();
    if (complete) {
      if (!Object.keys(measurement).length) {
        setError("请至少填写一项测量值。");
        return;
      }
      const resultLength = [...completionResult].length;
      if (resultLength < 3 || resultLength > 4000) {
        setError("现场结论须包含 3 至 4,000 个字符。");
        return;
      }
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      const original = file ? await file.arrayBuffer() : undefined;
      const digest = original ? await sha256Hex(original) : (draftInput?.digest ?? "");
      await onSave(
        {
          result: complete ? completionResult : result,
          measurement,
          digest,
          contentType,
          fileName: file?.name ?? draftInput?.fileName ?? "",
          file: original ? null : (draftInput?.file ?? null),
          originalByteLength: original?.byteLength ?? draftInput?.originalByteLength,
        },
        complete,
        original,
      );
    } catch (reason) {
      setError(
        reason instanceof DOMException
          ? storageMessage(reason)
          : reason instanceof Error
            ? reason.message
            : storageMessage(reason),
      );
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form
      className="field-evidence-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(true);
      }}
    >
      <div className="field-evidence-form__heading">
        <span>
          <ShieldCheck size={14} /> 当前可执行任务
        </span>
        <small className="mono">{task.schemaVersion ?? "schema-unversioned"}</small>
      </div>
      <strong>
        {task.sequence}. {task.title}
      </strong>
      <fieldset className={`field-evidence-form__fields ${styles.fields}`} disabled={submitting}>
        {Object.entries(properties).map(([name, rawProperty]) => {
          const property = recordValue(rawProperty);
          const label = typeof property.title === "string" ? property.title : name;
          const enumValues = Array.isArray(property.enum) ? property.enum : null;
          const constant = property.const;
          return (
            <label key={name}>
              <span>
                {label} {required.has(name) ? "*" : ""}
              </span>
              {constant !== undefined ? (
                <input value={asText(constant)} readOnly aria-readonly="true" />
              ) : enumValues ? (
                <select
                  value={asText(measurement[name])}
                  onChange={(event) => updateMeasurement(name, event.target.value, property)}
                  required={required.has(name)}
                >
                  <option value="">请选择</option>
                  {enumValues.map((value) => (
                    <option key={String(value)} value={String(value)}>
                      {String(value)}
                    </option>
                  ))}
                </select>
              ) : property.type === "boolean" ? (
                <select
                  value={asText(measurement[name])}
                  onChange={(event) => updateMeasurement(name, event.target.value, property)}
                  required={required.has(name)}
                >
                  <option value="">请选择</option>
                  <option value="true">是</option>
                  <option value="false">否</option>
                </select>
              ) : (
                <input
                  type={
                    property.type === "number" || property.type === "integer" ? "number" : "text"
                  }
                  step={
                    property.type === "integer" ? 1 : property.type === "number" ? "any" : undefined
                  }
                  min={typeof property.minimum === "number" ? property.minimum : undefined}
                  max={typeof property.maximum === "number" ? property.maximum : undefined}
                  value={asText(measurement[name])}
                  onChange={(event) => updateMeasurement(name, event.target.value, property)}
                  required={required.has(name)}
                />
              )}
              {typeof property.description === "string" ? (
                <small>{property.description}</small>
              ) : null}
            </label>
          );
        })}
        <label>
          <span>现场结论 *</span>
          <textarea
            rows={3}
            value={result}
            onChange={(event) => setResult(event.target.value)}
            placeholder="记录检查、测量和处置结论"
            required
          />
        </label>
        <label>
          <span>不可变现场证据 *</span>
          <input
            type="file"
            accept={FIELD_ARTIFACT_ACCEPT}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            required={!hasSavedOriginal}
          />
          <small>上传后由后端重新计算 SHA-256；最大 50 MiB。</small>
          {hasSavedOriginal && !file ? <small>本机原件 · {draftInput?.fileName}</small> : null}
        </label>
      </fieldset>
      {error || draft?.issue ? (
        <p className="field-evidence-form__error" role="alert">
          {error ?? draft?.issue?.message}
        </p>
      ) : null}
      {draft ? <p role="status">草稿已保存在此设备，同一账号可在重新打开工单后继续。</p> : null}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={submitting}>
          <ShieldCheck size={14} />
          {submitting ? "正在保存…" : online ? "上传证据并完成任务" : "保存并等待联网"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={submitting}
          onClick={() => void submit(false)}
        >
          保存草稿
        </Button>
        {onDiscard ? (
          <Button type="button" variant="secondary" disabled={submitting} onClick={onDiscard}>
            删除本机草稿
          </Button>
        ) : null}
      </div>
    </form>
  );
}
