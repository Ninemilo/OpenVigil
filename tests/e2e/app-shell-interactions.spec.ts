import { expect, test } from "@playwright/test";

test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

test("shell search preserves keyboard navigation, focus return and the read-only action link", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  // This hydration marker stays in the DOM but is hidden at the desktop viewport.
  await expect(page.getByRole("button", { name: "打开导航", includeHidden: true })).toBeEnabled();
  const searchButton = page.getByRole("button", { name: "打开全局搜索" });
  await searchButton.focus();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "OpenVigil 快捷命令" });
  const input = page.getByRole("textbox", { name: "搜索快捷命令" });
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill("  wt-064  ");
  await expect(dialog.locator("a.command-item")).toHaveCount(1);
  await expect(dialog.locator("a.command-item")).toHaveAttribute("href", "/turbines/WT-064");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(searchButton).toBeFocused();

  await searchButton.click();
  await expect(input).toHaveValue("  wt-064  ");
  await input.fill("no-such-object-583279");
  await expect(dialog.getByText("没有找到相关对象")).toBeVisible();
  await input.fill("");
  await page.keyboard.press("ArrowDown");
  await expect(dialog.locator(".command-item--active")).toHaveAttribute(
    "href",
    "/work-orders?turbineId=WT-023&intent=create",
  );
  await page.keyboard.press("ArrowUp");
  await expect(dialog.locator(".command-item--active")).toHaveAttribute("href", "/missions");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/work-orders\?turbineId=WT-023&intent=create$/);
});

test("notification toggle and Escape preserve the original three demo links", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "打开导航", includeHidden: true })).toBeEnabled();
  const toggle = page.getByRole("button", { name: "通知", exact: true });
  const popover = page.locator(".notification-popover");
  await expect(popover).toHaveCount(0);
  await toggle.click();
  await expect(popover.getByText("3 条未读")).toBeVisible();
  await expect(popover.locator("a")).toHaveCount(3);
  const links = await popover
    .locator("a")
    .evaluateAll((items) => items.map((item) => item.getAttribute("href")));
  expect(links).toEqual(["/missions/MISSION-2026-0823", "/alarms", "/agents"]);
  await toggle.click();
  await expect(popover).toHaveCount(0);
  await toggle.click();
  await expect(popover).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 700 });
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await toggle.click();
  await expect(popover).toBeInViewport({ ratio: 1 });
  const topbarBottom = await page
    .locator("header.topbar")
    .evaluate((element) => element.getBoundingClientRect().bottom);
  await expect
    .poll(async () => (await popover.boundingBox())?.y ?? -1)
    .toBeGreaterThanOrEqual(topbarBottom);
  await toggle.click();
  await expect(popover).toHaveCount(0);
});

test("dashboard shortcuts and navigation groups lead to the existing workspaces", async ({
  page,
}) => {
  await page.goto("/");
  const actions = page.locator(".page-header__actions");
  await expect(actions.locator(".button")).toHaveText([/风场矩阵/, "生成日报", /追踪 WT-023/]);
  await expect(actions.getByRole("link", { name: /风场矩阵/ })).toHaveAttribute(
    "href",
    "/wind-farms",
  );
  await expect(page.getByRole("link", { name: "运行日历" })).toHaveAttribute(
    "href",
    "/work-orders",
  );
  const report = page.waitForEvent("download");
  await actions.getByRole("button", { name: "生成日报" }).click();
  expect((await report).suggestedFilename()).toMatch(/^openvigil-daily-report-.*\.csv$/);
  const group = page.getByRole("button", { name: "运维执行" });
  const workOrders = page.locator(".sidebar__nav a[href='/work-orders']");
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await group.click();
  await expect(workOrders).toBeVisible();
  await group.click();
  await expect(workOrders).toBeHidden();
  await actions.getByRole("link", { name: /追踪 WT-023/ }).click();
  await expect(page).toHaveURL(/\/missions\/MISSION-2026-0823$/);
  await expect(page.locator("main h1")).toContainText("MISSION-2026-0823");
});

test("alarm pills filter the actual rows and the featured shortcut opens a detail drawer", async ({
  page,
}) => {
  await page.goto("/alarms");
  const filters = page.getByRole("group", { name: "按告警严重度筛选" });
  await filters.getByRole("button", { name: "次要" }).click();
  const rows = page.locator("tbody tr");
  await expect(rows.first()).toContainText("次要");
  await expect(rows.filter({ hasNotText: "次要" })).toHaveCount(0);
  await page.getByRole("button", { name: "清除筛选" }).click();
  await expect(filters.getByRole("button", { name: "全部" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: /查看 WT-023 告警详情/ }).click();
  await expect(page.getByRole("dialog")).toContainText("WT-023");
});
