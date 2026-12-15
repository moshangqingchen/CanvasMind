import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { remainingVideoModel, type ModelDescriptor } from "@super-canvas/providers";
import { applyJiasuImageCapabilities, JIASU_IMAGE_MODELS } from "@super-canvas/providers/jiasu-image-contract";
import { CANGYUAN_IMAGE_CONNECTOR } from "../lib/provider-presets";
import { chooseParameterOption, expectParameterValue, openParameterDetails, readParameterOptions } from "./helpers/parameter-controls";

const config = { baseUrl: "https://ai.jiasuapi.com/v1", usage: "canvas", modelGroup: "vip", accountKeyGroup: "vip",
  modelScanStatus: "live", scannedModelIds: [...JIASU_IMAGE_MODELS, "sd-2.5-J2"] };
const images = JIASU_IMAGE_MODELS.map((id, index) => applyJiasuImageCapabilities({ provider: "openai", config }, {
  id, name: `佳速图片${index + 1}`, operations: ["image.generate", "image.edit"], metadata: { canvasRunnable: true },
}));
const video = remainingVideoModel("jiasu", "sd-2.5-J2", {
  id: "sd-2.5-J2", name: "佳速视频秒价", operations: ["video.generate"], metadata: { canvasRunnable: true },
  pricing: { kind: "tiered", currency: "CNY", billingUnit: "second", checkedAt: "2026-10-09T22:16:09.000Z", confidence: "exact", tiers: [
    { id: "480p", label: "480p", price: 0.4, dimension: "resolution", value: "480p" },
    { id: "720p", label: "720p", price: 0.65, dimension: "resolution", value: "720p" },
    { id: "1080p", label: "1080p", price: 1.1, dimension: "resolution", value: "1080p" },
  ] },
}, { group: "vip" })!;

test.beforeAll(() => expect(process.env.PLAYWRIGHT_BASE_URL, "必须使用隔离测试资料库").toBeFalsy());

async function setup(page: Page, request: APIRequestContext, model: ModelDescriptor, models: ModelDescriptor[]) {
  let submissions = 0;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/runs") && route.request().method() === "POST") { submissions++; return route.abort(); }
    if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return route.abort();
    return route.continue();
  });
  const connectionResponse = await request.post("/api/providers", { data: { name: "佳速隔离验收", provider: "rest", apiKey: "offline-jiasu-test",
    config: { baseUrl: "https://jiasu-isolated.invalid", defaultModel: model.id,
      connector: { ...structuredClone(CANGYUAN_IMAGE_CONNECTOR), models, restrictModels: true } } } });
  expect(connectionResponse.ok()).toBeTruthy();
  const connection = await connectionResponse.json();
  await page.route(`**/api/providers/${connection.id}/models*`, route => route.fulfill({ json: models,
    headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" } }));
  const parameters = Object.fromEntries((model.parameters ?? []).filter(p => p.default !== undefined).map(p => [p.key, p.default]));
  const response = await request.post("/api/canvas", { data: { title: `佳速隔离参数验收 ${crypto.randomUUID()}`, graph: {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [{ id: "media", type: "workflow",
      position: { x: 80, y: 60 }, style: { width: 420, height: 180 }, data: {
        nodeType: model.outputKinds?.includes("video") ? "video-generation" : "image-generation", label: "佳速验收",
        provider: "rest", connectionId: connection.id, model: model.id, qualityMode: "custom", parameters, parts: [],
        inputs: [{ id: "prompt", kind: "text", label: "提示词" }], outputs: [{ id: "result", kind: model.outputKinds?.includes("video") ? "video" : "image", label: "结果" }],
      } }],
  } } });
  expect(response.ok()).toBeTruthy();
  const canvas = await response.json();
  const panel = page.getByRole("dialog", { name: "佳速验收 模型与参数", exact: true });
  const open = async () => { await page.getByRole("button", { name: "打开 佳速验收 模型与参数", exact: true }).click(); await expect(panel).toBeVisible(); };
  const saved = async () => (await (await request.get(`/api/canvas/${canvas.id}`)).json()).graph.nodes[0].data;
  await page.goto(`/canvas/${canvas.id}`); await open();
  return { panel, open, saved, safe: () => { expect(submissions).toBe(0); expect(errors).toEqual([]); } };
}

test("佳速九个图片型号菜单、精确质量尺寸、参数保存恢复", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, images.find(m => m.id === "gpt-image-2-4k")!, images);
  const picker = f.panel.getByRole("combobox", { name: "佳速验收 模型", exact: false });
  await picker.click();
  for (const model of images) await expect(f.panel.getByRole("option", { name: model.name, exact: true })).toBeEnabled();
  await f.panel.getByRole("option", { name: images.find(m => m.id === "gpt-image-2-4k")!.name, exact: true }).click();
  const quality = f.panel.getByRole("combobox", { name: "质量", exact: true });
  const fourKQualities = await readParameterOptions(quality);
  expect(fourKQualities.map(option => option.value)).toEqual(["", "auto", "low", "medium"]);
  expect(fourKQualities.map(option => option.label)).toEqual(["模型默认", "自动（上游默认）auto", "低low", "中medium"]);
  await chooseParameterOption(quality, "low");
  await expect.poll(async () => (await f.saved()).parameters.quality).toBe("low");
  await page.reload(); await f.open();
  await expectParameterValue(quality, "low");
  await picker.click();
  await f.panel.getByRole("option", { name: images.find(m => m.id === "gpt-image-2.5-1k")!.name, exact: true }).click();
  const ratio = f.panel.getByRole("combobox", { name: "画面比例", exact: true });
  await chooseParameterOption(ratio, "3:4");
  await expect.poll(async () => (await f.saved()).parameters.ratio).toBe("3:4");
  await page.reload(); await f.open();
  await expectParameterValue(ratio, "3:4");
  expect((await readParameterOptions(quality)).filter(option => option.value !== "").map(option => option.value)).toEqual(["auto", "low", "medium", "high", "xhigh", "max"]);
  await chooseParameterOption(quality, "max");
  await expect.poll(async () => (await f.saved()).parameters.quality).toBe("max");
  await page.screenshot({ path: testInfo.outputPath("jiasu-image-parameters.png") }); f.safe();
});

test("佳速视频分辨率秒价按当前时长计算并保存恢复", async ({ page, request }, testInfo) => {
  const f = await setup(page, request, video, [video]);
  const duration = f.panel.getByRole("slider", { name: "视频时长", exact: true });
  await expect(duration).toHaveAttribute("min", "5");
  await expect(duration).toHaveAttribute("max", "30");
  await duration.press("Home");
  const resolution = f.panel.getByRole("combobox", { name: "输出分辨率", exact: true });
  expect((await readParameterOptions(resolution)).map(option => option.value)).not.toContain("480p");
  await chooseParameterOption(resolution, "720p");
  await openParameterDetails(f.panel, "价格明细");
  const price = f.panel.getByLabel("当前参数价格", { exact: true });
  await expect(price).toContainText("本次预计费用 3.25 CNY");
  await chooseParameterOption(resolution, "1080p");
  await expect(price).toContainText("本次预计费用 5.5 CNY");
  await expect.poll(async () => (await f.saved()).parameters.resolution).toBe("1080p");
  await page.reload(); await f.open();
  await expect(duration).toHaveValue("5");
  await expectParameterValue(resolution, "1080p");
  await openParameterDetails(f.panel, "价格明细");
  await expect(price).toContainText("本次预计费用 5.5 CNY");
  await page.screenshot({ path: testInfo.outputPath("jiasu-video-parameters.png") }); f.safe();
});

test("佳速提示词优化独立报价提交、预览应用与原请求恢复", async ({ page, request }) => {
  const model = remainingVideoModel("jiasu", "minimax-h3")!;
  const f = await setup(page, request, model, [model]);
  let posts = 0;
  await page.route("**/api/providers/*/prompt-optimizations*", async route => {
    if (route.request().method() === "POST") { posts++; expect(route.request().postDataJSON().quoteIdentity).toBe("reviewed-connection-identity"); return route.fulfill({ json: { status: "succeeded", optimizedPrompt: "已优化提示词", archived: true } }); }
    return route.fulfill({ json: route.request().url().includes("requestId=") ? { status: "succeeded", optimizedPrompt: "已优化提示词" } : { quoteIdentity: "reviewed-connection-identity", amount: .2, group: "vip" } });
  });
  await f.panel.getByText("提示词优化 · 独立计费", { exact: true }).click();
  await f.panel.getByLabel("待优化提示词", { exact: true }).fill("原始提示词");
  await f.panel.getByRole("button", { name: "读取当前分组报价", exact: true }).click();
  expect(posts).toBe(0);
  await f.panel.getByRole("button", { name: "支付 ¥0.2 优化一次（vip）", exact: true }).click();
  await expect(f.panel.getByLabel("优化结果", { exact: true })).toHaveValue("已优化提示词");
  expect((await f.saved()).parts).toEqual([]);
  await f.panel.getByRole("button", { name: "应用优化结果", exact: true }).click();
  await expect.poll(async () => (await f.saved()).parts).toEqual([{ type: "text", text: "已优化提示词" }]);
  const parameters = (await f.saved()).parameters;
  await page.reload(); await f.open();
  await f.panel.getByText("提示词优化 · 独立计费", { exact: true }).click();
  await f.panel.getByRole("button", { name: "取回原记录", exact: true }).click();
  await expect(f.panel.getByLabel("优化结果", { exact: true })).toHaveValue("已优化提示词");
  expect((await f.saved()).parameters).toEqual(parameters); expect(posts).toBe(1); f.safe();
});

test("佳速提示词优化结果未知后重开面板禁止重复付费", async ({ page, request }) => {
  const model = remainingVideoModel("jiasu", "minimax-h3")!;
  const f = await setup(page, request, model, [model]);
  let posts = 0;
  await page.route("**/api/providers/*/prompt-optimizations*", async route => {
    if (route.request().method() === "POST") { posts++; return route.fulfill({ status: 502, json: { status: "needs_attention", error: "原请求待核对" } }); }
    return route.fulfill({ json: { quoteIdentity: "reviewed-connection-identity", amount: .2, group: "vip" } });
  });
  await f.panel.getByText("提示词优化 · 独立计费", { exact: true }).click();
  await f.panel.getByLabel("待优化提示词", { exact: true }).fill("原始提示词");
  await f.panel.getByRole("button", { name: "读取当前分组报价", exact: true }).click();
  await f.panel.getByRole("button", { name: "支付 ¥0.2 优化一次（vip）", exact: true }).click();
  await expect(f.panel.getByText("原请求待核对", { exact: true })).toBeVisible();
  await page.reload(); await f.open();
  await f.panel.getByText("提示词优化 · 独立计费", { exact: true }).click();
  await f.panel.getByRole("button", { name: "读取当前分组报价", exact: true }).click();
  await expect(f.panel.getByRole("button", { name: "支付 ¥0.2 优化一次（vip）", exact: true })).toBeDisabled();
  await expect(f.panel.getByRole("button", { name: "取回原记录", exact: true })).toBeVisible(); expect(posts).toBe(1); f.safe();
});
