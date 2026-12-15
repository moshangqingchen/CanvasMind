import { describe, expect, it } from "vitest";
import fixture from "./fixtures/chentu-pricing-20261114.json";
import { chentuGroupImagePricing } from "./chentu-group-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";
import { chentuCatalogVideoPricing } from "./catalog-pricing.js";
import { remainingVideoModel, remainingVideoTransport, normalizeRemainingVideoParameters } from "./remaining-video-contracts.js";

const source = "https://tu.988236.xyz";

it("applies a group-specific 8K override once while scaling only the base Banana 3 quote", () => {
  const group = "低价gemni生图";
  const item = { model_name: "gemini-nano-banana-3", quota_type: 1, model_price: 0.07, enable_groups: [group],
    group_image_resolution_prices: { [group]: { "8K": 0.06 } } };
  const options = { group, supplierSiteUrl: source, multiplier: 0.7142857142857 };
  const pricing = chentuGroupImagePricing(item, options)!.pricing!;
  expect(modelPriceAmount(pricing, { image_size: "4K" })).toBe(0.05);
  expect(modelPriceAmount(pricing, { image_size: "8K" })).toBe(0.06);
  expect(chentuGroupImagePricing(item, { ...options, group: "稳定gemini生图" })).toBeUndefined();
});
const checkedAt = "2026-11-14T10:35:20.000Z";
const row = (id: string) => fixture.data.find(row => row.model_name === id)!;
const price = (id: string, group: string, multiplier = 1) => chentuGroupImagePricing(row(id), {
  supplierSiteUrl: source, group, multiplier, currency: "CNY", checkedAt,
})!;

describe("Chentu exact group image overrides sampled 2026-11-14", () => {
  it("replaces global placeholder rates with official quality/image-count tariffs", () => {
    for (const id of ["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"]) {
      const actual = price(id, "生图official");
      expect(actual.pricing).toMatchObject({ kind: "tiered", billingUnit: "image", currency: "CNY", sourceUrl: source + "/api/pricing", checkedAt });
      for (const quality of ["low", "medium"]) expect(modelPriceAmount(actual.pricing!, { quality, resolution: "4K" })).toBe(.088);
      for (const quality of [undefined, "", "auto", "high", "xhigh", "max", "future-open-value"]) expect(modelPriceAmount(actual.pricing!, { quality })).toBe(.233);
    }
  });
  it("keeps distinct 2, 2.5 and 2.6 fallback prices and quality/resolution branches", () => {
    const expected = [
      ["gpt-image-2", "1K", "low", .03], ["gpt-image-2", "4K", "low", .03],
      ["gpt-image-2", "2K", "high", .2], ["gpt-image-2", "4K", "high", .59],
      ["gpt-image-2", "2K", "auto", .065], ["gpt-image-2", "4K", "auto", .17],
      ["gpt-image-2.5-flare", "2K", "max", .2], ["gpt-image-2.5-flare", "4K", "max", .6],
      ["gpt-image-2.5-sunburst", "4K", "xhigh", .27], ["gpt-image-2.5-sunburst", "1K", "high", .065],
      ["gpt-image-2.5-flare", "2K", "", .032], ["gpt-image-2.5-flare", "4K", "auto", .055],
      ["gpt-image-2.6-flare", "2K", "", .056], ["gpt-image-2.6-sunburst", "4K", "auto", .125],
      ["gpt-image-2.6-flare", "2K", "future-open-value", .056], ["gpt-image-2.6-sunburst", "4K", "max", .6],
    ] as const;
    for (const [id, resolution, quality, amount] of expected) expect(modelPriceAmount(price(id, "非ad渠道").pricing!, { resolution, quality }), `${id} ${resolution} ${quality}`).toBe(amount);
    expect(modelPriceAmount(price("gpt-image-2.6-flare", "非ad渠道").pricing!, { quality: "max", size: "3001x3001" })).toBeUndefined();
  });
  it("projects the new full-parameter group's Sunburst request price from the numeric catalog row", () => {
    const id = "gpt-image-2.6-sunburst", group = "新渠道image2.5全参";
    const original = row(id), options = { supplierSiteUrl: source, group, multiplier: fixture.group_ratio[group], currency: "CNY", checkedAt };
    const parsed = parseSupplierCatalog(fixture, { supplierSiteUrl: source, checkedAt });
    const scoped = parsed.groups.find(entry => entry.id === group)!.models.find(model => model.id === id)!;
    expect(scoped.metadata?.officialCatalogPricing).toMatchObject({ unitAmount: .08, kind: "per-request", currency: "CNY", checkedAt, sourceUrl: source + "/api/pricing" });
    expect(scoped.priceLabel).toBe("¥0.08/请求");
    expect(chentuGroupImagePricing({ ...original, model_price: .12 }, options)?.pricing?.unitAmount).toBe(.2);
    for (const change of [{ quota_type: 0 }, { model_price: null }, { request_unit: "image" }, { billing_expr: "new()" },
      { group_pricing: { [group]: { billing_mode: "tiered_expr", billing_expr: "pending" } } }]) {
      expect(chentuGroupImagePricing({ ...original, ...change }, options)?.pricing).toBeUndefined();
    }
    expect(chentuGroupImagePricing(original, { ...options, multiplier: NaN })?.pricing).toBeUndefined();
    for (const [groupName, expected] of [["image2.5全参", .1], ["新渠道image2.5全参", .08]] as const) {
      for (const modelId of ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"]) {
        const model = parsed.groups.find(item => item.id === groupName)!.models.find(item => item.id === modelId)!;
        expect(model.metadata?.officialCatalogPricing).toMatchObject({ unitAmount: expected, kind: "per-request" });
      }
    }
  });
  it("applies the exact multiplier once and keeps Gemini resolution pricing separate", () => {
    for (const id of ["gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview", "gemini-nano-banana-2.1"]) {
      const actual = price(id, "生图official", 2);
      expect(modelPriceAmount(actual.pricing!, { resolution: "1K" })).toBe(.21);
      expect(modelPriceAmount(actual.pricing!, { resolution: "2K" })).toBe(.21);
      expect(modelPriceAmount(actual.pricing!, { resolution: "4K" })).toBe(.514);
      expect(modelPriceAmount(actual.pricing!, { resolution: "auto" })).toBeUndefined();
    }
    expect(modelPriceAmount(price("gpt-image-2.5-flare", "非ad渠道", .5).pricing!, { resolution: "4K", quality: "max" })).toBe(.3);
  });
  it("fails closed for incomplete expressions and never borrows across identities", () => {
    const original = row("gpt-image-2.5-flare");
    const options = { supplierSiteUrl: source, group: "非ad渠道", multiplier: 1, currency: "CNY", checkedAt };
    for (const expression of ["tier(unknown())", '(tier("x", fixed(1))) * image_count; malicious()', '(tier("x", fixed(1))) * task_count']) {
      const actual = chentuGroupImagePricing({ ...original, group_pricing: { "非ad渠道": { billing_mode: "tiered_expr", billing_expr: expression } } }, options);
      expect(actual?.pricing).toBeUndefined(); expect(actual?.priceLabel).toBe("—");
      expect(actual?.metadata.chentuImageGroupPricingIncomplete).toBe(true);
    }
    for (const change of [{ supplierSiteUrl: "https://elsewhere.invalid" }, { group: "新渠道image2.5全参" }, { group: "非ad渠道 " }]) expect(chentuGroupImagePricing(original, { ...options, ...change })).toBeUndefined();
  });
  it("publishes group overrides through the shared catalog while retaining existing group prices", () => {
    const result = parseSupplierCatalog(fixture, { supplierSiteUrl: source, currency: "CNY", checkedAt });
    const official = result.groups.find(group => group.id === "生图official")!.models.find(model => model.id === "gpt-image-2.5-flare")!;
    expect(official.metadata?.officialCatalogPricing).toMatchObject({ billingUnit: "image", kind: "tiered" });
    expect(official.priceLabel).toContain("0.233/张");
    const old = result.groups.find(group => group.id === "新渠道image2.5全参")!.models.find(model => model.id === "gpt-image-2.5-flare")!;
    expect(old.metadata?.chentuImageGroupPricing).toBeUndefined();
    expect(old.priceLabel).toBe("¥0.08/请求");
    expect(result.groups.find(group => group.id === "1k福利生图")!.models.find(model => model.id === "gpt-image-2")!.priceLabel).toBe("¥0.006/请求");
  });
  it("classifies every declared image/video source row, including the two previously missed WAN IDs", () => {
    const result = parseSupplierCatalog(fixture, { supplierSiteUrl: source, currency: "CNY", checkedAt });
    for (const raw of fixture.data) {
      const image = raw.supported_endpoint_types?.includes("image-generation");
      const video = raw.supported_endpoint_types?.includes("openai-video") || Object.keys(raw.video_unit_prices ?? {}).length > 0 ||
        raw.enable_groups.some(group => /视频/u.test(group));
      if (!image && !video) continue;
      for (const group of raw.enable_groups) expect(result.groups.find(value => value.id === group)?.models.find(model => model.id === raw.model_name)?.capability,
        `${group} / ${raw.model_name}`).toBe(image ? "image" : "video");
    }
    for (const id of ["wan-3.0-per-second", "wan-3.0-video-prime"]) {
      const model = remainingVideoModel("chentu", id)!;
      expect(model.operations).toContain("video.generate");
      expect(remainingVideoTransport("chentu", id)?.submit).toMatchObject({ path: "/v1/videos", method: "POST" });
      expect(normalizeRemainingVideoParameters("chentu", { connectionId: "offline", idempotencyKey: "offline", operation: "video.generate", prompt: "fixture", model: id,
        parameters: { duration: 7, resolution: "720P", aspect_ratio: "16:9" } })).toMatchObject({ duration: 7, resolution: "720P", ratio: "16:9" });
    }
    const options = { supplierSiteUrl: source, group: "wan系列视频", currency: "CNY", checkedAt, multiplier: 1 };
    expect(chentuCatalogVideoPricing(row("wan-3.0-per-second"), options)?.pricing).toMatchObject({ kind: "per-second", unitAmount: .24 });
    expect(chentuCatalogVideoPricing(row("wan-3.0-per-second"), { ...options, multiplier: 2 })?.pricing?.unitAmount).toBe(.48);
    expect(modelPriceAmount(chentuCatalogVideoPricing(row("wan-3.0-video-prime"), options)!.pricing!, { resolution: "720P" })).toBe(.3);
    const broken = { ...row("wan-3.0-per-second"), billing_expr: "unknown()" };
    expect(chentuCatalogVideoPricing(broken, options)?.metadata.chentuVideoPricingIncomplete).toBe(true);
    expect(chentuCatalogVideoPricing(broken, options)?.pricing).toBeUndefined();
  });
});
