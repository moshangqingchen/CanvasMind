import type { StructuredModelPricing } from "./contracts.js";
import { mediaExpressionPricing, mediaPricingLabel } from "./media-billing.js";
import { cangyuanMuseDirectorPriceLabel } from "./cangyuan-current-models.js";
import { novemberVideoContracts } from "./cangyuan-video-contracts-november.js";

const currentExpressionIds = new Set([
  "sd8-seedance-2.5", "sd8-seedance-2.0-mini", "mm4-minimax-h3",
  "sd8-seedance-2.5-n",
  "sd16-seedance-2.5-3", "gv5-grok-imagine-1.5",
  "sd16-seedance-2.5-2", "sd17-seedance-2.0-4", "sd17-seedance-2.5-4",
  "sd11-seedance-2.0", "sd11-seedance-2.0-fast", "sd11-seedance-2.0-mini", "sd11-seedance-2.5",
  "mm2-minimax-h3", "mm2-minimax-h3-max", "wan4-wan3.0", "wan6-wan3.0", "kl1-kling-3.0",
  "mm5-minimax-h3", "sd10-seedance-2.0", "sd10-seedance-2.5", "sd16-seedance-2.5-4", "mu1-muse-director",
]);

const changedIds = new Set([
  "gv4-grok-imagine-video-1.5", "mm4-minimax-h3-2k",
  "sd16-seedance-2.0", "sd16-seedance-2.0-fast", "sd16-seedance-2.0-mini",
  "sd17-seedance-2.0", "sd17-seedance-2.0-2", "sd17-seedance-2.0-3",
  "sd17-seedance-2.5", "sd17-seedance-2.5-2", "sd17-seedance-2.5-3",
  "sd10-seedance-2.5", "sd8-seedance-2.5-s",
  "sd7-seedance-2.0-720p", "sd7-seedance-2.0-1080p", "kling-o3",
  "sd18-seedance-2.5", "gf1-gemini-omni-flash",
]);
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Keep today's per-request video rates distinct from seconds and unresolved
 * SD16 image-shaped expressions. Caller supplies the exact account multiplier.
 */
export function cangyuanCatalogVideoPricing(value: unknown, options: {
  supplierSiteUrl?: string | undefined; group: string; multiplier: number; currency?: string | undefined; checkedAt?: string | undefined;
  groupRatioKnown?: boolean;
}): { pricing?: StructuredModelPricing; priceLabel: string; metadata: Record<string, unknown> } | undefined {
  const row = record(value), id = String(row.model_name ?? "");
  const currentWan = ["happywan-TE", "happywan-prime-TE", "happywan-TE-s", "wan3.0-TE", "sd26-seedance-2.5-s"].includes(id);
  const decemberRate = currentWan || ["MAGI-2-s", "seedance-2.5-TE", "seedance-2.5-TE-s", "seedance-2.5-s", "sd8-seedance-2.5"].includes(id);
  let origin: string;
  try {
    const url = new URL(options.supplierSiteUrl ?? "");
    origin = url.origin;
    if ((origin !== "https://ai.cangyuansuanli.cn" && !(decemberRate && origin === "https://direct-api.cangyuansuanli.cn")) || url.username || url.password || url.search || url.hash || !/^(?:\/v1)?\/?$/u.test(url.pathname)) return undefined;
  } catch { return undefined; }
  if (currentWan && ["VIDEO", "全模型-无claude/gpt"].includes(options.group) && Array.isArray(row.enable_groups) && row.enable_groups.includes(options.group)) {
    const sourceUrl = `${origin}/api/pricing`, checkedAt = options.checkedAt ?? "";
    const metadata = { cangyuanVideoPricingSource: sourceUrl, cangyuanVideoPricingGroup: options.group, cangyuanVideoPricingCheckedAt: checkedAt,
      cangyuanRawVideoPricing: { model_price: row.model_price, billing_mode: row.billing_mode, billing_expr: row.billing_expr, description: row.description } };
    const currency = String(row.currency ?? options.currency ?? "CNY").toUpperCase();
    if (options.groupRatioKnown === false || !Number.isFinite(options.multiplier) || options.multiplier < 0 || !["CNY", "RMB"].includes(currency))
      return { priceLabel: "—", metadata };
    if (row.billing_mode === "tiered_expr" && row.billing_capability === "video" && typeof row.billing_expr === "string") {
      if (id === "happywan-TE-s" && /\bivs\b/u.test(row.billing_expr)) {
        // Only factor out the seconds when output and reference seconds share a rate in every tier.
        const expression = row.billing_expr.replace(/\s/gu, "");
        const unitExpression = expression.replace(/\(vs==0\?5\*(\d+(?:\.\d+)?):vs\*\1\)\+ivs\*\1(?=\))/gu, "(vs==0?5:vs)*$1");
        const matches = expression.match(/\bivs\b/gu)?.length;
        const pricing = mediaExpressionPricing(unitExpression, { currency: "CNY", checkedAt, sourceUrl, multiplier: options.multiplier, unit: "second" });
        if (!pricing || pricing.tiers?.length !== matches) return { priceLabel: "—", metadata };
        return { pricing, priceLabel: mediaPricingLabel(pricing), metadata: { ...metadata, billingIncludesInputDuration: true } };
      }
      const pricing = mediaExpressionPricing(row.billing_expr, { currency: "CNY", checkedAt, sourceUrl, multiplier: options.multiplier,
        unit: /\bvs\b/u.test(row.billing_expr) ? "second" : "request" });
      return pricing ? { pricing, priceLabel: mediaPricingLabel(pricing), metadata: id === "happywan-TE-s"
        ? { ...metadata, billingIncludesInputDuration: false } : metadata } : { priceLabel: "—", metadata };
    }
    if (id === "happywan-TE" && row.billing_mode === "per_request" && row.quota_type === 1 && row.request_unit === "generation" &&
      typeof row.model_price === "number" && Number.isFinite(row.model_price) && row.model_price >= 0) {
      const amount = Number((row.model_price * options.multiplier).toPrecision(12));
      const described = typeof row.description === "string" ? /^\s*¥\s*(\d+(?:\.\d+)?)\s*\/\s*条(?:[（(。\s]|$)/u.exec(row.description)?.[1] : undefined;
      if (described !== undefined && Number(described) !== row.model_price) {
        return { priceLabel: "—", metadata: { ...metadata, supplierPriceConflict: true,
          supplierPriceAlternatives: [
            { sourceUrl, field: "model_price", unit: "request", currency: "CNY", unitAmount: amount },
            { sourceUrl, field: "description", unit: "request", currency: "CNY", unitAmount: Number((Number(described) * options.multiplier).toPrecision(12)) },
          ], priceContractWarning: "官网按条计费金额与同型号说明价不一致。" } };
      }
      const pricing: StructuredModelPricing = { kind: "per-request", billingUnit: "request", currency: "CNY", unitAmount: amount,
        checkedAt, sourceUrl, confidence: "exact" };
      return { pricing, priceLabel: mediaPricingLabel(pricing), metadata };
    }
    return { priceLabel: "—", metadata };
  }
  if (decemberRate &&
      ["VIDEO", "全模型-无claude/gpt"].includes(options.group) && Array.isArray(row.enable_groups) && row.enable_groups.includes(options.group) &&
      row.billing_capability === "video" && row.billing_mode === "tiered_expr" && typeof row.billing_expr === "string" &&
      Number.isFinite(options.multiplier) && options.multiplier >= 0) {
    const sourceUrl = `${origin}/api/pricing`, expression = row.billing_expr.replace(/\s/gu, "");
    const checkedAt = options.checkedAt ?? "", currency = String(row.currency ?? options.currency ?? "CNY").toUpperCase();
    if (!["CNY", "RMB"].includes(currency)) return undefined;
    const metadata = { cangyuanRawVideoPricing: { model_price: row.model_price, billing_expr: row.billing_expr }, cangyuanVideoPricingSource: sourceUrl };
    if (id === "seedance-2.5-s" || id === "sd8-seedance-2.5" || id === "seedance-2.5-TE" && expression.includes('tier("480p",')) {
      const pricing = mediaExpressionPricing(row.billing_expr, { currency, checkedAt, sourceUrl, multiplier: options.multiplier,
        unit: /\bvs\b/u.test(expression) ? "second" : "request" });
      if (pricing) return { pricing, priceLabel: mediaPricingLabel(pricing), metadata };
    }
    if (id === "MAGI-2-s" && expression === 'tier("1080p",(vs==0?5:vs)*0.35)') return { priceLabel: "—", metadata: {
      ...metadata, supplierPriceConflict: true, priceContractWarning: "广场公式为 0.35 元/秒，12 月 4 日的官方调价记录为 0.375 元/秒。",
      supplierPriceAlternatives: [{ sourceUrl, pricePerSecond: 0.35 },
        { sourceUrl: "https://direct-api.cangyuansuanli.cn/api/pricing/changes", pricePerSecond: 0.375, updatedAt: "2026-12-04T10:33:25.850Z" }],
    } };
    const perSecond = id === "seedance-2.5-TE-s";
    const known = perSecond
      ? /^has\(param\("resolution"\),"4K"\)\|\|has\(param\("resolution"\),"4k"\)\?tier\("4k",\(vs==0\?5:vs\)\*([\d.]+)\):tier\("1080p",\(vs==0\?5:vs\)\*([\d.]+)\)$/u.exec(expression)
      : /^has\(param\("resolution"\),"4K"\)\|\|has\(param\("resolution"\),"4k"\)\?tier\("4k",n\*([\d.]+)\):has\(param\("resolution"\),"1080"\)\?tier\("1080p",n\*([\d.]+)\):tier\("720p",n\*([\d.]+)\)$/u.exec(expression);
    if (known && known.slice(1).every(value => Number.isFinite(Number(value) * options.multiplier))) {
      const resolutions = perSecond ? ["4K", "1080P"] : ["4K", "1080P", "720P"];
      const pricing: StructuredModelPricing = { kind: "tiered", billingUnit: perSecond ? "second" : "request", currency, checkedAt, sourceUrl, confidence: "exact",
        tiers: resolutions.map((value, i) => ({ id: value, label: value, value, dimension: "resolution", price: Number((Number(known[i + 1]) * options.multiplier).toPrecision(12)) })) };
      return { pricing, priceLabel: mediaPricingLabel(pricing), metadata };
    }
  }
  const novemberContract = Object.hasOwn(novemberVideoContracts, id);
  if ((!changedIds.has(id) && !currentExpressionIds.has(id) && !novemberContract) || !Array.isArray(row.enable_groups) || !row.enable_groups.includes(options.group) ||
    !Number.isFinite(options.multiplier) || options.multiplier < 0) return undefined;
  const metadata: Record<string, unknown> = { cangyuanVideoPricingSource: "https://ai.cangyuansuanli.cn/api/pricing",
    cangyuanVideoPricingCheckedAt: options.checkedAt ?? "", cangyuanVideoPricingGroup: options.group,
    cangyuanRawVideoPricing: { model_price: row.model_price, billing_mode: row.billing_mode,
      billing_expr: row.billing_expr, billing_capability: row.billing_capability, request_unit: row.request_unit },
    ...(row.video_ui_params ? { cangyuanVideoUiParams: row.video_ui_params } : {}),
  };
  const currency = String(row.currency ?? options.currency ?? "CNY").toUpperCase();
  if (!["CNY", "RMB", "USD"].includes(currency)) return undefined;
  if (id === "mu1-muse-director" && row.billing_mode === "tiered_expr" && row.billing_capability === "video" && ["CNY", "RMB"].includes(currency)) {
    const priceLabel = cangyuanMuseDirectorPriceLabel(id, row.billing_expr, options.multiplier);
    if (priceLabel) return { priceLabel, metadata: { ...metadata, priceContractWarning: "按实际生成的图片张数及成片时长计费。" } };
  }
  if (novemberContract && row.billing_mode === "tiered_expr" && row.billing_capability === "video" && typeof row.billing_expr === "string") {
    const sourceUrl = "https://ai.cangyuansuanli.cn/api/pricing", checkedAt = options.checkedAt ?? "";
    const expression = row.billing_expr.replace(/\s/gu, "");
    const rate = (v: string) => Number((Number(v) * options.multiplier).toPrecision(12));
    let pricing: StructuredModelPricing | undefined;
    if (id === "sd21-seedance-2.5-2") {
      // Each output second and each reference video have independent prices at the selected resolution.
      const amounts = /^has\(param\("resolution"\),"1080"\)\?tier\("1080p",vs\*([\d.]+)\+vref\*([\d.]+)\):has\(param\("resolution"\),"720"\)\?tier\("720p",vs\*([\d.]+)\+vref\*([\d.]+)\):tier\("480p",vs\*([\d.]+)\+vref\*([\d.]+)\)$/u.exec(expression);
      if (amounts && amounts.slice(1).every(v => Number.isFinite(rate(v)))) {
        pricing = { kind: "tiered", billingUnit: "second", currency, checkedAt, sourceUrl, confidence: "exact",
          tiers: ["1080p", "720p", "480p"].map((resolution, i) => ({ id: resolution, label: resolution, dimension: "resolution", value: resolution,
            price: rate(amounts[2*i+1]!), referenceVideoUnitAmount: rate(amounts[2*i+2]!) })) };
      }
    } else if (id === "sd23-seedance-2.5-slow") {
      const amounts = /^has\(param\("resolution"\),"720"\)\?\(vref>0\?tier\("720p含参考视频",vs\*([\d.]+)\):tier\("720p",vs\*([\d.]+)\)\):\(vref>0\?tier\("480p含参考视频",vs\*([\d.]+)\):tier\("480p",vs\*([\d.]+)\)\)$/u.exec(expression);
      if (amounts && amounts.slice(1).every(v => Number.isFinite(rate(v)))) {
        pricing = { kind: "tiered", billingUnit: "second", currency, checkedAt, sourceUrl, confidence: "exact",
          tiers: ["720p", "480p"].flatMap((resolution, i) => [true, false].map((hasVideo, j) => {
            const label = resolution + (hasVideo ? "含参考视频" : "");
            return { id: label, label, price: rate(amounts[2*i+j+1]!), conditionMode: "all" as const,
              conditions: [{ parameter: "resolution", operator: "equals" as const, value: resolution },
                { parameter: "has_reference_video", operator: "equals" as const, value: String(hasVideo) }] };
          })) };
      }
    } else {
      pricing = mediaExpressionPricing(row.billing_expr, { currency, checkedAt, sourceUrl, multiplier: options.multiplier,
        unit: /\bvs\b/u.test(expression) ? "second" : "request", allowPlainSeconds: true });
    }
    if (pricing) return { pricing, priceLabel: mediaPricingLabel(pricing), metadata };
    return { priceLabel: "按供应商条件计费", metadata: { ...metadata, priceUnavailableReason: "当前计价公式无法换算为完整报价" } };
  }
  if (currentExpressionIds.has(id) && row.billing_mode === "tiered_expr") {
    // The exact current video rows declare their capability. n counts requests;
    // vs measures output seconds. Neither quota_type nor a model's name decides it.
    const expression = typeof row.billing_expr === "string" ? row.billing_expr : "";
    // This exact restored SD8 row calls a task a generation while its declared
    // tariff multiplies measured output seconds (vs); it is not a flat task fee.
    const second = row.request_unit === "second" || id === "sd8-seedance-2.5" && row.request_unit === "generation" && /\bvs\b/u.test(expression);
    if (row.billing_capability !== "video" ||
      second !== /\bvs\b/u.test(expression) ||
      row.request_unit !== undefined && !["second", "request", "call", "generation"].includes(String(row.request_unit))) return undefined;
    const pricing = mediaExpressionPricing(expression, { currency, multiplier: options.multiplier,
      checkedAt: options.checkedAt ?? "", sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", unit: second ? "second" : "request" });
    return pricing ? { pricing, priceLabel: mediaPricingLabel(pricing), metadata } : undefined;
  }
  if (id === "sd16-seedance-2.0" && row.billing_mode === "tiered_expr" && row.billing_capability === "video" &&
      ["VIDEO", "全模型-无claude/gpt"].includes(options.group) && options.groupRatioKnown === true &&
      (row.request_unit === undefined || ["generation", "request", "call"].includes(String(row.request_unit))) &&
      typeof row.billing_expr === "string") {
    const rate = /^tier\("720p",n\*(\d+(?:\.\d+)?)\)$/u.exec(row.billing_expr.replace(/\s/gu, ""));
    if (rate && typeof row.model_price === "number" && Number(rate[1]) === row.model_price &&
        Number.isFinite(row.model_price * options.multiplier)) {
      const pricing: StructuredModelPricing = { kind: "tiered", currency, billingUnit: "request",
        checkedAt: options.checkedAt ?? "", sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", confidence: "exact",
        tiers: [{ id: "720p", label: "720p", dimension: "resolution", value: "720p",
          price: Number((row.model_price * options.multiplier).toPrecision(12)) }] };
      return { pricing, priceLabel: mediaPricingLabel(pricing), metadata };
    }
  }
  if (id.startsWith("sd16-") && row.billing_mode === "tiered_expr") {
    return { priceLabel: "—", metadata: { ...metadata, supplierPriceConflict: true,
      priceContractWarning: "目录单价、分组倍率、视频单位或计价公式尚未一致核实，保留原始报价。" } };
  }
  const raw = row.model_price;
  if (row.billing_mode !== "per_request" || typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || !Number.isFinite(raw * options.multiplier)) return undefined;
  const amount = Number((raw * options.multiplier).toPrecision(12));
  return { pricing: { kind: "per-request", billingUnit: "request", unitAmount: amount, currency,
    checkedAt: options.checkedAt ?? "", sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", confidence: "exact" },
    priceLabel: `${currency === "USD" ? "$" : "¥"}${amount}/次`, metadata };
}
