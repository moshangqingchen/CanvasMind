import { expect, test, type Locator, type Page } from "./helpers/canvas-offline-test";
import type { CanvasDocument, CanvasNode } from "../components/types";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

async function dragBy(page: Page, target: Locator, dx: number, dy: number) {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2, y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await page.mouse.up();
}

for (const kind of ["prompt", "image-generation", "video-generation", "asset-input", "generated-result", "preview"] as const) {
  test(`${kind} 节点从标题或图片主体拖动，抓手与选择模式均保存位置`, async ({ page, request }) => {
    let submissions = 0;
    await page.route(/\/api\/runs(?:\/|\?|$)/u, async route => {
      if (route.request().method() === "GET") await route.continue();
      else { submissions++; await route.abort(); }
    });
    const uploaded = await request.post("/api/assets/upload", {
      multipart: { file: { name: "离线拖动图片.png", mimeType: "image/png", buffer: PNG } },
    });
    expect(uploaded.status()).toBe(201);
    const asset = await uploaded.json() as { id: string };
    const node: CanvasNode = {
      id: "drag-target", type: "workflow", position: { x: 420, y: 260 },
      style: { width: 320, height: 220 },
      data: {
        label: `拖动 ${kind}`, nodeType: kind === "generated-result" ? "asset-input" : kind,
        ...(kind === "prompt" ? { parts: [{ type: "text", text: "拖动标题后仍保留内容" }] } : {}),
        ...(["image-generation", "video-generation"].includes(kind) ? { provider: "fake", connectionId: "fake-default", model: kind === "video-generation" ? "fake-video-v1" : "fake-image-v1", parameters: {} } : {}),
        ...(["asset-input", "generated-result", "preview"].includes(kind) ? { assetId: asset.id, assetKind: "image" } : {}),
        ...(kind === "preview" ? { lastOutputAssetIds: [asset.id] } : {}),
        ...(kind === "generated-result" ? { generatedResult: true, generatedStatus: "succeeded" } : {}),
      },
    };
    const graph: CanvasDocument = { schemaVersion: 1, nodes: [node], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };
    const created = await request.post("/api/canvas", { data: { title: `拖动回归 ${crypto.randomUUID()}`, graph } });
    expect(created.ok()).toBeTruthy();
    const { id } = await created.json() as { id: string };
    await page.goto(`/canvas/${id}`);
    const card = page.locator('.react-flow__node[data-id="drag-target"]');
    await expect(card).toBeVisible();
    await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
    // Drag the title text itself, not the empty header padding: a nodrag class
    // on ReadableName used to block this while adjacent whitespace still moved.
    const target = card.locator(kind === "generated-result" ? ".generated-result-viewport" : ["asset-input", "preview"].includes(kind) ? ".node-preview" : ".node-head .readable-name");
    if (["asset-input", "generated-result", "preview"].includes(kind)) {
      await expect(target.locator("img")).toBeVisible();
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt === 1) await page.getByRole("button", { name: "选择节点模式", exact: true }).click();
      const before = await card.boundingBox();
      await dragBy(page, target, 100, 70);
      await expect.poll(async () => (await card.boundingBox())!.x - before!.x).toBeGreaterThan(80);
      await expect.poll(async () => (await card.boundingBox())!.y - before!.y).toBeGreaterThan(50);
      const position = await card.evaluate(element => {
        const transform = new DOMMatrixReadOnly((element as HTMLElement).style.transform);
        return { x: transform.e, y: transform.f };
      });
      await expect.poll(async () => {
        const response = await request.get(`/api/canvas/${id}`);
        return ((await response.json()) as { graph: CanvasDocument }).graph.nodes[0]!.position;
      }).toEqual(position);
      await expect(page.locator(".react-flow__node")).toHaveCount(1);
    }
    expect(submissions).toBe(0);
  });
}
