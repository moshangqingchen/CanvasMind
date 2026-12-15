import { expect, test, type Page, type APIRequestContext } from "./helpers/canvas-offline-test";
import { idleCatalogCheckFixture } from "./helpers/catalog-check-fixture";
import type { ModelDescriptor } from "@super-canvas/providers";

test.beforeAll(() => expect(process.env.PLAYWRIGHT_BASE_URL, "Named scheme tests require the isolated profile").toBeFalsy());

async function fixture(page: Page, request: APIRequestContext) {
  await page.setViewportSize({ width: 1600, height: 1100 });
  const model: ModelDescriptor = { id: "scheme-video-exact-v1", name: "方案测试视频", operations: ["video.generate"], parameters: [
    { key: "duration", label: "视频时长", control: "number", valueType: "integer", min: 1, max: 30 },
    { key: "resolution", label: "输出分辨率", control: "select", options: [{ label: "720p", value: "720p" }, { label: "1080p", value: "1080p" }] },
    { key: "negative_prompt", label: "负面提示词", control: "text", valueType: "string" },
  ], metadata: { canvasRunnable: true } };
  const response = await request.post("/api/providers", { data: { name: "常用方案隔离线路", provider: "rest", config: {
    baseUrl: "https://named-scheme-ui.invalid", usage: "canvas", defaultModel: model.id,
    connector: { auth: { type: "none" }, models: [model], restrictModels: true, submit: { path: "/never-submit", method: "POST", bodyMode: "json" }, output: { path: "$.data", kind: "video" } },
  } } });
  expect(response.ok()).toBeTruthy();
  const stored = await response.json();
  const connection = { ...stored, apiKey: "", apiKeySet: true, apiKeyUsable: true, credentialEpoch: "isolated-epoch-a", config: { ...stored.config,
    supplierId: "scheme-supplier", supplierSourceId: "scheme-source-a", supplierName: "方案供应商", supplierKey: "custom-gateway",
    accountKeyGroupId: "7", accountKeyGroup: "方案原组", modelGroup: "方案原组", modelScanStatus: "live", modelScanComplete: true,
    scannedModelIds: [model.id], modelCatalogModels: [model] } };
  const supplier = { id: "scheme-supplier", name: "方案供应商", supplierKey: "custom-gateway", kind: "openai-compatible", siteUrl: "https://named-scheme-ui.invalid",
    apiUrl: "https://named-scheme-ui.invalid", scanStatus: "live", scanComplete: true,
    state: { sourceId: "scheme-source-a", revision: 1, visibility: "visible" },
    catalog: { groups: [{ id: "方案原组", label: "方案原组", supplierGroupId: "7", source: "catalog", models: [{ ...model, capability: "video" }] }] } };
  let generations = 0, external = 0;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) { external++; return route.abort(); }
    if (url.pathname === "/api/runs" && route.request().method() === "POST") { generations++; return route.abort(); }
    return route.fallback();
  });
  await page.route(/\/api\/suppliers(?:\?.*)?$/u, route => route.fulfill({ json: [supplier] }));
  await page.route("**/api/suppliers/catalog-upgrade*", route => route.fulfill({ json: idleCatalogCheckFixture() }));
  await page.route(/\/api\/providers(?:\?.*)?$/u, route => route.request().method() === "GET" ? route.fulfill({ json: [connection] }) : route.fallback());
  await page.route(`**/api/providers/${connection.id}/models*`, route => route.fulfill({ json: [model], headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" } }));
  const create = async (label: string, duration: number) => {
    const canvas = await request.post("/api/canvas", { data: { title: `${label}-${crypto.randomUUID()}`, graph: {
      schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [{ id: "scheme-node", type: "workflow", position: { x: 120, y: 120 }, style: { width: 360, height: 220 },
        data: { nodeType: "video-generation", label, provider: "rest", connectionId: connection.id, model: model.id,
          parameters: { duration, resolution: "1080p", negative_prompt: `${label}自己的负面提示词` }, parts: [{ type: "text", text: `${label}自己的提示词` }],
          inputs: [{ id: "prompt", kind: "text", label: "提示词" }], outputs: [{ id: "result", kind: "video", label: "视频" }] } }],
    } } });
    expect(canvas.ok()).toBeTruthy(); return canvas.json();
  };
  const open = async (id: string, label: string) => {
    await page.goto(`/canvas/${id}`);
    await page.getByRole("button", { name: `打开 ${label} 模型与参数`, exact: true }).click();
    const panel = page.getByRole("dialog", { name: `${label} 模型与参数`, exact: true });
    await expect(panel).toBeVisible();
    await panel.locator("summary").filter({ hasText: /^常用生成方案$/u }).click();
    await expect(panel.getByLabel("常用生成方案名称")).toBeVisible();
    return panel;
  };
  const saved = async (id: string) => (await (await request.get(`/api/canvas/${id}`)).json()).graph.nodes[0].data;
  return { connection, supplier, create, open, saved, safe: () => expect({ generations, external, errors }).toEqual({ generations: 0, external: 0, errors: [] }) };
}

test("命名方案跨项目应用、重开、重命名和删除，不带走提示词或发起生成", async ({ page, request }, testInfo) => {
  const f = await fixture(page, request), first = await f.create("方案来源", 12), second = await f.create("方案目标", 4);
  const name = `十二秒高清-${crypto.randomUUID()}`;
  let panel = await f.open(first.id, "方案来源");
  await panel.getByLabel("常用生成方案名称").fill(name);
  await panel.getByRole("button", { name: "保存当前参数为方案", exact: true }).click();
  await expect(panel.getByRole("status", { name: "常用生成方案操作状态", exact: true })).toContainText("常用方案已保存");
  panel = await f.open(second.id, "方案目标");
  let row = panel.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: "应用", exact: true }).click();
  await expect.poll(async () => (await f.saved(second.id)).parameters.duration).toBe(12);
  expect((await f.saved(second.id)).parts).toEqual([{ type: "text", text: "方案目标自己的提示词" }]);
  expect((await f.saved(second.id)).parameters.negative_prompt).toBe("方案目标自己的负面提示词");
  await page.reload();
  await page.getByRole("button", { name: "打开 方案目标 模型与参数", exact: true }).click();
  panel = page.getByRole("dialog", { name: "方案目标 模型与参数", exact: true });
  await panel.locator("summary").filter({ hasText: /^常用生成方案$/u }).click();
  row = panel.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: "重命名", exact: true }).click();
  await panel.getByLabel("常用生成方案名称").fill(`${name}-重命名`);
  await panel.getByRole("button", { name: "保存名称", exact: true }).click();
  await expect(panel.getByRole("status", { name: "常用生成方案操作状态", exact: true })).toContainText("名称已保存");
  await page.screenshot({ path: testInfo.outputPath("named-generation-scheme.png") });
  await panel.getByRole("listitem").filter({ hasText: `${name}-重命名` }).getByRole("button", { name: "删除", exact: true }).click();
  await expect(panel.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);
  expect((await f.saved(first.id)).parameters.duration).toBe(12);
  expect((await f.saved(second.id)).parameters.duration).toBe(12);
  expect((await f.saved(second.id)).parameters.negative_prompt).toBe("方案目标自己的负面提示词");
  f.safe();
});

test("原Key变化后应用失败，节点参数原样保留且不改用其他连接", async ({ page, request }) => {
  const f = await fixture(page, request), canvas = await f.create("失效方案", 8);
  const panel = await f.open(canvas.id, "失效方案"), name = `绑定Key-${crypto.randomUUID()}`;
  await panel.getByLabel("常用生成方案名称").fill(name);
  await panel.getByRole("button", { name: "保存当前参数为方案", exact: true }).click();
  await expect(panel.getByRole("status", { name: "常用生成方案操作状态", exact: true })).toContainText("常用方案已保存");
  const before = await f.saved(canvas.id);
  f.connection.credentialEpoch = "isolated-epoch-replaced";
  await panel.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: "应用", exact: true }).click();
  await expect(panel.getByRole("status", { name: "常用生成方案操作状态", exact: true })).toContainText("Key 已变化");
  const after = await f.saved(canvas.id);
  expect({ connectionId: after.connectionId, model: after.model, parameters: after.parameters, parts: after.parts })
    .toEqual({ connectionId: before.connectionId, model: before.model, parameters: before.parameters, parts: before.parts });
  f.safe();
});
