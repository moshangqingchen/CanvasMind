import { expect, test, type Page } from "./helpers/canvas-offline-test";
import type { CanvasDocument } from "../components/types";

declare global { interface Window { __selectionHistoryPointer: number } }

/** All documents and APIs are synthetic; no supplier or generation request. */
async function fixture(page: Page, connected = false) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const graph: CanvasDocument = {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [],
    drawings: [{ id: "existing-stroke", color: "#a78bfa", width: 8, points: [{ x: 650, y: 350 }, { x: 850, y: 350 }] }],
    nodes: [{ id: "existing-node", type: "workflow", position: { x: 180, y: 220 }, style: { width: 280, height: 210 },
      data: { nodeType: "prompt", label: "选择历史节点", parts: [{ type: "text", text: "不提交生成" }],
        inputs: [], outputs: [{ id: "prompt", kind: "text", label: "提示词" }] } }],
  };
  if (connected) {
    graph.nodes.push({ id: "target-node", type: "workflow", position: { x: 560, y: 220 }, style: { width: 280, height: 210 },
      data: { nodeType: "prompt", label: "连接目标", parts: [],
        inputs: [{ id: "input", kind: "text", label: "输入" }], outputs: [{ id: "prompt", kind: "text", label: "提示词" }] } });
    graph.edges.push({ id: "selected-link", source: "existing-node", sourceHandle: "prompt", target: "target-node", targetHandle: "input" });
  }
  const canvas = { id: "selection-history-isolated", title: "选择与历史回归", revision: 1, graph };
  const errors: string[] = [], blocked: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (["error", "warning"].includes(message.type())) errors.push(message.text()); });
  await page.addInitScript(() => {
    window.__selectionHistoryPointer = 0;
    document.addEventListener("pointerdown", event => {
      if (event.target instanceof Element && event.target.closest(".canvas-drawing-input-layer")) window.__selectionHistoryPointer = event.pointerId;
    }, true);
  });
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost"].includes(url.hostname)) {
      blocked.push(url.hostname); return route.abort();
    }
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === `/api/canvas/${canvas.id}`) {
      if (request.method() === "PUT") { canvas.graph = request.postDataJSON().graph; canvas.revision++; }
      return route.fulfill({ json: canvas });
    }
    if (url.pathname === "/api/projects") return route.fulfill({ json: { projects: [{ id: canvas.id, title: canvas.title,
      nodeCount: graph.nodes.length, createdAt: "2026-11-12T00:00:00Z", updatedAt: "2026-11-12T00:00:00Z" }] } });
    if (url.pathname === "/api/assets") return route.fulfill({ json: url.searchParams.get("paged") === "1"
      ? { items: [], total: 0, nextCursor: null } : [] });
    if (["/api/providers", "/api/suppliers", "/api/runs", "/api/integrations/material-drops"].includes(url.pathname)) {
      if (request.method() !== "GET") { blocked.push(`${request.method()} ${url.pathname}`); return route.abort(); }
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: { items: [], groups: [], runs: [], drops: [] } });
  });
  await page.goto(`/canvas/${canvas.id}`);
  await expect(page.locator(".react-flow__node")).toHaveCount(graph.nodes.length);
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  const actions = page.locator('[data-canvas-island="actions"]');
  return { canvas, undo: actions.getByRole("button", { name: "撤销", exact: true }),
    redo: actions.getByRole("button", { name: "重做", exact: true }),
    check: () => expect({ errors, blocked }).toEqual({ errors: [], blocked: [] }) };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const node = (page: Page) => page.locator('.react-flow__node[data-id="existing-node"]');
const stroke = (page: Page) => page.locator(".canvas-drawing-stroke");
const strokeGeometry = (page: Page) => stroke(page).locator("path:not(.canvas-drawing-selection-outline)").evaluate(element => {
  const path = element as SVGPathElement, length = path.getTotalLength(), matrix = path.getScreenCTM()!;
  const screenPoint = (distance: number) => {
    const point = path.getPointAtLength(distance), screen = new DOMPoint(point.x, point.y).matrixTransform(matrix);
    return { x: screen.x, y: screen.y };
  };
  // Selection changes SVG padding, not the two-point fixture's actual geometry.
  return { start: screenPoint(0), end: screenPoint(length), width: path.getAttribute("stroke-width") };
});

async function prepareRedo(page: Page, f: Fixture) {
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page.getByRole("menu", { name: "添加创作节点", exact: true }).getByRole("menuitem", { name: /^Prompt/ }).click();
  const added = page.locator('.react-flow__node[data-id^="prompt-"]');
  await expect(added).toHaveCount(1);
  const id = await added.getAttribute("data-id");
  await f.undo.click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await expect.poll(() => f.canvas.graph.nodes.length).toBe(1);
  await expect(f.undo).toBeDisabled(); await expect(f.redo).toBeEnabled();
  return id!;
}

for (const mode of ["抓手模式", "选择节点模式"]) test(`涂鸦选择切换${mode}后Delete只删除当前节点`, async ({ page }) => {
  const f = await fixture(page);
  const originalDrawings = structuredClone(f.canvas.graph.drawings);
  await page.getByRole("button", { name: "选择涂鸦", exact: true }).click();
  await page.mouse.click(750, 350);
  await expect(page.locator(".canvas-drawing-stroke.selected")).toHaveCount(1);
  await page.getByRole("button", { name: mode, exact: true }).click();
  await expect(page.locator(".canvas-drawing-stroke.selected")).toHaveCount(0);
  await node(page).locator(".node-head .readable-name").click();
  await expect(node(page)).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(node(page)).toHaveCount(0);
  await expect(stroke(page)).toHaveCount(1);
  await expect.poll(() => f.canvas.graph.nodes.length).toBe(0);
  expect(f.canvas.graph.drawings).toEqual(originalDrawings);
  await f.undo.click();
  await expect(node(page)).toHaveCount(1);
  await expect(f.undo).toBeDisabled();
  await f.redo.click();
  await expect(node(page)).toHaveCount(0);
  f.check();
});

test("框选节点和连线后一次Delete删除全部，一次撤销恢复全部", async ({ page }) => {
  const f = await fixture(page, true);
  await page.getByRole("button", { name: "选择节点模式", exact: true }).click();
  await page.mouse.move(150, 190); await page.mouse.down(); await page.mouse.move(880, 460, { steps: 12 }); await page.mouse.up();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(2);
  await expect(page.locator(".react-flow__edge.selected")).toHaveCount(1);
  await page.keyboard.press("Delete");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  await expect.poll(() => ({ nodes: f.canvas.graph.nodes.length, edges: f.canvas.graph.edges.length })).toEqual({ nodes: 0, edges: 0 });
  await expect(stroke(page)).toHaveCount(1);
  await f.undo.click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(f.undo).toBeDisabled();
  await f.redo.click();
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  f.check();
});

test("只选择连线时Backspace保留两端节点，撤销恢复连线", async ({ page }) => {
  const f = await fixture(page, true);
  const path = page.locator('.react-flow__edge[data-id="selected-link"] .react-flow__edge-path');
  const point = await path.evaluate(element => {
    const path = element as SVGPathElement, p = path.getPointAtLength(path.getTotalLength() / 2);
    const screen = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  await page.mouse.click(point.x, point.y);
  await expect(page.locator(".react-flow__edge.selected")).toHaveCount(1);
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(0);
  await page.keyboard.press("Backspace");
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect.poll(() => f.canvas.graph.edges.length).toBe(0);
  await f.undo.click(); await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(f.undo).toBeDisabled();
  f.check();
});

for (const cancel of ["Escape", "pointercancel", "return-to-start"]) test(`涂鸦移动${cancel}不清除重做或增加空撤销`, async ({ page }, testInfo) => {
  const f = await fixture(page), addedId = await prepareRedo(page, f);
  const original = structuredClone(f.canvas.graph.drawings);
  await page.getByRole("button", { name: "选择涂鸦", exact: true }).click();
  const before = await strokeGeometry(page);
  await page.mouse.move(750, 350); await page.mouse.down(); await page.mouse.move(810, 390, { steps: 8 });
  await expect.poll(async () => (await strokeGeometry(page)).start.x - before.start.x).toBeGreaterThan(40);
  if (cancel === "Escape") await page.keyboard.press("Escape");
  else if (cancel === "pointercancel") {
    await page.locator(".canvas-drawing-input-layer").dispatchEvent("pointercancel", {
      pointerId: await page.evaluate(() => window.__selectionHistoryPointer), pointerType: "mouse", bubbles: true, clientX: 810, clientY: 390,
    });
  } else await page.mouse.move(750, 350, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => strokeGeometry(page)).toEqual(before);
  await expect(f.redo).toBeEnabled(); await expect(f.undo).toBeDisabled();
  expect(f.canvas.graph.drawings).toEqual(original);
  await testInfo.attach("cancelled-stroke-geometry", { body: JSON.stringify({ before, after: await strokeGeometry(page), savedDrawings: f.canvas.graph.drawings }), contentType: "application/json" });
  await f.redo.click();
  await expect(page.locator(`.react-flow__node[data-id="${addedId}"]`)).toHaveCount(1);
  await expect.poll(() => f.canvas.graph.nodes.some(item => item.id === addedId)).toBe(true);
  expect(f.canvas.graph.drawings).toEqual(original);
  f.check();
});

test("拖动涂鸦时只预览，手动保存不写入未完成的位移", async ({ page }) => {
  const f = await fixture(page);
  const original = structuredClone(f.canvas.graph.drawings);
  await page.getByRole("button", { name: "选择涂鸦", exact: true }).click();
  await page.mouse.move(750, 350);
  await page.mouse.down();
  await expect(page.locator(".canvas-drawing-stroke.selected")).toHaveCount(1);
  const before = await strokeGeometry(page);
  await page.mouse.move(810, 390, { steps: 12 });
  await expect.poll(async () => (await strokeGeometry(page)).start.x - before.start.x).toBeCloseTo(60);
  const revision = f.canvas.revision;
  await page.keyboard.press("Control+s");
  await expect.poll(() => f.canvas.revision).toBeGreaterThan(revision);
  expect(f.canvas.graph.drawings).toEqual(original);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => strokeGeometry(page)).toEqual(before);
  await expect(f.undo).toBeDisabled();
  f.check();
});

test("有效涂鸦移动只记录一次历史，撤销重做恢复坐标和保存", async ({ page }) => {
  const f = await fixture(page), original = structuredClone(f.canvas.graph.drawings);
  await page.getByRole("button", { name: "选择涂鸦", exact: true }).click();
  await page.mouse.move(750, 350); await page.mouse.down(); await page.mouse.move(810, 390, { steps: 8 }); await page.mouse.up();
  await expect.poll(() => f.canvas.graph.drawings?.[0]?.points[0]).toEqual({ x: 710, y: 390 });
  const moved = structuredClone(f.canvas.graph.drawings);
  await f.undo.click(); await expect.poll(() => f.canvas.graph.drawings).toEqual(original);
  await expect(f.undo).toBeDisabled();
  await f.redo.click(); await expect.poll(() => f.canvas.graph.drawings).toEqual(moved);
  await page.reload(); await expect(stroke(page)).toHaveCount(1);
  expect(f.canvas.graph.drawings).toEqual(moved);
  f.check();
});

test("仅点击尺寸手柄保留重做和原尺寸", async ({ page }) => {
  const f = await fixture(page), addedId = await prepareRedo(page, f);
  await node(page).locator(".node-head .readable-name").click();
  const before = await node(page).boundingBox();
  await node(page).locator(".node-resize-corner").click();
  expect(await node(page).boundingBox()).toEqual(before);
  await expect(f.redo).toBeEnabled(); await expect(f.undo).toBeDisabled();
  await f.redo.click();
  await expect(page.locator(`.react-flow__node[data-id="${addedId}"]`)).toHaveCount(1);
  f.check();
});

test("有效尺寸调整只记录一次历史，撤销重做恢复尺寸", async ({ page }) => {
  const f = await fixture(page);
  await node(page).locator(".node-head .readable-name").click();
  const before = (await node(page).boundingBox())!, handle = (await node(page).locator(".node-resize-corner").boundingBox())!;
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 80, y + 60, { steps: 10 }); await page.mouse.up();
  await expect.poll(async () => (await node(page).boundingBox())!.width).toBeGreaterThan(before.width + 60);
  const resized = await node(page).boundingBox();
  await f.undo.click(); await expect.poll(() => node(page).boundingBox()).toEqual(before);
  await expect(f.undo).toBeDisabled();
  await f.redo.click(); await expect.poll(() => node(page).boundingBox()).toEqual(resized);
  await expect.poll(() => f.canvas.graph.nodes[0]?.width).toBe(resized!.width);
  f.check();
});

test("涂鸦模式Delete仍只删除所选笔画并可撤销", async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "选择涂鸦", exact: true }).click();
  await page.mouse.click(750, 350);
  await page.keyboard.press("Delete");
  await expect(stroke(page)).toHaveCount(0); await expect(node(page)).toHaveCount(1);
  await expect.poll(() => f.canvas.graph.drawings).toEqual([]);
  await f.undo.click(); await expect(stroke(page)).toHaveCount(1);
  await expect(f.undo).toBeDisabled();
  f.check();
});
