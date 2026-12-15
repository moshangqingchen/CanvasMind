import { expect, test, type Locator, type Page } from "./helpers/canvas-offline-test";
import type { AssetView, CanvasDocument, RunSnapshot } from "../components/types";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openParameterAdvanced } from "./helpers/parameter-controls";
import { settledScreenshot } from "./helpers/settled-visual";

type StreamWindow = Window & {
  dragHistoryStreams: { emit: () => void; closed: boolean }[];
  resultStatusRegressions?: string[];
};
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

test.use({ viewport: { width: 1600, height: 1000 } });

async function fixture(page: Page, withRunningResult = false) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const graph: CanvasDocument = {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], drawings: [],
    nodes: [180, 580].map((x, index) => ({
      id: `drag-${index}`, type: "workflow", position: { x, y: 220 }, style: { width: 280, height: 210 },
      data: { nodeType: "prompt", label: `手势历史 ${index}`, inputs: [],
        outputs: [{ id: "prompt", kind: "text", label: "提示词" }], parts: [{ type: "text", text: "仅离线交互" }] },
    })),
  };
  if (withRunningResult) {
    graph.nodes[0]!.data = { nodeType: "image-generation", label: "手势历史 0", provider: "fake",
      model: "fake-image-v1", connectionId: "fake-default", parts: [], parameters: { n: 1, size: "1024x1024", quality: "high" },
      inputs: [], outputs: [{ id: "images", label: "图片", kind: "image" }] };
    graph.nodes.push({ id: "live-result", type: "workflow", position: { x: 1040, y: 220 }, style: { width: 280, height: 210 },
      data: { nodeType: "asset-input", label: "运行结果", assetKind: "image", generatedResult: true,
        generatedFromNodeId: "drag-0", generatedFromRunId: "drag-history-run", generatedOutputIndex: 0,
        generatedStatus: "running", outputs: [{ id: "asset", label: "图片", kind: "image" }] } });
  }
  const canvas = { id: `node-drag-history-${withRunningResult ? "async" : "plain"}`, title: "整手势历史", revision: 1, graph };
  let completed = false;
  const asset: AssetView = { id: "drag-history-output", name: "离线结果", kind: "image", mimeType: "image/png",
    size: PNG.byteLength, storageKey: "offline/drag-history-output.png", metadata: { width: 1, height: 1 }, createdAt: "2026-11-16T00:00:00Z" };
  const snapshot = (): RunSnapshot => {
    const status = completed ? "succeeded" : "running";
    const updatedAt = completed ? "2026-11-16T00:01:00Z" : "2026-11-16T00:00:00Z";
    return { run: { id: "drag-history-run", canvasId: canvas.id, clientRequestId: "drag-history-request", scope: "node",
      nodeId: "drag-0", status, createdAt: "2026-11-16T00:00:00Z", updatedAt },
      nodes: [{ id: "drag-history-node-run", nodeId: "drag-0", status, updatedAt,
        outputAssetIds: completed ? [asset.id] : [], errorJson: null }] };
  };
  const errors: string[] = [], blocked: string[] = [];
  const savedResultRegressions: unknown[] = [];
  let protectCompletedFact = false;
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    const observed = window as unknown as StreamWindow;
    observed.dragHistoryStreams = [];
    class OfflineEventSource {
      onmessage: (() => void) | null = null;
      onerror = null;
      record = { emit: () => this.onmessage?.(), closed: false };
      constructor() { observed.dragHistoryStreams.push(this.record); }
      close() { this.record.closed = true; }
    }
    window.EventSource = OfflineEventSource as unknown as typeof EventSource;
  });
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      blocked.push(url.hostname); return route.abort();
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === `/api/canvas/${canvas.id}`) {
      if (request.method() === "PUT") {
        canvas.graph = request.postDataJSON().graph; canvas.revision++;
        const result = canvas.graph.nodes.find(node => node.id === "live-result");
        if (protectCompletedFact && (result?.data.generatedStatus !== "succeeded" || result?.data.assetId !== asset.id))
          savedResultRegressions.push({ status: result?.data.generatedStatus, assetId: result?.data.assetId });
      }
      return route.fulfill({ json: canvas });
    }
    if (request.method() !== "GET") { blocked.push(`${request.method()} ${url.pathname}`); return route.abort(); }
    if (url.pathname === "/api/projects") return route.fulfill({ json: { projects: [{ id: canvas.id, title: canvas.title,
      nodeCount: graph.nodes.length, createdAt: "2026-11-16T00:00:00Z", updatedAt: "2026-11-16T00:00:00Z" }] } });
    if (url.pathname === "/api/assets") {
      const items = completed ? [asset] : [];
      return route.fulfill({ json: url.searchParams.get("paged") === "1" ? { items, total: items.length, nextCursor: null } : items });
    }
    if (url.pathname.startsWith(`/api/assets/${asset.id}`)) return route.fulfill({ body: PNG, contentType: "image/png" });
    if (url.pathname === "/api/runs") return route.fulfill({ json: withRunningResult ? [snapshot()] : [] });
    if (url.pathname === "/api/runs/drag-history-run") return route.fulfill({ json: snapshot() });
    if (["/api/providers", "/api/suppliers", "/api/integrations/material-drops"].includes(url.pathname))
      return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], groups: [], runs: [], drops: [] } });
  });
  await page.goto(`/canvas/${canvas.id}`);
  await expect(page.locator(".react-flow__node")).toHaveCount(graph.nodes.length);
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  const actions = page.locator('[data-canvas-island="actions"]');
  return { canvas, undo: actions.getByRole("button", { name: "撤销", exact: true }),
    redo: actions.getByRole("button", { name: "重做", exact: true }),
    completeRun: async () => {
      completed = true;
      await page.evaluate(() => window.dispatchEvent(new Event("canvas-reconcile-tasks")));
      await expect(page.locator('.react-flow__node[data-id="live-result"] .generated-result-node')).toHaveAttribute("data-generated-status", "succeeded");
    },
    protectCompletedFact: async () => {
      await expect.poll(() => canvas.graph.nodes.find(node => node.id === "live-result")?.data.assetId).toBe(asset.id);
      protectCompletedFact = true;
      await page.evaluate(() => {
        const observed = window as unknown as StreamWindow;
        observed.resultStatusRegressions = [];
        const parent = document.querySelector(".react-flow__viewport")!;
        new MutationObserver(() => {
          const result = parent.querySelector('.react-flow__node[data-id="live-result"] .generated-result-node');
          const status = result?.getAttribute("data-generated-status");
          if (status !== "succeeded") observed.resultStatusRegressions!.push(status ?? "missing");
        }).observe(parent, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-generated-status"] });
      });
    },
    checkCompletedFact: async () => {
      expect(savedResultRegressions, "No undo save may overwrite a completed result").toEqual([]);
      expect(await page.evaluate(() => (window as unknown as StreamWindow).resultStatusRegressions ?? []),
        "The UI must never temporarily regress before a background refresh repairs it").toEqual([]);
    },
    check: () => expect({ errors, blocked }).toEqual({ errors: [], blocked: [] }) };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
const card = (page: Page, id = "drag-0") => page.locator(`.react-flow__node[data-id="${id}"]`);
const positions = (f: Fixture) => f.canvas.graph.nodes.filter(node => node.id.startsWith("drag-")).map(node => node.position);

async function prepareRedo(page: Page, f: Fixture) {
  const originalCount = f.canvas.graph.nodes.length;
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page.getByRole("menu", { name: "添加创作节点", exact: true }).getByRole("menuitem", { name: /^Prompt/ }).click();
  const added = page.locator('.react-flow__node[data-id^="prompt-"]');
  await expect(added).toHaveCount(1);
  const id = await added.getAttribute("data-id");
  await f.undo.click();
  await expect(page.locator(".react-flow__node")).toHaveCount(originalCount);
  await expect(f.undo).toBeDisabled();
  await expect(f.redo).toBeEnabled();
  return id!;
}

async function selectionTarget(page: Page) {
  await page.getByRole("button", { name: "选择节点模式", exact: true }).click();
  const a = (await card(page).boundingBox())!, b = (await card(page, "drag-1").boundingBox())!;
  await page.mouse.move(a.x - 15, a.y - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 15, b.y + b.height + 15, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(2);
  const target = page.locator(".react-flow__nodesselection-rect");
  await expect(target).toBeVisible();
  return target;
}

async function startDrag(page: Page, target: Locator) {
  const origin = await target.evaluate(element => {
    const box = element.getBoundingClientRect();
    const y = box.y + box.height / 2;
    if (element.classList.contains("node-head")) {
      // ReadableName is nodrag: hit the exposed header, not its text.
      for (let x = box.x + 15; x < box.right - 15; x += 5)
        if (document.elementFromPoint(x, y) === element) return { x, y };
      return null;
    }
    return { x: box.x + box.width / 2, y };
  });
  expect(origin, "拖动必须命中可拖动标题空白或多选外框").not.toBeNull();
  if (!origin) throw new Error("No draggable surface in fixture");
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  return origin;
}

async function crossDragThreshold(page: Page, origin: { x: number; y: number }) {
  // XYFlow captures the pointer offset when its drag threshold is crossed,
  // not on mousedown. That first event does not move the nodes. Use this
  // anchor for subsequent movement so returning here restores real positions.
  const anchor = { x: origin.x + 10, y: origin.y };
  await page.mouse.move(anchor.x, anchor.y);
  return anchor;
}

test("节点按下未移动不新增撤销且保留原重做", async ({ page }) => {
  const f = await fixture(page), addedId = await prepareRedo(page, f);
  const original = structuredClone(positions(f));
  await startDrag(page, card(page).locator(".node-head"));
  await page.mouse.up();
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  expect(positions(f)).toEqual(original);
  await f.redo.click();
  await expect(card(page, addedId)).toHaveCount(1);
  f.check();
});

for (const selected of [false, true]) test(`${selected ? "多选外框" : "单节点"}拖离后回起点不增加历史或清除重做`, async ({ page }) => {
  const f = await fixture(page), addedId = await prepareRedo(page, f);
  const original = structuredClone(positions(f));
  const target = selected ? await selectionTarget(page) : card(page).locator(".node-head");
  const origin = await crossDragThreshold(page, await startDrag(page, target));
  await page.mouse.move(origin.x + 100, origin.y + 60, { steps: 12 });
  await expect(f.redo).toBeEnabled();
  await page.mouse.move(origin.x, origin.y, { steps: 12 });
  await page.mouse.up();
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  await expect.poll(() => positions(f)).toEqual(original);
  await f.redo.click();
  await expect(card(page, addedId)).toHaveCount(1);
  f.check();
});

test("有效多选拖动仅一次历史，撤销重做完整恢复位置", async ({ page }) => {
  const f = await fixture(page), original = structuredClone(positions(f));
  const origin = await crossDragThreshold(page, await startDrag(page, await selectionTarget(page)));
  await page.mouse.move(origin.x + 100, origin.y + 60, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => positions(f)).toEqual(original.map(p => ({ x: p.x + 100, y: p.y + 60 })));
  const moved = structuredClone(positions(f));
  await f.undo.click();
  await expect.poll(() => positions(f)).toEqual(original);
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  await f.redo.click();
  await expect.poll(() => positions(f)).toEqual(moved);
  await expect(f.redo).toBeDisabled();
  f.check();
});

test("拖动期间异步结果完成，撤销移动不回退结果或素材", async ({ page }) => {
  const f = await fixture(page, true), original = structuredClone(positions(f));
  const origin = await crossDragThreshold(page, await startDrag(page, card(page).locator(".node-head")));
  await page.mouse.move(origin.x + 100, origin.y + 60, { steps: 12 });
  await f.completeRun();
  await page.mouse.up();
  await expect(f.undo).toBeEnabled();
  await f.undo.click();
  await expect.poll(() => positions(f)).toEqual(original);
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "live-result")?.data).toMatchObject({
    generatedStatus: "succeeded", assetId: "drag-history-output",
  });
  await expect(f.undo).toBeDisabled();
  await f.redo.click();
  await expect.poll(() => positions(f)[0]).toEqual({ x: original[0]!.x + 100, y: original[0]!.y + 60 });
  expect(f.canvas.graph.nodes.find(node => node.id === "live-result")?.data.generatedStatus).toBe("succeeded");
  f.check();
});

test("松手后结果成功，连续撤销跨过移动与旧结构历史仍保留结果", async ({ page }) => {
  const f = await fixture(page, true), original = structuredClone(positions(f));
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page.getByRole("menu", { name: "添加创作节点", exact: true }).getByRole("menuitem", { name: /^Prompt/ }).click();
  const added = page.locator('.react-flow__node[data-id^="prompt-"]');
  await expect(added).toHaveCount(1);
  const addedId = (await added.getAttribute("data-id"))!;
  const origin = await crossDragThreshold(page, await startDrag(page, card(page).locator(".node-head")));
  await page.mouse.move(origin.x + 80, origin.y + 40, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => positions(f)[0]).toEqual({ x: original[0]!.x + 80, y: original[0]!.y + 40 });
  await f.completeRun();
  const expectFact = async () => {
    await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "live-result")?.data).toMatchObject({
      generatedStatus: "succeeded", assetId: "drag-history-output", generatedFromRunId: "drag-history-run",
    });
    await expect(card(page, "live-result").locator(".generated-result-node")).toHaveAttribute("data-generated-status", "succeeded");
  };
  await f.protectCompletedFact();
  await f.undo.click();
  await expect.poll(() => positions(f)).toEqual(original);
  await expectFact();
  await f.undo.click();
  await expect(card(page, addedId)).toHaveCount(0);
  await expectFact();
  await f.redo.click();
  await expect(card(page, addedId)).toHaveCount(1);
  await expectFact();
  await f.redo.click();
  await expect.poll(() => positions(f)[0]).toEqual({ x: original[0]!.x + 80, y: original[0]!.y + 40 });
  await expectFact();
  await f.checkCompletedFact();
  await page.reload();
  await expectFact();
  f.check();
});

test("参数完整编辑会话一次撤销，晚到结果不被参数撤销回退", async ({ page }) => {
  const f = await fixture(page, true);
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "手势历史 0 模型与参数", exact: true });
  const count = panel.getByLabel("数量", { exact: true });
  await count.fill("2");
  // Deliberately exceed the retired 450ms merge window without ending focus.
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(2);
  await page.waitForTimeout(550);
  await count.fill("3");
  await page.getByRole("button", { name: "关闭 手势历史 0 参数", exact: true }).click();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(3);
  await f.completeRun();
  await f.protectCompletedFact();
  await f.undo.click();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(1);
  await expect(f.undo).toBeDisabled();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "live-result")?.data).toMatchObject({ generatedStatus: "succeeded", assetId: "drag-history-output" });
  await f.redo.click();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(3);
  await f.checkCompletedFact();
  await page.reload();
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  await expect(count).toHaveValue("3");
  f.check();
});

test("参数改回初值或取消编辑保留 redo，并持久化取消后的原值", async ({ page }) => {
  const f = await fixture(page, true), addedId = await prepareRedo(page, f);
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "手势历史 0 模型与参数", exact: true });
  const count = panel.getByLabel("数量", { exact: true });
  await count.fill("2");
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(2);
  await count.fill("1");
  await count.press("Tab");
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  await count.fill("4");
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(4);
  await count.press("Escape");
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(1);
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  if (await panel.isVisible()) await page.getByRole("button", { name: "关闭 手势历史 0 参数", exact: true }).click();
  await f.redo.click();
  await expect(card(page, addedId)).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  await expect(count).toHaveValue("1");
  f.check();
});

test("拖动中撤销后继续移动并松手不会反弹或产生第二笔历史", async ({ page }) => {
  const f = await fixture(page, true), original = structuredClone(positions(f));
  const origin = await crossDragThreshold(page, await startDrag(page, card(page).locator(".node-head")));
  await page.mouse.move(origin.x + 90, origin.y + 40, { steps: 10 });
  await page.keyboard.press("Control+z");
  await expect.poll(() => positions(f)).toEqual(original);
  await page.mouse.move(origin.x + 120, origin.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => positions(f)).toEqual(original);
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  await f.redo.click();
  await expect.poll(() => positions(f)[0]).toEqual({ x: original[0]!.x + 90, y: original[0]!.y + 40 });
  f.check();
});

test("Enter结束参数事务后继续输入建立新事务，取消后仍能继续编辑", async ({ page }) => {
  const f = await fixture(page, true);
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "手势历史 0 模型与参数", exact: true });
  const count = panel.getByLabel("数量", { exact: true });
  await count.fill("2"); await count.press("Enter");
  await count.fill("3"); await count.fill("4"); await count.press("Enter");
  await count.fill("5"); await count.press("Escape");
  await expect(count).toHaveValue("4");
  await count.fill("6"); await count.press("Enter");
  await page.getByRole("button", { name: "关闭 手势历史 0 参数", exact: true }).click();
  await f.undo.click();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(4);
  await f.undo.click();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(2);
  await f.undo.click();
  await expect.poll(() => f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.n).toBe(1);
  await expect(f.undo).toBeDisabled();
  f.check();
});

test("宽高本地缓冲按Escape取消后再失焦不会提交旧缓冲", async ({ page }) => {
  const f = await fixture(page, true);
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "手势历史 0 模型与参数", exact: true });
  await openParameterAdvanced(panel);
  const width = panel.getByLabel("图片宽度", { exact: true });
  await expect(width).toHaveValue("1024");
  await width.fill("1536");
  await width.press("Escape");
  await expect(width).toHaveValue("1024");
  await width.press("Tab");
  await page.getByRole("button", { name: "关闭 手势历史 0 参数", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  expect(f.canvas.graph.nodes.find(node => node.id === "drag-0")?.data.parameters?.size).toBe("1024x1024");
  await expect(f.undo).toBeDisabled();
  f.check();
});

for (const theme of ["dark", "light"] as const) test(`S1 原参数面板和成功结果外观 ${theme}`, async ({ page }, info) => {
  await page.addInitScript(value => localStorage.setItem("supercanvas:appearance", value), theme);
  const f = await fixture(page, true);
  await f.completeRun();
  await page.getByRole("button", { name: "打开 手势历史 0 模型与参数", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "手势历史 0 模型与参数", exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  const atlasRoot = process.env.LIUGUANG_ATLAS_DIR ?? process.env.P2_ATLAS_DIR;
  if (atlasRoot) {
    const output = join(atlasRoot, "S1");
    await mkdir(output, { recursive: true });
    await settledScreenshot(page, { path: join(output, `05-图片生成选中-${theme}.png`) }, info, `S1-图片生成选中-${theme}`);
    await page.getByRole("button", { name: "关闭 手势历史 0 参数", exact: true }).click();
    await card(page, "live-result").click({ position: { x: 50, y: 12 } });
    await settledScreenshot(page, { path: join(output, `12-成功结果-${theme}.png`) }, info, `S1-成功结果-${theme}`);
  }
  f.check();
});
