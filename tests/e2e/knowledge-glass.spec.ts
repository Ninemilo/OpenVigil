import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Response } from "@playwright/test";
import type { KnowledgeAssistantAnswer } from "../../lib/knowledge-assistant";
import type { KnowledgeDocument } from "../../lib/types";

const catalogPath = "/api/knowledge-documents";
const assistantPath = "/api/knowledge-assistant";
const workspace = (page: Page) => page.locator('[data-workspace="knowledge"]');
const assistant = (page: Page) => page.getByRole("complementary", { name: "知识助手" });
const summary = (page: Page) => page.locator('[aria-label="文档摘要"]');

async function readAnswer(response: Response) {
  expect(response.ok()).toBeTruthy();
  const { data }: { data: { answer: KnowledgeAssistantAnswer } } = await response.json();
  return data.answer;
}

async function openDemo(page: Page) {
  const [catalog, reply] = await Promise.all([
    page.waitForResponse(catalogPath + "?pageSize=50"),
    page.waitForResponse(assistantPath),
    page.goto("/knowledge"),
  ]);
  expect(catalog.ok()).toBeTruthy();
  const { data }: { data: { documents: KnowledgeDocument[] } } = await catalog.json();
  const answer = await readAnswer(reply);
  await expect(workspace(page).getByRole("heading", { level: 1 })).toHaveText("知识库");
  await expect(assistant(page)).toContainText(answer.answer.headline);
  return { documents: data.documents, answer };
}

test.describe("Knowledge catalog and assistant", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("catalog filters, keyboard activation and the inline summary use the selected document", async ({
    page,
  }) => {
    const { documents } = await openDemo(page);
    const root = workspace(page);
    const metrics = root.getByRole("region", { name: "知识库统计" }).locator("article strong");
    await expect(metrics).toHaveCount(4);
    await expect(metrics.nth(0)).toHaveText(String(documents.length));
    await expect(metrics.nth(1)).toHaveText(String(documents.filter((d) => d.vectorized).length));
    const rows = root.locator("tbody tr");
    const search = root.getByRole("searchbox", { name: "搜索知识文档" });
    const type = root.getByRole("combobox", { name: "按文档类型筛选" });
    await expect(rows).toHaveCount(6);
    await expect(summary(page)).toContainText(documents[0].summary);

    const item = documents.find((d) => d.id === "KB-MB-PROC-004")!;
    const row = rows.filter({ hasText: item.id });
    await row.press("Enter");
    const drawer = page.getByRole("dialog", { name: item.title + " 文档详情" });
    await expect(drawer).toContainText(item.summary);
    await expect(drawer).toHaveCSS("background-image", /linear-gradient/);
    await expect(drawer).toContainText(item.version);
    await expect(drawer.getByRole("link", { name: item.relatedTurbineIds[0] })).toHaveAttribute(
      "href",
      "/turbines/" + item.relatedTurbineIds[0],
    );
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    await expect(summary(page)).toContainText(item.id);
    await expect(summary(page)).toContainText(item.summary);

    await type.selectOption(item.type);
    await expect(rows).toHaveCount(documents.filter((d) => d.type === item.type).length);
    for (const term of [item.id.toLowerCase(), item.summary, "内窥镜"]) {
      await search.fill(term);
      await expect(rows).toHaveCount(1);
      await expect(row).toContainText(item.title);
    }
    await type.selectOption("equipment-manual");
    await expect(root).toContainText("没有符合搜索与类型筛选条件的文档");
    await expect(summary(page).filter({ hasText: item.summary })).toHaveCount(0);
    await root.getByRole("button", { name: "清除搜索" }).click();
    await expect(search).toHaveValue("");
    await expect(summary(page)).toContainText(
      documents.find((d) => d.type === "equipment-manual")!.summary,
    );
  });

  test("paging and sorting update the summary while all eight data columns remain available", async ({
    page,
  }) => {
    const { documents } = await openDemo(page);
    const root = workspace(page);
    const rows = root.locator("tbody tr");
    await root.getByRole("button", { name: "下一页" }).click();
    await expect(rows).toHaveCount(documents.length - 6);
    await expect(rows.first()).toContainText(documents[6].id);
    await expect(summary(page)).toContainText(documents[6].summary);
    await root.getByRole("button", { name: "上一页" }).click();
    const menu = root.locator("summary").filter({ hasText: "列显示" });
    await menu.click();
    const columns = root.locator("details[open]").filter({ hasText: "列显示" });
    await expect(columns.getByRole("checkbox")).toHaveCount(8);
    for (const name of ["制造商", "更新日期", "检索状态"]) {
      const control = columns.getByRole("checkbox", { name });
      await expect(control).not.toBeChecked();
      await control.check();
      await expect(
        root.getByRole("columnheader").getByRole("button", { name: new RegExp(name) }),
      ).toBeVisible();
    }
    const pageCount = columns.getByRole("checkbox", { name: "页数" });
    const sort = root.getByRole("columnheader").getByRole("button", { name: /页数/ });
    await pageCount.uncheck();
    await expect(sort).toHaveCount(0);
    await pageCount.check();
    await menu.click();
    await sort.click();
    const largest = [...documents].sort((a, b) => (b.pageCount ?? 0) - (a.pageCount ?? 0))[0];
    await expect(rows.first()).toContainText(largest.id);
    await expect(rows.first()).toContainText(largest.manufacturer!);
    await expect(summary(page)).toContainText(largest.summary);
  });

  test("CSV and clipboard contain only the checked records, including selections on other pages", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { documents } = await openDemo(page);
    const root = workspace(page);
    const chosen = [documents[0], documents[6]];
    const checkbox = (item: KnowledgeDocument) =>
      root.getByRole("checkbox", { name: "选择记录 " + item.id });
    await checkbox(chosen[0]).check();
    await root.getByRole("button", { name: "下一页" }).click();
    await checkbox(chosen[1]).check();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const download = page.waitForEvent("download");
    await root.getByRole("button", { name: "导出 CSV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("openvigil-knowledge-documents.csv");
    const csv = await readFile(await file.path(), "utf8");
    expect(csv.trim().split(/\r?\n/)).toHaveLength(chosen.length + 1);
    for (const item of chosen)
      for (const value of [
        item.id,
        item.title,
        item.equipment,
        item.type,
        item.version,
        item.updatedAt,
      ])
        expect(csv).toContain(value);
    const copy = root.getByRole("button", { name: "复制文档 ID" });
    await copy.click();
    await expect
      .poll(() =>
        page.evaluate(async () => (await navigator.clipboard.readText()).split(", ").sort()),
      )
      .toEqual(chosen.map((item) => item.id).sort());
    await expect(copy).toBeDisabled();
  });

  test("the assistant retrieves fresh evidence and opens the actual cited page", async ({
    page,
  }) => {
    const { answer, documents } = await openDemo(page);
    const panel = assistant(page);
    await expect(panel.getByRole("textbox")).toHaveValue(answer.question);
    await expect(panel).toContainText(answer.answer.summary);
    await expect(panel).toContainText(answer.answer.findings[0].value);
    await expect(panel).toContainText(answer.answer.conclusion);
    await expect(panel).toContainText(answer.disclaimer);
    const findings = answer.answer.findings;
    await expect(panel.getByText(findings[2].interpretation)).toBeVisible();
    await expect(panel.getByText(findings[1].interpretation)).toBeHidden();
    await panel.locator("summary").filter({ hasText: "更多分析" }).click();
    for (const finding of findings) {
      await expect(panel.getByText(finding.interpretation)).toBeVisible();
    }
    await panel.getByRole("textbox").fill(" ");
    await panel.getByRole("textbox").press("Enter");
    await expect(panel.getByRole("alert")).toContainText("请输入问题后再检索");
    const question = "海上登塔和能源隔离条件是什么？";
    await panel.getByRole("textbox").fill(question);
    const reply = page.waitForResponse(assistantPath);
    await panel.getByRole("button", { name: "发送问题" }).click();
    const response = await reply;
    expect(response.request().postDataJSON()).toEqual({ question, ...answer.scope });
    const result = await readAnswer(response);
    await expect(panel).toContainText(result.answer.headline);
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await expect(panel).not.toContainText(answer.answer.headline);
    const source = result.citations[0];
    expect(source.docId).toBe("KB-SAFETY-STD-011");
    const sourceCard = panel
      .getByRole("article")
      .filter({
        has: page.getByRole("button", { name: new RegExp(source.docId) }),
      })
      .first();
    await sourceCard.locator("summary").click();
    await expect(sourceCard.getByText(source.summary)).toBeVisible();
    const citation = sourceCard.getByRole("button");
    await citation.click();
    const doc = documents.find((d) => d.id === source.docId)!;
    const dialog = page.getByRole("dialog", { name: doc.title + " 文档详情" });
    await expect(dialog).toContainText("文档预览 · 第 " + source.page + " 页");
    await expect(dialog).toContainText(doc.summary);
    await page.keyboard.press("Escape");
    await expect(citation).toBeFocused();
  });

  test("catalog and assistant sit side by side on desktop, stack on mobile and link to the graph", async ({
    page,
  }) => {
    await openDemo(page);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBe(0);
      const search = await workspace(page)
        .getByRole("searchbox", { name: "搜索知识文档" })
        .boundingBox();
      const panel = await assistant(page).boundingBox();
      if (width >= 390) {
        const table = workspace(page).getByRole("table");
        expect(
          await table.evaluate((el) => el.scrollWidth - el.parentElement!.clientWidth),
        ).toBeLessThanOrEqual(1);
      }
      if (width >= 1024) {
        expect(panel!.x).toBeGreaterThan(search!.x + search!.width);
      } else {
        expect(panel!.y).toBeGreaterThan(search!.y + search!.height);
        const graph = await workspace(page)
          .getByRole("link", { name: "打开故障知识图谱" })
          .boundingBox();
        expect(graph!.width).toBeCloseTo(panel!.width, 0);
      }
    }
    await workspace(page).getByRole("link", { name: "打开故障知识图谱" }).click();
    await expect(page).toHaveURL(/\/knowledge-graph(?:\?|$)/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("故障知识图谱");
  });
});

test("a failed production catalog can retry independently of the assistant without exposing demo documents", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": "user-manager",
    "oai-authenticated-user-email": "manager@example.com",
  });
  const item: KnowledgeDocument = {
    id: "KB-SCOPED-901",
    title: "生产范围文档测试",
    type: "manufacturer-bulletin",
    equipment: "WT-901",
    manufacturer: "示例厂商",
    version: "v2",
    updatedAt: "2026-02-01T10:00:00Z",
    vectorized: false,
    pageCount: null,
    language: "zh-CN",
    tags: [],
    summary: "核对受控目录重试和未索引状态。",
    relatedTurbineIds: ["WT-901"],
    relatedMissionIds: [],
  };
  let unavailable = true;
  await page.route("**/api/knowledge-documents*", (route) =>
    unavailable
      ? route.fulfill({
          status: 422,
          json: { error: { code: "CATALOG_UNAVAILABLE", message: "文档目录读取失败" } },
        })
      : route.fulfill({
          json: { ok: true, data: { documents: [item] }, error: null, meta: { fixture: true } },
        }),
  );
  await page.route("**/api/backend/knowledge/parser-capabilities", (route) =>
    route.fulfill({
      json: { docling_pdf_configured: false, max_artifact_bytes: 52428800, fixture: true },
    }),
  );
  const reply = page.waitForResponse(assistantPath);
  await page.goto("/knowledge");
  const response = await reply;
  expect(response.request().postDataJSON()).toMatchObject({ turbineId: "", missionId: "" });
  const result = await readAnswer(response);
  const root = workspace(page);
  const error = root.getByRole("alert").filter({ hasText: "目录" });
  await expect(error).toBeVisible({ timeout: 15000 });
  await expect(root).not.toContainText("KB-SCADA-REPORT-023");
  await expect(assistant(page)).toContainText(result.answer.headline);
  await expect(assistant(page)).not.toContainText("确定性检索");
  unavailable = false;
  await error.getByRole("button", { name: /重试/ }).click();
  await expect(root.getByRole("table")).toContainText(item.id);
  await expect(error).toHaveCount(0);
  await expect(assistant(page)).toContainText(result.answer.headline);
  await root.getByRole("combobox", { name: "按文档类型筛选" }).selectOption(item.type);
  await expect(summary(page)).toContainText(item.summary);
  await expect(
    root.getByRole("region", { name: "知识库统计" }).locator("article strong").nth(1),
  ).toHaveText("0");
});
