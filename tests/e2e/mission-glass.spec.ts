import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Mission } from "../../lib/types";

test.describe("Mission center", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("the board keeps the full registry, focus, diagnostics and real links", async ({ page }) => {
    const response = await page.request.get("/api/missions");
    expect(response.ok()).toBeTruthy();
    const { data }: { data: Mission[] } = await response.json();
    await page.goto("/missions");
    const board = page.getByRole("region", { name: "Mission 状态看板" });
    const active = data.filter((item) => item.status !== "completed" && item.status !== "rejected");
    await expect(board.getByRole("link")).toHaveCount(active.length);
    const stats = page.getByRole("region", { name: "Mission 运行指标" });
    await expect(stats.locator("strong").first()).toHaveText(String(active.length));
    await expect(stats.locator("strong").nth(3)).toHaveText(
      String(data.filter((item) => item.status === "completed").length),
    );
    await expect(page.getByRole("button", { name: "创建 Mission" })).toBeDisabled();
    await expect(board.getByRole("region", { name: "已批准" }).getByRole("link")).toHaveCount(
      data.filter((m) => m.status === "approved").length,
    );
    await expect(board.getByRole("region", { name: "已完成" })).toContainText("暂无 Mission");
    await page.getByRole("button", { name: "全部 Mission" }).click();
    await expect(board.getByRole("link")).toHaveCount(data.length);
    await page.getByRole("button", { name: "筛选", exact: true }).click();
    await page.getByLabel("显示诊断和更新时间").check();
    for (const item of data) {
      const card = board.locator(`a[href="/missions/${item.id}"]`);
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(item.turbineId);
      await expect(card.getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        String(item.progressPercent),
      );
      await expect(card.locator("time")).toHaveAttribute("datetime", item.updatedAt);
      if (item.diagnosis) await expect(card).toContainText(item.diagnosis);
      if (item.confidencePercent != null)
        await expect(card).toContainText(item.confidencePercent + "%");
    }
    await page.getByRole("textbox", { name: "搜索 Mission" }).fill("塔筒固有频率偏移");
    await expect(board.getByRole("link")).toHaveCount(1);
    const focus = page.getByRole("link", { name: "打开焦点任务 MISSION-2026-0821" });
    await expect(focus).toHaveAttribute("href", "/missions/MISSION-2026-0821");
    await focus.click();
    await expect(page).toHaveURL("/missions/MISSION-2026-0821");
  });

  test("turbine scope, lead and severity persist across views and reset after no matches", async ({
    page,
  }) => {
    await page.goto("/missions?turbineId=wt-023&intent=diagnosis");
    await expect(page.getByText("已打开受控诊断入口")).toBeVisible();
    await page.getByRole("button", { name: "关闭受控入口提示" }).click();
    const cards = page.locator(".kanban-card");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("WT-023");
    await page.getByRole("button", { name: "机组 WT-023" }).click();
    await page.getByLabel("按严重程度筛选").selectOption("critical");
    await page.getByLabel("按主导 Agent 筛选").selectOption("agent-failure-diagnosis");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("MISSION-2026-0824");
    await page.getByRole("button", { name: "时间线视图" }).click();
    await expect(page.locator(".timeline-event")).toHaveCount(1);
    await expect(page.locator(".timeline-event a")).toHaveAttribute(
      "href",
      "/missions/MISSION-2026-0824",
    );
    await page.getByRole("button", { name: "列表视图" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("MISSION-2026-0824");
    await page.getByRole("button", { name: "看板视图" }).click();
    await page.getByLabel("按主导 Agent 筛选").selectOption("agent-scada-analysis");
    await expect(page.getByText("筛选结果为空", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /打开焦点任务/ })).toHaveCount(0);
    await page.getByRole("button", { name: "清除筛选" }).click();
    await expect(cards).toHaveCount(12);
    await cards.filter({ hasText: "MISSION-2026-0820" }).press("Enter");
    await expect(page).toHaveURL("/missions/MISSION-2026-0820");
  });

  test("the list supports sorting, column visibility, CSV export and opening selected records", async ({
    page,
  }) => {
    await page.goto("/missions");
    await page.getByRole("button", { name: "列表视图" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(6);
    await page.getByRole("button", { name: "下一页" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(4);
    await page.getByRole("button", { name: /进度/ }).click();
    await expect(page.locator("tbody tr").first()).toContainText("MISSION-2026-0820");
    await page.getByText("列显示", { exact: true }).click();
    await page.getByRole("checkbox", { name: "主导 Agent" }).uncheck();
    await expect(page.getByRole("columnheader", { name: /主导 Agent/ })).toHaveCount(0);
    await page.getByText("列显示", { exact: true }).click();
    await page.getByRole("button", { name: "全部 Mission" }).click();
    await page.getByRole("searchbox", { name: "搜索表格" }).fill("WT-005");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "导出 CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("openvigil-missions.csv");
    const csv = await readFile(await download.path(), "utf8");
    expect(csv).toContain("MISSION-2026-0819");
    expect(csv).not.toContain("MISSION-2026-0820");
    const open = page.getByRole("button", { name: "打开首个所选 Mission" });
    await expect(open).toBeDisabled();
    await page.getByRole("checkbox", { name: "选择记录 MISSION-2026-0819" }).check();
    await open.click();
    await expect(page).toHaveURL("/missions/MISSION-2026-0819");
  });

  test("glass lanes reflow without losing controls or scrolling the page horizontally", async ({
    page,
  }) => {
    await page.goto("/missions");
    const board = page.locator(".mission-kanban");
    await expect(page.locator(".mission-summary .card")).toHaveCount(5);
    for (const [width, columns] of [
      [1440, 6],
      [1280, 6],
      [1024, 3],
      [768, 3],
      [620, 2],
      [390, 1],
      [320, 1],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          board.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
        )
        .toBe(columns);
      await expect(page.getByRole("link", { name: /打开焦点任务/ })).toBeInViewport();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBe(0);
    }
    await page.getByRole("button", { name: "筛选", exact: true }).click();
    await page.getByLabel("显示诊断和更新时间").check();
    await expect(board.locator("time")).toHaveCount(10);
    await expect(page.getByRole("button", { name: "时间线视图" })).toBeVisible();
  });
});

test("production reflects the supplied owners, lifecycle states and completion duration", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": "user-manager",
    "oai-authenticated-user-email": "user-manager@example.com",
  });
  const now = Date.now();
  const statuses = ["approved", "executing", "rejected", "completed"] as const;
  const data: Mission[] = statuses.map((status, i) => ({
    id: "MS-" + i,
    turbineId: "WT-P" + i,
    title: "现场状态 " + i,
    summary: "检查叶片",
    severity: "medium",
    status,
    progressPercent: status === "completed" ? 100 : 75,
    leadAgentId: "ops-" + i,
    agentIds: ["ops-" + i],
    alarmIds: [],
    evidenceIds: [],
    diagnosis: null,
    confidencePercent: null,
    decisionId: null,
    workOrderId: null,
    nextAction: "现场检查",
    createdAt: new Date(now - 75 * 60000).toISOString(),
    updatedAt: new Date(now).toISOString(),
    targetResolutionAt: new Date(now + 60000).toISOString(),
  }));
  await page.route("**/api/alarms", (route) => route.fulfill({ json: { data: [] } }));
  await page.route("**/api/missions", (route) => route.fulfill({ json: { data } }));
  await page.goto("/missions");
  const board = page.getByRole("region", { name: "Mission 状态看板" });
  await expect(board.getByRole("link")).toHaveCount(2);
  await expect(page.locator(".mission-summary strong")).toHaveText(["2", "0", "2", "1", "1h 15m"]);
  await expect(page.getByRole("link", { name: "打开焦点任务 MS-0" })).toHaveAttribute(
    "href",
    "/missions/MS-0",
  );
  await page.getByRole("button", { name: "全部 Mission" }).click();
  await expect(board.getByRole("link")).toHaveCount(data.length);
  for (const [i, label] of ["已批准", "执行中", "已拒绝", "已完成"].entries()) {
    const card = board.getByRole("region", { name: label, exact: true }).getByRole("link");
    await expect(card).toHaveAttribute("href", "/missions/MS-" + i);
    await expect(card).toContainText("ops-" + i);
  }
  await page.getByRole("button", { name: "筛选", exact: true }).click();
  await page.getByLabel("按主导 Agent 筛选").selectOption("ops-1");
  await expect(board.getByRole("link")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "打开焦点任务 MS-1" })).toBeVisible();
});
