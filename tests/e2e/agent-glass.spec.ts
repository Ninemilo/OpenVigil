import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Agent } from "../../lib/types";

test.describe("Agent control center", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("registry, layer and status filters drive cards, Mission and ledger together", async ({
    page,
  }) => {
    const registry = await page.request.get("/api/agents");
    expect(registry.ok()).toBeTruthy();
    const { data }: { data: Agent[] } = await registry.json();
    await page.goto("/agents");
    const cards = page.locator(".agent-card");
    const toolbar = page.getByRole("region", { name: "筛选 Agent" });
    const ledger = page.locator("#agent-table");
    await expect(cards).toHaveCount(data.length);
    await expect(page.locator(".page-header")).toContainText(
      `${data.filter((a) => a.status !== "failed" && a.status !== "offline").length} / ${data.length} Agent 在线`,
    );
    await expect(page.locator(".agent-history")).toContainText(
      `已完成 Mission ${data.reduce((sum, a) => sum + a.metrics.missionsCompleted, 0)}`,
    );
    const reset = toolbar.getByRole("button", { name: "重置筛选" });
    await expect(reset).toBeDisabled();
    const layer = toolbar.getByRole("button", { name: "审核层" });
    await layer.click();
    await expect(layer).toHaveAttribute("aria-pressed", "true");
    await expect(cards).toHaveCount(data.filter((a) => a.layer === "review").length);
    await page.locator(".agent-layer__header").click();
    await expect(cards).toHaveCount(data.length);
    const status = toolbar.getByLabel("Agent 状态");
    await status.selectOption("failed");
    await expect(cards).toHaveCount(0);
    await expect(page.locator("#agent-organization")).toContainText("没有符合当前条件");
    await expect(ledger).toContainText("没有符合当前条件");
    await reset.click();
    const search = toolbar.getByRole("searchbox");
    await search.fill("结构健康");
    await expect(cards).toHaveCount(1);
    await expect(ledger.locator("tbody tr")).toHaveCount(1);
    await expect(ledger).toContainText("agent-structural-health");
    const match = data.find((a) => a.id === "agent-structural-health")!;
    await status.selectOption(match.status);
    await expect(cards).toContainText(match.metrics.successRate + "%");
    const trace = page.getByRole("link", { name: "追踪协同 Mission" });
    await expect(trace).toHaveAttribute("href", "/missions/" + match.currentMissionId);
    await trace.click();
    await expect(page).toHaveURL("/missions/" + match.currentMissionId);
  });

  test("drawer, activity shortcuts, history, config and task navigation stay available", async ({
    page,
  }) => {
    await page.goto("/agents?agent=agent-vibration-diagnosis");
    const drawer = page.getByRole("dialog");
    await expect(drawer).toHaveAccessibleName(/振动诊断/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "实时日志" }).click();
    await expect(page.locator("#agent-live-activity")).toBeInViewport();
    await page.getByRole("button", { name: "组织视图" }).click();
    await expect(page.locator(".agent-layer__header").first()).toBeInViewport();
    await page.getByRole("button", { name: "查看 Agent", exact: true }).click();
    await expect(drawer).toHaveAccessibleName(/运营协调/);
    await drawer.getByRole("button", { name: "查看日志" }).click();
    await expect(drawer.getByRole("heading", { name: "执行历史" })).toBeInViewport();
    await drawer.getByRole("button", { name: "配置" }).click();
    await expect(drawer.getByRole("heading", { name: "只读配置快照" })).toBeInViewport();
    await expect(drawer.getByRole("button", { name: "发布新版本" })).toHaveCount(0);
    await drawer.getByRole("button", { name: "关闭", exact: true }).click();
    const card = page.locator(".agent-card").first();
    await card.press("Enter");
    await expect(drawer.getByRole("button", { name: /预览 query_alarm_history/ })).toBeEnabled();
    await drawer
      .getByRole("link", { name: /打开 MISSION-2026-0823/ })
      .first()
      .click();
    await expect(page).toHaveURL("/missions/MISSION-2026-0823");
  });

  test("a public live event updates the log while an audited preview failure stays in the drawer", async ({
    page,
  }) => {
    await page.routeWebSocket("**/ws/agent-events", (socket) => {
      socket.send(
        JSON.stringify({
          protocol: "windops.realtime.v1",
          channel: "agent-events",
          sequence: 7,
          event: "agent-activity",
          emittedAt: "2026-08-23T08:14:00Z",
          correlationId: "activity-7",
          deterministic: true,
          data: {
            agentId: "agent-operations-coordinator",
            missionId: "MISSION-2026-0823",
            kind: "analysis",
            title: "复核工况快照",
            outcome: "in-progress",
          },
        }),
      );
    });
    await page.route("**/api/agent-tools", (route) =>
      route.fulfill({ status: 502, json: { error: { message: "工具账本连接失败" } } }),
    );
    await page.goto("/agents");
    await expect(page.locator("#agent-live-activity")).toContainText("WS 实时");
    await expect(page.locator(".agent-live-strip__event").first()).toContainText("复核工况快照");
    await page.locator(".agent-card").first().click();
    const drawer = page.getByRole("dialog");
    const [preview] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/agent-tools")),
      drawer.getByRole("button", { name: /预览 query_alarm_history/ }).click(),
    ]);
    expect(preview.postDataJSON()).toMatchObject({
      agentId: "agent-operations-coordinator",
      missionId: "MISSION-2026-0823",
      tool: "query_alarm_history",
    });
    await expect(drawer.getByText(/工具账本连接失败/)).toBeInViewport();
    await expect(drawer.getByRole("button", { name: /预览 query_alarm_history/ })).toBeEnabled();
  });

  test("table paging, column choices, bulk inspection and filtered CSV", async ({ page }) => {
    await page.goto("/agents");
    const ledger = page.locator("#agent-table");
    await ledger.getByRole("button", { name: "下一页" }).click();
    await expect(ledger).toContainText("第 2 / 3 页");
    await ledger.getByRole("button", { name: "上一页" }).click();
    await ledger.getByText("列显示", { exact: true }).click();
    await ledger.getByRole("checkbox", { name: "队列" }).uncheck();
    await expect(ledger.getByRole("columnheader", { name: /队列/ })).toHaveCount(0);
    await ledger.getByText("列显示", { exact: true }).click();
    await ledger.getByRole("searchbox").fill("agent-scada-analysis");
    await ledger.locator("tbody").getByRole("checkbox").check();
    await ledger.getByRole("button", { name: "查看首个已选 Agent" }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(/SCADA 分析/);
    await page.keyboard.press("Escape");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      ledger.getByRole("button", { name: "导出 CSV" }).click(),
    ]);
    expect(file.suggestedFilename()).toBe("openvigil-agents.csv");
    const csv = (await readFile(await file.path(), "utf8")).trim().split(/\r?\n/);
    expect(csv).toHaveLength(2);
    expect(csv[1]).toContain("agent-scada-analysis");
  });

  test("glass panels preserve desktop grouping and stay usable at phone width", async ({
    page,
  }) => {
    await page.goto("/agents");
    const metrics = page.getByRole("region", { name: "Agent 运行指标" });
    await expect(metrics.getByRole("article")).toHaveCount(5);
    await expect(metrics.getByRole("img", { name: /分布/ })).toHaveCount(5);
    const grid = page.locator(".agent-card-grid").first();
    for (const [width, columns] of [
      [1440, 4],
      [1280, 4],
      [1024, 3],
      [390, 1],
      [320, 1],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
        )
        .toBe(columns);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      if (width === 1440) {
        expect(
          await metrics.evaluate(
            (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
          ),
        ).toBe(5);
        const cards = page.locator(".agent-card").first();
        await expect(cards).toHaveCSS("border-radius", "24px");
        await expect(cards).toHaveCSS("backdrop-filter", /blur\(24px\)/);
        await expect(page.locator(".page-header a")).toHaveCSS(
          "background-image",
          /linear-gradient/,
        );
      }
    }
    await grid.getByRole("button").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(grid.getByRole("button").first()).toBeFocused();
  });
});

test("production registry failure and retry never fill the grid with demo Agents", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": "user-manager",
    "oai-authenticated-user-email": "manager@example.com",
  });
  const agent: Agent = {
    id: "agent-field",
    name: "现场监测",
    shortName: "现场监测",
    role: "现场采样",
    description: "采样检查",
    agentKey: "field",
    definitionId: "field-v8",
    model: "field",
    promptVersion: "8",
    status: "offline",
    layer: "decision",
    currentTask: null,
    currentMissionId: null,
    queueDepth: 0,
    lastActiveAt: null,
    skills: [],
    tools: [],
    knowledgeSourceIds: [],
    metrics: {
      requests24h: 32,
      toolCalls24h: 18,
      successRate: 92,
      averageLatencySeconds: 1.6,
      tokenUsage24h: 4200,
      missionsCompleted: 0,
    },
  };
  let available = false;
  await page.route("**/api/agents", (route) =>
    available
      ? route.fulfill({ json: { data: [agent], meta: { count: 1 } } })
      : route.fulfill({ status: 502, json: { error: { message: "registry unavailable" } } }),
  );
  await page.route("**/api/agent-tools?*", (route) =>
    route.fulfill({
      json: {
        data: { catalog: [], executionHistory: [] },
        meta: { persistence: "postgresql", persisted: true, historyCount: 0 },
      },
    }),
  );
  await page.goto("/agents");
  await expect(page.locator(".agent-control").getByRole("alert")).toContainText(
    "registry unavailable",
  );
  await expect(page.locator(".agent-card")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "查看 Agent", exact: true })).toBeDisabled();
  available = true;
  await page.locator(".agent-control").getByRole("button", { name: "重试" }).click();
  await expect(page.locator(".agent-card")).toHaveCount(1);
  await expect(page.locator(".agent-card")).toContainText("现场监测");
  await expect(page.locator(".page-header")).toContainText("0 / 1 Agent 在线");
  await expect(page.locator(".page-header a")).toHaveAttribute("href", "/missions");
  await expect(page.locator(".agent-metric strong")).toHaveText([
    "32",
    "18",
    "92.0%",
    "1.6s",
    "4,200",
  ]);
  await expect(page.locator(".agent-control")).not.toContainText("MISSION-2026");
  await page.locator(".agent-card").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("button", { name: "启动" })).toBeEnabled();
  await expect(drawer.getByRole("button", { name: "发布新版本" })).toBeEnabled();
  await expect(drawer.getByRole("button", { name: "无可预览工具" })).toBeDisabled();
});
