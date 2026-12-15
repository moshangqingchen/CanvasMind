import { expect, test, type Page, type APIRequestContext } from "@playwright/test";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { SupplierRecord } from "../lib/client-suppliers";
import type { ProviderConnectionView } from "../lib/client-api";
import { openParameterDetails } from "./helpers/parameter-controls";

async function fixture(page: Page, request: APIRequestContext) {
  const suppliers: SupplierRecord[] = [], connections: ProviderConnectionView[] = [];
  const checkedAt = new Date().toISOString();
  for (const [index, name] of ["报价甲", "报价乙"].entries()) {
    const created = await request.post("/api/suppliers", { data: { name, siteUrl: `https://billing-${index}.invalid` } });
    expect(created.ok()).toBeTruthy();
    const supplier: SupplierRecord = await created.json();
    supplier.siteLogin = { configured: true, username: "test" };
    supplier.state!.billing = { sourceId: supplier.state!.sourceId, status: "live", balance: index ? 22 : 10, used: index ? 8 : 3,
      ...(index ? {} : { todayUsed: 0, todayStatus: "live" as const }),
      unit: index ? "USD" : "CNY", checkedAt, lastSuccessAt: checkedAt, sourceUrl: supplier.siteUrl };
    const models: ModelDescriptor[] = [{ id: "gpt-image-2.5", name: "计价模型", operations: ["image.generate"], inputKinds: ["text"], outputKinds: ["image"],
      metadata: { canvasRunnable: true }, parameters: [{ key: "quality", label: "质量", control: "select", default: "max", options: [{ value: "high", label: "高" }, { value: "max", label: "最高" }] }],
      pricing: { kind: "per-image", currency: index ? "USD" : "CNY", unitAmount: index ? .8 : .4, confidence: "exact", checkedAt: "2026-09-25T00:00:00Z" } }];
    const response = await request.post("/api/providers", { data: { name: `${name} 主连接`, provider: "openai", apiKey: "isolated-test-key", config: {
      supplierId: supplier.id, supplierKey: supplier.supplierKey, baseUrl: supplier.apiUrl, usage: "canvas", modelGroup: "创作组", customGroup: true, defaultModel: "gpt-image-2.5" } } });
    expect(response.ok()).toBeTruthy();
    const connection = await response.json();
    connection.config = { ...connection.config, modelCatalogModels: models, scannedModelIds: models.map(m => m.id), modelScanStatus: "live" };
    connections.push(connection); suppliers.push(supplier);
    await page.route(`**/api/providers/${connection.id}/models*`, route => route.fulfill({ json: models, headers: { "X-Model-Scan-Status": "live" } }));
  }
  await page.route(/\/api\/providers(?:\?.*)?$/, route => route.fulfill({ json: connections }));
  let failed = false; const refreshes: string[] = [], forbidden: string[] = [];
  await page.route("**/api/suppliers**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/suppliers/catalog-upgrade") return route.fallback();
    if (url.pathname.endsWith("/billing")) {
      const supplier = suppliers.find(item => url.pathname === `/api/suppliers/${item.id}/billing`)!;
      refreshes.push(supplier.id);
      supplier.state!.billing = { ...supplier.state!.billing!, status: failed ? "failed" : "live",
        balance: failed ? supplier.state!.billing!.balance : 9.6, used: failed ? supplier.state!.billing!.used : 3.4,
        todayUsed: failed ? supplier.state!.billing!.todayUsed : .4,
        todayStatus: failed ? supplier.state!.billing!.todayStatus : "live",
        todayError: failed ? supplier.state!.billing!.todayError : undefined,
        error: failed ? "读取失败；上次成功数据已保留" : undefined };
      await route.fulfill({ json: supplier.state!.billing });
    } else if (url.pathname.endsWith("/verification")) {
      if (route.request().method() === "POST") forbidden.push("verification");
      await route.fulfill({ json: null });
    } else await route.fulfill({ json: suppliers });
  });
  await page.route("**/api/runs", async route => {
    if (route.request().method() === "POST") { forbidden.push("generation"); await route.abort(); }
    else await route.continue();
  });
  return { suppliers, connections, refreshes, forbidden, fail: () => { failed = true; } };
}

test("供应商管理独立刷新、失败保留数值、批量刷新且不触发生成", async ({ page, request }, info) => {
  const data = await fixture(page, request);
  await page.goto("/");
  await page.getByTestId("workspace-settings").or(page.getByRole("button", { name: "供应商与模型", exact: true })).click();
  await page.getByText("账号账务与生成方式", { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "供应商与模型设置" });
  const billing = dialog.getByRole("region", { name: "供应商余额与消耗" });
  await expect(billing).toContainText("10 CNY"); await expect(billing).toContainText("3 CNY");
  await expect(billing).toContainText("今日消耗 0 CNY");
  await billing.getByRole("button", { name: "重新读取消耗" }).click();
  await expect(billing).toContainText("9.6 CNY"); await expect(billing).toContainText("3.4 CNY");
  await expect(billing).toContainText("今日消耗 0.4 CNY");
  data.fail();
  await billing.getByRole("button", { name: "重新读取消耗" }).click();
  await expect(billing).toContainText("上次成功"); await expect(billing).toContainText("9.6 CNY");
  await expect(billing).toContainText("今日消耗 0.4 CNY（上次）");
  await dialog.getByRole("button", { name: "刷新全部余额与消耗", exact: true }).click();
  await expect.poll(() => data.refreshes.length).toBe(4);
  await dialog.locator(".sm-supplier-item").filter({ hasText: "报价乙" }).click();
  await dialog.getByText("账号账务与生成方式", { exact: true }).click();
  await expect(billing).toContainText("22 USD"); await expect(billing).not.toContainText("CNY");
  await expect(billing).toContainText("今日消耗 未读取");
  await page.screenshot({ path: info.outputPath("supplier-billing-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await billing.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("supplier-billing-mobile.png"), fullPage: true });
  expect(data.forbidden).toEqual([]);
});

test("供应商后台重读期间仍可批量刷新已加载账务", async ({ page, request }, info) => {
  const data = await fixture(page, request);
  let holdReload = false;
  let releaseReload!: () => void;
  const reloadReleased = new Promise<void>(resolve => { releaseReload = resolve; });
  const heldPaths = new Set<string>();
  // Hold only the existing background list reload, never billing POSTs.
  await page.route(/\/api\/(?:suppliers|providers)(?:\?.*)?$/, async route => {
    if (holdReload && route.request().method() === "GET") {
      heldPaths.add(new URL(route.request().url()).pathname);
      await reloadReleased;
    }
    await route.fallback();
  });
  await page.goto("/");
  await page.getByTestId("workspace-settings").or(page.getByRole("button", { name: "供应商与模型", exact: true })).click();
  const dialog = page.getByRole("dialog", { name: "供应商与模型设置" });
  const billing = dialog.getByRole("region", { name: "供应商余额与消耗" });
  const batch = dialog.getByRole("button", { name: "刷新全部余额与消耗", exact: true });
  await dialog.getByText("账号账务与生成方式", { exact: true }).click();
  await expect(billing).toContainText("10 CNY");
  const firstReload = page.waitForResponse(response =>
    new URL(response.url()).pathname === "/api/suppliers" && response.request().method() === "GET");
  await billing.getByRole("button", { name: "重新读取消耗" }).click();
  await expect(billing).toContainText("今日消耗 0.4 CNY");
  await (await firstReload).finished();
  await expect(batch).toBeEnabled();

  data.fail();
  holdReload = true;
  try {
    await billing.getByRole("button", { name: "重新读取消耗" }).click();
    await expect(billing).toContainText("今日消耗 0.4 CNY（上次）");
    await expect.poll(() => [...heldPaths].sort()).toEqual(["/api/providers", "/api/suppliers"]);
    await expect.poll(() => data.refreshes.length).toBe(2);
    await info.attach("background-reload-window", { body: JSON.stringify({
      heldPaths: [...heldPaths].sort(), billingPosts: data.refreshes.length,
      batchDisabled: await batch.isDisabled(),
    }), contentType: "application/json" });
    // A loaded account list remains actionable while its background reload waits.
    await expect(batch).toBeEnabled({ timeout: 2_000 });
    await batch.click();
    await expect.poll(() => data.refreshes.length).toBe(4);
    expect(data.refreshes.slice(0, 2)).toEqual([data.suppliers[0]!.id, data.suppliers[0]!.id]);
    expect(data.refreshes.slice(2).sort()).toEqual(data.suppliers.map(supplier => supplier.id).sort());
    await expect(dialog.getByText("账务已读取 0/2 家；其他供应商请查看各自的读取状态", { exact: true })).toBeVisible();
    await expect(billing).toContainText("9.6 CNY（上次）");
    await expect(billing).toContainText("今日消耗 0.4 CNY（上次）");
    await dialog.locator(".sm-supplier-item").filter({ hasText: "报价乙" }).click();
    await dialog.getByText("账号账务与生成方式", { exact: true }).click();
    await expect(billing).toContainText("22 USD（上次）");
    await expect(billing).not.toContainText("CNY");
    expect(data.forbidden).toEqual([]);
  } finally {
    holdReload = false;
    releaseReload();
  }
});

test("画布供应商选择显示对应报价余额，切换后刷新对应账号", async ({ page, request }, info) => {
  const data = await fixture(page, request);
  const response = await request.post("/api/canvas", { data: { title: "供应商账务回归", graph: { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [
    { id: "billing-node", type: "workflow", position: { x: 55, y: 70 }, style: { width: 420, height: 180 }, data: {
      nodeType: "image-generation", label: "账务测试", provider: "openai", connectionId: data.connections[0]!.id, model: "gpt-image-2.5", parameters: { quality: "max" }, parts: [],
      inputs: [{ id: "prompt", kind: "text", label: "提示词" }], outputs: [{ id: "images", kind: "image", label: "图片" }] } },
  ] } } });
  expect(response.ok()).toBeTruthy(); const canvas = await response.json();
  await page.goto(`/canvas/${canvas.id}`);
  await page.getByRole("button", { name: "打开 账务测试 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "账务测试 模型与参数" });
  await panel.getByRole("button", { name: "账务测试 线路", exact: true }).click();
  const candidates = panel.getByRole("dialog", { name: "账务测试 候选线路", exact: true });
  const candidateList = candidates.getByRole("list", { name: "候选线路", exact: true });
  for (const [index, [name, price, balance]] of ([["报价甲", "0.4 CNY / 张", "余额 10 CNY"], ["报价乙", "0.8 USD / 张", "余额 22 USD"]] as const).entries()) {
    if (index > 0) await candidates.getByRole("button", { name: "返回供应商列表", exact: true }).click();
    await candidates.getByRole("button", { name: `查看 ${name} 线路`, exact: true }).click();
    const row = candidateList.locator(`[data-route-id="${data.connections[index]!.id}"]`);
    await expect(row).toBeVisible();
    const supplierGroup = candidates.getByRole("group", { name: `${name} 线路`, exact: true });
    await expect(supplierGroup).toContainText("创作组");
    await expect(row).toHaveAttribute("data-route-group", "创作组");
    await expect(row.getByLabel("同型号报价", { exact: true })).toHaveText(price);
    const supplierBalance = supplierGroup.getByText(balance, { exact: true });
    await expect(supplierBalance).toHaveCount(1);
    await expect(supplierBalance).toBeVisible();
    await expect(supplierGroup).toHaveAccessibleDescription(new RegExp(balance, "u"));
    await expect(row.getByText(balance, { exact: true })).toHaveCount(0);
    expect(await supplierBalance.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expect(row.getByRole("button", { name: /^选择线路 /u })).toHaveAccessibleDescription(/同型号；切换后将使用/u);
    await expect(row.getByRole("button", { name: /^选择线路 /u })).toHaveAttribute("title", /同型号；切换后将使用/u);
    await expect(row.getByText("同型号", { exact: true })).toHaveCount(0);
    await expect(row.getByRole("button", { name: /^选择线路 /u })).toHaveAttribute("title", new RegExp(balance, "u"));
    await expect(row.getByRole("button", { name: /^选择线路 /u })).toHaveAccessibleDescription(new RegExp(balance, "u"));
    await expect(row.getByRole("button", { name: /^选择线路 /u })).toHaveAttribute("title", /切换后将使用：计价模型（gpt-image-2\.5）/u);
    await expect(row.locator("summary")).toHaveText("明细");
    await expect(row.locator("summary")).toHaveAccessibleName(/价格明细$/u);
  }
  await candidateList.scrollIntoViewIfNeeded();
  const candidateBounds = await candidateList.evaluate(element => {
    const table = element.getBoundingClientRect(), dialog = element.closest('[role="dialog"]')!.getBoundingClientRect();
    return { inside: table.left >= dialog.left - 1 && table.right <= dialog.right + 1 && table.top >= dialog.top - 1 && table.bottom <= dialog.bottom + 1,
      overflow: element.scrollWidth - element.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth };
  });
  expect(candidateBounds.inside).toBe(true);
  expect(candidateBounds.overflow).toBeLessThanOrEqual(1);
  expect(candidateBounds.pageOverflow).toBeLessThanOrEqual(1);
  await expect(panel.getByTestId("param-panel-unit-price")).toContainText("0.4 CNY");
  await candidateList.locator(`[data-route-id="${data.connections[1]!.id}"]`).getByRole("button", { name: /^选择线路 /u }).click();
  await expect(candidates).toHaveCount(0);
  await expect(panel.getByTestId("param-panel-unit-price")).toContainText("0.8 USD");
  // This disclosure mounts after the footer and its price, on a later frame.
  const billingToggle = panel.getByRole("button", { name: "账号余额与消耗", exact: true });
  await expect(billingToggle).toBeVisible();
  await openParameterDetails(panel, "账号余额与消耗");
  const billing = panel.getByRole("region", { name: "供应商余额与消耗" });
  await expect(billing).toContainText("22 USD");
  await expect(billing).toContainText("今日消耗 未读取");
  await billing.getByRole("button", { name: "重新读取消耗" }).click();
  await expect(billing).toContainText("9.6 USD");
  await expect(billing).toContainText("今日消耗 0.4 USD");
  // Closing removes this node's UI subscription; reopening must immediately
  // select the current store snapshot without changing account or refreshing.
  await panel.getByRole("button", { name: "关闭模型与参数面板", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "打开 账务测试 模型与参数", exact: true }).click();
  await expect(panel.getByTestId("param-panel-unit-price")).toContainText("0.8 USD");
  await expect(billingToggle).toBeVisible();
  await openParameterDetails(panel, "账号余额与消耗");
  await expect(billing).toContainText("9.6 USD");
  await expect(billing).toContainText("今日消耗 0.4 USD");
  expect(data.refreshes).toEqual([data.suppliers[1]!.id]); expect(data.forbidden).toEqual([]);
  await page.screenshot({ path: info.outputPath("canvas-supplier-billing.png"), fullPage: true });
});

test("未提供今日消耗的站点保留字段并解释原因，刷新后可恢复", async ({ page, request }) => {
  const data = await fixture(page, request);
  data.suppliers[0]!.state!.billing = { ...data.suppliers[0]!.state!.billing!, status: "partial", todayUsed: undefined,
    todayStatus: "unsupported", todayError: "此站点暂不支持今日消耗查询", error: "此站点暂不支持今日消耗查询" };
  await page.goto("/");
  await page.getByTestId("workspace-settings").or(page.getByRole("button", { name: "供应商与模型", exact: true })).click();
  const billing = page.getByRole("dialog", { name: "供应商与模型设置" }).getByRole("region", { name: "供应商余额与消耗" });
  await page.getByText("账号账务与生成方式", { exact: true }).click();
  await expect(billing).toContainText("今日消耗 暂不支持");
  await expect(billing.getByRole("status")).toContainText("此站点暂不支持今日消耗查询");
  await billing.getByRole("button", { name: "重新读取消耗" }).click();
  await expect(billing).toContainText("今日消耗 0.4 CNY");
  await expect(billing).not.toContainText("暂不支持");
  expect(data.forbidden).toEqual([]);
});

test("账务保留不同字段的币种与小额消耗，并说明来源和换算依据", async ({ page, request }) => {
  const data = await fixture(page, request);
  data.suppliers[0]!.state!.billing = { ...data.suppliers[0]!.state!.billing!, balanceUnit: "CNY", usedUnit: "USD", todayUnit: "USD",
    used: .000001, todayUsed: .000002, unitBasis: "declared-currency", unitNote: "按站点返回的币种显示，未自动换算。" };
  await page.goto("/");
  await page.getByTestId("workspace-settings").or(page.getByRole("button", { name: "供应商与模型", exact: true })).click();
  const billing = page.getByRole("dialog", { name: "供应商与模型设置" }).getByRole("region", { name: "供应商余额与消耗" });
  await page.getByText("账号账务与生成方式", { exact: true }).click();
  await expect(billing).toContainText("余额 10 CNY");
  await expect(billing).toContainText("累计消耗 0.000001 USD");
  await expect(billing).toContainText("今日消耗 0.000002 USD");
  await expect(billing).toContainText("来源：billing-0.invalid 供应商后台");
  await expect(billing).toContainText("未自动换算");
  data.fail();
  await billing.getByRole("button", { name: "重新读取消耗" }).click();
  await expect(billing).toContainText("余额 10 CNY（上次）");
  await expect(billing).toContainText("累计消耗 0.000001 USD（上次）");
  expect(data.forbidden).toEqual([]);
});
