import { createHash } from "node:crypto";
import { supplierDirectoryPayloadComplete } from "@super-canvas/providers";
import { readCatalogLoaderJson, readCatalogLoaderText, type CatalogLoaderReadOptions } from "./catalog-loader-http";
import { ModelInventoryReadError } from "./model-inventory-failure";
import type { CatalogSupplementReadInput, CatalogSupplementReadResult } from "./catalog-supplement-collector";

export const MIKOTO_PUBLIC_SETTINGS_URL = "https://api.mikoto.vip/api/v1/settings/public";
export const MIKOTO_ANNOUNCEMENTS_URL = "https://api.mikoto.vip/api/v1/announcements";
/** Exact public menu links verified on the supplier site; never guess a docs filename. */
export const MIKOTO_GUIDE_URLS = [
  "https://api.mikoto.vip/image-api-guide.html",
  "https://api.mikoto.vip/gemini-image-guide.html",
  "https://api.mikoto.vip/openai-image-4k-2k-guide.html",
  "https://api.mikoto.vip/minimax-h3-api-guide.html",
] as const;

type MenuEntry = { id: string; label: string; url: string; visibility?: string; sortOrder?: number; registeredGuide: boolean };
type Announcement = { id: string; title: string; content: string; publishedAt: string; updatedAt?: string };
export type MikotoCatalogEvidence =
  | { kind: "mikoto-public-menu"; entries: MenuEntry[]; unreadMenuCount: number; modelPlazaEnabled?: boolean }
  | { kind: "mikoto-announcements"; announcements: Announcement[]; coverage: "returned-announcements"; priceCompilation: "not-compiled" }
  | { kind: "mikoto-html-guide"; title: string; sourceText: string; textSha256: string; textBytes: number;
      documentRead: "complete"; contractCompilation: "not-compiled" };

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const invalid = () => new ModelInventoryReadError("invalid_response", 200);
const instant = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const anonymous = (options: CatalogLoaderReadOptions): CatalogLoaderReadOptions => ({ ...options,
  fetch: (input, init) => options.fetch(input, { ...init, credentials: "omit", headers: {} }) });

/** Bounded supplier evidence only: no model permissions, prices or invocation contracts are inferred. */
export async function collectMikotoCatalogDocumentation(input: CatalogSupplementReadInput,
  options: CatalogLoaderReadOptions): Promise<CatalogSupplementReadResult> {
  const sourceUrl = input.sourceUrl, kind = input.entryId.split(":")[0];
  const guide = kind === "mikoto-guide" && MIKOTO_GUIDE_URLS.some(url => url === sourceUrl);
  if (!guide && !(kind === "mikoto-settings" && sourceUrl === MIKOTO_PUBLIC_SETTINGS_URL) &&
    !(kind === "mikoto-announcements" && sourceUrl === MIKOTO_ANNOUNCEMENTS_URL)) throw invalid();
  const checkedAt = options.checkedAt ?? new Date().toISOString();
  const result = (evidence: MikotoCatalogEvidence, complete = true): CatalogSupplementReadResult =>
    ({ sourceUrl, checkedAt, complete, status: "live", models: [], entries: [], evidence });
  if (guide) {
    const sourceText = await readCatalogLoaderText(sourceUrl, anonymous(options), 1024 * 1024);
    const visible = sourceText.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>|<!--[\s\S]*?-->/giu, "");
    const title = /<h1\b[^>]*>([\s\S]*?)<\/h1>/iu.exec(visible)?.[1]?.replace(/<[^>]+>/gu, "").trim();
    // A 200 SPA shell, login page, or clipped document is not a complete guide.
    if (!title || !/<html\b/iu.test(visible) || !/<\/html\s*>/iu.test(visible) ||
      !/<h2\b/iu.test(visible) || !/<(?:pre|code)\b/iu.test(visible) || !/\/v\d+(?:beta)?\//u.test(visible)) throw invalid();
    return result({ kind: "mikoto-html-guide", title, sourceText,
      textSha256: createHash("sha256").update(sourceText, "utf8").digest("hex"), textBytes: Buffer.byteLength(sourceText, "utf8"),
      documentRead: "complete", contractCompilation: "not-compiled" });
  }
  const payload = await readCatalogLoaderJson(sourceUrl, kind === "mikoto-settings" ? anonymous(options) : options);
  const root = record(payload);
  if (!root || root.code !== 0 || root.success === false || root.error) throw invalid();
  if (kind === "mikoto-settings") {
    const data = record(root.data);
    if (!data || !Array.isArray(data.custom_menu_items)) throw invalid();
    const entries: MenuEntry[] = []; let unreadMenuCount = 0;
    for (const value of data.custom_menu_items) {
      const row = record(value);
      if (!row || typeof row.id !== "string" || typeof row.label !== "string" || typeof row.url !== "string") throw invalid();
      let url: URL;
      try { url = new URL(row.url); } catch { unreadMenuCount++; continue; }
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        !["https://api.mikoto.vip", "https://image.mikoto.vip"].includes(url.origin)) { unreadMenuCount++; continue; }
      entries.push({ id: row.id, label: row.label, url: url.href,
        registeredGuide: MIKOTO_GUIDE_URLS.some(guideUrl => guideUrl === url.href),
        ...(typeof row.visibility === "string" ? { visibility: row.visibility } : {}),
        ...(typeof row.sort_order === "number" && Number.isFinite(row.sort_order) ? { sortOrder: row.sort_order } : {}) });
    }
    return result({ kind: "mikoto-public-menu", entries, unreadMenuCount,
      ...(typeof data.model_plaza_enabled === "boolean" ? { modelPlazaEnabled: data.model_plaza_enabled } : {}) }, unreadMenuCount === 0);
  }
  if (!Array.isArray(root.data)) throw invalid();
  const announcements: Announcement[] = [];
  for (const value of root.data) {
    const row = record(value);
    if (!row || !(typeof row.id === "string" || typeof row.id === "number" && Number.isSafeInteger(row.id)) ||
      typeof row.title !== "string" || typeof row.content !== "string" || !instant(row.created_at) ||
      row.updated_at !== undefined && row.updated_at !== null && !instant(row.updated_at)) throw invalid();
    announcements.push({ id: String(row.id), title: row.title, content: row.content, publishedAt: row.created_at,
      ...(instant(row.updated_at) ? { updatedAt: row.updated_at } : {}) });
  }
  // Never persist read_at, notification state, or authenticated response envelopes.
  return result({ kind: "mikoto-announcements", announcements, coverage: "returned-announcements", priceCompilation: "not-compiled" },
    supplierDirectoryPayloadComplete(payload));
}
