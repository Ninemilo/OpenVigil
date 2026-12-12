import {
  apiGet,
  apiPostCommand,
  auditedReadRetry,
  createIdempotencyKey,
  OpenVigilApiError,
} from "./api-client.ts";
import {
  changeFieldEvidence,
  hasFieldOriginal,
  readFieldOriginal,
  type FieldEvidenceEntry,
  type FieldEvidenceKey,
} from "./field-evidence-store.ts";
import type { WorkOrder } from "./types.ts";

const leaseDuration = 20_000;
const maxTimerDelay = 2_147_483_647;
// Allow the gateway's full 30-second backend deadline and time for the response body.
const fieldRequestTimeoutMs = 35_000;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function unresolved(message: string) {
  return new OpenVigilApiError(0, "FIELD_COMMAND_RESULT_UNKNOWN", message);
}

async function withFieldRequestDeadline<T>(
  signal: AbortSignal,
  timeout: OpenVigilApiError,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const deadline = new AbortController();
  const requestSignal = AbortSignal.any([signal, deadline.signal]);
  requestSignal.throwIfAborted();
  const timer = setTimeout(() => deadline.abort(timeout), fieldRequestTimeoutMs);
  try {
    return await request(requestSignal);
  } finally {
    clearTimeout(timer);
    requestSignal.throwIfAborted();
  }
}

function postFieldEvidenceCommand(
  path: string,
  body: unknown,
  key: string,
  signal: AbortSignal,
  subject: string,
  renewLease: () => Promise<void>,
  timeoutMessage: string,
) {
  return withFieldRequestDeadline(signal, unresolved(timeoutMessage), (requestSignal) =>
    apiPostCommand<unknown>(path, body, key, requestSignal, subject, renewLease),
  );
}

async function putFieldOriginal(
  url: string,
  file: Blob,
  contentType: string,
  expiresAt: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const remaining = expiresAt - Date.now();
  if (remaining <= 0) {
    throw unresolved("上传授权在权限核验期间已过期，请重新核验。");
  }
  const deadline = new AbortController();
  const uploadSignal = AbortSignal.any([signal, deadline.signal]);
  const timedOut = unresolved("上传授权已到期，尚未确认收到原件，请继续上传。");
  const timer = setTimeout(() => deadline.abort(timedOut), Math.min(remaining, maxTimerDelay));
  try {
    const upload = await fetch(url, {
      method: "PUT",
      headers: { "content-type": contentType },
      body: file,
      credentials: "omit",
      redirect: "error",
      signal: uploadSignal,
    });
    if (!upload.ok) throw unresolved(`原件上传未完成（HTTP ${upload.status}）。`);
    await upload.arrayBuffer();
    uploadSignal.throwIfAborted();
    if (expiresAt <= Date.now()) throw timedOut;
  } catch (error) {
    uploadSignal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readAuthorizedFieldWorkOrder(subject: string, orderId: string, signal: AbortSignal) {
  const session = await apiGet<{ subject: string; capabilities: string[] }>(
    "/api/backend/session",
    signal,
  );
  if (
    session.subject !== subject ||
    !Array.isArray(session.capabilities) ||
    !session.capabilities.includes("work_order.task.complete")
  ) {
    throw new OpenVigilApiError(
      403,
      "FIELD_SUBJECT_NOT_AUTHORIZED",
      "请使用原现场技术员账号核验权限。",
    );
  }
  const order = await apiGet<{
    work_order_id: string;
    status: string;
    tasks: { task_id: string; status: string; schema_version: string }[];
  }>(`/api/backend/work-orders/${encodeURIComponent(orderId)}`, signal);
  if (order.work_order_id !== orderId) {
    throw new OpenVigilApiError(404, "FIELD_ORDER_NOT_FOUND", "当前账号无权访问这张工单。");
  }
  return order;
}

export function readFieldWorkOrder(subject: string, orderId: string, signal: AbortSignal) {
  return withFieldRequestDeadline(
    signal,
    new OpenVigilApiError(0, "FIELD_SCOPE_READ_TIMEOUT", "工单权限核验超时，请重试。"),
    async (requestSignal) => {
      try {
        return await readAuthorizedFieldWorkOrder(subject, orderId, requestSignal);
      } catch (error) {
        if (!(error instanceof Error) || !auditedReadRetry.retry(0, error)) throw error;
        requestSignal.throwIfAborted();
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            requestSignal.removeEventListener("abort", finish);
            resolve();
          };
          const timer = setTimeout(finish, auditedReadRetry.retryDelay);
          requestSignal.addEventListener("abort", finish, { once: true });
        });
        requestSignal.throwIfAborted();
        return readAuthorizedFieldWorkOrder(subject, orderId, requestSignal);
      }
    },
  );
}

export function readFieldWorkOrderLedger(signal: AbortSignal) {
  return withFieldRequestDeadline(
    signal,
    new OpenVigilApiError(0, "FIELD_LEDGER_READ_TIMEOUT", "工单台账读取超时，请重试。"),
    (requestSignal) =>
      apiGet<{ readonly data: readonly WorkOrder[] }>("/api/work-orders", requestSignal),
  );
}

async function checkScope(entry: FieldEvidenceEntry, signal: AbortSignal) {
  const [subject, orderId, taskId] = entry.key;
  const order = await readFieldWorkOrder(subject, orderId, signal);
  const task = order.tasks.find((candidate) => candidate.task_id === taskId);
  if (!task) {
    throw new OpenVigilApiError(404, "FIELD_TASK_NOT_FOUND", "当前工单中无权访问这项任务。");
  }
  if (entry.command?.artifactUri) return;
  const executable = order.tasks.find((candidate) => candidate.status !== "completed");
  if (
    !["scheduled", "in_progress"].includes(order.status) ||
    executable?.task_id !== taskId ||
    task.schema_version !== entry.schemaVersion
  ) {
    throw new OpenVigilApiError(
      409,
      "FIELD_TASK_CHANGED",
      "任务状态、顺序或测量版本已变更，请核对草稿。",
    );
  }
}

export function fieldCompletionReceipt(value: unknown, entry: FieldEvidenceEntry) {
  const response = record(value);
  if (
    response.work_order_id === entry.key[1] &&
    response.task_id === entry.key[2] &&
    response.task_status === "completed"
  ) {
    if (response.already_completed === true) return { conflict: true } as const;
    const evidence = record(response.evidence);
    if (
      response.already_completed === false &&
      response.schema_version === entry.schemaVersion &&
      entry.input?.digest &&
      entry.command?.artifactUri &&
      evidence.artifact_uri === entry.command.artifactUri &&
      evidence.artifact_sha256 === entry.input.digest &&
      evidence.verified_by === entry.key[0]
    ) {
      return { digest: entry.input.digest };
    }
  }
  throw unresolved("完成回执与本次提交不匹配，请用原命令核验。");
}

export async function sendFieldEvidence(
  key: FieldEvidenceKey,
  cancel: AbortSignal,
  onUploaded?: (entry: FieldEvidenceEntry) => void,
  changeDraft = changeFieldEvidence,
) {
  const owner = crypto.randomUUID();
  const claim = await changeDraft(key, (current) => {
    if (
      current?.receipt ||
      !current?.command ||
      !hasFieldOriginal(current.input) ||
      (current.lease?.expiresAt ?? 0) > Date.now()
    ) {
      return undefined;
    }
    return { ...current, lease: { owner, expiresAt: Date.now() + leaseDuration } };
  });
  if (!claim?.command || !claim.input) return;

  const lostLease = new AbortController();
  const signal = AbortSignal.any([cancel, lostLease.signal]);
  let leaseExpiresAt = claim.lease?.expiresAt ?? 0;
  const update = async (op: (entry: FieldEvidenceEntry) => FieldEvidenceEntry) => {
    const entry = await changeDraft(key, (current) =>
      current?.lease?.owner === owner ? op(current) : undefined,
    );
    if (!entry) {
      const error = new DOMException("Draft lease lost", "AbortError");
      lostLease.abort(error);
      throw error;
    }
    return entry;
  };
  const renewLease = async () => {
    signal.throwIfAborted();
    const renewal = await update((current) => ({
      ...current,
      lease: { owner, expiresAt: Date.now() + leaseDuration },
    }));
    leaseExpiresAt = renewal.lease?.expiresAt ?? 0;
    if (leaseExpiresAt <= Date.now()) lostLease.abort();
    signal.throwIfAborted();
  };
  const keepLease = setInterval(() => {
    void renewLease().catch(() => lostLease.abort());
  }, leaseDuration / 3);
  const [subject, orderId, taskId] = key;
  const path = `/api/backend/work-orders/${encodeURIComponent(orderId)}/tasks/${encodeURIComponent(taskId)}`;
  const { input } = claim;
  let command = claim.command;
  try {
    signal.throwIfAborted();
    await checkScope(claim, signal);
    if (!command.artifactUri) {
      const requestGrant = async (key: string) => {
        await renewLease();
        return postFieldEvidenceCommand(
          `${path}/artifacts/presign`,
          {
            file_name: input.fileName,
            content_type: input.contentType,
            artifact_sha256: input.digest,
            expected_schema_version: claim.schemaVersion,
          },
          key,
          signal,
          subject,
          renewLease,
          "未收到上传授权，请用原命令继续上传。",
        );
      };
      let grant = record(await requestGrant(command.uploadKey));
      if (typeof grant.expires_at === "string" && Date.parse(grant.expires_at) <= Date.now()) {
        command = { ...command, uploadKey: createIdempotencyKey("field-upload") };
        await update((current) => ({ ...current, command }));
        grant = record(await requestGrant(command.uploadKey));
      }
      const contentType = record(grant.required_headers)["content-type"];
      const expiresAt = typeof grant.expires_at === "string" ? Date.parse(grant.expires_at) : NaN;
      if (
        grant.work_order_id !== orderId ||
        grant.task_id !== taskId ||
        grant.schema_version !== claim.schemaVersion ||
        typeof grant.artifact_uri !== "string" ||
        !grant.artifact_uri.startsWith("minio://") ||
        typeof grant.upload_url !== "string" ||
        !/^https?:\/\//.test(grant.upload_url) ||
        !(expiresAt > Date.now()) ||
        contentType !== input.contentType
      ) {
        throw unresolved("上传授权不完整或已过期，请重新核验。");
      }
      const file = await readFieldOriginal(key, input).catch(() => null);
      if (!file) throw unresolved("无法读取与本次提交匹配的本机原件，请重新核对草稿。");
      await renewLease();
      // Read the bytes and renew the lease before the final authorization of the signed PUT.
      await checkScope(claim, signal);
      if (leaseExpiresAt <= Date.now()) lostLease.abort();
      await putFieldOriginal(grant.upload_url, file, contentType, expiresAt, signal);
      command = { ...command, artifactUri: grant.artifact_uri };
      const uploaded = await update((current) => ({ ...current, command }));
      onUploaded?.(uploaded);
    }
    await renewLease();
    const response = await postFieldEvidenceCommand(
      `${path}/complete`,
      {
        artifact_uri: command.artifactUri,
        artifact_sha256: input.digest,
        result: input.result,
        measurement: input.measurement,
        expected_schema_version: claim.schemaVersion,
      },
      command.completeKey,
      signal,
      subject,
      renewLease,
      "未收到完成回执，请用原命令核验提交结果。",
    );
    const receipt = fieldCompletionReceipt(response, { ...claim, command });
    return await update((current) => ({
      key,
      schemaVersion: current.schemaVersion,
      revision: current.revision + 1,
      receipt,
      ...("conflict" in receipt ? { input: current.input, command: current.command } : {}),
    }));
  } catch (error) {
    if (signal.aborted) return;
    const status = error instanceof OpenVigilApiError ? error.status : 0;
    const blocked = status >= 400 && status < 500 && ![408, 429].includes(status);
    const message =
      status === 401
        ? "登录会话已失效，请使用原账号重新登录。"
        : status === 403 || status === 404
          ? "当前账号无权同步此任务，请核对登录身份或授权。"
          : error instanceof OpenVigilApiError
            ? error.message
            : "网络中断，证据已保存在此设备。";
    const editable =
      !command.artifactUri &&
      error instanceof OpenVigilApiError &&
      ["INVALID_TRANSITION", "INVALID_REQUEST"].includes(error.code);
    return await update((current) => ({
      ...current,
      command: editable ? undefined : current.command,
      issue: { message, blocked },
    }));
  } finally {
    clearInterval(keepLease);
    await changeDraft(key, (current) =>
      current?.lease?.owner === owner ? { ...current, lease: undefined } : undefined,
    );
  }
}
