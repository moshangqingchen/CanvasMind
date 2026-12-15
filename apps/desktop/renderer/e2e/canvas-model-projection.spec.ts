import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { AssetView, CanvasDocument } from "../components/types";
import type { ProviderConnectionView } from "../lib/client-api";
import { settledScreenshot } from "./helpers/settled-visual";
import { routeSupplierButton } from "./helpers/route-picker";

const NOW = "2026-11-16T12:00:00Z";
const SUCCESS = "2026-11-14T12:00:00Z";
const PARAMETERS = { quality: "high", size: "1536x1024", n: 2, seed: 371 };
const IDS = { declared: "fixture-declared-full-v1", unknown: "fixture-unknown-full-v2",
  otherOperation: "fixture-other-operation-full-v3", blocked: "fixture-blocked-full-v4",
  notMember: "fixture-public-only-full-v5", old: "fixture-retained-old-full-v0" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
type ScanStatus = "live" | "failed" | "unauthorized" | "empty" | "unscanned";
type Theme = "dark" | "light";
test.use({ viewport: { width: 1600, height: 1000 } });

async function screenshot(page: Page, info: TestInfo, name: string) {
  const folder = process.env.LIUGUANG_ATLAS_DIR ? join(process.env.LIUGUANG_ATLAS_DIR, "S2")
    : process.env.P2_ATLAS_DIR ? join(process.env.P2_ATLAS_DIR, "S2") : info.outputPath("S2");
  await mkdir(folder, { recursive: true });
  await settledScreenshot(page, { path: join(folder, `${name}.png`), fullPage: true }, info, name);
}

/** All API data is synthetic and process-local. No supplier/account/database is used. */
async function fixture(page: Page, options: { theme?: Theme; status?: ScanStatus; retained?: boolean;
  media?: "image" | "video"; imageInput?: boolean; cangyuan?: boolean; inventoryFailure?: boolean } = {}) {
  const { theme = "dark", status = "live", retained = false, media = "image", imageInput = false, cangyuan = false, inventoryFailure = false } = options;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(value => localStorage.setItem("supercanvas:appearance", value), theme);
  const operation = media === "image" ? imageInput ? "image.edit" : "image.generate"
    : imageInput ? "video.image-to-video" : "video.generate";
  const otherOperation = media === "image" ? imageInput ? "image.generate" : "image.edit"
    : imageInput ? "video.generate" : "video.image-to-video";
  const descriptor = (id: string, operations: ModelDescriptor["operations"], metadata: ModelDescriptor["metadata"] = {}): ModelDescriptor => ({
    id, name: id, operations, inputKinds: ["text", "image"], outputKinds: [media],
    metadata: { canvasRunnable: true, catalogMembershipVerified: true, ...metadata },
    parameters: [
      { key: "quality", label: "质量", control: "select", default: "low", options: ["low", "high"].map(value => ({ value, label: value })) },
      { key: "size", label: "尺寸", control: "select", default: "1024x1024", options: ["1024x1024", "1536x1024"].map(value => ({ value, label: value })) },
      { key: "n", label: "数量", control: "number", default: 1, min: 1, max: 4 },
      { key: "seed", label: "种子", control: "number", default: 0 },
    ],
  });
  // Unknown is first in the saved array: the available view must put declared first.
  const models = [descriptor(IDS.unknown, [otherOperation], { operationsSource: "inferred" }),
    descriptor(IDS.declared, [operation]), descriptor(IDS.otherOperation, [otherOperation]),
    descriptor(IDS.blocked, [operation], { canvasRunnable: false, canvasUnavailableReason: "离线夹具：已有接口限制" }),
    descriptor(IDS.notMember, [operation], { catalogMembershipVerified: false })];
  const selectedId = cangyuan ? "gpt-image-2-4k" : IDS.declared;
  if (cangyuan) models[1] = { ...models[1]!, id: selectedId, name: selectedId };
  const connection = (id: string, group: string, items: ModelDescriptor[]): ProviderConnectionView => ({
    id, name: `离线${group}线路`, provider: "rest", apiKey: "", apiKeySet: true, apiKeyUsable: true,
    credentialEpoch: `fixture-${id}`, config: { usage: "canvas", supplierKey: "offline-projection-fixture",
      baseUrl: "https://projection.invalid", modelGroup: group, defaultModel: selectedId,
      ...(cangyuan && id === "projection-primary" ? { preset: "cangyuan-gpt-image-2", supplierKey: "cangyuan", modelGroup: "IMAGE",
        accountKeyGroup: "IMAGE", baseUrl: "https://ai.cangyuansuanli.cn" } : {}),
      modelScanStatus: id === "projection-primary" ? status : "live", modelScanCheckedAt: NOW,
      ...(status === "unscanned" && id === "projection-primary" ? {} : { modelScanLastSuccessAt: SUCCESS }),
      modelScanComplete: true, modelCatalogSource: "saved", modelCatalogModels: items,
      scannedModelIds: items.map(model => model.id), connector: { auth: { type: "none" }, models: items } },
  });
  const primary = connection("projection-primary", "主分组", models);
  const alternate = connection("projection-alternate", "备用分组", [models[1]!]);
  const connections = [primary, alternate];
  const asset: AssetView = { id: "projection-reference", name: "离线引用", kind: "image", mimeType: "image/png",
    size: PNG.byteLength, storageKey: "offline/projection-reference.png", metadata: { width: 1, height: 1 }, createdAt: NOW };
  const graph: CanvasDocument = { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, drawings: [], edges: [], nodes: [
    { id: "source", type: "workflow", position: { x: 430, y: 210 }, style: { width: 420, height: 240 },
      data: { nodeType: media === "image" ? "image-generation" : "video-generation", label: "型号投影",
        provider: "rest", connectionId: primary.id, model: retained ? IDS.old : selectedId,
        qualityMode: "custom", parameters: { ...PARAMETERS },
        parts: [{ type: "text", text: "离线型号投影回归" }, ...(imageInput ? [{ type: "asset" as const, assetId: asset.id, role: "reference" as const }] : [])],
        inputs: [{ id: "prompt", kind: "text", label: "提示词" }, { id: "references", kind: "image[]", label: "参考图", multiple: true }],
        outputs: [{ id: media === "image" ? "images" : "video", kind: media, label: "结果" }] } },
  ] };
  const canvas = { id: `projection-${status}-${media}-${imageInput ? "reference" : "text"}-${retained ? "old" : "current"}-${theme}`,
    title: "离线型号投影", revision: 1, graph };
  const apiReads: string[] = [], writes: string[] = [], forbidden: string[] = [], errors: string[] = [];
  const allRequests: Array<{ at: string; method: string; hostname: string; path: string; query: string }> = [];
  const backgroundPolls: typeof allRequests = [];
  const availabilityReads: typeof allRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const audit = { at: new Date().toISOString(), method: request.method(), hostname: url.hostname, path, query: url.search };
    allRequests.push(audit);
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      forbidden.push(url.hostname); return route.abort();
    }
    if (!path.startsWith("/api/")) return route.continue();
    if (path === `/api/canvas/${canvas.id}` && request.method() === "PUT") {
      writes.push(path); canvas.graph = request.postDataJSON().graph; canvas.revision++;
      return route.fulfill({ json: canvas });
    }
    const availabilityRead = cangyuan && path === "/api/providers/projection-primary/availability" && url.search === "";
    if (request.method() !== "GET" || path.endsWith("/availability") && !availabilityRead || ["refresh", "test", "scan", "sync", "clearUnavailable"].some(key => url.searchParams.has(key))) {
      forbidden.push(`${request.method()} ${path}`); return route.abort();
    }
    // This independently scheduled canvas poll is unrelated to menu actions.
    // Keep its complete audit while excluding only this exact harmless GET
    // from the menu-read counter; every other API read/write remains guarded.
    if (availabilityRead) {
      availabilityReads.push(audit);
      return route.fulfill({ json: { enabled: true, ready: true, source: "live", checkedAt: new Date().toISOString(),
        items: [{ category: "image", name: "gpt-image-2", latestStatus: "available", timeline: null,
          routes: [{ name: "gpt-image-2-4k", latestStatus: "available", timeline: null }] }] } });
    }
    if (request.method() === "GET" && path === "/api/integrations/material-drops" && url.search === "") backgroundPolls.push(audit);
    else apiReads.push(path);
    if (path === `/api/canvas/${canvas.id}`) return route.fulfill({ json: canvas });
    if (path === "/api/projects") return route.fulfill({ json: { projects: [{ id: canvas.id, title: canvas.title,
      nodeCount: 1, createdAt: NOW, updatedAt: NOW }] } });
    if (path === "/api/providers") return route.fulfill({ json: connections });
    const inventory = /^\/api\/providers\/([^/]+)\/models$/u.exec(path);
    if (inventory) {
      if (inventoryFailure && inventory[1] === primary.id)
        return route.fulfill({ status: 503, json: { error: "离线夹具：本次目录读取暂时失败" } });
      const selected = connections.find(item => item.id === inventory[1])!;
      const selectedStatus = String(selected.config.modelScanStatus);
      const denied = ["unauthorized", "empty"].includes(selectedStatus);
      return route.fulfill({ json: denied ? [] : selected.config.modelCatalogModels,
        headers: { "X-Model-Scan-Status": selectedStatus === "failed" ? "stale" : selectedStatus,
          "X-Model-Scan-Source": "isolated-saved-fixture", "X-Model-Scan-Complete": "true",
          "X-Model-Scan-Checked-At": NOW, ...(selectedStatus === "unscanned" ? {} : { "X-Model-Scan-Last-Success-At": SUCCESS }) } });
    }
    if (path === "/api/assets") return route.fulfill({ json: url.searchParams.get("paged") === "1"
      ? { items: imageInput ? [asset] : [], total: imageInput ? 1 : 0, nextCursor: null } : imageInput ? [asset] : [] });
    if (path === `/api/assets/${asset.id}`) return route.fulfill({ json: asset });
    if (path.startsWith(`/api/assets/${asset.id}/`)) return route.fulfill({ body: PNG, contentType: "image/png" });
    if (["/api/runs", "/api/suppliers", "/api/integrations/material-drops"].includes(path)) return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], groups: [], runs: [], drops: [] } });
  });
  const initialInventory = page.waitForResponse(response => new URL(response.url()).pathname === "/api/providers/projection-primary/models");
  await page.goto(`/canvas/${canvas.id}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator('.react-flow__node[data-id="source"]')).toBeVisible();
  const save = page.getByRole("button", { name: "画布自动保存状态", exact: true });
  await expect(save).toContainText("已保存");
  await page.getByRole("button", { name: "打开 型号投影 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "型号投影 模型与参数", exact: true });
  await expect(panel).toBeVisible();
  await (await initialInventory).finished();
  const picker = panel.getByRole("combobox", { name: /^型号投影 模型/u });
  const openMenu = async () => { await picker.click(); await expect(page.getByRole("tablist", { name: "型号目录范围" })).toBeVisible(); };
  const data = () => canvas.graph.nodes.find(node => node.id === "source")!.data;
  return { panel, picker, openMenu, data, save, writes, apiReads, allRequests, backgroundPolls, availabilityReads,
    clean: () => expect({ forbidden, errors }).toEqual({ forbidden: [], errors: [] }) };
}

for (const theme of ["dark", "light"] as const) test(`型号目录可用/全部/搜索和线路展开只读，显式换线路保存一次 ${theme}`, async ({ page }, info) => {
  const f = await fixture(page, { theme });
  const before = structuredClone(f.data());
  const beforeReads = f.apiReads.length, beforeWrites = f.writes.length;
  await f.openMenu();
  await expect(page.getByRole("tab", { name: "可用 2", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText([new RegExp(IDS.declared, "u"), new RegExp(IDS.unknown, "u")]);
  await screenshot(page, info, `07-型号选择器展开-可用-${theme}`);
  await page.getByRole("tab", { name: "全部型号 5", exact: true }).click();
  await expect(page.getByRole("option", { name: IDS.otherOperation, exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("option", { name: IDS.blocked, exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("option", { name: IDS.notMember, exact: true })).toBeVisible();
  await screenshot(page, info, `07-型号选择器展开-全部-${theme}`);
  await page.getByRole("combobox", { name: "搜索模型名称或 ID", exact: true }).fill(IDS.notMember);
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await f.panel.getByRole("button", { name: "型号投影 线路", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "型号投影 候选线路", exact: true })).toBeVisible();
  await screenshot(page, info, `08-换线路展开-${theme}`);
  await info.attach("menu-network-audit", { contentType: "application/json",
    body: Buffer.from(JSON.stringify({ allRequests: f.allRequests, backgroundPolls: f.backgroundPolls }, null, 2), "utf8") });
  expect(f.data()).toEqual(before);
  expect(f.writes.length).toBe(beforeWrites);
  expect(f.apiReads.length).toBe(beforeReads);
  await page.locator('[data-route-id="projection-alternate"] button[data-route-choice]').click();
  await expect.poll(() => f.data().connectionId).toBe("projection-alternate");
  await expect(f.save).toContainText("已保存");
  expect(f.data().model).toBe(IDS.declared);
  // An explicit new route uses its existing default/restoration policy. S2
  // must not change that policy into an implicit cross-route parameter copy.
  expect(f.data().parameters).toMatchObject({ n: 1, seed: 0 });
  expect(f.writes.length).toBe(beforeWrites + 1);
  await f.openMenu();
  await expect(page.getByRole("tab", { name: "可用 1", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: IDS.unknown, exact: true })).toHaveCount(0);
  f.clean();
});

for (const theme of ["dark", "light"] as const) test(`同身份读取失败保留成功成员与旧选择 ${theme}`, async ({ page }, info) => {
  const f = await fixture(page, { theme, status: "failed", retained: true });
  const before = structuredClone(f.data()), beforeWrites = f.writes.length;
  await f.openMenu();
  await expect(page.getByRole("tab", { name: "可用 2", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^目录读取失败，显示的是 /u })).toContainText("11月14日");
  await expect(page.getByRole("status").filter({ hasText: "当前保存的型号不在这次读到的目录里，已按原值保留；选择其他型号后才会更换。" })).toBeVisible();
  await expect(f.picker).toContainText(IDS.old);
  await screenshot(page, info, `07-型号选择器展开-读取失败及旧选择-${theme}`);
  await page.getByRole("tab", { name: "全部型号 5", exact: true }).click();
  await page.keyboard.press("Escape");
  expect(f.data()).toEqual(before); expect(f.writes.length).toBe(beforeWrites);
  await expect(f.picker).toContainText(IDS.old);
  f.clean();
});

for (const theme of ["dark", "light"] as const) test(`鉴权失败默认空且保留选择 ${theme}`, async ({ page }, info) => {
  const f = await fixture(page, { theme, status: "unauthorized" });
  const before = structuredClone(f.data());
  await f.openMenu();
  await expect(page.getByRole("tab", { name: "可用 0", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "本次 Key 读取返回鉴权失败，未使用历史范围。" })).toBeVisible();
  await screenshot(page, info, `07-型号选择器展开-鉴权失败空页-${theme}`);
  await page.getByRole("tab", { name: "全部型号 5", exact: true }).click();
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toHaveAttribute("title", /当前 Key 的目录读取返回鉴权失败，请检查连接。/u);
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("status").filter({ hasText: "本次 Key 读取返回鉴权失败，未使用历史范围。" })).toBeVisible();
  expect(f.data()).toEqual(before);
  f.clean();
});

for (const status of ["empty", "unscanned"] as const) test(`默认空明确表达 ${status}，切页不重写旧选择`, async ({ page }) => {
  const f = await fixture(page, { status, retained: true });
  const before = structuredClone(f.data()), writes = f.writes.length;
  await f.openMenu();
  await expect(page.getByRole("tab", { name: "可用 0", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: status === "empty"
    ? "当前 Key 最近一次成功读取返回 0 个型号。" : "尚无当前 Key 的成功读取范围" })).toBeVisible();
  const reads = f.apiReads.length;
  await page.getByRole("button", { name: "查看全部型号", exact: true }).click();
  await expect(page.getByRole("tab", { name: "全部型号 5", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toHaveAttribute("title", status === "empty"
    ? /当前 Key 最近一次成功目录读取返回 0 个型号。/u : /当前 Key 没有此型号的成功读取记录/u);
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toHaveAttribute("aria-disabled", status === "empty" ? "true" : "false");
  await page.keyboard.press("Escape");
  expect(f.data()).toEqual(before); expect(f.writes.length).toBe(writes); expect(f.apiReads.length).toBe(reads);
  f.clean();
});

test("可用页搜索无结果时可明确查看全部型号，且不读取或更换原型号", async ({ page }) => {
  const f = await fixture(page);
  const before = structuredClone(f.data()), reads = f.apiReads.length, writes = f.writes.length;
  await f.openMenu();
  const search = page.getByRole("combobox", { name: "搜索模型名称或 ID", exact: true });
  await search.fill("fixture-query-no-match");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(0);
  await page.getByRole("button", { name: "查看全部型号", exact: true }).click();
  await expect(page.getByRole("tab", { name: "全部型号 5", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(search).toHaveValue("");
  await expect(page.getByRole("option", { name: IDS.notMember, exact: true })).toBeVisible();
  expect(f.data()).toEqual(before); expect(f.writes.length).toBe(writes); expect(f.apiReads.length).toBe(reads);
  f.clean();
});

for (const media of ["image", "video"] as const) for (const imageInput of [false, true])
  test(`四操作投影 ${media} ${imageInput ? "提示词内嵌参考图" : "无图输入"} 保留unknown并排除另一操作`, async ({ page }) => {
    const f = await fixture(page, { media, imageInput });
    await f.openMenu();
    await expect(page.getByRole("tab", { name: "可用 2", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: IDS.unknown, exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: IDS.otherOperation, exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: IDS.unknown, exact: true }).click();
    await expect.poll(() => f.data().model).toBe(IDS.unknown);
    // Existing explicit model-change semantics reset image count and retain
    // free seed values; video keeps its count. Filtering itself was read-only.
    expect(f.data().parameters).toMatchObject({ seed: 371, n: media === "image" ? 1 : 2 });
    f.clean();
  });

test("沧元激活卡片独立读取状态，菜单搜索切页和展开线路不额外读取，换线路后停止", async ({ page }, info) => {
  await page.clock.install();
  const f = await fixture(page, { cangyuan: true });
  // These are the exact preset/group/model guards used by the former automatic
  // refresh branch and channel-availability UI, with fully mocked local reads.
  await expect(f.picker).toContainText("gpt-image-2-4k");
  await expect(f.panel.locator('[data-tone="available"]').first()).toHaveText("正常");
  expect(f.availabilityReads).toHaveLength(1);
  const reads = f.apiReads.length, writes = f.writes.length, before = structuredClone(f.data());
  await f.openMenu();
  await page.getByRole("tab", { name: /^全部型号 /u }).click();
  await page.getByRole("combobox", { name: "搜索模型名称或 ID", exact: true }).fill("gpt-image-2-4k");
  await expect(page.getByRole("listbox").getByRole("option").filter({ hasText: "ID: gpt-image-2-4k" })).toBeVisible();
  await page.keyboard.press("Escape");
  await f.panel.getByRole("button", { name: "型号投影 线路", exact: true }).click();
  const routes = f.panel.getByRole("dialog", { name: "型号投影 候选线路", exact: true });
  await routeSupplierButton(routes, "offline-projection-fixture").click();
  expect(f.apiReads.length).toBe(reads); expect(f.writes.length).toBe(writes);
  expect(f.data()).toEqual(before);
  expect(f.availabilityReads).toHaveLength(1);
  await page.clock.fastForward(61_000);
  await expect.poll(() => f.availabilityReads.length).toBe(2);
  await page.locator('[data-route-id="projection-alternate"] button[data-route-choice]').click();
  await expect.poll(() => f.data().connectionId).toBe("projection-alternate");
  await page.clock.fastForward(121_000);
  expect(f.availabilityReads).toHaveLength(2);
  await info.attach("independent-availability-reads", { contentType: "application/json",
    body: Buffer.from(JSON.stringify({ allRequests: f.allRequests, availabilityReads: f.availabilityReads }, null, 2), "utf8") });
  f.clean();
});

test("连接仍live而本次只读目录GET503时立即显示旧成功时间并保留范围", async ({ page }) => {
  const f = await fixture(page, { status: "live", inventoryFailure: true });
  const before = structuredClone(f.data()), writes = f.writes.length;
  await f.openMenu();
  await expect(page.getByRole("status").filter({ hasText: /^目录读取失败，显示的是 /u })).toContainText("11月14日");
  await expect(page.getByRole("tab", { name: "可用 2", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: IDS.declared, exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: IDS.unknown, exact: true })).toBeVisible();
  expect(f.data()).toEqual(before); expect(f.writes.length).toBe(writes);
  f.clean();
});
