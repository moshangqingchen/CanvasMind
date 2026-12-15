import { expect, test, type Page } from "./helpers/canvas-offline-test";
import type { CanvasDocument } from "../components/types";

test.use({ viewport: { width: 1600, height: 1000 } });

async function viewport(page: Page) {
  return page.locator(".react-flow__viewport").evaluate(element => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return { x: matrix.m41, y: matrix.m42, zoom: matrix.a };
  });
}

async function fixture(page: Page) {
  const graph: CanvasDocument = {
    schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], drawings: [],
    nodes: [180, 580].map((x, index) => ({
      id: `drag-${index}`, type: "workflow", position: { x, y: 220 },
      style: { width: 280, height: 210 },
      data: { nodeType: "prompt", label: `拖动回归 ${index}`, inputs: [],
        outputs: [{ id: "prompt", kind: "text", label: "提示词" }],
        parts: [{ type: "text", text: "仅离线交互，不提交生成" }] },
    })),
  };
  const canvas = { id: "drag-recovery-isolated", title: "拖动恢复", revision: 1, graph };
  const errors: string[] = [];
  let submissions = 0;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!/^(localhost|127\.0\.0\.1)$/u.test(url.hostname) && !["data:", "blob:", "about:"].includes(url.protocol))
      return route.abort("blockedbyclient");
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/runs" && request.method() === "POST") {
      submissions++;
      return route.fulfill({ status: 400, json: { error: "This fixture never generates" } });
    }
    if (url.pathname === `/api/canvas/${canvas.id}`) {
      if (request.method() === "PUT") { canvas.graph = request.postDataJSON().graph; canvas.revision++; }
      return route.fulfill({ json: canvas });
    }
    if (url.pathname === "/api/projects") return route.fulfill({ json: { projects: [{
      id: canvas.id, title: canvas.title, nodeCount: 2,
      createdAt: "2026-11-12T00:00:00Z", updatedAt: "2026-11-12T00:00:00Z",
    }] } });
    if (url.pathname === "/api/assets") return route.fulfill({ json: { items: [], total: 0, nextCursor: null } });
    if (["/api/providers", "/api/suppliers", "/api/runs", "/api/integrations/material-drops"].includes(url.pathname))
      return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], groups: [], runs: [], drops: [] } });
  });
  await page.goto(`/canvas/${canvas.id}`);
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  return {
    graph: () => canvas.graph,
    undo: page.locator('[data-canvas-island="actions"]').getByRole("button", { name: "撤销", exact: true }),
    check: () => expect({ errors, submissions }).toEqual({ errors: [], submissions: 0 }),
  };
}

test("选择节点模式仍可用鼠标中键平移，左键继续框选", async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole("button", { name: "选择节点模式", exact: true }).click();
  const before = await viewport(page);
  const point = { x: 1100, y: 650 };
  expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.classList.contains("react-flow__pane"), point)).toBe(true);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(point.x + 120, point.y + 60, { steps: 12 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(async () => (await viewport(page)).x - before.x).toBeCloseTo(120, 1);
  await expect.poll(async () => (await viewport(page)).y - before.y).toBeCloseTo(60, 1);
  await expect.poll(() => f.graph().viewport?.x).toBeCloseTo(before.x + 120, 1);
  const node = (await page.locator('.react-flow__node[data-id="drag-0"]').boundingBox())!;
  await page.mouse.move(node.x - 15, node.y - 15);
  await page.mouse.down();
  await page.mouse.move(node.x + node.width + 15, node.y + node.height + 15, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);
  f.check();
});

test("拖动多选外框可保存、撤销和重做，不丢失节点位置", async ({ page }) => {
  const f = await fixture(page);
  const before = f.graph().nodes.map(node => ({ ...node.position }));
  await page.getByRole("button", { name: "选择节点模式", exact: true }).click();
  const a = (await page.locator('.react-flow__node[data-id="drag-0"]').boundingBox())!;
  const b = (await page.locator('.react-flow__node[data-id="drag-1"]').boundingBox())!;
  await page.mouse.move(a.x - 15, a.y - 15);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 15, b.y + b.height + 15, { steps: 16 });
  await page.mouse.up();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(2);
  await expect(f.undo).toBeDisabled();
  const rect = page.locator(".react-flow__nodesselection-rect");
  await expect(rect).toBeVisible();
  const box = (await rect.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 100, point.y + 60, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => f.graph().nodes[0]!.position.x - before[0]!.x).toBeGreaterThan(80);
  await expect.poll(() => f.graph().nodes[1]!.position.y - before[1]!.y).toBeGreaterThan(40);
  const after = f.graph().nodes.map(node => ({ ...node.position }));
  await expect(f.undo).toBeEnabled();
  await f.undo.click();
  await expect.poll(() => f.graph().nodes.map(node => node.position)).toEqual(before);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => f.graph().nodes.map(node => node.position)).toEqual(after);
  f.check();
});
