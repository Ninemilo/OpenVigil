import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type Request,
  type TestInfo,
} from "@playwright/test";

if (process.env.WINDOPS_BUSINESS_E2E !== "1" || process.env.WINDOPS_E2E_REAL_BACKEND !== "1") {
  throw new Error("Use the isolated business E2E runner; fixture success is not accepted here");
}
const identity = (subject: string) => ({
  "oai-authenticated-user-id": subject,
  "oai-authenticated-user-email": `${subject}@example.com`,
});
const manager = identity("business-manager");
const approver = identity("business-approver");
const field = identity("business-field");
const restricted = identity("business-restricted");
const ingestUrl = `${process.env.WINDOPS_E2E_BACKEND_ORIGIN}/api/v1/scada/ingest`;
const ingestHeaders = { Authorization: `Bearer ${process.env.WINDOPS_BUSINESS_E2E_INGEST_KEY}` };

type Measurements = Record<string, string | number>;
type EvidenceTask = {
  task_id: string;
  measurement_schema: { properties: Record<string, { title?: string; enum?: unknown[] }> };
};
type EvidenceIdentity = { artifact_uri: string; artifact_sha256: string };
type EvidenceSubmission = EvidenceIdentity & { measurement: Measurements };
type EvidenceReceipt = { already_completed: boolean; evidence?: EvidenceIdentity };

async function fillFieldEvidence(
  form: Locator,
  task: EvidenceTask,
  measurement: Measurements,
  description: string,
  fileName: string,
  contents: object,
) {
  for (const [name, value] of Object.entries(measurement)) {
    const property = task.measurement_schema.properties[name];
    const control = form.getByLabel(property.title ?? name, { exact: false });
    if (Array.isArray(property.enum)) await control.selectOption(String(value));
    else await control.fill(String(value));
  }
  await form.getByLabel("现场结论", { exact: false }).fill(description);
  await form.locator('input[type="file"]').setInputFiles({
    name: fileName,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(contents)),
  });
}

async function submitFieldEvidence(page: Page, form: Locator, taskId: string) {
  const completion = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/tasks/${taskId}/complete`) &&
      response.request().method() === "POST",
  );
  const upload = page.waitForEvent("requestfinished", {
    predicate: (request) =>
      request.method() === "PUT" && new URL(request.url()).pathname.includes(`/tasks/${taskId}/`),
  });
  await form.getByRole("button", { name: "上传证据并完成任务" }).click();
  const [response, uploaded] = await Promise.all([completion, upload]);
  expect((await uploaded.response())?.status()).toBe(200);
  return response;
}

async function competeWithDistinctEvidence(
  page: Page,
  form: Locator,
  browser: Browser,
  task: EvidenceTask,
  primaryContents: object,
  testInfo: TestInfo,
) {
  const rivalDevice = await browser.newContext({ extraHTTPHeaders: field });
  const completionPath = `**/tasks/${task.task_id}/complete`;
  let primaryArrived!: () => void;
  let rivalArrived!: () => void;
  const primaryReady = new Promise<void>((resolve) => (primaryArrived = resolve));
  const rivalReady = new Promise<void>((resolve) => (rivalArrived = resolve));
  try {
    const rival = await rivalDevice.newPage();
    await rival.goto(page.url());
    const rivalForm = rival.locator(".field-evidence-form");
    const measurement = { vibration_rms_mm_s: 3.6, bpfo_band_energy_pct: 5.2 };
    const rivalContents = { fixture: "business-e2e", device: "rival", task: 2, measurement };
    await fillFieldEvidence(
      rivalForm,
      task,
      measurement,
      "Independent second-device vibration measurement",
      "evidence-rival.json",
      rivalContents,
    );

    await page.route(completionPath, async (route) => {
      primaryArrived();
      await rivalReady;
      await route.continue();
    });
    await rival.route(completionPath, async (route) => {
      rivalArrived();
      await primaryReady;
      await route.continue();
    });
    const responses = await Promise.all([
      submitFieldEvidence(page, form, task.task_id),
      submitFieldEvidence(rival, rivalForm, task.task_id),
    ]);
    for (const response of responses) expect(response.status()).toBe(200);
    const receipts = await Promise.all(
      responses.map(async (response) => (await response.json()) as EvidenceReceipt),
    );
    expect(receipts.map((receipt) => receipt.already_completed).sort()).toEqual([false, true]);
    const requests = responses.map((response) => response.request());
    const submitted = requests.map((request) => request.postDataJSON() as EvidenceSubmission);
    expect(requests[0].headers()["idempotency-key"]).not.toBe(
      requests[1].headers()["idempotency-key"],
    );
    expect(submitted[0].artifact_uri).not.toBe(submitted[1].artifact_uri);
    expect(submitted[0].artifact_sha256).not.toBe(submitted[1].artifact_sha256);
    expect(submitted[0].measurement).not.toEqual(submitted[1].measurement);
    const winner = receipts[0].already_completed ? 1 : 0;
    const loser = 1 - winner;
    expect(receipts[winner].evidence).toMatchObject({
      artifact_uri: submitted[winner].artifact_uri,
      artifact_sha256: submitted[winner].artifact_sha256,
    });
    expect(receipts[loser].evidence).toBeUndefined();

    const losingPage = loser === 0 ? page : rival;
    await losingPage.getByText("核对本机记录", { exact: true }).click();
    const downloadOriginal = losingPage.getByRole("link", { name: "下载本机原件" });
    await expect(downloadOriginal).toHaveAttribute("href", /^blob:/);
    const [download] = await Promise.all([
      losingPage.waitForEvent("download"),
      downloadOriginal.click(),
    ]);
    expect(download.suggestedFilename()).toBe(
      loser === 0 ? "evidence-1.json" : "evidence-rival.json",
    );
    const local = await readFile((await download.path())!);
    expect(local).toEqual(
      Buffer.from(JSON.stringify(loser === 0 ? primaryContents : rivalContents)),
    );
    const retainedSha256 = createHash("sha256").update(local).digest("hex");
    expect(retainedSha256).toBe(submitted[loser].artifact_sha256);
    losingPage.once("dialog", (dialog) => dialog.accept());
    await losingPage.getByRole("button", { name: "清理本机副本", exact: true }).click();
    const localCopy = losingPage.getByText("核对本机记录", { exact: true });
    await expect(localCopy).toHaveCount(0);
    await losingPage.reload();
    await expect(
      losingPage.getByText("任务已完成，请核对提交归属。", { exact: true }),
    ).toBeVisible();
    await expect(localCopy).toHaveCount(0);
    const receiptPath = process.env.WINDOPS_E2E_FIELD_COMPETITION_RECEIPT;
    if (!receiptPath) throw new Error("Field competition receipt destination is required");
    await writeFile(
      receiptPath,
      JSON.stringify({
        schema: "openvigil.field-competition-e2e.v1",
        task_id: task.task_id,
        winning_sha256: submitted[winner].artifact_sha256,
        retained_local_sha256: retainedSha256,
      }),
      { flag: "wx" },
    );
    await testInfo.attach("distinct-field-competition", {
      contentType: "application/json",
      path: receiptPath,
    });
    return responses[0];
  } finally {
    primaryArrived();
    rivalArrived();
    await page.unroute(completionPath);
    await rivalDevice.close();
  }
}

test("real asynchronous diagnosis, browser approval and MinIO evidence close one governed workflow", async ({
  page,
  request,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const sourcePath = process.env.WINDOPS_E2E_WT023_SOURCE;
  if (!sourcePath) throw new Error("The maintenance runner must freeze the WT-023 source packet");
  type TelemetryBatch = {
    source_id: string;
    samples: { observed_at: string }[];
  };
  const { normal, anomaly } = JSON.parse(await readFile(sourcePath, "utf8")) as {
    normal: TelemetryBatch;
    anomaly: TelemetryBatch;
  };
  expect(normal.samples).toHaveLength(3);
  expect(anomaly.samples).toHaveLength(3);
  const observed = normal.samples[0].observed_at;
  const normalResponse = await request.post(ingestUrl, {
    headers: ingestHeaders,
    data: normal,
  });
  expect(normalResponse.status()).toBe(202);
  expect((await normalResponse.json()).accepted).toBe(3);
  const ingest = await request.post(ingestUrl, {
    headers: ingestHeaders,
    data: anomaly,
  });
  expect(ingest.status()).toBe(202);
  const ingested = await ingest.json();
  const missionId = String(ingested.results[0].mission_id);
  const alarmId = String(ingested.results[0].alarm_id);
  expect(missionId).toMatch(/^MISSION-/);
  expect(ingested.accepted).toBe(3);
  expect(new Set(ingested.results.map((row: { alarm_id: string }) => row.alarm_id)).size).toBe(3);
  expect(
    ingested.results.every((row: { mission_id: string }) => row.mission_id === missionId),
  ).toBe(true);
  const duplicateIngest = await request.post(ingestUrl, {
    headers: ingestHeaders,
    data: anomaly,
  });
  expect(duplicateIngest.status()).toBe(202);
  const duplicates = await duplicateIngest.json();
  expect(duplicates.duplicates).toBe(3);
  expect(
    duplicates.results.map((row: { alarm_id: string; mission_id: string }) => [
      row.alarm_id,
      row.mission_id,
    ]),
  ).toEqual(
    ingested.results.map((row: { alarm_id: string; mission_id: string }) => [
      row.alarm_id,
      row.mission_id,
    ]),
  );

  const groupList = await request.get("/api/backend/alarms?view=groups", { headers: manager });
  expect(groupList.status()).toBe(200);
  const grouped = await groupList.json();
  expect(grouped.group_count).toBe(1);
  expect(grouped.raw_member_count).toBe(3);
  expect(grouped.groups[0].primary_alarm_id).toBe(alarmId);
  const groupPath = `/api/backend/alarms/${alarmId}?view=group&group_mode=grouped`;
  const invisibleGroup = await request.get(groupPath, { headers: restricted });
  expect(invisibleGroup.status()).toBe(404);
  const share = new URLSearchParams({
    view: "groups",
    alarm: alarmId,
    turbineId: "WT-023",
    start: observed,
    end: new Date().toISOString(),
  });
  await page.setExtraHTTPHeaders(manager);
  await page.goto(`/alarms?${share}`);
  await expect(page.getByText("本页 1 组 · 3 条原始告警")).toBeVisible();
  const groupDetail = page.getByRole("region", { name: "聚合事件详情" });
  await expect(groupDetail.getByRole("button", { name: alarmId, exact: true })).toBeVisible();
  await expect(page.getByText("E2E-ANOMALY-MEMBER-2", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "应用筛选", exact: true }).click();
  const appliedShare = new URL(page.url()).searchParams;
  expect(appliedShare.get("start")).toBe(share.get("start"));
  expect(appliedShare.get("end")).toBe(share.get("end"));
  await expect(page.getByText("本页 1 组 · 3 条原始告警")).toBeVisible();
  const missionPath = `/api/backend/missions/${missionId}`;
  await expect
    .poll(
      async () =>
        String((await (await request.get(missionPath, { headers: manager })).json()).status),
      { timeout: 60_000 },
    )
    .toBe("under_review");
  const mission = await (await request.get(missionPath, { headers: manager })).json();
  expect(mission.work_order_id).toBeNull();
  expect(mission.executions).toHaveLength(7);
  const unauthenticated = await request.get(missionPath);
  expect(unauthenticated.status()).toBe(401);
  const hidden = await request.get(missionPath, { headers: restricted });
  expect([403, 404]).toContain(hidden.status());
  expect(await hidden.text()).not.toContain('"turbine_id"');
  const hiddenList = await request.get("/api/backend/missions", { headers: restricted });
  expect(hiddenList.status()).toBe(200);
  expect((await hiddenList.json()).missions).toHaveLength(0);
  const approvalPayload = {
    action: "approve",
    expected_revision: mission.revision,
    selected_alternative_id: mission.decision.recommended_alternative_id,
    reason: "E2E engineering review",
  };
  const forbidden = await request.post(`${missionPath}/approvals`, {
    headers: { ...field, "Idempotency-Key": "business-forbidden-approval" },
    data: approvalPayload,
  });
  expect(forbidden.status()).toBe(403);
  const wrongScope = await request.post(`${missionPath}/approvals`, {
    headers: { ...restricted, "Idempotency-Key": "business-wrong-scope-approval" },
    data: approvalPayload,
  });
  expect([403, 404]).toContain(wrongScope.status());
  const stale = await request.post(`${missionPath}/approvals`, {
    headers: { ...approver, "Idempotency-Key": "business-stale-approval" },
    data: { ...approvalPayload, expected_revision: mission.revision - 1 },
  });
  expect(stale.status()).toBe(409);

  await page.setExtraHTTPHeaders(approver);
  const detailRoute = `**${missionPath}`;
  await page.route(detailRoute, (route) => route.abort("internetdisconnected"));
  await page.goto(`/missions/${missionId}`);
  await expect(page.getByRole("button", { name: "重试" })).toBeVisible({ timeout: 15_000 });
  await page.unroute(detailRoute);
  await page.getByRole("button", { name: "重试" }).click();
  await expect(page.getByRole("button", { name: "批准推荐方案" })).toBeVisible();
  await page.getByLabel("审批原因").fill("E2E engineering review with actual persisted evidence");
  const approvalResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith(`${missionPath}/approvals`) && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "批准推荐方案" }).dblclick();
  const approved = await approvalResponse;
  expect(approved.status()).toBe(200);
  const approvalBody = await approved.json();
  const workOrderId = String(approvalBody.work_order_id);
  expect(workOrderId).toMatch(/^WO-/);
  const original = approved.request();
  const replay = await request.post(`${missionPath}/approvals`, {
    headers: { ...approver, "Idempotency-Key": original.headers()["idempotency-key"] },
    data: original.postDataJSON(),
  });
  expect(replay.status()).toBe(200);
  expect(replay.headers()["idempotency-replayed"]).toBe("true");
  expect((await replay.json()).work_order_id).toBe(workOrderId);
  const approvedMission = await (await request.get(missionPath, { headers: manager })).json();
  expect(approvedMission.approvals).toHaveLength(1);
  expect(approvedMission.approvals[0].approver).toBe("business-approver");

  const workOrderPath = `/api/backend/work-orders/${workOrderId}`;
  const workOrder = await (await request.get(workOrderPath, { headers: field })).json();
  expect(workOrder.tasks).toHaveLength(5);
  await page.setExtraHTTPHeaders(field);
  await page.goto(`/work-orders?workOrder=${encodeURIComponent(workOrderId)}`);
  const measurements: Measurements[] = [
    { lubrication_condition: "acceptable", water_content_ppm: 120 },
    { vibration_rms_mm_s: 3.8, bpfo_band_energy_pct: 4.2 },
    { bearing_temperature_c: 68.4 },
    { defect_severity: "minor", spall_area_mm2: 1.2 },
    { photo_count: 5, main_bearing_health_score: 78, turbine_health_score: 82 },
  ];
  const failedUploads: string[] = [];
  page.on("requestfailed", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname.startsWith("/windops-field-evidence/")
    ) {
      failedUploads.push(request.failure()?.errorText ?? "unknown upload failure");
    }
  });
  let lastRequest: { url: string; body: unknown; key: string } | undefined;
  for (let index = 0; index < 5; index++) {
    const form = page.locator(".field-evidence-form");
    await expect(form).toBeVisible();
    const task = workOrder.tasks[index];
    if (index === 0) await page.context().setOffline(true);
    const contents = { fixture: "business-e2e", task: index + 1, measurement: measurements[index] };
    await fillFieldEvidence(
      form,
      task,
      measurements[index],
      `Actual uploaded synthetic field evidence for task ${index + 1}`,
      `evidence-${index}.json`,
      contents,
    );
    const completionPath = `**/tasks/${task.task_id}/complete`;
    let lostKey: string | undefined;
    let lostBody: object | undefined;
    if (index === 0) {
      await form.getByRole("button", { name: "保存草稿" }).click();
      await expect(form.getByText("本机原件 · evidence-0.json")).toBeVisible();
      await page.context().setOffline(false);
      await page.reload();
      await expect(form.getByText("本机原件 · evidence-0.json")).toBeVisible();
    }
    if (index === 0 || index === 2) {
      await page.route(completionPath, async (route) => {
        if (!lostKey) {
          const persisted = await route.fetch();
          expect(persisted.status()).toBe(200);
          expect((await persisted.json()).already_completed).toBe(false);
          lostKey = route.request().headers()["idempotency-key"];
          lostBody = route.request().postDataJSON();
          if (index === 2) {
            await page.evaluate(() => {
              window.dispatchEvent(new Event("online"));
              window.dispatchEvent(new Event("online"));
            });
          }
        } else if (index === 2) {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 503,
          json: { error: { code: "BACKEND_TIMEOUT", message: "现场连接中断，回执未收到" } },
        });
      });
    }
    const awaitCompletion = (status?: number) =>
      page.waitForResponse(
        (response) =>
          response.url().endsWith(`/tasks/${task.task_id}/complete`) &&
          response.request().method() === "POST" &&
          (status === undefined || response.status() === status),
      );
    const ledgerReads: Request[] = [];
    const observeLedgerRead = (request: Request) => {
      if (request.method() === "GET" && new URL(request.url()).pathname === "/api/work-orders") {
        ledgerReads.push(request);
      }
    };
    const resumedResponse = index === 2 ? awaitCompletion(200) : undefined;
    if (resumedResponse) page.on("request", observeLedgerRead);
    const initial =
      index === 1
        ? await competeWithDistinctEvidence(page, form, browser, task, contents, testInfo)
        : await submitFieldEvidence(page, form, task.task_id);
    let completed = initial;
    if (index === 0) {
      expect(initial.status()).toBe(503);
      await expect(page.getByRole("button", { name: "核验提交回执" })).toBeEnabled();
      expect(lostKey).toBeTruthy();
      await page.unroute(completionPath);
      const recovered = awaitCompletion();
      await page.reload();
      completed = await recovered;
      expect(completed.headers()["idempotency-replayed"]).toBe("true");
      expect(completed.request().headers()["idempotency-key"]).toBe(lostKey);
      expect(completed.request().postDataJSON()).toEqual(lostBody);
      await expect(page.getByText("已收到权威证据回执")).toBeVisible();
    } else if (resumedResponse) {
      expect(initial.status()).toBe(503);
      completed = await resumedResponse;
      // Keep the task-specific route until page teardown so Chromium interception stays
      // enabled while the replay receipt triggers the concurrent ledger read.
      expect(lostKey).toBeTruthy();
      expect(completed.headers()["idempotency-replayed"]).toBe("true");
      expect(completed.request().headers()["idempotency-key"]).toBe(lostKey);
      expect(completed.request().postDataJSON()).toEqual(lostBody);
      try {
        // Allow two 5s ledger requests, the read-audit retry delay, and rendering.
        await expect(form).toContainText(`${index + 2}.`, { timeout: 15_000 });
      } catch (error) {
        await testInfo.attach("field-ledger-refresh", {
          body: JSON.stringify(
            ledgerReads.map((request) => {
              const elapsedMs = request.timing().responseEnd;
              return {
                status: request.existingResponse()?.status() ?? null,
                elapsedMs: elapsedMs < 0 ? null : Math.round(elapsedMs),
                transportFailed: request.failure() !== null,
              };
            }),
          ),
          contentType: "application/json",
        });
        throw error;
      } finally {
        page.off("request", observeLedgerRead);
      }
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "导出本次弱网统计" }).click(),
      ]);
      const contents = await readFile((await download.path())!, "utf8");
      const report = JSON.parse(contents);
      expect(report).toMatchObject({
        schema: "openvigil-field-reconnect.v1",
        attempts: 1,
        inProgress: 0,
        observedAttempts: 1,
        outcomes: { verified: 1 },
        verifiedLatency: { sampleCount: 1 },
      });
      for (const value of [workOrderId, task.task_id, "business-field", lostKey!]) {
        expect(contents).not.toContain(value);
      }
      const pilotPath = testInfo.outputPath("reconnect-pilot.json");
      await writeFile(pilotPath, contents, "utf8");
      await testInfo.attach("reconnect-pilot", {
        contentType: "application/json",
        path: pilotPath,
      });
    }
    expect(completed.status()).toBe(200);
    const result = await completed.json();
    if (!result.already_completed) {
      expect(result.workflow_finalized).toBe(index === 4);
      expect(result.work_order_id).toBe(workOrderId);
      expect(result.task_id).toBe(task.task_id);
      expect(result.schema_version).toBe(task.schema_version);
      expect(result.evidence.verified_by).toBe("business-field");
    }
    lastRequest = {
      url: `${workOrderPath}/tasks/${task.task_id}/complete`,
      body: completed.request().postDataJSON(),
      key: completed.request().headers()["idempotency-key"],
    };
    if (index < 4) await expect(form).toContainText(`${index + 2}.`);
  }
  expect(failedUploads).toEqual([]);
  await expect(page.getByText("证据已验证 · 工单已闭环")).toBeVisible();
  expect(lastRequest).toBeDefined();
  const completionReplay = await request.post(lastRequest!.url, {
    headers: { ...field, "Idempotency-Key": lastRequest!.key },
    data: lastRequest!.body,
  });
  expect(completionReplay.status()).toBe(200);
  expect(completionReplay.headers()["idempotency-replayed"]).toBe("true");
  const finalOrder = await (await request.get(workOrderPath, { headers: manager })).json();
  const finalMission = await (await request.get(missionPath, { headers: manager })).json();
  const finalAlarm = await (
    await request.get(`/api/backend/alarms/${alarmId}`, { headers: manager })
  ).json();
  const health = await (
    await request.get("/api/backend/turbines/WT-023/health", { headers: manager })
  ).json();
  const cases = await (
    await request.get(`/api/backend/knowledge/cases?mission_id=${missionId}`, { headers: manager })
  ).json();
  expect(finalOrder.status).toBe("completed");
  expect(finalOrder.tasks.every((task: { status: string }) => task.status === "completed")).toBe(
    true,
  );
  expect(finalMission.status).toBe("completed");
  expect(finalAlarm.status).toBe("resolved");
  const closedGroupResponse = await request.get(groupPath, { headers: manager });
  expect(closedGroupResponse.status()).toBe(200);
  const closedGroup = await closedGroupResponse.json();
  expect(closedGroup.close_reason).toBe("primary_resolved");
  expect(closedGroup.members).toHaveLength(3);
  expect(health.health_score).toBe(82);
  expect(cases.count).toBe(1);
  await testInfo.attach("persisted-closure", {
    contentType: "application/json",
    body: JSON.stringify({
      missionId,
      workOrderId,
      alarmId,
      approvalCount: finalMission.approvals.length,
      completedTasks: finalOrder.tasks.length,
      healthScore: health.health_score,
      knowledgeCases: cases.count,
    }),
  });
});
