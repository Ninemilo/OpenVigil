import { expect, test } from "@playwright/test";

test.describe("diagnosis center", () => {
  test.use({ extraHTTPHeaders: { "x-e2e-runtime": "demo" } });

  test("all records stay reachable with list selection, combined filters and empty results", async ({
    page,
  }) => {
    await page.goto("/diagnosis");
    const inbox = page.getByRole("region", { name: "机组诊断记录" });
    const rows = inbox.getByRole("button");
    await expect(inbox.getByText("64 条")).toBeVisible();
    await expect(rows).toHaveCount(64);
    const asset = page.getByLabel("分析对象", { exact: true });
    await inbox.getByRole("button", { name: /WT-041/ }).click();
    await expect(asset).toHaveValue("WT-041");
    await expect(page.getByRole("heading", { name: /WT-041 · 齿轮箱/ })).toBeVisible();
    await asset.selectOption("WT-064");
    await expect(inbox.getByRole("button", { pressed: true })).toContainText("WT-064");
    await expect(page.getByRole("button", { name: "未关联 Mission" })).toBeDisabled();

    const search = page.getByLabel("搜索诊断记录");
    await search.fill("WT-001");
    await expect(rows).toHaveCount(1);
    await expect(asset).toHaveValue("WT-001");
    await search.fill("NO-SUCH-TURBINE");
    await expect(page.getByText("没有可显示的诊断详情")).toBeVisible();
    await expect(asset).toBeDisabled();
    await expect(page.getByRole("link", { name: "打开数字资产" })).toHaveCount(0);
    await search.clear();
    await expect(inbox.getByText("64 条")).toBeVisible();
    await page.getByLabel("按诊断状态筛选").selectOption("awaiting-review");
    await expect(rows).toHaveCount(2);
    await page.getByLabel("按风险筛选").selectOption("high");
    await expect(rows).toHaveCount(1);
    await expect(asset).toHaveValue("WT-023");
    await expect(page.getByRole("region", { name: "WT-023 诊断详情" })).toContainText("4.81 mm/s");
  });

  test("Agent results, evidence links and actions follow the requested turbine", async ({
    page,
  }) => {
    const replayRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/benchmarks/diagnoses")) replayRequests.push(request.url());
    });
    await page.goto("/diagnosis");
    const detail = page.getByRole("region", { name: "WT-023 诊断详情" });
    await expect(detail.getByRole("heading", { level: 4 })).toHaveCount(3);
    const first = detail.locator("details").first();
    await first.locator("summary").press("Enter");
    await expect(first.getByText(/确认振动、温度与功率残差/)).toBeVisible();
    await expect(first.getByText(/44 个连续上升采样点/)).toBeVisible();
    await page.getByRole("link", { name: "模型说明与 CARE 回放" }).click();
    const replay = page.getByRole("region", { name: "CARE 回放诊断证据" });
    await expect(replay).toBeInViewport();
    await expect(replay.getByRole("button", { name: "刷新证据" })).toBeDisabled();
    await expect(replay.getByRole("button", { name: "按权限揭示真值" })).toBeDisabled();
    expect(replayRequests).toHaveLength(0);

    await detail.getByRole("link", { name: /主轴承振动 RMS 持续升高/ }).click();
    await expect(page).toHaveURL("/scada?turbineId=WT-023&metric=main-bearing-vibration-rms");
    await page.goto("/diagnosis?turbineId=wt-041");
    await page
      .getByRole("region", { name: "WT-041 诊断详情" })
      .getByRole("link", { name: "打开数字资产" })
      .click();
    await expect(page).toHaveURL("/turbines/WT-041");
    await page.goto("/diagnosis?turbineId=wt-023");
    await detail.getByRole("link", { name: "查看现有 Mission" }).click();
    await expect(page).toHaveURL("/missions/MISSION-2026-0823");
  });

  test("desktop columns stack on small screens without clipping the content", async ({ page }) => {
    await page.goto("/diagnosis");
    const inbox = page.getByRole("region", { name: "机组诊断记录" });
    const detail = page.getByRole("region", { name: "WT-023 诊断详情" });
    await expect(inbox.getByText("64 条")).toBeVisible();
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const left = await inbox.boundingBox();
      const right = await detail.boundingBox();
      expect(left!.y === right!.y).toBe(width >= 1024);
      if (width === 1440) {
        expect(right!.width).toBeCloseTo(3 * left!.width + 32, 0);
        const [summary, gate] = await detail
          .getByRole("article")
          .evaluateAll((nodes) => nodes.slice(0, 2).map((n) => n.getBoundingClientRect().top));
        expect(summary).toEqual(gate);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      expect(await detail.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await inbox.getByRole("button", { name: /WT-041/ }).click();
    await expect(page.getByRole("link", { name: "查看现有 Mission" })).toHaveAttribute(
      "href",
      "/missions/MISSION-2026-0824",
    );
  });
});

test("production retries without demo records, uses field confidence and respects CARE permissions", async ({
  page,
}) => {
  await page.setExtraHTTPHeaders({
    "x-e2e-runtime": "production",
    "oai-authenticated-user-id": "user-manager",
    "oai-authenticated-user-email": "manager@example.com",
  });
  let available = false;
  await page.route("**/api/diagnoses?*", (route) =>
    available
      ? route.fulfill({
          json: {
            data: [
              {
                id: "DX-MISSION-FIELD",
                turbineId: "WT-FIELD",
                risk: "high",
                status: "awaiting-review",
                headline: "现场振动复核",
                missionId: "MISSION-FIELD",
                healthScore: 56,
                overallConfidencePercent: 72,
                anomaly: {
                  source: "alarm-correlation",
                  anomalyScore: 0.7,
                  threshold: 0.6,
                  summary: "轴承振动超限",
                  signals: [],
                },
                candidates: [
                  {
                    id: "candidate-field",
                    subsystem: "主轴",
                    faultMode: "轴承松动",
                    probabilityPercent: 72,
                    confidencePercent: 72,
                    supportingSummary: ["监测数据超限"],
                    counterEvidence: [],
                    recommendedNextStep: "人工复核",
                  },
                ],
                citations: [],
                collaboration: [],
                gate: {
                  state: "review-required",
                  title: "审批中",
                  explanation: "等待人工确认",
                  allowedActions: ["review"],
                  blockedActions: ["dispatch"],
                },
              },
            ],
            meta: { count: 1, total: 1, filteredTotal: 1, model: { notice: "生产诊断元数据" } },
          },
        })
      : route.fulfill({ status: 503, json: { error: { message: "diagnoses unavailable" } } }),
  );
  let authorized = false;
  await page.route("**/api/backend/benchmarks/diagnoses?*", (route) => {
    const requested = new URL(route.request().url()).searchParams.get("revealTruth") === "true";
    return route.fulfill({
      json: {
        data: authorized
          ? [
              {
                replay_run_id: "run-field",
                event: { farm: "A", event_id: 1, online_turbine_id: "WT-FIELD" },
                replay: { status: "completed", time_rule_version: "v1" },
                deployment: { deployment_id: "deployment-field", stale: false },
                model: { artifact_present: true, name: "model-field" },
                quality_report: { mask_count: 2, status: "ok", mask_artifact: { present: true } },
                predictions: [],
                first_alert: null,
                truth: requested
                  ? { access: "revealed", event_label: "轴承告警事件" }
                  : { access: "hidden" },
              },
            ]
          : [],
        meta: { truth_reveal_allowed: authorized },
      },
    });
  });
  await page.goto("/diagnosis");
  const replay = page.getByRole("region", { name: "CARE 回放诊断证据" });
  const reveal = replay.getByRole("button", { name: "按权限揭示真值" });
  await expect(replay).toContainText("当前授权范围没有 CARE");
  await expect(reveal).toBeDisabled();
  await expect(page.getByText(/生产模式不会回退到演示诊断/)).toBeVisible();
  await expect(page.locator("main")).not.toContainText("WT-023");
  available = true;
  await page
    .getByRole("status")
    .filter({ hasText: "诊断 API 暂不可用" })
    .getByRole("button", { name: "重试", exact: true })
    .click();
  const detail = page.getByRole("region", { name: "WT-FIELD 诊断详情" });
  await expect(detail).toContainText("结论置信度 72%");
  await expect(detail).toContainText("1 个候选");
  await expect(detail).not.toContainText(/支持分合计|证据支持率|100%|NaN|undefined/);
  await expect(detail.getByRole("link", { name: "查看现有 Mission" })).toHaveAttribute(
    "href",
    "/missions/MISSION-FIELD",
  );
  await expect(page.getByRole("link", { name: "查看 WT-FIELD Mission" })).toBeVisible();
  authorized = true;
  await replay.getByRole("button", { name: "刷新证据" }).click();
  await expect(replay).toContainText("评估前隐藏");
  await reveal.click();
  await expect(replay).toContainText("真值：轴承告警事件");
  await replay.getByRole("button", { name: "隐藏真值" }).click();
  await expect(replay).toContainText("评估前隐藏");
  await expect(replay).not.toContainText("轴承告警事件");
});
