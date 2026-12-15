import { test, expect, type Page } from "@playwright/test";
import { join } from "node:path";
import { readFile } from "node:fs/promises";

// This fixture never calls a generator. Both the original files and previews use bundled sample art.
async function results(page: Page) {
  const id = "creative-thread-63573c3b-3574-456e-96af-75156b497121";
  const createdAt = "2026-12-01T14:00:00Z";
  const summary = { id, title: "风景提案", revision: 4, updatedAt: createdAt };
  const models = [
    { id: "fake-image-v1", name: "离线图片", pricing: { kind:"per-request", currency:"CNY", billingUnit:"request", unitAmount:0.25 }, operations: ["image.generate","image.edit"], inputKinds: ["text","image"], outputKinds: ["image"] },
    { id: "fake-video-v1", name: "离线视频", operations: ["video.generate","video.image-to-video"], inputKinds: ["text","image"], outputKinds: ["video"] },
  ];
  const turns = [1,2,3,4].map(index => {
    const assetId = "scene-" + index;
    const asset = { id: assetId, name: "提案" + index + ".webp", kind: "image", mimeType: "image/webp",
      metadata: {}, size: 1024, storageKey: assetId, createdAt };
    const draft = { mode: "image", prompt: "调整画面 " + index, connectionId: "fake-default", modelId: "fake-image-v1",
      parameters: { n: 1, size: "2048x1024" }, qualityMode: "custom", files: [], assets: [], references: [] };
    return { draft, outputs: [asset], snapshot: {
      run: { id: "run-" + index, canvasId: id, status: "succeeded", scope: "all", createdAt },
      nodes: [{ id: "job-" + index, nodeId: "gen", status: "succeeded", outputAssetIds: [assetId],
        request: { provider: "fake", model: draft.modelId, connectionId: draft.connectionId, prompt: draft.prompt, parameters: draft.parameters } }],
    } };
  });
  const writes: string[] = [];
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) return route.abort();
    if (request.method() !== "GET") {
      writes.push(url.pathname);
      if (url.pathname === "/api/canvas/target" && request.method() === "PUT") {
        expect(request.postDataJSON()).toMatchObject({ expectedRevision: 6, title: "秋日项目" });
        return route.fulfill({ status: 409, json: { error: "画布已在其他位置更新", code: "CANVAS_REVISION_CONFLICT", currentRevision: 7 } });
      }
      if (url.pathname === "/api/canvas" && request.method() === "POST") {
        expect(request.postDataJSON().graph.nodes).toEqual(expect.arrayContaining([
          expect.objectContaining({ data: expect.objectContaining({ generatedFromRunId: "run-4", assetId: "scene-4" }) }),
        ]));
        return route.fulfill({ status: 422, json: { error: "已检查新画布内容" } });
      }
      return route.fulfill({ status: 400, json: { error: "离线拦截" } });
    }
    if (url.pathname === "/api/providers") return route.fulfill({ json: [{ id: "fake-default", provider: "fake", name: "本机离线",
      apiKeySet: false, config: { usage: "canvas", defaultModel: "fake-image-v1", modelCatalogModels: models, modelScanStatus: "live",
        modelScanComplete: true, connector: { auth: { type: "none" }, models } } }] });
    if (url.pathname === "/api/creative/threads") return route.fulfill({ json: url.searchParams.get("id") === id ? { ...summary, turns } : { threads: [summary] } });
    if (url.pathname === "/api/projects") return route.fulfill({ json: { projects: [{id: "target", title: "秋日项目", createdAt, updatedAt: createdAt}] } });
    if (url.pathname === "/api/canvas/target") return route.fulfill({ json: { id: "target", title: "秋日项目", revision: 6,
      graph: { schemaVersion: 1, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } } } });
    if (url.pathname === "/api/assets") return route.fulfill({ json: { items: turns.flatMap(turn => turn.outputs), total: 4, nextCursor: null } });
    if (url.pathname.startsWith("/api/assets/scene-")) {
      const index = Number(url.pathname.match(/scene-([1-4])/u)?.[1]);
      const name = ["cinema-temple", "cinema-fantasy", "cinema-wuxia", "cinema-lake"][index-1];
      return route.fulfill({ contentType: "image/webp", body: await readFile(new URL("../public/creative/" + name + ".webp", import.meta.url)) });
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: [] });
    return route.continue();
  });
  await page.setViewportSize({width: 1440, height: 920});
  await page.goto("/create?thread=" + id);
  await expect(page.locator("[data-creative-turn]")).toHaveCount(4);
  return { last: page.locator("[data-creative-turn]").last(), writes };
}

test("沉浸、四图比稿和图转视频复用已生成结果，不发网络生成请求", async ({ page }) => {
  const { last, writes } = await results(page);
  if (process.env.STUDIO_EVIDENCE_DIR) {
    await last.locator("figure img").first().evaluate(image => (image as HTMLImageElement).decode());
    await page.screenshot({path: join(process.env.STUDIO_EVIDENCE_DIR, "creative-results.png")});
  }
  await page.getByRole("button", {name: "对比版本", exact: true}).click();
  const gallery = page.getByRole("dialog", { name: "对比版本" });
  await expect(gallery.locator("figure")).toHaveCount(2);
  for (const version of [1,2]) await gallery.getByRole("button", { name: new RegExp("^版本 " + version) }).click();
  await expect(gallery.locator("figure")).toHaveCount(4);
  await gallery.getByRole("button", { name: "放大", exact: true }).click();
  await expect.poll(() => gallery.locator("figure img").evaluateAll(images => images.filter(el => (el as HTMLImageElement).style.transform.includes("scale(1.25)")).length)).toBe(4);
  if (process.env.STUDIO_EVIDENCE_DIR) await page.screenshot({ path: join(process.env.STUDIO_EVIDENCE_DIR, "creative-compare-four.png") });
  await gallery.getByRole("button", {name: "沉浸"}).click();
  await expect(page.getByRole("dialog", { name: "沉浸查看" }).locator("figure")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await last.getByRole("button", { name: "更多操作" }).click();
  await last.getByRole("button", { name: "从图片继续制作视频" }).click();
  await expect(page.getByRole("button", { name: "选择创作类型" })).toContainText("视频");
  await expect(page.getByRole("list", { name: "已选参考素材" })).toContainText("提案4.webp");
  expect(writes).toEqual([]);
});

test("转为画布只写入工作流，加入已有画布遇到版本冲突保留双方内容", async ({ page }) => {
  const { last, writes } = await results(page);
  await last.getByRole("button", { name: "转为画布" }).click();
  const create = page.getByRole("dialog", { name: "转为画布" });
  await create.getByRole("button", { name: "创建并打开" }).click();
  await expect(create.getByRole("alert")).toHaveText("已检查新画布内容");
  await create.getByRole("button", { name: "取消" }).click();
  await last.getByRole("button", { name: "更多操作" }).click();
  await last.getByRole("button", { name: "加入已有画布" }).click();
  const dialog = page.getByRole("dialog", { name: "加入已有画布" });
  await dialog.getByRole("combobox").selectOption("target");
  await dialog.getByRole("button", { name: "加入并打开" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("画布已在其他位置更新");
  expect(writes).toEqual(["/api/canvas", "/api/canvas/target"]);
});

test("使用相同参数保留当前文字，模板刷新后能在仅保存模式读取原设置",async({page})=>{
  const {last, writes} = await results(page);
  const field = page.getByRole("textbox",{name:"创作提示词"});
  await expect(last.getByRole("button", {name:"重新生成"})).toContainText("0.25");
  await field.fill("保留这段用户输入");
  await last.getByRole("button",{name:"更多操作"}).click();
  await last.getByRole("button",{name:"使用相同参数"}).click();
  await expect(field).toHaveValue("保留这段用户输入");
  await last.getByRole("button",{name:"保存为模板"}).click();
  await expect(page.getByText(/已保存到「模板与技能」/)).toBeVisible();
  await page.reload();
  await page.getByRole("button",{name:"画布",exact:true}).click();
  await page.getByRole("button",{name:"模板与技能",exact:true}).click();
  await page.getByRole("button",{name:/风景提案.*使用模板/}).click();
  await expect(field).toHaveValue("调整画面 4");
  await expect(page.getByRole("button",{name:"创建画布",exact:true})).toBeVisible();
  expect(writes).toEqual([]);
});
