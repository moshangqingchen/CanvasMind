import { expect, test } from "./helpers/canvas-offline-test";
import { clickBlankCanvas } from "./canvas-test-actions";
import { readLiuguangEdge, readLiuguangEffects } from "./helpers/liuguang-effects";

test.use({ video: process.env.STUDIO_RECORD_VIDEO === "1" ? { mode: "on", size: { width: 1600, height: 1000 } } : "off" });

test("studio canvas keeps navigation, view toggles and media nodes usable", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const created = await request.post("/api/projects", { data: { title: "灵感工作室" } });
  expect(created.ok()).toBeTruthy();
  const { project } = await created.json();
  expect((await request.post("/api/providers", { data: { name: "离线界面验收", provider: "fake", apiKey: "local-test-only", config: {
    connector: { auth: { type: "none" }, models: [{ id: "fake-image-v1", name: "离线图片", operations: ["image.generate"] }] },
  } } })).ok()).toBeTruthy();
  await page.goto(`/canvas/${project.id}`);
  await expect(page.getByRole("heading", { name: "新建你的画布", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "打开超级导演", exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("studio-empty.png") });

  await page.getByRole("button", { name: "小地图", exact: true }).click();
  await expect(page.locator(".react-flow__minimap")).toBeVisible();
  await page.getByRole("button", { name: "小地图", exact: true }).click();
  await expect(page.locator(".react-flow__minimap")).toHaveCount(0);
  await page.getByRole("button", { name: "显示连线", exact: true }).click();
  await expect(page.getByRole("button", { name: "显示连线", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "显示连线", exact: true }).click();

  await page.getByRole("button", { name: "新建图片节点", exact: true }).click();
  await expect(page.locator(".node-card[data-node-type='image-generation']")).toBeVisible();
  await page.getByRole("button", { name: "新建提示词节点", exact: true }).click();
  await expect(page.locator(".node-card[data-node-type='prompt']")).toBeVisible();
  await expect(page.getByRole("tab", { name: "节点参数", exact: true })).toHaveCount(0);
  await expect(page.locator("#inspector-node-panel")).toHaveCount(0);
  await page.getByRole("button", { name: "一键整理画布", exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath("studio-nodes.png") });
  await page.getByRole("button", { name: "打开节点与素材库", exact: true }).click();
  await expect(page.locator("aside.sidebar")).toBeVisible();
  await page.getByRole("button", { name: "关闭节点库", exact: true }).click();
  await expect(page.locator("aside.sidebar")).toBeHidden();

  // This case reloads persisted UI preferences. Pending navigation drafts are
  // covered separately; do not interrupt tidy while its final save is pending.
  await expect(page.locator(".canvas-wrap")).not.toHaveClass(/is-layout-animating/);
  await expect(page.getByRole("button", { name: "画布自动保存状态" })).toContainText("已保存");
  await page.setViewportSize({ width: 760, height: 800 });
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("studio-compact.png") });
});

test("shared connection canvas preserves selection, gesture budgets, motion preferences and clearing", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const graph = {
    schemaVersion: 1,
    nodes: [
      { id: "idea", type: "workflow", position: { x: 120, y: 260 }, data: { nodeType: "prompt", label: "创意描述", parts: [{ type: "text", text: "一片紫色晨雾中的森林，柔和的光线与电影感构图" }], inputs: [], outputs: [{ id: "prompt", kind: "text", label: "Prompt" }] } },
      { id: "image", type: "workflow", position: { x: 850, y: 150 }, data: { nodeType: "image-generation", label: "视觉探索", provider: "fake", model: "fake-image-v1", connectionId: "fake-default", parts: [], inputs: [{ id: "prompt", kind: "text", label: "Prompt" }], outputs: [{ id: "images", kind: "image", label: "图片" }], parameters: {} } },
      { id: "story", type: "workflow", position: { x: 850, y: 550 }, data: { nodeType: "prompt", label: "镜头叙事", parts: [], inputs: [{ id: "prompt", kind: "text", label: "Prompt" }], outputs: [{ id: "prompt", kind: "text", label: "Prompt" }] } },
    ],
    edges: [
      { id: "idea-image", source: "idea", sourceHandle: "prompt", target: "image", targetHandle: "prompt", type: "smoothstep" },
      { id: "idea-story", source: "idea", sourceHandle: "prompt", target: "story", targetHandle: "prompt", type: "smoothstep" },
    ], viewport: { x: 10, y: 20, zoom: .88 },
  };
  const created = await request.post("/api/canvas", { data: { title: "森林序曲 · 视觉创作", graph } });
  expect(created.ok()).toBeTruthy();
  const project = await created.json();
  await page.goto(`/canvas/${project.id}`);
  await expect(page.locator(".studio-edge")).toHaveCount(2);
  const edge = page.locator('.react-flow__edge[data-id="idea-image"]');
  const otherEdge = page.locator('.react-flow__edge[data-id="idea-story"]');
  const stroke = edge.locator(".react-flow__edge-path");
  const otherStroke = otherEdge.locator(".react-flow__edge-path");
  const effects = () => readLiuguangEffects(page);
  const feedback = () => readLiuguangEdge(page, "idea-image");
  const idleOpacity = await otherStroke.evaluate(element => getComputedStyle(element).opacity);
  await expect(page.locator(".studio-edge.is-flowing")).toHaveCount(0);
  await expect(page.locator(".studio-edge mask, .studio-edge filter, .studio-edge-beam")).toHaveCount(0);
  await edge.locator(".react-flow__edge-interaction").hover();
  await expect(page.locator(".studio-edge.is-flowing")).toHaveCount(0);
  await expect(stroke).toHaveCSS("stroke-width", "1.25px");
  await expect(otherStroke).toHaveCSS("opacity", idleOpacity);
  await page.locator('.react-flow__node[data-id="image"] .node-title').click();
  await expect(edge.locator(".studio-edge.is-flowing")).toHaveCount(1);
  await expect(otherEdge.locator(".studio-edge.is-flowing")).toHaveCount(0);
  await expect.poll(async () => (await feedback())?.related).toBe(true);
  await expect.poll(async () => (await feedback())?.comets ?? 0).toBeGreaterThan(0);
  await expect(page.locator("canvas.liuguang-overlay")).toHaveCount(1);
  await expect(stroke).toHaveCSS("stroke", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".studio-edge-dash, .studio-edge mask, .studio-edge filter")).toHaveCount(0);
  await expect(stroke).toHaveCSS("animation-name", "none");
  await expect(stroke).toHaveCSS("stroke-dasharray", "none");
  await expect(stroke).toHaveCSS("vector-effect", "non-scaling-stroke");
  await expect(otherStroke).toHaveCSS("opacity", idleOpacity);
  const initial = (await effects())!.drawCount;
  await expect.poll(async () => (await effects())!.drawCount).toBeGreaterThan(initial);
  const bounds = await page.locator(".react-flow").boundingBox();
  expect((await effects())!.width).toBeCloseTo(bounds!.width, 0);
  expect((await effects())!.height).toBeCloseTo(bounds!.height, 0);
  const head = await page.locator('.react-flow__node[data-id="image"] .node-head').boundingBox();
  await page.mouse.move(head!.x + head!.width / 2, head!.y + head!.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await effects())?.gesture).toBe(true);
  await expect(stroke).toBeVisible();
  await page.mouse.up();
  await expect.poll(async () => (await effects())?.gesture).toBe(false);
  await page.screenshot({ path: testInfo.outputPath("studio-selected-flow.png") });
  await page.locator('.react-flow__node[data-id="story"] .node-title').click();
  await expect(edge.locator(".studio-edge.is-flowing")).toHaveCount(0);
  await expect(otherEdge.locator(".studio-edge.is-flowing")).toHaveCount(1);
  await clickBlankCanvas(page);
  await expect(page.locator(".studio-edge.is-flowing")).toHaveCount(0);
  await edge.locator(".react-flow__edge-interaction").click();
  await expect(edge.locator(".studio-edge.is-flowing")).toHaveCount(1);
  await expect(otherEdge.locator(".studio-edge.is-flowing")).toHaveCount(0);
  await page.getByRole("button", { name: "画布动效", exact: true }).click();
  await expect.poll(async () => (await feedback())?.comets).toBe(0);
  await expect.poll(async () => (await effects())?.motion).toBe(false);
  await expect(stroke).toBeVisible();
  await page.waitForTimeout(100);
  const paused = (await effects())!.drawCount;
  await page.waitForTimeout(250);
  expect((await effects())!.drawCount).toBe(paused);
  await page.getByRole("button", { name: "画布动效", exact: true }).click();
  await expect.poll(async () => (await feedback())?.comets ?? 0).toBeGreaterThan(0);
  await expect.poll(async () => (await effects())!.drawCount).toBeGreaterThan(paused);
  await page.locator('.react-flow__node[data-id="idea"] .node-title').click();
  await expect(page.locator(".studio-edge.is-focused")).toHaveCount(2);
  await expect(page.locator(".studio-edge.is-flowing")).toHaveCount(2);
  const selectedCard = page.locator('.react-flow__node[data-id="idea"] .node-card');
  await expect(selectedCard).toHaveClass(/selected/);
  const selectedDecoration = await selectedCard.evaluate(element => {
    const style = getComputedStyle(element, "::after");
    return { content: style.content, borderStyle: style.borderTopStyle, borderWidth: style.borderTopWidth,
      shadow: style.boxShadow, animation: style.animationName };
  });
  // Selection uses the card's rounded border/halo, with no second rectangular
  // pseudo-element outside it. Pending-import labels have their own selector.
  expect(["none", "normal"]).toContain(selectedDecoration.content);
  expect(selectedDecoration).toMatchObject({ borderStyle: "none", borderWidth: "0px", shadow: "none", animation: "none" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(async () => (await feedback())?.comets).toBe(0);
  await expect.poll(async () => (await effects())?.motion).toBe(false);
  await page.waitForTimeout(100);
  const reduced = (await effects())!.drawCount;
  await page.waitForTimeout(100);
  expect((await effects())!.drawCount).toBe(reduced);
  await page.screenshot({ path: testInfo.outputPath("studio-feathered-detail.png") });
  await page.getByRole("button", { name: "显示连线", exact: true }).click();
  await expect(page.locator(".react-flow__edges")).toHaveCSS("visibility", "hidden");
  await expect.poll(async () => (await effects())?.visibleEdges).toBe(0);
  await clickBlankCanvas(page);
  const saved = await (await request.get(`/api/canvas/${project.id}`)).json();
  expect(saved.graph.edges).toEqual(graph.edges);
});
