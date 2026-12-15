import { expect, type APIRequestContext, type Page } from "./canvas-offline-test";


import type { ModelDescriptor } from "@super-canvas/providers";



export const image: ModelDescriptor = {
  id: "stage1-image", name: "参数层级图片模型", operations: ["image.generate", "image.edit"],
  inputKinds: ["text", "image"], outputKinds: ["image"], metadata: { canvasRunnable: true },
  pricing: { kind: "per-image", currency: "CNY", unitAmount: .125, checkedAt: "2026-10-18", confidence: "exact" },
  parameters: [
    { key: "size", label: "精确尺寸", control: "dimensions", valueType: "string", default: "2048x2048", min: 256, max: 4096, step: 1, allowCustomValue: true,
      options: [{ label: "自动", value: "auto" }, { label: "1K · 1:1 · 1024 × 1024", value: "1024x1024" },
        { label: "2K · 1:1 · 2048 × 2048", value: "2048x2048" }, { label: "4K · 1:1 · 4096 × 4096", value: "4096x4096" },
        { label: "4K · 16:9 · 3840 × 2160", value: "3840x2160" }] },
    { key: "quality", label: "质量", control: "select", valueType: "string", default: "max", options: [{ label: "高", value: "high" }, { label: "最高", value: "max" }] },
    { key: "n", label: "数量", control: "number", valueType: "integer", default: 1, min: 1, max: 10, step: 1 },
  ],
};
export const video: ModelDescriptor = {
  id: "stage1-video", name: "参数层级视频模型", operations: ["video.generate", "video.image-to-video"],
  inputKinds: ["text", "image", "video", "audio"], outputKinds: ["video"], metadata: { canvasRunnable: true },
  pricing: { kind: "per-second", currency: "USD", unitAmount: .05, checkedAt: "2026-10-18", confidence: "exact" },
  parameters: [
    { key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 8, min: 1, max: 15, step: 1 },
    { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "16:9", options: [{ label: "16:9", value: "16:9" }, { label: "9:16", value: "9:16" }] },
    { key: "resolution", label: "输出分辨率", control: "select", valueType: "string", default: "1080p", options: [{ label: "720p", value: "720p" }, { label: "1080p", value: "1080p" }] },
    { key: "generate_audio", label: "生成声音", control: "toggle", valueType: "boolean", default: true },
    { key: "seed", label: "随机种子", control: "number", valueType: "integer" },
  ],
};
type Graph = { nodes: Array<{ id: string; data: { parameters?: Record<string, unknown>; [key: string]: unknown } }> };
type Submission = { nodeId?: string; scope?: string; graph: Graph };
type Kind = "image" | "video";
export const labels = { a: "图片甲", b: "图片乙", video: "视频甲", mask: "蒙版待修正", missing: "连接待修正", unknown: "缺价图片" };

export async function fixture(page: Page, request: APIRequestContext, options: { image?: ModelDescriptor; imageParameters?: Record<string, unknown> } = {}) {
  expect(process.env.PLAYWRIGHT_BASE_URL, "stage1 只使用隔离数据运行时").toBeFalsy();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() => {
    localStorage.setItem("supercanvas:appearance", "light");
  });
  const selectedImage = options.image ?? image;
  const unknown: ModelDescriptor = { ...selectedImage, id: "stage1-unknown", name: "缺价图片模型", pricing: undefined };
  const models = [selectedImage, video, unknown];
  // Fictional saved Key inventory gives the isolated S2 default view positive
  // membership evidence. No supplier read or scan is performed by this fixture.
  const scanTime = "2026-11-16T12:00:00.000Z";
  const createdConnection = await request.post("/api/providers", { data: {
    provider: "rest", apiKey: "stage1-isolated-no-upstream", name: "参数层级隔离线路", config: { usage: "canvas", baseUrl: "http://127.0.0.1:9", defaultModel: selectedImage.id,
      connector: { auth: { type: "none" }, models, restrictModels: true, submit: { path: "/stage1-never-submit", method: "POST", bodyMode: "json" }, output: { path: "$.data", kind: "image" } } },
  } });
  expect(createdConnection.ok()).toBeTruthy();
  const connection = await createdConnection.json();
  // POST correctly clears client-supplied observations for a new credential.
  // Simulate a later server-owned scan only in this page's read-only fixture.
  const savedConnection = { ...connection, config: { ...connection.config,
    modelCatalogModels: models, scannedModelIds: models.map(model => model.id), modelScanStatus: "live",
    modelScanCheckedAt: scanTime, modelScanLastSuccessAt: scanTime, modelScanComplete: true,
    modelCatalogSource: "isolated-saved-fixture" } };
  const submissions: Submission[] = [], errors: string[] = [], external: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (["data:", "blob:", "about:"].includes(url.protocol)) return route.fallback();
    if (!["http:", "https:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      external.push(`${url.protocol}//${url.hostname}`); return route.abort();
    }
    return route.fallback();
  });
  await page.route(url => url.pathname === "/api/providers", route => route.request().method() === "GET"
    ? route.fulfill({ json: [savedConnection] }) : route.fallback());
  await page.route(`**/api/providers/${connection.id}/models*`, route => route.fulfill({ json: models,
    headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true",
      "X-Model-Scan-Source": "isolated-saved-fixture", "X-Model-Scan-Checked-At": scanTime,
      "X-Model-Scan-Last-Success-At": scanTime } }));
  let canvasId = "";
  const saved = async (): Promise<Graph> => {
    const response = await request.get(`/api/canvas/${canvasId}`); expect(response.ok()).toBeTruthy();
    return (await response.json()).graph;
  };
  // Intercept before the server sees a run: no adapter, paid task or fake output
  // generation is required to check the UI's submission identity and saved edits.
  await page.route("**/api/runs**", async route => {
    if (!["GET", "HEAD"].includes(route.request().method())) {
      const body = route.request().postDataJSON() as { nodeId?: string; scope?: string };
      submissions.push({ ...body, graph: await saved() });
      return route.fulfill({ status: 400, json: { error: "stage1 隔离拦截：没有提交任何生成任务" } });
    }
    return route.fallback();
  });
  const node = (id: keyof typeof labels, kind: Kind, index: number, parameters: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    id, type: "workflow", position: { x: 100 + index % 3 * 450, y: 140 + Math.floor(index / 3) * 310 }, style: { width: 360, height: 240 },
    data: { nodeType: `${kind}-generation`, label: labels[id], provider: "rest", connectionId: connection.id,
      model: ({ image: selectedImage, video })[kind].id, qualityMode: "custom", parameters,
      parts: [{ type: "text", text: `${labels[id]}的隔离提示词。` }], inputs: [{ id: "prompt", kind: "text", label: "提示词" }],
      outputs: [{ id: "output", kind: kind, label: "结果" }], ...extra },
  });
  const created = await request.post("/api/canvas", { data: { title: `参数面板 stage1 隔离验收 ${connection.id}`, graph: {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], nodes: [
      node("a", "image", 0, options.imageParameters ?? { size: "4096x4096", quality: "max", n: 1 }),
      node("b", "image", 1, { size: "2048x2048", quality: "high", n: 2 }),
      node("video", "video", 2, { duration: 8, aspect_ratio: "16:9", resolution: "1080p", generate_audio: true }),
      node("mask", "image", 4, { size: "2048x2048", quality: "max", maskAssetId: "stage1-nonexistent-mask", maskSourceAssetId: "stage1-nonexistent-source" }),
      node("missing", "image", 5, { size: "2048x2048", quality: "max" }, { connectionId: "stage1-deleted-connection" }),
      node("unknown", "image", 6, { size: "2048x2048", quality: "max", n: 1 }, { model: unknown.id }),
    ],
  } } });
  expect(created.ok()).toBeTruthy(); canvasId = (await created.json()).id;
  await page.goto(`/canvas/${canvasId}`);
  const panel = (id: keyof typeof labels) => page.locator(`.node-config-docked[data-config-node-id="${id}"]`);
  const owner = (id: keyof typeof labels) => page.locator(`.react-flow__node[data-id="${id}"]`);
  const run = (id: keyof typeof labels, surface: "panel" | "node" = "panel") => (surface === "panel" ? panel(id) : owner(id)).getByRole("button", { name: `运行 ${labels[id]} 节点`, exact: true });
  const open = async (id: keyof typeof labels) => {
    await owner(id).getByRole("button", { name: `打开 ${labels[id]} 模型与参数`, exact: true }).click();
    await expect(panel(id)).toBeVisible();
  };
  const closeAll = async () => {
    const buttons = page.getByRole("button", { name: "关闭模型与参数面板", exact: true });
    while (await buttons.count()) await buttons.first().click();
  };
  return { panel, owner, open, run, saved, submissions, closeAll, assertSafe: () => expect({ external, errors }).toEqual({ external: [], errors: [] }) };
}
