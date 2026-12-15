import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";
import type { StructuredModelPricing } from "./contracts.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/jijiu-wan-request-pricing-20261031.json", import.meta.url), "utf8")) as {
  sampledAt: string; data: Record<string, unknown>[]; group_ratio: Record<string, number>;
};
const row = fixture.data[0]!;
const options = { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: "视频WAN3", groupMultiplier: 1, checkedAt: fixture.sampledAt };

describe("Jijiu October 31 WAN3 per-request tariff", () => {
  it("uses the current video_count expression as 4 CNY per request without multiplying duration or input media", () => {
    const parsed = jijiuCatalogMediaPricing(row, options)!;
    expect(parsed.pricing).toMatchObject({ currency: "CNY", billingUnit: "request", confidence: "exact",
      sourceUrl: "https://newapi.jijiucanvas.com/api/pricing", checkedAt: fixture.sampledAt });
    for (const seconds of [5, 10, 15, 30]) {
      expect(modelPriceAmount(parsed.pricing, { resolution: "1080p", seconds, duration: seconds,
        video_count: 1, imageCount: 9, audioCount: 3 })).toBe(4);
    }
    expect(parsed.priceLabel).toContain("¥4/请求");
    expect(parsed.priceLabel).not.toContain("/秒");
    const catalog = parseSupplierCatalog(fixture, { supplierSiteUrl: options.supplierSiteUrl,
      checkedAt: fixture.sampledAt, currency: "USD", multiplier: 7 });
    const model = catalog.groups.find(group => group.id === options.group)!.models.find(model => model.id === "wan3.0-video")!;
    expect(modelPriceAmount(model.metadata!.officialCatalogPricing as StructuredModelPricing, { seconds: 30, resolution: "1080p" })).toBe(4);
    expect(model.priceLabel).toContain("¥4/请求");
    // The source remains paused; a price does not prove current task availability.
    expect(row.display_status).toBe("paused");
  });

  it("applies only the real group's multiplier and rejects unrelated group identities", () => {
    const discounted = jijiuCatalogMediaPricing(row, { ...options, groupMultiplier: 0.5 })!;
    expect(modelPriceAmount(discounted.pricing, { seconds: 30 })).toBe(2);
    expect(jijiuCatalogMediaPricing(row, { ...options, group: "视频WAN3-prime" })).toBeUndefined();
    expect(jijiuCatalogMediaPricing(row, { ...options, supplierSiteUrl: "https://example.com" })).toBeUndefined();
  });
});
