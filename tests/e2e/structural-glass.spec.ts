import { expect, test } from "@playwright/test";

test.describe("demo hybrid tower workspace", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("a sample stays out of structural queries and commands and resets to no measured data", async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (/^\/api\/backend\/(?:turbines|missions|structural-)/.test(path)) requests.push(path);
    });
    await page.goto("/structural");
    const field = page.getByLabel("选择授权机组");
    const preview = page.getByRole("button", { name: "预览试点字段布局" });
    const empty = page.getByRole("heading", { name: "尚无实测结构数据" });
    const cards = page.getByRole("region", { name: "试点字段示例" });
    await expect(empty).toBeVisible();
    await expect(field).toBeDisabled();
    await expect(field.locator("option")).toHaveCount(1);
    await expect(
      page.getByRole("group", { name: "机组分页" }).locator("button:disabled"),
    ).toHaveCount(3);
    await preview.press("Enter");
    await expect(empty).toHaveCount(0);
    await expect(cards.locator(".status-badge")).toHaveText(["示例", "示例", "示例"]);
    await expect(cards.locator("strong")).toHaveText(["0.241 Hz", "1,420 kN", "待提交"]);
    await field.selectOption("HT-PILOT-01");
    await expect(field).toHaveValue("HT-PILOT-01");
    await expect(page.getByLabel("采集操作")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "提交结构复核" })).toHaveCount(0);
    const close = page.getByRole("button", { name: "恢复空状态" });
    await expect(close).toHaveAttribute("aria-expanded", "true");
    await close.click();
    await expect(empty).toBeVisible();
    await expect(cards).toHaveCount(0);
    await expect(field).toBeDisabled();
    await expect(field).toHaveValue("");
    await expect(preview).toHaveAttribute("aria-expanded", "false");
    await preview.click();
    await expect(field).toHaveValue("");
    await expect(cards).toBeVisible();
    expect(requests).toEqual([]);
  });

  test("guide opens the review chapter and cards reflow without clipping controls", async ({
    page,
  }) => {
    await page.goto("/structural");
    const guide = page.getByRole("link", { name: "查看混塔复核指南" });
    const preview = page.getByRole("button", { name: "预览试点字段布局" });
    const title = page.getByRole("heading", { name: "混塔结构工作台" });
    await expect(guide).toBeVisible();
    const heading = (await title.boundingBox())!;
    const action = (await guide.boundingBox())!;
    expect(action.x).toBeGreaterThan(heading.x + heading.width);
    await preview.click();
    const cards = page.getByRole("region", { name: "试点字段示例" }).locator("h3");
    await expect(cards).toHaveCount(3);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      const rows = await cards.evaluateAll(
        (items) => new Set(items.map((item) => item.getBoundingClientRect().top)).size,
      );
      expect(rows).toBe(width >= 768 ? 1 : 3);
      if (width < 768) {
        for (const control of [
          guide,
          page.getByRole("button", { name: "恢复空状态" }),
          page.getByLabel("选择授权机组"),
        ]) {
          expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      }
    }
    await guide.click();
    await expect(page).toHaveURL(/\/guide\/structural-review$/);
    await expect(page.getByRole("heading", { name: "混塔结构复核", exact: true })).toBeVisible();
    await expect(page.locator("article")).toContainText("预览试点字段布局");
    await page.getByRole("link", { name: "打开混塔结构", exact: true }).click();
    await expect(page).toHaveURL(/\/structural$/);
    await expect(preview).toBeVisible();
  });
});

test.describe("production hybrid tower workspace", () => {
  test.use({
    extraHTTPHeaders: {
      "x-e2e-runtime": "production",
      "oai-authenticated-user-id": "user-manager",
      "oai-authenticated-user-email": "manager@example.com",
    },
  });
  test("asset errors and an empty scope never expose pilot examples", async ({ page }) => {
    let fail = true;
    await page.route("**/api/backend/turbines?*", (route) =>
      route.fulfill(
        fail
          ? { status: 503, json: { error: { code: "UNAVAILABLE", message: "机组服务暂不可用" } } }
          : { json: { turbines: [], next_cursor: null } },
      ),
    );
    await page.goto("/structural");
    const main = page.getByRole("main");
    const select = main.getByLabel("选择授权机组");
    await expect(main).toContainText("机组服务暂不可用");
    await expect(main.getByRole("button", { name: "预览试点字段布局" })).toHaveCount(0);
    await expect(main.locator("#structural-preview")).toHaveCount(0);
    fail = false;
    await main.getByRole("button", { name: "重试", exact: true }).click();
    await expect(main).toContainText("当前权限范围内暂无机组。");
    await expect(select.locator("option")).toHaveText(["请选择机组"]);
    await expect(main).not.toContainText("HT-PILOT-01");
    await expect(main).not.toContainText("0.241 Hz");
    await expect(main.getByRole("button", { name: "机组下页" })).toBeDisabled();
  });
});
