import { describe, expect, it } from "vitest";
import { MemoryRepository } from "./memory.js";
import { queryAssetPage } from "./asset-query.js";
import type { AssetRecord } from "./types.js";

const asset = (id: string, metadata: Record<string, unknown> = {}): AssetRecord => ({ id, name: id, kind: "image", mimeType: "image/png", size: 1, storageKey: id, metadata, deleted: false, createdAt: "2026-10-27T00:00:00Z" });
describe("paged asset queries", () => {
  it("uses stable ID ties without repeats and clones only returned records", () => {
    const records = [asset("c"), asset("a"), asset("b")];
    const first = queryAssetPage(records, { limit: 2 });
    expect(first.items.map(a => a.id)).toEqual(["c", "b"]);
    expect(first.total).toBe(3);
    const second = queryAssetPage([...records, { ...asset("d"), createdAt: "2026-10-28T00:00:00Z" }], { limit: 2, cursor: first.nextCursor! });
    expect(second.items.map(a => a.id)).toEqual(["a"]);
    first.items[0]!.name = "changed";
    expect(records[0]!.name).toBe("c");
    expect(() => queryAssetPage(records, { query: "other", cursor: first.nextCursor! })).toThrow();
  });
  it("keeps empty favorites empty, searches notes, and excludes deleted/verification assets", () => {
    const rows = [asset("found", { imageDesignReview: { status: "approved", revision: 1, note: "客户定稿" } }), asset("verification", { purpose: "supplier-verification" }), { ...asset("deleted"), deleted: true }];
    expect(queryAssetPage(rows, { ids: [] }).total).toBe(0);
    expect(queryAssetPage(rows, { query: "定稿", review: "approved", historicalOnly: true }).items.map(a => a.id)).toEqual(["found"]);
    expect(queryAssetPage(rows, {}).total).toBe(1);
  });
  it("finds project outputs and reviewed references without mixing other projects", async () => {
    const repo = new MemoryRepository();
    await repo.saveAsset(asset("own", { runId: "r", canvasId: "p" }));
    await repo.saveAsset(asset("foreign", { runId: "r2", canvasId: "other" }));
    expect((await repo.queryAssets({ canvasId: "p", historicalOnly: true })).items.map(a => a.id)).toEqual(["own"]);
  });
});
