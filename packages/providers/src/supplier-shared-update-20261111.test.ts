import { describe, expect, it } from "vitest";
import { chentuCatalogVideoPricing, scopedCatalogMediaPricing } from "./catalog-pricing.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";
import { catalogRequestBillingCount, modelPriceAmount } from "./media-billing.js";
import { canonicalWeAIModelGroup, WEAI_ADOBE_TOKEN_MODEL_GROUP } from "./weai-models.js";

describe("November 11 exact supplier integration", () => {
  it("keeps new image expressions scoped to the originating group and capability", () => {
    const options = { supplierSiteUrl: "https://ai.cangyuansuanli.cn", group: "IMAGE", multiplier: 1, checkedAt: "2026-11-11" };
    const row = { model_name: "Midjourney-v8.2", billing_mode: "tiered_expr", billing_capability: "image", enable_groups: ["IMAGE"],
      billing_expr: 'param("hd") == false || param("hd") == "false" ? tier("std", 0.29) : tier("hd", 0.39)' };
    const quote = scopedCatalogMediaPricing(row, options)!;
    expect(modelPriceAmount(quote.pricing, { hd: false })).toBe(.29);
    expect(modelPriceAmount(quote.pricing, {})).toBe(.39);
    for (const changed of [{ supplierSiteUrl: "https://other.example" }, { group: "VIDEO" }])
      expect(scopedCatalogMediaPricing(row, { ...options, ...changed })).toBeUndefined();
    expect(scopedCatalogMediaPricing({ ...row, billing_capability: "video" }, options)).toBeUndefined();
    const seedream = scopedCatalogMediaPricing({ ...row, model_name: "doubao-seedream-5-5-x", billing_expr: 'tier("default", n * 0.19)' }, options)!;
    expect(seedream.pricing).toMatchObject({ kind: "per-image", billingUnit: "image", unitAmount: .19 });
    expect(modelPriceAmount(seedream.pricing, { n: 3 })).toBe(.19);
  });
  it("shows native Seedream output and reference rates without inventing a request total", () => {
    const expression = '(img_lo + img_hi) > 0 ? tier("seedream", img_lo * 0.15 + img_hi * 0.25 + ref * 0.06) : tier("hold", ref * 0.06 + 0.25 * (param("layer_decomposition_options.max_images") == nil ? 1 : param("layer_decomposition_options.max_images")))';
    const catalog = parseSupplierCatalog({ group_ratio: { IMAGE: 1 }, data: [{ model_name: "doubao-seedream-5-5-261028", tags: "image", enable_groups: ["IMAGE"], billing_mode: "tiered_expr", billing_capability: "image", billing_expr: expression }] },
      { supplierSiteUrl: "https://ai.cangyuansuanli.cn", checkedAt: "2026-11-11" });
    const model = catalog.groups[0]!.models[0]!;
    expect(model.priceLabel).toBe("≤261万像素 ¥0.15/张 · >261万像素 ¥0.25/张 + 参考图 ¥0.06/张");
    expect(model.metadata?.officialCatalogPricing).toBeUndefined();
  });
  it("normalizes renamed We-AI labels by stable identity without modifying saved names", () => {
    expect(canonicalWeAIModelGroup("生图-openai-adb-token计费", "24")).toBe(WEAI_ADOBE_TOKEN_MODEL_GROUP);
    expect(canonicalWeAIModelGroup("生图-openai-adb-token计费")).toBe(WEAI_ADOBE_TOKEN_MODEL_GROUP);
    expect(canonicalWeAIModelGroup("生图-openai-adb-token计费", "19")).toBe("AZURE-openai");
    expect(canonicalWeAIModelGroup("adb香蕉", "12")).toBe("adobe香蕉");
    expect(canonicalWeAIModelGroup("生图-openai-adb-token计费", "999")).toBeUndefined();
  });
  it("reads the exact new Chentu WAN seconds expression without reviving its token placeholder", () => {
    const row = { model_name: "wan-3.0-video", quota_type: 0, model_ratio: 37.5, enable_groups: ["wan系列视频"], billing_mode: "tiered_expr",
      billing_expr: 'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.2) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.24) : tier("1080P", u("seconds") * 0.34)',
      billing_usage_schema: { resolution: { enum: ["480P", "720P", "1080P"] }, seconds: { type: "number", unit: "second" } } };
    const options = { supplierSiteUrl: "https://tu.988236.xyz", group: "wan系列视频", multiplier: 1, checkedAt: "2026-11-11" };
    const quote = chentuCatalogVideoPricing(row, options)!;
    expect(quote.pricing).toMatchObject({ kind: "tiered", billingUnit: "second", currency: "CNY" });
    expect(modelPriceAmount(quote.pricing!, { resolution: "1080P" })).toBe(.34);
    expect(chentuCatalogVideoPricing(row, { ...options, group: "other" })).toBeUndefined();
    expect(chentuCatalogVideoPricing({ ...row, billing_expr: row.billing_expr + " + extra_fee" }, options)?.pricing).toBeUndefined();
    const catalog = parseSupplierCatalog({ group_ratio: { wan系列视频: 1 }, data: [row] }, options);
    expect(catalog.groups[0]!.models[0]!).toMatchObject({ capability: "video", protocol: "openai-videos" });
  });
  it("counts Tk self-operated video outputs only for its documented identity", () => {
    const metadata = { tk1688SelfopVideo: true, supplier: "tk1688", documentationUrl: "https://tk1688.com/docs#doc-video" };
    expect(catalogRequestBillingCount({ metadata }, { count: 3 })).toBe(3);
    expect(catalogRequestBillingCount({ metadata }, { count: 0 })).toBeUndefined();
    expect(catalogRequestBillingCount({ metadata: { ...metadata, supplier: "other" } }, { count: 3 })).toBe(1);
    expect(catalogRequestBillingCount({ metadata }, {})).toBe(1);
  });
});
