import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { AssetView } from "../components/types";

const projectId = "isolated-asset-pagination";
const freshName = "分页当前版本";
const oldName = "跨页早期版本";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

/** All API state belongs to this browser fixture; no real account, DB or run. */
async function openFixture(page: Page) {
  const png = await readFile(new URL("../../assets/icon.png", import.meta.url));
  const assets: AssetView[] = Array.from({ length: 106 }, (_, index) => ({
    id: `paged-${String(index).padStart(3, "0")}`,
    name: index === 0 ? freshName : index === 104 ? oldName : index === 105 ? "画布早期参考图" : `分页素材 ${String(index).padStart(3, "0")}`,
    kind: "image", mimeType: "image/png", storageKey: `isolated/${index}.png`, size: png.length,
    createdAt: new Date(Date.UTC(2026, 9, 27, 0, 0, 106 - index)).toISOString(),
    metadata: { runId: `offline-run-${index}`, width: 512, height: 512 },
  }));
  const first = assets[0]!, old = assets[104]!, reference = assets[105]!;
  const results = assets.map(asset => ({ assetId: asset.id, canvasId: projectId,
    runId: String(asset.metadata.runId), nodeId: asset === first || asset === old ? "version-family" : asset.id,
    label: asset.name, instruction: "隔离分页验收", requirements: "" }));
  const canvas = { id: projectId, title: "分页隔离画布", revision: 1,
    graph: { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [] as unknown[],
      nodes: [{ id: "old-reference", type: "workflow", position: { x: 120, y: 120 },
        data: { nodeType: "asset-input", label: "跨页画布引用", assetId: reference.id, assetKind: "image",
          outputs: [{ id: "asset", kind: "image", label: "图片" }] } }] as unknown[] } };
  const requests: { query: URLSearchParams; ids: string[] }[] = [];
  const deleted = new Set<string>();
  const forbidden: string[] = [];
  const errors: string[] = [];
  const heldSearch = deferred();
  let holdSearch = false, staleAfterReview = false, staleResponses = 0;
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => { localStorage.clear(); });
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (path === "/api/assets") {
      const params = method === "POST"
        ? new URLSearchParams(Object.entries(request.postDataJSON() as Record<string, string>)) : url.searchParams;
      const ids = params.has("ids") ? params.get("ids")!.split(",").filter(Boolean) : undefined;
      let selected = assets.filter(asset => !deleted.has(asset.id) && (!ids || ids.includes(asset.id)));
      const needle = params.get("query")?.trim().toLowerCase();
      if (needle) selected = selected.filter(asset => `${asset.name}\n${String((asset.metadata.imageDesignReview as { note?: string } | undefined)?.note ?? "")}`.toLowerCase().includes(needle));
      if (params.get("review")) selected = selected.filter(asset => ((asset.metadata.imageDesignReview as { status?: string } | undefined)?.status ?? "unreviewed") === params.get("review"));
      if (params.get("oldest") === "1") selected = [...selected].reverse();
      const limit = Number(params.get("limit") ?? 80), offset = Number(params.get("cursor") ?? 0);
      let items = structuredClone(selected.slice(offset, offset + limit));
      if (staleAfterReview && !ids) {
        staleAfterReview = false; staleResponses++;
        items = items.map(asset => asset.id === first.id ? { ...asset, metadata: { ...asset.metadata, imageDesignReview: { status: "unreviewed", note: "", revision: 0 } } } : asset);
      }
      requests.push({ query: new URLSearchParams(params), ids: items.map(asset => asset.id) });
      if (holdSearch && needle === "分页素材 001") await heldSearch.promise;
      const body = { items, total: selected.length, nextCursor: offset + limit < selected.length ? String(offset + limit) : null };
      // An intentionally superseded search is aborted by useAssetPage.
      return route.fulfill({ json: body }).catch(() => {});
    }
    const review = path.match(/^\/api\/assets\/([^/]+)\/design-review$/);
    if (review && method === "PATCH") {
      const asset = assets.find(item => item.id === review[1])!;
      const input = request.postDataJSON() as { status: string; note: string; expectedRevision: number };
      const revision = Number((asset.metadata.imageDesignReview as { revision?: number } | undefined)?.revision ?? 0);
      if (revision !== input.expectedRevision) return route.fulfill({ status: 409, json: { error: "评审冲突", asset } });
      asset.metadata.imageDesignReview = { status: input.status, note: input.note, revision: revision + 1, updatedAt: new Date().toISOString() };
      return route.fulfill({ json: asset });
    }
    if (path === "/api/assets/bulk-delete" && method === "POST") {
      const ids = (request.postDataJSON() as { assetIds: string[] }).assetIds;
      ids.forEach(id => deleted.add(id));
      return route.fulfill({ json: { deletedIds: ids, failedIds: [] } });
    }
    if (/^\/api\/assets\/[^/]+\/(content|preview)$/.test(path)) return route.fulfill({ contentType: "image/png", body: png });
    const assetPath = path.match(/^\/api\/assets\/([^/]+)$/);
    if (assetPath) {
      const asset = assets.find(item => item.id === assetPath[1]);
      return route.fulfill({ status: asset && !deleted.has(asset.id) ? 200 : 404,
        json: asset && !deleted.has(asset.id) ? { ...asset, actualDimensions: { width: 512, height: 512 } } : { error: "素材已删除" } });
    }
    if (path === "/api/projects") return route.fulfill({ json: { projects: [{ id: projectId, title: canvas.title, nodeCount: 1, createdAt: first.createdAt, updatedAt: first.createdAt }] } });
    if (path === `/api/canvas/${projectId}`) {
      if (method === "PUT") { canvas.graph = request.postDataJSON().graph; canvas.revision++; }
      return route.fulfill({ json: canvas });
    }
    if (path === `/api/projects/${projectId}/results`) return route.fulfill({ json: results.filter(result => !deleted.has(result.assetId) && (!url.searchParams.has("assetId") || result.assetId === url.searchParams.get("assetId"))) });
    if (path === "/api/runs" && method === "POST" || /\/generate|\/submit/.test(path)) {
      forbidden.push(`${method} ${path}`);
      return route.fulfill({ status: 422, json: { error: "分页验收禁止生成" } });
    }
    if (["/api/providers", "/api/suppliers", "/api/runs", "/api/integrations/material-drops"].includes(path)) return route.fulfill({ json: [] });
    return route.fulfill({ json: { items: [], groups: [], sessions: [], messages: [], drops: [] } });
  });
  await page.goto(`/canvas/${projectId}`);
  await expect(page.getByRole("button", { name: "历史生成", exact: true })).toBeEnabled();
  return { first, old, reference, requests, deleted, forbidden, errors, assets,
    holdOldSearch() { holdSearch = true; }, releaseOldSearch() { heldSearch.resolve(); },
    returnOneStaleReviewPage() { staleAfterReview = true; }, staleResponses: () => staleResponses };
}

async function openHistory(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "历史生成", exact: true }).click();
  const history = page.getByRole("dialog", { name: "历史生成", exact: true });
  await expect(history).toBeVisible();
  await expect(history.getByRole("button", { name: `查看详情 ${freshName}`, exact: true })).toBeVisible();
  return history;
}

test("素材首屏有界、画布旧引用按ID补读，加载更多和全库搜索拒绝旧响应", async ({ page }) => {
  const fixture = await openFixture(page);
  await expect.poll(() => fixture.requests.some(entry => entry.query.get("ids") === fixture.reference.id)).toBe(true);
  await expect(page.locator('.react-flow__node[data-id="old-reference"]')).toBeVisible();
  const initial = fixture.requests.find(entry => !entry.query.has("ids"))!;
  expect(initial.query.get("paged")).toBe("1");
  expect(initial.ids).toHaveLength(80);
  expect(initial.ids).not.toContain(fixture.reference.id);
  const history = await openHistory(page);
  await expect(history.getByRole("button", { name: /加载更多素材（已加载 80 \/ 106）/ })).toBeVisible();
  await history.getByRole("button", { name: /加载更多素材（已加载 80 \/ 106）/ }).click();
  await expect.poll(() => fixture.requests.some(entry => entry.query.get("cursor") === "80")).toBe(true);
  await expect(history.getByRole("button", { name: /加载更多素材/ })).toHaveCount(0);
  const search = history.getByRole("textbox", { name: "搜索图片名称或评审备注", exact: true });
  fixture.holdOldSearch();
  try {
    await search.fill("分页素材 001");
    await expect.poll(() => fixture.requests.some(entry => entry.query.get("query") === "分页素材 001")).toBe(true);
    await search.fill(oldName);
    await expect(history.getByRole("button", { name: `查看详情 ${oldName}`, exact: true })).toBeVisible();
    fixture.releaseOldSearch();
    await expect(history.locator(".library-card")).toHaveCount(1);
    await expect(history.getByRole("button", { name: "查看详情 分页素材 001", exact: true })).toHaveCount(0);
    expect(fixture.requests.every(entry => entry.query.get("paged") === "1" && (entry.query.has("ids") || Number(entry.query.get("limit")) <= 80))).toBe(true);
    expect(fixture.forbidden).toEqual([]); expect(fixture.errors).toEqual([]);
  } finally { fixture.releaseOldSearch(); }
});

test("同族跨页旧版本按ID补读后可切换详情，列表仍只显示当前页", async ({ page }) => {
  const fixture = await openFixture(page);
  const history = await openHistory(page);
  await history.getByRole("button", { name: `查看详情 ${freshName}`, exact: true }).click();
  const detail = history.getByRole("complementary", { name: "作品详情", exact: true });
  const versions = detail.getByRole("navigation", { name: "作品版本", exact: true });
  await expect(versions.getByRole("button")).toHaveCount(2);
  await versions.getByRole("button").first().click();
  await expect(detail).toBeVisible();
  await expect(detail.getByRole("heading", { name: oldName, exact: true })).toBeVisible();
  await expect(versions.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
  await expect(history.getByRole("button", { name: `查看详情 ${oldName}`, exact: true })).toHaveCount(0);
  expect(fixture.requests.some(entry => entry.query.get("ids")?.split(",").includes(fixture.old.id))).toBe(true);
  expect(fixture.forbidden).toEqual([]); expect(fixture.errors).toEqual([]);
});

test("保存评审保留新revision，删除后分页刷新与重开均不带回已删素材", async ({ page }) => {
  const fixture = await openFixture(page);
  let history = await openHistory(page);
  await history.getByRole("button", { name: `查看详情 ${freshName}`, exact: true }).click();
  const detail = history.getByRole("complementary", { name: "作品详情", exact: true });
  await detail.getByRole("textbox", { name: "评审备注", exact: true }).fill("已确认的新评审");
  await detail.getByRole("combobox", { name: "评审状态", exact: true }).selectOption("approved");
  fixture.returnOneStaleReviewPage();
  await detail.getByRole("button", { name: "保存评审", exact: true }).click();
  await expect.poll(() => fixture.staleResponses()).toBe(1);
  await expect(detail.getByRole("textbox", { name: "评审备注", exact: true })).toHaveValue("已确认的新评审");
  await expect(detail.getByRole("combobox", { name: "评审状态", exact: true })).toHaveValue("approved");
  await detail.getByRole("button", { name: "收起作品详情", exact: true }).click();
  await history.getByRole("checkbox", { name: `选择 ${freshName}`, exact: true }).click();
  await history.getByRole("button", { name: "删除所选", exact: true }).click();
  await history.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(history.getByRole("button", { name: `查看详情 ${freshName}`, exact: true })).toHaveCount(0);
  await expect.poll(() => fixture.deleted.has(fixture.first.id)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(history).toBeHidden();
  await page.getByRole("button", { name: "历史生成", exact: true }).click();
  history = page.getByRole("dialog", { name: "历史生成", exact: true });
  await expect(history.getByRole("button", { name: "查看详情 分页素材 001", exact: true })).toBeVisible();
  await expect(history.getByRole("button", { name: `查看详情 ${freshName}`, exact: true })).toHaveCount(0);
  expect(fixture.forbidden).toEqual([]); expect(fixture.errors).toEqual([]);
});
