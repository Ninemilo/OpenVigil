import { expect, test, type Page } from "@playwright/test";

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
}

test.describe("wind farm overview", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("six fleet totals stay independent of search, status and advanced filters", async ({
    page,
  }) => {
    await page.goto("/wind-farms");
    const summary = page.locator(".farm-summary-bar strong");
    const totals = ["328.1 MW", "3.81 GWh", "62 / 64 台", "91.4 %", "16 条", "10 项"];
    await expect(summary).toHaveText(totals);
    const cards = page.locator(".turbine-card");
    await expect(cards).toHaveCount(64);
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const collection of [summary, cards]) {
        const rows = await collection.evaluateAll((items) =>
          items.map((node) => Math.round(node.getBoundingClientRect().top)),
        );
        expect(rows.filter((top) => top === rows[0])).toHaveLength(6);
      }
      await expectNoOverflow(page);
    }
    const toolbar = page.getByRole("region", { name: "机组筛选和视图" });
    await toolbar.getByRole("button", { name: "预警" }).click();
    await expect(cards).toHaveCount(3);
    await toolbar.getByRole("button", { name: "更多筛选" }).click();
    await page.getByLabel("最高健康度").fill("70");
    await page.getByLabel("仅活跃 Mission").check();
    await page.getByLabel("仅活跃告警").check();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("WT-023");
    await expect(toolbar.getByRole("status")).toHaveText("显示 1 / 64 台机组");
    await expect(summary).toHaveText(totals);
    const search = toolbar.getByRole("searchbox");
    await search.fill(" WT-041 ");
    await expect(cards).toHaveCount(0);
    await page.getByRole("button", { name: "清除筛选", exact: true }).click();
    await expect(search).toHaveValue("");
    await expect(cards).toHaveCount(64);
    await toolbar.getByRole("button", { name: "故障" }).click();
    await expect(cards).toContainText("WT-041");
    await toolbar.getByRole("button", { name: "通信中断" }).click();
    await expect(cards).toHaveCount(0);
    await page.getByRole("button", { name: "清除筛选", exact: true }).click();
    await search.fill("wt-023");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("WT-023");
  });

  test("drawer keeps keyboard focus, operational metrics and contextual destinations", async ({
    page,
  }) => {
    await page.goto("/wind-farms");
    const header = page.locator(".farm-heading");
    await expect(header.getByRole("link", { name: "查看维护计划" })).toHaveAttribute(
      "href",
      "/maintenance",
    );
    await expect(header.getByRole("link", { name: "设备健康矩阵" })).toHaveAttribute(
      "href",
      "/health",
    );
    await expect(header.getByRole("link", { name: /聚焦 WT-023/ })).toHaveAttribute(
      "href",
      "/turbines/WT-023",
    );
    const card = page.locator(".turbine-card").filter({ hasText: "WT-023" });
    await card.press("Enter");
    const dialog = page.getByRole("dialog", { name: "WT-023 快速概览" });
    await expect(dialog.getByRole("button", { name: "关闭" })).toBeFocused();
    await expect(dialog.locator(".drawer-metrics strong")).toHaveText([
      "5.34 MW",
      "9.7 m/s",
      "11.6 rpm",
      "97.1%",
      "4.81 mm/s",
      "76.4 °C",
    ]);
    await dialog.getByText("部件健康与维护信息").press("Enter");
    await expect(dialog.getByText("下次巡检")).toBeVisible();
    await expect(dialog.getByText("63 · 退化")).toBeVisible();
    for (const [name, href] of [
      ["AI 诊断入口", "/diagnosis?turbineId=WT-023"],
      ["SCADA 趋势", "/scada?turbineId=WT-023&metric=main-bearing-vibration-rms"],
      ["关联 Mission", "/missions/MISSION-2026-0823"],
      ["相关工单", "/work-orders?turbineId=WT-023"],
      ["工单创建入口", "/work-orders?turbineId=WT-023&intent=create"],
    ] as const) {
      await expect(dialog.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    }
    await page.keyboard.press("Escape");
    await expect(card).toBeFocused();
    await page.locator(".turbine-card").first().click();
    const other = page.getByRole("dialog", { name: "WT-001 快速概览" });
    await expect(other.getByRole("link", { name: "Mission 队列" })).toHaveAttribute(
      "href",
      "/missions",
    );
    await other.getByRole("link", { name: /进入 WT-001/ }).click();
    await expect(page).toHaveURL(/\/turbines\/WT-001$/);
  });

  test("narrow layouts keep all four views and the farthest nodes accessible", async ({ page }) => {
    await page.goto("/wind-farms");
    for (const width of [900, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoOverflow(page);
      await page.getByRole("button", { name: "列表视图" }).click();
      await expect(page.locator(".farm-ledger tbody tr")).toHaveCount(8);
      await expectNoOverflow(page);
      for (const [view, selector] of [
        ["拓扑视图", ".topology-node"],
        ["地图视图", ".map-node"],
      ] as const) {
        await page.getByRole("button", { name: view }).click();
        const nodes = page.locator(selector);
        await expect(nodes).toHaveCount(64);
        await expectNoOverflow(page);
        await nodes.filter({ hasText: "WT-064" }).click();
        const drawer = page.getByRole("dialog", { name: "WT-064 快速概览" });
        await expect(drawer).toBeVisible();
        expect(
          await drawer.evaluate((node) => node.scrollWidth - node.clientWidth),
        ).toBeLessThanOrEqual(1);
        await drawer.getByRole("button", { name: "关闭" }).click();
        await expect(drawer).toHaveCount(0);
      }
      await page.getByRole("button", { name: "卡片视图" }).click();
      await expect(page.locator(".turbine-card")).toHaveCount(64);
    }
  });
});

test.describe("production fleet", () => {
  test.use({
    extraHTTPHeaders: {
      "oai-authenticated-user-id": "user-manager",
      "oai-authenticated-user-email": "user-manager@example.com",
    },
  });
  test("failed request retries against production, without fixture power, coordinates or links", async ({
    page,
  }) => {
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
    const asset = {
      id: "WT-901",
      manufacturer: "测试厂商",
      model: "T-6",
      status: "communication-lost",
      healthScore: 77,
      activeAlarmCount: 2,
      currentMissionId: "M-901",
      telemetryAvailable: false,
      availabilityAvailable: false,
      powerMW: 0,
      windSpeedMps: 0,
      rotorSpeedRpm: 0,
      availabilityPercent: 0,
      coordinatesConfigured: false,
      lastMaintenanceRecorded: false,
      nextInspectionRecorded: false,
    };
    let requests = 0;
    await page.route("**/api/turbines", (route) => {
      requests += 1;
      if (requests === 1)
        return route.fulfill({ status: 503, json: { error: { message: "服务不可用" } } });
      const empty = requests > 2;
      return route.fulfill({
        json: {
          data: empty ? [] : [asset],
          meta: {
            snapshotAt: new Date().toISOString(),
            farms: [{ name: "生产验证风场", id: "WF-901", capacityMW: 6 }],
            fleet: {
              currentPowerMW: 0,
              telemetryAssetCount: 0,
              averageAvailabilityPercent: null,
              averageHealthScore: empty ? 0 : 77,
              activeAlarmCount: empty ? 0 : 2,
              activeMissionCount: empty ? 0 : 1,
              generationAvailable: false,
            },
          },
        },
      });
    });
    await page.goto("/wind-farms");
    await expect(page.getByText(/生产风场数据读取失败/)).toBeVisible();
    await expect(page.locator(".turbine-card")).toHaveCount(0);
    await page.getByRole("main").getByRole("button", { name: "重试", exact: true }).click();
    await expect(page.getByRole("heading", { name: "生产验证风场" })).toBeVisible();
    await expect(page.locator(".farm-heading")).not.toContainText("WT-023");
    await expect(page.locator(".farm-summary-bar strong")).toHaveText([
      "— MW",
      "未接入",
      "0 / 1 台",
      "77.0 %",
      "2 条",
      "1 项",
    ]);
    const card = page.locator(".turbine-card");
    await expect(card).toContainText("WT-901");
    await card.click();
    const drawer = page.getByRole("dialog", { name: "WT-901 快速概览" });
    await expect(drawer.locator(".drawer-metrics strong")).toHaveText(Array(6).fill("—"));
    await expect(drawer.getByRole("link", { name: /进入 WT-901/ })).toHaveAttribute(
      "href",
      "/turbines/WT-901",
    );
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "更多筛选" }).click();
    await page.getByLabel("仅已配置坐标").check();
    await expect(card).toHaveCount(0);
    await page.getByRole("button", { name: "地图视图" }).click();
    await expect(page.getByText(/当前筛选下没有可定位/)).toBeVisible();
    await page.reload();
    await expect(page.getByText("当前风场暂无机组。")).toBeVisible();
    await expect(card).toHaveCount(0);
  });
});
