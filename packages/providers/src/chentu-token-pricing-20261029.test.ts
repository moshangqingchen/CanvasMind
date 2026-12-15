import { describe, expect, it } from "vitest";
import { chentuCatalogVideoPricing } from "./catalog-pricing.js";
import { modelPriceAmount, tokenComponentRate } from "./media-billing.js";

const row = { model_name: "doubao-seedance-2-0-fast-260128", quota_type: 0, model_ratio: 37.5, model_price: 0,
  completion_ratio: 1, enable_groups: ["seedance系列视频"], billing_mode: "tiered_expr",
  billing_expr: 'tier("base", u("tokens") * 19 / 1000000)', billing_usage_schema: { tokens: { type: "number", unit: "token" } } };
const options = { supplierSiteUrl: "https://tu.988236.xyz", group: "seedance系列视频", multiplier: 1, currency: "CNY", checkedAt: "2026-10-29T08:00:00Z" };

describe("exact Chentu fast-video token expression", () => {
  it("retains the named usage counter and group multiplier, with no call/duration estimate", () => {
    const result = chentuCatalogVideoPricing(row, options)!;
    expect(result.pricing?.kind).toBe("token");
    expect(result.pricing?.unitAmount).toBeUndefined();
    expect(result.pricing?.inputPerMillion).toBeUndefined();
    expect(result.pricing?.outputPerMillion).toBeUndefined();
    expect(tokenComponentRate(result.pricing!, "tokens")).toBe(19);
    expect(tokenComponentRate(chentuCatalogVideoPricing(row, { ...options, multiplier: .5 })!.pricing!, "tokens")).toBe(9.5);
    expect(result.metadata.chentuTokenBillingExpression).toBe(row.billing_expr);
    for (const parameters of [{}, { duration: 5, resolution: "720p" }, { tokens: 108000 }]) {
      expect(modelPriceAmount(result.pricing!, parameters)).toBeUndefined();
    }
  });
  it("does not interpret placeholder ratios or expressions outside the exact scope", () => {
    for (const change of [{ supplierSiteUrl: "https://other.example" }, { group: "other" }])
      expect(chentuCatalogVideoPricing(row, { ...options, ...change })).toBeUndefined();
    for (const change of [{ model_name: "other-seedance" }, { enable_groups: ["other"] }])
      expect(chentuCatalogVideoPricing({ ...row, ...change }, options)).toBeUndefined();
    for (const change of [{ billing_expr: 'tier("base", u("tokens") * 19 / 1000)' },
      { billing_expr: 'tier("base", u("tokens") * 19 / 1000000) + 1' }, { billing_usage_schema: {} }]) {
      expect(chentuCatalogVideoPricing({ ...row, ...change }, options)?.pricing).toBeUndefined();
    }
  });
});
