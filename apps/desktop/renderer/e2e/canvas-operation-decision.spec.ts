import { expect, test, type Page } from "./helpers/canvas-offline-test";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { AssetView, CanvasDocument } from "../components/types";
import type { ProviderConnectionView } from "../lib/client-api";

const GENERATE_MODEL = "fixture-image-generate-full-v1";
const EDIT_MODEL = "fixture-image-edit-full-v2";
const PARAMETERS = { quality: "high", size: "1536x1024", n: 2, seed: 371 };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const NOW = "2026-11-16T00:00:00Z";

test.use({ viewport: { width: 1600, height: 1000 } });

function descriptor(id: string, editing: boolean): ModelDescriptor {
  return {
    id, name: id, operations: editing ? ["image.generate", "image.edit"] : ["image.generate"],
    inputKinds: editing ? ["text", "image"] : ["text"], outputKinds: ["image"],
    limits: { maxInputImages: editing ? 4 : 0 }, metadata: { canvasRunnable: true },
    // The alternative deliberately has different defaults; changing the route
    // must preserve the user's actual values instead of reapplying defaults.
    parameters: [
      { key: "quality", label: "质量", control: "select", default: editing ? "low" : "high",
        options: ["low", "high"].map(value => ({ value, label: value })) },
      { key: "size", label: "尺寸", control: "select", default: editing ? "1024x1024" : "1536x1024",
        options: ["1024x1024", "1536x1024"].map(value => ({ value, label: value })) },
      { key: "n", label: "数量", control: "number", default: 1, min: 1, max: 4 },
      { key: "seed", label: "种子", control: "number", default: 0 },
    ],
  };
}

/** Every API response is in memory: no account, supplier, real DB or task. */
async function fixture(page: Page, siblingRoute = false, inlineReference = false) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const generation = descriptor(GENERATE_MODEL, false), editing = descriptor(EDIT_MODEL, true);
  const connection = (id: string, name: string, models: ModelDescriptor[]): ProviderConnectionView => ({
    id, name, provider: "rest", apiKey: "", apiKeySet: false,
    config: { usage: "canvas", supplierKey: "offline-operation-fixture", baseUrl: "https://operation.invalid",
      defaultModel: models[0]!.id, modelScanStatus: "live", modelCatalogModels: models,
      connector: { auth: { type: "none" }, models } },
  });
  const current = connection("operation-generate-route", "离线生成线路", siblingRoute ? [generation] : [generation, editing]);
  const alternate = siblingRoute ? connection("operation-edit-route", "离线编辑线路", [editing]) : current;
  const connections = siblingRoute ? [current, alternate] : [current];
  const asset: AssetView = { id: "operation-reference", name: "离线参考图", kind: "image", mimeType: "image/png",
    size: PNG.byteLength, storageKey: "offline/operation-reference.png", metadata: { width: 1, height: 1 }, createdAt: NOW };
  const graph: CanvasDocument = {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, drawings: [],
    nodes: [
      { id: "reference", type: "workflow", position: { x: 100, y: 180 }, style: { width: 260, height: 240 },
        data: { nodeType: "asset-input", label: "离线参考图", assetKind: "image", assetId: asset.id,
          outputs: [{ id: "asset", kind: "image", label: "图片" }] } },
      { id: "source", type: "workflow", position: { x: 560, y: 180 }, style: { width: 420, height: 240 },
        data: { nodeType: "image-generation", label: "操作选择", provider: "rest", connectionId: current.id,
          model: GENERATE_MODEL, qualityMode: "custom", parameters: { ...PARAMETERS },
          parts: [{ type: "text", text: "离线操作守卫回归" }],
          inputs: [{ id: "prompt", kind: "text", label: "提示词" }, { id: "references", kind: "image[]", label: "参考图", multiple: true }],
          outputs: [{ id: "images", kind: "image", label: "图片" }] } },
    ],
    edges: [{ id: "reference-edge", source: "reference", sourceHandle: "asset", target: "source", targetHandle: "references" }],
  };
  if (inlineReference) {
    graph.edges = [];
    graph.nodes = graph.nodes.filter(node => node.id === "source");
    graph.nodes[0]!.data.parts!.push({ type: "asset", assetId: asset.id, role: "reference" });
  }
  const canvas = { id: `operation-decision-${inlineReference ? "inline" : siblingRoute ? "route" : "model"}`, title: "操作选择离线回归", revision: 1, graph };
  const submissions: unknown[] = [], forbidden: string[] = [], errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      forbidden.push(url.hostname); return route.abort();
    }
    if (!path.startsWith("/api/")) return route.continue();
    if (path === `/api/canvas/${canvas.id}`) {
      if (request.method() === "PUT") { canvas.graph = request.postDataJSON().graph; canvas.revision++; }
      return route.fulfill({ json: canvas });
    }
    if (path === "/api/runs" && request.method() === "POST") {
      submissions.push(request.postDataJSON());
      // Reaching the local submission boundary is the positive assertion. A
      // definitive fixture rejection avoids a real run or background polling.
      return route.fulfill({ status: 422, json: { error: "离线回归：已到达运行提交边界",
        code: "RUN_PREFLIGHT_REJECTED", submissionPhase: "not_started" } });
    }
    if (request.method() !== "GET") { forbidden.push(`${request.method()} ${path}`); return route.abort(); }
    if (path === "/api/projects") return route.fulfill({ json: { projects: [{ id: canvas.id, title: canvas.title,
      nodeCount: graph.nodes.length, createdAt: NOW, updatedAt: NOW }] } });
    if (path === "/api/providers") return route.fulfill({ json: connections });
    const inventory = /^\/api\/providers\/([^/]+)\/models$/u.exec(path);
    if (inventory) return route.fulfill({ json: connections.find(item => item.id === inventory[1])?.config.modelCatalogModels ?? [],
      headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Source": "isolated-fixture" } });
    if (path === "/api/assets") return route.fulfill({ json: url.searchParams.get("paged") === "1"
      ? { items: [asset], total: 1, nextCursor: null } : [asset] });
    if (path === `/api/assets/${asset.id}`) return route.fulfill({ json: asset });
    if (path.startsWith(`/api/assets/${asset.id}/`)) return route.fulfill({ body: PNG, contentType: "image/png" });
    if (["/api/runs", "/api/suppliers", "/api/integrations/material-drops"].includes(path)) return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], groups: [], runs: [], drops: [] } });
  });
  await page.goto(`/canvas/${canvas.id}`);
  const source = page.locator('.react-flow__node[data-id="source"]');
  await expect(source).toBeVisible();
  const save = page.getByRole("button", { name: "画布自动保存状态", exact: true });
  await expect(save).toContainText("已保存");
  const panel = page.getByRole("dialog", { name: "操作选择 模型与参数", exact: true });
  const openPanel = async () => {
    await page.getByRole("button", { name: "打开 操作选择 模型与参数", exact: true }).click();
    await expect(panel).toBeVisible();
  };
  await openPanel();
  return { canvas, source, panel, save, openPanel, alternate, submissions,
    problem: panel.getByRole("alert", { name: "当前素材与操作", exact: true }),
    run: panel.getByRole("button", { name: "运行 操作选择 节点", exact: true }),
    data: () => canvas.graph.nodes.find(node => node.id === "source")!.data,
    check: () => expect({ errors, forbidden }).toEqual({ errors: [], forbidden: [] }) };
}

test("接入参考图后生成专用型号保留在全部型号，面板与快捷键阻止提交；移除参考图恢复生成", async ({ page }) => {
  const f = await fixture(page);
  await expect(f.problem).toBeVisible();
  await expect(f.problem).toContainText("接入参考图后，本次需要参考图编辑");
  await expect(f.run).toBeDisabled();
  await expect(f.source.getByRole("button", { name: "运行 操作选择 节点", exact: true })).toBeDisabled();

  const picker = f.panel.getByRole("combobox", { name: "操作选择 模型", exact: false });
  await picker.click();
  // P2's default view excludes this known edit mismatch. The complete catalog
  // still retains the original generate capability and the saved selection.
  await page.getByRole("tab", { name: /^全部型号 /u }).click();
  await expect(page.getByRole("option", { name: GENERATE_MODEL, exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: GENERATE_MODEL, exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await expect(f.panel).toBeVisible();
  await picker.focus();
  await page.keyboard.press("Control+Enter");
  expect(f.submissions).toHaveLength(0);

  await f.panel.getByRole("button", { name: "关闭模型与参数面板", exact: true }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".toast").filter({ hasText: "本次需要参考图编辑" })).toBeVisible();
  expect(f.submissions).toHaveLength(0);

  await page.getByRole("button", { name: "删除 离线参考图 节点", exact: true }).click();
  await expect(page.locator('.react-flow__node[data-id="reference"]')).toHaveCount(0);
  await f.openPanel();
  await expect(f.problem).toHaveCount(0);
  await expect(f.run).toBeEnabled();
  await f.run.click();
  await expect.poll(() => f.submissions.length).toBe(1);
  expect(f.data()).toMatchObject({ connectionId: "operation-generate-route", model: GENERATE_MODEL });
  expect(f.data().parameters).toEqual(PARAMETERS);
  f.check();
});

test("提示词内嵌图片引用没有参考图连线时仍显示编辑操作并阻止提交", async ({ page }) => {
  const f = await fixture(page, false, true);
  expect(f.canvas.graph.edges).toEqual([]);
  expect(f.canvas.graph.nodes).toHaveLength(1);
  expect(f.data().parts).toContainEqual({ type: "asset", assetId: "operation-reference", role: "reference" });
  await expect(f.problem).toBeVisible();
  await expect(f.problem).toContainText("接入参考图后，本次需要参考图编辑");
  await expect(f.run).toBeDisabled();
  await expect(f.source.getByRole("button", { name: "运行 操作选择 节点", exact: true })).toBeDisabled();
  await f.panel.getByRole("combobox", { name: "操作选择 模型", exact: false }).focus();
  await page.keyboard.press("Control+Enter");
  expect(f.submissions).toHaveLength(0);
  await f.panel.getByRole("button", { name: "关闭模型与参数面板", exact: true }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".toast").filter({ hasText: "本次需要参考图编辑" })).toBeVisible();
  expect(f.submissions).toHaveLength(0);
  expect(f.data().parameters).toEqual(PARAMETERS);
  f.check();
});

for (const siblingRoute of [false, true]) test(`明确一步切换${siblingRoute ? "同供应商其他线路" : "同线路编辑型号"}保留参数与参考图，解除操作守卫`, async ({ page }) => {
  const f = await fixture(page, siblingRoute);
  await expect(f.problem).toContainText("接入参考图后，本次需要参考图编辑");
  await expect(f.run).toBeDisabled();
  const before = structuredClone(f.data().parameters);
  expect(before).toEqual(PARAMETERS);
  await f.problem.getByRole("button", { name: `切换到 ${EDIT_MODEL} · ${f.alternate.name}`, exact: true }).click();
  await expect(f.problem).toHaveCount(0);
  await expect(f.run).toBeEnabled();
  await expect(f.panel.getByRole("combobox", { name: "操作选择 模型", exact: false })).toContainText(EDIT_MODEL);
  await expect.poll(() => ({ connectionId: f.data().connectionId, model: f.data().model })).toEqual({
    connectionId: f.alternate.id, model: EDIT_MODEL,
  });
  expect(f.data().parameters).toEqual(before);
  expect(f.canvas.graph.edges).toHaveLength(1);
  expect(f.submissions).toHaveLength(0);
  await f.run.click();
  await expect.poll(() => f.submissions.length).toBe(1);
  expect(f.data().parameters).toEqual(before);
  f.check();
});
