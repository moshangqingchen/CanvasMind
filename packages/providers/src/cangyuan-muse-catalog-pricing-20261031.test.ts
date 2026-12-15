import { describe, expect, it } from "vitest";
import { scopedCatalogMediaPricing } from "./catalog-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";
import type { StructuredModelPricing } from "./contracts.js";

const source = "https://ai.cangyuansuanli.cn";
const cases = [["mu1-muse-image", .06], ["mu1-muse-video", .6], ["mu1-muse-video-20s", 1],
  ["mu1-muse-video-30s", 1.2], ["mu1-muse-video-40s", 1.6], ["mu1-muse-video-50s", 2], ["mu1-muse-video-60s", 2.4]] as const;
const makeRow = (id: string, price: number) => {
  const image = id === "mu1-muse-image";
  return { model_name: id, quota_type: 1, model_price: price, billing_mode: "tiered_expr",
    billing_expr: `tier("default", n * ${price.toFixed(2)})`, billing_capability: image ? "image" : "video",
    enable_groups: [image ? "IMAGE" : "VIDEO", "全模型-无claude/gpt"],
    supported_endpoint_types: [image ? "openai-image" : "openai-video"] };
};

describe("Cangyuan Muse exact catalog tariffs", () => {
  it.each(cases)("projects %s with its documented quantity unit and group multiplier", (id, rate) => {
    const raw = makeRow(id, rate), checkedAt = "2026-10-31";
    const catalog = parseSupplierCatalog({ data: [raw], group_ratio: { IMAGE: 1, VIDEO: 1, "全模型-无claude/gpt": .5 } },
      { supplierSiteUrl: source, currency: "CNY", checkedAt });
    for (const group of catalog.groups) {
      const model = group.models.find(model => model.id === id)!;
      const pricing = model.metadata!.officialCatalogPricing as StructuredModelPricing;
      const image = id === "mu1-muse-image", rateMultiplier = group.id === "全模型-无claude/gpt" ? .5 : 1;
      expect(pricing).toMatchObject({ currency: "CNY", billingUnit: image ? "image" : "request", confidence: "exact", checkedAt,
        sourceUrl: `${source}/api/pricing` });
      expect(modelPriceAmount(pricing, { n: 4, seconds: 60 })).toBe(rate * rateMultiplier);
      expect(model.priceLabel).toContain(image ? "/张" : "/请求");
      expect(model.metadata!.officialCatalogPriceGroupVerified).toBe(true);
    }
  });

  it("does not assign Muse media tariffs to other domains, groups, podcast or undeclared output", () => {
    const raw = makeRow("mu1-muse-image", .06), options = { supplierSiteUrl: source, group: "IMAGE", multiplier: 1 };
    for (const changed of [{ ...options, supplierSiteUrl: "https://example.com" }, { ...options, group: "VIDEO" }])
      expect(scopedCatalogMediaPricing(raw, changed)).toBeUndefined();
    for (const changed of [{ ...raw, model_name: "mu1-muse-podcast" }, { ...raw, model_name: "mu1-muse-video-80s" },
      { ...raw, billing_capability: "audio" }, { ...raw, enable_groups: [] }, { ...raw, billing_expr: raw.billing_expr + "; evil()" }])
      expect(scopedCatalogMediaPricing(changed, options)).toBeUndefined();
  });
});
