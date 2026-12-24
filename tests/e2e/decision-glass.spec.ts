import { expect, test, type Page } from "@playwright/test";
import {
  applyServerWorkflowMutation,
  initialServerWorkflowSnapshot,
  type ServerWorkflowMutationRequest,
} from "../../lib/server-workflow-contract";
import type { Decision } from "../../lib/types";

async function decisions(page: Page): Promise<Decision[]> {
  const response = await page.request.get("/api/decisions", {
    headers: { "x-e2e-runtime": "demo" },
  });
  expect(response.ok()).toBeTruthy();
  const { data }: { data: Decision[] } = await response.json();
  return data;
}

test.describe("Decision center", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("the queue, evidence, selected plan and Mission link follow each decision", async ({
    page,
  }) => {
    const data = await decisions(page);
    await page.goto("/decisions");
    const queue = page.locator(".decision-queue-item");
    const evidence = page.locator(".evidence-source-chip");
    const cards = page.locator(".alternative-card");
    const panel = page.locator(".selected-plan-card");
    const reason = page.getByRole("textbox", { name: "审批理由" });
    const link = page.getByRole("link", { name: "返回 Mission 详情" });
    await expect(queue).toHaveCount(data.length);
    await page.getByRole("button", { name: "证据策略" }).click();
    await expect(evidence).toHaveCount(4);
    await page.getByRole("button", { name: "查看全部", exact: true }).click();
    await expect(evidence).toHaveCount(data[0].evidenceIds.length);
    await page.getByRole("button", { name: "收起证据" }).click();
    await expect(evidence).toHaveCount(4);
    await page.getByRole("button", { name: "审核队列" }).click();
    for (const [index, item] of data.entries()) {
      const row = queue.filter({ hasText: item.id });
      await row.click();
      await expect(row).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".decision-incident")).toContainText(item.diagnosis);
      await expect(page.locator(".decision-confidence")).toContainText(
        item.confidencePercent + "%",
      );
      await expect(link).toHaveAttribute("href", "/missions/" + item.missionId);
      await expect(evidence).toHaveCount(Math.min(4, item.evidenceIds.length));
      await expect(cards).toHaveCount(item.alternatives.length);
      await expect(cards.locator(".alternative-title")).toHaveText(
        item.alternatives.map((plan) => plan.label + " · " + plan.title),
      );
      await expect(page.locator(".alternative-card--selected")).toContainText(
        item.alternatives.find((plan) => plan.id === item.recommendedAlternativeId)!.title,
      );
      if (index > 0) {
        await expect(page.getByText(/只读决策快照/)).toBeVisible();
        await expect(reason).toHaveCount(0);
        await expect(page.getByRole("button", { name: "批准方案" })).toHaveCount(0);
      }
      for (const [i, plan] of item.alternatives.entries()) {
        const card = cards.nth(i);
        await card.press("Enter");
        await expect(card).toHaveAttribute("aria-pressed", "true");
        await expect(card).toContainText(plan.description);
        await expect(card).toContainText(plan.rationale);
        await expect(panel).toContainText(plan.title);
        await expect(panel).toContainText(plan.estimatedEnergyLossMWh + " MWh");
        await expect(panel).toContainText(plan.deteriorationRiskPercent + "%");
        await expect(panel).toContainText(plan.requiredResources.join(" · "));
        if (index === 0) await expect(reason).toHaveValue(new RegExp(plan.label));
        if (!plan.weatherWindowId) {
          await expect(panel).toContainText("无需现场天气窗口");
          await expect(page.locator(".decision-factor-grid")).not.toContainText("浪高");
        } else {
          await expect(panel).toContainText("窗口待复核");
          await expect(page.locator(".decision-factor-grid")).toContainText("风速");
        }
      }
    }
    await link.click();
    await expect(page).toHaveURL("/missions/" + data.at(-1)!.missionId);
  });

  test("demo approval rolls back on failure, retries the chosen plan and replays in memory", async ({
    page,
  }) => {
    let data = initialServerWorkflowSnapshot();
    const commands: ServerWorkflowMutationRequest[] = [];
    await page.route("**/api/workflow/WT-023", (route) => {
      if (route.request().method() === "POST") {
        const command: ServerWorkflowMutationRequest = route.request().postDataJSON();
        commands.push(command);
        if (commands.length === 1) {
          return route.fulfill({
            status: 422,
            json: { error: { code: "REVIEW_REQUIRED", message: "演示审批被退回" } },
          });
        }
        data = applyServerWorkflowMutation(data, command, new Date().toISOString());
      }
      return route.fulfill({ json: { data, meta: { writable: true, persistence: "d1" } } });
    });
    await page.goto("/decisions");
    const approve = page.getByRole("button", { name: "批准方案", exact: true });
    const reason = page.getByRole("textbox", { name: "审批理由" });
    await expect(approve).toBeEnabled();
    await page.locator(".alternative-card").first().click();
    await expect(approve).toContainText("批准方案 A");
    await reason.fill("已复核现场条件，采用方案 A");
    await approve.click();
    await expect(page.locator(".decision-approval [role=alert]")).toContainText("演示审批被退回");
    await expect(reason).toHaveValue("已复核现场条件，采用方案 A");
    await approve.click();
    const replay = page.getByRole("button", { name: "重放审批环节" });
    await expect(replay).toBeEnabled();
    await expect(page.locator(".decision-approved-result")).toContainText("ALT-0823-A 已批准");
    expect(data.workOrder.status).toBe("scheduled");
    expect(commands[1]).toMatchObject({
      action: "approve",
      selectedAlternativeId: "ALT-0823-A",
      comment: "已复核现场条件，采用方案 A",
    });
    await replay.click();
    await expect(approve).toBeEnabled();
    expect(commands.map((c) => c.action)).toEqual(["approve", "approve", "reset"]);
    expect(data.decision.approval).toBeNull();
  });

  test("desktop keeps the reference columns and aligned metrics, narrow screens stack controls", async ({
    page,
  }) => {
    await page.goto("/decisions");
    const bounds = async (selector: string) =>
      page.locator(selector).evaluateAll((els) =>
        els.map((el) => {
          const { x, y, width } = el.getBoundingClientRect();
          return { x, y, width };
        }),
      );
    await expect(page.locator(".alternative-card")).toHaveCount(3);
    const [left, middle, right] = await bounds(".decision-layout > *");
    expect(left.y).toEqual(middle.y);
    expect(middle.y).toEqual(right.y);
    expect(left.width).toEqual(right.width);
    expect(middle.width).toBeCloseTo(left.width * 2 + 16, 0);
    const metrics = await bounds(".alternative-metrics");
    expect(new Set(metrics.map((metric) => metric.y)).size).toBe(1);
    for (const width of [1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBe(0);
      if (width < 400) {
        const [first, second, third] = await bounds(".alternative-card");
        expect(first.y).toBeLessThan(second.y);
        expect(second.y).toBeLessThan(third.y);
        await expect(page.getByRole("button", { name: "升级处理" })).toBeVisible();
      }
    }
  });
});

// Exercise the production UI and the real request shape without writing to an approval backend.
async function productionQueue(page: Page, subject: string) {
  const samples = await decisions(page);
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": subject,
    "oai-authenticated-user-email": subject + "@example.com",
  });
  const data = samples.slice(0, 2).map((item, i): Decision => ({
    ...item,
    id: "DEC-OPS-" + i,
    missionId: "MISSION-OPS-" + i,
    missionRevision: 7 + i,
    updatedAt: new Date().toISOString(),
    status: "under-review",
    approval: { ...item.approval, action: null, selectedAlternativeId: null },
  }));
  await page.route("**/api/decisions", (route) => route.fulfill({ json: { data } }));
  return data;
}

for (const [label, subject, action, result] of [
  ["批准方案", "user-approver", "approve", "已批准"],
  ["拒绝", "user-approver", "reject", "方案已拒绝"],
  ["要求修订", "user-reviewer", "request_revision", "已请求 AI 修订"],
  ["升级处理", "user-manager", "escalate", "已升级至场站经理"],
] as const) {
  test(
    label + " submits once with the selected revision and renders the refreshed decision",
    async ({ page }) => {
      const data = await productionQueue(page, subject);
      const item = data[0];
      const option = item.alternatives[0];
      const reason = "已核实当前方案和证据";
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const commands: unknown[] = [];
      await page.route("**/api/backend/missions/*/approvals", async (route) => {
        const req = route.request();
        commands.push({
          method: req.method(),
          path: new URL(req.url()).pathname,
          body: req.postDataJSON(),
        });
        await gate;
        data[0] = {
          ...item,
          status:
            action === "approve"
              ? "approved"
              : action === "reject"
                ? "rejected"
                : "revision-requested",
          approval: {
            ...item.approval,
            action: action === "request_revision" ? "request-revision" : action,
            selectedAlternativeId: action === "approve" ? option.id : null,
            approver: "值班审批员",
            comment: reason,
            timestamp: new Date().toISOString(),
          },
        };
        await route.fulfill({ json: { data: { accepted: true } } });
      });
      await page.goto("/decisions");
      const button = page.getByRole("button", { name: label, exact: true });
      const input = page.getByRole("textbox", { name: "审批理由" });
      await expect(input).toHaveValue("");
      await input.fill("同意");
      await expect(button).toBeDisabled();
      await input.fill("  " + reason + "  ");
      await page.locator(".alternative-card").first().click();
      await expect(page.locator(".selected-plan-card")).toContainText(option.title);
      await expect(page.locator(".decision-factor-grid")).not.toContainText("8月14日");
      await button.click();
      try {
        await expect.poll(() => commands.length).toBe(1);
        await expect(button).toBeDisabled();
        await expect(input).toBeDisabled();
        await expect(page.locator(".decision-queue-item").last()).toBeDisabled();
        await expect(page.locator(".alternative-card").last()).toBeDisabled();
        expect(commands).toEqual([
          {
            method: "POST",
            path: "/api/backend/missions/" + item.missionId + "/approvals",
            body: {
              action,
              expected_revision: 7,
              selected_alternative_id: action === "approve" ? option.id : null,
              reason,
              comment: reason,
            },
          },
        ]);
      } finally {
        release();
      }
      const receipt = page.locator(".decision-approved-result");
      await expect(receipt).toContainText(result);
      await expect(receipt).toContainText(reason);
      await expect(receipt).toContainText("值班审批员");
      await expect(button).toHaveCount(0);
      expect(commands).toHaveLength(1);
    },
  );
}

test("failure preserves the draft, other decisions stay separate and missing revision prevents a write", async ({
  page,
}) => {
  const data = await productionQueue(page, "user-approver");
  data[1] = { ...data[1], missionRevision: 0 };
  let calls = 0;
  await page.route("**/api/backend/missions/*/approvals", (route) => {
    calls++;
    return route.fulfill({
      status: 422,
      json: { error: { code: "INVALID_DECISION", message: "当前方案需要补充证据" } },
    });
  });
  await page.goto("/decisions");
  const reason = page.getByRole("textbox", { name: "审批理由" });
  const approve = page.getByRole("button", { name: "批准方案", exact: true });
  const queue = page.locator(".decision-queue-item");
  await reason.fill("保留这条审批意见");
  await approve.click();
  await expect(page.locator(".decision-approval [role=alert]")).toContainText("需要补充证据");
  await expect(reason).toHaveValue("保留这条审批意见");
  await queue.last().click();
  await expect(reason).toHaveValue("");
  await expect(page.locator(".decision-approval [role=alert]")).toHaveCount(0);
  await reason.fill("另一条审批意见");
  await approve.click();
  await expect(page.locator(".decision-approval [role=alert]")).toContainText(
    "缺少 Mission 修订号",
  );
  await queue.first().click();
  await expect(reason).toHaveValue("保留这条审批意见");
  expect(calls).toBe(1);
});
