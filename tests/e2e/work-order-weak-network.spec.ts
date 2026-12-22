import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { FieldEvidenceEntry } from "../../lib/field-evidence-store";
import type { WorkOrder } from "../../lib/types";

const subject = "user-field";
const schemaVersion = "site-measurement-1";
const taskId = "field-task-offline";
const orderId = "WO-OFFLINE-TEST";
const orderPath = `/api/backend/work-orders/${orderId}`;
const taskPath = `${orderPath}/tasks/${taskId}`;
const artifactPath = `minio://test/work-orders/${orderId}/tasks/${taskId}`;
const uri = `${artifactPath}/evidence.json`;
const recorded = Buffer.from('{"bearing_temperature":45}');
const digest = createHash("sha256").update(recorded).digest("hex");
const pendingEvidence = "separate pending original";
const pendingDigest = createHash("sha256").update(pendingEvidence).digest("hex");

type StoredFieldOriginal = { key: FieldEvidenceEntry["key"]; digest: string; bytes: ArrayBuffer };

function user(id: string) {
  return { "oai-authenticated-user-id": id, "oai-authenticated-user-email": `${id}@example.com` };
}

function readLocalFieldRows(page: Page, seedPending = false) {
  return page.evaluate(
    async ({ seed, order, peerOrder, pendingEvidence, pendingDigest }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("openvigil-field-evidence");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(new Error("Cannot inspect field drafts", { cause: request.error }));
      });
      try {
        if (database.version !== 2) throw new Error("Expected the field evidence v2 database");
        const { rows, originals } = await new Promise<{
          rows: FieldEvidenceEntry[];
          originals: StoredFieldOriginal[];
        }>((resolve, reject) => {
          const transaction = database.transaction(
            ["field-tasks", "field-task-originals"],
            seed ? "readwrite" : "readonly",
          );
          const store = transaction.objectStore("field-tasks");
          const originalStore = transaction.objectStore("field-task-originals");
          const read = store.getAll();
          const readOriginals = originalStore.getAll();
          read.onsuccess = () => {
            if (!seed) return;
            const conflict = (read.result as FieldEvidenceEntry[]).find(
              (entry) => entry.key[1] === order,
            );
            if (!conflict?.input || !conflict.command?.artifactUri) {
              transaction.abort();
              return;
            }
            const key: FieldEvidenceEntry["key"] = [conflict.key[0], peerOrder, conflict.key[2]];
            const bytes = new TextEncoder().encode(pendingEvidence).buffer;
            originalStore.put({ key, digest: pendingDigest, bytes });
            store.put({
              ...conflict,
              key,
              receipt: undefined,
              command: {
                uploadKey: "field-upload-unrelated-test",
                completeKey: "field-complete-unrelated-test",
                artifactUri: conflict.command.artifactUri.replace(order, peerOrder),
              },
              input: {
                ...conflict.input,
                file: null,
                originalByteLength: bytes.byteLength,
                digest: pendingDigest,
                fileName: "unrelated-pending.txt",
                contentType: "text/plain",
              },
            });
          };
          transaction.oncomplete = () =>
            resolve({
              rows: read.result as FieldEvidenceEntry[],
              originals: readOriginals.result as StoredFieldOriginal[],
            });
          transaction.onabort = () =>
            reject(transaction.error ?? new Error("Draft fixture aborted"));
        });
        const draftKeys = new Set(rows.map(({ key }) => JSON.stringify(key)));
        if (originals.some(({ key }) => !draftKeys.has(JSON.stringify(key)))) {
          throw new Error("Stored field original has no draft metadata");
        }
        const originalsByKey = new Map(
          originals.map((original) => [JSON.stringify(original.key), original]),
        );
        return await Promise.all(
          rows.map(async ({ input, ...entry }) => {
            const original = originalsByKey.get(JSON.stringify(entry.key));
            if (original && !(original.bytes instanceof ArrayBuffer)) {
              throw new Error("Stored field original is not an ArrayBuffer");
            }
            if (
              input &&
              ((input.originalByteLength ?? 0) > 0 || original) &&
              (input.file !== null ||
                !original ||
                original.bytes.byteLength !== input.originalByteLength ||
                original.digest !== input.digest)
            ) {
              throw new Error("Stored field original does not match its draft metadata");
            }
            if (original) {
              const hash = await crypto.subtle.digest("SHA-256", original.bytes);
              const actual = Array.from(new Uint8Array(hash), (byte) =>
                byte.toString(16).padStart(2, "0"),
              ).join("");
              if (actual !== original.digest)
                throw new Error("Stored field original digest changed");
            }
            return {
              ...entry,
              input: input && {
                ...input,
                file: original
                  ? new TextDecoder().decode(original.bytes)
                  : await input.file?.text(),
              },
              ...(original && {
                storedOriginal: { byteLength: original.bytes.byteLength, digest: original.digest },
              }),
            };
          }),
        );
      } finally {
        database.close();
      }
    },
    {
      seed: seedPending,
      order: orderId,
      peerOrder: `${orderId}-PENDING`,
      pendingEvidence,
      pendingDigest,
    },
  );
}

async function setup(
  context: BrowserContext,
  baseURL: string,
  {
    measurementRequired = true,
    capture = recorded,
    filename = "evidence.json",
    ledger = {} as { completionKey?: string },
  } = {},
) {
  const artifactUri = `${artifactPath}/${filename}`;
  const captureDigest = createHash("sha256").update(capture).digest("hex");
  const schema = {
    properties: { bearing_temperature: { type: "number", title: "轴承温度" } },
    required: measurementRequired ? ["bearing_temperature"] : [],
  };
  const task = {
    id: taskId,
    sequence: 1,
    title: "复测轴承温度",
    completed: false,
    completionNote: null,
    schemaVersion,
    measurementSchema: schema,
  };
  const timestamp = new Date().toISOString();
  const order: WorkOrder = {
    id: orderId,
    turbineId: "WT-023",
    issue: "弱网复测",
    description: "现场复测",
    priority: "high",
    status: "scheduled",
    assignedTeam: "现场班组",
    createdByAgentId: null,
    relatedMissionId: null,
    decisionId: null,
    plannedStart: timestamp,
    deadline: timestamp,
    estimatedDurationHours: 1,
    riskLevel: "medium",
    tasks: [task],
    ppeRequirements: [],
    requiredTools: [],
    spareParts: [],
    safetyProcedures: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const state = {
    loseResponse: false,
    loseNextResponse: false,
    scopeRevoked: false,
    rejectNextLedgerRead: false,
    rejectNextScopeRead: false,
    ledgerReads: [] as { status: number; at: number }[],
    scopeReads: [] as { status: number; at: number }[],
    presignCount: 0,
    presignKeys: [] as string[],
    uploads: [] as Buffer[],
    writes: [] as { key: string; body: Record<string, unknown> }[],
    presignGate: undefined as Promise<void> | undefined,
    presignExpiry: undefined as ((key: string) => string) | undefined,
    completeGate: undefined as Promise<void> | undefined,
  };
  await context.route("**/api/work-orders", (route) => {
    expect(route.request().method()).toBe("GET");
    if (state.rejectNextLedgerRead) {
      state.rejectNextLedgerRead = false;
      state.ledgerReads.push({ status: 503, at: performance.now() });
      return route.fulfill({
        status: 503,
        headers: { "Retry-After": "1" },
        json: {
          error: { code: "READ_AUDIT_UNAVAILABLE", message: "Read audit admission timed out" },
        },
      });
    }
    state.ledgerReads.push({ status: 200, at: performance.now() });
    return route.fulfill({
      json: {
        data: [
          {
            ...order,
            status: ledger.completionKey ? "completed" : "scheduled",
            tasks: [{ ...task, completed: Boolean(ledger.completionKey) }],
          },
        ],
      },
    });
  });
  await context.route(`**${orderPath}`, (route) => {
    if (state.scopeRevoked) {
      return route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } });
    }
    if (state.rejectNextScopeRead) {
      state.rejectNextScopeRead = false;
      state.scopeReads.push({ status: 503, at: performance.now() });
      return route.fulfill({
        status: 503,
        headers: { "Retry-After": "1" },
        json: { error: { code: "READ_AUDIT_BACKPRESSURE" } },
      });
    }
    state.scopeReads.push({ status: 200, at: performance.now() });
    return route.fulfill({
      json: {
        work_order_id: orderId,
        status: ledger.completionKey ? "completed" : "scheduled",
        tasks: [
          {
            task_id: taskId,
            status: ledger.completionKey ? "completed" : "pending",
            schema_version: schemaVersion,
          },
        ],
      },
    });
  });
  await context.route(`**${taskPath}/artifacts/presign`, async (route) => {
    const key = route.request().headers()["idempotency-key"];
    state.presignCount++;
    state.presignKeys.push(key);
    expect(route.request().headers()["x-windops-expected-subject"]).toBe(subject);
    expect(route.request().postDataJSON()).toMatchObject({
      file_name: filename,
      artifact_sha256: captureDigest,
      expected_schema_version: schemaVersion,
    });
    const json = {
      work_order_id: orderId,
      task_id: taskId,
      schema_version: schemaVersion,
      expires_at: state.presignExpiry?.(key) ?? new Date(Date.now() + 600_000).toISOString(),
      upload_url: `${baseURL}/test-field-evidence-upload`,
      artifact_uri: artifactUri,
      required_headers: { "content-type": "application/json" },
    };
    await state.presignGate;
    return route.fulfill({ json });
  });
  await context.route("**/test-field-evidence-upload", (route) => {
    const uploaded = route.request().postDataBuffer();
    if (uploaded) state.uploads.push(uploaded);
    return route.fulfill({ status: 200 });
  });
  await context.route(`**${taskPath}/complete`, async (route) => {
    const request = route.request();
    expect(request.headers()["x-windops-expected-subject"]).toBe(subject);
    const key = request.headers()["idempotency-key"];
    state.writes.push({ key, body: request.postDataJSON() });
    await state.completeGate;
    ledger.completionKey ??= key;
    const conflict = ledger.completionKey !== key;
    if (state.loseResponse || state.loseNextResponse) {
      state.loseNextResponse = false;
      return route.fulfill({
        status: 503,
        json: { error: { code: "BACKEND_TIMEOUT", message: "等待后端响应超时" } },
      });
    }
    await route.fulfill({
      json: {
        work_order_id: orderId,
        task_id: taskId,
        schema_version: schemaVersion,
        task_status: "completed",
        already_completed: conflict,
        ...(conflict
          ? {}
          : {
              evidence: {
                artifact_uri: artifactUri,
                artifact_sha256: captureDigest,
                verified_by: subject,
              },
            }),
      },
    });
  });
  return state;
}

function setFieldVisibility(page: Page, state: DocumentVisibilityState) {
  return page.evaluate((visibility) => {
    Object.defineProperties(document, {
      visibilityState: { configurable: true, value: visibility },
      hidden: { configurable: true, value: visibility === "hidden" },
    });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  }, state);
}

function setFieldConnectivity(page: Page, connected: boolean) {
  return page.evaluate((online) => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, connected);
}

async function queueOfflineFieldEvidence(page: Page) {
  const form = page.locator("form.field-evidence-form");
  await expect(form).toBeVisible();
  await setFieldConnectivity(page, false);
  await form.getByLabel("轴承温度", { exact: false }).fill("45");
  await form.getByLabel("现场结论", { exact: false }).fill("恢复可见后继续复测");
  await form
    .locator('input[type="file"]')
    .setInputFiles({ name: "evidence.json", mimeType: "application/json", buffer: recorded });
  await form.getByRole("button", { name: "保存并等待联网" }).click();
  await expect(page.getByText(/复测轴承温度 · 待上传/)).toBeVisible();
  const [queued] = await readLocalFieldRows(page);
  return queued;
}

test("recovers both audited reads and replays a lost receipt without a second upload", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    const url = `/work-orders?workOrder=${orderId}`;
    await page.goto(url);
    const form = page
      .locator(".field-evidence-form")
      .filter({ has: page.locator('input[type="file"]') });
    await expect(form).toBeVisible();
    await context.setOffline(true);
    await form.getByLabel("轴承温度", { exact: false }).fill("45");
    await form.getByLabel("现场结论", { exact: false }).fill("现场复测记录已保存");
    await form
      .locator('input[type="file"]')
      .setInputFiles({ name: "evidence.json", mimeType: "application/json", buffer: recorded });
    await form.getByRole("button", { name: "保存草稿" }).click();
    await expect(form.getByText("本机原件 · evidence.json")).toBeVisible();
    expect(state.presignCount).toBe(0);

    await page.close();
    await context.setOffline(false);
    const restored = await context.newPage();
    await restored.goto(url);
    const restoredForm = restored.locator("form.field-evidence-form");
    await expect(restoredForm.getByLabel("轴承温度", { exact: false })).toHaveValue("45");
    await expect(restoredForm.getByLabel("现场结论", { exact: false })).toHaveValue(
      "现场复测记录已保存",
    );
    await expect(restored.getByText("本机原件 · evidence.json")).toBeVisible();
    state.loseResponse = true;
    await restored.getByRole("button", { name: "上传证据并完成任务" }).click();
    await expect(restored.getByText("等待后端响应超时", { exact: true })).toBeVisible();
    await expect(restored.getByText(/复测轴承温度 · 待确认/)).toBeVisible();

    state.loseResponse = false;
    const beforeReload = state.ledgerReads.length;
    const beforeScopeRead = state.scopeReads.length;
    state.rejectNextLedgerRead = true;
    state.rejectNextScopeRead = true;
    await restored.reload();
    await expect
      .poll(() =>
        state.ledgerReads.slice(beforeReload, beforeReload + 2).map(({ status }) => status),
      )
      .toEqual([503, 200]);
    const [rejected, retried] = state.ledgerReads.slice(beforeReload, beforeReload + 2);
    expect(retried.at - rejected.at).toBeGreaterThanOrEqual(950);
    await expect
      .poll(() =>
        state.scopeReads.slice(beforeScopeRead, beforeScopeRead + 2).map(({ status }) => status),
      )
      .toEqual([503, 200]);
    const [scopeRejected, scopeRetried] = state.scopeReads.slice(
      beforeScopeRead,
      beforeScopeRead + 2,
    );
    expect(scopeRetried.at - scopeRejected.at).toBeGreaterThanOrEqual(950);
    await expect(restored.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.uploads).toEqual([recorded]);
    expect(state.presignCount).toBe(1);
    expect(state.writes).toHaveLength(2);
    expect(state.writes[0]).toEqual(state.writes[1]);
    expect(state.writes[0].body).toMatchObject({
      artifact_sha256: digest,
      expected_schema_version: schemaVersion,
      measurement: { bearing_temperature: 45 },
    });
    await restored.setExtraHTTPHeaders(user("user-manager"));
    await restored.reload();
    await expect(restored.getByRole("dialog", { name: `${orderId} 工单详情` })).toBeVisible();
    await expect(restored.getByText("已收到权威证据回执")).toHaveCount(0);
    expect(state.writes).toHaveLength(2);
  } finally {
    await context.close();
  }
});

test("one tab sends a queued task while the other tab observes the same pending operation", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const gate = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    state.completeGate = gate.promise;
    const first = await context.newPage();
    const url = `/work-orders?workOrder=${orderId}`;
    await first.goto(url);
    const form = first.locator("form.field-evidence-form");
    await form.getByLabel("轴承温度", { exact: false }).fill("45");
    await form.getByLabel("现场结论", { exact: false }).fill("同账号多标签核验");
    await form
      .locator('input[type="file"]')
      .setInputFiles({ name: "evidence.json", mimeType: "application/json", buffer: recorded });
    await first.getByRole("button", { name: "上传证据并完成任务" }).click();
    await expect.poll(() => state.writes.length).toBe(1);

    const second = await context.newPage();
    await second.goto(url);
    const verify = second.getByRole("button", { name: "核验提交回执" });
    await expect(verify).toBeEnabled();
    await verify.click();
    await expect(verify).toBeEnabled();
    expect(state.writes).toHaveLength(1);
    expect(state.presignCount).toBe(1);
    gate.resolve();
    await expect(first.getByText("已收到权威证据回执")).toBeVisible();
    await second.reload();
    await expect(second.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.writes).toHaveLength(1);
  } finally {
    gate.resolve();
    await context.close();
  }
});

test("a separate browser reviews and releases its losing original without resending", async ({
  browser,
  baseURL,
}) => {
  const options = { baseURL, extraHTTPHeaders: user(subject) };
  const firstContext = await browser.newContext(options);
  const secondContext = await browser.newContext(options);
  const gate = Promise.withResolvers<void>();
  try {
    const ledger: { completionKey?: string } = {};
    const alternative = Buffer.from('{"bearing_temperature":52}');
    const loserFilename = "onsite-alternative.json";
    const loserNotes = "第二设备测量记录核对";
    const [winner, loser] = await Promise.all([
      setup(firstContext, baseURL!, { ledger }),
      setup(secondContext, baseURL!, { ledger, capture: alternative, filename: loserFilename }),
    ]);
    loser.completeGate = gate.promise;
    const [first, second] = await Promise.all([firstContext.newPage(), secondContext.newPage()]);
    const url = `/work-orders?workOrder=${orderId}`;
    const prepare = async (
      page: typeof first,
      value: string,
      notes: string,
      filename: string,
      bytes: Buffer,
    ) => {
      await page.goto(url);
      const form = page.locator("form.field-evidence-form");
      await form.getByLabel("轴承温度", { exact: false }).fill(value);
      await form.getByLabel("现场结论", { exact: false }).fill(notes);
      await form.locator('input[type="file"]').setInputFiles({
        name: filename,
        mimeType: "application/json",
        buffer: bytes,
      });
      return form.getByRole("button", { name: "上传证据并完成任务" });
    };
    const [firstSubmit, secondSubmit] = await Promise.all([
      prepare(first, "45", "第一设备完成现场复测", "evidence.json", recorded),
      prepare(second, "52", loserNotes, loserFilename, alternative),
    ]);
    await secondSubmit.click();
    await expect.poll(() => loser.writes.length).toBe(1);
    await firstSubmit.click();
    await expect(first.getByText("已收到权威证据回执")).toBeVisible();
    gate.resolve();

    const conflict = second.getByText("任务已完成，请核对提交归属。", { exact: false });
    await expect(conflict).toBeVisible();
    await expect(second.getByText("已收到权威证据回执")).toHaveCount(0);
    await expect(second.getByRole("button", { name: "核验提交回执" })).toHaveCount(0);
    await expect(secondSubmit).toHaveCount(0);
    await expect(first.getByText("核对本机记录", { exact: true })).toHaveCount(0);
    expect(ledger.completionKey).toBe(winner.writes[0].key);
    expect(loser.writes[0].key).not.toBe(winner.writes[0].key);
    expect(loser.writes[0].body).toMatchObject({
      artifact_sha256: createHash("sha256").update(alternative).digest("hex"),
      measurement: { bearing_temperature: 52 },
      result: loserNotes,
    });

    await second.reload();
    await expect(conflict).toBeVisible();
    const review = second.locator("details").filter({ hasText: "核对本机记录" });
    await review.getByText("核对本机记录", { exact: true }).press("Enter");
    await expect(review.getByText("轴承温度", { exact: true })).toBeVisible();
    await expect(review.getByText("52", { exact: true })).toBeVisible();
    await expect(review.getByText(loserNotes)).toBeVisible();
    const downloadOriginal = review.getByRole("link", { name: "下载本机原件" });
    await expect(downloadOriginal).toHaveAttribute("href", /^blob:/);
    const [download] = await Promise.all([
      second.waitForEvent("download"),
      downloadOriginal.click(),
    ]);
    expect(download.suggestedFilename()).toBe(loserFilename);
    expect(await readFile((await download.path())!)).toEqual(alternative);

    await readLocalFieldRows(second, true);
    const savedRows = await readLocalFieldRows(second);
    const savedConflict = savedRows.find((row) => row.key[1] === orderId);
    const untouchedPending = savedRows.find((row) => row.key[1] === `${orderId}-PENDING`);
    expect(savedConflict?.input?.file).toBe(alternative.toString());
    expect(savedConflict?.storedOriginal).toEqual({
      byteLength: alternative.length,
      digest: createHash("sha256").update(alternative).digest("hex"),
    });
    expect(untouchedPending?.input?.file).toBe(pendingEvidence);
    expect(untouchedPending?.storedOriginal).toEqual({
      byteLength: Buffer.byteLength(pendingEvidence),
      digest: pendingDigest,
    });
    expect(untouchedPending?.command).toBeDefined();
    const cleanup = review.getByRole("button", { name: "清理本机副本" });
    const confirmCleanup = async (accept: boolean) => {
      const confirmation = second.waitForEvent("dialog");
      const click = cleanup.click();
      const dialog = await confirmation;
      if (accept) await dialog.accept();
      else await dialog.dismiss();
      await click;
      expect(dialog.message()).toContain("清理本机原件、测量值和现场结论");
    };
    await confirmCleanup(false);
    await expect(review.getByText(loserNotes)).toBeVisible();
    expect(await readLocalFieldRows(second)).toEqual(savedRows);

    await second.setExtraHTTPHeaders(user("user-manager"));
    await second.reload();
    await expect(second.getByRole("dialog", { name: `${orderId} 工单详情` })).toBeVisible();
    await expect(second.getByText("核对本机记录", { exact: true })).toHaveCount(0);
    expect(await readLocalFieldRows(second)).toEqual(savedRows);

    await second.setExtraHTTPHeaders(user(subject));
    await second.reload();
    await expect(conflict).toBeVisible();
    await review.getByText("核对本机记录", { exact: true }).click();
    await secondContext.setOffline(true);
    await confirmCleanup(true);
    await expect(review).toHaveCount(0);
    await expect(conflict).toBeVisible();
    const compactedRows = await readLocalFieldRows(second);
    const compactedConflict = compactedRows.find((row) => row.key[1] === orderId);
    expect(compactedConflict?.storedOriginal).toBeUndefined();
    expect(compactedConflict).toEqual({
      key: savedConflict?.key,
      schemaVersion,
      revision: (savedConflict?.revision ?? 0) + 1,
      receipt: { conflict: true },
      input: undefined,
    });
    expect(compactedRows.find((row) => row.key[1] === `${orderId}-PENDING`)).toEqual(
      untouchedPending,
    );

    const scopeCheck = second.waitForResponse(
      (response) => new URL(response.url()).pathname === orderPath,
    );
    await secondContext.setOffline(false);
    await scopeCheck;
    await second.reload();
    await expect(conflict).toBeVisible();
    await expect(review).toHaveCount(0);
    await first.reload();
    await expect(first.getByText("已收到权威证据回执")).toBeVisible();
    expect(ledger.completionKey).toBe(winner.writes[0].key);
    expect(winner.writes).toHaveLength(1);
    expect(winner.uploads).toEqual([recorded]);
    expect(loser.uploads).toEqual([alternative]);
    expect(loser.presignCount).toBe(1);
    expect(loser.writes).toHaveLength(1);
  } finally {
    gate.resolve();
    await Promise.all([firstContext.close(), secondContext.close()]);
  }
});

test("reconnect leaves the original queued when access is revoked while presigning", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const gate = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    state.presignGate = gate.promise;
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const form = page.locator("form.field-evidence-form");
    await expect(form).toBeVisible();
    await context.setOffline(true);
    await form.getByLabel("轴承温度", { exact: false }).fill("45");
    await form.getByLabel("现场结论", { exact: false }).fill("同账号恢复权限后继续复测");
    await form.locator('input[type="file"]').setInputFiles({
      name: "evidence.json",
      mimeType: "application/json",
      buffer: recorded,
    });
    await form.getByRole("button", { name: "保存并等待联网" }).click();
    await expect(page.getByText(/复测轴承温度 · 待上传/)).toBeVisible();
    expect(state.presignCount).toBe(0);

    await context.setOffline(false);
    await expect.poll(() => state.presignCount).toBe(1);
    state.scopeRevoked = true;
    gate.resolve();
    await expect(page.getByText("当前账号无权同步此任务，请核对登录身份或授权。")).toBeVisible();
    expect(state.uploads).toHaveLength(0);
    expect(state.writes).toHaveLength(0);
    const [queued] = await readLocalFieldRows(page);
    expect(queued.command).toMatchObject({ artifactUri: null, uploadKey: state.presignKeys[0] });
    expect(queued.input).toMatchObject({
      file: recorded.toString(),
      digest,
      measurement: { bearing_temperature: 45 },
    });

    state.scopeRevoked = false;
    await page.getByRole("button", { name: "继续上传" }).click();
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignKeys).toEqual([queued.command?.uploadKey, queued.command?.uploadKey]);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0].key).toBe(queued.command?.completeKey);
  } finally {
    gate.resolve();
    await context.close();
  }
});

test("rechecks task access after the local original becomes ready for upload", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);

    await page.exposeFunction("revokeScopeDuringOriginalRead", () => {
      state.scopeRevoked = true;
    });
    await page.evaluate(() => {
      const original = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, "get")!;
      const get = original.value as IDBObjectStore["get"];
      const success = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess")!;
      IDBObjectStore.prototype.get = function (this: IDBObjectStore, key) {
        const request = get.call(this, key);
        if (this.name !== "field-task-originals") return request;
        Object.defineProperty(IDBObjectStore.prototype, "get", original);
        Object.defineProperty(request, "onsuccess", {
          configurable: true,
          set(callback: IDBRequest["onsuccess"]) {
            success.set!.call(request, (event: Event) => {
              const revoke = Reflect.get(
                window,
                "revokeScopeDuringOriginalRead",
              ) as () => Promise<void>;
              void revoke().then(() => {
                callback?.call(request, event);
              });
            });
          },
        });
        return request;
      };
    });

    await setFieldConnectivity(page, true);
    const denied = page.getByText("当前账号无权同步此任务，请核对登录身份或授权。");
    const completed = page.getByText("已收到权威证据回执");
    await expect(denied.or(completed)).toBeVisible();
    expect(state.scopeRevoked).toBe(true);
    expect(state.uploads).toHaveLength(0);
    expect(state.writes).toHaveLength(0);
    await expect(denied).toBeVisible();
    const [preserved] = await readLocalFieldRows(page);
    expect(preserved.command).toEqual(queued.command);
    expect(preserved.input).toEqual(queued.input);

    state.scopeRevoked = false;
    await page.getByRole("button", { name: "继续上传" }).click();
    await expect(completed).toBeVisible();
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes.map((write) => write.key)).toEqual([queued.command?.completeKey]);
    expect(state.presignKeys).toEqual([queued.command?.uploadKey, queued.command?.uploadKey]);
  } finally {
    await context.close();
  }
});

test("a stalled authority read releases foreground recovery and submits the queued original", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const readStarted = Promise.withResolvers<void>();
  const releaseRead = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);
    await page.clock.install();
    await page.route(
      `**${orderPath}`,
      async (route) => {
        readStarted.resolve();
        await releaseRead.promise;
        await route.abort().catch(() => undefined);
      },
      { times: 1 },
    );

    await setFieldConnectivity(page, true);
    await readStarted.promise;
    expect(state.presignCount).toBe(0);
    expect((await readLocalFieldRows(page))[0]).toMatchObject({
      command: queued.command,
      input: { file: recorded.toString(), digest },
    });

    await page.clock.fastForward(35_001);
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignKeys).toEqual([queued.command?.uploadKey]);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes.map(({ key }) => key)).toEqual([queued.command?.completeKey]);
  } finally {
    releaseRead.resolve();
    await context.close();
  }
});

test("a stalled ledger body can be retried without repeating the verified completion", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);
    await page.clock.install();
    await page.evaluate(
      ({ completionPath }) => {
        const fetchNormally = window.fetch.bind(window);
        let receivedCompletion = false;
        let stalled = false;
        window.fetch = async (input, options) => {
          const address = input instanceof Request ? input.url : String(input);
          const path = new URL(address, window.location.href).pathname;
          if (path === "/api/work-orders" && receivedCompletion && !stalled) {
            stalled = true;
            document.documentElement.dataset.testLedgerBody = "reading";
            const signal = options?.signal;
            return new Response(
              new ReadableStream({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode('{"data":'));
                  signal?.addEventListener(
                    "abort",
                    () => {
                      document.documentElement.dataset.testLedgerBody = "aborted";
                      controller.error(signal.reason);
                    },
                    { once: true },
                  );
                },
              }),
              { headers: { "content-type": "application/json" } },
            );
          }
          const response = await fetchNormally(input, options);
          if (path === completionPath && response.ok) receivedCompletion = true;
          return response;
        };
      },
      { completionPath: `${taskPath}/complete` },
    );

    await setFieldConnectivity(page, true);
    const dialog = page.getByRole("dialog", { name: `${orderId} 工单详情` });
    await expect(dialog.getByText("已收到权威证据回执")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-test-ledger-body", "reading");
    await expect(dialog.locator(".record-count")).toHaveText("0 / 1");

    const scopeReadsBeforeReconnect = state.scopeReads.length;
    await setFieldConnectivity(page, false);
    await setFieldConnectivity(page, true);
    await expect.poll(() => state.scopeReads.length).toBeGreaterThan(scopeReadsBeforeReconnect);
    await expect(page.locator("html")).toHaveAttribute("data-test-ledger-body", "reading");

    await page.clock.fastForward(35_001);
    await expect(page.locator("html")).toHaveAttribute("data-test-ledger-body", "aborted");
    await expect(dialog.getByText(/工单台账刷新失败/)).toBeVisible();
    const ledgerReadsBeforeRetry = state.ledgerReads.length;
    await dialog.getByRole("button", { name: "重试刷新工单台账" }).click();
    await expect(dialog.locator(".record-count")).toHaveText("1 / 1");
    await expect(dialog.getByText(/工单台账刷新失败/)).toHaveCount(0);
    await expect(dialog.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.ledgerReads).toHaveLength(ledgerReadsBeforeRetry + 1);
    expect((await readLocalFieldRows(page))[0].receipt).toEqual({ digest });
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes.map(({ key }) => key)).toEqual([queued.command?.completeKey]);
  } finally {
    await context.close();
  }
});

test("a stalled original upload expires and the same evidence can be submitted again", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const release = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    let initialGrant: { key: string; expiresAt: string } | undefined;
    state.presignExpiry = (key) => {
      initialGrant ??= { key, expiresAt: new Date(Date.now() + 5_000).toISOString() };
      return key === initialGrant.key
        ? initialGrant.expiresAt
        : new Date(Date.now() + 600_000).toISOString();
    };
    let pausedOriginal: Buffer | null = null;
    await context.route(
      "**/test-field-evidence-upload",
      async (route) => {
        pausedOriginal = route.request().postDataBuffer();
        await release.promise;
        await route.abort("timedout").catch(() => {});
      },
      { times: 1 },
    );
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const form = page.locator("form.field-evidence-form");
    await expect(form).toBeVisible();
    await form.getByLabel("轴承温度", { exact: false }).fill("45");
    await form.getByLabel("现场结论", { exact: false }).fill("上传到期后按原件继续提交");
    await form.locator('input[type="file"]').setInputFiles({
      name: "evidence.json",
      mimeType: "application/json",
      buffer: recorded,
    });
    await form.getByRole("button", { name: "上传证据并完成任务" }).click();
    await expect.poll(() => pausedOriginal).toEqual(recorded);
    const [sending] = await readLocalFieldRows(page);
    await expect(page.getByText(/上传授权已到期，尚未确认收到原件/)).toBeVisible({
      timeout: 10_000,
    });

    expect(state.writes).toHaveLength(0);
    expect(state.presignKeys).toEqual([sending.command?.uploadKey]);
    const [queued] = await readLocalFieldRows(page);
    expect(queued.lease).toBeUndefined();
    expect(queued.command).toEqual(sending.command);
    expect(queued.input).toMatchObject({
      file: recorded.toString(),
      digest,
      measurement: { bearing_temperature: 45 },
    });
    expect(queued.receipt).toBeUndefined();

    await page.getByRole("button", { name: "继续上传" }).click();
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignKeys).toHaveLength(3);
    expect(state.presignKeys.slice(0, 2)).toEqual([
      queued.command?.uploadKey,
      queued.command?.uploadKey,
    ]);
    expect(state.presignKeys[2]).not.toBe(queued.command?.uploadKey);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0].key).toBe(queued.command?.completeKey);
  } finally {
    release.resolve();
    await context.close();
  }
});

async function seedVersionOneFieldEvidence(
  legacy: Page,
  notes: string,
  command?: FieldEvidenceEntry["command"],
) {
  const key: FieldEvidenceEntry["key"] = [subject, orderId, taskId];
  await legacy.goto("/signin-with-chatgpt");
  await legacy.evaluate(
    async ({ key, schemaVersion, notes, original, digest, command }) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("openvigil-field-evidence", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("field-tasks", { keyPath: "key" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(new Error("Cannot open the v1 draft fixture", { cause: request.error }));
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction("field-tasks", "readwrite");
        const entry: FieldEvidenceEntry = {
          key,
          schemaVersion,
          revision: 1,
          input: {
            measurement: { bearing_temperature: 45 },
            result: notes,
            file: new Blob([original], { type: "application/json" }),
            fileName: "evidence.json",
            contentType: "application/json",
            digest,
          },
          ...(command && { command }),
        };
        transaction.objectStore("field-tasks").put(entry);
        transaction.oncomplete = () => resolve();
        transaction.onabort = () =>
          reject(new Error("Cannot write the v1 draft fixture", { cause: transaction.error }));
      });
      // Keep the v1 connection open until the simulated older tab closes.
      Object.defineProperty(window, "legacyFieldDatabase", { value: database });
      database.onversionchange = () => {
        document.documentElement.dataset.fieldUpgrade = "requested";
      };
    },
    { key, schemaVersion, notes, original: recorded.toString(), digest, command },
  );
}

test("recovers a version-one field draft when an older tab releases its database", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const legacy = await context.newPage();
    const key = [subject, orderId, taskId];
    const notes = "升级前保存的现场复测";
    const filename = "evidence.json";
    await seedVersionOneFieldEvidence(legacy, notes);

    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const form = page.locator("form.field-evidence-form");
    await expect(legacy.locator("html")).toHaveAttribute("data-field-upgrade", "requested");
    await expect(page.getByRole("alert")).toHaveText(
      "另一标签页仍在使用旧版本机草稿。关闭该标签页后，将自动继续读取。",
    );
    await expect(form).toHaveCount(0);
    expect(state.presignCount).toBe(0);
    expect(state.writes).toHaveLength(0);

    const drawer = page.getByRole("dialog", { name: `${orderId} 工单详情` });
    await drawer.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await page.getByRole("button", { name: "打开工单", exact: true }).click();
    await expect(drawer.getByRole("alert")).toHaveText(
      "本机草稿读取时间较长。若旧标签页仍打开，请关闭后等待自动恢复。",
    );
    expect(state.presignCount).toBe(0);
    expect(state.writes).toHaveLength(0);

    await legacy.close();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(form.getByText(`本机原件 · ${filename}`)).toBeVisible();
    await expect(form.getByLabel("轴承温度", { exact: false })).toHaveValue("45");
    await expect(form.getByLabel("现场结论", { exact: false })).toHaveValue(notes);
    const [restored] = await readLocalFieldRows(page);
    expect(restored).toMatchObject({
      key,
      schemaVersion,
      revision: 1,
      input: {
        file: recorded.toString(),
        fileName: filename,
        contentType: "application/json",
        result: notes,
        measurement: { bearing_temperature: 45 },
        digest,
      },
    });
    expect(restored.input?.originalByteLength).toBeUndefined();
    expect(restored.storedOriginal).toBeUndefined();
    expect(state.presignCount).toBe(0);
    expect(state.writes).toHaveLength(0);

    await form.getByRole("button", { name: "上传证据并完成任务" }).click();
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0].body).toMatchObject({
      artifact_sha256: digest,
      expected_schema_version: schemaVersion,
      result: notes,
      measurement: { bearing_temperature: 45 },
    });
  } finally {
    await context.close();
  }
});

for (const { title, uploaded } of [
  {
    title: "replays a version-one queued completion with its original key and uploaded object",
    uploaded: true,
  },
  {
    title: "uploads a version-one queued draft with its original upload and completion keys",
    uploaded: false,
  },
]) {
  test(title, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
    const release = Promise.withResolvers<void>();
    try {
      const state = await setup(context, baseURL!);
      state.completeGate = release.promise;
      const legacy = await context.newPage();
      const notes = "升级前保存的待提交记录";
      const command = {
        uploadKey: "field-upload-v1-persisted",
        completeKey: "field-complete-v1-persisted",
        artifactUri: uploaded ? uri : null,
      };
      await seedVersionOneFieldEvidence(legacy, notes, command);

      const page = await context.newPage();
      await page.goto(`/work-orders?workOrder=${orderId}`);
      await expect(legacy.locator("html")).toHaveAttribute("data-field-upgrade", "requested");
      expect(state.writes).toEqual([]);
      await legacy.close();

      await expect.poll(() => state.writes.length).toBe(1);
      const [restored] = await readLocalFieldRows(page);
      expect(restored).toMatchObject({
        key: [subject, orderId, taskId],
        schemaVersion,
        command: { ...command, artifactUri: uri },
        input: { file: recorded.toString(), digest, originalByteLength: recorded.length },
        storedOriginal: { byteLength: recorded.length, digest },
      });
      expect(state.writes).toEqual([
        {
          key: command.completeKey,
          body: {
            artifact_uri: uri,
            artifact_sha256: digest,
            expected_schema_version: schemaVersion,
            result: notes,
            measurement: { bearing_temperature: 45 },
          },
        },
      ]);

      release.resolve();
      await expect(page.getByText("已收到权威证据回执")).toBeVisible();
      expect(state.presignKeys).toEqual(uploaded ? [] : [command.uploadKey]);
      expect(state.uploads).toEqual(uploaded ? [] : [recorded]);
      expect(state.writes).toHaveLength(1);
      expect((await readLocalFieldRows(page))[0].receipt).toEqual({ digest });
    } finally {
      release.resolve();
      await context.close();
    }
  });
}

test("a quota refusal leaves the previously saved evidence intact", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const form = page.locator("form.field-evidence-form");
    const notes = form.getByLabel("现场结论", { exact: false });
    const file = form.locator('input[type="file"]');
    const save = form.getByRole("button", { name: "保存草稿" });
    await form.getByLabel("轴承温度", { exact: false }).fill("45");
    await notes.fill("先前已保存的现场结论");
    await file.setInputFiles({
      name: "evidence.json",
      mimeType: "application/json",
      buffer: recorded,
    });
    await save.click();
    await expect(form.getByText("本机原件 · evidence.json")).toBeVisible();
    const beforeQuota = await readLocalFieldRows(page);

    // Refuse the metadata write after the replacement original is queued in the transaction.
    await page.evaluate(() => {
      const originalPut = Reflect.get(IDBObjectStore.prototype, "put") as IDBObjectStore["put"];
      let originalQueued = false;
      IDBObjectStore.prototype.put = function (
        this: IDBObjectStore,
        ...args: Parameters<IDBObjectStore["put"]>
      ) {
        if (this.name !== "field-tasks") {
          const request = originalPut.apply(this, args);
          if (this.name === "field-task-originals") originalQueued = true;
          return request;
        }
        IDBObjectStore.prototype.put = originalPut;
        document.documentElement.setAttribute(
          "data-test-field-original-queued",
          String(originalQueued),
        );
        throw new DOMException("Synthetic IndexedDB quota refusal", "QuotaExceededError");
      };
    });
    await notes.fill("配额拒绝的新结论");
    await file.setInputFiles({
      name: "large.json",
      mimeType: "application/json",
      buffer: Buffer.alloc(256 * 1024, 0x61),
    });
    await save.click();
    await expect(form.getByRole("alert")).toHaveText("设备存储空间不足。此前保存的草稿仍可恢复。");
    await expect(page.locator("html")).toHaveAttribute("data-test-field-original-queued", "true");
    expect(state.presignCount).toBe(0);
    expect(await readLocalFieldRows(page)).toEqual(beforeQuota);

    await page.reload();
    await expect(notes).toHaveValue("先前已保存的现场结论");
    await expect(form.getByText("本机原件 · evidence.json")).toBeVisible();
    await form.getByRole("button", { name: "上传证据并完成任务" }).click();
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.uploads).toEqual([recorded]);
  } finally {
    await context.close();
  }
});

test("checks completion text code points and measurements before sending while allowing a partial draft", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!, { measurementRequired: false });
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const form = page.locator("form.field-evidence-form");
    const measure = form.getByLabel("轴承温度", { exact: false });
    const notes = form.getByLabel("现场结论", { exact: false });
    const complete = form.getByRole("button", { name: "上传证据并完成任务" });
    await measure.fill("45");
    await form
      .locator('input[type="file"]')
      .setInputFiles({ name: "evidence.json", mimeType: "application/json", buffer: recorded });

    for (const invalid of [" 😀😀 ", "😀".repeat(4001)]) {
      await notes.fill(invalid);
      await complete.click();
      await expect(form.getByRole("alert")).toHaveText("现场结论须包含 3 至 4,000 个字符。");
    }
    await notes.fill("现场测量待填");
    await measure.clear();
    await complete.click();
    await expect(form.getByRole("alert")).toHaveText("请至少填写一项测量值。");
    await form.getByRole("button", { name: "保存草稿" }).click();
    await expect(form.getByText("本机原件 · evidence.json")).toBeVisible();
    expect(state.presignCount).toBe(0);
    expect(state.uploads).toHaveLength(0);
    expect(state.writes).toHaveLength(0);

    await page.reload();
    await expect(notes).toHaveValue("现场测量待填");
    await expect(measure).toHaveValue("");
    const valid = "😀".repeat(4000);
    await notes.fill(` ${valid} `);
    await measure.fill("45");
    await complete.click();
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignCount).toBe(1);
    expect(state.writes[0].body.result).toBe(valid);
  } finally {
    await context.close();
  }
});

test("an online event during an in-flight failure replays once and exports only pilot statistics", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const gate = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    state.completeGate = gate.promise;
    state.loseNextResponse = true;
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const form = page.locator("form.field-evidence-form");
    await form.getByLabel("轴承温度", { exact: false }).fill("45");
    await form.getByLabel("现场结论", { exact: false }).fill("现场证据只进入受控工单");
    await form
      .locator('input[type="file"]')
      .setInputFiles({ name: "evidence.json", mimeType: "application/json", buffer: recorded });
    await form.getByRole("button", { name: "上传证据并完成任务" }).click();
    await expect.poll(() => state.writes.length).toBe(1);

    // A browser connectivity notification can arrive while the old request is still live.
    await page.evaluate(() => {
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("online"));
    });
    gate.resolve();
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.writes).toHaveLength(2);
    expect(state.writes[0]).toEqual(state.writes[1]);
    expect(state.presignCount).toBe(1);
    expect(state.uploads).toEqual([recorded]);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "导出本次弱网统计" }).click(),
    ]);
    const contents = await readFile((await download.path())!, "utf8");
    const report = JSON.parse(contents);
    expect(report).toMatchObject({
      schema: "openvigil-field-reconnect.v1",
      observation: "single-drawer-foreground-online-recovery",
      attempts: 1,
      inProgress: 0,
      observedAttempts: 1,
      verifiedPerObservedAttempt: 1,
      outcomes: { verified: 1, blocked: 0, conflict: 0, pending: 0, storage_error: 0, censored: 0 },
      verifiedLatency: {
        sampleCount: 1,
        p50UpperBoundMs: expect.any(Number),
        p95UpperBoundMs: expect.any(Number),
      },
    });
    for (const privateValue of [
      subject,
      orderId,
      taskId,
      uri,
      digest,
      "evidence.json",
      "现场证据只进入受控工单",
      state.writes[0].key,
    ]) {
      expect(contents).not.toContain(privateValue);
    }
  } finally {
    gate.resolve();
    await context.close();
  }
});

test("a hidden reconnect waits for a visible drawer and contributes no foreground sample", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    const reportButton = page.getByRole("button", { name: "导出本次弱网统计" });

    await setFieldVisibility(page, "hidden");
    const hiddenRecoveryStarts = await page.evaluate(() => {
      const original = Object.getOwnPropertyDescriptor(IDBFactory.prototype, "open")!;
      const open = original.value as IDBFactory["open"];
      let starts = 0;
      // Queue recovery opens this database synchronously inside the online handler.
      IDBFactory.prototype.open = function (this: IDBFactory, name, version) {
        if (name === "openvigil-field-evidence") starts++;
        return open.call(this, name, version);
      };
      try {
        Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
        window.dispatchEvent(new Event("online"));
        return starts;
      } finally {
        Object.defineProperty(IDBFactory.prototype, "open", original);
      }
    });
    expect(hiddenRecoveryStarts).toBe(0);
    expect(state.presignKeys).toEqual([]);
    expect(state.uploads).toEqual([]);
    expect(state.writes).toEqual([]);
    await expect(reportButton).toHaveCount(0);

    await setFieldVisibility(page, "visible");
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    const presign = requests.indexOf(`${taskPath}/artifacts/presign`);
    expect(presign).toBeGreaterThanOrEqual(2);
    expect(requests.slice(0, presign)).toEqual(
      expect.arrayContaining(["/api/backend/session", orderPath]),
    );
    expect(state.presignKeys).toEqual([queued.command?.uploadKey]);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes).toMatchObject([
      {
        key: queued.command?.completeKey,
        body: {
          artifact_uri: uri,
          artifact_sha256: digest,
          measurement: { bearing_temperature: 45 },
        },
      },
    ]);
    await expect(reportButton).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("counts a foreground reconnect that arrives during visibility recovery", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);
    await setFieldVisibility(page, "hidden");

    const visibilityRecoveryStartedOffline = await page.evaluate(() => {
      const original = Object.getOwnPropertyDescriptor(IDBFactory.prototype, "open")!;
      const open = original.value as IDBFactory["open"];
      let startedOffline = false;
      IDBFactory.prototype.open = function (this: IDBFactory, name, version) {
        if (name === "openvigil-field-evidence") startedOffline ||= !navigator.onLine;
        return open.call(this, name, version);
      };
      try {
        Object.defineProperties(document, {
          visibilityState: { configurable: true, value: "visible" },
          hidden: { configurable: true, value: false },
        });
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
        Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
        window.dispatchEvent(new Event("online"));
        return startedOffline;
      } finally {
        Object.defineProperty(IDBFactory.prototype, "open", original);
      }
    });
    expect(visibilityRecoveryStartedOffline).toBe(true);
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignKeys).toEqual([queued.command?.uploadKey]);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes).toMatchObject([
      {
        key: queued.command?.completeKey,
        body: {
          artifact_uri: uri,
          artifact_sha256: digest,
          measurement: { bearing_temperature: 45 },
        },
      },
    ]);

    const reportButton = page.getByRole("button", { name: "导出本次弱网统计" });
    await expect(reportButton).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), reportButton.click()]);
    const report = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(report).toMatchObject({
      attempts: 1,
      inProgress: 0,
      observedAttempts: 1,
      verifiedPerObservedAttempt: 1,
      outcomes: { verified: 1, censored: 0 },
      verifiedLatency: { sampleCount: 1 },
    });
  } finally {
    await context.close();
  }
});

test("hiding during reconnect authorization censors the foreground attempt", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const readStarted = Promise.withResolvers<void>();
  const releaseRead = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);
    await page.route(
      `**${orderPath}`,
      async (route) => {
        readStarted.resolve();
        await releaseRead.promise;
        await route.abort().catch(() => undefined);
      },
      { times: 1 },
    );

    await setFieldConnectivity(page, true);
    await readStarted.promise;
    await setFieldVisibility(page, "hidden");
    releaseRead.resolve();
    expect(state.presignKeys).toEqual([]);
    expect(state.uploads).toEqual([]);
    expect(state.writes).toEqual([]);

    await setFieldVisibility(page, "visible");
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignKeys).toEqual([queued.command?.uploadKey]);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes.map(({ key }) => key)).toEqual([queued.command?.completeKey]);

    const reportButton = page.getByRole("button", { name: "导出本次弱网统计" });
    await expect(reportButton).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), reportButton.click()]);
    const report = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(report).toMatchObject({
      attempts: 1,
      inProgress: 0,
      observedAttempts: 0,
      verifiedPerObservedAttempt: null,
      outcomes: { verified: 0, blocked: 0, censored: 1 },
      verifiedLatency: { sampleCount: 0, p50UpperBoundMs: null, p95UpperBoundMs: null },
    });
  } finally {
    releaseRead.resolve();
    await context.close();
  }
});

test("hiding during a foreground recovery stops the grant and censors the attempt", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: user(subject) });
  const firstGrant = Promise.withResolvers<void>();
  try {
    const state = await setup(context, baseURL!);
    state.presignGate = firstGrant.promise;
    const page = await context.newPage();
    await page.goto(`/work-orders?workOrder=${orderId}`);
    const queued = await queueOfflineFieldEvidence(page);

    await setFieldConnectivity(page, true);
    await expect.poll(() => state.presignKeys).toEqual([queued.command?.uploadKey]);
    await setFieldVisibility(page, "hidden");
    await expect.poll(async () => (await readLocalFieldRows(page))[0]?.lease).toBeUndefined();
    firstGrant.resolve();
    expect(state.uploads).toEqual([]);
    expect(state.writes).toEqual([]);
    const [held] = await readLocalFieldRows(page);
    expect(held.command).toEqual(queued.command);
    expect(held.input?.file).toBe(recorded.toString());
    expect(held.receipt).toBeUndefined();

    await setFieldVisibility(page, "visible");
    await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    expect(state.presignKeys).toEqual([queued.command?.uploadKey, queued.command?.uploadKey]);
    expect(state.uploads).toEqual([recorded]);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0].key).toBe(queued.command?.completeKey);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "导出本次弱网统计" }).click(),
    ]);
    const report = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(report).toMatchObject({
      attempts: 1,
      inProgress: 0,
      observedAttempts: 0,
      verifiedPerObservedAttempt: null,
      outcomes: { verified: 0, censored: 1 },
      verifiedLatency: { sampleCount: 0, p50UpperBoundMs: null, p95UpperBoundMs: null },
    });
  } finally {
    firstGrant.resolve();
    await context.close();
  }
});
