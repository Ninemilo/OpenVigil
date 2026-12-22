import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

test("fleet table keeps sorting, pagination, visibility, selected export and row activation", async ({
  page,
}) => {
  await page.goto("/wind-farms");
  await page.getByRole("button", { name: "列表视图" }).click();
  const ledger = page.locator(".data-table-card");
  const rows = ledger.locator("tbody > tr");
  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toContainText("WT-001");
  await ledger.getByRole("button", { name: "下一页" }).click();
  await expect(ledger.getByText(/第 2 \/ .* 页/)).toBeVisible();
  await expect(rows.first()).toContainText("WT-009");
  await ledger.getByRole("button", { name: /^机组/ }).click();
  await expect(ledger.getByText(/第 1 \/ .* 页/)).toBeVisible();
  await expect(rows.first()).toContainText("WT-064");

  await ledger.getByText("列显示", { exact: true }).click();
  await ledger.getByRole("checkbox", { name: "风速", exact: true }).uncheck();
  await expect(ledger.getByRole("columnheader", { name: /^风速/ })).toHaveCount(0);
  await ledger.getByText("列显示", { exact: true }).click();

  const selectPage = ledger.getByLabel("选择当前页全部记录");
  await selectPage.click();
  await expect(ledger.getByText(/已选择 8 条/)).toBeVisible();
  await selectPage.click();
  await ledger.getByLabel("选择记录 WT-064").press("Space");
  await expect(page.getByRole("dialog", { name: "WT-064 快速概览" })).toHaveCount(0);
  await expect(ledger.getByText(/已选择 1 条/)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    ledger.getByRole("button", { name: "导出 CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("openvigil-turbines.csv");
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv.split("\r\n")).toHaveLength(2);
  expect(csv).toContain('"WT-064"');

  const search = ledger.getByRole("searchbox", { name: "搜索表格" });
  await search.fill("WT-023");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("WT-023");
  await rows.first().press("Enter");
  await expect(page.getByRole("dialog", { name: "WT-023 快速概览" })).toBeVisible();
});
