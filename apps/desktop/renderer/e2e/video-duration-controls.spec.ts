import { expectQuotedAmount } from "./helpers/readable-facts";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { remainingVideoModel, type ModelDescriptor } from "@super-canvas/providers";
import type { CanvasResponse, ProviderConnectionView } from "../lib/client-api";
import { CANGYUAN_IMAGE_CONNECTOR } from "../lib/provider-presets";
import { chooseParameterOption, expectParameterValue, openParameterDetails, readParameterOptions } from "./helpers/parameter-controls";

const checkedAt = "2026-10-09T02:00:00.000Z";
const label = "视频时长验收";
const origin = "https://video-duration-controls.invalid";
const continuous: ModelDescriptor = {
  id: "duration-continuous-request", name: "连续时长 · 按次渠道",
  operations: ["video.generate"], inputKinds: ["text"], outputKinds: ["video"],
  metadata: { canvasRunnable: true, clampNumericParameters: true },
  parameters: [{ key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 5, min: 4, max: 30, step: 1 }],
  pricing: { kind: "per-request", currency: "CNY", unitAmount: 5.5, checkedAt, confidence: "exact" },
};
const conditional: ModelDescriptor = {
  ...continuous, id: "duration-conditional-seconds", name: "条件时长 · 按秒渠道",
  parameters: [
    { key: "resolution", label: "视频分辨率", control: "select", default: "720p", options: [{ value: "720p", label: "720p" }, { value: "1080p", label: "1080p" }] },
    { key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 5, min: 4, max: 30, step: 1,
      constraints: [{ when: [{ parameter: "resolution", values: ["1080p"] }], max: 12 }] },
  ],
  pricing: { kind: "tiered", currency: "CNY", billingUnit: "second", checkedAt, confidence: "exact", tiers: [
    { id: "720p", label: "720p", price: 0.2, dimension: "resolution", value: "720p" },
    { id: "1080p", label: "1080p", price: 0.4, dimension: "resolution", value: "1080p" },
  ] },
};
const discrete: ModelDescriptor = {
  ...continuous, id: "duration-discrete", name: "离散时长 · 5 或 10 秒",
  parameters: [{ key: "duration", label: "视频时长", control: "select", valueType: "integer", default: 5,
    options: [{ value: 5, label: "5 秒" }, { value: 10, label: "10 秒" }] }],
};
const fixedSelect: ModelDescriptor = {
  ...continuous, id: "duration-fixed-select", name: "固定时长 · 单一档位",
  parameters: [{ key: "duration", label: "视频时长", control: "select", valueType: "integer", default: 30, options: [{ value: 30, label: "30 秒" }] }],
};
const fixedSeconds: ModelDescriptor = {
  ...continuous, id: "duration-fixed-seconds", name: "固定时长 · seconds 原始参数",
  parameters: [{ key: "seconds", label: "视频时长", control: "number", valueType: "integer", default: 30, min: 30, max: 30, step: 1 }],
};
const unknownMaximum: ModelDescriptor = {
  ...continuous, id: "duration-unknown-maximum", name: "时长上限未公开",
  metadata: { canvasRunnable: true },
  parameters: [{ key: "duration", label: "视频时长", control: "number", valueType: "integer", min: 4, step: 1 }],
};
const legacyValue: ModelDescriptor = {
  ...continuous, id: "duration-saved-outside-range", name: "保留非法历史时长",
  metadata: { canvasRunnable: true },
};
const suggestedValues: ModelDescriptor = {
  ...unknownMaximum, id: "duration-suggested-values", name: "时长建议含自动哨兵",
  parameters: [{ key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 5, min: 4, max: 30, step: 1,
    options: [{ value: -1, label: "自动" }, { value: 5, label: "5 秒" }] }],
};
const unverifiedMaximum: ModelDescriptor = {
  ...continuous, id: "duration-unverified-safety-maximum", name: "真实上限待确认 · 安全限制 30 秒",
  metadata: { canvasRunnable: true, durationRangeUnverified: true },
};
const referenceConditional: ModelDescriptor = {
  ...continuous, id: "duration-with-reference-video", name: "参考视频条件时长",
  metadata: { canvasRunnable: true, durationMaxWithReferenceVideo: 18 },
  parameters: [{ key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 5, min: 4, max: 29, step: 1 }],
};
const jiasuUndocumented: ModelDescriptor = {
  ...remainingVideoModel("jiasu", "jiasu-undocumented-fixture", {
    id: "jiasu-undocumented-fixture", name: "未公布时长的其他视频型号", operations: ["video.generate"],
    metadata: { canvasRunnable: true, jiasuCatalogRecord: { supportedEndpointTypes: ["openai-video"], apiParameters: [] } },
  }, { group: "vip" })!,
  pricing: { kind: "per-request", currency: "CNY", unitAmount: 1.1, checkedAt, confidence: "exact" },
};
const jiasuUserFallback: ModelDescriptor = {
  ...remainingVideoModel("jiasu", "seedance2.5-全参真人", {
    id: "seedance2.5-全参真人", name: "seedance2.5-全参真人", operations: ["video.generate"], metadata: { canvasRunnable: true },
  }, { group: "vip" })!,
  pricing: { kind: "per-request", currency: "CNY", unitAmount: 1.1, checkedAt, confidence: "exact" },
};
const jiasu20UserFallback: ModelDescriptor = {
  ...remainingVideoModel("jiasu", "seedance2.0-mini-A", {
    id: "seedance2.0-mini-A", name: "seedance2.0-mini-A", operations: ["video.generate"], metadata: { canvasRunnable: true },
  }, { group: "vip" })!,
};
const documentedDefaults: ModelDescriptor = {
  ...remainingVideoModel("jiasu", "jiasu-exact-default-fixture", {
    id: "jiasu-exact-default-fixture", name: "精确默认值隔离合同", operations: ["video.generate"],
    metadata: { jiasuCatalogRecord: { supportedEndpointTypes: ["openai-video"], apiParameters: [
      { name: "duration", default: "8" }, { name: "resolution", default: "1080p" },
    ] } },
  }, { group: "vip" })!,
  pricing: { kind: "per-request", currency: "CNY", unitAmount: 1.1, checkedAt, confidence: "exact" },
};
const manualDuration: ModelDescriptor = { ...continuous, id: "manual-free-duration", name: "手动配置自由时长",
  metadata: { source: "manual", canvasRunnable: true },
  parameters: [{ key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 35, min: 1 }],
};
const nativeUnknown: ModelDescriptor = { ...remainingVideoModel("chentu", "grok--video1.0")!,
  pricing: { kind: "per-request", currency: "CNY", unitAmount: 1.1, checkedAt, confidence: "exact" },
};
const chentuOverseas: ModelDescriptor = { ...remainingVideoModel("chentu", "rh-minimaxh3-overseas")!,
  pricing: { kind: "per-request", currency: "CNY", unitAmount: 1.2, checkedAt, confidence: "exact" },
};
const customBounded: ModelDescriptor = { ...continuous, id: "duration-custom-bounded", name: "开放数字字段具有明确时长范围",
  parameters: continuous.parameters!.map(parameter => ({ ...parameter, allowCustomValue: true })),
};
const models = [continuous, conditional, discrete, fixedSelect, fixedSeconds, unknownMaximum, legacyValue, suggestedValues, unverifiedMaximum, referenceConditional, jiasuUndocumented, jiasuUserFallback, jiasu20UserFallback, documentedDefaults, manualDuration, nativeUnknown, chentuOverseas, customBounded];

test.beforeAll(() => {
  expect(process.env.PLAYWRIGHT_BASE_URL, "时长验收必须使用 globalSetup 的隔离数据库与 profile").toBeFalsy();
});

async function setup(page: Page, request: APIRequestContext, initial: ModelDescriptor, extraParameters: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1440, height: 1080 });
  const errors: string[] = [];
  let submissions = 0, supplierRequests = 0;
  page.on("pageerror", error => errors.push(error.message));
  // The fixture has no upstream service. Deny every external browser request,
  // and refuse run submissions even if a control accidentally triggers one.
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/runs") && route.request().method() === "POST") {
      submissions++;
      return route.abort();
    }
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      if (url.origin === origin) supplierRequests++;
      return route.abort();
    }
    return route.continue();
  });
  await page.route(/\/api\/suppliers(?:\?.*)?$/u, route => route.fulfill({ json: [] }));
  const created = await request.post("/api/providers", { data: {
    name: "视频时长隔离供应商", provider: "rest", apiKey: "isolated-no-paid-generation",
    config: { baseUrl: origin, defaultModel: initial.id,
      connector: { ...structuredClone(CANGYUAN_IMAGE_CONNECTOR), models, restrictModels: true } },
  } });
  expect(created.ok()).toBeTruthy();
  const stored: ProviderConnectionView = await created.json();
  const connection: ProviderConnectionView = {
    ...stored, apiKey: "", apiKeySet: true, apiKeyUsable: true,
    config: { ...stored.config, supplierKey: "custom-video-duration-controls", supplierName: "时长验收供应商",
      usage: "canvas", modelGroup: "视频", accountKeyGroup: "视频", modelScanStatus: "live",
      modelCatalogModels: models, scannedModelIds: models.map(model => model.id) },
  };
  // POST /api/providers intentionally discards client-provided scan state;
  // represent an authoritative completed scan in the GET fixture instead.
  await page.route(/\/api\/providers(?:\?.*)?$/u, route => route.request().method() === "GET"
    ? route.fulfill({ json: [connection] }) : route.continue());
  await page.route(`**/api/providers/${connection.id}/models*`, route => route.fulfill({
    json: models, headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" },
  }));
  const parameters = { ...Object.fromEntries((initial.parameters ?? []).filter(parameter => parameter.default !== undefined)
    .map(parameter => [parameter.key, parameter.default])), ...extraParameters };
  const createdCanvas = await request.post("/api/canvas", { data: { title: `视频时长控件隔离验收 ${crypto.randomUUID()}`, graph: {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [
      { id: "duration-prompt", type: "workflow", position: { x: 590, y: 60 },
        data: { nodeType: "prompt", label: "时长验收提示词", parts: [{ type: "text", text: "隔离参数检查" }],
          outputs: [{ id: "prompt", kind: "text", label: "提示词" }] } },
      { id: "duration-video", type: "workflow", position: { x: 90, y: 60 }, style: { width: 420, height: 180 },
        data: { nodeType: "video-generation", label, provider: "rest", connectionId: connection.id,
          model: initial.id, qualityMode: "custom", parameters, parts: [],
          inputs: [{ id: "prompt", kind: "text", label: "提示词" }], outputs: [{ id: "result", kind: "video", label: "视频" }] } },
    ],
    edges: [{ id: "duration-prompt-video", source: "duration-prompt", sourceHandle: "prompt",
      target: "duration-video", targetHandle: "prompt", type: "smoothstep" }],
  } } });
  expect(createdCanvas.ok()).toBeTruthy();
  const canvas: CanvasResponse = await createdCanvas.json();
  const saved = async (): Promise<CanvasResponse> => {
    const response = await request.get(`/api/canvas/${canvas.id}`);
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const savedParameters = async () => (await saved()).graph.nodes.find(node => node.id === "duration-video")!.data.parameters;
  const geometry = (value: CanvasResponse) => ({
    nodes: value.graph.nodes.map(node => ({ id: node.id, position: node.position })), edges: value.graph.edges,
  });
  const baseline = geometry(canvas);
  const panel = page.getByRole("dialog", { name: `${label} 模型与参数`, exact: true });
  const picker = panel.getByRole("combobox", { name: `${label} 模型`, exact: false });
  const closeSidebar = async () => {
  };
  const open = async () => {
    await page.getByRole("button", { name: `打开 ${label} 模型与参数`, exact: true }).click();
    await expect(panel).toBeVisible();
    await openParameterDetails(panel, "价格明细");
    await expect(picker).toContainText(initial.name);
    // Wait for actual canvas/model controls before closing the first-frame
    // desktop drawer; do the same after reload before shrinking the viewport.
    await closeSidebar();
  };
  await page.goto(`/canvas/${canvas.id}`);
  await open();
  const choose = async (model: ModelDescriptor) => {
    await picker.click();
    await panel.getByRole("option", { name: model.name, exact: true }).click();
    await expect(picker).toContainText(model.name);
    await openParameterDetails(panel, "价格明细");
  };
  const assertUnmoved = async () => expect(geometry(await saved())).toEqual(baseline);
  const safe = () => {
    expect({ submissions, supplierRequests }).toEqual({ submissions: 0, supplierRequests: 0 });
    expect(errors).toEqual([]);
  };
  return { panel, picker, choose, open, savedParameters, assertUnmoved, safe };
}

async function expectContained(control: Locator, width: number) {
  const dimensions = await control.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, width: bounds.width, scroll: element.scrollWidth, client: element.clientWidth };
  });
  expect(dimensions.width).toBeGreaterThan(0);
  expect(dimensions.left).toBeGreaterThanOrEqual(-1);
  expect(dimensions.right).toBeLessThanOrEqual(width + 1);
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1);
}

test("视频候选菜单列完整型号与所有报价，参数留在下方控件", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, conditional, { duration: 30, resolution: "720p" });
  const before = await f.savedParameters();
  await f.picker.click();
  const selected = f.panel.getByRole("option", { name: conditional.name, exact: true });
  await expect(selected).toHaveAttribute("aria-selected", "true");
  await expect(selected).toContainText("0.2–0.4 CNY / 秒 · 2 档");
  const preview = f.panel.getByRole("region", { name: "价格明细", exact: true });
  await expect(preview).toContainText(conditional.id);
  await expect(preview).toContainText("CNY / 秒");
  const tiers = preview.getByRole("table", { name: "价格档位", exact: true });
  await expect(tiers.getByRole("row")).toHaveCount(3);
  await expect(tiers.getByRole("row", { name: "720p 0.2", exact: true }).getByRole("cell")).toHaveText("0.2");
  await expect(tiers.getByRole("row", { name: "1080p 0.4", exact: true }).getByRole("cell")).toHaveText("0.4");
  const currentTiers = f.panel.getByLabel("当前参数价格", { exact: true }).getByRole("table", { name: "价格档位", exact: true });
  const currentCell = currentTiers.getByRole("row", { name: "720p 0.2 当前参数", exact: true }).getByRole("cell");
  await expect(currentCell).toContainText("当前参数");
  await expect(currentCell).toHaveCSS("box-shadow", /inset/u);
  await expect(currentTiers.getByText("当前参数", { exact: true })).toHaveCount(1);
  await expect(currentTiers.getByRole("row", { name: "1080p 0.4", exact: true }).getByRole("cell")).not.toContainText("当前参数");
  await expect(selected).not.toContainText("时长：");
  await expect(selected).not.toContainText("时长 ≤");
  await expect(selected).not.toContainText("默认参数");
  const shorter = f.panel.getByRole("option", { name: discrete.name, exact: true });
  await expect(shorter).toContainText("5.5 CNY / 次");
  await expect(shorter).not.toContainText("时长：");
  await expect(shorter).not.toContainText("当前参数不支持");
  const unknownResolution = f.panel.getByRole("option", { name: jiasuUserFallback.name, exact: true });
  await expect(unknownResolution).toContainText("1.1 CNY / 次");
  await expect(unknownResolution).not.toContainText("时长：");
  await expect(unknownResolution).not.toContainText("分辨率：供应商默认");
  await expect(unknownResolution).not.toContainText("当前分辨率未确认");
  await expect(unknownResolution).toHaveAttribute("aria-disabled", "false");
  await expect(f.panel.getByRole("slider", { name: "视频时长", exact: true })).toHaveValue("30");
  expect(await f.savedParameters()).toEqual(before);
  await testInfo.attach("候选型号真实参数与报价数据", { body: await page.screenshot(), contentType: "image/png" });
  await f.picker.press("Escape");
  await f.assertUnmoved();
  f.safe();
});

test("连续视频时长通过键盘和鼠标选择，按次费用不随秒数加价，保存刷新和窄窗均正确", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, continuous);
  try {
    const slider = f.panel.getByRole("slider", { name: "视频时长", exact: true });
    const range = f.panel.locator(".parameter-duration-range");
    const price = f.panel.getByLabel("当前参数价格", { exact: true });
    await expect(slider).toHaveAttribute("type", "range");
    await expect(slider).toHaveClass(/parameter-duration-slider nodrag nopan/u);
    await expect(slider).toHaveAttribute("min", "4");
    await expect(slider).toHaveAttribute("max", "30");
    await expect(slider).toHaveAttribute("step", "1");
    await expect(slider).toHaveValue("5");
    await expect(slider).toHaveAttribute("aria-valuetext", "5 秒");
    await expect(range.locator("output")).toHaveText("5 秒");
    await expect(range.locator(".parameter-duration-bounds span")).toHaveText(["4 秒", "30 秒"]);
    await expectQuotedAmount(price.getByRole("region", { name: "型号报价", exact: true }), 5.5, "CNY", "次");
    await expect(price).toContainText("本次预计费用 5.5 CNY");
    await slider.press("Home");
    await expect(slider).toHaveValue("4");
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("5");
    await slider.press("End");
    await expect(slider).toHaveValue("30");
    await slider.press("ArrowLeft");
    await expect(slider).toHaveValue("29");

    const bounds = await slider.boundingBox();
    expect(bounds).not.toBeNull();
    await slider.click({ position: { x: bounds!.width / 2, y: bounds!.height / 2 } });
    await expect(slider).toHaveValue("17");
    const centerY = bounds!.y + bounds!.height / 2;
    await page.mouse.move(bounds!.x + bounds!.width / 2, centerY);
    await page.mouse.down();
    await page.mouse.move(bounds!.x + bounds!.width / 4, centerY, { steps: 8 });
    await page.mouse.up();
    const mouseValue = Number(await slider.inputValue());
    expect(Number.isInteger(mouseValue)).toBe(true);
    expect(mouseValue).toBeGreaterThanOrEqual(4);
    expect(mouseValue).toBeLessThan(17);
    await expect(range.locator("output")).toHaveText(`${mouseValue} 秒`);
    await expect.poll(async () => (await f.savedParameters())?.duration).toBe(mouseValue);
    await expect(price).toContainText("本次预计费用 5.5 CNY");
    await f.assertUnmoved();

    await page.reload(); await f.open();
    await expect(slider).toHaveValue(String(mouseValue));
    await expect(slider).toHaveAttribute("aria-valuetext", `${mouseValue} 秒`);
    expect(typeof (await f.savedParameters())?.duration).toBe("number");
    await page.setViewportSize({ width: 620, height: 980 });
    await expectContained(f.panel, 620);
    for (const grid of await f.panel.locator(".parameter-grid:visible").all()) await expectContained(grid, 620);
    await expectContained(range, 620);
    await expectContained(slider, 620);
    await slider.click({ trial: true });
    await f.assertUnmoved();
    await page.screenshot({ path: testInfo.outputPath("video-duration-continuous-narrow.png") });
  } finally { f.safe(); }
});

test("分辨率切换收紧滑条但保留旧秒数，明确修正后按秒费用保存恢复", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, conditional);
  try {
    const slider = f.panel.getByRole("slider", { name: "视频时长", exact: true });
    const resolution = f.panel.getByLabel("视频分辨率", { exact: true });
    const price = f.panel.getByLabel("当前参数价格", { exact: true });
    await expect(slider).toHaveAttribute("max", "30");
    await expect(price).toContainText("本次预计费用 1 CNY");
    await slider.press("End");
    await expect(slider).toHaveValue("30");
    await expect(price).toContainText("分辨率=720p · 0.2 CNY / 秒");
    await expect(price).toContainText("本次预计费用 6 CNY");
    await chooseParameterOption(resolution, "1080p");
    await expect(slider).toHaveAttribute("max", "12");
    await expect(slider).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.locator(".parameter-duration-saved")).toContainText("当前值：30 · 目录范围：4–12 秒");
    await expect.poll(f.savedParameters).toEqual({ resolution: "1080p", duration: 30 });
    await expect(price).toContainText("本次预计费用 —");
    await expect(f.panel.getByTestId("param-panel-unit-price")).toContainText("0.2–0.4 CNY / 秒");
    await expect(f.panel.getByTestId("param-panel-total-price")).toHaveText("—");
    await slider.press("End");
    await expect(slider).toHaveValue("12");
    await expect(slider).toHaveAttribute("aria-valuetext", "12 秒");
    await expect(f.panel.locator(".parameter-duration-bounds span")).toHaveText(["4 秒", "12 秒"]);
    await expect(price).toContainText("分辨率=1080p · 0.4 CNY / 秒");
    await expect(price).toContainText("本次预计费用 4.8 CNY");
    await slider.press("ArrowLeft");
    await expect(slider).toHaveValue("11");
    await expect(price).toContainText("本次预计费用 4.4 CNY");
    await expect.poll(f.savedParameters).toEqual({ resolution: "1080p", duration: 11 });
    await page.reload(); await f.open();
    await expectParameterValue(resolution, "1080p");
    await expect(slider).toHaveValue("11");
    await expect(slider).toHaveAttribute("max", "12");
    await expect(price).toContainText("本次预计费用 4.4 CNY");
    await chooseParameterOption(resolution, "720p");
    await expect(slider).toHaveAttribute("max", "30");
    await expect(slider).toHaveValue("11");
    await expect(price).toContainText("本次预计费用 2.2 CNY");
    await expect.poll(f.savedParameters).toEqual({ resolution: "720p", duration: 11 });
    await f.assertUnmoved();
    await f.panel.screenshot({ path: testInfo.outputPath("video-duration-conditional-price.png") });
  } finally { f.safe(); }
});

test("离散时长下拉与固定时长静态展示保留供应商档位，并保存原始 seconds 参数键", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, discrete);
  try {
    const duration = f.panel.getByLabel("视频时长", { exact: true });
    await expect(duration).toHaveRole("combobox");
    expect((await readParameterOptions(duration)).filter(option => option.value).map(option => option.value))
      .toEqual(["5", "10"]);
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    await chooseParameterOption(duration, "10");
    await expectParameterValue(duration, "10");
    await expect.poll(f.savedParameters).toEqual({ duration: 10 });

    await f.choose(fixedSelect);
    await expect(duration).toHaveRole("textbox");
    await expect(duration).toHaveAttribute("aria-readonly", "true");
    await expectParameterValue(duration, "30");
    expect((await readParameterOptions(duration)).filter(option => option.value).map(option => option.label)).toEqual(["30 秒"]);
    await expect.poll(f.savedParameters).toEqual({ duration: 30 });

    await f.choose(fixedSeconds);
    await expectParameterValue(duration, "30");
    await expect(duration).toHaveRole("textbox");
    await expect(duration).toHaveAttribute("aria-readonly", "true");
    expect((await readParameterOptions(duration)).filter(option => option.value).map(option => option.label)).toEqual(["30 秒"]);
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    await expect.poll(f.savedParameters).toEqual({ seconds: 30 });
    await f.assertUnmoved();
    await f.panel.screenshot({ path: testInfo.outputPath("video-duration-fixed-seconds.png") });
  } finally { f.safe(); }
});

test("未知上限、非法历史值与自动哨兵建议不伪造视频时长范围", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, unknownMaximum, { duration: 45 });
  try {
    const duration = f.panel.getByLabel("视频时长", { exact: true });
    await expect(duration).toHaveRole("combobox");
    await expectParameterValue(duration, "45");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(duration).not.toHaveAttribute("max");
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    expect((await readParameterOptions(duration)).filter(option => !option.disabled).map(option => option.label)).toEqual(["供应商默认（未公开可选范围）"]);
    await expect.poll(f.savedParameters).toEqual({ duration: 45 });

    await f.choose(legacyValue);
    await expect(duration).toHaveAttribute("type", "range");
    await expect(duration).toHaveAttribute("max", "30");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.locator(".parameter-duration-saved")).toContainText("当前值：45 · 目录范围：4–30 秒");
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect.poll(f.savedParameters).toEqual({ duration: 45 });
    await f.panel.getByRole("button", { name: "使用 5 秒", exact: true }).click();
    await expect(f.panel.getByRole("slider", { name: "视频时长", exact: true })).toHaveValue("5");
    await f.choose(suggestedValues);
    await expect(duration).toHaveRole("combobox");
    await expectParameterValue(duration, "5");
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    expect((await readParameterOptions(duration)).filter(option => !option.disabled).map(option => option.label)).toEqual(["供应商默认（未公开可选范围）"]);
    await expect.poll(f.savedParameters).toEqual({ duration: 5 });
    await f.choose(unverifiedMaximum);
    await expect(duration).toHaveRole("combobox");
    await expectParameterValue(duration, "5");
    await expect(duration).not.toHaveAttribute("max");
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    await expect(f.panel.locator(".parameter-duration-bounds")).toHaveCount(0);
    await expect.poll(f.savedParameters).toEqual({ duration: 5 });
    await f.assertUnmoved();
    await f.panel.screenshot({ path: testInfo.outputPath("video-duration-no-guessed-range.png") });
  } finally { f.safe(); }
});

test("失效历史枚举保留并提示，下拉只允许当前供应商档位", async ({ page, request }) => {
  const f = await setup(page, request, discrete, { duration: 35 });
  try {
    const duration = f.panel.getByLabel("视频时长", { exact: true });
    await expect(duration).toHaveRole("combobox");
    await expectParameterValue(duration, "35");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.getByText("当前值：35 · 目录时长：5 秒 / 10 秒。", { exact: true })).toBeVisible();
    expect((await readParameterOptions(duration)).filter(option => !option.disabled).map(option => option.value)).toEqual(["", "5", "10"]);
    await expect.poll(f.savedParameters).toEqual({ duration: 35 });
    await chooseParameterOption(duration, "10");
    await expect(duration).not.toHaveAttribute("aria-invalid", "true");
    await expect.poll(f.savedParameters).toEqual({ duration: 10 });
    await page.reload(); await f.open();
    await expectParameterValue(duration, "10");
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("非Seedance时长下拉保留旧38秒与720p，选择默认解除别名冲突并恢复报价", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, jiasuUndocumented, { duration: 38, seconds: 35, resolution: "720p" });
  try {
    const duration = f.panel.getByLabel(jiasuUndocumented.parameters!.find(parameter => parameter.key === "duration")!.label, { exact: true });
    const resolution = f.panel.getByLabel("输出分辨率", { exact: true });
    const price = f.panel.getByLabel("当前参数价格", { exact: true });
    await expect(duration).toHaveRole("combobox");
    await expect(duration).not.toHaveAttribute("max");
    await expect(resolution).toHaveAttribute("type", "text");
    await expect(resolution).not.toHaveAttribute("aria-invalid", "true");
    await expectParameterValue(duration, "38");
    await expect(resolution).toHaveValue("720p");
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    await expect(price).toContainText("本次预计费用 —");
    await expect(f.panel.getByTestId("param-panel-unit-price")).toContainText("1.1 CNY / 次");
    await expect(f.panel.getByTestId("param-panel-total-price")).toHaveText("—");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 38, seconds: 35, resolution: "720p" });
    await page.reload(); await f.open();
    await expectParameterValue(duration, "38");
    await expect(resolution).toHaveValue("720p");
    await f.panel.screenshot({ path: testInfo.outputPath("jiasu-unknown-preserved-unconfirmed.png") });
    await resolution.evaluate(element => element.scrollIntoView({ block: "center" }));
    await expect(resolution).toBeInViewport({ ratio: 1 });
    await f.panel.screenshot({ path: testInfo.outputPath("jiasu-unknown-preserved-resolution.png") });
    await chooseParameterOption(duration, "");
    await expect.poll(async () => {
      const saved = (await f.savedParameters())!;
      return { duration: saved.duration, seconds: saved.seconds, resolution: saved.resolution };
    }).toEqual({ duration: undefined, seconds: undefined, resolution: "720p" });
    await expect(price).toContainText("本次预计费用 1.1 CNY");
    await resolution.fill(""); await resolution.blur();
    await expect.poll(async () => {
      const saved = (await f.savedParameters())!;
      return ["duration", "seconds", "resolution"].filter(key => key in saved);
    }).toEqual([]);
    await expect(price).toContainText("本次预计费用 1.1 CNY");
    await page.reload(); await f.open();
    await expectParameterValue(duration, "");
    await expect(resolution).toHaveValue("");
    await expect(price).toContainText("本次预计费用 1.1 CNY");
    await f.assertUnmoved();
    await f.panel.screenshot({ path: testInfo.outputPath("jiasu-unknown-supplier-defaults.png") });
  } finally { f.safe(); }
});

test("佳速全参真人采用用户1至30秒兜底，保留旧38并明确修正为29，开放分辨率原样保留", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, jiasuUserFallback, { duration: 38, seconds: 35, resolution: "720p" });
  try {
    const duration = f.panel.getByRole("slider", { name: "视频时长", exact: true });
    const resolution = f.panel.getByLabel("输出分辨率", { exact: true });
    const prices = f.panel.getByLabel("当前参数价格", { exact: true });
    await expect(duration).toHaveAttribute("min", "1");
    await expect(duration).toHaveAttribute("max", "30");
    await expect(duration).toHaveAttribute("step", "1");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.locator(".parameter-duration-range output")).toHaveText("38（已保存）");
    await expect(f.panel.locator('[data-duration-source="user-fallback"]')).toContainText("用户兜底范围：1–30 秒");
    await openParameterDetails(f.panel, "参数与来源");
    await expect(f.panel.locator(".parameter-sources")).toContainText("供应商未公布完整范围；已公布的限制仍优先适用。");
    await expect(resolution).toHaveValue("720p");
    await expect(resolution).toHaveAttribute("type", "text");
    await expect(resolution).not.toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.getByRole("status", { name: "当前参数与目录数据" })).not.toContainText("输出分辨率 · 当前值：720p");
    await expect(f.panel.getByRole("status", { name: "当前参数与目录数据" })).not.toContainText(/未确认|不支持|不可运行/u);
    await expect(prices).toContainText("本次预计费用 —");
    await expect(f.panel.getByTestId("param-panel-unit-price")).toContainText("1.1 CNY / 次");
    await expect(f.panel.getByTestId("param-panel-total-price")).toHaveText("—");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 38, seconds: 35, resolution: "720p" });
    await page.reload(); await f.open();
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 38, seconds: 35, resolution: "720p" });
    await f.panel.screenshot({ path: testInfo.outputPath("jiasu-user-fallback-preserved-38.png") });
    await duration.press("End"); await duration.press("ArrowLeft");
    await expect(duration).toHaveValue("29");
    await expect(duration).not.toHaveAttribute("aria-invalid", "true");
    await expect.poll(async () => (await f.savedParameters())?.seconds).toBeUndefined();
    await expect.poll(f.savedParameters).toMatchObject({ duration: 29, resolution: "720p" });
    await expect(prices).toContainText("本次预计费用 1.1 CNY");
    await resolution.fill(""); await resolution.blur();
    await expect.poll(f.savedParameters).toMatchObject({ duration: 29 });
    await expect.poll(async () => (await f.savedParameters())?.resolution).toBeUndefined();
    await expect(prices).toContainText("本次预计费用 1.1 CNY");
    await page.reload(); await f.open();
    await expect(duration).toHaveValue("29"); await expect(resolution).toHaveValue("");
    await expect(prices).toContainText("本次预计费用 1.1 CNY");
    await f.panel.screenshot({ path: testInfo.outputPath("jiasu-user-fallback-29-restored.png") });
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("未公布范围的Seedance2.0采用用户1至15秒兜底，型号切换不会借用2.5的30秒上限", async ({ page, request }) => {
  const f = await setup(page, request, jiasu20UserFallback, { duration: 29 });
  try {
    const duration = f.panel.getByRole("slider", { name: "视频时长", exact: true });
    await expect(duration).toHaveAttribute("min", "1"); await expect(duration).toHaveAttribute("max", "15");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.locator('[data-duration-source="user-fallback"]')).toContainText("用户兜底范围：1–15 秒");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 29 });
    await duration.press("End");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 15 });
    await page.reload(); await f.open();
    await expect(duration).toHaveValue("15");
    await f.choose(jiasuUserFallback);
    await expect(duration).toHaveAttribute("max", "30");
    await f.choose(jiasu20UserFallback);
    await expect(duration).toHaveAttribute("max", "15");
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("时长下拉提供精确声明默认值，保留旧参数并与报价保存一致", async ({ page, request }) => {
  const f = await setup(page, request, documentedDefaults, { duration: 38, resolution: "720p" });
  try {
    const duration = f.panel.getByLabel(documentedDefaults.parameters!.find(parameter => parameter.key === "duration")!.label, { exact: true });
    const resolution = f.panel.getByLabel("输出分辨率", { exact: true });
    const price = f.panel.getByLabel("当前参数价格", { exact: true });
    await expect(duration).toHaveRole("combobox");
    await expect(duration).not.toHaveAttribute("max");
    await expectParameterValue(duration, "38");
    expect((await readParameterOptions(duration)).filter(option => !option.disabled).map(option => option.value)).toEqual(["", "8"]);
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect(resolution).toHaveAttribute("type", "text");
    await expect(resolution).toHaveValue("720p");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 38, resolution: "720p" });
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    await expect(price).toContainText("本次预计费用 1.1 CNY");
    await chooseParameterOption(duration, "8"); await resolution.fill("1080p"); await resolution.blur();
    await expect(duration).not.toHaveAttribute("aria-invalid", "true");
    await expect(resolution).not.toHaveAttribute("aria-invalid", "true");
    await expect.poll(f.savedParameters).toMatchObject({ duration: 8, resolution: "1080p" });
    await expect(price).toContainText("本次预计费用 1.1 CNY");
    await page.reload(); await f.open();
    await expectParameterValue(duration, "8"); await expect(resolution).toHaveValue("1080p");
    await expect(f.panel.locator(".parameter-duration-unavailable")).toContainText("当前值：8");
    await expect(price).toContainText("本次预计费用 1.1 CNY");
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("手动配置缺少上限时也使用下拉，保留历史秒数而不生成无限数字输入框", async ({ page, request }) => {
  const f = await setup(page, request, manualDuration);
  try {
    const duration = f.panel.getByRole("combobox", { name: "视频时长", exact: true });
    await expectParameterValue(duration, "35");
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    expect((await readParameterOptions(duration)).filter(option => !option.disabled).map(option => option.value)).toEqual([""]);
    await expect.poll(f.savedParameters).toEqual({ duration: 35 });
    await page.reload(); await f.open();
    await expectParameterValue(duration, "35");
    await expect.poll(f.savedParameters).toEqual({ duration: 35 });
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("其他供应商原生合同的seconds别名保留到用户明确选择默认", async ({ page, request }) => {
  const f = await setup(page, request, nativeUnknown, { seconds: 38, resolution: "720p" });
  try {
    const duration = f.panel.getByLabel("视频时长", { exact: true });
    await expect(duration).toHaveRole("combobox");
    await expectParameterValue(duration, "38");
    await expect(duration).not.toHaveAttribute("max");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect.poll(f.savedParameters).toMatchObject({ seconds: 38, resolution: "720p" });
    await page.reload(); await f.open();
    await expectParameterValue(duration, "38");
    await chooseParameterOption(duration, "");
    await expect.poll(async () => {
      const saved = (await f.savedParameters())!;
      return ["duration", "seconds"].filter(key => key in saved);
    }).toEqual([]);
    await expect.poll(f.savedParameters).toHaveProperty("resolution", "720p");
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("辰途rh-minimaxh3-overseas旧35秒显示为下拉，选择供应商默认后保存刷新一致", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, chentuOverseas, { duration: 35 });
  try {
    const duration = f.panel.getByRole("combobox", { name: "视频时长", exact: true });
    await expectParameterValue(duration, "35");
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect(f.panel.getByRole("slider")).toHaveCount(0);
    expect((await readParameterOptions(duration)).filter(option => !option.disabled).map(option => option.value)).toEqual([""]);
    await expect.poll(f.savedParameters).toMatchObject({ duration: 35, resolution: "720p" });
    await page.reload(); await f.open();
    await expectParameterValue(duration, "35");
    await f.panel.screenshot({ path: testInfo.outputPath("chentu-rh-minimaxh3-overseas-duration-dropdown.png") });
    await chooseParameterOption(duration, "");
    await expect.poll(async () => (await f.savedParameters())?.duration).toBeUndefined();
    await expect.poll(f.savedParameters).toHaveProperty("resolution", "720p");
    await page.reload(); await f.open();
    await expectParameterValue(duration, "");
    await expect.poll(async () => (await f.savedParameters())?.duration).toBeUndefined();
    await f.assertUnmoved();
  } finally { f.safe(); }
});

test("允许自定义数字但已有明确范围的时长仍使用有界滑块", async ({ page, request }) => {
  const f = await setup(page, request, customBounded, { duration: 35 });
  try {
    const duration = f.panel.getByRole("slider", { name: "视频时长", exact: true });
    await expect(duration).toHaveAttribute("min", "4");
    await expect(duration).toHaveAttribute("max", "30");
    await expect(duration).toHaveAttribute("step", "1");
    await expect(duration).toHaveAttribute("aria-invalid", "true");
    await expect(f.panel.getByRole("spinbutton")).toHaveCount(0);
    await expect.poll(f.savedParameters).toEqual({ duration: 35 });
    await duration.press("End");
    await expect(duration).toHaveValue("30");
    await expect.poll(f.savedParameters).toEqual({ duration: 30 });
    await page.reload(); await f.open();
    await expect(duration).toHaveValue("30");
    await expect(duration).not.toHaveAttribute("aria-invalid", "true");
    await f.assertUnmoved();
  } finally { f.safe(); }
});

for (const reference of [
  { name: "参考视频", maximum: 18, invalidSavedDuration: true, parameters: { reference_videos: [`${origin}/fixtures/reference.mp4`] } },
  { name: "仅参考图片和音频", maximum: 29, invalidSavedDuration: false, parameters: {
    reference_image_urls: [`${origin}/fixtures/reference.png`], reference_audios: [`${origin}/fixtures/reference.mp3`],
  } },
]) {
  test(`${reference.name}决定有效视频时长上限，保存刷新不删除原参考数组`, async ({ page, request }, testInfo) => {
    // Explicit reference parameters exercise the same effective contract as
    // linked video assets, without uploading or fetching any external media.
    const f = await setup(page, request, referenceConditional, {
      ...reference.parameters, ...(reference.invalidSavedDuration ? { duration: 29 } : {}),
    });
    try {
      const slider = f.panel.getByRole("slider", { name: "视频时长", exact: true });
      const price = f.panel.getByLabel("当前参数价格", { exact: true });
      if (reference.invalidSavedDuration) {
        const savedDuration = f.panel.getByLabel("视频时长", { exact: true });
        await expect(savedDuration).toHaveAttribute("type", "range");
        await expect(savedDuration).toHaveAttribute("max", "18");
        await expect(savedDuration).toHaveAttribute("aria-invalid", "true");
        await expect(f.panel.locator(".parameter-duration-saved")).toContainText("当前值：29 · 目录范围：4–18 秒");
        await expect(f.panel.getByRole("status", { name: "当前参数与目录数据" })).toContainText("目录范围：4–18 秒");
        await expect(price).toContainText("本次预计费用 —");
        await expect(f.panel.getByTestId("param-panel-unit-price")).toContainText("5.5 CNY / 次");
        await expect(f.panel.getByTestId("param-panel-total-price")).toHaveText("—");
        await expect.poll(f.savedParameters).toEqual({ duration: 29, ...reference.parameters });
        await f.panel.screenshot({ path: testInfo.outputPath("video-duration-reference-invalid-no-estimate.png") });
        await f.panel.getByRole("button", { name: "使用 5 秒", exact: true }).click();
        await expect(slider).toHaveAttribute("type", "range");
        await expect(f.panel.getByRole("status", { name: "当前参数与目录数据" })).toHaveCount(0);
      }
      await expect(slider).toHaveValue("5");
      await expect(price).toContainText("本次预计费用 5.5 CNY");
      await expect(slider).toHaveAttribute("min", "4");
      await expect(slider).toHaveAttribute("max", String(reference.maximum));
      await expect(f.panel.locator(".parameter-duration-bounds span")).toHaveText(["4 秒", `${reference.maximum} 秒`]);
      await slider.press("End");
      await expect(slider).toHaveValue(String(reference.maximum));
      await slider.press("ArrowLeft");
      const duration = reference.maximum - 1;
      await expect(slider).toHaveValue(String(duration));
      await expect(slider).toHaveAttribute("aria-valuetext", `${duration} 秒`);
      await expect.poll(f.savedParameters).toEqual({ duration, ...reference.parameters });
      expect(typeof (await f.savedParameters())?.duration).toBe("number");
      await page.reload(); await f.open();
      await expect(slider).toHaveValue(String(duration));
      await expect(slider).toHaveAttribute("max", String(reference.maximum));
      await expect.poll(f.savedParameters).toEqual({ duration, ...reference.parameters });
      await f.assertUnmoved();
      await f.panel.screenshot({ path: testInfo.outputPath(`video-duration-reference-max-${reference.maximum}.png`) });
    } finally { f.safe(); }
  });
}
