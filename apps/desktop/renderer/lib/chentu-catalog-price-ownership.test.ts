import { describe, expect, it } from "vitest";
import { CHENTU_CATALOG_SOURCE, chentuCatalogFromPricing, resolveChentuScannedGroup } from "./chentu-catalog";

describe("Chentu automatic catalog price ownership", () => {
  it("marks live group prices for later refresh without changing their multiplier or currency", () => {
    const group = "低价Adobe生图", ids = ["gpt-image-2-1k", "gpt-image-2-2k", "gpt-image-2-4k", "gpt-image-2自由传参"];
    const catalog = chentuCatalogFromPricing({ group_ratio: { [group]: 1.375 }, data: ids.map(model_name => ({
      model_name, model_price: .04, quota_type: 1, enable_groups: [group], supported_endpoint_types: ["image-generation"],
    })) });
    const resolved = resolveChentuScannedGroup(catalog, group, [...ids, "gpt-image-2-new-unpriced"]);
    for (const model of resolved.canvasModels.filter(model => ids.includes(model.id))) {
      expect(model.pricing).toMatchObject({ kind: "per-request", currency: "CNY", unitAmount: .055, sourceUrl: CHENTU_CATALOG_SOURCE });
      expect(model.metadata).toMatchObject({ priceSource: "supplier-catalog", supplierPriceGroup: group,
        priceSourceUrl: CHENTU_CATALOG_SOURCE, priceCheckedAt: catalog.checkedAt, groupRatio: 1.375, priceLabel: "￥ 0.055 / 请求" });
      expect(JSON.parse(JSON.stringify(model)).metadata.priceSource).toBe("supplier-catalog");
    }
    const unknown = resolved.canvasModels.find(model => model.id === "gpt-image-2-new-unpriced")!;
    expect(unknown.pricing).toBeUndefined();
    expect(unknown.metadata?.priceSource).toBeUndefined();
  });

  it("keeps separate prices and ownership for the same full model in different groups", () => {
    const id = "gpt-image-2-4k";
    const catalog = chentuCatalogFromPricing({ group_ratio: { first: 2, second: .75 }, data: [{ model_name: id,
      model_price: .04, quota_type: 1, enable_groups: ["first", "second"], supported_endpoint_types: ["image-generation"] }] });
    for (const [group, amount] of [["first", .08], ["second", .03]] as const) {
      const model = resolveChentuScannedGroup(catalog, group, [id]).canvasModels[0]!;
      expect(model.pricing?.unitAmount).toBe(amount);
      expect(model.metadata?.supplierPriceGroup).toBe(group);
    }
  });
});
