import type { StructuredModelPricing } from "./contracts.js";
import { mediaExpressionPricing, mediaPricingLabel } from "./media-billing.js";
import { cangyuanCurrentPricing, cangyuanOfficialImagePricing } from "./cangyuan-current-models.js";

type Row = Record<string, unknown>;
export type ImageCatalogRateOptions = { origin: string; group: string; multiplier: number; currency?: string | undefined; checkedAt: string };
export const imageCatalogOrigins = ["https://tu.988236.xyz", "https://ai.cangyuansuanli.cn", "https://genimage.pro", "https://platform.frimodel.com"];

export function imageCatalogTariff(row: Row, options: ImageCatalogRateOptions): { pricing: StructuredModelPricing; priceLabel: string } | undefined {
  if (!imageCatalogOrigins.includes(options.origin) || !Number.isFinite(options.multiplier) || options.multiplier < 0 ||
      !Array.isArray(row.enable_groups) || !row.enable_groups.includes(options.group) || typeof row.model_name !== "string" ||
      row.group_pricing !== undefined && (!row.group_pricing || typeof row.group_pricing !== "object" || Array.isArray(row.group_pricing) ||
        Object.hasOwn(row.group_pricing, options.group))) return;
  const cangyuan = options.origin === "https://ai.cangyuansuanli.cn";
  const currency = String(row.currency ?? options.currency ?? (cangyuan || options.origin === "https://tu.988236.xyz" ? "CNY" : "USD")).toUpperCase();
  if (!["USD", "CNY", "RMB"].includes(currency) || row.video_unit_prices || row.image_api || row.video_api || row.pricing || row.billing ||
      row.price_label || row.priceLabel || row.billing_capability && row.billing_capability !== "image") return;
  const { multiplier, checkedAt } = options, sourceUrl = options.origin + "/api/pricing";
  if (row.billing_mode === "tiered_expr") {
    if (options.origin === "https://platform.frimodel.com" && ["gemini_image", "gemini_pro"].includes(options.group) &&
      row.model_name === "gemini-nano-banana-3" && typeof row.billing_expr === "string" &&
      /^tier\(\s*"base"\s*,\s*fixed\(\s*\d+(?:\.\d+)?\s*\)\s*\)$/u.test(row.billing_expr.trim())) {
      const pricing = mediaExpressionPricing(row.billing_expr, { currency, checkedAt, sourceUrl, multiplier, unit: "request" });
      if (pricing) return { pricing, priceLabel: mediaPricingLabel(pricing) };
    }
    if (cangyuan && currency === "CNY" && row.billing_capability === "image") {
      // n counts output images. Missing request_unit does not turn n into request count.
      const official = cangyuanOfficialImagePricing(row.model_name, options.group, row.billing_expr, multiplier, checkedAt);
      if (official) return official;
      const pricing = cangyuanCurrentPricing(row.model_name, row.billing_expr, multiplier, checkedAt) ??
        mediaExpressionPricing(row.billing_expr, { currency, multiplier, checkedAt, sourceUrl, unit: "image" });
      if (pricing) return { pricing, priceLabel: mediaPricingLabel(pricing) };
    }
    if (options.origin === "https://platform.frimodel.com" && options.group === "gpt_image_adobe" && row.model_name === "gpt-image-2-ad") {
      const match = /^param\("quality"\)\s*==\s*"high"\s*\?\s*tier\("high",\s*fixed\((\d+(?:\.\d+)?)\)\)\s*:\s*tier\("base",\s*fixed\((\d+(?:\.\d+)?)\)\)$/u.exec(String(row.billing_expr));
      if (match && match.slice(1).every(value => Number.isFinite(Number(value) * multiplier))) {
        const pricing: StructuredModelPricing = { kind: "tiered", billingUnit: "request", currency, checkedAt, sourceUrl, confidence: "exact",
          tiers: [{ id: "high", label: "high", price: Number((Number(match[1]) * multiplier).toPrecision(12)), conditionMode: "all",
            conditions: [{ parameter: "quality", operator: "equals", value: "high" }] },
          { id: "base", label: "其他/默认", price: Number((Number(match[2]) * multiplier).toPrecision(12)), otherwise: true }] };
        return { pricing, priceLabel: mediaPricingLabel(pricing) };
      }
    }
    return;
  }
  if (row.quota_type !== 1 || row.billing_expr || row.billing_usage_schema || row.billing_mode && row.billing_mode !== "per_request" ||
      typeof row.model_price !== "number" || row.model_price < 0 || !Number.isFinite(row.model_price * multiplier)) return;
  // The Cangyuan V7 protocol bills a single grid request, which can return
  // multiple images. Its old marketplace request_unit named the output type.
  const gridRequest = cangyuan && row.model_name === "midjourney-v7" &&
    ["IMAGE", "全模型-无claude/gpt"].includes(options.group) && row.billing_mode === "per_request";
  const unit = gridRequest ? "request" : row.request_unit ?? "request";
  if (!["image", "per_image", "request", "per_request", "call", "per_call"].includes(String(unit))) return;
  const perImage = unit === "image" || unit === "per_image", unitAmount = Number((row.model_price * multiplier).toPrecision(10));
  const pricing: StructuredModelPricing = { kind: perImage ? "per-image" : "per-request", billingUnit: perImage ? "image" : "request",
    unitAmount, currency, checkedAt, sourceUrl, confidence: "exact" };
  return { pricing, priceLabel: `${currency === "USD" ? "$" : "¥"}${unitAmount}/${perImage ? "张" : "请求"}` };
}
