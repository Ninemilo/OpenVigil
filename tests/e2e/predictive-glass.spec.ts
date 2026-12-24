import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.describe("predictive maintenance", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("a deep link initializes the selection without overriding matrix, picker and ranking changes", async ({
    page,
  }) => {
    await page.goto("/predictive-maintenance?turbineId=wt-041");
    const summary = page.getByRole("region", { name: /预测摘要$/ });
    const select = summary.getByRole("combobox", { name: "分析对象" });
    await expect(select).toHaveValue("WT-041");
    await expect(select.locator("option")).toHaveCount(64);
    await expect(summary).toContainText("#1");
    const matrix = page.getByRole("group", { name: "按证据等级和后果等级选择机组" });
    await expect(matrix.locator(":scope > div")).toHaveCount(25);
    await matrix.getByRole("button", { name: /选择 WT-023/ }).press("Enter");
    await expect(summary).toContainText("方案 B 等待人工审批");
    await expect(summary).toContainText("#2");
    await expect(page.getByRole("heading", { name: "WT-023 评分依据" })).toBeVisible();
    const grouped = matrix.getByRole("combobox", { name: /证据等级 2，后果 3/ });
    await grouped.selectOption("WT-064");
    await expect(select).toHaveValue("WT-064");
    await expect(page.getByRole("link", { name: "打开数字资产" })).toHaveAttribute(
      "href",
      "/turbines/WT-064",
    );
    await select.selectOption("WT-018");
    await expect(grouped).toHaveValue("WT-018");
    const ranking = page.getByRole("region", { name: "维护优先级排名" });
    await ranking.getByRole("row", { name: /WT-007/ }).press("Enter");
    await expect(select).toHaveValue("WT-007");
    await page.getByRole("link", { name: "打开数字资产" }).click();
    await expect(page).toHaveURL("/turbines/WT-007");
  });

  test("trend windows keep both charts interactive and link to the health matrix", async ({
    page,
  }) => {
    await page.goto("/predictive-maintenance");
    const windows = page.getByRole("group", { name: "健康趋势时间窗口" });
    const charts = page.getByRole("region", { name: "健康与异常趋势" });
    await expect(charts.locator("canvas")).toHaveCount(2);
    await expect(windows.getByRole("button", { pressed: true })).toHaveText("30D");
    for (const name of ["90D", "7D", "24H"]) {
      await windows.getByRole("button", { name }).click();
      await expect(windows.getByRole("button", { pressed: true })).toHaveText(name);
      await expect(charts.getByRole("heading", { name: /主轴承健康趋势/ })).toContainText(name);
    }
    await expect(charts).toContainText("WT-023 · 24H SCADA anomaly-score");
    const chart = charts.getByRole("img", { name: "异常分数时间序列图" });
    await chart.locator("canvas").hover();
    await expect(chart.locator(".power-readout")).toContainText(/\d\.\d{2} score/);
    await page.getByRole("link", { name: "查看设备健康矩阵" }).click();
    await expect(page).toHaveURL("/health");
    await expect(page.locator("main h1")).toContainText("设备健康");
  });

  test("ranking retains paging, column controls, search, selected CSV and API filters", async ({
    page,
  }) => {
    await page.goto("/predictive-maintenance");
    const ranking = page.getByRole("region", { name: "维护优先级排名" });
    const rows = ranking.locator("tbody tr");
    await expect(ranking.getByText("API 已同步")).toBeVisible();
    await expect(rows).toHaveCount(8);
    await ranking.getByRole("button", { name: "下一页" }).click();
    await expect(ranking).toContainText("第 2 / 8 页");
    await ranking.getByRole("button", { name: "上一页" }).click();
    await ranking.getByRole("button", { name: /优先分/ }).click();
    await expect(rows.first()).not.toContainText("WT-041");
    await ranking.getByTitle("列显示").click();
    await ranking.getByRole("checkbox", { name: "活跃告警" }).uncheck();
    await expect(ranking.getByRole("columnheader", { name: /活跃告警/ })).toHaveCount(0);
    await ranking.getByTitle("列显示").click();
    const search = ranking.getByRole("searchbox");
    await search.fill("WT-041");
    await expect(rows).toHaveCount(1);
    const box = rows.getByRole("checkbox");
    await box.check();
    await expect(page.getByLabel("分析对象", { exact: true })).toHaveValue("WT-023");
    await ranking.getByRole("button", { name: "清除表格搜索" }).click();
    await expect(ranking.getByRole("button", { name: "复制机组编号" })).toBeEnabled();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      ranking.getByRole("button", { name: "导出 CSV" }).click(),
    ]);
    expect(file.suggestedFilename()).toBe("openvigil-predictive-assessments.csv");
    const lines = (await readFile(await file.path(), "utf8")).trim().split(/\r?\n/);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("WT-041");
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes("/api/predictive-assessments?") &&
          new URL(r.url()).searchParams.get("risk") === "high" &&
          r.ok(),
      ),
      ranking.getByLabel("筛选风险").selectOption("high"),
    ]);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("WT-023");
    await ranking.getByLabel("筛选趋势").selectOption("stable");
    await expect(page.getByText("筛选结果为空", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "清除筛选" }).click();
    await expect(ranking).toContainText("显示 64 条记录");
  });

  test("desktop proportions and compact controls fit narrow screens", async ({ page }) => {
    await page.goto("/predictive-maintenance");
    await expect(page.getByText("API 已同步")).toBeVisible();
    const summary = page.getByRole("region", { name: "WT-023 预测摘要" });
    const matrix = page.getByRole("region", { name: "风险分析" });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const [component, metric] = await summary
        .getByRole("article")
        .evaluateAll((items) => items.slice(0, 2).map((el) => el.getBoundingClientRect().top));
      expect(component === metric).toBe(width >= 1024);
      await expect(matrix.getByRole("button", { name: /选择 WT-041/ })).toBeVisible();
      expect(await matrix.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
    }
    await matrix.getByRole("button", { name: /选择 WT-041/ }).click();
    await expect(page.getByRole("heading", { name: "WT-041 评分依据" })).toBeVisible();
  });
});
