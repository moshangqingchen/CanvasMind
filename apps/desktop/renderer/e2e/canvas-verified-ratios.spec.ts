import { expect, test } from "./helpers/canvas-offline-test";
import { effectiveImageCapabilities } from "../lib/supplier-capabilities";
import { CANGYUAN_IMAGE_CONNECTOR } from "../lib/provider-presets";
import { bindScannedModelProtocols } from "../lib/scanned-model-protocols";
import { expectParameterDockWidth, floatingPanelGeometry } from "./floating-panel-geometry";
import { chooseParameterOption, expectParameterValue, openParameterAdvanced, openParameterDetails, readParameterOptions } from "./helpers/parameter-controls";
import { settledScreenshot } from "./helpers/settled-visual";

for (const [id, values] of [
  ["gpt-image-2.5-flare-yf", ["auto", "low", "medium", "high", "xhigh", "max"]],
  ["gpt-image-2-cf", ["auto", "low", "medium", "high"]],
] as const) test(`highest quality unlocks all options and persists each choice: ${id}`, async ({ page, request }) => {
  const config = { baseUrl: "https://vapi.chuangxiangai.asia", modelGroup: "生图", usage: "canvas" };
  const bound = bindScannedModelProtocols({ provider: "openai", config }, [{ id, name: "质量验收", operations: ["image.generate"] }]).models[0]!;
  const descriptor = effectiveImageCapabilities({
    supplier: { id: "cx", name: "创想", supplierKey: "cx", kind: "newapi", apiUrl: config.baseUrl, siteUrl: config.baseUrl, catalog: { groups: [] }, scanStatus: "live", createdAt: "now", updatedAt: "now" },
    connection: { id: "cx", provider: "openai", config }, model: bound, fingerprint: "f",
  }).model;
  const response = await request.post("/api/providers", { data: { name: "质量隔离验收", provider: "rest", apiKey: "no-paid-generation", config: { baseUrl: "https://isolated.invalid", connector: { ...structuredClone(CANGYUAN_IMAGE_CONNECTOR), models: [descriptor] } } } });
  expect(response.ok()).toBeTruthy(); const connection = await response.json();
  const canvas = await (await request.post("/api/canvas", { data: { title: `最高质量解锁 ${crypto.randomUUID()}`, graph: { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [{ id: "image", type: "workflow", position: { x: 80, y: 30 }, style: { width: 420, height: 180 }, data: { nodeType: "image-generation", label: "质量验收", provider: "rest", connectionId: connection.id, model: descriptor.id, parameters: { size: "1024x1024", quality: values.at(-1) }, parts: [], inputs: [], outputs: [] } }] } } })).json();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`/canvas/${canvas.id}`);
  const open = () => page.getByRole("button", { name: "打开 质量验收 模型与参数", exact: true }).click();
  await open();
  const panel = page.getByRole("dialog", { name: "质量验收 模型与参数" });
  const quality = panel.getByLabel("质量", { exact: true });
  expect((await readParameterOptions(quality)).map(option => option.value).filter(Boolean)).toEqual(values);
  for (const value of values) {
    await chooseParameterOption(quality, value);
    await expect.poll(async () => (await (await request.get(`/api/canvas/${canvas.id}`)).json()).graph.nodes[0].data.parameters.quality).toBe(value);
  }
  await chooseParameterOption(quality, "low");
  await expect.poll(async () => (await (await request.get(`/api/canvas/${canvas.id}`)).json()).graph.nodes[0].data.parameters.quality).toBe("low");
  await page.reload(); await open(); await expectParameterValue(quality, "low");
});

test("Chuangxiang historical small response keeps 2K and 4K plus every ratio visible", async ({ page, request }) => {
  const config = { baseUrl: "https://vapi.chuangxiangai.asia", modelGroup: "生图", usage: "canvas" };
  const bound = bindScannedModelProtocols({ provider: "openai", config }, [{ id: "gpt-image-2.5-yf", name: "创想历史尺寸验收", operations: ["image.generate"] }]).models[0]!;
  const descriptor = effectiveImageCapabilities({
    supplier: { id: "cx", name: "创想", supplierKey: "cx", kind: "newapi", apiUrl: config.baseUrl, siteUrl: config.baseUrl, catalog: { groups: [] }, scanStatus: "live", createdAt: "now", updatedAt: "now" },
    connection: { id: "cx", provider: "openai", config }, model: bound, fingerprint: "f",
    tests: [{ id: "test", requestId: "request", supplierId: "cx", sourceId: "cx", connectionId: "cx", group: "生图", modelId: bound.id, provider: "openai", fingerprint: "f", dedupeKey: "d", resolution: "2K", ratio: "16:9", expectedWidth: 2720, expectedHeight: 1536, actualWidth: 1672, actualHeight: 941, parameters: { size: "2720x1536" }, status: "unsupported", rejectedParameter: "resolution", createdAt: "now", updatedAt: "now" }],
  }).model;
  const response = await request.post("/api/providers", { data: { name: "创想隔离界面验收", provider: "rest", apiKey: "no-paid-generation", config: { baseUrl: "https://isolated.invalid", connector: { ...structuredClone(CANGYUAN_IMAGE_CONNECTOR), models: [descriptor] } } } });
  expect(response.ok()).toBeTruthy(); const connection = await response.json();
  const canvas = await (await request.post("/api/canvas", { data: { title: "创想尺寸验收", graph: { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [{ id: "image", type: "workflow", position: { x: 80, y: 30 }, style: { width: 420, height: 180 }, data: { nodeType: "image-generation", label: "创想验收", provider: "rest", connectionId: connection.id, model: descriptor.id, parameters: { size: "auto" }, parts: [], inputs: [], outputs: [] } }] } } })).json();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`/canvas/${canvas.id}`);
  await page.getByRole("button", { name: "打开 创想验收 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "创想验收 模型与参数" });
  const size = panel.getByLabel("画面比例", { exact: true });
  const automaticLabel = descriptor.parameters?.find(parameter => parameter.key === "size")?.options
    ?.find(option => String(option.value) === "auto")?.label;
  expect(automaticLabel, "Automatic size must retain this exact model descriptor's semantics").toBeTruthy();
  const supplierDefaultAuto = async () => {
    const automatic = (await readParameterOptions(size)).filter(option => option.value === "auto");
    expect(automatic).toHaveLength(1);
    expect(automatic[0]!.disabled).toBe(false);
    expect(automatic[0]!.label).toBe(automaticLabel);
  };
  await supplierDefaultAuto();
  for (const tier of ["1K", "2K", "4K"]) {
    await panel.getByRole("group", { name: "自动与输出分辨率快捷档位", exact: true }).locator(`button[data-value="${tier}"]`).click();
    const choices = await readParameterOptions(size);
    const automatic = choices.filter(option => option.value === "auto");
    expect(automatic).toHaveLength(1);
    expect(automatic[0]!.disabled).toBe(false);
    expect(automatic[0]!.label).toContain(automaticLabel!);
    expect(automatic[0]!.label).toContain(`保持 ${tier}`);
    const options = choices.map(option => option.label);
    expect(options.filter(label => label.includes(`${tier} ·`))).toHaveLength(11);
    await expect.poll(async () => (await (await request.get(`/api/canvas/${canvas.id}`)).json()).graph.nodes[0].data.parameters)
      .toMatchObject({ size: "auto", size_tier: tier });
  }
  await panel.getByRole("group", { name: "自动与输出分辨率快捷档位", exact: true }).locator('button[data-value="auto"]').click();
  await expectParameterValue(size, "auto");
  await supplierDefaultAuto();
});

test("one passed 4K probe exposes every ratio, preserves auto, and anchors the panel within the viewport while clearing tools", async ({ page, request }, testInfo) => {
  const descriptor = effectiveImageCapabilities({
    supplier: { id: "isolated", name: "隔离", supplierKey: "isolated", kind: "newapi", apiUrl: "https://isolated.invalid", siteUrl: "https://isolated.invalid", catalog: { groups: [] }, scanStatus: "live", createdAt: "now", updatedAt: "now" },
    connection: { id: "fixture", provider: "openai", config: {} },
    model: { id: "gpt-image-2", name: "比例验收", operations: ["image.generate"] }, fingerprint: "f",
    tests: [{ id: "test", requestId: "request", supplierId: "isolated", sourceId: "source", connectionId: "fixture", group: "默认群组", modelId: "gpt-image-2", provider: "openai", fingerprint: "f", dedupeKey: "d", resolution: "4K", ratio: "16:9", expectedWidth: 3840, expectedHeight: 2160, actualWidth: 3840, actualHeight: 2160, parameters: { size: "3840x2160" }, status: "succeeded", createdAt: "now", updatedAt: "now" }],
  }).model;
  const connectionResponse = await request.post("/api/providers", { data: {
    name: "隔离比例验收", provider: "rest", apiKey: "no-paid-generation",
    config: { baseUrl: "https://isolated.invalid", connector: { ...structuredClone(CANGYUAN_IMAGE_CONNECTOR), models: [descriptor, { id: "sparse-image", name: "简单型号", operations: ["image.generate"], parameters: [] }] } },
  } });
  expect(connectionResponse.ok()).toBeTruthy();
  const connection = await connectionResponse.json();
  const canvas = await (await request.post("/api/canvas", { data: { title: "固定面板与比例", graph: { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [{ id: "image", type: "workflow", position: { x: 80, y: 30 }, style: { width: 420, height: 180 }, data: { nodeType: "image-generation", label: "比例验收", provider: "rest", connectionId: connection.id, model: descriptor.id, parameters: { size: "3840x2160", size_tier: "4K" }, parts: [], inputs: [], outputs: [{ id: "images", kind: "image", label: "图片" }] } }] } } })).json();
  let submissions = 0;
  await page.route("**/api/runs", async route => { if (route.request().method() === "POST") { submissions++; await route.abort(); } else await route.continue(); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/canvas/${canvas.id}`);
  const open = () => page.getByRole("button", { name: "打开 比例验收 模型与参数", exact: true }).click();
  await open();
  const panel = page.getByRole("dialog", { name: "比例验收 模型与参数" });
  const size = panel.getByLabel("画面比例", { exact: true });
  await expectParameterValue(size, "3840x2160");
  // A root-owned card retains its screen width independently of node geometry.
  await expectParameterDockWidth(panel);
  const assertFloating = () => expect.poll(async () => (await floatingPanelGeometry(panel)).floatingError).toBeLessThanOrEqual(1);
  await assertFloating();
  const options = (await readParameterOptions(size)).map(option => option.label);
  expect(options.filter(label => label.includes("4K ·") && /\d+:\d+/u.test(label))).toHaveLength(11);
  expect(options.some(label => /自动.*提示词.*参考图/u.test(label))).toBe(true);
  await chooseParameterOption(size, "2160x3840");
  await chooseParameterOption(size, "auto");
  await expect.poll(async () => (await (await request.get(`/api/canvas/${canvas.id}`)).json()).graph.nodes[0].data.parameters).toMatchObject({ size: "auto", size_tier: "4K" });
  await openParameterAdvanced(panel);
  await openParameterDetails(panel, "参数与来源");
  await assertFloating();
  const body = panel.locator(".node-config-popover-body");
  await expect(body).toHaveCSS("overflow-y", "auto");
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await assertFloating();
  // Connection controls scroll with the rest of the panel. Return to the top
  // before using them, as a user would after inspecting the lower parameters.
  await body.hover({ position: { x: 16, y: 16 } });
  await page.mouse.wheel(0, -5000);
  await expect(body).toHaveJSProperty("scrollTop", 0);
  const modelSelect = panel.getByRole("combobox", { name: "比例验收 模型", exact: false });
  await expect(modelSelect).toBeInViewport({ ratio: 1 });
  await expect(panel.getByLabel("当前线路", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole("button", { name: "比例验收 线路", exact: true })).toBeInViewport({ ratio: 1 });
  await settledScreenshot(page, { path: testInfo.outputPath("panel-scrolled-back-to-model.png") }, testInfo, "panel-scrolled-back-to-model");
  const modelBox = await modelSelect.boundingBox();
  const bodyBox = await body.boundingBox();
  expect(modelBox!.y).toBeGreaterThanOrEqual(bodyBox!.y);
  expect(modelBox!.y + modelBox!.height).toBeLessThanOrEqual(bodyBox!.y + bodyBox!.height);
  await modelSelect.click();
  // This manual connector fixture has no successful Key membership receipt.
  await panel.getByRole("tab", { name: /^全部型号 /u }).click();
  const menu = panel.getByRole("listbox");
  await expect(menu).toBeInViewport({ ratio: 1 });
  // ModelPicker uses the browser top layer and may open beside or beyond the
  // inspector. Its own viewport margin, not the scrolling parent, bounds it.
  await expect.poll(() => menu.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft ?? 0) + 12;
    const top = (viewport?.offsetTop ?? 0) + 12;
    const right = left + (viewport?.width ?? window.innerWidth) - 24;
    const bottom = top + (viewport?.height ?? window.innerHeight) - 24;
    return Math.max(left - bounds.left, top - bounds.top, bounds.right - right, bounds.bottom - bottom);
  })).toBeLessThanOrEqual(1);
  await assertFloating();
  await panel.getByRole("option", { name: "简单型号", exact: true }).click();
  await assertFloating();
  await expect(body).toHaveJSProperty("scrollTop", 0);
  await panel.getByRole("combobox", { name: "比例验收 模型", exact: false }).click();
  await panel.getByRole("tab", { name: /^全部型号 /u }).click();
  await panel.getByRole("option", { name: "比例验收", exact: true }).click();
  await panel.getByRole("group", { name: "自动与输出分辨率快捷档位" }).locator('button[data-value="4K"]').click();
  await chooseParameterOption(size, "auto");
  await page.reload();
  await open();
  await expectParameterValue(size, "auto");
  await expect(panel.getByRole("group", { name: "自动与输出分辨率快捷档位" }).locator('button[data-value="4K"]')).toHaveAttribute("aria-pressed", "true");
  await assertFloating();
  await settledScreenshot(page, { path: testInfo.outputPath("attached-panel-ratios.png") }, testInfo, "attached-panel-ratios");
  await assertFloating();
  await page.setViewportSize({ width: 1280, height: 720 });
  await assertFloating();
  await settledScreenshot(page, { path: testInfo.outputPath("panel-within-viewport.png") }, testInfo, "panel-within-viewport");
  await page.setViewportSize({ width: 760, height: 580 });
  await assertFloating();
  await page.getByRole("button", { name: "关闭 比例验收 参数", exact: true }).click({ trial: true });
  expect((await (await request.get(`/api/canvas/${canvas.id}`)).json()).graph.nodes[0].position).toEqual({ x: 80, y: 30 });
  expect(submissions).toBe(0);
});
