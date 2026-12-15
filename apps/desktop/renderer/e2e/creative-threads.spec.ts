import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Run the real, isolated workflow and task routes with the built-in offline adapter.
async function offline(page: Page, mockThreadId?: string) {
  const models = [{ id: "fake-image-v1", name: "离线图片", operations: ["image.generate", "image.edit"],
    inputKinds: ["text", "image"], outputKinds: ["image"] }, { id: "fake-video-v1", name: "离线视频", operations: ["video.generate"],
    inputKinds: ["text","image"], outputKinds: ["video"] }];
  if (mockThreadId) models.push({ ...models[0]!, id: "fake-image-v2", name: "离线图片二" });
  const requests: string[] = [];
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (["https:", "http:"].includes(url.protocol) && url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname === "/api/providers") return route.fulfill({ json: [{ id: "fake-default", provider: "fake", name: "本机离线",
      apiKey:"", apiKeySet:false, config:{usage:"canvas",defaultModel:models[0]!.id,modelCatalogModels:models,modelScanStatus:"live",
      modelScanComplete:true,connector:{auth:{type:"none"},models}} }] });
    if (url.pathname === "/api/providers/fake-default/models") return route.fulfill({ json:models });
    if (url.pathname === "/api/runs" && req.method() === "POST") {
      const body = req.postDataJSON();
      expect(body.canvasId).toMatch(/^creative-thread-/);
      requests.push(body.clientRequestId);
      if (mockThreadId) return route.abort();
    }
    return mockThreadId ? route.fallback() : route.continue();
  });
  await page.setViewportSize({width:1440,height:920});
  await page.emulateMedia({colorScheme:"dark",reducedMotion:"reduce"});
  await page.goto(mockThreadId ? "/create?thread=" + mockThreadId : "/create");
  return requests;
}

async function capture(page:Page,name:string) {
  if (process.env.STUDIO_EVIDENCE_DIR) await page.screenshot({path:join(process.env.STUDIO_EVIDENCE_DIR,name+".png")});
}

test("long prompts fold by rendered height, survive progress refreshes and keep the full text for editing", async ({page}) => {
  const id = "creative-thread-7e02c228-b9ef-4d24-a082-3f65724ea873";
  const summary = { id, title: "提示词阅读", revision: 1, updatedAt: "2026-12-13T10:00:00Z" };
  const text = Array.from({ length: 15 }, (_, i) => "第 " + (i + 1) + " 段\n保留换行与标点。").join("\n\n");
  let refreshes = 0;
  const turn = (prompt: string, runId: string) => ({
    draft: { mode: "image", prompt, connectionId: "fake-default", modelId: "fake-image-v1",
      parameters: {}, files: [], references: [], assets: [] }, outputs: [],
    snapshot: { run: { id: runId, canvasId: id, status: "running", scope: "all", createdAt: summary.updatedAt },
      nodes: [{ id: "task-" + runId, nodeId: "generator", status: "running", outputAssetIds: [],
        request: { model: "fake-image-v1", prompt, submissionPhase: "generating" }, progress: Math.min(refreshes, 99) }] },
  });
  await page.route("**/api/creative/threads*", route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has("watch")) refreshes++;
    return route.fulfill({ json: query.has("id") ? { ...summary, turns: [turn("短提示词", "short"), turn(text, "long")] } : { threads: [summary] } });
  });
  const submissions = await offline(page, id);
  const article = page.locator('[data-creative-turn][data-run-id="long"]');
  const toggle = article.getByRole("button", { name: "展开全文", exact: true });
  await expect(toggle).toBeVisible();
  await expect(page.locator('[data-run-id="short"]').getByRole("button", { name: "展开全文" })).toHaveCount(0);
  const area = article.locator('header [data-long="true"]');
  const height = () => area.evaluate(e => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
  expect(await height()).toBeCloseTo(3);
  await toggle.click();
  const before = refreshes;
  await expect.poll(() => refreshes).toBeGreaterThan(before);
  expect(await height()).toBeGreaterThan(15);
  expect(await area.textContent()).toBe(text);
  await article.getByRole("button", { name: "收起", exact: true }).click();
  await expect(toggle).toBeVisible();
  expect(await height()).toBeCloseTo(3);
  await article.getByRole("button", { name: "重新编辑" }).click();
  await expect(page.getByLabel("创作提示词", { exact: true })).toHaveValue(text);
  expect(submissions).toEqual([]);
});

test("提示词复用只替换原文和有序参考图，保留当前模型、线路与参数，重新编辑仍恢复整轮", async ({ page }) => {
  const id = "creative-thread-489e65ec-0ba2-4c44-af41-5922724a4543";
  const createdAt = "2026-12-13T10:00:00Z";
  const summary = { id, title: "复用输入", revision: 2, updatedAt: createdAt };
  const asset = (key: string, name: string) => ({ id: key, name, kind: "image", mimeType: "image/webp",
    metadata: {}, size: 1024, storageKey: key, createdAt });
  const images = [asset("cinema-lake", "湖面.webp"), asset("cinema-temple", "古寺.webp")];
  const prompt = "图一的湖面，图二的古寺。\n  保留晨雾。";
  const original = { mode: "image", prompt, modelId: "fake-image-v1", connectionId: "old-route",
    parameters: { quality: "high", n: 1 }, files: [], assets: images,
    references: images.map(asset => ({ kind: "asset", key: "asset:" + asset.id, asset })) };
  const current = { ...original, prompt: "只描述天空。", modelId: "fake-image-v2", connectionId: "fake-default",
    parameters: { quality: "low", n: 2 }, references: [], assets: [] };
  const turns = [original, current].map((draft, index) => ({ draft,
    snapshot: { run: { id: "reuse-" + index, canvasId: id, status: "succeeded", scope: "all", createdAt }, nodes: [] },
    outputs: [asset("cinema-wuxia", "成品.webp")] }));
  const saves: unknown[] = [];
  await page.route("**/api/creative/threads*", route => {
    const req = route.request();
    if (req.method() === "POST") {
      saves.push(req.postDataJSON());
      return route.fulfill({ status: 422, json: { error: "离线拦截保存" } });
    }
    return route.fulfill({ json: new URL(req.url()).searchParams.has("id") ? { ...summary, turns } : { threads: [summary] } });
  });
  await page.route("**/api/assets/cinema-*/preview*", async route => {
    const key = new URL(route.request().url()).pathname.split("/")[3];
    await route.fulfill({ body: await readFile(new URL("../public/creative/" + key + ".webp", import.meta.url)), contentType: "image/webp" });
  });
  const runs = await offline(page, id);
  const form = page.getByRole("form", { name: "创作输入区" });
  const model = form.getByRole("button", { name: "选择创作模型" });
  const input = form.getByLabel("创作提示词", { exact: true });
  const refs = form.getByRole("list", { name: "已选参考素材" });
  const history = page.locator("[data-creative-turn]");
  const reuse = history.first().getByRole("button", { name: "提示词复用", exact: true });
  await expect(model).toContainText(current.modelId);
  await input.fill("输入框里的旧内容");
  await reuse.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(prompt);
  await expect(refs.getByRole("listitem")).toHaveCount(2);
  await expect(refs.getByRole("listitem")).toContainText(images.map(image => image.name));
  await expect(model).toContainText(current.modelId);
  await history.first().locator("footer").screenshot({ path: test.info().outputPath("reuse.png") });
  await history.last().getByRole("button", { name: "提示词复用" }).click();
  await expect(input).toHaveValue(current.prompt);
  await expect(refs).toHaveCount(0);
  const mode = form.getByRole("button", { name: "选择创作类型" });
  await mode.click();
  await page.getByRole("button", { name: "视频生成", exact: true }).click();
  await reuse.click();
  await expect(input).toHaveValue(prompt);
  await expect(model).toContainText("fake-video-v1");
  await mode.click();
  await page.getByRole("button", { name: "图片生成", exact: true }).click();
  await expect(model).toContainText(current.modelId);
  expect(saves).toEqual([]);
  await form.getByRole("button", { name: "生成", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("离线拦截保存");
  expect(saves).toMatchObject([{ graph: { nodes: [
    { data: { parts: [{ type: "text", text: prompt }] } },
    { data: { connectionId: current.connectionId, model: current.modelId, parameters: current.parameters } },
    ...images.map(image => ({ data: { assetId: image.id } })),
  ] } }]);
  await history.first().getByRole("button", { name: "重新编辑" }).click();
  await expect(model).toContainText(original.modelId);
  expect(runs).toEqual([]);
});

async function openUncertainHistory(page: Page, newerSuccess = false, paged = false) {
  const id = "creative-thread-63573c3b-3574-456e-96af-75156b497121";
  const createdAt = "2026-12-01T14:00:00Z";
  const later = "2026-12-01T14:02:00Z";
  const summary = { id, title: "离线复现", revision: newerSuccess ? 2 : 1, updatedAt: newerSuccess ? later : createdAt };
  const asset = { id: "cinema-lake", name: "湖面.webp", kind: "image", mimeType: "image/webp", metadata: {},
    size: 1024, storageKey: "cinema-lake", createdAt };
  const draft = { mode: "image", prompt: "湖面泛起涟漪，远山依旧。", connectionId: "fake-default", modelId: "fake-image-v1",
    parameters: { aspect_ratio: "auto", quality: "high", n: 1 }, qualityMode: "highest",
    files: [], assets: [asset], references: [{ kind: "asset", key: "asset:" + asset.id, asset }] };
  const turn = (status: "needs_attention" | "succeeded", date: string) => ({
    draft, snapshot: {
      run: { id: "run-" + status, canvasId: id, status, scope: "all", createdAt: date },
      nodes: [{ id: "node-" + status, nodeId: "generator", status, outputAssetIds: status === "succeeded" ? ["cinema-wuxia"] : [],
        request: { model: draft.modelId, connectionId: draft.connectionId, prompt: draft.prompt, parameters: draft.parameters },
        errorJson: status === "needs_attention" ? { message: "提交结果未知", submissionMayHaveOccurred: true } : null }],
    },
    outputs: status === "succeeded" ? [{ ...asset, id: "cinema-wuxia", name: "结果.webp", storageKey: "cinema-wuxia", createdAt: date }] : [],
  });
  const turns = [turn("needs_attention", createdAt)];
  if (newerSuccess) turns.push(turn("succeeded", later));
  const dialogs: string[] = [];
  const saves: unknown[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  await page.route("**/api/creative/threads*", route => {
    const request = route.request();
    if (request.method() === "POST") {
      saves.push(request.postDataJSON());
      return route.fulfill({ status: 422, json: { error: "离线拦截保存 " + saves.length } });
    }
    const params = new URL(request.url()).searchParams;
    const selected = params.get("id");
    if (paged && selected === id) {
      const visible = turn("needs_attention", later);
      visible.snapshot.run.id = "latest-visible";
      visible.draft = { ...draft, prompt:"只改背景" };
      if (params.has("before")) {
        expect(params.get("before")).toBe("latest-visible");
        return route.fulfill({json:{...summary,turns}});
      }
      if (params.has("limit")) {
        expect(params.get("limit")).toBe("24");
        return route.fulfill({json:{...summary,turns:[visible],before:"latest-visible",hasEarlierAttention:true}});
      }
      return route.fulfill({json:{...summary,turns:[...turns,visible]}});
    }
    return route.fulfill({ json: selected === id ? { ...summary, turns } : { threads: [summary] } });
  });
  await page.route("**/api/assets/cinema-*/preview*", async route => {
    const name = new URL(route.request().url()).pathname.split("/")[3];
    const body = await readFile(new URL("../public/creative/" + name + ".webp", import.meta.url));
    await route.fulfill({ body, contentType: "image/webp" });
  });
  const runs = await offline(page, id);
  const history = page.locator("[data-creative-turn]");
  await expect(history).toHaveCount(turns.length);
  const old = history.first();
  await expect(old.getByRole("button", { name: "重新生成" })).toBeDisabled();
  await old.getByRole("button", { name: "重新编辑" }).click();
  const form = page.getByRole("form", { name: "创作输入区" });
  const input = form.getByLabel("创作提示词", { exact: true });
  const refs = form.getByRole("list", { name: "已选参考素材" });
  const submit = form.getByRole("button", { name: "生成", exact: true });
  const review = page.getByRole("alertdialog", { name: "核对重复生成" });
  await expect(input).toHaveValue(paged ? "只改背景" : draft.prompt);
  await expect(refs).toContainText(asset.name);
  await expect(submit).toBeEnabled();
  async function assertSavedOnce(prompt: string, model: string) {
    await expect(form.getByRole("alert")).toContainText("离线拦截保存 1");
    await expect(review).toHaveCount(0);
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ id, graph: { nodes: expect.arrayContaining([
      expect.objectContaining({ data: expect.objectContaining({ parts: [{ type: "text", text: prompt }] }) }),
      expect.objectContaining({ data: expect.objectContaining({ connectionId: draft.connectionId, model, parameters: draft.parameters }) }),
      expect.objectContaining({ data: expect.objectContaining({ assetId: asset.id }) }),
    ]) } });
    expect(dialogs).toEqual([]);
    expect(runs).toEqual([]);
  }
  return { draft, input, refs, submit, review, saves, dialogs, assertSavedOnce };
}

test("尚未翻到的旧任务也能触发重复提交确认，取消后翻页保留当前输入", async ({page}) => {
  const { input, draft, submit, review, saves } = await openUncertainHistory(page, false, true);
  await input.fill(draft.prompt);
  await submit.click();
  await expect(review).toBeVisible();
  await review.getByRole("button", {name:"取消",exact:true}).click();
  await expect(page.locator("[data-creative-turn]")).toHaveCount(1);
  await page.getByRole("button",{name:"查看更早的生成记录"}).click();
  await expect(page.locator("[data-creative-turn]")).toHaveCount(2);
  await expect(input).toHaveValue(draft.prompt);
  expect(saves).toEqual([]);
});

test("历史提交结果未知时，改提示词后可以直接保存新一轮", async ({ page }) => {
  const fixture = await openUncertainHistory(page);
  const prompt = "把视角移到岸边的芦苇。";
  await fixture.input.fill(prompt);
  await fixture.submit.click();
  await fixture.assertSavedOnce(prompt, fixture.draft.modelId);
});

test("历史提交结果未知时，只切换型号也能直接保存同一提示词", async ({ page }) => {
  const fixture = await openUncertainHistory(page);
  await page.getByRole("button", { name: "选择创作模型" }).click();
  await page.getByRole("searchbox", { name: "筛选创作模型" }).fill("fake-image-v2");
  await page.getByRole("group", { name: "创作模型", exact: true }).getByRole("button", { name: /fake-image-v2/ }).click();
  await fixture.submit.click();
  await fixture.assertSavedOnce(fixture.draft.prompt, "fake-image-v2");
});

test("重复生成使用页内确认，取消保留原稿与素材，确认只保存一次", async ({ page }) => {
  const { draft, input, refs, submit, review, saves, dialogs, assertSavedOnce } = await openUncertainHistory(page);
  await submit.click();
  await expect(review).toBeVisible();
  const cancel = review.getByRole("button", { name: "取消", exact: true });
  const proceed = review.getByRole("button", { name: "仍要生成", exact: true });
  await expect(proceed).toBeVisible();
  await expect(page.locator("form[aria-label='创作输入区'] button[type='submit']")).toHaveText("待确认");
  expect(dialogs).toEqual([]);
  expect(saves).toEqual([]);
  await capture(page, "thread-duplicate-review");
  await cancel.click();
  await expect(review).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(draft.prompt);
  await expect(refs).toContainText(draft.assets[0]!.name);
  await expect(submit).toBeEnabled();
  expect(saves).toEqual([]);
  await submit.click();
  await expect(review).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  await expect(input).toBeFocused();
  expect(saves).toEqual([]);
  await submit.click();
  await expect(review).toBeVisible();
  expect(saves).toEqual([]);
  await proceed.click();
  await assertSavedOnce(draft.prompt, draft.modelId);
});

test("相同设置已有更晚的成功结果时，早先未决记录不再打断生成", async ({ page }) => {
  const fixture = await openUncertainHistory(page, true);
  await fixture.submit.click();
  await fixture.assertSavedOnce(fixture.draft.prompt, fixture.draft.modelId);
});

test("生成在原对话追加，重启后保留原提示词与素材，画布列表独立", async ({page,request})=>{
  const requests = await offline(page);
  const input = page.getByLabel("创作提示词", {exact:true});
  const button = page.getByRole("button",{name:"生成",exact:true});
  const text = "雨后的湖面，远处是青山。\n保持安静的氛围。";
  await input.fill(text);
  const image = await readFile(new URL("../public/creative/cinema-lake.webp", import.meta.url));
  await page.getByLabel("本地参考文件",{exact:true}).setInputFiles({name:"青山.webp",mimeType:"image/webp",buffer:image});
  await expect(page.getByRole("list",{name:"已选参考素材"}).locator("img").first()).toBeVisible();
  await expect(button).toBeEnabled();
  await capture(page,"composer-reference");
  const posted = page.waitForResponse(res=>new URL(res.url()).pathname==="/api/runs" && res.request().method()==="POST");
  await button.click();
  const result=await posted;
  expect(result.ok(),await result.text()).toBe(true);
  const turns = page.locator("[data-creative-turn]");
  await expect(turns).toHaveCount(1);
  await expect(turns.first().getByRole("button",{name:"下载原件"})).toBeVisible({timeout:25000});
  await expect(input).toHaveValue("");
  await expect(page).toHaveURL(/\/create\?thread=creative-thread-/);
  const id = new URL(page.url()).searchParams.get("thread")!;
  const history = await (await request.get("/api/creative/threads?id="+id)).json();
  expect(history.turns[0].draft.prompt).toBe(text);
  expect(history.turns[0].draft.references[0].asset.name).toBe("青山.webp");
  expect(history.turns[0].outputs.length).toBeGreaterThan(0);
  expect((await (await request.get("/api/projects")).json()).projects.map((r:{id:string})=>r.id)).not.toContain(id);
  await turns.first().getByRole("button",{name:"重新编辑"}).click();
  await expect(input).toHaveValue(text);
  await expect(page.getByRole("list",{name:"已选参考素材"})).toContainText("青山.webp");
  await input.fill("再看一眼远处的山");
  await button.click();
  await expect(turns).toHaveCount(2);
  await expect(turns.last().getByRole("button",{name:"下载原件"})).toBeVisible({timeout:25000});
  await page.reload();
  await expect(turns).toHaveCount(2);
  await expect(turns.last()).toContainText("再看一眼远处的山");
  await capture(page,"thread");
  await input.fill("下一轮未发送的草稿");
  await page.getByRole("button",{name:"新建对话",exact:true}).click();
  await expect(input).toHaveValue("");
  await page.getByRole("button",{name:"雨后的湖面，远处是青山。",exact:true}).first().click();
  await expect(input).toHaveValue("下一轮未发送的草稿");
  await expect(turns).toHaveCount(2);
  await turns.last().getByRole("button",{name:"重新生成"}).click();
  await expect(turns).toHaveCount(3);
  await expect(input).toHaveValue("下一轮未发送的草稿");
  await expect(turns.last().getByRole("button",{name:"下载原件"})).toBeVisible({timeout:25000});
  await page.setViewportSize({width:390,height:844});
  await expect(input).toBeInViewport();
  await expect.poll(()=>page.getByRole("main").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await capture(page,"thread-mobile");
  expect(requests).toHaveLength(3);
  expect(new Set(requests).size).toBe(3);
});

test("视频生成的响应丢失只读回原任务，不重复提交",async ({page})=>{
  const requests=await offline(page);
  let posted=0;
  await page.route("**/api/runs",async route=>{
    if (route.request().method()!=="POST") return route.fallback();
    posted++;
    const r=await route.fetch();
    expect(r.ok(),await r.text()).toBe(true);
    return route.abort("failed");
  });
  await page.getByRole("button",{name:"选择创作类型"}).click();
  await page.getByRole("button",{name:"视频生成",exact:true}).click();
  await page.getByLabel("创作提示词",{exact:true}).fill("沿河畔缓缓推进");
  await page.getByRole("button",{name:"生成",exact:true}).click();
  await expect(page.locator("[data-creative-turn]")).toHaveCount(1,{timeout:25000});
  await expect(page.locator("[data-creative-turn]")).toContainText("fake-video-v1");
  await page.reload();
  await expect(page.locator("[data-creative-turn]")).toHaveCount(1);
  await expect(page.getByRole("button",{name:"选择创作类型"})).toContainText("视频生成");
  expect(posted).toBe(1);
  expect(requests).toEqual([]);
});

test("对话的实尺寸图片展示、回填参考和收起侧栏不遮挡输入区",async ({page})=>{
  // Layout-only example. These are the bundled gallery covers, not run outputs.
  const fixtureId="creative-thread-52ca3001-1543-484f-9e2c-089e869fb264";
  const title="山水之间";
  const summary={id:fixtureId,title,revision:2,updatedAt:"2026-12-01T14:00:00Z",coverAssetId:"cinema-lake"};
  const turns=["cinema-wuxia","cinema-lake"].map((id,i)=>({
    draft:{mode:"image",prompt:i===0?"竹林间的白衣剑客，微风吹起衣袖。":"水面如镜，远山隐约，红叶从画面左上方探入。",connectionId:"fake-default",modelId:"fake-image-v1",references:[],files:[],assets:[],parameters:{ratio:"16:9",resolution:"2K"}},
    snapshot:{run:{id,canvasId:fixtureId,status:"succeeded",scope:"all",createdAt:summary.updatedAt},nodes:[]},
    outputs:[{id,name:id+".webp",kind:"image",mimeType:"image/webp",metadata:{},size:1024,storageKey:id,createdAt:summary.updatedAt}],
  }));
  await page.route("**/api/creative/threads*",route=>route.fulfill({json:route.request().url().includes("?")?{...summary,turns}:{threads:[summary]}}));
  await page.route("**/api/assets/cinema-*/preview*",async route=>{
    const id=new URL(route.request().url()).pathname.split("/")[3]!;
    const body=await readFile(new URL("../public/creative/"+id+".webp",import.meta.url));
    await route.fulfill({body,contentType:"image/webp"});
  });
  await page.goto("/create?thread="+fixtureId);
  await page.setViewportSize({width:1440,height:910});
  const last=page.locator("[data-creative-turn]").last();
  const image=last.locator("figure img");
  await expect.poll(()=>image.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThan(200);
  await expect(last.getByRole("button",{name:"重新编辑"})).toBeInViewport();
  await capture(page,"thread-layout");
  const timeline = page.getByRole("region",{name:"生成记录"}).locator(":scope > div").first();
  await timeline.evaluate(el=>{el.scrollTop=0;});
  await expect(last.getByRole("button",{name:"重新编辑"})).not.toBeInViewport();
  await page.setViewportSize({width:1440,height:790});
  await expect.poll(()=>timeline.evaluate(el=>el.scrollTop)).toBe(0);
  await expect(last.getByRole("button",{name:"重新编辑"})).not.toBeInViewport();
  await timeline.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect(last.getByRole("button",{name:"重新编辑"})).toBeInViewport();
  await image.hover();
  await last.getByRole("button",{name:"用作参考"}).click();
  await expect(page.getByRole("list",{name:"已选参考素材"})).toContainText("cinema-lake.webp");
  await page.getByRole("button",{name:"收起侧栏"}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByLabel("创作提示词",{exact:true})).toBeInViewport();
  await expect.poll(()=>page.getByRole("main").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});
