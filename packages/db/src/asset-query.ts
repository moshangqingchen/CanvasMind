import type { AssetRecord } from "./types.js";
import { createHash } from "node:crypto";

export interface AssetQuery {
  limit?: number;
  cursor?: string;
  ids?: readonly string[];
  canvasId?: string;
  query?: string;
  kind?: "image" | "video" | "audio";
  review?: "unreviewed" | "candidate" | "approved" | "rejected";
  historicalOnly?: boolean;
  mediaOnly?: boolean;
  oldest?: boolean;
}
export interface AssetPage {
  items: AssetRecord[];
  total: number;
  nextCursor: string | null;
}

/** Filter owned records without cloning every asset or returning their metadata. */
export function queryAssetPage(records: Iterable<AssetRecord>, options: AssetQuery, projectIds?: ReadonlySet<string>): AssetPage {
  const limit = Math.max(1, Math.min(200, options.limit ?? 80));
  const needle = options.query?.trim().normalize("NFKC").toLocaleLowerCase() ?? "";
  const ids = options.ids === undefined ? undefined : new Set(options.ids);
  const scope = createHash("sha256").update(JSON.stringify([options.canvasId ?? "", needle, options.kind ?? "", options.review ?? "", !!options.historicalOnly, !!options.mediaOnly, !!options.oldest, ids ? [...ids].sort() : null])).digest("hex");
  let after: { createdAt: string; id: string } | undefined;
  if (options.cursor) {
    try {
      const cursor = JSON.parse(Buffer.from(options.cursor, "base64url").toString("utf8"));
      if (cursor.scope !== scope || typeof cursor.createdAt !== "string" || typeof cursor.id !== "string") throw new Error();
      after = cursor;
    } catch { throw new Error("素材分页已失效，请重新读取"); }
  }
  const direction = options.oldest ? 1 : -1;
  const compare = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
    direction * (a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const matches: AssetRecord[] = [];
  for (const asset of records) {
    if (asset.deleted || asset.metadata.purpose === "supplier-verification" || ids && !ids.has(asset.id)) continue;
    if (options.mediaOnly && asset.kind === "text" || options.kind && asset.kind !== options.kind) continue;
    const raw = asset.metadata.imageDesignReview;
    const review = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const status = ["candidate", "approved", "rejected"].includes(String(review.status)) ? review.status : "unreviewed";
    if (options.historicalOnly && typeof asset.metadata.runId !== "string" && !(Number(review.revision) > 0)) continue;
    if (options.canvasId && !projectIds?.has(asset.id) && !(asset.metadata.canvasId === options.canvasId && typeof asset.metadata.runId === "string")) continue;
    if (options.review && status !== options.review) continue;
    if (needle && !`${asset.name}\n${typeof review.note === "string" ? review.note : ""}`.normalize("NFKC").toLocaleLowerCase().includes(needle)) continue;
    matches.push(asset);
  }
  matches.sort(compare);
  const remaining = after ? matches.filter(asset => compare(asset, after!) > 0) : matches;
  const selected = remaining.slice(0, limit);
  const last = selected.at(-1);
  return {
    items: selected.map(asset => structuredClone(asset)), total: matches.length,
    nextCursor: remaining.length > limit && last ? Buffer.from(JSON.stringify({ scope, createdAt: last.createdAt, id: last.id })).toString("base64url") : null,
  };
}
