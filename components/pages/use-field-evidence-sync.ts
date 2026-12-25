import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createIdempotencyKey, OpenVigilApiError } from "@/lib/api-client";
import { readFieldWorkOrder, sendFieldEvidence } from "@/lib/field-evidence-command";
import { createFieldReconnectPilot } from "@/lib/field-evidence-pilot";
import {
  changeFieldEvidence,
  compactFieldEvidenceConflict,
  loadFieldEvidence,
  type FieldEvidenceEntry,
  type FieldEvidenceInput,
  type FieldEvidenceKey,
} from "@/lib/field-evidence-store";
import type { WorkOrderTask } from "@/lib/types";
import { downloadFile, storageMessage } from "./field-evidence-support";

const FIELD_DRAFT_WAIT_HINT_MS = 2_000;

function subscribeConnection(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

export function useFieldEvidenceSync({
  subject,
  workOrderId,
  taskId,
  onRefresh,
}: {
  subject: string;
  workOrderId: string;
  taskId?: string;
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

  const active = entries?.find((entry) => entry.key[2] === taskId);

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

  return {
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
  };
}
