import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function downloadCsv(page: Page, filename: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出 CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(filename);
  const [header, ...rows] = (await readFile(await download.path(), "utf8")).trim().split("\n");
  expect(header).toBe("timestamp,value,quality,is_anomaly,ai_event");
  return rows;
}

test.describe("SCADA monitoring", () => {
  test.use({
    extraHTTPHeaders: { "x-e2e-runtime": "demo" },
    contextOptions: { reducedMotion: "reduce" },
  });
  test("snapshot cards, Chinese search and the 17 signals share one selection", async ({
    page,
  }) => {
    await page.goto("/scada");
    const panel = page.locator(".scada-main-chart");
    const picker = page.locator(".signals-panel");
    const tiles = page.locator(".scada-live-grid button");
    await expect(tiles.locator("strong")).toHaveText([
      "9.7m/s",
      "5.34MW",
      "11.6rpm",
      "67.3°C",
      "4.81mm/s",
    ]);
    await expect(picker.locator(".signal-row")).toHaveCount(17);
    await expect(picker.locator(".signal-row--active")).toContainText("主轴承振动 RMS");
    await expect(panel).toContainText("告警阈值 4.5 mm/s");
    await expect(page.locator(".scada-correlation canvas")).toHaveCount(2);
    await expect(page.locator(".event-ribbon a")).toHaveAttribute(
      "href",
      "/missions/MISSION-2026-0823",
    );
    const chartBox = (await panel.boundingBox())!;
    const pickerBox = (await picker.boundingBox())!;
    expect(chartBox.y).toBeCloseTo(pickerBox.y);
    expect(chartBox.width).toBeCloseTo(2 * pickerBox.width + 16, 0);
    for (const [index, metric] of [
      "wind-speed",
      "active-power",
      "rotor-speed",
      "generator-temperature",
      "main-bearing-vibration-rms",
    ].entries()) {
      await tiles.nth(index).press("Enter");
      await expect(tiles.nth(index)).toHaveAttribute("aria-pressed", "true");
      await expect(picker.locator(".signal-row--active")).toContainText(metric);
      await expect(panel.locator(".eyebrow")).toHaveText(metric.toUpperCase() + " · 24H");
    }
    const search = page.getByLabel("搜索测点");
    await search.fill("主轴承温度");
    await picker.locator(".signal-row").click();
    await expect(panel.locator("h2")).toHaveText("主轴承温度");
    await expect(panel).toContainText("当前 76.4 °C");
    await search.fill("GRID-FREQUENCY");
    await expect(picker.locator(".signal-row")).toHaveCount(1);
    await search.fill("missing");
    await expect(picker).toContainText("没有匹配测点");
    await picker.getByText("清空搜索").click();
    await expect(picker.locator(".signal-row")).toHaveCount(17);
    await expect(picker.locator(".signal-row--active")).toContainText("主轴承温度");
  });

  test("chart keeps precision, distinct endpoints, zoom, legend, event markers and fullscreen", async ({
    page,
  }) => {
    await page.goto("/scada");
    const panel = page.locator(".scada-main-chart");
    await panel.getByRole("button", { name: "图例" }).click();
    await expect(panel.locator(".scada-chart-context")).toContainText("AI 事件");
    const canvas = panel.locator("canvas").first();
    const box = (await canvas.boundingBox())!;
    const inspect = (fraction: number) =>
      canvas.hover({ position: { x: 23 + fraction * (box.width - 46), y: box.height / 2 } });
    const readout = panel.locator(".power-readout");
    await inspect(0);
    await expect(readout).toContainText("3.79 mm/s");
    await inspect(60 / 96);
    await expect(readout).toContainText("AI 事件");
    await inspect(1);
    await expect(readout).toContainText("4.81 mm/s");
    await expect(readout).toContainText("异常点");
    await inspect(0.5);
    await page.mouse.wheel(0, -210);
    await expect
      .poll(async () => {
        await inspect(0);
        return readout.locator("strong").innerText();
      })
      .not.toBe("3.79 mm/s");
    await panel.getByRole("button", { name: "全屏" }).click();
    await expect(page.locator(".scada-main-chart:fullscreen")).toBeVisible();
    await panel.getByRole("button", { name: "退出全屏" }).click();
    await expect(page.locator(":fullscreen")).toHaveCount(0);
  });

  test("presets, refresh and CSV track the selected turbine, series and date limits", async ({
    page,
  }) => {
    await page.goto("/scada?turbineId=WT-041&metric=active-power");
    await expect(page.locator(".scada-heading")).toContainText("WT-041");
    await expect(page.locator(".scada-main-chart .eyebrow")).toContainText("ACTIVE-POWER");
    await expect(page.locator(".scada-monitor")).not.toContainText("MISSION-2026-0823");
    await expect(page.locator(".event-ribbon a")).toHaveAttribute(
      "href",
      "/missions/MISSION-2026-0824",
    );
    for (const [range, count] of [
      ["1H", 13],
      ["6H", 25],
      ["7D", 169],
      ["30D", 181],
      ["24H", 97],
    ] as const) {
      const [response] = await Promise.all([
        page.waitForResponse((r) =>
          r.url().includes("/api/scada-history?turbineId=WT-041&range=" + range),
        ),
        page.getByRole("button", { name: range, exact: true }).click(),
      ]);
      expect(response.ok()).toBe(true);
      const rows = await downloadCsv(page, "WT-041-active-power-" + range + ".csv");
      expect(rows).toHaveLength(count);
      expect(rows.at(-1)).toContain(
        "," +
          (await response.json()).data.find((s: { metric: string }) => s.metric === "active-power")
            .currentValue +
          ",good,false,",
      );
    }
    await page.getByRole("button", { name: "自定义时段" }).click();
    await page.getByLabel("开始日期").fill("2026-08-14");
    await expect(page.getByRole("button", { name: "应用范围" })).toBeDisabled();
    await page.getByLabel("开始日期").fill("2026-08-12");
    await page.getByLabel("结束日期").fill("2026-08-12");
    await page.getByRole("button", { name: "应用范围" }).click();
    await expect(page.locator(".scada-main-chart .eyebrow")).toContainText("CUSTOM");
    const [refreshed] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes("/api/scada-history?") &&
          new URL(r.url()).searchParams.get("from") === "2026-08-12T00:00:00+08:00",
      ),
      page.getByRole("button", { name: "刷新数据" }).click(),
    ]);
    expect(refreshed.ok()).toBe(true);
    const rows = await downloadCsv(page, "WT-041-active-power-CUSTOM.csv");
    expect(rows).toHaveLength(24);
    for (const row of rows) {
      const time = Date.parse(row.split(",")[0]);
      expect(time).toBeGreaterThanOrEqual(Date.parse("2026-08-12T00:00:00+08:00"));
      expect(time).toBeLessThan(Date.parse("2026-08-13T00:00:00+08:00"));
    }
  });
  test("live updates leave the historical selection untouched", async ({ page }) => {
    await page.routeWebSocket("**/ws/scada", (socket) => {
      socket.send(
        JSON.stringify({
          protocol: "windops.realtime.v1",
          channel: "scada",
          sequence: 1,
          emittedAt: "2026-08-13T02:30:01Z",
          data: {
            values: [
              {
                seriesId: "SCADA-WT-023-main-bearing-vibration-rms",
                turbineId: "WT-023",
                metric: "main-bearing-vibration-rms",
                value: 5.17,
                quality: "good",
                isAnomaly: true,
              },
            ],
          },
        }),
      );
    });
    await page.goto("/scada");
    await page.getByRole("button", { name: "LIVE", exact: true }).click();
    const last = page.locator(".scada-live-grid strong").last();
    await expect(last).toHaveText("5.17mm/s");
    await expect(page.locator(".scada-main-chart")).toContainText("当前 5.17 mm/s");
    await page.getByRole("button", { name: "24H", exact: true }).click();
    await expect(last).toHaveText("4.81mm/s");
    await expect(page.locator(".scada-heading")).toContainText("数据流正常");
  });

  test("narrow layouts keep the calendar, farthest signal and evidence accessible", async ({
    page,
  }) => {
    await page.goto("/scada");
    await page.getByRole("button", { name: "自定义时段" }).click();
    for (const width of [1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByLabel("结束日期")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      const top = await page
        .locator(".scada-live-grid button")
        .evaluateAll((tiles) => tiles.map((el) => el.getBoundingClientRect().top));
      expect(new Set(top).size).toBe(width >= 1024 ? 1 : width >= 640 ? 2 : 3);
    }
    await page.locator(".signal-row").last().click();
    await expect(page.locator(".scada-main-chart .eyebrow")).toContainText("ANOMALY-SCORE");
    await page.getByRole("link", { name: "查看分析证据" }).click();
    await expect(page).toHaveURL(/\/missions\/MISSION-2026-0823$/);
  });
});

test.describe("production SCADA", () => {
  test.use({
    extraHTTPHeaders: {
      "oai-authenticated-user-id": "user-manager",
      "oai-authenticated-user-email": "user-manager@example.com",
    },
  });
  test("asset selection and retry stay available for empty or failed history without leaking another turbine", async ({
    page,
  }) => {
    const time = "2026-08-13T10:30:00+08:00";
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
    await page.route("**/api/turbines", (route) =>
      route.fulfill({
        json: {
          data: [
            { id: "WT-901", model: "T-6" },
            { id: "WT-902", model: "T-9" },
          ],
        },
      }),
    );
    let unavailable = true;
    await page.route("**/api/scada-history?**", (route) => {
      const id = new URL(route.request().url()).searchParams.get("turbineId");
      if (id === "WT-902" && unavailable)
        return route.fulfill({ status: 503, json: { error: { message: "历史数据不可用" } } });
      const power = {
        id: "WT-902-power",
        turbineId: "WT-902",
        sourceId: "sensor-902",
        metric: "active-power",
        label: "有功功率",
        precision: 2,
        unit: "MW",
        currentValue: 6.13,
        normalRange: [0, 9],
        thresholds: [],
        points: [
          { timestamp: time, value: 6.13, quality: "good", isAnomaly: false, aiEvent: null },
        ],
      };
      return route.fulfill({
        json: {
          data: [power],
          meta: { snapshotAt: time, turbineId: id, interval: "15 min", range: "24H" },
        },
      });
    });
    await page.goto("/scada");
    const main = page.locator(".scada-monitor");
    const select = main.getByLabel("选择生产监测资产");
    await expect(select).toHaveValue("WT-901");
    await expect(main).toContainText("SCADA 数据不可用");
    await expect(main.locator("canvas")).toHaveCount(0);
    await select.selectOption("WT-902");
    await expect(main).toContainText("权威时序服务当前不可用");
    await expect(main.getByRole("button", { name: "导出 CSV" })).toBeDisabled();
    unavailable = false;
    await main.getByRole("button", { name: "刷新数据" }).click();
    await expect(main.locator(".scada-main-chart")).toContainText("当前 6.13 MW");
    await expect(main.locator(".signals-panel__footer")).toContainText("sensor-902");
    await expect(main.locator(".scada-live-grid button:disabled")).toHaveCount(4);
    await expect(main).not.toContainText("WT-023");
    await expect(main.locator(".event-ribbon")).toHaveCount(0);
    await select.selectOption("WT-901");
    await expect(main).toContainText("SCADA 数据不可用");
    await expect(main).not.toContainText("6.13 MW");
  });
});
