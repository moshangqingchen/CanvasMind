import { describe, expect, it } from "vitest";
import { imageCatalogTariff } from "./image-catalog-tariff.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";
import { modelPriceAmount } from "./media-billing.js";
import { cangyuanSeedream55PriceLabel } from "./cangyuan-current-models.js";

const checkedAt = "2026-11-23T12:00:00Z";
const chentu = "https://tu.988236.xyz", cangyuan = "https://ai.cangyuansuanli.cn", fri = "https://platform.frimodel.com";
const group = "原始目录组";
const base = { model_name: "gpt-image-2", model_price: .04, quota_type: 1, enable_groups: [group], supported_endpoint_types: ["openai-image"] };
const options = { origin: chentu, group, multiplier: 2, checkedAt };

describe("group-scoped official image catalog tariffs", () => {
  it("uses the freshly read row and multiplier independently for each group and refresh", () => {
    const other = "另一组", row = { ...base, enable_groups: [group, other] };
    const read = (model_price: number) => parseSupplierCatalog({ group_ratio: { [group]: .5, [other]: 2 }, data: [{ ...row, model_price }] },
      { supplierSiteUrl: chentu, checkedAt }).groups.map(g => g.models[0]?.metadata?.officialCatalogPricing);
    expect(read(.04)).toEqual([expect.objectContaining({ unitAmount: .02, checkedAt }), expect.objectContaining({ unitAmount: .08, checkedAt })]);
    expect(read(.2)).toEqual([expect.objectContaining({ unitAmount: .1 }), expect.objectContaining({ unitAmount: .4 })]);
  });
  it("keeps override, token, unknown unit and missing multiplier out of the generic fixed-rate path", () => {
    for (const extra of [{ quota_type: 0 }, { request_unit: "second" }, { group_pricing: { [group]: .1 } },
      { model_price: -1 }, { billing_expr: "other" }, { price_label: "起步价" }, { enable_groups: ["other"] }])
      expect(imageCatalogTariff({ ...base, ...extra }, options)).toBeUndefined();
    expect(imageCatalogTariff(base, { ...options, origin: "https://elsewhere.invalid" })).toBeUndefined();
    expect(imageCatalogTariff(base, { ...options, multiplier: NaN })).toBeUndefined();
    expect(imageCatalogTariff({ ...base, request_unit: "call" }, options)?.pricing).toMatchObject({ billingUnit: "request", unitAmount: .08 });
    expect(imageCatalogTariff({ ...base, request_unit: "image" }, options)?.pricing).toMatchObject({ billingUnit: "image", unitAmount: .08 });
  });
  it("preserves branch conditions, image counts and per-call quality tariffs", () => {
    const row = { ...base, billing_mode: "tiered_expr", billing_capability: "image", billing_expr: 'param("resolution") == "4k" ? tier("4k", n * 0.08) : tier("base", n * 0.03)' };
    const pricing = imageCatalogTariff(row, { ...options, origin: cangyuan })?.pricing;
    expect(pricing?.billingUnit).toBe("image");
    expect(modelPriceAmount(pricing, { resolution: "4k" })).toBe(.16);
    expect(modelPriceAmount(pricing, { resolution: "1k" })).toBe(.06);
    const fixed = { model_name: "gpt-image-2-ad", enable_groups: ["gpt_image_adobe"], billing_mode: "tiered_expr",
      billing_expr: 'param("quality") == "high" ? tier("high", fixed(0.09)) : tier("base", fixed(0.065))' };
    const quality = imageCatalogTariff(fixed, { origin: fri, group: "gpt_image_adobe", multiplier: 1, checkedAt })?.pricing;
    expect(quality?.billingUnit).toBe("request");
    expect(modelPriceAmount(quality, { quality: "high" })).toBe(.09);
    expect(modelPriceAmount(quality, {})).toBe(.065);
  });
  it("reads changed Seedream settlement rates without estimating the generation total or accepting a different hold formula", () => {
    const id = "doubao-seedream-5-5-261028", expr = '(img_lo + img_hi) > 0 ? tier("seedream", img_lo * 0.1 + img_hi * 0.2 + ref * 0.04) : tier("hold", ref * 0.04 + 0.2 * (param("layer_decomposition_options.max_images") == nil ? 1 : param("layer_decomposition_options.max_images")))';
    expect(cangyuanSeedream55PriceLabel(id, expr, 2)).toBe("≤261万像素 ¥0.2/张 · >261万像素 ¥0.4/张 + 参考图 ¥0.08/张");
    expect(cangyuanSeedream55PriceLabel(id, expr.replace('ref * 0.04 +', 'ref * 0.06 +'), 2)).toBeUndefined();
    expect(imageCatalogTariff({ ...base, model_name: id, billing_mode: "tiered_expr", billing_capability: "image", billing_expr: expr },
      { ...options, origin: cangyuan })).toBeUndefined();
  });
});
