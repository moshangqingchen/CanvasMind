import { expect, test } from "@playwright/test";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { CanvasDocument } from "../components/types";
import type { ProviderConnectionView } from "../lib/client-api";
import { MODEL_PICKER_PAGE_SIZE } from "../lib/model-picker";

const image: ModelDescriptor = {
  id: "gpt-image-2.5-flare", name: "星图绘影", operations: ["image.generate"],
  inputKinds: ["text"], outputKinds: ["image"], metadata: { canvasRunnable: true },
};
const video: ModelDescriptor = {
  id: "atlas-video-pro", name: "星图动影", operations: ["video.generate"],
  inputKinds: ["text"], outputKinds: ["video"], metadata: { canvasRunnable: true },
};
const seedream: ModelDescriptor = { ...image, id: "seedream_5.5", name: "星图画境" };
const hyphenatedSeedream: ModelDescriptor = { ...image, id: "doubao-seedream-5-5-x", name: "星图画境扩展版" };
const groupImage = (unitAmount: number, currency: string): ModelDescriptor => ({
  ...image, pricing: { kind: "per-image", unitAmount, currency, confidence: "exact", checkedAt: "2026-12-01" },
});

function connection(id: string, supplier: string, group: string, models: ModelDescriptor[]): ProviderConnectionView {
  return {
    id, name: `${supplier} · ${group}`, provider: "rest", apiKey: "", apiKeySet: true, apiKeyUsable: true,
    config: {
      usage: "canvas", baseUrl: "http://127.0.0.1:9", supplierKey: `custom-${supplier}`, supplierName: supplier,
      modelGroup: group, defaultModel: models[0]!.id, modelCatalogModels: models,
      scannedModelIds: models.map(model => model.id), modelScanStatus: "live",
      connector: { restrictModels: true, models, submit: { path: "/unused", method: "POST", bodyMode: "json" }, output: { kind: "image", path: "$.data" } },
    },
  };
}

test("在画布中央只输入 2.5 或 5.5 就能按供应商和分组创建对应模型节点", async ({ page, request }) => {
  expect(process.env.PLAYWRIGHT_BASE_URL, "此测试使用隔离的画布运行时").toBeFalsy();
  const series = Array.from({ length: MODEL_PICKER_PAGE_SIZE + 1 }, (_, index) => ({
    ...image, id: `atlas-series-${String(index + 1).padStart(2, "0")}`,
  }));
  const routes = [
    connection("search-alpha", "星图甲", "标准组", [groupImage(0.15, "CNY"), hyphenatedSeedream, ...series]),
    connection("search-alpha-hq", "星图甲", "高清组", [groupImage(0.27, "USD"), seedream, video]),
    connection("search-beta", "星图乙", "标准组", [video, image, seedream]),
  ];
  const submissions: string[] = [];
  await page.route(/\/api\/providers(?:\?.*)?$/u, route => route.fulfill({ json: routes }));
  await page.route("**/api/providers/*/models*", route => {
    const id = new URL(route.request().url()).pathname.split("/")[3];
    const models = routes.find(connection => connection.id === id)?.config.modelCatalogModels ?? [];
    return route.fulfill({ json: models, headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" } });
  });
  await page.route("**/api/runs**", route => {
    if (route.request().method() === "GET") return route.fallback();
    submissions.push(route.request().url());
    return route.abort();
  });
  const created = await request.post("/api/canvas", { data: {
    title: "模型搜索验收", graph: { schemaVersion: 1, nodes: [], edges: [], viewport: { x: -900, y: 420, zoom: 0.8 } },
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json() as { id: string };
  const savedGraph = async (): Promise<CanvasDocument> => {
    const response = await request.get(`/api/canvas/${id}`);
    expect(response.ok()).toBeTruthy();
    return (await response.json()).graph;
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/canvas/${id}`);
  const trigger = page.getByRole("button", { name: "搜索模型、节点与操作", exact: true });
  const menu = page.locator("[data-canvas-command-menu]");
  const input = menu.getByRole("combobox");
  await trigger.click();
  await expect(input).toBeFocused();
  await input.fill("2.5");
  const options = menu.getByRole("option");
  await expect(options).toHaveCount(3);
  const images = options.filter({ hasText: image.id });
  await expect(images).toHaveCount(3);
  const chosen = images.filter({ hasText: "星图乙" }).filter({ hasText: "标准组" });
  await expect(chosen).toBeVisible();
  const standard = images.filter({ hasText: "星图甲" }).filter({ hasText: "标准组" });
  const highQuality = images.filter({ hasText: "星图甲" }).filter({ hasText: "高清组" });
  const groupQuote = highQuality.getByLabel("模型报价", { exact: true });
  await expect(standard.getByLabel("模型报价", { exact: true })).toHaveText("0.15 CNY / 张");
  await expect(groupQuote).toHaveText("0.27 USD / 张");
  await expect(chosen.getByLabel("模型报价", { exact: true })).toHaveText("—");
  const box = (await menu.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(5);
  expect(Math.abs(box.y + box.height / 2 - 450)).toBeLessThan(5);
  await chosen.click();
  await expect(menu).toBeHidden();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await expect(page.locator(".react-flow__node")).toBeInViewport({ ratio: 0.8 });
  const imageIdentity = { nodeType: "image-generation", provider: "rest", connectionId: "search-beta", model: image.id };
  await expect.poll(async () => (await savedGraph()).nodes.map(node => node.data)).toMatchObject([imageIdentity]);

  await trigger.click();
  await input.fill("5.5");
  await expect(options).toHaveCount(3);
  await expect(options.filter({ hasText: hyphenatedSeedream.id })).toContainText("标准组");
  const seedreamOptions = options.filter({ hasText: seedream.id });
  await expect(seedreamOptions).toHaveCount(2);
  await expect(seedreamOptions.filter({ hasText: "星图乙" }).filter({ hasText: "标准组" })).toBeVisible();
  await seedreamOptions.filter({ hasText: "星图甲" }).filter({ hasText: "高清组" }).click();
  await expect(menu).toBeHidden();
  const seedreamIdentity = { nodeType: "image-generation", provider: "rest", connectionId: "search-alpha-hq", model: seedream.id };
  await expect.poll(async () => (await savedGraph()).nodes.map(node => node.data)).toMatchObject([imageIdentity, seedreamIdentity]);

  await trigger.click();
  await input.fill(image.id.toUpperCase());
  await expect(images).toHaveCount(3);
  await input.fill("星图动影 高清组");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText(video.id);
  await input.press("Enter");
  await expect(menu).toBeHidden();
  const videoIdentity = { nodeType: "video-generation", provider: "rest", connectionId: "search-alpha-hq", model: video.id };
  const expectedNodes = [imageIdentity, seedreamIdentity, videoIdentity];
  await expect.poll(async () => (await savedGraph()).nodes.map(node => node.data)).toMatchObject(expectedNodes);
  await trigger.click();
  await input.fill("atlas-series");
  await expect(options).toHaveCount(MODEL_PICKER_PAGE_SIZE);
  await menu.getByRole("button", { name: "下一页搜索结果" }).click();
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText(series.at(-1)!.id);
  await input.press("Escape");
  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  expect((await savedGraph()).nodes.map(node => node.data)).toMatchObject(expectedNodes);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.getByRole("button", { name: "打开项目菜单", exact: true }).click();
  await page.getByRole("menuitem", { name: /搜索模型、节点与操作/u }).click();
  await expect(input).toBeFocused();
  await input.fill("5.5");
  await expect(seedreamOptions).toHaveCount(2);
  await input.fill("2.5 星图甲");
  await expect(images).toHaveCount(2);
  await expect(groupQuote).toBeInViewport({ ratio: 1 });
  await expect(groupQuote).toHaveText("0.27 USD / 张");
  await expect(highQuality).toHaveAttribute("aria-selected", "false");
  await input.press("ArrowDown");
  await expect(highQuality).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(menu).toBeHidden();
  await expect.poll(async () => (await savedGraph()).nodes.map(node => node.data))
    .toMatchObject([...expectedNodes, { ...imageIdentity, connectionId: "search-alpha-hq" }]);
  expect(submissions).toEqual([]);
});
