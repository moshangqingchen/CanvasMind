import { randomUUID } from "node:crypto";
import { expect, test as base, type APIRequestContext, type Page } from "./helpers/canvas-offline-test";
import { openWorkspaceProject } from "./helpers/workspace-navigation";
import { createPortableProjectPackage } from "../lib/project-transfer";
import type { CanvasDocument, CanvasNode } from "../components/types";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const prompt = (id: string, x: number, label = id): CanvasNode => ({ id, type: "workflow", position: { x, y: 120 }, style: { width: 280, height: 200 },
  data: { label, nodeType: "prompt", parts: [{ type: "text", text: `${label} original text` }], inputs: [], outputs: [{ id: "prompt", kind: "text", label: "Prompt" }] } });
const graph = (nodes: CanvasNode[] = [], edges: CanvasDocument["edges"] = []): CanvasDocument => ({ schemaVersion: 1, nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } });
const saved = async (request: APIRequestContext, id: string): Promise<CanvasDocument> => {
  const response = await request.get(`/api/canvas/${id}`); expect(response.ok()).toBeTruthy(); return (await response.json()).graph;
};
const test = base.extend<{ ownedCanvases: string[] }>({
  ownedCanvases: async ({ context, request }, yieldCanvases) => {
    const ids: string[] = []; let submissions = 0;
    await context.route(/\/api\/runs(?:\?|\/|$)/u, route => {
      if (route.request().method() !== "GET") { submissions++; return route.abort(); }
      return route.fulfill({ json: [] });
    });
    await yieldCanvases(ids);
    expect(submissions).toBe(0);
    for (const page of context.pages()) await page.close();
    for (const id of ids) expect((await request.delete(`/api/projects/${id}`)).ok()).toBeTruthy();
  },
});
async function create(request: APIRequestContext, owned: string[], title: string, value: CanvasDocument) {
  const id = `clipboard-${randomUUID()}`;
  const response = await request.post("/api/canvas", { data: { id, title, graph: value } });
  expect(response.status()).toBe(201); owned.push(id); return id;
}
async function ready(page: Page) {
  await expect(page.locator(".react-flow__pane")).toBeVisible();
  await expect(page.getByRole("button", { name: "返回主界面", exact: true })).toBeEnabled();
}
async function paste(page: Page, payload: Record<string, string>) {
  const prevented = await page.evaluate(payload => {
    const data = new DataTransfer(); for (const [type, value] of Object.entries(payload)) data.setData(type, value);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }); document.body.dispatchEvent(event);
    return event.defaultPrevented;
  }, payload);
  expect(prevented).toBe(true);
}

test("复制的分组和内部连线可跨画布及新窗口粘贴到空白画布", async ({ page, context, request, ownedCanvases }) => {
  const first = prompt("source-one", 120, "Copied first"), second = prompt("source-two", 500, "Copied second");
  first.data.canvasGroupId = second.data.canvasGroupId = "original-group";
  first.data.canvasGroupLabel = second.data.canvasGroupLabel = "Copied group";
  Object.assign(second.data, { provider: "fake", connectionId: "fake-default", model: "chosen-model", parameters: { quality: "custom-choice", size: "3840x2160" },
    inputs: [{ id: "prompt", kind: "text", label: "Prompt" }] });
  const source = await create(request, ownedCanvases, "Clipboard source", graph([first, second], [{ id: "internal", source: first.id, sourceHandle: "prompt", target: second.id, targetHandle: "prompt" }]));
  const destination = await create(request, ownedCanvases, "Clipboard destination", graph());
  const anotherWindow = await create(request, ownedCanvases, "Clipboard other window", graph());
  await page.goto(`/canvas/${source}`); await ready(page);
  await page.locator('.react-flow__node[data-id="source-one"] .node-head').click();
  await page.keyboard.press("ControlOrMeta+A");
  const payload = await page.evaluate(() => {
    window.getSelection()?.removeAllRanges();
    const data = new DataTransfer(), event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data });
    document.body.dispatchEvent(event);
    if (!event.defaultPrevented) throw new Error("Canvas did not copy the selected nodes");
    return Object.fromEntries([...data.types].map(type => [type, data.getData(type)]));
  });
  expect(payload["application/x-super-canvas-nodes"]).not.toBe("1");
  await page.getByRole("button", { name: "返回主界面", exact: true }).click();
  await openWorkspaceProject(page, destination); await ready(page); await paste(page, payload);
  const assertPasted = async (targetPage: Page, id: string) => {
    await expect(targetPage.locator(".react-flow__node")).toHaveCount(2);
    await expect.poll(async () => (await saved(request, id)).nodes.length).toBe(2);
    const result = await saved(request, id), ids = new Set(result.nodes.map(node => node.id));
    expect([...ids]).not.toContain(first.id); expect([...ids]).not.toContain(second.id);
    expect(result.nodes[0]!.data.canvasGroupId).not.toBe("original-group");
    expect(result.nodes[0]!.data.canvasGroupId).toBe(result.nodes[1]!.data.canvasGroupId);
    expect(result.edges).toHaveLength(1); expect(ids.has(result.edges[0]!.source)).toBe(true); expect(ids.has(result.edges[0]!.target)).toBe(true);
    expect(result.nodes.find(node => node.data.label === second.data.label)?.data).toMatchObject({ connectionId: "fake-default", model: "chosen-model", parameters: second.data.parameters, parts: second.data.parts });
  };
  await assertPasted(page, destination);
  const fresh = await context.newPage();
  await fresh.goto(`/canvas/${anotherWindow}`); await ready(fresh);
  // A native clipboard may retain only text/plain, and a fresh page has no module fallback.
  await paste(fresh, { "text/plain": payload["text/plain"]! });
  await assertPasted(fresh, anotherWindow);
});

test("删除无关节点保留独立及继承素材引用，删除来源才清理下游引用", async ({ page, request, ownedCanvases }) => {
  const uploaded = await request.post("/api/assets/upload", { multipart: { file: { name: "independent-reference.png", mimeType: "image/png", buffer: PNG } } });
  expect(uploaded.status()).toBe(201); const asset = await uploaded.json();
  const source = prompt("standalone", 100, "Independent prompt"), target = prompt("inherited", 460, "Inherited prompt"), unrelated = prompt("unrelated", 820, "Unrelated prompt");
  source.data.parts!.push({ type: "asset", assetId: asset.id, role: "reference" });
  target.data.parts!.push({ type: "asset", assetId: asset.id, role: "reference" });
  target.data.inputs = [{ id: "prompt", kind: "text", label: "Prompt" }];
  const id = await create(request, ownedCanvases, "Independent reference deletion", graph([source, target, unrelated], [{ id: "inherit", source: source.id, sourceHandle: "prompt", target: target.id, targetHandle: "prompt" }]));
  await page.goto(`/canvas/${id}`); await ready(page);
  await page.locator('.react-flow__node[data-id="unrelated"] .node-head').click(); await page.keyboard.press("Delete");
  await expect.poll(async () => (await saved(request, id)).nodes.length).toBe(2);
  const afterUnrelated = await saved(request, id);
  expect(afterUnrelated.nodes.find(node => node.id === source.id)?.data.parts).toEqual(source.data.parts);
  expect(afterUnrelated.nodes.find(node => node.id === target.id)?.data.parts).toEqual(target.data.parts);
  await page.locator('.react-flow__node[data-id="standalone"] .node-head').click(); await page.keyboard.press("Delete");
  await expect.poll(async () => (await saved(request, id)).nodes.length).toBe(1);
  expect((await saved(request, id)).nodes[0]?.data.parts).toEqual([{ type: "text", text: "Inherited prompt original text" }]);
  const original = await request.get(`/api/assets/${asset.id}/content`); expect(original.ok()).toBeTruthy(); expect(await original.body()).toEqual(PNG);
});

test("旧prompt字段完整项目包导入后引用新素材ID并保留原始文件", async ({ page, request, ownedCanvases }) => {
  const legacy = prompt("legacy", 150, "Legacy prompt");
  delete legacy.data.parts;
  legacy.data.prompt = [{ type: "text", text: "Legacy reference " }, { type: "asset", assetId: "legacy-original", role: "reference" }];
  const archive = await createPortableProjectPackage({ title: "Legacy package", graph: graph([legacy]), assets: [{ id: "legacy-original", name: "legacy-original.png", kind: "image", mimeType: "image/png", size: PNG.length,
    storageKey: "fixture/legacy-original.png", metadata: {}, createdAt: "2026-11-12T00:00:00.000Z" }], fetchAsset: async () => new Response(PNG) });
  const id = await create(request, ownedCanvases, "Legacy import destination", graph());
  await page.goto(`/canvas/${id}`); await ready(page);
  await page.locator('input[type="file"][accept*=".supercanvas"]').setInputFiles({ name: "legacy.supercanvas", mimeType: "application/zip", buffer: Buffer.from(await archive.arrayBuffer()) });
  const dialog = page.getByRole("dialog", { name: "确认替换当前画布", exact: true });
  await expect(dialog).toContainText("1 个素材已核对");
  await dialog.getByRole("checkbox").uncheck();
  await dialog.getByRole("button", { name: "替换当前画布", exact: true }).click(); await expect(dialog).toBeHidden();
  const imported = await saved(request, id);
  const parts = imported.nodes[0]!.data.prompt as Array<{ type: string; assetId?: string; text?: string }>;
  const assetId = parts.find(part => part.type === "asset")?.assetId;
  expect(assetId).toBeTruthy(); expect(assetId).not.toBe("legacy-original"); expect(parts[0]?.text).toBe("Legacy reference ");
  const original = await request.get(`/api/assets/${assetId}/content`); expect(original.ok()).toBeTruthy(); expect(await original.body()).toEqual(PNG);
});
