import { expect, test } from "@playwright/test";

test.describe("navigation language", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });
  test("the globe translates navigation in place and remembers the choice across routes", async ({
    page,
  }) => {
    await page.goto("/structural");
    const language = page.locator("header.topbar .topbar-language");
    const path = page.locator(".topbar-path");
    const nav = page.locator(".sidebar__nav");
    const group = nav.getByRole("button", { name: "运维执行" });
    await expect(language).toBeEnabled();
    await expect(language).toHaveText("中");
    await group.click();
    await page.getByRole("button", { name: "预览试点字段布局" }).click();
    await page.getByLabel("选择授权机组").selectOption("HT-PILOT-01");
    await language.press("Enter");
    await expect(language).toHaveText("EN");
    await expect(language).toBeFocused();
    await expect(nav.getByRole("button", { name: "Execution" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Hybrid Tower");
    await expect(path).toHaveText("Assets / Hybrid Tower");
    await expect(page.getByLabel("选择授权机组")).toHaveValue("HT-PILOT-01");
    await nav.getByRole("link", { name: "Health Matrix" }).click();
    await expect(page).toHaveURL(/\/health$/);
    await expect(path).toHaveText("Assets / Health Matrix");
    await page.reload();
    await expect(language).toHaveText("EN");
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Health Matrix");
    await language.click();
    await expect(nav.locator('[aria-current="page"]')).toHaveText("设备健康");
    await page.reload();
    await expect(language).toBeEnabled();
    await expect(language).toHaveText("中");
  });

  test("small screens keep a tappable language control and the translated navigation drawer", async ({
    page,
  }) => {
    await page.goto("/structural");
    const control = page.locator(".topbar-language");
    await expect(control).toBeEnabled();
    for (const width of [1280, 768, 461, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const occupied = await page.evaluate(() => {
        const context = document.querySelector(".live-context")!.getBoundingClientRect();
        const tools = document.querySelector(".topbar__right")!.getBoundingClientRect();
        return context.bottom > tools.top && context.right > tools.left;
      });
      expect(occupied, "top bar overlap at " + width).toBe(false);
      for (const selector of [
        ".global-search",
        ".topbar-language",
        ".topbar-guide",
        ".topbar .user-menu",
      ]) {
        const item = page.locator(selector);
        await expect(item).toBeInViewport({ ratio: 1 });
        if (width < 768) {
          const bounds = (await item.boundingBox())!;
          expect(bounds.height).toBeGreaterThanOrEqual(44);
          expect(bounds.width).toBeGreaterThanOrEqual(44);
        }
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
    }
    await control.click();
    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation drawer" });
    await expect(drawer.getByRole("link", { name: "Hybrid Tower" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(control).toHaveText("EN");
    await control.click();
    await expect(page.getByRole("button", { name: "打开导航" })).toBeVisible();
  });
});

test("production language changes preserve authorized links and asset scope", async ({ page }) => {
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": "user-field",
    "oai-authenticated-user-email": "field@example.com",
  });
  await page.route("**/api/backend/turbines?*", (route) =>
    route.fulfill({
      json: { turbines: [{ turbine_id: "TOWER-7", model: "Field asset" }], next_cursor: null },
    }),
  );
  await page.goto("/structural");
  await expect(page.getByLabel("选择授权机组").locator("option")).toHaveCount(2);
  const links = page.locator(".sidebar__nav a");
  const targets = () =>
    links.evaluateAll((items) => items.map((item) => item.getAttribute("href")));
  await expect(page.locator("[data-authenticated-subject]")).toBeVisible();
  await expect(page.locator('.sidebar__nav a[href="/structural"]')).toBeVisible();
  const before = await targets();
  expect(before).not.toContain("/turbines/WT-023");
  await page.locator(".topbar-language").click();
  await expect(page.locator('.sidebar__nav a[href="/structural"]')).toHaveText("Hybrid Tower");
  await expect(page.locator(".farm-switcher")).toContainText("Farm directory");
  expect(await targets()).toEqual(before);
  const assets = page.getByLabel("选择授权机组");
  await expect(assets).toHaveValue("");
  await expect(assets.locator("option").last()).toHaveAttribute("value", "TOWER-7");
  await expect(page.locator(".sidebar")).not.toContainText("East China Offshore");
});
