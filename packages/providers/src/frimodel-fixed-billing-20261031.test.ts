import { describe, expect, it } from "vitest";
import { catalogPriceLabel, scopedCatalogMediaPricing } from "./catalog-pricing.js";
import { mediaExpressionPricing, modelPriceAmount } from "./media-billing.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";

// FriModel /api/pricing, sampled 2026-10-31T11:12:53.064Z. The legacy token
// ratio is not the tariff: the complete billing expression fixes each request.
const row = { model_name: "gpt-image-2-ad", quota_type: 0, model_ratio: 37.5,
  model_price: 0, completion_ratio: 2, enable_groups: ["gpt_image_adobe"],
  supported_endpoint_types: ["image-generation", "openai"],
  billing_mode: "tiered_expr", billing_expr: 'tier("base", fixed(0.075))' };
const checkedAt = "2026-10-31T11:12:53.064Z";
const options = { supplierSiteUrl: "https://platform.frimodel.com", group: "gpt_image_adobe", multiplier: 1, currency: "USD", checkedAt };

describe("FriModel fixed image request billing", () => {
  it.each([
    ["gemini-3.1-flash-image-preview", 0.072, 0.045],
    ["gemini-3-pro-image-preview", 0.086, 0.055],
    ["gemini-nano-banana-2.1", 0.08, 0.05],
  ] as const)("uses %s's published request formula throughout its two Gemini groups", (id, model_price, rate) => {
    const raw = { model_name: id, model_price, quota_type: 1, supported_endpoint_types: ["gemini", "openai"],
      enable_groups: ["gemini_image", "gemini_pro"], billing_mode: "tiered_expr", billing_expr: `tier("request", fixed(${rate}))` };
    const catalog = parseSupplierCatalog({ group_ratio: { gemini_image: 1, gemini_pro: 1 }, data: [raw] },
      { supplierSiteUrl: options.supplierSiteUrl, currency: "USD", checkedAt });
    for (const group of raw.enable_groups) {
      const model = catalog.groups.find(candidate => candidate.id === group)!.models[0]!;
      const pricing = model.metadata!.officialCatalogPricing as NonNullable<ReturnType<typeof mediaExpressionPricing>>;
      expect(pricing).toMatchObject({ billingUnit: "request", currency: "USD" });
      expect(modelPriceAmount(pricing, { n: 4 })).toBe(rate);
    }
    expect(scopedCatalogMediaPricing(raw, { ...options, group: "gemini_nano" })).toBeUndefined();
  });

  it.each(["flare", "sunburst"])("applies the Adobe2 multiplier to the %s matches using their separate billing units", series => {
    for (const [version, unit, expression] of [["2.5", "image", 'tier("image", fixed(0.085)) * image_count'], ["2.6", "request", 'tier("base", fixed(0.085))']] as const) {
      const raw = { ...row, model_name: `gpt-image-${version}-${series}-adobe`, enable_groups: ["gpt_image_adobe", "gpt_image_adobe2"], billing_expr: expression };
      const pricing = scopedCatalogMediaPricing(raw, { ...options, group: "gpt_image_adobe2", multiplier: 1.35 })!.pricing;
      expect(pricing.billingUnit).toBe(unit);
      expect(modelPriceAmount(pricing, { n: 4 })).toBe(0.11475);
    }
  });

  it("keeps the November per-image count and fixed 2.6 Adobe request tariffs separate", () => {
    const count = { ...row, model_name: "gpt-image-2.6-4k", enable_groups: ["gpt_image_web", "codex_image"],
      billing_expr: 'tier("image", fixed(1)) * image_count' };
    const adobe = { ...row, model_name: "gpt-image-2.6-flare-adobe", billing_expr: 'tier("base", fixed(0.085))' };
    const countPrice = scopedCatalogMediaPricing(count, { ...options, group: "codex_image", multiplier: 0.006 })!.pricing;
    const adobePrice = scopedCatalogMediaPricing(adobe, options)!.pricing;
    expect(countPrice.billingUnit).toBe("image");
    expect(modelPriceAmount(countPrice, { n: 4 })).toBe(0.006);
    expect(scopedCatalogMediaPricing(count, { ...options, group: "codex_image", multiplier: 0.006 })!.priceLabel).toBe("$0.006/张");
    expect(adobePrice.billingUnit).toBe("request");
    expect(modelPriceAmount(adobePrice, { n: 4 })).toBe(0.085);
    expect(scopedCatalogMediaPricing(count, options)).toBeUndefined();
    expect(scopedCatalogMediaPricing({ ...count, billing_expr: count.billing_expr + " * 2" }, { ...options, group: "codex_image" })).toBeUndefined();
  });
  it("keeps the current fixed fee in discovery and quotes, applying the group multiplier once", () => {
    const catalog = parseSupplierCatalog({ group_ratio: { gpt_image_adobe: 2 }, data: [row] },
      { supplierSiteUrl: options.supplierSiteUrl, currency: "USD", checkedAt });
    const model = catalog.groups.find(group => group.id === "gpt_image_adobe")!.models[0]!;
    const pricing = model.metadata!.officialCatalogPricing as NonNullable<import("./contracts.js").ModelDescriptor["pricing"]>;
    expect(model.capability).toBe("image");
    expect(pricing).toMatchObject({ currency: "USD", billingUnit: "request", checkedAt,
      sourceUrl: "https://platform.frimodel.com/api/pricing", confidence: "exact" });
    expect(model.metadata!.officialCatalogPriceGroupVerified).toBe(true);
    expect(modelPriceAmount(pricing, { n: 4, duration: 15, quality: "high" })).toBe(0.15);
    expect(model.priceLabel).toContain("$0.15/请求");
    expect(catalogPriceLabel(row, { newApi: true, currency: "USD", multiplier: 1 })).toContain("$0.075/请求");
  });

  it("does not transfer the reviewed structured quote to another supplier, group or model", () => {
    for (const changed of [{ ...options, supplierSiteUrl: "https://example.com" }, { ...options, group: "default" }])
      expect(scopedCatalogMediaPricing(row, changed)).toBeUndefined();
    for (const changed of [{ ...row, model_name: "gpt-image-2" }, { ...row, enable_groups: [] },
      { ...row, billing_expr: 'tier("base", n * 0.075)' }])
      expect(scopedCatalogMediaPricing(changed, options)).toBeUndefined();
  });

  it("accepts only complete finite nonnegative fixed literals without evaluating supplier code", () => {
    const parseOptions = { currency: "USD", unit: "image" as const, checkedAt };
    const fixed = mediaExpressionPricing(row.billing_expr, parseOptions)!;
    expect(fixed.billingUnit).toBe("request");
    expect(modelPriceAmount(fixed, { n: 100 })).toBe(0.075);
    expect(modelPriceAmount(mediaExpressionPricing('tier("base", fixed(0))', parseOptions)!, {})).toBe(0);
    for (const expression of [row.billing_expr + "; globalThis.process.exit(1)", row.billing_expr + " * 2",
      'tier("base", fixed(-1))', 'tier("base", fixed(Infinity))', 'tier("base", fixed(1e309))',
      'tier("base", fixed(Number(0.075)))', `tier("base", fixed(${'9'.repeat(400)}))`]) {
      expect(mediaExpressionPricing(expression, parseOptions)).toBeUndefined();
      expect(catalogPriceLabel({ ...row, billing_expr: expression }, { newApi: true, currency: "USD" })).toContain("按条件/用量计费");
    }
    expect(mediaExpressionPricing(row.billing_expr, { ...parseOptions, multiplier: Infinity })).toBeUndefined();
    expect(mediaExpressionPricing(row.billing_expr, { ...parseOptions, multiplier: -1 })).toBeUndefined();
  });
});
