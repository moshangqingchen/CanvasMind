import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { CanvasResponse, ProviderConnectionView } from "../lib/client-api";
import { installNeuralFixture } from "./helpers/neural-fixture";
import { image as imageModel, video as videoModel } from "./helpers/param-panel-fixture";
import { chooseParameterOption, chooseParameterSegment, expectParameterValue, openParameterDetails } from "./helpers/parameter-controls";

const swordTitle = "一剑入江湖";
const swordPrompt = "武侠电影近景，白衣女子横剑立于殿中，衣袖随转身扬起。长剑横贯前景，门外的冷光划过脸庞，镜头聚焦她等待对手出招时的眼神。";

function parameterConnection(id: string, group: string, model: ModelDescriptor): ProviderConnectionView {
  return {
    id, name: `创作参数验收 · ${group}`, provider: "fake", apiKey: "", apiKeySet: false,
    config: { usage: "canvas", supplierId: "creative-test", supplierKey: "creative-test", supplierName: "创作参数验收",
      modelGroup: group, defaultModel: model.id, modelCatalogModels: [model], modelScanStatus: "live",
      connector: { auth: { type: "none" }, models: [model] } },
  };
}

async function installParameterCatalog(page: Page, providers: ProviderConnectionView[]) {
  const blocked: string[] = [];
  await page.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    const external = ["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (external || (url.pathname.startsWith("/api/runs") && req.method() === "POST")) {
      blocked.push(url.pathname);
      return route.abort();
    }
    return route.fallback();
  });
  await page.route(/\/api\/providers(?:\?.*)?$/u, route => route.fulfill({ json: providers }));
  for (const provider of providers) {
    await page.route(`**/api/providers/${provider.id}/models*`, route => route.fulfill({
      json: provider.config.modelCatalogModels, headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" },
    }));
  }
  await page.goto("/create");
  return blocked;
}

async function selectParameterGroup(page: Page, group: string, id: string) {
  await page.getByRole("button", { name: "选择创作模型" }).click();
  await page.getByRole("group", { name: "模型供应商" }).getByRole("button", { name: "创作参数验收" }).click();
  await page.getByRole("group", { name: "模型分组" }).getByRole("button", { name: group, exact: true }).click();
  await page.getByRole("group", { name: "创作模型", exact: true }).getByRole("button", { name: new RegExp(id) }).click();
}

async function readCreatedParameters(page: Page, request: APIRequestContext, type: string) {
  await page.getByRole("textbox", { name: "创作提示词" }).fill("离线验收创作参数");
  await page.getByRole("tab", { name: "画布", exact: true }).click();
  const created = page.waitForResponse(res => new URL(res.url()).pathname === "/api/canvas" && res.request().method() === "POST");
  await page.getByRole("button", { name: "创建画布" }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id }: CanvasResponse = await response.json();
  await expect(page).toHaveURL(url => url.pathname === `/canvas/${id}`);
  const saved = await request.get(`/api/canvas/${id}`);
  expect(saved.ok()).toBe(true);
  const { graph }: CanvasResponse = await saved.json();
  return graph.nodes.find(node => node.data.nodeType === type)?.data;
}

test("从工作台进入创作台，在画布页查看现有项目并新建画布", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { motion: false });
  await page.goto("/");
  await page.getByRole("link", { name: "创作台", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/create");
  await page.getByRole("tab", { name: "画布", exact: true }).click();
  await expect(page.getByRole("main").getByRole("link", { name: /秋日品牌视觉/ })).toBeVisible();
  await page.getByRole("button", { name: "创作", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "创作提示词" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "画布", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "画布", exact: true }).click();
  expect(fixture.mutations).toEqual([]);
  await page.getByRole("button", { name: "新建画布", exact: true }).click();
  await expect(page).toHaveURL(/\/canvas\/[^/?#]+$/u);
  expect(fixture.createdTitles).toHaveLength(1);
  fixture.assertSafe();
});

test("窄屏灵感支持分类和搜索，从详情采用提示词", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await installNeuralFixture(page, { motion: false });
  await page.goto("/create");
  const search = page.getByLabel("搜索灵感与提示词", { exact: true });
  const prompt = page.getByRole("textbox", { name: "创作提示词" });
  const cover = page.getByRole("button", { name: `查看灵感：${swordTitle}`, exact: true });
  await page.getByRole("button", { name: "奇幻史诗", exact: true }).click();
  await expect(cover).toBeHidden();
  await page.getByRole("button", { name: "古风武侠", exact: true }).click();
  await search.fill("没有匹配的灵感条目");
  await expect(cover).toBeHidden();
  await search.fill("一剑");
  await cover.click();
  const detail = page.getByRole("dialog", { name: swordTitle, exact: true });
  await expect(detail).toContainText(swordPrompt);
  await detail.getByRole("button", { name: "关闭灵感详情" }).click();
  await expect(detail).toBeHidden();
  await expect(prompt).toHaveValue("");
  await cover.click();
  await detail.getByRole("button", { name: "使用提示词", exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(prompt).toHaveValue(swordPrompt);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("宽屏悬停放大灵感图并显示采用按钮，减少动态效果时可直接采用", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const fixture = await installNeuralFixture(page);
  await page.goto("/create");
  const cover = page.getByRole("button", { name: `查看灵感：${swordTitle}`, exact: true });
  const apply = page.getByRole("button", { name: `使用灵感：${swordTitle}`, exact: true });
  const photo = cover.locator("img");
  await cover.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await expect(apply).toHaveCSS("opacity", "0");
  await expect(photo).toHaveCSS("transition-duration", "0.4s");
  await cover.hover();
  await expect(apply).toHaveCSS("opacity", "1");
  await expect.poll(() => photo.evaluate(image => {
    const transform = getComputedStyle(image).transform;
    return transform === "none" ? 1 : new DOMMatrixReadOnly(transform).a;
  })).toBeCloseTo(1.035, 3);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(photo).toHaveCSS("transition-duration", "0s");
  await page.mouse.move(0, 0);
  await cover.focus();
  await expect(apply).toHaveCSS("opacity", "1");
  await apply.click();
  await expect(page.getByRole("textbox", { name: "创作提示词" })).toHaveValue(swordPrompt);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

for (const [label, nodeType] of [["图片生成", "image-generation"], ["视频生成", "video-generation"]] as const) {
  test(`${label}创建本地工作流，提示词和连线可在画布读回`, async ({ page, request }) => {
    const media = nodeType === "image-generation" ? "image" : "video";
    const model = { id: `fake-${media}-v1`, name: `离线${label}`,
      operations: media === "image" ? ["image.generate", "image.edit"] : ["video.generate"],
      inputKinds: media === "image" ? ["text", "image"] : ["text"], outputKinds: [media] };
    const provider: ProviderConnectionView = {
      id: `creative-offline-${media}`, name: `创作台离线${label}`, provider: "fake", apiKey: "", apiKeySet: false,
      config: { usage: "canvas", defaultModel: model.id, modelCatalogModels: [model], modelScanStatus: "live",
        connector: { auth: { type: "none" }, models: [model] } },
    };
    await page.route(/\/api\/providers(?:\?.*)?$/u, route => route.fulfill({ json: [provider] }));
    await page.route(`**/api/providers/${provider.id}/models*`, route => route.fulfill({
      json: [model], headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" },
    }));
    const submissions: string[] = [];
    await page.route(/\/api\/runs(?:[/?]|$)/u, route => {
      if (route.request().method() === "GET") return route.continue();
      submissions.push(route.request().url());
      return route.abort();
    });
    await page.goto("/create");
    await page.getByRole("button", { name: "选择创作类型" }).click();
    const modes = page.getByRole("group", { name: "创作类型", exact: true });
    await expect(modes.getByRole("button", { name: "Agent 模式" })).toBeDisabled();
    await expect(modes.getByRole("button", { name: "音频生成" })).toBeDisabled();
    await modes.getByRole("button", { name: label, exact: true }).click();
    if (media === "image") {
      const icon = await readFile(new URL("../../assets/icon.png", import.meta.url));
      await page.getByLabel("本地参考文件", { exact: true }).setInputFiles({
        name: "参考原图.png", mimeType: "image/png", buffer: icon,
      });
      await expect(page.getByRole("list", { name: "已选参考素材" })).toContainText("参考原图.png");
      await page.getByRole("button", { name: "选择创作模型" }).click();
      await page.getByRole("searchbox", { name: "筛选创作模型" }).fill(model.id);
      await page.getByRole("group", { name: "创作模型", exact: true }).getByRole("button", { name: /fake-image-v1/ }).click();
    }
    const text = `  ${label}：从远处看雨后的街道。\n让倒影清晰一点。  `;
    await page.getByRole("textbox", { name: "创作提示词" }).fill(text);
    await page.getByRole("tab", { name: "画布", exact: true }).click();
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === "/api/canvas" && res.request().method() === "POST"),
      page.getByRole("button", { name: "创建画布" }).click(),
    ]);
    expect(response.status()).toBe(201);
    const created: CanvasResponse = await response.json();
    const path = `/canvas/${created.id}`;
    await expect(page).toHaveURL(url => url.pathname === path);
    const saved = await request.get(`/api${path}`);
    expect(saved.ok()).toBe(true);
    const { graph }: CanvasResponse = await saved.json();
    const source = graph.nodes.find(n => n.data.nodeType === "prompt");
    const target = graph.nodes.find(n => n.data.nodeType === nodeType);
    expect(source?.data.parts).toEqual([{ type: "text", text }]);
    expect(target?.data).toMatchObject({ connectionId: provider.id, model: model.id });
    expect(graph.edges).toContainEqual(expect.objectContaining({
      source: source!.id, target: target!.id, targetHandle: "prompt",
      sourceHandle: source!.data.outputs?.find(port => port.kind === "text")?.id,
    }));
    if (media === "image") {
      const asset = graph.nodes.find(n => n.data.nodeType === "asset-input");
      expect(asset?.data.assetId).toBeTruthy();
      expect(graph.edges).toContainEqual(expect.objectContaining({
        source: asset!.id, target: target!.id, targetHandle: "references",
      }));
    }
    await expect(page.locator(`.react-flow__node[data-id="${target!.id}"]`)).toBeVisible();
    expect(submissions).toEqual([]);
  });
}

test("视频型号超过旧首屏容量时，仍可从供应商总览选择另一家的指定分组并保存工作流", async ({ page, request }) => {
  const sharedId = "offline-video-shared";
  function connection(id: string, supplier: string, group: string, modelIds: string[], price: string): ProviderConnectionView {
    const models = modelIds.map(modelId => ({
      id: modelId, name: modelId, operations: ["video.generate"], inputKinds: ["text"], outputKinds: ["video"],
      metadata: { priceLabel: price },
    }));
    return {
      id, name: `${supplier} · ${group}`, provider: "fake", apiKey: "", apiKeySet: false,
      config: {
        usage: "canvas", supplierId: supplier, supplierKey: supplier, supplierName: supplier,
        modelGroup: group, defaultModel: modelIds[0], modelCatalogModels: models, modelScanStatus: "live",
        connector: { auth: { type: "none" }, models },
      },
    };
  }
  const largeCatalog = Array.from({ length: 85 }, (_, i) => `offline-video-${i + 1}`);
  const chosen = connection("offline-beta-premium", "乙供应商", "高清组", [sharedId], "¥0.75/秒");
  const catalog = [
    connection("offline-alpha", "甲供应商", "标准组", [...largeCatalog, sharedId], "¥0.12/秒"),
    connection("offline-beta-standard", "乙供应商", "标准组", [sharedId], "¥0.28/秒"),
    chosen,
  ];
  await page.route(/\/api\/providers(?:\?.*)?$/u, route => route.fulfill({ json: catalog }));
  for (const item of catalog) {
    await page.route(`**/api/providers/${item.id}/models*`, route => route.fulfill({
      json: item.config.modelCatalogModels, headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" },
    }));
  }
  const runs: string[] = [];
  await page.route(/\/api\/runs(?:[/?]|$)/u, route => {
    if (route.request().method() === "GET") return route.continue();
    runs.push(route.request().method());
    return route.abort();
  });
  await page.goto("/create");
  await page.getByRole("button", { name: "选择创作类型" }).click();
  await page.getByRole("group", { name: "创作类型" }).getByRole("button", { name: "视频生成", exact: true }).click();
  await page.getByRole("button", { name: "选择创作模型" }).click();
  const suppliers = page.getByRole("group", { name: "模型供应商", exact: true });
  await expect(suppliers.getByRole("button", { name: "甲供应商", exact: true })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "筛选创作模型" });
  const options = page.getByRole("group", { name: "创作模型", exact: true });
  await search.fill(sharedId);
  await expect(options.getByRole("button", { name: new RegExp(sharedId) })).toHaveCount(3);
  await search.fill("");
  await suppliers.getByRole("button", { name: "乙供应商", exact: true }).click();
  const groups = page.getByRole("group", { name: "模型分组", exact: true });
  await expect(groups.getByRole("button", { name: "标准组", exact: true })).toBeVisible();
  await groups.getByRole("button", { name: "高清组", exact: true }).click();
  const option = options.getByRole("button", { name: new RegExp(sharedId) });
  await expect(option).toHaveCount(1);
  await expect(option).toContainText("0.75");
  await option.click();
  await page.getByRole("textbox", { name: "创作提示词" }).fill("离线跨分组选型");
  await page.getByRole("tab", { name: "画布", exact: true }).click();
  const created = page.waitForResponse(res => new URL(res.url()).pathname === "/api/canvas" && res.request().method() === "POST");
  await page.getByRole("button", { name: "创建画布" }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id }: CanvasResponse = await response.json();
  await expect(page).toHaveURL(url => url.pathname === `/canvas/${id}`);
  const saved = await request.get(`/api/canvas/${id}`);
  expect(saved.ok()).toBe(true);
  const { graph }: CanvasResponse = await saved.json();
  expect(graph.nodes.find(node => node.data.nodeType === "video-generation")?.data).toMatchObject({
    connectionId: chosen.id, model: sharedId,
  });
  expect(runs).toEqual([]);
});

test("默认 Seedream 5.5 在创作栏切换原生分辨率和比例，报价与保存参数联动", async ({ page, request }) => {
  const ratios = ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9"];
  const model: ModelDescriptor = {
    id: "seedream_5.5", name: "seedream_5.5", operations: ["image.generate", "image.edit"],
    inputKinds: ["text", "image"], outputKinds: ["image"],
    parameters: [
      { key: "resolution", label: "分辨率", control: "select", valueType: "string", required: true, default: "1080p",
        options: [{ label: "2K", value: "2K" }, { label: "标准", value: "1080p" }] },
      { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", required: true, default: "1:1",
        options: ratios.map(value => ({ label: value, value })) },
    ],
    metadata: { canvasRunnable: true, parameterSource: "dream.image_schema", imageNativeResolutionOptions: true,
      imageNativeRatioOptions: true, imageNativeResolutionParameter: "resolution", qualitySupport: "provider-decided",
      imageOutputDimensions: [
        { resolution: "2K", aspectRatio: "1:1", width: 1440, height: 1440 },
        { resolution: "2K", aspectRatio: "9:16", width: 1440, height: 2560 },
        { resolution: "1080p", aspectRatio: "1:1", width: 1080, height: 1080 },
      ] },
    pricing: { kind: "per-request", currency: "CNY", billingUnit: "request", unitAmount: .08,
      sourceUrl: "https://api.miaowuai.store/v1/dream/model_schema?model=seedream_5.5", checkedAt: "2026-12-10", confidence: "exact",
      tiers: [{ id: "2K", label: "2K", dimension: "resolution", value: "2K", price: .08 },
        { id: "1080p", label: "标准", dimension: "resolution", value: "1080p", price: .06 }] },
  };
  const provider = parameterConnection("creative-seedream-native", "default", model);
  const blocked = await installParameterCatalog(page, [provider]);
  const settings = page.getByRole("button", { name: "模型参数", exact: true });
  await expect(settings).toContainText("1080p");
  await expect(settings).toContainText("1:1");
  await settings.click();
  const panel = page.getByRole("dialog", { name: "模型参数" });
  const tiers = panel.getByRole("group", { name: "自动与输出分辨率快捷档位" });
  const quote = panel.getByLabel("当前参数报价", { exact: true });
  await chooseParameterSegment(tiers, "1080p");
  await expect(quote).toContainText("0.06");
  await chooseParameterSegment(tiers, "2K");
  await expect(quote).toContainText("0.08");
  await chooseParameterOption(panel.getByRole("combobox", { name: "画面比例" }), "9:16");
  await openParameterDetails(panel, "高级设置");
  await openParameterDetails(panel, "查看宽高");
  await expect(panel.getByLabel("图片宽度")).toHaveValue("1440");
  await expect(panel.getByLabel("图片高度")).toHaveValue("2560");
  await panel.getByRole("button", { name: "关闭模型参数" }).click();
  await expect(settings).toContainText("2K");
  await expect(settings).toContainText("9:16");
  const data = await readCreatedParameters(page, request, "image-generation");
  expect(data).toMatchObject({ connectionId: provider.id, model: model.id, parameters: { resolution: "2K", aspect_ratio: "9:16" } });
  expect(blocked).toEqual([]);
});

test("图片的自定义宽高、质量与数量从创作栏传入画布，并按张数计算费用", async ({ page, request }) => {
  const provider = parameterConnection("creative-custom-size", "自定义尺寸组", imageModel);
  const blocked = await installParameterCatalog(page, [provider]);
  await selectParameterGroup(page, "自定义尺寸组", imageModel.id);
  await page.getByRole("button", { name: "模型参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "模型参数" });
  await chooseParameterOption(panel.getByRole("combobox", { name: "质量", exact: true }), "high");
  await openParameterDetails(panel, "高级设置");
  await openParameterDetails(panel, "自定义宽高");
  const width = panel.getByLabel("图片宽度"), height = panel.getByLabel("图片高度");
  await width.fill("3072"); await width.blur();
  await height.fill("2048"); await height.blur();
  const count = panel.getByRole("spinbutton", { name: "数量", exact: true });
  await count.fill("3"); await count.blur();
  await expect(panel.getByLabel("当前参数报价", { exact: true })).toContainText("0.375");
  await panel.getByRole("button", { name: "关闭模型参数" }).click();
  expect(await readCreatedParameters(page, request, "image-generation")).toMatchObject({
    connectionId: provider.id, model: imageModel.id, parameters: { size: "3072x2048", quality: "high", n: 3 },
  });
  expect(blocked).toEqual([]);
});

test("两个分组的同名视频型号分别保留时长与声音，切组时不沿用报价", async ({ page, request }) => {
  const priced = parameterConnection("creative-video-priced", "计价组", videoModel);
  const other = parameterConnection("creative-video-unpriced", "未报价组", { ...videoModel, pricing: undefined });
  const blocked = await installParameterCatalog(page, [priced, other]);
  await page.getByRole("button", { name: "选择创作类型" }).click();
  await page.getByRole("group", { name: "创作类型" }).getByRole("button", { name: "视频生成", exact: true }).click();
  await selectParameterGroup(page, "计价组", videoModel.id);
  const settings = page.getByRole("button", { name: "模型参数", exact: true });
  const panel = page.getByRole("dialog", { name: "模型参数" });
  const duration = panel.getByRole("slider", { name: "视频时长", exact: true });
  const audio = panel.getByRole("switch", { name: "生成声音" });
  const resolution = panel.getByRole("combobox", { name: "输出分辨率", exact: true });
  const quote = panel.getByLabel("当前参数报价", { exact: true });
  const close = panel.getByRole("button", { name: "关闭模型参数" });
  await settings.click();
  await duration.press("End");
  await expect(duration).toHaveValue("15");
  await chooseParameterOption(resolution, "720p");
  await audio.uncheck();
  await expect(quote).toContainText("0.75");
  await close.click();
  await selectParameterGroup(page, "未报价组", videoModel.id);
  await settings.click();
  await expect(duration).not.toHaveValue("15");
  await expect(audio).toBeChecked();
  await expect(quote).not.toContainText(/0\.75|0\.05|USD/u);
  await close.click();
  await selectParameterGroup(page, "计价组", videoModel.id);
  await settings.click();
  await expect(duration).toHaveValue("15");
  await expectParameterValue(resolution, "720p");
  await expect(audio).not.toBeChecked();
  await expect(quote).toContainText("0.75");
  await close.click();
  expect(await readCreatedParameters(page, request, "video-generation")).toMatchObject({
    connectionId: priced.id, model: videoModel.id, parameters: { duration: 15, resolution: "720p", generate_audio: false },
  });
  expect(blocked).toEqual([]);
});
