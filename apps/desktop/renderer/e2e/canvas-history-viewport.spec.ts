import { expect, test, type APIRequestContext, type Page } from "./helpers/canvas-offline-test";
import { setCanvasZoomWithWheel, waitForCanvasViewportStable } from "./canvas-test-actions";
import type { CanvasDocument } from "../components/types";

type Viewport = NonNullable<CanvasDocument["viewport"]>;

async function liveViewport(page: Page): Promise<Viewport> {
  return page.locator(".react-flow__viewport").evaluate(element => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f, zoom: matrix.a };
  });
}

async function savedGraph(request: APIRequestContext, id: string): Promise<CanvasDocument> {
  const response = await request.get(`/api/canvas/${id}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json() as { graph: CanvasDocument }).graph;
}

async function expectViewport(page: Page, viewport: Viewport) {
  await expect.poll(async () => {
    const actual = await liveViewport(page);
    return Math.max(Math.abs(actual.x - viewport.x), Math.abs(actual.y - viewport.y), Math.abs(actual.zoom - viewport.zoom));
  }, { message: "撤销/重做必须同步实际画布视图与保存视图" }).toBeLessThan(.01);
}

test.use({ viewport: { width: 1440, height: 960 } });

test("只缩放画布时轻量保存位置，重开保留视角且内容版本不变", async ({ page, request }) => {
  const created = await request.post("/api/canvas", { data: {
    title: `浏览位置独立保存 ${crypto.randomUUID()}`,
    graph: { schemaVersion: 1, viewport: { x: 60, y: 80, zoom: .8 }, edges: [], drawings: [], nodes: [
      { id: "view", type: "workflow", position: { x: 160, y: 150 }, data: { nodeType: "prompt", label: "浏览", parts: [] } },
    ] },
  } });
  expect(created.status()).toBe(201);
  const { id, revision } = await created.json();
  let puts = 0;
  const path = `/api/canvas/${id}`;
  page.on("request", event => { if (new URL(event.url()).pathname === path && event.method() === "PUT") puts++; });
  await page.goto(`/canvas/${id}`);
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await waitForCanvasViewportStable(page);
  const saved = page.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.request().method() === "PATCH");
  await setCanvasZoomWithWheel(page, .55);
  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(Object.keys(response.request().postDataJSON()).sort()).toEqual(["capturedAt", "expectedRevision", "viewport"]);
  const view = await liveViewport(page);
  await expect.poll(async () => (await savedGraph(request, id)).viewport?.zoom).toBeCloseTo(view.zoom, 3);
  await page.reload();
  await expectViewport(page, view);
  expect((await (await request.get(path)).json()).revision).toBe(revision);
  expect(puts).toBe(0);
});

test("撤销和重做同步恢复实际视口，保存重载后不会跳到另一位置", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let submissions = 0;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route(/\/api\/runs(?:\?|\/|$)/u, route => {
    if (route.request().method() === "GET") return route.continue();
    submissions++;
    return route.abort();
  });
  const created = await request.post("/api/canvas", { data: {
    title: `撤销视口隔离回归 ${crypto.randomUUID()}`,
    graph: {
      schemaVersion: 1, viewport: { x: 60, y: 80, zoom: .8 }, edges: [], drawings: [],
      nodes: [{ id: "original", type: "workflow", position: { x: 180, y: 140 },
        data: { nodeType: "prompt", label: "原始提示词", parts: [{ type: "text", text: "视口和节点一起恢复" }],
          outputs: [{ id: "prompt", kind: "text", label: "提示词" }] } }],
    },
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json() as { id: string };
  await page.goto(`/canvas/${id}`);
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await waitForCanvasViewportStable(page);
  await expect(page.getByRole("button", { name: "画布自动保存状态" })).toContainText("已保存");
  const before = await liveViewport(page);
  await page.getByRole("button", { name: "新建提示词节点", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await setCanvasZoomWithWheel(page, .55);
  const after = await liveViewport(page);
  expect(Math.abs(after.zoom - before.zoom)).toBeGreaterThan(.1);
  await expect.poll(async () => (await savedGraph(request, id)).viewport?.zoom).toBeCloseTo(after.zoom, 3);

  const actions = page.locator('[data-canvas-island="actions"]');
  await actions.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await expect.poll(async () => (await savedGraph(request, id)).viewport?.zoom).toBeCloseTo(before.zoom, 3);
  await expectViewport(page, before);

  await actions.getByRole("button", { name: "重做", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expectViewport(page, after);
  await expect.poll(async () => (await savedGraph(request, id)).viewport?.zoom).toBeCloseTo(after.zoom, 3);
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expectViewport(page, after);
  expect(submissions).toBe(0);
  expect(errors).toEqual([]);
});

test("方向键微调节点可以撤销重做，输入框方向键不会新增画布历史", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const created = await request.post("/api/canvas", { data: {
    title: `方向键历史隔离回归 ${crypto.randomUUID()}`,
    graph: {
      schemaVersion: 1, viewport: { x: 60, y: 80, zoom: .8 }, edges: [], drawings: [],
      nodes: [{ id: "arrow-node", type: "workflow", position: { x: 180, y: 140 },
        data: { nodeType: "prompt", label: "微调提示词", parts: [{ type: "text", text: "输入框方向键只移动光标" }],
          outputs: [{ id: "prompt", kind: "text", label: "提示词" }] } }],
    },
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json() as { id: string };
  await page.goto(`/canvas/${id}`);
  const node = page.locator('.react-flow__node[data-id="arrow-node"]');
  await expect(node).toBeVisible();
  await waitForCanvasViewportStable(page);
  const actions = page.locator('[data-canvas-island="actions"]');
  const undo = actions.getByRole("button", { name: "撤销", exact: true });
  const redo = actions.getByRole("button", { name: "重做", exact: true });
  await expect(undo).toBeDisabled();
  await node.locator(".node-head").click();
  await expect(node).toHaveClass(/selected/u);
  await node.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await savedGraph(request, id)).nodes[0]!.position).toEqual({ x: 185, y: 140 });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(async () => (await savedGraph(request, id)).nodes[0]!.position).toEqual({ x: 180, y: 140 });
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect.poll(async () => (await savedGraph(request, id)).nodes[0]!.position).toEqual({ x: 185, y: 140 });
  await undo.click();
  await expect.poll(async () => (await savedGraph(request, id)).nodes[0]!.position).toEqual({ x: 180, y: 140 });
  await expect(undo).toBeDisabled();
  await node.locator(".prompt-overview").click();
  const editor = node.locator('[contenteditable="true"]');
  await editor.click();
  await page.keyboard.press("ArrowRight");
  await expect(undo).toBeDisabled();
  expect((await savedGraph(request, id)).nodes[0]!.position).toEqual({ x: 180, y: 140 });
});
