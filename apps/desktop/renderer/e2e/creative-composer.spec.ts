import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { installNeuralFixture } from "./helpers/neural-fixture";
import { chooseParameterOption, chooseParameterSegment } from "./helpers/parameter-controls";

test("未选必填系列时提示并拦截快捷键，选择后按当前系列和档位报价", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 710 });
  const fixture = await installNeuralFixture(page, { motion: false });
  const id = "gpt-image-2.6-x";
  const origin = "https://vapi.chuangxiangai.asia";
  const connection = fixture.connections[0]!;
  fixture.connections.splice(1);
  connection.config = { ...connection.config, baseUrl: origin, accountKeyGroup: "生图", modelGroup: "生图",
    accountKeyGroupId: "43", defaultModel: id, scannedModelIds: [id], modelCatalogModels: [{
      id, name: id, operations: ["image.generate", "image.edit"], inputKinds: ["text","image"], outputKinds: ["image"],
      pricing: { kind: "per-image", currency: "CNY", billingUnit: "image", confidence: "snapshot",
        sourceUrl: origin + "/model-plaza", checkedAt: "2026-12-10T10:00:00Z",
        tiers: ["flare 2k xhigh", "sunburst 2k xhigh"].map((label, i) => ({ id: label, label, price: i ? 0.82 : 0.37 })) },
    }] };
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  const send = form.getByRole("button", { name: "生成", exact: true });
  await prompt.fill("保留草稿");
  const hint = form.getByRole("button", { name: "请选择模型系列" });
  await expect(hint).toBeVisible();
  await expect(send).toBeDisabled();
  await prompt.press("Control+Enter");
  await prompt.press("Meta+Enter");
  await expect(prompt).toHaveValue("保留草稿");
  await hint.click();
  const panel = page.getByRole("dialog", { name: "模型参数" });
  const series = panel.getByRole("combobox", { name: "模型系列" });
  const quote = panel.getByLabel("当前参数报价", { exact: true });
  await chooseParameterSegment(panel.getByRole("group", { name: "自动与输出分辨率快捷档位" }), "2K");
  await expect(quote).toContainText("请选择模型系列");
  await expect(quote).toContainText(/0\.37.*0\.82/u);
  await panel.getByRole("button", { name: "完成", exact: true }).click();
  await expect(form).toContainText(/0\.37.*0\.82/u);
  await expect(form).not.toContainText("可能产生费用");
  await expect(send).toBeDisabled();
  await hint.click();
  await chooseParameterOption(series, "flare");
  await expect(quote).toContainText("0.37");
  await expect(quote).not.toContainText("0.82");
  await chooseParameterOption(series, "sunburst");
  await expect(quote).toContainText("0.82");
  await panel.getByRole("button", { name: "完成", exact: true }).click();
  await expect(hint).toHaveCount(0);
  await expect(send).toBeEnabled();
  await expect(form).toContainText("0.82");
  await expect(form).not.toContainText("0.37");
  await expect(prompt).toHaveValue("保留草稿");
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("同名供应商的余额按账户显示，切换型号和刷新余额不提交草稿", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 710 });
  const fixture = await installNeuralFixture(page, { motion: false });
  const accounts = fixture.suppliers;
  const name = "同名工作室";
  for (const [index, account] of accounts.entries()) {
    account.name = name;
    account.siteLogin = { configured: true };
    account.state = { version: 1, revision: 3, visibility: "visible", sourceId: "source-" + index, fingerprint: "fixture-" + index, history: [] };
    fixture.connections[index]!.config.supplierName = name;
  }
  let usd = 12.34;
  await page.route(/\/api\/suppliers\/[^/]+\/balance(?:\?.*)?$/u, route => {
    const id = new URL(route.request().url()).pathname.split("/")[3];
    const account = accounts.find(item => item.id === id);
    if (route.request().method() !== "POST" || !account) return route.fallback();
    const checkedAt = new Date().toISOString();
    return route.fulfill({ json: {
      sourceId: account.state!.sourceId, checkedAt, lastSuccessAt: checkedAt, sourceUrl: account.siteUrl,
      status: "live", unitBasis: "declared-currency",
      ...(account === accounts[0] ? { balance: 0, unit: "CNY" } : { balance: usd, unit: "USD" }),
    } });
  });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const draft = form.getByRole("textbox", { name: "创作提示词" });
  await draft.fill("仅检查余额");
  const menu = form.getByRole("button", { name: "选择创作模型" });
  await menu.click();
  const popup = page.getByRole("group", { name: "模型选择", exact: true });
  const suppliers = popup.getByRole("group", { name: "模型供应商" });
  const buttons = suppliers.getByRole("button", { name, exact: true });
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toHaveAccessibleDescription(/0 CNY/u);
  await expect(buttons.last()).toHaveAccessibleDescription(/12\.34 USD/u);
  await buttons.last().click();
  await expect(popup).toContainText("12.34 USD");
  usd = 19.5;
  await popup.getByRole("button", { name: /刷新.*余额/u }).click();
  await expect(popup).toContainText("19.5 USD");
  expect(await popup.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await popup.getByRole("group", { name: "创作模型", exact: true }).getByRole("button").first().click();
  const active = form.getByRole("group", { name: "当前供应商余额" });
  await expect(active).toContainText("19.5 USD");
  await expect(active).not.toContainText(/预计费用|费率参考/u);
  // This fixture only publishes a price label, with no structured total.
  await expect(form).toContainText("费率参考");
  await expect(form).toContainText("¥0.40 / 张");
  await expect(form).not.toContainText("可能产生费用");
  await menu.click();
  await buttons.first().click();
  await popup.getByRole("group", { name: "创作模型", exact: true }).getByRole("button").first().click();
  await expect(active).toContainText("0 CNY");
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(draft).toHaveValue("仅检查余额");
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("后台目录改变时保留草稿和搜索，已撤回的型号不会自动换到同名分组", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { motion: false });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  await prompt.fill("保留这段草稿");
  const button = form.getByRole("button", { name: "选择创作模型" });
  await button.click();
  const filter = page.getByRole("searchbox", { name: "筛选创作模型" });
  await filter.fill("fixture-image");
  const list = page.getByRole("group", { name: "创作模型", exact: true });
  const original = list.getByRole("button", { name: /fixture-image-2\.5-4k/u });
  await expect(original).toHaveCount(2);
  await original.first().click();
  await button.click();
  await filter.fill("fixture-image");
  await expect(original).toHaveCount(2);
  const connection = fixture.connections[0]!;
  const before = structuredClone(connection.config);
  const next = { id: "fixture-image-v3", name: "新增图片", operations: ["image.generate"], inputKinds: ["text"], outputKinds: ["image"] };
  connection.config = { ...before, modelCatalogModels: [next], scannedModelIds: [next.id] };
  const notify = () => page.evaluate(() => window.dispatchEvent(new CustomEvent("supplier-catalog-upgraded")));
  await notify();
  await expect(original).toHaveCount(1);
  await expect(list).toContainText(next.id);
  await expect(filter).toHaveValue("fixture-image");
  await expect(form.getByRole("alert")).toContainText("请重新选择模型");
  await expect(form.getByRole("button", { name: "生成", exact: true })).toBeDisabled();
  await expect(prompt).toHaveValue("保留这段草稿");
  connection.config = before;
  await notify();
  await expect(original).toHaveCount(2);
  await expect(form.getByRole("alert")).toHaveCount(0);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("创作栏的素材搜索和型号搜索不会误提交，退出后焦点回到原按钮", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const fixture = await installNeuralFixture(page, { theme: "light", motion: false });
  const assets = ["风声.wav", "海浪.wav"].map((name, index) => ({
    id: `audio-${index}`, name, kind: "audio", mimeType: "audio/wav", metadata: {},
    size: 1024, storageKey: `audio-${index}`, createdAt: "2026-12-10T10:00:00Z",
  }));
  await page.route("**/api/assets?paged=1*", route => route.request().method() === "GET"
    ? route.fulfill({ json: {
      items: assets.filter(a => a.name.includes(new URL(route.request().url()).searchParams.get("query") ?? "")),
      total: assets.length, nextCursor:null,
    } }) : route.fallback());
  await page.goto("/create");

  const form = page.getByRole("form", { name: "创作输入区" });
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  const draft = "第一行  \n  未提交的创作";
  await prompt.fill(draft);
  const library = form.getByRole("button", { name: "素材", exact: true });
  await library.click();
  const dialog = form.getByRole("group", { name: "素材库" });
  const search = dialog.getByRole("searchbox", { name: "搜索素材" });
  await expect(search).toBeFocused();
  await search.fill("海浪");
  await search.press("Enter");
  await expect(dialog.getByRole("button", { name: "风声.wav" })).toBeHidden();
  await dialog.getByRole("button", { name: "海浪.wav" }).click();
  await page.keyboard.press("Escape");
  await expect(library).toBeFocused();
  await expect(form.getByRole("list", { name: "已选参考素材" })).toContainText("海浪.wav");

  const models = form.getByRole("button", { name: "选择创作模型" });
  await models.click();
  const filter = page.getByRole("searchbox", { name: "筛选创作模型" });
  await filter.fill("fixture-image");
  const options = page.getByRole("group", { name: "创作模型", exact: true });
  await expect(options.getByRole("button")).toHaveCount(2);
  await filter.press("ArrowDown");
  await expect(options.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(models).toBeFocused();
  await expect(prompt).toHaveValue(draft);
  await expect(page).toHaveURL(url => url.pathname === "/create");
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("创作类型与提示词菜单支持键盘切换，选取示例后保留原文和输入焦点", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { theme: "dark", motion: false });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const mode = form.getByRole("button", { name: "选择创作类型" });
  await mode.press("ArrowDown");
  const menu = form.getByRole("group", { name: "创作类型", exact: true });
  await expect(menu.getByRole("button", { name: "图片生成" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(mode).toBeFocused();
  await expect(mode).toContainText("视频生成");
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  await prompt.fill("  第一段  ");
  await form.getByRole("button", { name: "提示词", exact: true }).click();
  const examples = form.getByRole("group", { name: "提示词示例" });
  await examples.getByRole("button").first().click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue(/^  第一段  \n.+/u);
  await expect(examples).toBeHidden();
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("模型配置关闭后，创作栏刷新默认型号并保留提示词", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { connections: [], suppliers: [], motion: false });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  await prompt.fill("未完成的草稿");
  await form.getByRole("button", { name: "选择创作模型" }).click();
  await form.getByRole("button", { name: "模型配置", exact: true }).click();
  const close = page.getByRole("button", { name: "关闭设置" });
  await expect(close).toBeVisible();

  // Mimic the accepted configuration without saving a supplier or running a scan.
  const model = {
    id: "fake-image-refresh", name: "离线测试", operations: ["image.generate"],
    inputKinds: ["text"], outputKinds: ["image"],
  };
  fixture.connections.push({
    id: "offline-creative-model", name: "离线创作", provider: "fake", apiKey: "", apiKeySet: false,
    config: {
      usage: "canvas", defaultModel: model.id, modelCatalogModels: [model],
      modelScanStatus: "live", connector: { auth: { type: "none" }, models: [model] },
    },
  });
  await close.click();
  await expect(form.getByRole("button", { name: "选择创作模型" })).toContainText(model.id);
  await expect(form.getByRole("button", { name: "生成", exact: true })).toBeEnabled();
  await expect(prompt).toHaveValue("未完成的草稿");
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("同名型号收藏只命中所选连接，筛选和切换类型复用当前目录", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { theme: "light", motion: false });
  let reads = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/providers") reads++;
  });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const models = form.getByRole("button", { name: "选择创作模型" });
  await expect(models).toContainText("fixture-image");
  const initial = reads;
  await models.click();
  const filter = form.getByRole("searchbox", { name: "筛选创作模型" });
  await filter.fill("fixture-image");
  const options = form.getByRole("group", { name: "创作模型", exact: true });
  const rows = options.getByRole("button");
  await expect(rows).toHaveCount(2);
  const chosen = await rows.last().innerText();
  await options.getByRole("checkbox").last().check();
  await form.getByRole("button", { name: "仅看收藏" }).click();
  await expect(rows).toHaveCount(1);
  expect(await rows.first().innerText()).toBe(chosen);
  await rows.first().click();
  const mode = form.getByRole("button", { name: "选择创作类型" });
  for (const label of ["视频生成", "图片生成"]) {
    await mode.click();
    await form.getByRole("group", { name: "创作类型" }).getByRole("button", { name: label }).click();
  }
  await models.click();
  await form.getByRole("button", { name: "仅看收藏" }).click();
  await expect(rows).toHaveCount(1);
  await expect(options.getByRole("checkbox")).toBeChecked();
  await expect(rows.first()).toHaveAttribute("aria-pressed", "true");
  // Removing the last favorite unmounts this row immediately.
  await options.getByRole("checkbox").click();
  await expect(rows).toHaveCount(0);
  await form.getByRole("button", { name: "仅看收藏" }).click();
  await filter.fill("fixture-image");
  await expect(options.getByRole("checkbox", {checked:true})).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  expect(reads).toBe(initial);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("本地参考原图可以离线预览和排序，退出时返回当前素材", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { theme: "dark", motion: false });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const buffer = await readFile(new URL("../../assets/icon.png", import.meta.url));
  await form.getByLabel("本地参考文件", { exact: true }).setInputFiles(
    ["首张.png", "次张.png"].map(name => ({ name, mimeType: "image/png", buffer })),
  );
  const list = form.getByRole("list", { name: "已选参考素材" });
  const first = list.getByRole("listitem").first();
  await expect(first).toContainText("首张.png");
  const image = first.locator("img");
  await expect(image).toHaveAttribute("src", /^blob:/u);
  await expect.poll(() => image.evaluate(el => el instanceof HTMLImageElement ? el.naturalWidth : 0)).toBeGreaterThan(0);
  const thumbnail = await image.boundingBox();
  const add = await form.getByRole("button", { name: "添加本地参考素材" }).boundingBox();
  expect(thumbnail!.width).toBeGreaterThanOrEqual(60);
  expect(Math.abs(thumbnail!.y - add!.y)).toBeLessThan(4);
  expect(add!.x).toBeGreaterThan(thumbnail!.x + thumbnail!.width);
  const preview = list.getByRole("button", { name: "预览 次张.png" });
  await preview.press("Alt+ArrowLeft");
  await expect(first).toContainText("次张.png");
  await preview.click();
  const dialog = page.getByRole("dialog", { name: "预览参考素材 次张.png" });
  await expect(dialog.getByRole("img", { name: "次张.png" })).toHaveAttribute("src", /^blob:/u);
  await dialog.getByRole("button", { name: "后移" }).click();
  await page.keyboard.press("Escape");
  await expect(first).toContainText("首张.png");
  await expect(preview).toBeFocused();
  await preview.press("Delete");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(first).toContainText("首张.png");
  await first.getByRole("button", { name: "预览 首张.png" }).click();
  const replacing = page.getByRole("dialog", { name: "预览参考素材 首张.png" });
  const change = replacing.getByLabel("更换为本地文件");
  await change.setInputFiles({ name: "空白.png", mimeType: "image/png", buffer: Buffer.alloc(0) });
  await expect(replacing.getByRole("alert")).toContainText("原素材已保留");
  await change.setInputFiles({ name: "更新.png", mimeType: "image/png", buffer });
  await expect(first.getByRole("button", { name: "预览 更新.png" })).toBeFocused();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("小屏多张参考在左上横向滚动，加号可见，切换生成和画布保留同一份草稿", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const fixture = await installNeuralFixture(page, { theme: "light", motion: false });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  await prompt.fill("一组参考素材");
  const buffer = await readFile(new URL("../../assets/icon.png", import.meta.url));
  await form.getByLabel("本地参考文件", { exact: true }).setInputFiles(
    Array.from({ length: 7 }, (_, index) => ({ name: `图片-${index}.png`, mimeType: "image/png", buffer })),
  );
  const references = form.getByRole("list", { name: "已选参考素材" });
  await expect(references.getByRole("listitem")).toHaveCount(7);
  expect(await references.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(form.getByRole("button", { name: "添加本地参考素材" })).toBeInViewport();
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("tab", { name: "画布", exact: true }).click();
  await expect(form.getByRole("button", { name: "创建画布", exact: true })).toBeEnabled();
  await expect(references.getByRole("listitem")).toHaveCount(7);
  await page.getByRole("tab", { name: "生成", exact: true }).click();
  const send = form.getByRole("button", { name: "生成", exact: true });
  await expect(send).toBeDisabled();
  await expect(form.getByText(/这个型号的目录只声明图片生成/)).toBeVisible();
  await prompt.press("Control+Enter");
  for (const connection of fixture.connections.filter(item => item.provider === "openai")) {
    connection.config = {...connection.config, modelCatalogModels:[
      { id:"fixture-image-2.5-4k", name:"测试图片模型", operations:["image.generate","image.edit"],
        inputKinds:["text","image"], outputKinds:["image"] },
    ]};
  }
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("supplier-catalog-upgraded")));
  await expect(send).toBeEnabled();
  await expect(references.getByRole("listitem")).toHaveCount(7);
  await expect(prompt).toHaveValue("一组参考素材");
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("提交时固定实际连接和型号，等待期间重复快捷键无效，失败保留新编辑", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { motion: false });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const saved: Array<{ connectionId: string; model: string; parameters: Record<string, unknown> }> = [];
  await page.route("**/api/creative/threads", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const { graph } = route.request().postDataJSON();
    saved.push(graph.nodes.find((node: { data: { nodeType: string } }) => node.data.nodeType === "image-generation").data);
    await held;
    // Stop before a run can be submitted. The fixture also rejects all run requests.
    await route.fulfill({ status: 409, json: { error: "模拟保存冲突" } });
  });
  await page.goto("/create");
  const form = page.getByRole("form", { name: "创作输入区" });
  const prompt = form.getByRole("textbox", { name: "创作提示词" });
  const send = form.getByRole("button", { name: "生成", exact: true });
  await prompt.fill("原始提示词");
  try {
    await send.click();
    await expect.poll(() => saved.length).toBe(1);
    expect(fixture.connections.some(connection => connection.id === saved[0]!.connectionId)).toBe(true);
    await expect(form.getByRole("button", { name: "选择创作模型" })).toContainText(saved[0]!.model);
    expect(saved[0]!.parameters).toBeDefined();
    await expect(send).toBeDisabled();
    await prompt.fill("新编辑的草稿");
    await prompt.press("Control+Enter");
  } finally { release(); }
  await expect(send).toBeEnabled();
  await expect(form.getByRole("alert")).toContainText("模拟保存冲突");
  await expect(prompt).toHaveValue("新编辑的草稿");
  expect(saved).toHaveLength(1);
  fixture.assertSafe();
});

test("从资产区加入参考会去重，移除后不会随输入或切换分区自动恢复", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { theme: "light", motion: false });
  const asset = {
    id: "offline-wave", name: "海浪.wav", kind: "audio", mimeType: "audio/wav", size: 1024,
    storageKey: "offline-wave", metadata: {}, createdAt: "2026-12-10T10:00:00Z",
  };
  await page.route("**/api/assets?paged=1*", route => route.request().method() === "GET"
    ? route.fulfill({ json: { items:[asset], total:1, nextCursor:null } }) : route.fallback());
  await page.goto("/create");
  const prompt = page.getByRole("textbox", { name: "创作提示词" });
  const list = page.getByRole("list", { name: "已选参考素材" });
  const attach = async () => {
    await page.getByRole("button", { name: "作品中心", exact: true }).click();
    await page.getByRole("button", { name: "全部素材", exact: true }).click();
    await page.getByRole("button", { name: "用作参考：海浪.wav" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
  };
  await prompt.fill("  保留原文  ");
  await attach();
  await attach();
  await expect(prompt).toHaveValue("  保留原文  ");
  await list.getByRole("button", { name: "移除 海浪.wav" }).click();
  await prompt.press("End");
  await prompt.press("a");
  await page.getByRole("tab", { name: "画布", exact: true }).click();
  await page.getByRole("tab", { name: "生成", exact: true }).click();
  await expect(list).toBeHidden();
  await attach();
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});
