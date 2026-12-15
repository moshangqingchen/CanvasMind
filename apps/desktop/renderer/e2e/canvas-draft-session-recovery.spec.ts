import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { idleCatalogCheckFixture } from "./helpers/catalog-check-fixture";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import type { CanvasDocument } from "../components/types";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
const journalKey = "super-canvas:node-configuration-journal:v1";
const original = {
  id: "original", type: "workflow", position: { x: 120, y: 160 }, style: { width: 320, height: 200 },
  data: { nodeType: "prompt", label: "原始已保存节点", parts: [{ type: "text", text: "server baseline" }],
    inputs: [], outputs: [{ id: "prompt", kind: "text", label: "提示词" }] },
};

function fixture(image = false) {
  const graph = { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: .8 }, edges: [], drawings: [], nodes: [structuredClone(original)] } as CanvasDocument;
  if (image) Object.assign(graph.nodes[0]!.data, { nodeType: "image-generation", provider: "rest",
    model: "newer-server-model", parameters: { width: 1024, height: 1024 },
    inputs: [{ id: "prompt", kind: "text", label: "提示词" }], outputs: [{ id: "image", kind: "image", label: "图片" }] });
  const canvas = { id: `draft-recovery-${crypto.randomUUID()}`, title: "草稿恢复隔离回归", revision: image ? 7 : 1, graph };
  const state = { rejectSave: false, failedSaves: 0, saves: [] as { expectedRevision: number; graph: CanvasDocument; title?: string }[], external: 0, submissions: 0, errors: [] as string[] };
  const attach = async (context: BrowserContext, origin: string) => {
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname;
      if (url.origin !== origin && !["data:", "blob:", "about:"].includes(url.protocol)) { state.external++; return route.abort(); }
      if (!path.startsWith("/api/")) return route.continue();
      if (path === `/api/canvas/${canvas.id}`) {
        if (request.method() === "PUT") {
          const body = request.postDataJSON() as typeof state.saves[number]; state.saves.push(structuredClone(body));
          if (state.rejectSave) { state.failedSaves++; return route.fulfill({ status: 507, json: { error: "隔离保存失败" } }); }
          if (body.expectedRevision !== canvas.revision) return route.fulfill({ status: 409, json: { error: "画布已更新", code: "CANVAS_REVISION_CONFLICT", currentRevision: canvas.revision } });
          canvas.graph = body.graph; canvas.revision++; canvas.title = body.title ?? canvas.title;
        }
        return route.fulfill({ json: canvas });
      }
      if (path === "/api/projects") return route.fulfill({ json: { projects: [{ id: canvas.id, title: canvas.title, nodeCount: canvas.graph.nodes.length, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" }] } });
      if (path === "/api/assets") return route.fulfill({ json: url.searchParams.get("paged") === "1" ? { items: [], total: 0, nextCursor: null } : [] });
      if (path === "/api/suppliers/catalog-upgrade") return route.fulfill({ json: idleCatalogCheckFixture() });
      if (path === "/api/runs" && request.method() !== "GET") { state.submissions++; return route.abort(); }
      if (["/api/providers", "/api/suppliers", "/api/runs"].includes(path)) return route.fulfill({ json: [] });
      if (path.endsWith("/chat")) return route.fulfill({ json: { messages: [] } });
      return route.fulfill({ json: { groups: [], items: [], runs: [], drops: [] } });
    });
    const observe = (page: Page) => page.on("pageerror", error => state.errors.push(error.message));
    context.pages().forEach(observe);
    context.on("page", observe);
  };
  return { canvas, state, attach };
}

async function stored(page: Page) {
  return page.evaluate(async key => {
    type Entry = { token: string; sessionId?: string; baseRevision?: number; data: { model?: string } };
    const entries = new Map<string, Entry>((JSON.parse(localStorage.getItem(key) ?? "[]") as Entry[]).map(entry => [entry.token, entry]));
    for (let index = 0; index < localStorage.length; index++) {
      const candidate = localStorage.key(index);
      if (!candidate?.startsWith(`${key}:entry:`)) continue;
      const entry = JSON.parse(localStorage.getItem(candidate)!) as Entry;
      entries.set(entry.token, entry);
    }
    return {
    session: sessionStorage.getItem("super-canvas-draft-session"),
    journal: [...entries.values()].filter(entry => localStorage.getItem(`${key}:discarded:${entry.token}`) !== "1"),
    drafts: await new Promise<{ key: string; graph: CanvasDocument; baseRevision: number }[]>((resolve, reject) => {
      const open = indexedDB.open("super-canvas-drafts", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("drafts");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction("drafts", "readonly");
        const results: { key: string; graph: CanvasDocument; baseRevision: number }[] = [];
        const cursor = tx.objectStore("drafts").openCursor();
        cursor.onsuccess = () => { const row = cursor.result; if (!row) return; results.push({ key: String(row.key), ...row.value }); row.continue(); };
        tx.oncomplete = () => { db.close(); resolve(results); };
        tx.onerror = () => reject(tx.error);
      };
    }),
  }; }, journalKey);
}

async function openCanvas(page: Page, origin: string, id: string) {
  await page.goto(`${origin}/canvas/${id}`);
  await expect(page.locator('.react-flow__node[data-id="original"]')).toBeVisible();
}

function clean(f: ReturnType<typeof fixture>) {
  expect(f.state.external).toBe(0); expect(f.state.submissions).toBe(0); expect(f.state.errors).toEqual([]);
}

test("保存失败草稿在原页刷新和同profile关闭重开后均恢复，成功保存后清理", async ({ playwright, baseURL }) => {
  const f = fixture(), origin = new URL(baseURL!).origin;
  const profile = resolve(repository, ".codex-temp/canvas-fix-144", `draft-profile-${crypto.randomUUID()}`);
  let context: BrowserContext | undefined;
  const open = async () => {
    context = await playwright.chromium.launchPersistentContext(profile, { channel: "chrome", headless: true, viewport: { width: 1440, height: 960 }, extraHTTPHeaders: { "x-supercanvas-desktop-token": "supercanvas-isolated-e2e-session" } });
    await f.attach(context, origin);
    const page = context.pages()[0] ?? await context.newPage();
    await openCanvas(page, origin, f.canvas.id); return page;
  };
  try {
    let page = await open(); f.state.rejectSave = true;
    await page.getByRole("button", { name: "新建提示词节点", exact: true }).click();
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    await expect.poll(async () => (await stored(page)).drafts.some(draft => draft.graph.nodes.length === 2)).toBe(true);
    await expect.poll(() => f.state.failedSaves).toBeGreaterThan(0);
    expect(f.canvas.graph.nodes).toHaveLength(1);
    const firstSession = (await stored(page)).session;
    await page.reload(); await expect(page.locator(".react-flow__node")).toHaveCount(2);
    expect((await stored(page)).session).toBe(firstSession);
    await context!.close(); context = undefined;
    page = await open();
    expect((await stored(page)).session).not.toBe(firstSession);
    await expect(page.locator(".react-flow__node")).toHaveCount(2);
    expect(f.canvas.graph.nodes).toHaveLength(1);
    f.state.rejectSave = false;
    await page.reload();
    await expect.poll(() => f.canvas.graph.nodes.length).toBe(2);
    await expect.poll(async () => (await stored(page)).drafts.length).toBe(0);
    clean(f);
  } finally { await context?.close(); }
});

for (const baseRevision of [undefined, 6]) test(`旧参数日志${baseRevision ?? "无版本"}不会覆盖新版本，导出前保留并允许明确放弃`, async ({ context, page, baseURL }, testInfo) => {
  const f = fixture(true), origin = new URL(baseURL!).origin;
  await f.attach(context, origin);
  await context.addInitScript(({ key, canvas, revision }) => {
    if (localStorage.getItem("journal-seeded")) return;
    localStorage.setItem("journal-seeded", "1");
    localStorage.setItem(key, JSON.stringify([{ version: 1, token: "old-local-choice", canvasId: canvas.id, nodeId: "original", savedAt: Date.now(), baseRevision: revision,
      data: { ...canvas.graph.nodes[0]!.data, model: "older-unsaved-model", parameters: { width: 512, height: 512 } } }]));
  }, { key: journalKey, canvas: f.canvas, revision: baseRevision });
  await openCanvas(page, origin, f.canvas.id);
  const dialog = page.getByRole("dialog", { name: "画布已在其他窗口更新" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("无法确认保存版本");
  expect(f.state.saves).toEqual([]);
  expect((await stored(page)).journal).toHaveLength(1);
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "导出当前副本" }).click();
  const download = await downloadPromise;
  const exportedPath = testInfo.outputPath("recovered-local-configuration.canvas.json");
  await download.saveAs(exportedPath);
  const exported = JSON.parse(await readFile(exportedPath, "utf8")) as { graph: CanvasDocument };
  expect(exported.graph.nodes[0]?.data.model).toBe("older-unsaved-model");
  expect(exported.graph.nodes[0]?.data.parameters).toEqual({ width: 512, height: 512 });
  await page.reload(); await expect(dialog).toBeVisible();
  expect(f.state.saves).toEqual([]);
  expect(f.canvas.graph.nodes[0]?.data.model).toBe("newer-server-model");
  await dialog.getByRole("button", { name: "放弃本地改动并载入" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.react-flow__node[data-id="original"]')).toBeVisible();
  expect((await stored(page)).journal).toEqual([]);
  expect(f.canvas.graph.nodes[0]?.data.model).toBe("newer-server-model");
  clean(f);
});

test("无版本日志与服务器配置完全相同可安全清理，不反复弹冲突", async ({ context, page, baseURL }) => {
  const f = fixture(true), origin = new URL(baseURL!).origin;
  await f.attach(context, origin);
  await context.addInitScript(({ key, canvas }) => {
    if (localStorage.getItem("journal-seeded")) return;
    localStorage.setItem("journal-seeded", "1");
    localStorage.setItem(key, JSON.stringify([{ version: 1, token: "already-saved", canvasId: canvas.id, nodeId: "original", savedAt: Date.now(), data: canvas.graph.nodes[0]!.data }]));
  }, { key: journalKey, canvas: f.canvas });
  await openCanvas(page, origin, f.canvas.id);
  await expect.poll(async () => (await stored(page)).journal.length).toBe(0);
  await expect(page.getByRole("dialog", { name: "画布已在其他窗口更新" })).toHaveCount(0);
  await page.reload(); await expect(page.locator('.react-flow__node[data-id="original"]')).toBeVisible();
  await expect(page.getByRole("dialog", { name: "画布已在其他窗口更新" })).toHaveCount(0);
  expect(f.canvas.graph.nodes[0]?.data.model).toBe("newer-server-model"); clean(f);
});

test("第二窗口不抢活跃会话草稿，关闭原窗口后才找回", async ({ context, page, baseURL }) => {
  const f = fixture(), origin = new URL(baseURL!).origin;
  f.state.rejectSave = true; await f.attach(context, origin);
  await openCanvas(page, origin, f.canvas.id);
  await page.getByRole("button", { name: "新建提示词节点", exact: true }).click();
  await expect.poll(async () => (await stored(page)).drafts.some(draft => draft.graph.nodes.length === 2)).toBe(true);
  const first = (await stored(page)).session;
  const second = await context.newPage();
  await openCanvas(second, origin, f.canvas.id);
  await expect(second.locator(".react-flow__node")).toHaveCount(1);
  expect((await stored(second)).drafts.some(draft => draft.key.startsWith(`${first}:`) && draft.graph.nodes.length === 2)).toBe(true);
  await page.close(); await second.close();
  const reopened = await context.newPage(); await openCanvas(reopened, origin, f.canvas.id);
  await expect(reopened.locator(".react-flow__node")).toHaveCount(2);
  clean(f);
});

test("多个关闭会话的不同草稿不能自动挑一个覆盖服务器，其他副本保留", async ({ context, page, baseURL }) => {
  const f = fixture(), origin = new URL(baseURL!).origin;
  await f.attach(context, origin);
  await page.goto(origin);
  await page.evaluate(async canvas => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("super-canvas-drafts", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("drafts");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction("drafts", "readwrite"), store = tx.objectStore("drafts");
        for (const [owner, index] of [["closed-a", 1], ["closed-b", 2]] as const) {
          const graph = structuredClone(canvas.graph); graph.nodes.push({ ...structuredClone(graph.nodes[0]!), id: `unsaved-${owner}` });
          store.put({ canvasId: canvas.id, title: canvas.title, graph, baseRevision: canvas.revision, version: Date.now() + index }, `${owner}:${canvas.id}`);
        }
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
    });
  }, f.canvas);
  await openCanvas(page, origin, f.canvas.id);
  await expect(page.getByRole("dialog", { name: "画布已在其他窗口更新" })).toBeVisible();
  expect(f.state.saves).toEqual([]);
  const snapshots = await stored(page);
  expect(snapshots.drafts).toHaveLength(2);
  expect(snapshots.drafts.some(draft => draft.key.startsWith("closed-a:"))).toBe(true);
  expect(f.canvas.graph.nodes).toHaveLength(1); clean(f);
});
