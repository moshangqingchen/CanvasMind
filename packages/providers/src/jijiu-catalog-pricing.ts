import type { StructuredModelPricing, StructuredPriceTier } from "./contracts.js";
import { mediaPricingLabel } from "./media-billing.js";

export const JIJIU_PRICING_URL = "https://newapi.jijiucanvas.com/api/pricing";
type Row = Record<string, unknown>;
const record = (value: unknown): Row | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
const amount = (value: unknown): number | undefined => {
  if (typeof value !== "number" && (typeof value !== "string" || !/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value.trim()))) return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};

export function isJijiuCatalogSource(siteUrl: string | undefined): boolean {
  try {
    const url = new URL(siteUrl ?? "");
    return url.origin === "https://newapi.jijiucanvas.com" && /^(?:\/v1)?\/?$/u.test(url.pathname) &&
      !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

function mediaKind(row: Row): "image" | "video" | undefined {
  const endpoints = Array.isArray(row.supported_endpoint_types) ? row.supported_endpoint_types : [];
  const tags = typeof row.tags === "string" ? row.tags.split(/[,，;；|]/u).map(tag => tag.trim()) : [];
  const image = endpoints.includes("image-generation") || tags.includes("图片模型"), video = endpoints.includes("openai-video") || tags.includes("视频模型");
  return image !== video ? image ? "image" : "video" : undefined;
}

type DecodedExpression = { tiers: StructuredPriceTier[]; unit: "request" | "second"; timeMultipliers?: StructuredModelPricing["timeMultipliers"] };
const numberSource = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
const leaf = new RegExp(`^tier\\("([^"\\\\]{1,80})",\\s*u\\("(seconds|videos|video_count)"\\)\\s*\\*\\s*(${numberSource})\\s*\\)`, "u");
const condition = /^u\("resolution"\)\s*==\s*"([^"\\]{1,80})"\s*\?\s*/u;
const fixed = new RegExp(`^tier\\("[^"\\\\]{1,80}",\\s*fixed\\(\\s*(${numberSource})\\s*\\)\\s*\\)$`, "u");
const timeSuffix = new RegExp(`\\s*\\*\\s*\\(hour\\("Asia/Shanghai"\\)\\s*>=\\s*18\\s*&&\\s*hour\\("Asia/Shanghai"\\)\\s*<\\s*22\\s*\\?\\s*(${numberSource})\\s*:\\s*1\\)\\s*\\*\\s*\\(hour\\("Asia/Shanghai"\\)\\s*>=\\s*22\\s*\\?\\s*(${numberSource})\\s*:\\s*1\\)\\s*$`, "u");

/** Two explicitly published reference branches; unknown syntax is never evaluated. */
function referenceExpression(source: string, row: Row): DecodedExpression | undefined {
  const schema = record(row.billing_usage_schema), resolution = record(schema?.resolution)?.enum;
  if (record(schema?.has_video_ref)?.type !== "boolean" || !Array.isArray(resolution) ||
      resolution.length !== 2 || !resolution.includes("720p") || !resolution.includes("1080p")) return undefined;
  const term = `tier\\("([^"\\\\]{1,80})",\\s*u\\("seconds"\\)\\s*\\*\\s*(${numberSource})\\s*\\)`;
  const branch = `\\(\\s*u\\("resolution"\\)\\s*==\\s*"720p"\\s*\\?\\s*${term}\\s*:\\s*${term}\\s*\\)`;
  const match = new RegExp(`^u\\("has_video_ref"\\)\\s*==\\s*true\\s*\\?\\s*${branch}\\s*:\\s*${branch}$`, "u").exec(source);
  if (!match) return undefined;
  const tiers: StructuredPriceTier[] = [];
  for (const [index, reference, tier] of [[1, true, "720p"], [3, true, "1080p"], [5, false, "720p"], [7, false, "1080p"]] as const) {
    const price = amount(match[index + 1]); if (price === undefined) return undefined;
    tiers.push({ id: `${tier}:${reference}`, label: match[index]!, price, conditionMode: "all", conditions: [
      { parameter: "resolution", operator: "equals", value: tier }, { parameter: "has_video_ref", operator: "equals", value: String(reference) },
    ] });
  }
  return { unit: "second", tiers };
}

/** This is a finite documented grammar, not an expression evaluator. */
function decodeExpression(expression: string, row: Row): DecodedExpression | undefined {
  if (expression.length > 4096) return undefined;
  let source = expression.trim();
  let timeMultipliers: StructuredModelPricing["timeMultipliers"];
  const timed = timeSuffix.exec(source);
  if (timed) {
    if (!["MinimaxH3", "Minimax漫剧优化版"].includes(String(row.model_name))) return undefined;
    const evening = amount(timed[1]), late = amount(timed[2]);
    if (evening === undefined || late === undefined) return undefined;
    timeMultipliers = [{ timeZone: "Asia/Shanghai", startHour: 18, endHour: 22, multiplier: evening },
      { timeZone: "Asia/Shanghai", startHour: 22, endHour: 24, multiplier: late }];
    source = source.slice(0, timed.index).trim();
  }
  if (source.startsWith("(") && source.endsWith(")")) source = source.slice(1, -1).trim();
  if (source.startsWith('u("has_video_ref")')) return timeMultipliers ? undefined : referenceExpression(source, row);
  const constant = fixed.exec(source);
  if (constant) {
    const price = amount(constant[1]);
    return price === undefined || timeMultipliers ? undefined : { unit: "request", tiers: [{ id: "fixed", label: "按次", dimension: "fixed", price }] };
  }
  // Current 301010 uses an explicit zero-duration term plus video count.
  // Accept this exact finite grammar; no general arithmetic is evaluated.
  const counted = new RegExp(`^tier\\("([^"\\\\]{1,80})",\\s*u\\("seconds"\\)\\s*\\*\\s*0\\s*\\+\\s*u\\("video_count"\\)\\s*\\*\\s*(${numberSource})\\s*\\)$`, "u").exec(source);
  if (counted) {
    const price = amount(counted[2]);
    return price === undefined || timeMultipliers ? undefined : { unit: "request", tiers: [{ id: "fixed", label: counted[1]!, dimension: "fixed", price }] };
  }
  const declaredResolutions = record(record(row.billing_usage_schema)?.resolution)?.enum;
  const resolutions = Array.isArray(declaredResolutions) && declaredResolutions.length <= 32 && declaredResolutions.every(value => typeof value === "string" && value.length <= 80)
    ? declaredResolutions as string[] : [];
  if (new Set(resolutions).size !== resolutions.length) return undefined;
  const tiers: StructuredPriceTier[] = [];
  let quantity: string | undefined;
  while (source && tiers.length < 32) {
    const predicate = condition.exec(source);
    if (predicate) source = source.slice(predicate[0].length);
    const term = leaf.exec(source);
    if (!term || quantity && quantity !== term[2]) return undefined;
    quantity = term[2];
    const price = amount(term[3]);
    if (price === undefined) return undefined;
    source = source.slice(term[0].length).trim();
    if (predicate) {
      const resolution = predicate[1]!;
      if (!resolutions.includes(resolution) || tiers.some(tier => tier.value === resolution) || !source.startsWith(":")) return undefined;
      tiers.push({ id: resolution, label: term[1]!, dimension: "resolution", value: resolution, price });
      source = source.slice(1).trim();
      continue;
    }
    if (source) return undefined;
    if (tiers.length) {
      // The supplier's final else denotes its one remaining published billing tier.
      // Invalid or missing resolution must not silently receive that price.
      const remaining = resolutions.filter(value => !tiers.some(tier => tier.value === value));
      // D now explicitly declares all three *_video billing inputs. Its
      // published final else prices those inputs at the final branch rate.
      const declaredVideoElse = row.model_name === "稳定seedance-2.5全参D" && term[1] === "1080p" &&
        resolutions.length === 6 && ["480p", "720p", "1080p", "480p_video", "720p_video", "1080p_video"].every(value => resolutions.includes(value)) &&
        tiers.length === 2 && tiers[0]?.value === "480p" && tiers[1]?.value === "720p";
      if (remaining.length !== 1 && !declaredVideoElse) return undefined;
      for (const resolution of remaining) tiers.push({ id: resolution, label: resolution, dimension: "resolution", value: resolution, price });
    } else if (resolutions.length === 1 && term[1] === resolutions[0]) {
      const resolution = resolutions[0]!;
      tiers.push({ id: resolution, label: resolution, dimension: "resolution", value: resolution, price });
    } else tiers.push({ id: "fixed", label: "基础", dimension: "fixed", price });
    return { tiers, unit: quantity === "seconds" ? "second" : "request", ...(timeMultipliers ? { timeMultipliers } : {}) };
  }
  return undefined;
}

/** Official docs define CNY expression results × the exact token-group ratio once. */
export function jijiuCatalogMediaPricing(value: unknown, options: {
  supplierSiteUrl?: string | undefined; group: string; groupMultiplier: number; checkedAt?: string | undefined; kind?: "image" | "video" | undefined;
}): { pricing: StructuredModelPricing; priceLabel: string; evidence: "documented-expression" | "model-price" } | undefined {
  const row = record(value);
  if (!isJijiuCatalogSource(options.supplierSiteUrl) || !row || !String(row.model_name ?? "").trim() ||
    !Array.isArray(row.enable_groups) || !row.enable_groups.includes(options.group) || !Number.isFinite(options.groupMultiplier) || options.groupMultiplier < 0) return undefined;
  const kind = options.kind ?? mediaKind(row);
  if (!kind) return undefined;
  const base = { currency: "CNY", checkedAt: options.checkedAt ?? "", confidence: "exact" as const, sourceUrl: JIJIU_PRICING_URL };
  const expression = row.billing_expr;
  if (row.billing_mode === "tiered_expr" || expression !== undefined && expression !== null && expression !== "") {
    if (row.billing_mode !== "tiered_expr" || typeof expression !== "string") return undefined;
    const decoded = decodeExpression(expression, row);
    if (!decoded || kind === "image" && decoded.unit === "second") return undefined;
    const tiers = decoded.tiers.map(tier => ({ ...tier, price: Number((tier.price * options.groupMultiplier).toPrecision(12)) }));
    if (tiers.some(tier => !Number.isFinite(tier.price))) return undefined;
    const pricing: StructuredModelPricing = { ...base, kind: "tiered", billingUnit: decoded.unit, tiers,
      ...(decoded.timeMultipliers ? { timeMultipliers: decoded.timeMultipliers } : {}) };
    const timing = decoded.timeMultipliers ? ` · 上海时间 18:00–22:00 ×${decoded.timeMultipliers[0]!.multiplier}；22:00–24:00 ×${decoded.timeMultipliers[1]!.multiplier}（其他时段 ×1，以提交时刻为准）` : "";
    return { pricing, priceLabel: `${mediaPricingLabel(pricing)}${timing}`, evidence: "documented-expression" };
  }
  if (row.quota_type !== 1 && row.quota_type !== "1") return undefined;
  const price = amount(row.model_price);
  if (price === undefined) return undefined;
  const unitAmount = Number((price * options.groupMultiplier).toPrecision(12));
  if (!Number.isFinite(unitAmount)) return undefined;
  return { pricing: { ...base, kind: "per-request", billingUnit: "request", unitAmount }, priceLabel: `¥${unitAmount}/请求`, evidence: "model-price" };
}
