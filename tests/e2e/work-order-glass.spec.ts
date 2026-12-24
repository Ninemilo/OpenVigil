import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  applyServerWorkflowMutation,
  initialServerWorkflowSnapshot,
  type ServerWorkflowMutationRequest,
} from "../../lib/server-workflow-contract";
import type { WorkOrder } from "../../lib/types";

test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

async function openLedger(page: Page, query = "") {
  const ledger = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/work-orders",
  );
  await page.goto("/work-orders" + query);
  const response = await ledger;
  expect(response.ok()).toBeTruthy();
  const { data }: { data: WorkOrder[] } = await response.json();
  await expect(page.locator(".work-order-summary button")).toHaveCount(4);
  return data;
}

test("order counts and active filters follow the ledger, including completed and closed", async ({
  page,
}) => {
  const data = await openLedger(page);
  const cards = page.locator(".work-order-summary button");
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(6);
  for (const [i, group] of [
    ["pending-approval"],
    ["scheduled"],
    ["in-progress"],
    ["completed", "closed"],
  ].entries()) {
    const expected = data.filter((item) => group.includes(item.status));
    const card = cards.nth(i);
    await expect(card.locator("strong")).toHaveText(String(expected.length));
    await card.click();
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(expected.length);
    for (const item of expected) await expect(rows.filter({ hasText: item.id })).toHaveCount(1);
    await card.click();
    await expect(card).toHaveAttribute("aria-pressed", "false");
  }
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(rows).toHaveCount(data.length - 6);
  await page.getByRole("button", { name: "上一页" }).click();
  await page.getByRole("button", { name: /状态筛选/ }).click();
  await expect(rows).toHaveCount(data.filter((item) => item.status === "draft").length);
  await page.getByRole("button", { name: /优先级筛选/ }).click();
  await expect(rows).toHaveCount(
    data.filter((item) => item.status === "draft" && item.priority === "critical").length,
  );
  await page.getByRole("button", { name: /计划开始筛选/ }).click();
  await expect(page.getByRole("button", { name: /计划开始筛选/ })).toContainText("计划时间已到");
  await page.getByRole("button", { name: "清除筛选" }).click();
  await expect(rows).toHaveCount(6);
});

test("paired columns retain sorting, visibility, search, selection and CSV export", async ({
  page,
}) => {
  const data = await openLedger(page);
  const order = data.find((item) => item.relatedMissionId)!;
  await expect(page.locator("th")).toHaveCount(9);
  const deadline = page.getByRole("columnheader").getByRole("button", { name: /截止时间/ });
  await deadline.click();
  await expect(deadline.locator('svg[aria-label="升序"]')).toBeVisible();
  const earliest = [...data].sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  await expect(page.locator("tbody tr").first()).toContainText(earliest.id);
  const menu = page.getByTitle("列显示");
  await menu.click();
  const mission = page.getByRole("checkbox", { name: "关联 Mission" });
  await mission.uncheck();
  await expect(page.locator("th[data-column=id] button")).toHaveCount(1);
  await mission.check();
  await expect(page.locator("th[data-column=id] button")).toHaveCount(2);
  await menu.click();
  await page.getByRole("searchbox", { name: "搜索表格" }).fill(order.relatedMissionId!);
  const row = page.getByRole("row").filter({ hasText: order.id });
  await expect(row).toContainText(order.issue);
  await row.getByRole("checkbox").check();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出 CSV" }).click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv.trim().split(/\r?\n/)).toHaveLength(2);
  for (const field of [order.id, order.relatedMissionId, order.plannedStart, order.deadline])
    expect(csv).toContain(field);
  const bulk = page.getByRole("button", { name: "打开首个所选工单" });
  await bulk.click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName(order.id + " 工单详情");
  await page.keyboard.press("Escape");
  await expect(bulk).toBeDisabled();
  await row.press("Enter");
  await expect(page.getByRole("dialog")).toContainText(order.description);
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
});

test("both shortcuts open the actual draft and preserve the controlled entry and read-only actions", async ({
  page,
}) => {
  const data = await openLedger(page, "?turbineId=wt-023&intent=create");
  const order = data.find((item) => item.turbineId === "WT-023")!;
  const drawer = page.getByRole("dialog");
  await expect(page.getByText("已打开受控工单创建入口")).toBeVisible();
  await expect(page.getByRole("button", { name: "创建工单", exact: true })).toBeDisabled();
  await expect(page.locator("tbody tr")).toHaveCount(
    data.filter((item) => item.turbineId === order.turbineId).length,
  );
  await page.getByRole("button", { name: "关闭受控入口提示" }).click();
  await page.getByRole("button", { name: "机组 WT-023" }).click();
  const primary = page.getByRole("button", { name: "打开 WT-023 主轴承工单草案" });
  await primary.click();
  await expect(drawer).toHaveAccessibleName(order.id + " 工单详情");
  await expect(drawer.getByRole("checkbox")).toHaveCount(order.tasks.length);
  await expect(drawer.getByRole("checkbox").first()).toBeDisabled();
  await expect(drawer.getByRole("button", { name: "重新指派" })).toBeDisabled();
  await expect(drawer.getByRole("button", { name: "导出 PDF" })).toBeEnabled();
  await expect(drawer.getByRole("link", { name: order.relatedMissionId! })).toHaveAttribute(
    "href",
    "/missions/" + order.relatedMissionId,
  );
  await page.keyboard.press("Escape");
  await expect(primary).toBeFocused();
  await page.getByRole("button", { name: "打开工单", exact: true }).click();
  await expect(drawer).toHaveAccessibleName(order.id + " 工单详情");
  await drawer.getByRole("link", { name: /前往决策中心/ }).click();
  await expect(page).toHaveURL("/decisions");
});

test("authorized demo follows the approved plan through tasks and verified completion in memory", async ({
  page,
}) => {
  let data = initialServerWorkflowSnapshot();
  const commands: ServerWorkflowMutationRequest[] = [];
  await page.route("**/api/workflow/WT-023", (route) => {
    if (route.request().method() === "POST") {
      const command: ServerWorkflowMutationRequest = route.request().postDataJSON();
      data = applyServerWorkflowMutation(data, command, new Date().toISOString());
      commands.push(command);
    }
    return route.fulfill({ json: { data, meta: { writable: true, persistence: "d1" } } });
  });
  await page.goto("/decisions");
  const approve = page.getByRole("button", { name: "批准方案", exact: true });
  await expect(approve).toBeEnabled();
  await page.locator(".alternative-card").first().click();
  await page.getByRole("textbox", { name: "审批理由" }).fill("现场与班组已确认，使用方案 A");
  await approve.click();
  await expect(page.locator(".decision-approved-result")).toContainText("ALT-0823-A 已批准");
  await page.goto("/work-orders?workOrder=" + data.workOrder.id);
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("link", { name: /授权此工单/ })).toHaveCount(0);
  await drawer.getByRole("button", { name: "开始执行" }).click();
  await expect(drawer.getByRole("button", { name: /完成任务/ })).toBeDisabled();
  const tasks = drawer.getByRole("checkbox");
  for (const [i, task] of data.workOrder.tasks.entries()) {
    await expect(drawer.locator(".task-checklist label").nth(i)).toContainText(task.title);
    await tasks.nth(i).check();
    await expect.poll(() => data.workOrder.completedTaskCount).toBe(i + 1);
  }
  await drawer.getByRole("button", { name: "完成并回写" }).click();
  await expect(drawer.getByRole("button", { name: "闭环已完成" })).toBeDisabled();
  await expect.poll(() => data.workOrder.status).toBe("completed");
  expect(commands.map((c) => c.action)).toEqual([
    "approve",
    "start-work-order",
    ...data.workOrder.tasks.map(() => "set-task-completion"),
    "complete-work-order",
  ]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".featured-work-order")).toContainText("案例已沉淀");
  await page.getByRole("button", { name: "查看结果", exact: true }).click();
  await expect(drawer.locator("input:checked")).toHaveCount(data.workOrder.totalTaskCount);
});

test("desktop uses four cards and eight data columns, mobile confines scrolling to the ledger", async ({
  page,
}) => {
  await openLedger(page);
  const cards = page.locator(".work-order-summary button");
  const positions = () =>
    cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  for (const width of [1440, 1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBe(0);
    await expect.poll(async () => new Set(await positions()).size).toBe(width > 1000 ? 1 : 2);
    if (width > 1000) {
      await expect(page.locator("th:not([data-column=select])")).toHaveCount(8);
      await expect
        .poll(() =>
          page
            .locator("table")
            .evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth),
        )
        .toBe(0);
    } else {
      await page.getByRole("button", { name: "打开工单", exact: true }).click();
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await drawer.getByRole("button", { name: "关闭", exact: true }).click();
    }
  }
});
