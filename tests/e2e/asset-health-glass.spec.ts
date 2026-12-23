import { expect, test, type Page } from "@playwright/test";

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
}

test.describe("equipment health matrix", () => {
  test.use({
    extraHTTPHeaders: { "x-e2e-runtime": "demo" },
    contextOptions: { reducedMotion: "reduce" },
  });

  test("fleet totals and risk counts stay independent of combined filters and search", async ({
    page,
  }) => {
    await page.goto("/health");
    const cells = page.locator(".health-turbine-cell");
    const summary = page.locator(".health-kpi-grid strong");
    const risks = page.locator(".health-risk-bars strong");
    const controls = page.locator(".health-filters");
    const search = page.getByLabel("搜索健康评估");
    await expect(cells).toHaveCount(64);
    await expect(summary).toHaveText(["91.4", "2", "6", "64 / 64"]);
    await expect(risks).toHaveText(["1", "1", "11", "51"]);
    await expect(page.getByRole("progressbar", { name: "低风险占比" })).toHaveAttribute(
      "aria-valuenow",
      "79.6875",
    );
    await expect(page.locator(".health-selected-title h2")).toHaveText("WT-023");
    await expect(page.locator(".health-selected-metrics strong").first()).toHaveText("0.86");
    await expect(page.locator(".health-turbine-cell--selected")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const map = (await page.locator(".fleet-health-map").boundingBox())!;
    const selected = (await page.locator(".health-selected-panel").boundingBox())!;
    expect(map.y).toBeCloseTo(selected.y);
    expect(map.width).toBeCloseTo(selected.width * 2 + 16, 0);
    await page.getByRole("button", { name: "子系统", exact: true }).press("Enter");
    await expect(page.locator(".health-subsystem-list > div")).toHaveCount(6);
    await expect(
      page
        .locator(".health-subsystem-list > div")
        .filter({ has: page.getByText("主轴承", { exact: true }) }),
    ).toContainText("63 / 100");
    await controls.getByText("高风险", { exact: false }).click();
    await expect(cells.locator("span")).toHaveText(["023", "041"]);
    await search.fill("齿轮箱");
    await expect(cells).toHaveCount(1);
    await expect(cells).toHaveAccessibleName("WT-041 健康度 56");
    await controls.getByText("下降趋势", { exact: false }).click();
    await expect(page.getByText("没有匹配的健康评估")).toBeVisible();
    await search.fill("");
    await expect(cells.locator("span")).toHaveText(["011", "022", "023", "033", "044", "055"]);
    await expect(summary).toHaveText(["91.4", "2", "6", "64 / 64"]);
    await expect(risks).toHaveText(["1", "1", "11", "51"]);
    await page.getByRole("button", { name: "重置筛选" }).click();
    await expect(cells).toHaveCount(64);
    await expect(page.locator(".health-results")).toContainText("显示 64 台风机");
  });

  test("asset links follow keyboard selection across refresh, new evaluation and reload", async ({
    page,
  }) => {
    await page.goto("/health?turbineId=wt-018");
    const heading = page.locator(".health-selected-title h2");
    const refresh = page.getByRole("button", { name: "刷新评估" });
    await expect(heading).toHaveText("WT-018");
    await expect(refresh).toBeEnabled();
    await page.getByRole("button", { name: "WT-041 健康度 56" }).press("Enter");
    await expect(page).toHaveURL(/health\?turbineId=WT-041$/);
    await expect(heading).toHaveText("WT-041");
    await expect(page.locator(".health-subsystem-toggle")).toHaveCount(0);
    await expect(page.locator(".health-selected-metrics")).toContainText("0.62");
    await page.route("**/api/health-assessments", async (route) => {
      const response = await route.fetch();
      const payload = await response.json();
      payload.data.find((row: { turbineId: string }) => row.turbineId === "WT-041").primaryFinding =
        "现场检测已更新";
      await route.fulfill({ response, json: payload });
    });
    await refresh.click();
    await expect(page.locator(".health-selected-title")).toContainText("现场检测已更新");
    await expect(heading).toHaveText("WT-041");
    await page.reload();
    await expect(heading).toHaveText("WT-041");
    await expect(page.locator(".health-actions a")).toHaveText(["返回风场总览", "进入预测性维护"]);
    await expect(page.locator(".health-featured-story a")).toHaveAttribute(
      "href",
      "/missions/MISSION-2026-0823",
    );
    await page.getByRole("link", { name: "打开 WT-041 数字资产详情" }).click();
    await expect(page).toHaveURL(/\/turbines\/WT-041$/);
    await expect(page.locator(".turbine-heading h1")).toContainText("WT-041");
  });

  test("the last cell remains reachable and the inspector returns focus on a phone", async ({
    page,
  }) => {
    await page.goto("/health");
    await expect(page.locator(".health-turbine-cell")).toHaveCount(64);
    for (const width of [1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await noOverflow(page);
      const rows = await page
        .locator(".health-turbine-cell")
        .evaluateAll(
          (items) => new Set(items.map((item) => item.getBoundingClientRect().top)).size,
        );
      expect(rows).toBe(width >= 640 ? 8 : 16);
    }
    const last = page.getByRole("button", { name: "WT-064 健康度 79" });
    await last.click();
    const selected = page.locator(".health-selected-panel");
    await expect(selected).toBeFocused();
    await expect(selected.locator("h2")).toBeInViewport();
    await expect(selected).toContainText("WT-064");
    await selected.getByRole("button", { name: "返回健康矩阵" }).click();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport();
    await noOverflow(page);
  });
});

test.describe("production equipment health", () => {
  test.use({
    extraHTTPHeaders: {
      "oai-authenticated-user-id": "user-manager",
      "oai-authenticated-user-email": "user-manager@example.com",
    },
  });
  test("retry restores authoritative records without demo evidence or a fabricated prediction", async ({
    page,
  }) => {
    const now = "2026-08-13T10:30:00+08:00";
    const asset = {
      id: "health-1",
      turbineId: "WT-901",
      turbineModel: "T-6",
      healthScore: 89,
      state: "watch",
      riskLevel: "medium",
      trend: "stable",
      anomalyScore: 0,
      predictionAvailable: false,
      primaryFinding: "跟踪巡检",
      activeAlarmCount: 1,
      assessedAt: now,
      missionId: "M-901",
    };
    let reply: "offline" | "empty" | "ready" = "offline";
    await page.route("**/api/runtime", (route) =>
      route.fulfill({
        json: {
          data: {
            runtimeMode: "production",
            backendAuthentication: "delegation",
            productionReady: true,
            fixtureFallbackAllowed: false,
            backend: { reachable: true },
          },
        },
      }),
    );
    await page.route("**/api/health-assessments", (route) => {
      if (reply === "offline")
        return route.fulfill({
          status: 503,
          json: { error: { code: "offline", message: "健康服务暂不可用" } },
        });
      const data = reply === "empty" ? [] : [asset];
      return route.fulfill({
        json: { data, meta: { snapshotAt: now, count: data.length, total: data.length } },
      });
    });
    await page.goto("/health");
    const main = page.getByRole("main");
    const retry = main.getByRole("button", { name: "刷新评估" });
    await expect(main).toContainText("生产模式不会回退到演示评估");
    await expect(main).not.toContainText("WT-023");
    reply = "empty";
    await retry.click();
    await expect(main).toContainText("当前资产台账没有可展示的健康评估");
    reply = "ready";
    await retry.click();
    await expect(main.locator(".health-selected-title")).toContainText("T-6 · 跟踪巡检");
    await expect(main.locator(".health-kpi-grid strong")).toHaveText(["89.0", "0", "0", "0 / 1"]);
    await expect(main.locator(".health-selected-metrics strong")).toHaveText([
      "—",
      "89",
      "关注",
      "1",
    ]);
    await expect(main.locator(".health-turbine-cell")).toHaveText(/无异常证据/);
    await expect(main.locator(".health-detail-link")).toHaveAttribute("href", "/turbines/WT-901");
    await expect(main.locator(".health-featured-story a")).toHaveAttribute(
      "href",
      "/missions/M-901",
    );
    await expect(main).not.toContainText("WT-023");
    reply = "offline";
    await retry.click();
    await expect(main.locator(".health-meta")).toContainText("权威健康服务不可用");
    await expect(main.locator(".health-selected-title h2")).toHaveText("WT-901");
  });
});
