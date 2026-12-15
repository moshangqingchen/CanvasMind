import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSupplierCatalog, type ModelDescriptor } from "@super-canvas/providers";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import { miaowuCatalogFromPricing, miaowuModelsForGroup } from "./miaowu-catalog";
import { applyMiaowuVideoSchema, parseMiaowuVideoSchema } from "./miaowu-video-schema";
import { mergeCatalogSnapshotPrices } from "./supplier-catalog-price-merge";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";

const fixture = JSON.parse(readFileSync(new URL("./miaowu-native-20261114.fixture.json", import.meta.url), "utf8"));
const site = "https://api.miaowuai.store", id = "seedance-2.5-flash-s", group = "vip";
const connection = (model: ModelDescriptor): ProviderConnectionRecord => ({ id: "key", provider: "rest", name: "Fixture", createdAt: fixture.checkedAt, updatedAt: fixture.checkedAt,
  config: { accountKeyGroup: group, modelCatalogModels: [model] } as unknown as ProviderConnectionRecord["config"] });
const catalog = (pricing = fixture.pricing) => ({ ...parseSupplierCatalog(pricing, { supplierSiteUrl: site, currency: "CNY", multiplier: 7, checkedAt: fixture.checkedAt }),
  kind: "newapi" as const, status: "live" as const, complete: true, checkedAt: fixture.checkedAt as string });

describe("Miaowu missing group multipliers", () => {
  it("clears a cross-group token quote and restores the rate once that group's multiplier is published", () => {
    const id = "seedance-2";
    const data = [{ model_name: id, quota_type: 0, model_ratio: 37.5, completion_ratio: 1, enable_groups: ["default", group] }];
    const old: ModelDescriptor = { id, name: id, operations: [], metadata: {
      marketplaceGroup: group, priceLabel: "输入 ¥525/1M · 输出 ¥525/1M", priceSource: "supplier-catalog", supplierPriceGroup: group,
    } };
    const unquoted = applySupplierCatalogPrices([old], group, catalog({ data, group_ratio: { default: 1 } }), site)[0]!;
    expect(unquoted.metadata?.priceLabel).toBe("—");
    expect(unquoted.pricing).toBeUndefined();
    const restored = applySupplierCatalogPrices([unquoted], group, catalog({ data, group_ratio: { default: 1, vip: .5 } }), site)[0]!;
    expect(restored.metadata?.miaowuCatalogPricingGroupRatioMissing).toBeUndefined();
    expect(restored.metadata?.miaowuCatalogPricingIncomplete).toBeUndefined();
    expect(restored.metadata?.priceLabel).toBe("输入 ¥262.5/1M · 输出 ¥262.5/1M");
    expect(restored.pricing).toMatchObject({ kind: "token", inputPerMillion: 262.5, outputPerMillion: 262.5 });
  });

  it("keeps all eight groups but prices only the explicitly declared default ratio", () => {
    expect(fixture.pricing.group_ratio).toEqual({ default: 1 });
    const snapshot = miaowuCatalogFromPricing(fixture.pricing);
    expect(snapshot.marketplaceGroups).toHaveLength(8);
    for (const group of snapshot.marketplaceGroups.filter(group => group.id !== "default")) {
      expect(group.ratio).toBeUndefined();
      for (const model of miaowuModelsForGroup(snapshot, group.id)) {
        expect(model.pricing).toBeUndefined();
        expect(model.metadata?.priceLabel).toBe("—");
        expect(model.metadata?.miaowuInputVideoPricing).toBeUndefined();
      }
    }
    for (const group of catalog().groups.filter(group => group.id !== "default")) for (const model of group.models) {
      expect(model.priceLabel).toBe("—");
      expect(model.metadata?.miaowuCatalogPricing).toBeUndefined();
      expect(model.metadata?.miaowuCatalogPricingGroupRatioMissing).toBe(true);
    }
  });

  it("projects a declared discount into both output and input-video prices with its exact group", () => {
    const snapshot = miaowuCatalogFromPricing({ ...fixture.pricing, group_ratio: { default: 1, vip: .5 } });
    const model = miaowuModelsForGroup(snapshot, group).find(model => model.id === id)!;
    expect(model.pricing?.tiers?.[0]?.price).toBe(.1);
    expect(model.metadata?.miaowuInputVideoPricing).toMatchObject({ group, rules: [{ resolution: "720p", price: .1 }, { resolution: "480p", price: .1 }, { price: .1 }] });
  });

  it("accepts a schema quote explicitly naming the current group without needing a catalog multiplier", () => {
    const snapshot = miaowuCatalogFromPricing(fixture.pricing), base = miaowuModelsForGroup(snapshot, group).find(model => model.id === id)!;
    const schema = structuredClone(fixture.schemas[id]);
    schema.pricing_display.groups.vip = schema.pricing_display.groups.default;
    const model = applyMiaowuVideoSchema(base, { id, status: "live", checkedAt: fixture.checkedAt, sourceUrl: `${site}/v1/dream/model_schema?model=${id}`, contract: parseMiaowuVideoSchema(id, schema) });
    expect(model.pricing?.tiers?.[0]?.price).toBe(.2);
    expect(model.metadata?.miaowuCatalogPricingGroupRatioMissing).toBeUndefined();
    expect(model.metadata?.miaowuInputVideoPricing).toMatchObject({ group, rules: [{ resolution: "720p", price: .2 }, { resolution: "480p", price: .2 }, { price: .2 }] });
    expect(applySupplierCatalogPrices([model], group, catalog(), site)[0]).toBe(model);
    const older = { ...catalog(), checkedAt: "2026-11-11T00:00:00Z" };
    expect(applySupplierCatalogPrices([model], group, older, site, { savedCatalog: true })[0]).toBe(model);
    const recovered = applySupplierCatalogPrices([base], group,
      catalog({ ...fixture.pricing, group_ratio: { default: 1, vip: .5 } }), site)[0]!;
    expect(recovered.metadata?.miaowuCatalogPricingGroupRatioMissing).toBeUndefined();
    expect(recovered.pricing?.tiers?.[0]?.price).toBe(.1);
  });

  it("drops old guessed ratio-one rates while preserving verified same-group history", () => {
    const next = miaowuModelsForGroup(miaowuCatalogFromPricing(fixture.pricing), group).find(model => model.id === id)!;
    const old: ModelDescriptor = { ...next, pricing: { kind: "per-second", currency: "CNY", billingUnit: "second", unitAmount: .2, sourceUrl: `${site}/api/pricing`, confidence: "exact", checkedAt: "2026-11-11T00:00:00Z" },
      metadata: { marketplaceGroup: group, pricingGroupRatio: 1, priceLabel: "¥0.2/秒", priceSource: "supplier-catalog", supplierPriceGroup: group } };
    const merged = mergeCatalogSnapshotPrices(connection(old), connection(next), undefined, undefined, fixture.checkedAt);
    expect((merged.connection.config.modelCatalogModels as unknown as ModelDescriptor[])[0]?.pricing).toBeUndefined();
    expect(applySupplierCatalogPrices([old], group, catalog(), site)[0]?.pricing).toBeUndefined();
    const verified = { ...old, metadata: { ...old.metadata, officialCatalogPriceGroupVerified: true } };
    const retained = mergeCatalogSnapshotPrices(connection(verified), connection(next), undefined, undefined, fixture.checkedAt);
    expect(retained.connection.config.modelCatalogModels).toMatchObject([{ pricing: old.pricing, metadata: { priceStatus: "partial", priceLabel: "¥0.2/秒（上次价格）" } }]);
    expect(applySupplierCatalogPrices([verified], group, catalog(), site)[0]).toMatchObject({ pricing: old.pricing, metadata: { priceStatus: "partial", priceLabel: "¥0.2/秒（上次价格）" } });
  });
});
