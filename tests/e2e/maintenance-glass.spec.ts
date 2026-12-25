import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { MaintenancePlan } from "../../lib/maintenance-plan-data";

const service = "/api/maintenance-plans";
async function loadDemoPlans(page: Page): Promise<MaintenancePlan[]> {
  const response = await page.request.get(service + "?sort=start-asc&limit=50", {
    headers: { "x-e2e-runtime": "demo" },
  });
  expect(response.ok()).toBeTruthy();
  const { data }: { data: MaintenancePlan[] } = await response.json();
  return data;
}

const schedule = (page: Page) => page.getByRole("region", { name: "维护计划排程" });
const detail = (page: Page) => page.locator("#selected-plan");

test.describe("Maintenance calendar", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("the full ledger drives calendar days, selection, readiness, equipment and work order links", async ({
    page,
  }) => {
    const plans = await loadDemoPlans(page);
    await page.goto("/maintenance");
    const cards = schedule(page).getByRole("button", { name: /维护计划/ });
    const panel = detail(page);
    await expect(cards).toHaveCount(plans.length);
    await expect(schedule(page).locator("section > header")).toHaveCount(
      new Set(plans.map((p) => p.dayKey)).size,
    );
    await expect(page.getByRole("button", { name: "提交排期修订" })).toHaveCount(0);
    await expect(panel).toHaveAccessibleName("WO-20260823-017 计划详情");
    await expect(page.locator(".page-header__actions a")).toHaveText(["资源中心", "工单中心"]);
    for (const item of plans) {
      const button = cards.filter({ hasText: item.turbineId });
      await button.press("Enter");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(panel).toHaveAccessibleName(item.workOrderId + " 计划详情");
      await expect(panel).toContainText(item.issue);
      await expect(panel.getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        String(item.readinessPercent),
      );
      await expect(panel).toContainText(item.weather.reason);
      if (item.weather.id) await expect(panel).toContainText(item.weather.waveHeightM + " m");
      await expect(panel).toContainText(item.crew.label);
      for (const conflict of item.conflicts) await expect(panel).toContainText(conflict.message);
      await panel.locator("summary").click();
      for (const resource of [...item.vessels, ...item.spareParts, ...item.tools]) {
        await expect(panel.getByText(resource.label, { exact: true }).first()).toBeVisible();
        await expect(panel).toContainText(resource.detail);
      }
      await expect(panel.getByRole("link", { name: /查看机组/ })).toHaveAttribute(
        "href",
        "/turbines/" + item.turbineId,
      );
      await expect(panel.getByRole("link", { name: /在工单中心查看/ })).toHaveAttribute(
        "href",
        "/work-orders?workOrder=" + item.workOrderId,
      );
    }
    await panel.getByRole("link", { name: /在工单中心查看/ }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(
      plans.at(-1)!.workOrderId + " 工单详情",
    );
  });

  test("header and turbine shortcuts navigate to the matching workspaces", async ({ page }) => {
    for (const [name, path, title] of [
      ["资源中心", "/resources", "运维资源中心"],
      ["工单中心", "/work-orders", "工单中心"],
    ]) {
      await page.goto("/maintenance");
      await page.locator(".page-header__actions").getByRole("link", { name }).click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    }
    await page.goto("/maintenance");
    await detail(page).getByRole("link", { name: "查看机组" }).press("Enter");
    await expect(page).toHaveURL("/turbines/WT-023");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("WT-023");
  });

  test("filters update the request, schedule, selected plan and all five metrics", async ({
    page,
  }) => {
    const plans = await loadDemoPlans(page);
    const item = plans.find((p) => p.weather.state === "conditional")!;
    await page.goto("/maintenance");
    const controls = page.getByRole("region", { name: "维护计划筛选" });
    const metrics = page.getByRole("region", { name: "维护计划摘要" }).locator("article strong");
    const reset = controls.getByRole("button", { name: "清除" });
    await expect(reset).toBeDisabled();
    const filtered = page.waitForResponse((res) => {
      const url = new URL(res.url());
      return (
        url.pathname === service &&
        ["status", "team", "window", "risk", "q"].every((key) => url.searchParams.has(key))
      );
    });
    for (const [label, value] of [
      ["状态", item.status],
      ["风险", item.risk],
      ["班组", item.teamKey],
      ["窗口", item.weather.state],
    ]) {
      await controls.getByRole("combobox", { name: label }).selectOption(value);
    }
    await controls.getByRole("searchbox").fill(item.workOrderId);
    const response = await filtered;
    expect(response.ok()).toBeTruthy();
    expect(new URL(response.url()).searchParams.get("q")).toBe(item.workOrderId);
    await expect(metrics).toHaveText(["1", "0", "0", item.readinessPercent + "%", "—"]);
    await expect(detail(page)).toContainText(item.issue);
    await controls.getByRole("searchbox").fill("no-such-work-order");
    await expect(schedule(page)).toContainText("没有匹配计划");
    await expect(detail(page)).toHaveCount(0);
    await reset.click();
    await expect(metrics).toHaveText([String(plans.length), "2", "1", "72%", "8月14日周五"]);
    await expect(reset).toBeDisabled();
  });

  test("the list retains local search, paging, sorting, column visibility, selection and exports", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const items = await loadDemoPlans(page);
    await page.goto("/maintenance");
    await page.getByRole("button", { name: "列表", exact: true }).click();
    const table = schedule(page).getByRole("table");
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(6);
    await page.getByRole("button", { name: "下一页" }).click();
    await expect(rows).toHaveCount(items.length - 6);
    await page.getByRole("button", { name: "上一页" }).click();
    const readiness = table.getByRole("button", { name: /就绪度/ });
    await readiness.click();
    const max = Math.max(...items.map((p) => p.readinessPercent));
    await expect(rows.first()).toContainText(max + "%");
    const menu = schedule(page).getByTitle("列显示");
    await menu.click();
    const hints = schedule(page).getByRole("checkbox", { name: "提示", exact: true });
    await hints.uncheck();
    await expect(table.getByRole("button", { name: /提示/ })).toHaveCount(0);
    await hints.check();
    await menu.click();
    const chosen = items[0];
    await schedule(page).getByRole("searchbox").fill(chosen.workOrderId);
    await expect(rows).toHaveCount(1);
    await rows.first().press("Enter");
    await expect(detail(page)).toHaveAccessibleName(chosen.workOrderId + " 计划详情");
    await rows.first().getByRole("checkbox").check();
    const downloaded = page.waitForEvent("download");
    await schedule(page).getByRole("button", { name: "导出 CSV" }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe("openvigil-maintenance-plans.csv");
    const csv = await readFile(await file.path(), "utf8");
    expect(csv.trim().split(/\r?\n/)).toHaveLength(2);
    expect(csv).toContain(chosen.workOrderId);
    await schedule(page).getByRole("button", { name: "复制工单编号" }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(chosen.workOrderId);
    await page.getByRole("button", { name: "日历", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "查看 " + chosen.workOrderId + " 维护计划" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  test("wide layouts show four dates per row and narrow layouts link to the selected plan", async ({
    page,
  }) => {
    await page.goto("/maintenance");
    for (const width of [1440, 1280, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBe(0);
      if (width >= 1280) {
        const dates = schedule(page).locator("section > header");
        await expect(dates).toHaveCount(6);
        await expect
          .poll(() =>
            dates.evaluateAll(
              (els) =>
                els.filter((e) => e.getBoundingClientRect().y === els[0].getBoundingClientRect().y)
                  .length,
            ),
          )
          .toBe(4);
      } else {
        await schedule(page)
          .getByRole("link", { name: /查看 WT-023 计划详情/ })
          .click();
        await expect(detail(page).getByRole("heading", { name: "WT-023" })).toBeInViewport();
        await detail(page).getByRole("link", { name: "返回维护排程" }).click();
        await expect(schedule(page).getByRole("heading")).toBeInViewport();
      }
    }
  });
});

async function productionPlan(page: Page, subject: string) {
  const [sample] = await loadDemoPlans(page);
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": subject,
    "oai-authenticated-user-email": subject + "@example.com",
  });
  const plan: MaintenancePlan = {
    ...sample,
    id: "PLAN-TEST-A",
    workOrderId: "WO-TEST-A",
    turbineId: "WT-991",
    issue: "生产台账排程测试",
    status: "ready",
    readOnly: false,
    source: "postgresql-governed-schedule",
    updatedAt: new Date().toISOString(),
  };
  return plan;
}

const envelope = (data: MaintenancePlan[]) => ({
  data,
  meta: {
    model: { notice: "排程测试台账" },
    total: data.length,
    count: data.length,
    filteredTotal: data.length,
  },
});

test("a field technician can read the schedule after a failed read, without demo fallback or writes", async ({
  page,
}) => {
  const plan = await productionPlan(page, "user-field");
  let failed = true;
  await page.route("**/api/maintenance-plans?*", (route) =>
    failed
      ? route.fulfill({
          status: 422,
          json: { error: { code: "SNAPSHOT_UNAVAILABLE", message: "排程快照暂不可读" } },
        })
      : route.fulfill({ json: envelope([plan]) }),
  );
  await page.goto("/maintenance");
  const workspace = page.locator("[data-workspace=maintenance]");
  await expect(workspace.getByRole("alert")).toContainText("排程快照暂不可读", { timeout: 15000 });
  await expect(workspace).not.toContainText("WT-023");
  await expect(detail(page)).toHaveCount(0);
  failed = false;
  await workspace.getByRole("button", { name: "重试", exact: true }).click();
  await expect(detail(page)).toContainText(plan.issue);
  await expect(workspace.getByRole("alert")).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: "提交排期修订" })).toHaveCount(0);
});

test("the schedule editor posts the selected version once, preserves failed edits and reloads after success", async ({
  page,
}) => {
  let plan = await productionPlan(page, "user-manager");
  let resume!: () => void;
  const hold = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const posts: unknown[] = [];
  await page.route("**/api/maintenance-plans?*", (route) =>
    route.fulfill({ json: envelope([plan]) }),
  );
  await page.route("**/api/backend/work-orders/*/schedule", async (route) => {
    const request = route.request();
    posts.push({
      path: new URL(request.url()).pathname,
      method: request.method(),
      body: request.postDataJSON(),
      key: request.headers()["idempotency-key"],
    });
    if (posts.length === 1)
      return route.fulfill({
        status: 409,
        json: { error: { code: "WINDOW_INVALID", message: "请调整天气窗口" } },
      });
    await hold;
    plan = {
      ...plan,
      issue: "更新时间已核对",
      assignedTeam: "现场一组",
      updatedAt: new Date().toISOString(),
    };
    await route.fulfill({ json: { data: { work_order_id: plan.workOrderId } } });
  });
  await page.goto("/maintenance");
  const submit = page.getByRole("button", { name: "提交排期修订" });
  const team = page.getByRole("textbox", { name: "执行班组" });
  const reason = page.getByRole("textbox", { name: "变更原因" });
  await expect(team).toHaveValue(plan.assignedTeam);
  await expect(submit).toBeDisabled();
  await team.fill("  现场一组  ");
  await reason.fill("  复核天气窗口  ");
  await page.getByLabel("计划开始", { exact: true }).fill("2026-08-19T12:00");
  await page.getByLabel("截止时间", { exact: true }).fill("2026-08-19T11:00");
  await expect(submit).toBeDisabled();
  await page.getByLabel("截止时间", { exact: true }).fill("2026-08-19T15:00");
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("请调整天气窗口");
  await expect(reason).toHaveValue("  复核天气窗口  ");
  await submit.click();
  try {
    await expect.poll(() => posts.length).toBe(2);
    await expect(submit).toBeDisabled();
    await expect(team).toBeDisabled();
    expect(posts[1]).toEqual({
      path: "/api/backend/work-orders/" + plan.workOrderId + "/schedule",
      method: "POST",
      key: expect.any(String),
      body: {
        planned_start: await page.evaluate(() => new Date("2026-08-19T12:00").toISOString()),
        deadline: await page.evaluate(() => new Date("2026-08-19T15:00").toISOString()),
        assigned_team: "现场一组",
        expected_updated_at: plan.updatedAt,
        reason: "复核天气窗口",
      },
    });
  } finally {
    resume();
  }
  await expect(detail(page)).toContainText("更新时间已核对");
  await expect(reason).toHaveValue("");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(posts).toHaveLength(2);
});

test("switching work orders isolates drafts and late errors while a write is pending", async ({
  page,
}) => {
  const first = await productionPlan(page, "user-manager");
  const second = {
    ...first,
    id: "PLAN-TEST-B",
    workOrderId: "WO-TEST-B",
    turbineId: "WT-992",
    assignedTeam: "海上二组",
    updatedAt: new Date(Date.parse(first.updatedAt) + 1000).toISOString(),
  };
  await page.route("**/api/maintenance-plans?*", (route) =>
    route.fulfill({ json: envelope([first, second]) }),
  );
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes: string[] = [];
  await page.route("**/api/backend/work-orders/*/schedule", async (route) => {
    const request = route.request();
    writes.push(new URL(request.url()).pathname);
    if (writes.length === 1) await pending;
    await route.fulfill({
      status: 409,
      json: { error: { code: "STALE_PLAN", message: "排期版本已过期" } },
    });
  });
  await page.goto("/maintenance");
  const select = (plan: MaintenancePlan) =>
    schedule(page)
      .getByRole("button", { name: `查看 ${plan.workOrderId} 维护计划` })
      .click();
  const team = page.getByRole("textbox", { name: "执行班组" });
  const reason = page.getByRole("textbox", { name: "变更原因" });
  const submit = page.getByRole("button", { name: "提交排期修订" });
  const error = page.getByText("排期版本已过期");
  await expect(team).toHaveValue(first.assignedTeam);
  await team.fill("工单一临时班组");
  await reason.fill("核对第一张工单");
  await submit.click();
  try {
    await expect.poll(() => writes.length).toBe(1);
    await select(second);
    await expect(team).toHaveValue(second.assignedTeam);
    await expect(reason).toHaveValue("");
    await expect(team).toBeDisabled();
    await select(first);
    await expect(team).toBeDisabled();
    await select(second);
  } finally {
    release();
  }
  await expect(team).toBeEnabled();
  await expect(error).toHaveCount(0);
  await select(first);
  await expect(error).toBeVisible();
  await select(second);
  await expect(error).toHaveCount(0);
  await reason.fill("核对第二张工单");
  await submit.click();
  await expect(error).toBeVisible();
  await expect(reason).toHaveValue("核对第二张工单");
  await select(first);
  await expect(error).toHaveCount(0);
  await expect(reason).toHaveValue("");
  await expect(team).toHaveValue(first.assignedTeam);
  expect(writes).toEqual(
    [first, second].map((plan) => `/api/backend/work-orders/${plan.workOrderId}/schedule`),
  );
});
