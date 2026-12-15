import { expect, test, type APIRequestContext, type Page } from "./helpers/canvas-offline-test";
import type { AssetView, CanvasDocument } from "../components/types";

const sample = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

async function emptyCanvas(page: Page, request: APIRequestContext, title = `素材检索 ${crypto.randomUUID()}`) {
  const response = await request.post("/api/projects", { data: { title } });
  expect(response.ok()).toBeTruthy();
  const { project } = await response.json();
  const submissions: string[] = [];
  await page.route("**/api/runs", route => {
    if (route.request().method() !== "POST") return route.continue();
    submissions.push(route.request().url());
    return route.abort();
  });
  await page.goto(`/canvas/${project.id}`);
  const start = page.getByRole("region", { name: "开始创作" });
  await expect(start).toBeVisible();
  return { start, submissions, graph: async (): Promise<CanvasDocument> => (await (await request.get(`/api/canvas/${project.id}`)).json()).graph };
}

test("空画布可直接批量导入素材，撤销后可在画布中央绘制", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 430, height: 760 });
  const { start, submissions, graph } = await emptyCanvas(page, request, "分镜工作台");
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 760 });
    const title = page.getByRole("button", { name: "重命名当前画布" });
    await title.click({ trial: true });
    expect(await title.evaluate(element => {
      const box = element.getBoundingClientRect();
      return [.2, .5, .8].every(x => element.contains(document.elementFromPoint(box.x + box.width * x, box.y + box.height / 2)));
    })).toBe(true);
  }
  for (const label of ["图片节点", "视频节点", "提示词", "导入素材"]) {
    const action = start.getByRole("button", { name: label, exact: true });
    await action.click({ trial: true });
  }
  await expect(page.locator(".toast-error")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("start-narrow.png") });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: info.outputPath("start-desktop.png") });
  const arrangement = page.getByRole("button", { name: "排列顺序", exact: true });
  await arrangement.press("ArrowDown");
  await expect(page.getByRole("menu", { name: "排列顺序", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("start-menu-desktop.png") });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 430, height: 760 });
  const chooser = page.waitForEvent("filechooser");
  await start.getByRole("button", { name: "导入素材" }).press("Enter");
  await (await chooser).setFiles(["分镜 A.png", "分镜 B.png"].map(name => ({ name, mimeType: "image/png", buffer: sample })));
  await expect(start).toBeHidden();
  await expect.poll(async () => (await graph()).nodes.filter(node => node.data.assetId).length).toBe(2);
  await page.setViewportSize({ width: 1280, height: 800 });
  const actions = page.locator('[data-canvas-island="actions"]');
  await actions.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(start).toBeVisible();
  await page.getByRole("button", { name: "画笔模式", exact: true }).click();
  await expect(start).toBeHidden();
  await page.mouse.move(600, 390);
  await page.mouse.down();
  await page.mouse.move(680, 450, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".canvas-drawing-stroke")).toHaveCount(1);
  await page.getByRole("button", { name: "抓手模式", exact: true }).click();
  await expect(start).toBeHidden();
  await expect.poll(async () => (await graph()).drawings?.length).toBe(1);
  await page.reload();
  await expect(page.locator(".canvas-drawing-stroke")).toHaveCount(1);
  await expect(start).toBeHidden();
  expect(submissions).toEqual([]);
});

test("素材库按完整目录检索、翻页并放到画布，清空检索恢复已有素材", async ({ page, request }, info) => {
  const upload = await request.post("/api/assets/upload", { multipart: { file: { name: "镜头-图板.png", mimeType: "image/png", buffer: sample } } });
  expect(upload.ok()).toBeTruthy();
  const asset: AssetView = await upload.json();
  const { submissions, graph } = await emptyCanvas(page, request);
  const queries: string[] = [];
  await page.route("**/api/assets?**", route => {
    const params = new URL(route.request().url()).searchParams;
    if (!params.has("query")) return route.fallback();
    const query = params.get("query");
    if (query !== "镜头") return route.fulfill({ json: { items: [], total: 0, nextCursor: null } });
    const cursor = params.get("cursor") ?? "";
    queries.push(cursor);
    return route.fulfill({ json: cursor
      ? { items: [asset], total: 2, nextCursor: null }
      : { items: [{ ...asset, name: "镜头-预演.png", id: "prior-page", kind: "video" }], total: 2, nextCursor: "page-two" } });
  });
  await page.getByRole("button", { name: "打开节点与素材库" }).click();
  const library = page.getByRole("complementary", { name: "节点与素材库" });
  await expect(library.locator(".node-menu")).toBeHidden();
  const search = library.getByRole("searchbox", { name: "搜索素材" });
  await search.fill("不存在");
  await expect(library.getByText("没有找到匹配素材")).toBeVisible();
  await search.fill("");
  await expect(library.getByText("镜头-图板.png", { exact: true })).toBeVisible();
  await search.fill("镜头");
  await expect(library.getByText("镜头-图板.png", { exact: true })).toHaveCount(0);
  await library.getByRole("button", { name: "加载更多素材" }).click();
  await expect(library.getByText("镜头-图板.png", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("library-search.png") });
  await library.getByRole("button", { name: /镜头-图板/ }).press("Enter");
  await expect(library).toBeHidden();
  await expect.poll(async () => (await graph()).nodes.map(node => node.data.assetId)).toEqual([asset.id]);
  expect(queries).toEqual(["", "page-two"]);
  expect(submissions).toEqual([]);
});
