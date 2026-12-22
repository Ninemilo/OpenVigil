import { expect, test } from "@playwright/test";

const alarmId = "ALARM-AUDIT-RECOVERY";
const sourceId = "AUDIT-RECOVERY-OBSERVATION";
const observedAt = "2026-11-24T09:10:00Z";
const group = {
  group_id: "alarm-group-audit-recovery-fixture",
  turbine_id: "WT-E2E-001",
  primary_alarm_id: alarmId,
  primary_alarm_revision: 1,
  primary_alarm_status: "open",
  assigned_to: null,
  mission_id: "MISSION-AUDIT-RECOVERY",
  mission_status: "detected",
  title: "Audit recovery test alarm",
  rule_version: "fixture-v1",
  first_observed_at: observedAt,
  last_observed_at: observedAt,
  closed_at: null,
  close_reason: null,
  closure_source_event_id: null,
  highest_severity: "major",
  member_count: 1,
};

const groupDetail = {
  ...group,
  next_cursor: null,
  members: [
    {
      alarm_id: alarmId,
      source_event_id: sourceId,
      reason: "new_group",
      observed_at: observedAt,
      received_at: observedAt,
      quality_code: "OPC_GOOD",
      severity: "major",
    },
  ],
  changes: [],
};

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({
    "oai-authenticated-user-id": "user-manager",
    "oai-authenticated-user-email": "manager@example.com",
    "x-e2e-runtime": "production",
  });
  await page.route("**/api/agent-events?*", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/alarms", (route) => route.fulfill({ json: { data: [] } }));
  await page.route(/\/api\/backend\/alarms\?/, (route) =>
    route.fulfill({
      json: { group_count: 1, raw_member_count: 1, groups: [group], next_cursor: null },
    }),
  );
});

for (const { stages, expectedRequests, recovers, title } of [
  {
    title: "recovers after the read audit returns 503 once",
    stages: [503, 200],
    expectedRequests: 2,
    recovers: true,
  },
  {
    title: "stops after the read audit rejects both attempts",
    stages: [503, 503],
    expectedRequests: 2,
    recovers: false,
  },
  {
    title: "preserves an invisible alarm group without retrying",
    stages: [404],
    expectedRequests: 1,
    recovers: false,
  },
]) {
  test(title, async ({ page }) => {
    const requests: number[] = [];
    await page.route(`**/api/backend/alarms/${alarmId}?*`, (route) => {
      expect(route.request().method()).toBe("GET");
      expect(new URL(route.request().url()).searchParams.get("group_mode")).toBe("grouped");
      const status = stages[requests.length] ?? stages.at(-1);
      requests.push(performance.now());
      if (status === 200) return route.fulfill({ json: groupDetail });
      const code =
        status === 404
          ? "NOT_FOUND"
          : recovers
            ? "READ_AUDIT_UNAVAILABLE"
            : "READ_AUDIT_BACKPRESSURE";
      return route.fulfill({
        status,
        ...(status === 503 ? { headers: { "Retry-After": "1" } } : {}),
        json: { error: { code, message: "Synthetic group detail read rejection" } },
      });
    });
    await page.goto(`/alarms?view=groups&alarm=${alarmId}`);
    const detail = page.getByRole("region", { name: "聚合事件详情" });
    if (recovers) {
      await expect(detail.getByText(sourceId, { exact: false })).toBeVisible();
      await expect(detail.getByRole("alert")).toHaveCount(0);
      expect(requests[1] - requests[0]).toBeGreaterThanOrEqual(950);
    } else {
      await expect(detail.getByRole("alert")).toContainText("聚合事件详情不可用");
      await expect(detail.getByText(sourceId, { exact: false })).toHaveCount(0);
    }
    expect(requests).toHaveLength(expectedRequests);
  });
}

test("opens older escalation events and returns to the newest changes", async ({ page }) => {
  const changeCursors: (string | null)[] = [];
  await page.route(`**/api/backend/alarms/${alarmId}?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("cursor")).toBeNull();
    const changeCursor = params.get("change_cursor");
    changeCursors.push(changeCursor);
    return route.fulfill({
      json: {
        ...groupDetail,
        next_change_cursor: changeCursor ? null : "500",
        changes: [
          {
            revision: changeCursor ? 2 : 53,
            change: changeCursor ? "severity_escalated" : "within_window",
            observed_at: observedAt,
            recorded_at: observedAt,
          },
        ],
      },
    });
  });

  await page.goto(`/alarms?view=groups&alarm=${alarmId}`);
  const detail = page.getByRole("region", { name: "聚合事件详情" });
  await detail.getByText("事件时间线").click();
  await expect(detail.getByText("同一故障时窗", { exact: false })).toBeVisible();
  await expect(detail.getByRole("button", { name: "较新记录" })).toBeDisabled();
  await detail.getByRole("button", { name: "更早记录" }).click();
  await expect(detail.getByText("严重度升级", { exact: false })).toBeVisible();
  await expect(detail.getByRole("button", { name: "更早记录" })).toBeDisabled();
  await detail.getByRole("button", { name: "较新记录" }).click();
  await expect(detail.getByText("同一故障时窗", { exact: false })).toBeVisible();
  expect(changeCursors).toContain("500");
});

test.describe("shared absolute alarm windows", () => {
  test.use({ timezoneId: "Asia/Shanghai" });

  test("preserves precise shared bounds when applying or editing filters", async ({ page }) => {
    const start = "2026-11-24T17:10:25.123+08:00";
    const end = "2026-11-24T09:10:45.789Z";
    const newEnd = "2026-11-24T09:11:00.000Z";
    const timedGroup = {
      ...group,
      first_observed_at: "2026-11-24T09:10:31.000Z",
      last_observed_at: "2026-11-24T09:10:44.000Z",
    };
    const windows: { start: string | null; end: string | null }[] = [];
    await page.route(/\/api\/backend\/alarms\?/, (route) => {
      const query = new URL(route.request().url()).searchParams;
      const bounds = { start: query.get("start"), end: query.get("end") };
      windows.push(bounds);
      const inWindow =
        (bounds.start === null ||
          Date.parse(timedGroup.last_observed_at) >= Date.parse(bounds.start)) &&
        (bounds.end === null || Date.parse(timedGroup.first_observed_at) <= Date.parse(bounds.end));
      return route.fulfill({
        json: {
          group_count: inWindow ? 1 : 0,
          raw_member_count: inWindow ? 1 : 0,
          groups: inWindow ? [timedGroup] : [],
          next_cursor: null,
        },
      });
    });
    await page.route(`**/api/backend/alarms/${alarmId}?*`, (route) =>
      route.fulfill({ json: { ...groupDetail, ...timedGroup } }),
    );
    const params = new URLSearchParams({
      view: "groups",
      alarm: alarmId,
      turbineId: group.turbine_id,
      start,
      end,
    });
    const currentWindow = () => {
      const query = new URL(page.url()).searchParams;
      return { start: query.get("start"), end: query.get("end"), alarm: query.get("alarm") };
    };
    await page.goto(`/alarms?${params}`);
    const filters = page.getByRole("form", { name: "聚合事件筛选" });
    const apply = filters.getByRole("button", { name: "应用筛选" });
    const count = page.getByText("本页 1 组 · 1 条原始告警");
    const detail = page.getByRole("region", { name: "聚合事件详情" });

    await expect(filters.getByLabel("开始")).toHaveValue("2026-11-24T17:10");
    await expect(filters.getByLabel("结束")).toHaveValue("2026-11-24T17:10");
    await expect(count).toBeVisible();
    expect(windows.at(-1)).toEqual({ start, end });

    await apply.click();
    expect(currentWindow()).toEqual({ start, end, alarm: alarmId });
    await expect(count).toBeVisible();

    await filters.getByLabel("结束").fill("2026-11-24T17:11");
    await apply.click();
    await expect.poll(() => windows.at(-1)).toEqual({ start, end: newEnd });
    expect(currentWindow()).toEqual({ start, end: newEnd, alarm: alarmId });
    await expect(count).toBeVisible();

    await page.reload();
    await expect(detail.getByText(sourceId, { exact: false })).toBeVisible();
    await expect(count).toBeVisible();
    expect(windows.at(-1)).toEqual({ start, end: newEnd });
    expect(currentWindow()).toEqual({ start, end: newEnd, alarm: alarmId });
  });
});

test("keeps the re-acknowledgement prompt after the grouping window closes", async ({ page }) => {
  let acknowledged = false;
  let windowClosed = false;
  await page.route("**/api/alarms", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(route.request().postDataJSON()).toMatchObject({
      alarmId,
      action: "acknowledge",
      expectedRevision: 3,
    });
    acknowledged = true;
    return route.fulfill({ json: { data: { alarmId } } });
  });
  await page.route(`**/api/backend/alarms/${alarmId}?*`, (route) =>
    route.fulfill({
      json: {
        ...groupDetail,
        primary_alarm_status: acknowledged ? "acknowledged" : "open",
        primary_alarm_revision: acknowledged ? 4 : 3,
        closed_at: windowClosed ? observedAt : null,
        close_reason: windowClosed ? "trusted_recovery" : null,
        highest_severity: "critical",
        member_count: 53,
        needs_reacknowledgement: !acknowledged,
        changes: Array.from({ length: 50 }, (_, index) => ({
          change: "within_window",
          observed_at: observedAt,
          recorded_at: observedAt,
          revision: 53 - index,
        })),
      },
    }),
  );
  await page.goto(`/alarms?view=groups&alarm=${alarmId}`);
  const detail = page.getByRole("region", { name: "聚合事件详情" });
  const prompt = detail.getByText("严重度已升级，需重新确认主告警。", { exact: true });
  await expect(prompt).toBeVisible();
  windowClosed = true;
  await page.reload();
  const closed = detail.getByText("可信恢复观测", { exact: false });
  await expect(closed).toBeVisible();
  await expect(prompt).toBeVisible();
  await expect(detail.getByRole("button", { name: "指派给我" })).toBeEnabled();
  await detail.getByRole("button", { name: "确认主告警" }).click();
  await expect(prompt).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "确认主告警" })).toBeDisabled();
  await expect(closed).toBeVisible();
  expect(acknowledged).toBe(true);
});
