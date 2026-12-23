import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";

import {
  applyServerWorkflowMutation,
  initialServerWorkflowSnapshot,
  serverWorkflowDemoPrincipals,
} from "../../lib/server-workflow-contract";

const baseURL = "http://127.0.0.1:4179";

async function fulfillJson(route: Route, body: unknown) {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "x-correlation-id": "dashboard-layout-e2e" },
    body: JSON.stringify(body),
  });
}

async function demoPage(browser: Browser, width: number, height: number) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width, height },
    extraHTTPHeaders: { "x-e2e-runtime": "demo" },
  });
  return { context, page: await context.newPage() };
}

function productionSnapshot(snapshotAt: string, alarms: "none" | "single" | "multiple") {
  const alarmRows =
    alarms === "none"
      ? []
      : [
          {
            id: "ALARM-P1-001",
            turbine_id: "WT-901",
            code: "BRG-VIB",
            title: "主轴承振动异常",
            severity: "critical",
            status: "active",
            triggered_at: new Date(Date.parse(snapshotAt) - 48 * 60_000).toISOString(),
          },
          {
            id: "ALARM-P2-002",
            turbine_id: "WT-902",
            code: "OIL-TEMP",
            title: "齿轮箱油温偏高",
            severity: "major",
            status: "active",
            triggered_at: new Date(Date.parse(snapshotAt) - 35 * 60_000).toISOString(),
          },
          {
            id: "ALARM-P2-003",
            turbine_id: "WT-903",
            code: "YAW-ERR",
            title: "偏航误差持续超限",
            severity: "major",
            status: "acknowledged",
            triggered_at: new Date(Date.parse(snapshotAt) - 22 * 60_000).toISOString(),
          },
        ].slice(0, alarms === "single" ? 1 : undefined);
  return {
    data: {
      snapshot_at: snapshotAt,
      source: "postgresql-timescaledb",
      farm: { id: "WF-PROD-01", name: "生产验收风场", capacity_mw: 24 },
      fleet: {
        asset_count: 4,
        status_counts: { running: 3, warning: 1 },
        operating_count: 4,
        average_health_score: 87.5,
        current_power_mw: 18.4,
        energy_24h_gwh: 0.411,
        energy_coverage_percent: 100,
        average_availability_percent: 97.8,
        telemetry_asset_count: 4,
        latest_telemetry_at: snapshotAt,
        open_alarm_count: alarmRows.length,
        high_priority_alarm_count: alarmRows.length,
        active_mission_count: alarms === "none" ? 0 : 1,
      },
      power_trend: Array.from({ length: 12 }, (_, index) => ({
        timestamp: new Date(Date.parse(snapshotAt) - (11 - index) * 15 * 60_000).toISOString(),
        power_mw: 15 + index * 0.3,
        asset_count: 4,
      })),
      alarms: alarmRows,
      missions:
        alarms === "none"
          ? []
          : [
              {
                id: "MISSION-PROD-001",
                turbine_id: "WT-901",
                title: "主轴承诊断 Mission",
                status: "investigating",
                revision: 3,
                updated_at: snapshotAt,
              },
            ],
      agents: {
        active_definition_count: 3,
        execution_count_24h: 8,
        succeeded_24h: 7,
        failed_24h: 1,
      },
      activity: [
        {
          sequence: 101,
          event_type: "mission.updated",
          aggregate_type: "mission",
          aggregate_id: "MISSION-PROD-001",
          occurred_at: snapshotAt,
          summary: "已收集公开诊断证据",
        },
      ],
    },
  };
}

async function productionPage(
  browser: Browser,
  alarms: "none" | "single" | "multiple",
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: {
      "oai-authenticated-user-id": "user-manager",
      "oai-authenticated-user-email": "user-manager@example.com",
    },
  });
  const page = await context.newPage();
  await page.route("**/api/runtime", (route) =>
    fulfillJson(route, {
      data: {
        runtimeMode: "production",
        backendAuthentication: "delegation",
        productionReady: true,
        fixtureFallbackAllowed: false,
        backend: { reachable: true },
      },
      error: null,
      meta: { readOnly: true, secretsRedacted: true },
    }),
  );
  await page.route("**/api/backend/dashboard", (route) =>
    fulfillJson(route, productionSnapshot(new Date().toISOString(), alarms)),
  );
  await page.route("**/api/alarms", (route) => fulfillJson(route, { data: [] }));
  return { context, page };
}

async function metricRows(page: Page): Promise<number[]> {
  const boxes = await page
    .locator(".metrics-grid > *")
    .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  return [...new Set(boxes)];
}

test("dashboard keeps incident, six metrics in four cards and a health gauge above the desktop priority queue", async ({
  browser,
}, testInfo) => {
  const { context, page } = await demoPage(browser, 1440, 900);
  await page.goto("/");

  await expect(page.locator(".command-strip")).toBeVisible();
  await expect(page.locator(".metrics-grid > *")).toHaveCount(4);
  expect(await metricRows(page)).toHaveLength(1);
  await expect(page.locator(".metrics-grid .metric-card__value")).toHaveText([
    /328\.1\s*MW/,
    /3\.81\s*GWh/,
    /62\s*\/\s*64/,
    /10\s*16 告警/,
  ]);
  await expect(page.locator(".health-gauge__reading strong")).toHaveText("91.4%");
  await expect(page.locator(".health-gauge__context")).toContainText("96.8%");
  await expect(page.locator(".health-counts dd")).toHaveText(["58", "3", "1", "2"]);
  await expect(page.locator(".health-gauge line")).toHaveCount(24);
  await expect(page.locator('.health-gauge line[stroke="var(--border)"]')).toHaveCount(2);
  const power = await page.locator(".panel--power").boundingBox();
  const health = await page.locator(".panel--health").boundingBox();
  const operations = await page.locator(".operations-context").boundingBox();
  const priority = await page.locator(".panel--priority").boundingBox();
  expect(power).not.toBeNull();
  expect(health).not.toBeNull();
  expect(operations).not.toBeNull();
  expect(priority).not.toBeNull();
  expect(Math.abs(power!.y - health!.y)).toBeLessThan(2);
  expect(power!.width / health!.width).toBeGreaterThan(1.3);
  expect(power!.width / health!.width).toBeLessThan(1.5);
  expect(health!.x).toBeGreaterThan(power!.x + power!.width);
  expect(health!.y + health!.height).toBeLessThan(910);
  expect(priority!.y).toBeGreaterThan(power!.y + power!.height);
  expect(Math.abs(operations!.y - priority!.y)).toBeLessThan(2);
  expect(priority!.x).toBeGreaterThan(operations!.x + operations!.width);
  expect(priority!.width / operations!.width).toBeGreaterThan(1.3);
  expect(priority!.width / operations!.width).toBeLessThan(1.5);
  expect((await page.getByRole("heading", { name: /全场有功功率/ }).boundingBox())!.y).toBeLessThan(
    900,
  );
  await expect(page.locator(".operations-context > .panel--window")).toBeVisible();
  await expect(page.locator(".dashboard-lower-grid > .panel")).toHaveCount(2);
  await expect(page.locator(".panel--priority th")).toHaveCount(5);
  await expect(page.locator(".panel--priority .priority-asset")).toHaveText([
    "WT-041",
    "WT-018",
    "WT-023",
    "WT-007",
    "WT-041",
  ]);
  await expect(page.locator(".panel--priority .alarm-row").first()).toContainText("13h 26m");

  await page.screenshot({
    path: testInfo.outputPath("dashboard-demo-1440x900.png"),
    fullPage: true,
  });
  const missionLink = page.getByRole("link", { name: "进入 Mission" }).first();
  await missionLink.focus();
  await expect(missionLink).toBeFocused();
  await expect(missionLink).toHaveAttribute("href", /\/missions\//);
  const keyboardActivation = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        document.querySelector(".incident-link")?.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            resolve(event instanceof MouseEvent && event.detail === 0);
          },
          { once: true },
        );
      }),
  );
  await page.keyboard.press("Enter");
  await expect(keyboardActivation).resolves.toBe(true);
  await context.close();
});

test("dashboard visuals keep their context links, SCADA switches and keyboard navigation", async ({
  browser,
}) => {
  const { context, page } = await demoPage(browser, 1440, 900);
  await page.goto("/");
  const metricLinks = page.locator(".metric-card__link");
  await expect(metricLinks).toHaveCount(4);
  expect(
    await metricLinks.evaluateAll((nodes) => nodes.map((a) => a.getAttribute("href"))),
  ).toEqual(["/scada", "/wind-farms", "/wind-farms", "/agents"]);
  const healthLink = page.getByRole("link", { name: "健康矩阵" });
  await expect(healthLink).toHaveAttribute("href", "/health");
  await page.locator('.panel--priority .priority-actions a[href="/missions"]').click();
  await expect(page).toHaveURL(/\/missions$/);
  await page.goto("/");
  await healthLink.click();
  await expect(page).toHaveURL(/\/health$/);
  await page.goto("/");
  for (const range of ["1H", "6H", "7D", "24H"]) {
    const button = page.getByRole("button", { name: range, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".panel--power .eyebrow")).toContainText(range);
    await expect(page.locator(".panel--power canvas")).toBeVisible();
  }
  const queue = page.getByRole("table", { name: "优先处置队列" });
  const bearing = queue.locator(".alarm-row").filter({ hasText: "MB-VIB-RMS-HI" });
  await expect(bearing).toContainText("张启航");
  await expect(bearing.locator(".priority-mission")).toHaveAttribute(
    "href",
    "/missions/MISSION-2026-0823",
  );
  await bearing.locator(".priority-event").press("Enter");
  await expect(page).toHaveURL(/\/alarms\?alarm=ALARM-0031$/);
  await expect(page.getByRole("dialog")).toContainText("WT-023");
  await page.goto("/");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".panel--priority .alarm-row")).toHaveCount(5);
  await page.locator(".priority-mission").nth(2).click();
  await expect(page).toHaveURL(/\/missions\/MISSION-2026-0823$/);
  await context.close();
});

test("power curve distinguishes readings a day apart and keeps zoom and event markers", async ({
  browser,
}) => {
  const { context, page } = await demoPage(browser, 1440, 900);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const panel = page.locator(".panel--power");
  const chart = panel.locator("canvas").first();
  await expect(chart).toBeVisible();
  await expect(panel.locator(".chart-stat-row strong")).toHaveText(["328.1 MW", "+1.7%", "96.8%"]);

  const readout = panel.locator(".power-readout");
  const box = (await chart.boundingBox())!;
  expect((await panel.locator(".chart-legend").boundingBox())!.y).toBeGreaterThan(
    box.y + box.height,
  );
  const inspect = (fraction: number) =>
    chart.hover({ position: { x: 23 + fraction * (box.width - 46), y: box.height / 2 } });
  await inspect(0);
  await expect(readout.locator("strong")).toHaveText("294.3 MW");
  const start = await readout.locator("span").first().innerText();
  await inspect(1);
  await expect(readout.locator("strong")).toHaveText("313.1 MW");
  await expect(readout.locator("span").first()).toHaveText(start);
  await expect(readout).toContainText("异常点");
  await inspect(0.75);
  await expect(readout).toContainText("AI 事件");
  await expect(readout.locator("strong")).toHaveText("264.1 MW");
  await inspect(0.5);
  await page.mouse.wheel(0, -210);
  await expect
    .poll(async () => {
      await inspect(0);
      return readout.locator("span").first().textContent();
    })
    .not.toBe(start);
  await context.close();
});

test("active Mission cards and the collaboration timeline follow the selected workflow", async ({
  browser,
}) => {
  const { context, page } = await demoPage(browser, 1440, 900);
  await page.goto("/");
  const missions = page.locator(".dashboard-lower-grid .panel--missions");
  const timeline = page.locator(".panel--activity");
  const rows = missions.locator(".mission-list-row");
  await expect(rows).toHaveCount(4);
  const missionBox = (await missions.boundingBox())!;
  const timelineBox = (await timeline.boundingBox())!;
  expect(Math.abs(missionBox.y - timelineBox.y)).toBeLessThan(2);
  expect(timelineBox.width / missionBox.width).toBeCloseTo(7 / 5, 1);
  await expect(rows.first()).toContainText("WT-023 · 审核中 · 17 Agent");
  await expect(rows.first().getByRole("progressbar")).toHaveAttribute("aria-valuenow", "72");
  await expect(rows.last().locator(".mission-priority")).toHaveText("严重");
  await expect(timeline.locator(".activity-event")).toHaveCount(6);
  await expect(timeline.locator(".activity-event").first()).toContainText("工程审核通过");
  await expect(timeline.locator(".activity-event").last()).toContainText("更新健康评分与异常证据");
  await expect(timeline.locator(".activity-footer")).toContainText("等待值班总工程师批准方案 B");
  await missions.getByRole("link", { name: "全部 10 项" }).click();
  await expect(page).toHaveURL(/\/missions$/);
  await page.goto("/");
  await rows.nth(1).press("Enter");
  await expect(page).toHaveURL(/\/missions\/MISSION-2026-0826$/);
  await expect(page.locator("main")).toContainText("WT-033");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await timeline.getByRole("link", { name: "查看完整协作过程" }).click();
  await expect(page).toHaveURL(/\/missions\/MISSION-2026-0823$/);

  const approved = applyServerWorkflowMutation(
    initialServerWorkflowSnapshot(),
    {
      action: "approve",
      expectedRevision: 0,
      selectedAlternativeId: "ALT-0823-B",
      actor: serverWorkflowDemoPrincipals["demo-duty-chief"],
      correlationId: "dashboard-approval",
      idempotencyKey: "dashboard-approval",
      reason: "确认安全作业窗口",
      comment: "按方案 B 排程",
    },
    "2026-08-13T09:00:00+08:00",
  );
  await page.route("**/api/workflow/WT-023", (route) =>
    fulfillJson(route, {
      data: approved,
      meta: { persistence: "ephemeral", writable: false },
    }),
  );
  await page.goto("/");
  await expect(rows.first().getByRole("progressbar")).toHaveAttribute("aria-valuenow", "84");
  await expect(timeline.locator(".activity-event").first()).toContainText("维护方案已获人工批准");
  await expect(timeline.locator(".activity-footer")).toContainText("启动 WO-20260823-017");
  await expect(timeline.locator(".activity-footer")).not.toContainText("等待");
  await context.close();
});

test("dashboard uses four KPI cards at 1280 and adapts to narrower screens", async ({
  browser,
}, testInfo) => {
  const { context, page } = await demoPage(browser, 1280, 800);
  await page.goto("/");
  await expect(page.locator(".metrics-grid > *")).toHaveCount(4);
  expect(await metricRows(page)).toHaveLength(1);
  await page.screenshot({
    path: testInfo.outputPath("dashboard-demo-1280x800.png"),
    fullPage: true,
  });
  for (const [width, rows] of [
    [900, 2],
    [390, 4],
    [320, 4],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await metricRows(page)).toHaveLength(rows);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  }
  await context.close();
});

test("production uses the same incident-first structure for stable, single, and multi-event states", async ({
  browser,
}, testInfo) => {
  const multiple = await productionPage(browser, "multiple");
  await multiple.page.goto("/");
  await expect(multiple.page.getByText("最高优先级 · 需要处置")).toBeVisible();
  await expect(multiple.page.getByRole("link", { name: "进入 Mission" })).toHaveAttribute(
    "href",
    "/missions/MISSION-PROD-001",
  );
  await expect(multiple.page.locator(".metrics-grid > *")).toHaveCount(4);
  await expect(multiple.page.locator(".panel--priority .alarm-row")).toHaveCount(3);
  await expect(multiple.page.locator(".health-gauge__reading strong")).toHaveText("87.5%");
  await expect(multiple.page.locator(".health-counts dd")).toHaveText(["3", "1", "0", "0"]);
  await expect(multiple.page.locator(".health-gauge__context")).toContainText("97.8%");
  await expect(multiple.page.locator(".metric-card__value").last()).toContainText("3 告警");
  await expect(multiple.page.locator(".panel--power .chart-stat-row strong")).toHaveText([
    "18.4 MW",
    "100%",
    "97.8%",
  ]);
  const ledger = multiple.page.locator(".dashboard-lower-grid .panel--missions");
  await expect(ledger.locator(".mission-list-row")).toContainText("WT-901 · REV 3");
  await expect(ledger.getByRole("progressbar")).toHaveCount(0);
  await expect(ledger.locator(".mission-list-row")).toHaveAttribute(
    "href",
    "/missions/MISSION-PROD-001",
  );
  const event = multiple.page.locator(".activity-event");
  await expect(event).toContainText("mission.updated");
  await expect(event).toContainText("已收集公开诊断证据");
  await expect(event).toContainText("MISSION-PROD-001");
  await expect(multiple.page.locator(".panel--activity")).not.toContainText("WT-023");
  await multiple.page.screenshot({
    path: testInfo.outputPath("dashboard-production-multiple-1440x900.png"),
    fullPage: true,
  });
  await multiple.context.close();

  const single = await productionPage(browser, "single");
  await single.page.goto("/");
  await expect(single.page.getByText("最高优先级 · 需要处置")).toBeVisible();
  await expect(single.page.locator(".panel--priority .alarm-row")).toHaveCount(1);
  await expect(single.page.getByRole("link", { name: "进入 Mission" })).toHaveAttribute(
    "href",
    "/missions/MISSION-PROD-001",
  );
  await single.page.screenshot({
    path: testInfo.outputPath("dashboard-production-single-1440x900.png"),
    fullPage: true,
  });
  await single.context.close();

  const stable = await productionPage(browser, "none");
  await stable.page.goto("/");
  await expect(stable.page.getByText("当前没有需要立即处置的事件")).toBeVisible();
  await expect(stable.page.getByRole("link", { name: "查看全部告警" })).toHaveAttribute(
    "href",
    "/alarms",
  );
  await expect(stable.page.getByText(/权威快照未返回高优先级告警/)).toBeVisible();
  await expect(stable.page.locator(".panel--priority")).toContainText("没有未关闭告警");
  await stable.page.screenshot({
    path: testInfo.outputPath("dashboard-production-stable-1440x900.png"),
    fullPage: true,
  });
  await stable.context.close();
});
