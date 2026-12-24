import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.describe("alarm center", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("summary and severity pills filter the original list, keeping search and export", async ({
    page,
  }) => {
    await page.goto("/alarms");
    const list = page.locator(".alarm-stream");
    const records = (await (await page.request.get("/api/alarms")).json()).data as {
      severity: string;
    }[];
    const major = records.filter((alarm) => alarm.severity === "major").length;
    const summary = page.locator(".alarm-summary-grid");
    await expect(summary.getByRole("button")).toHaveCount(4);
    await expect(list.getByText("显示 " + records.length + " 条记录")).toBeVisible();
    await list.getByRole("button", { name: "下一页" }).click();
    await expect(list.getByText(/第 2 \/ /)).toBeVisible();
    await summary.getByRole("button", { name: /^重要/ }).click();
    await expect(list.getByRole("button", { name: "重要", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(list.getByText("显示 " + major + " 条记录")).toBeVisible();
    await expect(list.getByText(/第 1 \/ /)).toBeVisible();
    const search = list.getByRole("searchbox");
    await search.fill("MB-VIB-RMS-HI");
    const row = list.locator("tbody tr");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("主轴承振动 RMS 持续升高");
    await row.getByRole("checkbox").press("Space");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(list.getByRole("button", { name: "确认所选活跃告警" })).toBeEnabled();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      list.getByRole("button", { name: "导出 CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("openvigil-alarms.csv");
    const csv = await readFile(await download.path(), "utf8");
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv).toContain('"ALARM-0031"');
    await row.getByRole("checkbox").uncheck();
    await list.getByRole("button", { name: /状态 全部/ }).click();
    await expect(list.getByText("没有符合当前筛选条件的告警")).toBeVisible();
    await list.getByRole("button", { name: /触发时间 全部/ }).click();
    await expect(list.getByRole("button", { name: /触发时间 1H/ })).toBeVisible();
    await list.getByRole("button", { name: "清除筛选" }).click();
    await expect(search).toHaveValue("MB-VIB-RMS-HI");
    await expect(row).toContainText("WT-023");
    await list.getByRole("button", { name: "清除表格搜索" }).click();
    await expect(list.getByText("显示 " + records.length + " 条记录")).toBeVisible();
  });

  test("the drawer opens the matching SCADA asset and Mission", async ({ page }) => {
    for (const [name, path] of [
      ["打开趋势", "/scada?turbineId=WT-023"],
      ["进入 Mission", "/missions/MISSION-2026-0823"],
    ]) {
      await page.goto("/alarms?alarm=ALARM-0031");
      await page.getByRole("dialog").getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(page.locator("main h1")).toBeVisible();
    }
  });

  test("a live frame updates the header, then an interrupted stream leaves a usable snapshot", async ({
    page,
  }) => {
    let disconnect: (() => void) | undefined;
    await page.routeWebSocket("**/ws/alarms", (socket) => {
      disconnect = () => void socket.close();
      socket.send(
        JSON.stringify({
          protocol: "windops.realtime.v1",
          channel: "alarms",
          sequence: 1,
          emittedAt: new Date().toISOString(),
          event: "alarm-update",
          data: { id: "ALARM-0031" },
        }),
      );
    });
    await page.goto("/alarms");
    const meta = page.locator(".alarm-heading .page-meta-text");
    await expect(meta).toContainText("WS 实时 · ALARM-0031");
    disconnect!();
    await expect(meta).toContainText("数据快照");
    await page.getByRole("searchbox", { name: "搜索表格" }).fill("MB-VIB-RMS-HI");
    await expect(page.locator(".alarm-stream tbody tr")).toContainText("WT-023");
  });

  test("paired fields keep separate sort controls and independent visibility", async ({ page }) => {
    await page.goto("/alarms");
    const list = page.locator(".alarm-stream");
    const headers = list.getByRole("columnheader");
    await expect(headers).toHaveCount(9);
    for (const name of ["告警代码", "告警描述", "持续时间", "触发时间"]) {
      const control = list.locator("thead button").filter({ hasText: name });
      await control.click();
      await expect(control.locator('svg[aria-label="升序"],svg[aria-label="降序"]')).toHaveCount(1);
    }
    await list.getByRole("searchbox").fill("MB-VIB-RMS-HI");
    const row = list.locator("tbody tr");
    await expect(row.locator('td[data-column="code"]')).toContainText("主轴承振动");
    await expect(row.locator('td[data-column="triggeredAt"]')).toContainText("8h 16m");
    await list.locator("summary").click();
    for (const [name, hidden, remaining] of [
      ["告警代码", "MB-VIB-RMS-HI", "主轴承振动"],
      ["告警描述", "主轴承振动", "MB-VIB-RMS-HI"],
      ["持续时间", "8h 16m", "08/13"],
      ["触发时间", "08/13", "8h 16m"],
    ]) {
      const field = list.getByRole("checkbox", { name, exact: true });
      await field.uncheck();
      await expect(row).not.toContainText(hidden);
      await expect(row).toContainText(remaining);
      await field.check();
      await expect(row).toContainText(hidden);
    }
    await list.locator("summary").click();
    await row.press("Enter");
    const drawer = page.getByRole("dialog", { name: "ALARM-0031 告警详情" });
    await expect(drawer).toContainText("已创建处置");
    await expect(drawer.getByRole("button", { name: "已确认", exact: true })).toBeDisabled();
    await expect(drawer.getByRole("button", { name: "取消指派" })).toBeEnabled();
    await expect(drawer.getByRole("heading", { name: "处理记录" })).toBeAttached();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
  });

  test("narrow viewports retain filters, actions and the scoped alarm drawer", async ({ page }) => {
    await page.goto("/alarms?turbineId=WT-023");
    const list = page.locator(".alarm-stream");
    await expect(list.getByRole("button", { name: "机组 WT-023" })).toBeVisible();
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 850 });
      const summary = page.locator(".alarm-summary-grid button");
      const first = await summary.first().boundingBox();
      const last = await summary.last().boundingBox();
      expect(first!.y === last!.y).toBe(width >= 1024);
      await expect(list.getByRole("button", { name: "信息", exact: true })).toBeInViewport();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      expect(
        await list.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await list.getByRole("button", { name: "机组 WT-023" }).click();
    await page.getByRole("button", { name: /查看 WT-023 告警详情/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("link", { name: "进入 Mission" })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("link", { name: "打开趋势" })).toHaveAttribute(
      "href",
      "/scada?turbineId=WT-023",
    );
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
});

test("production keeps field permissions and authoritative evidence in the new layout", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": "user-field",
    "oai-authenticated-user-email": "field@example.com",
  });
  await page.goto("/alarms?alarm=ALARM-E2E-001");
  const drawer = page.getByRole("dialog", { name: "ALARM-E2E-001 告警详情" });
  await expect(drawer).toContainText("E2E bearing alarm");
  await expect(drawer).toContainText("8.2 mm/s");
  await expect(drawer.getByRole("button", { name: "确认告警" })).toBeDisabled();
  await expect(drawer.getByRole("button", { name: "指派给我" })).toBeDisabled();
  await expect(drawer.getByRole("link", { name: "进入 Mission" })).toHaveAttribute(
    "href",
    "/missions/MISSION-E2E-001",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "确认所选活跃告警" })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("WT-023");
  await expect(page.getByRole("button", { name: "聚合事件" })).toBeVisible();
});
