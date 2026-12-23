import { expect, test, type Page } from "@playwright/test";
import {
  applyServerWorkflowMutation,
  buildServerWorkflowFieldEvidence,
  initialServerWorkflowSnapshot,
  serverWorkflowDemoPrincipals,
  type ServerWorkflowMutationRequest,
} from "../../lib/server-workflow-contract";

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
}

function completedWorkflow() {
  let state = initialServerWorkflowSnapshot();
  function advance(
    action: ServerWorkflowMutationRequest["action"],
    actor: ServerWorkflowMutationRequest["actor"],
    extra: Partial<ServerWorkflowMutationRequest> = {},
  ) {
    const id = `turbine-test-${state.revision}`;
    state = applyServerWorkflowMutation(
      state,
      {
        action,
        actor,
        expectedRevision: state.revision,
        idempotencyKey: id,
        correlationId: id,
        ...extra,
      },
      `2026-08-13T12:0${state.revision}:00Z`,
    );
  }
  const crew = serverWorkflowDemoPrincipals["demo-maintenance-team"];
  advance("approve", serverWorkflowDemoPrincipals["demo-duty-chief"], {
    selectedAlternativeId: "ALT-0823-B",
    reason: "确认作业窗口与资源",
    comment: "按方案 B 排程",
  });
  advance("start-work-order", crew);
  for (const task of state.workOrder.tasks) {
    advance("set-task-completion", crew, {
      taskId: task.id,
      completed: true,
      fieldEvidence: buildServerWorkflowFieldEvidence(task.id, crew),
    });
  }
  advance("complete-work-order", serverWorkflowDemoPrincipals["demo-verification-engineer"]);
  return state;
}

test.describe("turbine glass detail", () => {
  test.use({
    extraHTTPHeaders: { "x-e2e-runtime": "demo" },
    contextOptions: { reducedMotion: "reduce" },
  });
  test("asset and telemetry align with the two lower panels and show the six-hour SCADA readings", async ({
    page,
  }) => {
    await page.goto("/turbines/WT-023");
    await expect(page.locator(".turbine-actions a")).toHaveText([
      "打开数字孪生",
      "SCADA 历史趋势",
      "打开 AI 诊断",
    ]);
    await expect(page.locator(".live-metric-grid strong")).toHaveText([
      "5.34 MW",
      "9.7 m/s",
      "11.6 rpm",
      "76.4 °C",
    ]);
    await expect(page.locator(".subsystem-item")).toHaveCount(12);
    await expect(page.locator(".asset-history-list>div")).toHaveCount(4);
    const [profile, telemetry, systems, events] = await page
      .locator(".asset-overview-grid > .card")
      .evaluateAll((elements) =>
        elements.map((el) => {
          const { width, height, y } = el.getBoundingClientRect();
          return { width, height, y };
        }),
      );
    expect(profile.y).toBeCloseTo(telemetry.y, 0);
    expect(telemetry.width).toBeCloseTo(systems.width, 0);
    expect(profile.width).toBeCloseTo(events.width, 0);
    expect(telemetry.width).toBeGreaterThan(2 * profile.width);
    expect(systems.y).toBeCloseTo(events.y, 0);
    expect(systems.y).toBeLessThan(700);
    const chart = page.locator(".asset-mini-chart canvas").first();
    await expect(chart).toBeVisible();
    const bounds = (await chart.boundingBox())!;
    const hover = async (x: number) =>
      chart.hover({ position: { x: 23 + x * (bounds.width - 46), y: bounds.height / 2 } });
    const tooltip = page.locator(".asset-mini-chart .power-readout");
    await hover(0);
    await expect(tooltip.locator("strong")).toHaveText("5.04 MW");
    const start = await tooltip.locator("span").first().innerText();
    await hover(0.75);
    await expect(tooltip).toContainText("AI 事件");
    await hover(1);
    await expect(tooltip.locator("strong")).toHaveText("5.34 MW");
    const end = await tooltip.locator("span").first().innerText();
    expect((Number(end.slice(0, 2)) - Number(start.slice(0, 2)) + 24) % 24).toBe(6);
    await expect(page.locator(".bearing-focus-card__action a")).toHaveAttribute(
      "href",
      "/decisions",
    );
    await expect(page.locator(".asset-history-context")).toContainText("GW165-HDO-26-0023");
    await page.getByRole("link", { name: "打开 AI 诊断" }).click();
    await expect(page).toHaveURL(/\/missions\/MISSION-2026-0823$/);
  });

  test("all seven tabs remain keyboard operable and fit on a phone", async ({ page }) => {
    await page.goto("/turbines/WT-023");
    const nav = page.getByRole("navigation", { name: "机组详情标签页" });
    await expect(nav.getByRole("button")).toHaveCount(7);
    for (const width of [1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await noOverflow(page);
      if (width <= 390) {
        const sizes = await nav.getByRole("button").evaluateAll((nodes) =>
          nodes.map((el) => {
            const { width, height, y } = el.getBoundingClientRect();
            return { width, height, y };
          }),
        );
        expect(sizes.every((r) => r.width >= 44 && r.height >= 44)).toBeTruthy();
        expect(sizes.filter((r) => r.y === sizes[0].y)).toHaveLength(4);
      }
    }
    for (const [tab, label] of [
      ["SCADA", "主轴承振动 RMS"],
      ["健康", "子系统风险矩阵"],
      ["告警", "相关告警"],
      ["Mission", "打开 Mission"],
      ["维护", "维护记录"],
      ["文档", "关联文档"],
      ["概览", "最近资产事件"],
    ]) {
      const button = nav.getByRole("button", { name: new RegExp("^" + tab) });
      await button.press("Enter");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("main").getByText(label, { exact: true }).first()).toBeVisible();
      await noOverflow(page);
    }
  });

  test("generic turbine links keep the selected asset, subsystem and signal", async ({ page }) => {
    await page.goto("/turbines/WT-041");
    await expect(page.locator(".turbine-heading__title")).toContainText("故障");
    await expect(page.locator(".turbine-heading__title")).toContainText("56 / 100");
    await expect(page.locator(".live-metric-grid strong").first()).toHaveText("2.10 MW");
    await expect(page.locator(".subsystem-item")).toHaveCount(12);
    await expect(page.getByRole("link", { name: "数据接口" })).toHaveAttribute(
      "href",
      "/api/turbines/WT-041/scada",
    );
    await expect(page.getByRole("link", { name: "维护计划" })).toHaveAttribute(
      "href",
      "/work-orders?turbineId=WT-041",
    );
    await page.locator(".subsystem-item").filter({ hasText: "发电机" }).click();
    await expect(page.locator("main select").first()).toHaveValue("WT-041");
    await expect(
      page.locator('main button[aria-pressed="true"]').filter({ hasText: "发电机" }),
    ).toBeVisible();
    await page.goto("/turbines/WT-041");
    await page.locator(".asset-mini-chart a").click();
    await expect(page.locator(".page-header__copy p")).toContainText("WT-041");
    await expect(page.locator(".scada-main-chart .eyebrow")).toContainText("ACTIVE-POWER");
    await page.goto("/turbines/WT-001");
    await expect(page.getByRole("button", { name: "暂无诊断 Mission" })).toBeDisabled();
    await expect(page.locator(".asset-overview-grid")).not.toContainText("主轴承早期退化");
  });

  test("verified work order updates the bearing, turbine, mission and knowledge record", async ({
    page,
  }) => {
    const data = completedWorkflow();
    await page.route("**/api/workflow/WT-023", (route) =>
      route.fulfill({ json: { data, meta: { persistence: "ephemeral", writable: false } } }),
    );
    await page.goto("/turbines/WT-023");
    await expect(page.locator(".turbine-heading__title")).toContainText("已验证运行");
    await expect(page.locator(".turbine-heading__title")).toContainText("82 / 100");
    await expect(page.locator(".risk-stat-grid strong")).toHaveText(["78 / 100", "0.42"]);
    const bearing = page.locator(".subsystem-item").filter({ hasText: "主轴承" });
    await expect(bearing.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "78");
    await expect(bearing).toContainText("告警 0");
    await page.locator(".detail-tabs").getByText("Mission").click();
    await expect(page.locator(".mission-callout")).toContainText("100%");
    await page.locator(".detail-tabs").getByText("文档").click();
    await expect(page.locator(".related-records")).toContainText("现场复测闭环案例");
    await page.goto("/health");
    await expect(page.locator(".health-selected-title")).toContainText("82 / 100");
    await expect(page.locator(".health-selected-metrics strong").first()).toHaveText("0.42");
    await expect(page.locator(".health-kpi-grid strong").nth(1)).toHaveText("1");
    await page.getByRole("button", { name: "子系统", exact: true }).click();
    await expect(
      page
        .locator(".health-subsystem-list > div")
        .filter({ has: page.getByText("主轴承", { exact: true }) }),
    ).toContainText("78 / 100");
    await expect(page.locator(".health-featured-story")).toContainText("已闭环");
  });
});

test.describe("production turbine detail", () => {
  test.use({
    extraHTTPHeaders: {
      "oai-authenticated-user-id": "user-manager",
      "oai-authenticated-user-email": "user-manager@example.com",
    },
  });
  test("production renders only the requested snapshot and handles empty history and asset retry", async ({
    page,
  }) => {
    const id = "WT-901";
    const now = "2026-08-13T10:30:00+08:00";
    const data = {
      asset: {
        id,
        model: "TY-7",
        manufacturer: "测试厂商",
        windFarmName: "生产验证风场",
        status: "running",
        healthScore: 94,
        updatedAt: now,
      },
      telemetry: [
        {
          metric: "active-power",
          label: "有功功率",
          value: 4.39,
          unit: "MW",
          quality: "good",
          sourceId: "sensor-901",
          observedAt: now,
        },
      ],
      context: { activeAlarmCount: 0, missionId: "M-901", workOrderId: "WO-901" },
      twinProfile: { geometryConfigured: false },
      healthEvents: [{ id: "E-901", score: 94, reason: "巡检记录更新", recordedAt: now }],
      alarms: [],
      missions: [
        { id: "M-901", title: "巡检复核", revision: 3, status: "completed", updatedAt: now },
      ],
      workOrders: [],
      documents: [],
      snapshotAt: now,
    };
    await page.route("**/api/runtime", (route) =>
      route.fulfill({
        json: {
          data: {
            runtimeMode: "production",
            backendAuthentication: "delegation",
            productionReady: true,
            fixtureFallbackAllowed: false,
            backend: { reachable: true },
          },
        },
      }),
    );
    let read = 0;
    await page.route("**/api/backend/turbines/WT-901", (route) => {
      read++;
      return read === 1
        ? route.fulfill({ status: 503, json: { error: { message: "服务不可用" } } })
        : route.fulfill({ json: { data } });
    });
    let pointsAvailable = false;
    await page.route("**/api/scada-history?**", (route) => {
      const query = new URL(route.request().url()).searchParams;
      expect(query.get("turbineId")).toBe(id);
      expect(query.get("metric")).toBe("active-power");
      expect(query.get("range")).toBe("6H");
      const power = {
        metric: "active-power",
        unit: "MW",
        precision: 2,
        points: [
          { timestamp: "2026-08-13T04:30:00+08:00", value: 3.27, quality: "good" },
          { timestamp: now, value: 4.39, quality: "good" },
        ],
      };
      return route.fulfill({
        json: { data: [{ ...power, turbineId: pointsAvailable ? id : "WT-999" }] },
      });
    });
    await page.goto("/turbines/WT-901");
    const main = page.getByRole("main");
    await expect(main.getByText(/资产不存在或生产后端不可用/)).toBeVisible();
    await expect(main.locator(".asset-overview-grid")).toHaveCount(0);
    await main.getByRole("button", { name: "重试读取资产" }).click();
    await expect(main.getByRole("heading", { name: "WT-901 · TY-7" })).toBeVisible();
    await expect(main.locator(".live-metric-grid strong")).toHaveText(["4.39 MW"]);
    await expect(main.locator(".asset-mini-chart")).toContainText("暂无有效功率数据");
    await expect(main.locator(".asset-mini-chart canvas")).toHaveCount(0);
    await expect(main).not.toContainText("WT-023");
    await expect(main.locator("#health")).toContainText("巡检记录更新");
    await expect(main.getByRole("link", { name: "打开关联 Mission" })).toHaveAttribute(
      "href",
      "/missions/M-901",
    );
    await expect(main.getByRole("link", { name: "打开数字孪生" })).toHaveAttribute(
      "href",
      "/digital-twin?turbineId=WT-901",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await noOverflow(page);
    await page.locator('.detail-tabs a[href="#documents"]').click();
    await expect(main.locator("#documents")).toBeInViewport();
    pointsAvailable = true;
    await page.reload();
    await expect(main.locator(".asset-mini-chart canvas").first()).toBeVisible();
    await noOverflow(page);
  });
});
