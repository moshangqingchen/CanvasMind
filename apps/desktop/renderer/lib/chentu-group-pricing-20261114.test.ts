import { describe, expect, it, vi } from "vitest";
import fixture from "../../../../packages/providers/src/fixtures/chentu-pricing-20261114.json";
import { parseSupplierCatalog, type SupplierCatalogDiscovery, type ModelDescriptor } from "@super-canvas/providers";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { chentuCatalogFromPricing, resolveChentuScannedGroup } from "./chentu-catalog";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { imageTierUnitPrice } from "../features/canvas/parameters/image-tier-price";
import { modelEstimatedCost } from "./model-display";
import { mergeCatalogSnapshotPrices } from "./supplier-catalog-price-merge";

vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn(async () => null) }));
vi.mock("./server", () => ({ repository: { getSupplierVerification: vi.fn(async () => null) } }));

describe("Chentu group image pricing across dedicated/shared/saved/UI layers", () => {
  it("leaves all missing-multiplier media groups unpriced while retaining their exact inventories", () => {
    const dedicated = chentuCatalogFromPricing(fixture);
    const shared = parseSupplierCatalog(fixture, { supplierSiteUrl: "https://tu.988236.xyz", currency: "CNY", checkedAt: dedicated.checkedAt });
    const missing = dedicated.marketplaceGroups.filter(group => group.models.some(model => ["image", "video"].includes(model.capability)) && group.ratio === undefined);
    expect(missing.map(group => group.id).sort()).toEqual(["gemini4", "视频模型"]);
    expect(missing.find(group => group.id === "gemini4")?.models).toHaveLength(6);
    expect(missing.find(group => group.id === "视频模型")?.models).toHaveLength(4);
    for (const group of missing) {
      for (const model of group.models) expect(model).toMatchObject({ priceLabel: "—", metadata: { chentuCatalogPricingGroupRatioMissing: true } });
      for (const model of dedicated.groups[group.id] ?? []) {
        expect(model.pricing).toBeUndefined(); expect(model.metadata?.priceLabel).toBe("—");
      }
      for (const model of shared.groups.find(item => item.id === group.id)!.models) {
        expect(model.priceLabel).toBe("—"); expect(model.metadata?.officialCatalogPricing).toBeUndefined();
      }
    }
  });

  it("removes guessed multiplier-one history, preserves evidenced same-group history and recovers a declared ratio", () => {
    const group = "gemini4", id = "gpt-image-2.5-sunburst", site = "https://tu.988236.xyz";
    const dedicated = chentuCatalogFromPricing(fixture), next = dedicated.groups[group]!.find(model => model.id === id)!;
    const catalog = { ...parseSupplierCatalog(fixture, { supplierSiteUrl: site, currency: "CNY", checkedAt: dedicated.checkedAt }),
      kind: "newapi", status: "live", complete: true, checkedAt: dedicated.checkedAt } as SupplierCatalogDiscovery;
    const old: ModelDescriptor = { ...next, pricing: { kind: "per-request", currency: "CNY", unitAmount: .048, sourceUrl: site + "/api/pricing", checkedAt: "2026-11-11T00:00:00Z", confidence: "exact" },
      metadata: { ...next.metadata, chentuCatalogPricingGroupRatioMissing: undefined, groupRatio: 1, priceLabel: "￥ 0.048 / 请求", billingLabel: "按次计费" } };
    const conn = (model: ModelDescriptor): ProviderConnectionRecord => ({ id: "fixture", provider: "rest", name: "fixture", createdAt: "2026-11-11T00:00:00Z", updatedAt: dedicated.checkedAt,
      config: { accountKeyGroup: group, modelCatalogModels: [model] } as unknown as ProviderConnectionRecord["config"] });
    expect(applySupplierCatalogPrices([old], group, catalog, site)[0]?.pricing).toBeUndefined();
    expect(mergeCatalogSnapshotPrices(conn(old), conn(next), undefined, undefined, dedicated.checkedAt).connection.config.modelCatalogModels).toMatchObject([{ metadata: { priceLabel: "—" } }]);
    const proven = { ...old, metadata: { ...old.metadata, officialCatalogPriceGroupVerified: true } };
    expect(applySupplierCatalogPrices([proven], group, catalog, site)[0]).toMatchObject({ pricing: old.pricing, metadata: { priceStatus: "partial" } });
    expect(mergeCatalogSnapshotPrices(conn(proven), conn(next), undefined, undefined, dedicated.checkedAt).connection.config.modelCatalogModels).toMatchObject([{ pricing: old.pricing, metadata: { priceStatus: "partial" } }]);
    const recoveredCatalog = { ...catalog, ...parseSupplierCatalog({ ...fixture, group_ratio: { ...fixture.group_ratio, gemini4: .5 } },
      { supplierSiteUrl: site, currency: "CNY", checkedAt: dedicated.checkedAt }) };
    const recovered = applySupplierCatalogPrices([next], group, recoveredCatalog, site)[0]!;
    expect(recovered.metadata?.chentuCatalogPricingGroupRatioMissing).toBeUndefined();
    expect(recovered.pricing?.unitAmount).toBe(.024);
  });

  it("replaces the actual old automatic flat-price shape with the new same-group expression while protecting manual and measured prices", () => {
    const group = "非ad渠道", id = "gpt-image-2.5-flare", site = "https://tu.988236.xyz";
    const dedicated = chentuCatalogFromPricing(fixture), base = dedicated.groups[group]!.find(model => model.id === id)!;
    const old: ModelDescriptor = { ...base, pricing: { kind: "per-request", currency: "CNY", unitAmount: .048, sourceUrl: site + "/api/pricing", checkedAt: "2026-11-11T00:00:00Z", confidence: "exact" },
      metadata: { supplier: "chentu", protocol: "openai-images", modelGroup: group, supplierPriceGroup: group, groupRatio: 1,
        priceLabel: "￥ 0.048 / 请求", billingLabel: "按次计费", priceSource: "supplier-catalog", priceCheckedAt: "2026-11-11T00:00:00Z" } };
    const catalog = { ...parseSupplierCatalog(fixture, { supplierSiteUrl: site, currency: "CNY", checkedAt: dedicated.checkedAt }),
      kind: "newapi", status: "live", complete: true, checkedAt: dedicated.checkedAt } as SupplierCatalogDiscovery;
    const replaced = applySupplierCatalogPrices([old], group, catalog, site)[0]!;
    expect(selectModelQuote(replaced, { resolution: "4K", quality: "max" }).amount).toBe(.6);
    expect(replaced.pricing?.billingUnit).toBe("image");
    for (const priceSource of ["manual", "generated-result"]) {
      const protectedModel = { ...old, metadata: { ...old.metadata, priceSource } };
      expect(applySupplierCatalogPrices([protectedModel], group, catalog, site)[0]).toBe(protectedModel);
    }
  });

  it.each([
    ["新渠道image2.5全参", "gpt-image-2.6-sunburst", .08000000000016, .08],
    ["新渠道image2.5全参", "gpt-image-2.6-flare", .08000000000016, .08],
    ["image2.5全参", "gpt-image-2.6-sunburst", .10000000000320002, .1],
    ["image2.5全参", "gpt-image-2.6-flare", .10000000000320002, .1],
  ] as const)("rehydrates the published %s / %s receipt for all four panel shortcuts", (group, id, rawRate, amount) => {
    const site = "https://tu.988236.xyz", checkedAt = "2026-11-23T09:10:39.412Z";
    const sourceUrl = site + "/api/pricing", sourceKey = "official", label = `¥${amount}/请求`;
    const tariff = { sourceKey, modelId: id, conditionKey: "tariff", status: "published", checkedAt, label, sourceUrl, conflict: false, unpublishedCycles: 0 };
    const history = [{ pricing: { kind: "per-request", currency: "CNY", unitAmount: rawRate, sourceUrl, confidence: "exact", checkedAt: "2026-11-12T23:25:56.722Z" } }];
    const metadata = { supplierPriceGroup: group, officialCatalogPriceGroupVerified: true, priceSource: "supplier-catalog", priceStatus: "published",
      priceCheckedAt: checkedAt, priceLabel: label, catalogPriceEvidence: { schemaVersion: 1, status: "published", entries: [{ ...tariff, history: [] }] } };
    const saved: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], metadata };
    const catalogRow = { id, name: id, capability: "image" as const, priceLabel: label, metadata: { ...metadata,
      catalogPriceEvidence: { ...metadata.catalogPriceEvidence, entries: [{ ...tariff, history }] } } };
    const catalog: SupplierCatalogDiscovery = { kind: "newapi", status: "live", complete: true, checkedAt,
      groups: [{ id: group, label: group, source: "catalog", models: [catalogRow] }] };
    const rehydrate = (model: ModelDescriptor, snapshot = catalog) => applySupplierCatalogPrices([model], group, snapshot, site, { savedCatalog: true })[0]!;
    const restored = rehydrate(saved);
    expect(restored.pricing).toMatchObject({ kind: "per-request", unitAmount: amount, checkedAt, evidence: { sourceKey, status: "published" } });
    for (const tier of ["auto", "1K", "2K", "4K"]) for (const operation of saved.operations) {
      expect(imageTierUnitPrice(restored, { size_tier: tier, size: "auto" }, operation)).toContain(String(amount));
    }
    const withoutHistory = { ...catalog, groups: [{ ...catalog.groups[0]!, models: [{ ...catalogRow, metadata }] }] };
    expect(rehydrate(saved, withoutHistory).pricing).toBeUndefined();
    const updatedCatalog = { ...catalog, groups: [{ ...catalog.groups[0]!, models: [{ ...catalogRow, metadata: {
      ...metadata, officialCatalogPricing: { ...history[0]!.pricing, unitAmount: amount, checkedAt }
    } }] }] };
    expect(rehydrate(saved, updatedCatalog).pricing?.unitAmount).toBe(amount);
    for (const change of [{ priceSource: "manual" }, { priceStatus: "partial" }, { supplierPriceGroup: "其他分组" },
      { priceLabel: "¥0.02/请求" }, { supplierPriceConflict: true }]) {
      expect(rehydrate({ ...saved, metadata: { ...metadata, ...change } }).pricing).toBeUndefined();
    }
  });

  it("keeps selected 4K max, native sizes and counts priced by the exact group", () => {
    const dedicated = chentuCatalogFromPricing(fixture);
    const checkedAt = dedicated.checkedAt;
    const catalog = { ...parseSupplierCatalog(fixture, { supplierSiteUrl: "https://tu.988236.xyz", currency: "CNY", checkedAt }),
      kind: "newapi", status: "live", complete: true, checkedAt } as SupplierCatalogDiscovery;
    for (const group of ["生图official", "非ad渠道"]) {
      const base = applyUserImageSizePresets(dedicated.groups[group]!.find(model => model.id === "gpt-image-2.5-flare")!);
      const enriched = applySupplierCatalogPrices([base], group, catalog, "https://tu.988236.xyz")[0]!;
      const reopened = applySupplierCatalogPrices(JSON.parse(JSON.stringify([enriched])), group, catalog, "https://tu.988236.xyz", { savedCatalog: true })[0]!;
      for (const model of [base, enriched, reopened]) {
        const expected = group === "生图official" ? .233 : .6;
        expect(selectModelQuote(model, { resolution: "4K", quality: "max" }).amount).toBe(expected);
        expect(modelEstimatedCost(model, { size: "3840x2160", quality: "max", n: 1 })).toBe(`${expected} CNY`);
        expect(modelEstimatedCost({ ...model, parameters: model.parameters?.filter(p => p.key !== "n") }, { size: "3840x2160", quality: "max", n: 2 })).toBe(`${expected * 2} CNY`);
        expect(modelEstimatedCost(model, { size_tier: "4K", quality: "max" })).toBe(`${expected} CNY`);
        expect(modelEstimatedCost(model, { size: "3840x2160" })).toBe(`${expected} CNY`);
        expect(modelEstimatedCost(model, { size: "3840x2160", quality: "auto" })).toBe(`${group === "生图official" ? .233 : .055} CNY`);
        expect(selectModelQuote(model, { resolution: "4K" }).amount).toBe(group === "生图official" ? .233 : .055);
        expect(selectModelQuote(model, { resolution: "4K", quality: "future-quality" }).amount).toBe(group === "生图official" ? .233 : .055);
      }
      const version26 = dedicated.groups[group]!.find(model => model.id === "gpt-image-2.6-sunburst")!;
      expect(version26.parameters?.find(parameter => parameter.key === "quality")?.options?.map(option => option.value)).toContain("max");
      expect(version26.parameters?.find(parameter => parameter.key === "quality")?.default).toBe("max");
    }
  });
  it("never retains a fixed placeholder as current when a scoped expression changes", () => {
    const broken = structuredClone(fixture);
    const row = broken.data.find(row => row.model_name === "gpt-image-2.5-flare")!;
    row.group_pricing!["非ad渠道"]!.billing_expr = "unrecognized()";
    const checkedAt = "2026-11-14T11:00:00Z";
    const catalog = { ...parseSupplierCatalog(broken, { supplierSiteUrl: "https://tu.988236.xyz", currency: "CNY", checkedAt }),
      kind: "newapi", status: "live", complete: true, checkedAt } as SupplierCatalogDiscovery;
    const base = chentuCatalogFromPricing(fixture).groups["非ad渠道"]!.find(model => model.id === "gpt-image-2.5-flare")!;
    const current = applySupplierCatalogPrices([{ ...base, pricing: { kind: "per-request", currency: "CNY", unitAmount: .048, checkedAt: "2026-11-13", confidence: "exact" },
      metadata: { ...base.metadata, priceCheckedAt: "2026-11-13", priceSource: "supplier-catalog", supplierPriceGroup: "非ad渠道" } }], "非ad渠道", catalog, "https://tu.988236.xyz")[0]!;
    expect(current.pricing).toBeUndefined();
    expect(selectModelQuote(current, { resolution: "4K", quality: "max" }).amount).toBeUndefined();
    expect(current.metadata?.priceLabel).toBe("—");
    const recoveredCatalog = { ...parseSupplierCatalog(fixture, { supplierSiteUrl: "https://tu.988236.xyz", currency: "CNY", checkedAt: "2026-11-14T11:01:00Z" }),
      kind: "newapi", status: "live", complete: true, checkedAt: "2026-11-14T11:01:00Z" } as SupplierCatalogDiscovery;
    const recovered = applySupplierCatalogPrices([current], "非ad渠道", recoveredCatalog, "https://tu.988236.xyz")[0]!;
    expect(selectModelQuote(recovered, { resolution: "4K", quality: "max" }).amount).toBe(.6);
    expect(recovered.metadata?.chentuImageGroupPricingIncomplete).toBeUndefined();
    expect(recovered.metadata?.priceUnavailableReason).toBeUndefined();
  });
  it("keeps all four actual WAN Key IDs runnable without adding public-only IDs", () => {
    // /v1/models, WAN key, 2026-11-14T10:35:15Z; no generation was requested.
    const ids = ["wan-3.0-per-second", "wan-3.0-video", "wan3.0-vedio-deal", "wan3.0-video-prime-1080"];
    const current = resolveChentuScannedGroup(chentuCatalogFromPricing(fixture), "wan系列视频", ids);
    expect(current.canvasModels.map(model => model.id).sort()).toEqual([...ids].sort());
    const model = current.canvasModels.find(model => model.id === "wan-3.0-per-second")!;
    expect(modelEstimatedCost(model, { duration: 7, resolution: "720P", ratio: "16:9" })).toBe("1.68 CNY");
    expect(current.canvasModels.some(model => model.id === "wan-3.0-video-prime")).toBe(false);
  });
});
