import type { AssetView } from "../components/types";
import { mergeDesignReviewAssets } from "./image-design";

export interface AssetPageQuery {
  limit?: number; cursor?: string; ids?: readonly string[]; canvasId?: string; query?: string;
  kind?: "image" | "video" | "audio"; review?: "unreviewed" | "candidate" | "approved" | "rejected";
  historicalOnly?: boolean; mediaOnly?: boolean; oldest?: boolean;
}
export interface AssetPage { items: AssetView[]; total: number; nextCursor: string | null }

export async function fetchAssetPage(query: AssetPageQuery = {}, signal?: AbortSignal): Promise<AssetPage> {
  const params = new URLSearchParams({ paged: "1", limit: String(query.limit ?? 80) });
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    params.set(key, Array.isArray(value) ? value.join(",") : typeof value === "boolean" ? value ? "1" : "0" : String(value));
  }
  const response = params.toString().length > 6000
    ? await fetch("/api/assets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(params)), cache: "no-store", signal })
    : await fetch(`/api/assets?${params}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error("素材读取失败，请重新读取");
  const page: AssetPage = await response.json();
  if (!Array.isArray(page.items) || !Number.isInteger(page.total) || page.total < 0 || !(page.nextCursor === null || typeof page.nextCursor === "string"))
    throw new Error("素材响应无效，请重新读取");
  return page;
}

/** Reference lookup is bounded and never falls back to the complete library. */
export async function fetchAssetsByIds(ids: readonly string[], signal?: AbortSignal): Promise<AssetView[]> {
  const unique = [...new Set(ids)];
  const assets: AssetView[] = [];
  for (let offset = 0; offset < unique.length; offset += 100) {
    signal?.throwIfAborted();
    assets.push(...(await fetchAssetPage({ ids: unique.slice(offset, offset + 100), limit: 100 }, signal)).items);
  }
  return assets;
}

/** A partial page must neither drop unseen records nor overwrite a newer review. */
export function mergeAssetPage(current: readonly AssetView[], incoming: readonly AssetView[]): AssetView[] {
  if (!incoming.length) return current as AssetView[];
  const merged = mergeDesignReviewAssets(current, incoming);
  const changes = new Map(merged.map(asset => [asset.id, asset]));
  const result = current.map(asset => { const next = changes.get(asset.id); changes.delete(asset.id); return next ?? asset; });
  result.push(...changes.values());
  return result;
}
