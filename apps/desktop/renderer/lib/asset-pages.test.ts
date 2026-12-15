import { afterEach, expect, it, vi } from "vitest";
import { fetchAssetsByIds, mergeAssetPage } from "./asset-pages";
import type { AssetView } from "../components/types";
afterEach(() => vi.unstubAllGlobals());
it("chunks reference reads and never falls back to a whole-library request", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return Response.json({ items: [], total: 0, nextCursor: null }); }));
  await fetchAssetsByIds(Array.from({ length: 205 }, (_, i) => `asset-${i}`));
  expect(calls).toHaveLength(3);
  expect(calls.every(url => url.includes("paged=1") && url.includes("ids="))).toBe(true);
  await fetchAssetsByIds([]);
  expect(calls).toHaveLength(3);
});
it("preserves unloaded assets and newer local review on partial arrivals", () => {
  const row = (id: string, revision = 0): AssetView => ({ id, name: id, kind: "image", mimeType: "image/png", size: 1, storageKey: id, createdAt: "2026-10-27T00:00:00Z", metadata: { imageDesignReview: { revision, status: "approved", note: "saved" } } });
  const result = mergeAssetPage([row("unseen"), row("current", 3)], [row("current", 1), row("new")]);
  expect(result.map(asset => asset.id)).toEqual(["unseen", "current", "new"]);
  expect((result[1]!.metadata.imageDesignReview as { revision: number }).revision).toBe(3);
});
