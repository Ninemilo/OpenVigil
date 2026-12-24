import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Request } from "@playwright/test";
import type { ResourceCenterSnapshot } from "../../lib/types";

type Ledger = Omit<ResourceCenterSnapshot, "snapshotAt">;
const service = "/api/resources";
const featured = "WO-20260823-017";
const workspace = (page: Page) => page.locator('[data-workspace="resources"]');
const tab = (page: Page, name: string) => workspace(page).getByRole("tab", { name });
const panel = (page: Page) => workspace(page).getByRole("tabpanel");

async function openDemo(page: Page): Promise<Ledger> {
  const read = page.waitForResponse(service);
  await page.goto("/resources");
  const response = await read;
  expect(response.ok()).toBeTruthy();
  const { data }: { data: Ledger } = await response.json();
  return data;
}

test.describe("Resource ledger", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("summary, work order filter and refresh follow the full ledger", async ({ page }) => {
    const data = await openDemo(page);
    const root = workspace(page);
    const summary = root.getByRole("region", { name: "资源摘要" });
    const time = data.weatherWindows.find((item) => item.suitability === "suitable")!;
    const available = data.vessels.filter((item) => item.availability === "available").length;
    await expect(summary.locator("article strong")).toHaveText([
      String(data.spareParts.length),
      String(data.crews.length),
      `${available} / ${data.vessels.length}`,
      new Date(time.startsAt).toLocaleTimeString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour: "2-digit",
        minute: "2-digit",
      }),
    ]);
    await expect(root.getByRole("button", { name: "提交库存调整" })).toHaveCount(0);
    const filtered = await page.request.get(service + "?workOrderId=" + featured);
    expect(filtered.ok()).toBeTruthy();
    const { data: reserved }: { data: Ledger } = await filtered.json();
    await root.getByRole("button", { name: "只看本工单" }).click();
    const rows = panel(page).locator("tbody tr");
    await expect(rows).toHaveCount(reserved.spareParts.length);
    for (const item of reserved.spareParts) {
      const row = rows.filter({ hasText: item.partNumber });
      await expect(row.getByRole("link", { name: featured })).toHaveAttribute(
        "href",
        "/work-orders?workOrder=" + featured,
      );
    }
    for (const [name, items] of [
      ["维护班组", reserved.crews],
      ["作业船舶", reserved.vessels],
      ["专业工具", reserved.tools],
    ] as const) {
      await tab(page, name).click();
      await expect(panel(page).getByRole("article")).toHaveCount(items.length);
      for (const item of items) await expect(panel(page)).toContainText(item.name);
    }
    const read = page.waitForResponse(service);
    await root.getByRole("button", { name: "刷新台账" }).click();
    expect((await read).ok()).toBeTruthy();
    await expect(panel(page).getByRole("article")).toHaveCount(reserved.tools.length);
    await root.getByRole("button", { name: "显示全部资源" }).click();
    await expect(panel(page).getByRole("article")).toHaveCount(data.tools.length);
    await root.getByRole("link", { name: "查看工单" }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(featured + " 工单详情");
  });

  test("search and keyboard tabs expose all crews, vessels, tools and weather details", async ({
    page,
  }) => {
    const data = await openDemo(page);
    const search = workspace(page).getByLabel("搜索资源", { exact: true });
    const cards = panel(page).getByRole("article");
    await search.fill("no-such-resource");
    await expect(workspace(page)).toContainText("没有匹配资源");
    await search.clear();
    await tab(page, "备件库存").press("ArrowRight");
    await expect(tab(page, "维护班组")).toHaveAttribute("aria-selected", "true");
    for (const [name, items, query, detail] of [
      ["维护班组", data.crews, data.crews[0].specialties[0], data.crews[0].certifications[0]],
      ["作业船舶", data.vessels, data.vessels[0].berth, data.vessels[0].maxWaveHeightM + " m"],
      ["专业工具", data.tools, data.tools[0].name.toLowerCase(), data.tools[0].location],
    ] as const) {
      await tab(page, name).click();
      await expect(cards).toHaveCount(items.length);
      for (const item of items) {
        const card = cards.filter({ hasText: item.name });
        await expect(card).toBeVisible();
        if (item.assignedWorkOrderId)
          await expect(card.getByRole("link", { name: item.assignedWorkOrderId })).toHaveAttribute(
            "href",
            "/work-orders?workOrder=" + item.assignedWorkOrderId,
          );
      }
      await search.fill(query);
      await expect(cards).toHaveCount(1);
      await expect(cards).toContainText(items[0].name);
      await expect(cards).toContainText(detail);
      await search.clear();
    }
    await tab(page, "天气窗口").click();
    await expect(cards).toHaveCount(data.weatherWindows.length);
    for (const item of data.weatherWindows) {
      await search.fill(item.id);
      await expect(cards).toHaveCount(1);
      await expect(cards).toContainText(item.reason);
      for (const value of [
        item.windSpeedMps + " m/s",
        item.waveHeightM + " m",
        item.visibilityKm + " km",
        item.precipitationMm + " mm",
        item.lightningRisk.toUpperCase(),
        item.temperatureC + "°C",
      ])
        await expect(cards).toContainText(value);
    }
    await workspace(page).getByRole("link", { name: "打开工单调度" }).click();
    await expect(page).toHaveURL("/work-orders");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("工单中心");
  });

  test("inventory retains sorting, paging, column visibility, selection, CSV and clipboard", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { spareParts } = await openDemo(page);
    const root = workspace(page);
    const rows = root.locator("tbody tr");
    await expect(rows).toHaveCount(6);
    await expect(rows.first().locator('[data-column="available"]')).toHaveText(
      String(Math.min(...spareParts.map((part) => part.available))),
    );
    await root.getByRole("button", { name: "下一页" }).click();
    await expect(rows).toHaveCount(spareParts.length - 6);
    await root.getByRole("button", { name: "上一页" }).click();
    await root.getByRole("button", { name: /在库/ }).click();
    const largest = [...spareParts].sort((a, b) => b.onHand - a.onHand)[0];
    await expect(rows.first()).toContainText(largest.partNumber);
    const menu = root.locator("summary").filter({ hasText: "列显示" });
    await menu.click();
    const location = root.getByRole("checkbox", { name: "库位", exact: true });
    await location.uncheck();
    await expect(root.getByRole("button", { name: /库位/ })).toHaveCount(0);
    await location.check();
    await menu.click();
    const local = root.getByRole("searchbox", { name: "搜索表格" });
    await local.fill(spareParts[0].id);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(spareParts[0].warehouse);
    await local.clear();
    const chosen = spareParts.slice(0, 2);
    for (const item of chosen)
      await rows.filter({ hasText: item.partNumber }).getByRole("checkbox").check();
    const download = page.waitForEvent("download");
    await root.getByRole("button", { name: "导出 CSV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("openvigil-spare-parts.csv");
    const csv = await readFile(await file.path(), "utf8");
    expect(csv.trim().split(/\r?\n/)).toHaveLength(chosen.length + 1);
    for (const item of chosen)
      for (const value of [
        item.id,
        item.partNumber,
        item.warehouse,
        item.status,
        ...item.reservedForWorkOrderIds,
      ])
        expect(csv).toContain(value);
    const copy = root.getByRole("button", { name: "复制备件编号" });
    await copy.click();
    await expect
      .poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).split(/\r?\n/)))
      .toEqual(chosen.map((item) => item.partNumber));
    await expect(copy).toBeDisabled();
    const other = spareParts.find((part) =>
      part.reservedForWorkOrderIds.some((id) => id !== featured),
    )!;
    const order = other.reservedForWorkOrderIds[0];
    await root.getByLabel("搜索资源", { exact: true }).fill(other.partNumber);
    await expect(rows).toHaveCount(1);
    await rows.getByRole("link", { name: order }).press("Enter");
    await expect(page.getByRole("dialog")).toHaveAccessibleName(order + " 工单详情");
  });

  test("the desktop summary and card grid collapse without overflowing on mobile", async ({
    page,
  }) => {
    await openDemo(page);
    const columns = (selector: string) =>
      workspace(page)
        .locator(selector)
        .evaluateAll(
          (cards) =>
            cards.filter(
              (card) => card.getBoundingClientRect().top === cards[0].getBoundingClientRect().top,
            ).length,
        );
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => columns('[aria-label="资源摘要"] article'))
        .toBe(width === 1440 ? 4 : 2);
      for (const name of ["备件库存", "专业工具"]) {
        await tab(page, name).click();
        if (name === "备件库存") {
          const columnsMenu = panel(page).locator("summary").filter({ hasText: "列显示" });
          await columnsMenu.click();
          await expect(panel(page).locator("details > div")).toBeInViewport({ ratio: 1 });
          await columnsMenu.click();
        }
        if (name === "专业工具")
          await expect
            .poll(() => columns('[role="tabpanel"] article'))
            .toBe(width === 1440 ? 3 : 1);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
          .toBe(0);
      }
    }
  });
});

async function productionLedger(page: Page, subject: "user-field" | "user-manager") {
  const sample = await page.request.get(service, { headers: { "x-e2e-runtime": "demo" } });
  expect(sample.ok()).toBeTruthy();
  const { data }: { data: Ledger } = await sample.json();
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": subject,
    "oai-authenticated-user-email": subject + "@example.com",
  });
  const part = {
    ...data.spareParts[0],
    id: "SP-901",
    partNumber: "PART-901",
    name: "生产台账轴承",
    reservedForWorkOrderIds: ["WO-901"],
  };
  const source = {
    ...data.crews[0],
    assignedMissionId: "MISSION-901",
    assignedWorkOrderId: "WO-901",
  };
  const target = data.crews.find((item) => item.availability === "available")!;
  const vessel = data.vessels.find((item) => item.availability === "available")!;
  const ledger = {
    spareParts: [part],
    crews: [source, target],
    vessels: [vessel],
    tools: [],
    weatherWindows: [],
  } satisfies Ledger;
  const meta = { count: 4, total: 4, snapshotAt: part.updatedAt, deterministic: false };
  await page.route("**/api/resources", (route) => route.fulfill({ json: { data: ledger, meta } }));
  return { ledger, part, source, target, vessel };
}

const command = (req: Request) => ({
  path: new URL(req.url()).pathname,
  method: req.method(),
  body: req.postDataJSON(),
  key: req.headers()["idempotency-key"],
});

test("a technician can retry failed production reads without seeing demo data or enabling writes", async ({
  page,
}) => {
  const { part } = await productionLedger(page, "user-field");
  let unavailable = true;
  await page.route("**/api/resources", (route) =>
    unavailable
      ? route.fulfill({
          status: 422,
          json: { error: { code: "RESOURCE_READ_FAILED", message: "资源台账暂不可读" } },
        })
      : route.fallback(),
  );
  await page.goto("/resources");
  const root = workspace(page);
  await expect(root.getByRole("alert")).toContainText("资源台账暂不可读", { timeout: 15000 });
  await expect(root).not.toContainText(featured);
  await expect(root.getByRole("table")).toHaveCount(0);
  unavailable = false;
  await root.getByRole("button", { name: "重试", exact: true }).click();
  await expect(root.getByRole("table")).toContainText(part.partNumber);
  await expect(root.getByRole("alert")).toHaveCount(0);
  await expect(root.getByRole("button", { name: "提交库存调整" })).toBeDisabled();
  await expect(root.getByRole("button", { name: "提交资源改派" })).toBeDisabled();
});

test("stock adjustment keeps failed edits and submits the version and exact quantity before reloading", async ({
  page,
}) => {
  const { ledger, part } = await productionLedger(page, "user-manager");
  const posts: ReturnType<typeof command>[] = [];
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/api/backend/resources/**", async (route) => {
    posts.push(command(route.request()));
    if (posts.length === 1)
      return route.fulfill({
        status: 409,
        json: { error: { code: "STALE_RESOURCE", message: "库存版本已变化" } },
      });
    await pending;
    ledger.spareParts = [
      {
        ...part,
        onHand: part.onHand + 30,
        available: part.available + 30,
        status: "in-stock",
        updatedAt: new Date().toISOString(),
      },
    ];
    await route.fulfill({ json: { data: { resource_id: part.id } } });
  });
  await page.goto("/resources");
  const root = workspace(page);
  const submit = root.getByRole("button", { name: "提交库存调整" });
  const delta = root.getByRole("spinbutton", { name: "数量变化" });
  const reason = root.getByRole("textbox", { name: "调整原因" });
  await expect(submit).toBeDisabled();
  await root.getByRole("combobox", { name: "备件" }).selectOption(part.id);
  await reason.fill("  仓库收货复核  ");
  for (const value of ["0", "1.5", "1000001"]) {
    await delta.fill(value);
    await expect(submit).toBeDisabled();
  }
  // A number input also accepts scientific notation. parseInt("3e1") would submit 3.
  await delta.fill("3e1");
  await submit.click();
  await expect(root.getByRole("alert")).toContainText("库存版本已变化");
  await expect(reason).toHaveValue("  仓库收货复核  ");
  await submit.click();
  try {
    await expect.poll(() => posts.length).toBe(2);
    await expect(submit).toBeDisabled();
    await expect(delta).toBeDisabled();
    await expect(root.getByRole("combobox", { name: "源资源" })).toBeDisabled();
  } finally {
    resume();
  }
  await expect(root.locator('tbody [data-column="available"]')).toHaveText(
    String(part.available + 30),
  );
  await expect(reason).toHaveValue("");
  await expect(root.getByRole("alert")).toHaveCount(0);
  expect(posts).toHaveLength(2);
  for (const post of posts)
    expect(post).toEqual({
      method: "POST",
      path: "/api/backend/resources/" + part.id + "/stock-adjustments",
      key: expect.any(String),
      body: { quantity_delta: 30, expected_updated_at: part.updatedAt, reason: "仓库收货复核" },
    });
});

test("reassignment only offers compatible available resources and refreshes the Mission reservation", async ({
  page,
}) => {
  const { ledger, source, target, vessel } = await productionLedger(page, "user-manager");
  const posts: ReturnType<typeof command>[] = [];
  await page.route("**/api/backend/resources/**", async (route) => {
    posts.push(command(route.request()));
    ledger.crews = [
      { ...source, availability: "available", assignedWorkOrderId: null, assignedMissionId: null },
      {
        ...target,
        availability: "reserved",
        assignedWorkOrderId: source.assignedWorkOrderId,
        assignedMissionId: source.assignedMissionId,
      },
    ];
    await route.fulfill({ json: { data: { mission_id: source.assignedMissionId } } });
  });
  await page.goto("/resources");
  const root = workspace(page);
  const from = root.getByRole("combobox", { name: "源资源" });
  const to = root.getByRole("combobox", { name: "目标资源" });
  const reason = root.getByRole("textbox", { name: "改派原因" });
  const submit = root.getByRole("button", { name: "提交资源改派" });
  await from.selectOption(source.id);
  await expect(to.getByRole("option", { name: vessel.name })).toHaveCount(0);
  await expect(to.getByRole("option", { name: source.name })).toHaveCount(0);
  await to.selectOption(target.id);
  await expect(submit).toBeDisabled();
  await reason.fill("  班组资质复核  ");
  await submit.click();
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  await expect(reason).toHaveValue("");
  await tab(page, "维护班组").click();
  const cards = panel(page).getByRole("article");
  await expect(cards.filter({ hasText: target.name })).toContainText(source.assignedWorkOrderId);
  await expect(cards.filter({ hasText: source.name })).not.toContainText(
    source.assignedWorkOrderId,
  );
  expect(posts).toEqual([
    {
      method: "POST",
      path: "/api/backend/resources/reassignments",
      key: expect.any(String),
      body: {
        mission_id: source.assignedMissionId,
        from_resource_id: source.id,
        to_resource_id: target.id,
        reason: "班组资质复核",
      },
    },
  ]);
});
