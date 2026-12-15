import type { StructuredModelPricing } from "./contracts.js";
import { isJijiuApiUrl } from "./jijiu-video-contract.js";

export const JIJIU_SUNO_MODEL_ID = "suno-v6-mini";
export const JIJIU_MUSIC_GROUP = "音频音乐生成模型";
export function isJijiuMusicRequest(model: string | undefined, baseUrl?: string, group?: string): boolean {
  return model === JIJIU_SUNO_MODEL_ID && isJijiuApiUrl(baseUrl) && (group === undefined || group === JIJIU_MUSIC_GROUP);
}

/** Uses only the current feed's exact row and group multiplier, never a fixed tariff. */
export function jijiuMusicCatalogPricing(raw: unknown, group: string, multiplier: number, checkedAt: string): StructuredModelPricing | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  if (row.model_name !== JIJIU_SUNO_MODEL_ID || group !== JIJIU_MUSIC_GROUP ||
      !Array.isArray(row.enable_groups) || !row.enable_groups.includes(group) ||
      !Number.isFinite(multiplier) || multiplier < 0) return undefined;
  const fixed = row.billing_mode === "tiered_expr" && typeof row.billing_expr === "string"
    ? /^tier\("[^"\\]{1,80}",\s*fixed\(\s*(\d+(?:\.\d+)?|\.\d+)\s*\)\s*\)$/u.exec(row.billing_expr.trim()) : null;
  const amount = fixed ? Number(fixed[1]) : row.quota_type === 1 ? row.model_price : undefined;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) return undefined;
  return { kind: "per-request", currency: "CNY", billingUnit: "request", unitAmount: amount * multiplier,
    sourceUrl: "https://newapi.jijiucanvas.com/api/pricing", checkedAt, confidence: "exact" };
}




const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
/** Narrow response normalization for the synchronous, two-result music contract.
 * Original response/identity remains intact. No fabricated task ID or polling.
 */
export function normalizeJijiuMusicResponse(remote: unknown): unknown {
  const row = object(remote); if (!row) return remote;
  const urls = new Set<string>();
  const add = (value: unknown) => { if (typeof value !== "string") return; try { const url = new URL(value); if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) urls.add(url.href); } catch { /* not a returned media URL */ } };
  for (const item of Array.isArray(row.data) ? row.data : []) {
    const data = object(item); for (const key of ["url", "download_url", "audio_url"]) add(data?.[key]);
  }
  // The guide specifies Markdown links only as fallback when data has none.
  if (!urls.size) for (const choice of Array.isArray(row.choices) ? row.choices : []) {
    const text = object(object(choice)?.message)?.content;
    if (typeof text === "string") for (const match of text.matchAll(/\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)/gu)) add(match[1]);
  }
  return { ...row, jijiuMusicOutputs: [...urls].map(url => ({ url })) };
}
