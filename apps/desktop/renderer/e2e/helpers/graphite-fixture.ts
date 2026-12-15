import { expect, type Page, type TestInfo } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { AssetView, CanvasDocument, CanvasNode, RunSnapshot } from "../../components/types";
import type { ProviderConnectionView } from "../../lib/client-api";
import { settledScreenshot } from "./settled-visual";

export type Theme = "dark" | "light";
export const LABELS = { image: "花器产品海报", second: "封面留白方案", video: "花枝微风镜头", input: "青蓝花器参考图" };
const NOW = "2026-11-16T12:00:00Z", SUCCESS = "2026-11-14T12:00:00Z";
let fixtureSequence = 0;
const knownCanvasIds = new WeakMap<Page, Set<string>>();
export const imageModel: ModelDescriptor = {
  id: "gpt-image-2.5-flare", name: "GPT Image 2.5 · Flare 高精度图片", operations: ["image.generate", "image.edit"],
  inputKinds: ["text", "image"], outputKinds: ["image"],
  metadata: { canvasRunnable: true, catalogMembershipVerified: true, imageCapabilitiesVerifiedAt: SUCCESS },
  pricing: { kind: "per-image", currency: "CNY", unitAmount: .125, checkedAt: NOW, confidence: "exact" },
  parameters: [
    { key: "size", label: "精确尺寸", control: "dimensions", valueType: "string", default: "2048x2048", min: 256, max: 4096, step: 16, allowCustomValue: true,
      options: [{ label: "自动", value: "auto" }, ...[1024, 2048, 4096].flatMap((n, i) => [
        { label: `${["1K", "2K", "4K"][i]} · 1:1 · ${n} × ${n}`, value: `${n}x${n}` },
        { label: `${["1K", "2K", "4K"][i]} · 16:9 · ${[1024, 2048, 3840][i]} × ${[576, 1152, 2160][i]}`, value: `${[1024, 2048, 3840][i]}x${[576, 1152, 2160][i]}` },
      ])] },
    { key: "quality", label: "质量", control: "select", valueType: "string", default: "max", options: [{ label: "高", value: "high" }, { label: "最高", value: "max" }] },
    { key: "n", label: "数量", control: "number", valueType: "integer", default: 1, min: 1, max: 10, step: 1 },
    { key: "output_format", label: "输出格式", control: "select", valueType: "string", default: "png", options: ["png", "jpeg", "webp"].map(value => ({ value, label: value.toUpperCase() })) },
    { key: "background", label: "背景", control: "select", valueType: "string", default: "auto", options: [{ value: "auto", label: "自动" }, { value: "transparent", label: "透明" }, { value: "opaque", label: "不透明" }] },
    { key: "seed", label: "随机种子", control: "number", valueType: "integer" },
  ],
};
export const videoModel: ModelDescriptor = {
  id: "seedance-2.0-pro", name: "Seedance 2.0 Pro", operations: ["video.generate", "video.image-to-video"],
  inputKinds: ["text", "image", "video", "audio"], outputKinds: ["video"], metadata: { canvasRunnable: true, catalogMembershipVerified: true },
  pricing: { kind: "per-second", currency: "CNY", unitAmount: .3, confidence: "exact", checkedAt: NOW },
  parameters: [
    { key: "duration", label: "视频时长", control: "number", valueType: "integer", default: 8, min: 1, max: 15, step: 1 },
    { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "16:9", options: ["16:9", "9:16"].map(value => ({ value, label: value })) },
    { key: "resolution", label: "输出分辨率", control: "select", valueType: "string", default: "1080p", options: ["720p", "1080p"].map(value => ({ value, label: value })) },
    { key: "generate_audio", label: "生成声音", control: "toggle", valueType: "boolean", default: true },
    { key: "seed", label: "随机种子", control: "number", valueType: "integer" },
  ],
};

export async function atlas(page: Page, info: TestInfo, stage: "S3" | "S4", name: string) {
  const directory = process.env.LIUGUANG_ATLAS_DIR ? join(process.env.LIUGUANG_ATLAS_DIR, stage)
    : process.env.P2_S34_ATLAS_DIR ? join(process.env.P2_S34_ATLAS_DIR, stage) : info.outputPath(stage);
  await mkdir(directory, { recursive: true });
  await settledScreenshot(page, { path: join(directory, `${name}.png`), fullPage: true,
    // Next's dev-only diagnostic badge is not part of an installed renderer.
    style: "nextjs-portal { visibility:hidden !important; }" }, info, name);
}

/** In-memory offline application boundary: no provider, credentials, or real database. */
export async function graphiteFixture(page: Page, options: {
  theme?: Theme; count?: number; running?: boolean; image?: ModelDescriptor; extraModels?: ModelDescriptor[]; parameters?: Record<string, unknown>;
  status?: "live" | "failed" | "unauthorized"; retained?: boolean; reference?: boolean; largeDirectory?: boolean;
  reducedMotion?: "reduce" | "no-preference"; configureGraph?: (graph: CanvasDocument) => void;
  simulateRun?: boolean;
  /** Opt-in catalog complexity and paged synthetic metadata for scale tests. */
  complexDirectory?: boolean; assetCount?: number;
  /** Native-download recording only: a real isolated uploaded original. */
  storedResultAsset?: AssetView; appOrigin?: string;
  initialRunStatus?: "queued" | "running";
  resultImageDelayMs?: number;
} = {}) {
  const { theme = "dark", count = 4, running = false, status = "live", reference = true } = options;
  const initialRunStatus = options.initialRunStatus ?? "running";
  await page.emulateMedia({ reducedMotion: options.reducedMotion ?? "reduce" });
  await page.addInitScript(value => {
    localStorage.setItem("supercanvas:appearance", value);
    const streams: Array<{ onmessage: (() => void) | null }> = [];
    Object.assign(window, { __graphiteOfflineStreams: streams });
    class OfflineEvents {
      onmessage: (() => void) | null = null; onerror = null;
      constructor() { streams.push(this); }
      close() { const index = streams.indexOf(this); if (index >= 0) streams.splice(index, 1); }
    }
    window.EventSource = OfflineEvents as unknown as typeof EventSource;
  }, theme);
  const bytes = await readFile(process.env.P2_REFERENCE_IMAGE ?? new URL("../../../assets/icon.png", import.meta.url));
  const dimensions = await sharp(bytes).metadata();
  const asset: AssetView = { id: "graphite-vase-reference", name: "青蓝花器 · 参考原图.png", kind: "image", mimeType: "image/png",
    size: bytes.byteLength, storageKey: "offline/reference.png", metadata: { width: dimensions.width, height: dimensions.height }, createdAt: NOW };
  const resultAsset: AssetView = options.storedResultAsset ?? { ...asset, id: "graphite-vase-offline-result", name: "青蓝花器 · 离线结果演示.png", storageKey: "offline/result.png" };
  const selected = options.image ?? imageModel;
  const models: ModelDescriptor[] = [selected,
    { ...selected, id: "gemini-3-pro-image-preview", name: "Gemini 3 Pro Image Preview", operations: ["image.generate", "image.edit"], pricing: { ...imageModel.pricing!, unitAmount: .2 } },
    { ...selected, id: "seedream-4.5", name: "Seedream 4.5", metadata: { ...selected.metadata, imageCapabilitiesVerifiedAt: undefined, operationsSource: "inferred" } },
    { ...selected, id: "gpt-image-2-generation", name: "GPT Image 2", operations: ["image.generate"] },
    { ...selected, id: "gpt-image-2-official", name: "GPT Image 2 · 官方目录", metadata: { ...selected.metadata, catalogMembershipVerified: false } }, videoModel, ...(options.extraModels ?? [])];
  const connection = (id: string, name: string, group: string, items: ModelDescriptor[]): ProviderConnectionView => ({
    id, name, provider: "rest", apiKey: "", apiKeySet: true, apiKeyUsable: true, credentialEpoch: `offline-${id}`,
    config: { usage: "canvas", supplierKey: "custom-graphite-offline", supplierName: "云画工坊", baseUrl: "https://graphite.invalid", modelGroup: group,
      defaultModel: selected.id, modelScanStatus: status, modelScanComplete: true, modelScanCheckedAt: NOW, modelScanLastSuccessAt: SUCCESS,
      modelCatalogModels: items, scannedModelIds: items.map(item => item.id), connector: { auth: { type: "none" }, models: items,
        restrictModels: true, submit: { path: "/never-submit", method: "POST", bodyMode: "json" }, output: { path: "$.data", kind: "image" } } },
  });
  const primary = connection("graphite-primary", "图片创作 · 标准线路", "标准图片组", models);
  const alternate = connection("graphite-secondary", "图片创作 · 高速线路", "高速图片组", [{ ...selected, pricing: { ...imageModel.pricing!, unitAmount: .18 } }]);
  const connections = [primary, alternate];
  if (options.largeDirectory) {
    for (let i = 2; i < 149; i++) {
      const items = Array.from({ length: i < 93 ? 9 : 8 }, (_, j) => ({ ...selected, id: `studio-image-${i}-${j}`, name: `图片创作 ${i} · 方案 ${j + 1}` }));
      connections.push(connection(`graphite-${i}`, `创作线路 ${i}`, `分组 ${i}`, items));
    }
    // Exactly 1279 saved rows, including the initial seven rows.
    while (connections.reduce((sum, item) => sum + (item.config.modelCatalogModels as ModelDescriptor[]).length, 0) < 1279)
      (connections[148]!.config.modelCatalogModels as ModelDescriptor[]).push({ ...selected, id: `extra-${(connections[148]!.config.modelCatalogModels as ModelDescriptor[]).length}` });
  }
  if (options.complexDirectory) {
    // Keep the first two lines deterministic; background contracts remain
    // separate models with long IDs, conditional pricing and scan history.
    for (const [index, item] of connections.entries()) {
      if (index < 2) continue;
      const items = item.config.modelCatalogModels as ModelDescriptor[];
      items.forEach((descriptor, j) => {
        descriptor.name = `Synthetic contract ${index} / ${j} - long complete model identity`;
        descriptor.id = `supplier-${index}-image-family-version-20261116-channel-${j}-high-quality`;
        if (j % 3 === 0) descriptor.pricing = { kind: "tiered", currency: "CNY", billingUnit: "image", confidence: "exact", checkedAt: NOW,
          tiers: [{ id: "max", label: "Maximum quality", price: .2 + index / 1000,
            conditions: [{ parameter: "quality", operator: "equals", value: "max" }] },
            { id: "other", label: "Other quality", price: .1, otherwise: true }] };
        if (j % 4 === 0) descriptor.parameters = [...(descriptor.parameters ?? []),
          { key: "response_style", label: "Response style", control: "select", valueType: "string", default: "original",
            options: [{ label: "Original", value: "original" }, { label: "Detailed", value: "detailed" }] }];
      });
      item.config.scannedModelIds = items.map(model => model.id);
      if (index % 11 === 0) Object.assign(item.config, { modelScanStatus: "stale", modelScanAttemptStatus: "failed", modelScanLastSuccessAt: SUCCESS });
    }
  }
  const assetCount = options.assetCount ?? 1;
  if (!Number.isInteger(assetCount) || assetCount < 1) throw new Error("Fixture assetCount must be a positive integer");
  const metadataAssets: AssetView[] = [asset, ...Array.from({ length: assetCount - 1 }, (_, i): AssetView => ({
    ...asset, id: `graphite-metadata-${i}`, name: `Synthetic asset metadata ${i}.png`, storageKey: `offline/metadata-${i}.png`,
    metadata: { width: 2048 + i % 4 * 16, height: 2048, syntheticOnly: true },
  }))];
  const metadataById = new Map(metadataAssets.map(item => [item.id, item]));
  const assetPageReads: Array<{ cursor: string | null; limit: number; ids: boolean; returned: number; total: number }> = [];
  const node = (id: "image" | "second" | "video", x: number, y: number): CanvasNode => ({
    id, type: "workflow", position: { x, y }, style: { width: 320, height: 245 },
    data: { nodeType: id === "video" ? "video-generation" : "image-generation", label: LABELS[id], provider: "rest", connectionId: primary.id,
      model: id === "video" ? videoModel.id : options.retained && id === "image" ? "gpt-image-2.5-legacy-202609" : selected.id,
      qualityMode: "custom", parameters: id === "video" ? { duration: 8, aspect_ratio: "16:9", resolution: "1080p", generate_audio: true }
        : options.parameters ?? { size: "2048x2048", quality: "max", n: 1 },
      parts: [{ type: "text", text: id === "video" ? "花枝在微风中轻轻摇动，保持镜头稳定。" : "保留青蓝花器的材质与轮廓，柔和侧光，留出标题空间。" }],
      inputs: [{ id: "prompt", kind: "text", label: "提示词" }, { id: "references", kind: "image[]", label: "参考图", multiple: true }],
      outputs: [{ id: "output", kind: id === "video" ? "video" : "image", label: "结果" }] },
  });
  const input: CanvasNode = { id: "input", type: "workflow", position: { x: 95, y: 150 }, style: { width: 260, height: 210 },
    data: { nodeType: "asset-input", label: LABELS.input, assetKind: "image", assetId: asset.id,
      mediaAspectRatio: (dimensions.width ?? 16) / (dimensions.height ?? 9), inputs: [], outputs: [{ id: "image", kind: "image", label: "图片" }] } };
  const nodes = count ? [input, node("image", 430, 150), node("second", 430, 470), node("video", 805, 150)].slice(0, count) : [];
  while (nodes.length < count) {
    const i = nodes.length;
    nodes.push({ ...node("second", 95 + i % 6 * 355, 150 + Math.floor(i / 6) * 295), id: `study-${i}`, data: { ...node("second", 0, 0).data, label: `构图探索 ${i - 3}` } });
  }
  // The four-card demo uses hand placement; dense atlas fixtures need one
  // shared grid, otherwise the second demo card overlaps a later study card.
  if (count > 4) nodes.forEach((item, index) => {
    item.position = { x: 95 + index % 6 * 355, y: 150 + Math.floor(index / 6) * 295 };
  });
  const runId = "graphite-existing-run";
  // The original 24-node atlas hand-placed this result on study-8. Reserve a
  // free grid cell; production result placement is exercised by separate tests.
  if (running) nodes.push({ id: "result", type: "workflow", position: count > 4
    ? { x: 95 + count % 6 * 355, y: 150 + Math.floor(count / 6) * 295 }
    : { x: 805, y: 470 }, style: { width: 300, height: 210 },
    data: { nodeType: "asset-input", label: "图片结果", assetKind: "image", generatedResult: true, generatedStatus: initialRunStatus,
      generatedFromNodeId: "image", generatedFromRunId: runId, generatedOutputIndex: 0, outputs: [{ id: "image", kind: "image", label: "图片" }] } });
  const graph: CanvasDocument = { schemaVersion: 1, nodes, edges: count && reference ? [{ id: "reference-edge", source: "input", sourceHandle: "image", target: "image", targetHandle: "references" }] : [],
    viewport: count > 4 ? { x: 50, y: 20, zoom: .54 } : { x: 0, y: 0, zoom: 1 }, drawings: [] };
  options.configureGraph?.(graph);
  const canvas = { id: `graphite-${theme}-${count}-${status}-${running}-${options.retained ?? false}-${++fixtureSequence}`, title: "青蓝花器 · 秋日产品视觉", revision: 1, graph };
  const priorCanvases = knownCanvasIds.get(page) ?? new Set<string>();
  knownCanvasIds.set(page, priorCanvases); priorCanvases.add(canvas.id);
  let snapshot: RunSnapshot = { run: { id: runId, canvasId: canvas.id, scope: "node", nodeId: "image", status: initialRunStatus, createdAt: new Date(Date.now() - 12_000).toISOString() },
    nodes: [{ id: "graphite-node-run", nodeId: "image", status: initialRunStatus, outputAssetIds: [], request: { model: selected.id, connectionId: primary.id, parameters: { n: 1 } } }] };
  const runSnapshots = new Map<string, RunSnapshot>(running ? [[runId, snapshot]] : []);
  const errors: string[] = [], blocked: string[] = [], reads: string[] = [], saves: unknown[] = [];
  const submitted: unknown[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1"].includes(url.hostname)) { blocked.push(url.hostname); return route.abort(); }
    if (!path.startsWith("/api/")) return route.continue();
    // An unload keepalive may arrive after the next offline fixture is mounted.
    // Let that earlier fixture acknowledge its own canvas; never hit a real API.
    const canvasRequest = /^\/api\/canvas\/([^/]+)$/u.exec(path);
    if (canvasRequest && canvasRequest[1] !== canvas.id && priorCanvases.has(canvasRequest[1]!)) return route.fallback();
    if (path === `/api/canvas/${canvas.id}` && request.method() === "PUT") {
      canvas.graph = request.postDataJSON().graph; canvas.revision++; saves.push(structuredClone(canvas.graph)); return route.fulfill({ json: canvas });
    }
    if (options.simulateRun && path === "/api/runs" && request.method() === "POST") {
      const body = request.postDataJSON();
      if (body.canvasId !== canvas.id) { blocked.push("Unexpected simulated run canvas"); return route.abort(); }
      submitted.push(body);
      // Each explicit generation is a distinct task, as in the real API. A
      // reused run ID overwrites the subscription/submission identity and
      // cannot model the supported concurrent independent-task action.
      const nextRunId = runSnapshots.size ? `${runId}-${runSnapshots.size + 1}` : runId;
      const createdAt = new Date(Math.max(Date.now(), Date.parse(snapshot.run.createdAt) + 1)).toISOString();
      snapshot = { run: { ...snapshot.run, id: nextRunId, clientRequestId: body.clientRequestId, createdAt, updatedAt: createdAt, status: initialRunStatus },
        nodes: [{ ...snapshot.nodes[0]!, id: `${nextRunId}-node`, nodeId: body.nodeId ?? "image", status: initialRunStatus, outputAssetIds: [], updatedAt: createdAt, errorJson: undefined }] };
      runSnapshots.set(nextRunId, snapshot);
      return route.fulfill({ json: snapshot });
    }
    if (request.method() !== "GET" || ["refresh", "test", "scan", "sync", "clearUnavailable"].some(key => url.searchParams.has(key))) {
      blocked.push(`${request.method()} ${path}${url.search}`); return route.abort();
    }
    reads.push(path);
    if (path === `/api/canvas/${canvas.id}`) return route.fulfill({ json: canvas });
    if (path === "/api/projects") return route.fulfill({ json: { projects: [{ id: canvas.id, title: canvas.title, nodeCount: nodes.length, createdAt: NOW, updatedAt: NOW }] } });
    if (path === "/api/providers") return route.fulfill({ json: connections });
    const inventory = /^\/api\/providers\/([^/]+)\/models$/u.exec(path);
    if (inventory) return route.fulfill({ json: status === "unauthorized" ? [] : connections.find(item => item.id === inventory[1])?.config.modelCatalogModels ?? [],
      headers: { "X-Model-Scan-Status": status === "failed" ? "stale" : status, "X-Model-Scan-Complete": "true", "X-Model-Scan-Checked-At": NOW, "X-Model-Scan-Last-Success-At": SUCCESS } });
    if (path === "/api/assets") {
      const all = [...runSnapshots.values()].some(run => run.nodes.some(node => node.outputAssetIds.includes(resultAsset.id))) ? [...metadataAssets, resultAsset] : metadataAssets;
      const ids = url.searchParams.get("ids")?.split(",");
      const matching = ids ? all.filter(item => ids.includes(item.id)) : all;
      const cursor = url.searchParams.get("cursor"), start = Number(cursor ?? 0), limit = Number(url.searchParams.get("limit") ?? 80);
      const items = matching.slice(start, start + limit);
      assetPageReads.push({ cursor, limit, ids: !!ids, returned: items.length, total: matching.length });
      return route.fulfill({ json: url.searchParams.get("paged") === "1"
        ? { items, total: matching.length, nextCursor: start + limit < matching.length ? String(start + limit) : null } : matching });
    }
    const metadataId = /^\/api\/assets\/(graphite-metadata-\d+)(?:\/|$)/u.exec(path)?.[1];
    if (metadataId && metadataById.has(metadataId)) {
      if (path === `/api/assets/${metadataId}`) return route.fulfill({ json: metadataById.get(metadataId) });
      // Original offline reference bytes are reused explicitly for synthetic
      // thumbnails; synthetic dimensions are not presented as file validation.
      return route.fulfill({ body: bytes, contentType: "image/png" });
    }
    if (path === `/api/assets/${asset.id}`) return route.fulfill({ json: asset });
    if (path.startsWith(`/api/assets/${asset.id}/`)) return route.fulfill({ body: bytes, contentType: "image/png" });
    if (path === `/api/assets/${resultAsset.id}`) return route.fulfill({ json: resultAsset });
    if (options.storedResultAsset && path === `/api/assets/${resultAsset.id}/content`) return route.continue();
    if (path.startsWith(`/api/assets/${resultAsset.id}/`)) {
      if (options.resultImageDelayMs) await new Promise(resolve => setTimeout(resolve, options.resultImageDelayMs));
      return route.fulfill({ body: bytes, contentType: "image/png" });
    }
    if (path === "/api/runs") return route.fulfill({ json: [...runSnapshots.values()] });
    const requestedRun = /^\/api\/runs\/([^/]+)$/u.exec(path)?.[1];
    if (requestedRun && runSnapshots.has(requestedRun)) return route.fulfill({ json: runSnapshots.get(requestedRun) });
    if (["/api/suppliers", "/api/integrations/material-drops"].includes(path)) return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], groups: [], runs: [], drops: [], schemes: [] } });
  });
  await page.goto(options.appOrigin ? new URL(`/canvas/${canvas.id}`, options.appOrigin).href : `/canvas/${canvas.id}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator(".react-flow__node")).toHaveCount(graph.nodes.length);
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  const panel = (id: "image" | "second" | "video" = "image") => page.getByRole("dialog", { name: `${LABELS[id]} 模型与参数`, exact: true });
  const open = async (id: "image" | "second" | "video" = "image") => {
    await page.getByRole("button", { name: `打开 ${LABELS[id]} 模型与参数`, exact: true }).click();
    await expect(panel(id)).toBeVisible();
  };
  const setRunStatus = async (status: "queued" | "running" | "succeeded" | "failed" | "needs_attention", targetRunId = snapshot.run.id) => {
    if (!options.simulateRun && !running) throw new Error("No offline run was enabled");
    const target = runSnapshots.get(targetRunId);
    if (!target) throw new Error("No matching offline task was submitted");
    const now = new Date(Math.max(Date.now(), Date.parse(target.run.updatedAt ?? target.run.createdAt) + 1)).toISOString();
    target.run.status = status; target.run.updatedAt = now;
    for (const node of target.nodes) {
      node.status = status; node.updatedAt = now; node.outputAssetIds = status === "succeeded" ? [resultAsset.id] : [];
      node.errorJson = status === "failed" || status === "needs_attention"
        ? { message: "离线演示：任务返回错误，请查看详情。" } : undefined;
    }
    await page.evaluate(() => {
      const streams = (window as Window & { __graphiteOfflineStreams?: Array<{ onmessage: (() => void) | null }> }).__graphiteOfflineStreams ?? [];
      for (const stream of [...streams]) stream.onmessage?.();
      window.dispatchEvent(new Event("canvas-reconcile-tasks"));
    });
  };
  const finishRun = (status: "succeeded" | "failed" | "needs_attention" = "succeeded", targetRunId = snapshot.run.id) => setRunStatus(status, targetRunId);
  const fixtureManifest = { connections: connections.length,
    models: connections.reduce((sum, c) => sum + (c.config.modelCatalogModels as ModelDescriptor[]).length, 0),
    assets: metadataAssets.length, nodeCount: graph.nodes.length,
    modelsPerConnection: connections.map(c => ({ id: c.id, count: (c.config.modelCatalogModels as ModelDescriptor[]).length })) };
  return { fixtureManifest, assetPageReads, connections, canvas, open, panel, reads, saves, setRunStatus, get snapshot() { return snapshot; }, runSnapshots, asset, resultAsset, submitted, finishRun,
    data: (id = "image") => canvas.graph.nodes.find(item => item.id === id)!.data,
    clean: () => expect({ errors, blocked }).toEqual({ errors: [], blocked: [] }) };
}
