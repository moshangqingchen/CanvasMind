import { describe, expect, it } from "vitest";
import type { ModelDescriptor, StructuredModelPricing, SupplierCatalogDiscovery } from "@super-canvas/providers";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { recoverSavedImageCatalogTariff } from "./saved-image-catalog-tariff";
import { recoverMiaowuImageTariff } from "./miaowu-image-tariff";
import { currentCangyuanPriceScopes, cangyuanPricingUrl } from "./cangyuan-price-scopes";
import { modelPriceEvidenceRows } from "./model-price-evidence";
import type { CatalogPriceEntry } from "./catalog-price-observations";
import samples from "./fixtures/image-tariffs-20261123.json";

type GroupModel = SupplierCatalogDiscovery["groups"][number]["models"][number];
const origin = "https://ai.cangyuansuanli.cn", group = "IMAGE", earlier = "2026-11-22T01:00:00Z", later = "2026-11-24T01:00:00Z";
const checkedAt = samples[origin].checkedAt;
const entry = (modelId: string, label: string, patch: Partial<CatalogPriceEntry> = {}): CatalogPriceEntry => ({
  modelId, label, status: "published", sourceKey: "catalog", sourceUrl: cangyuanPricingUrl, conditionKey: "tariff",
  checkedAt: earlier, lastDispatchSeq: 1, unpublishedCycles: 0, history: [], ...patch });
function setup(id: string, label: string, entries: CatalogPriceEntry[] = [entry(id, label)]) {
  const metadata = { priceSource: "supplier-catalog", priceStatus: "published", priceLabel: label, supplierPriceGroup: group,
    catalogPriceEvidence: { schemaVersion: 1, status: "published", entries } };
  const model: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], metadata };
  const offer: GroupModel = { id, name: id, capability: "image", priceLabel: label, metadata };
  return { model, offer, read: (m = model, c = offer, g = group, stale = false) => recoverSavedImageCatalogTariff(m, g, c, origin, stale) };
}

describe("saved official image catalog prices", () => {
  it("restores the unit from the raw n expression for both legacy adapters, keeping the source date and scope", () => {
    const { model, offer, read } = setup("Z-Image-Turbo", "default ¥0.019/请求");
    const current = read();
    expect(current.pricing).toMatchObject({ billingUnit: "image", checkedAt, evidence: { sourceUrl: cangyuanPricingUrl, status: "published", checkedAt } });
    expect(selectModelQuote(current, {}).amount).toBe(.019);
    expect(read(model, offer, "another group")).toBe(model);
    expect(read(model, offer, group, true).pricing?.evidence?.status).toBe("retained");
  });
  it("does not use newer matching text as a fresh confirmation of an old conditional rule", () => {
    const id = "minimax-h3-image", label = "default ¥0.2/张", { read } = setup(id, label, [entry(id, label, { checkedAt: later })]);
    const current = read();
    expect(current.pricing).toMatchObject({ checkedAt, evidence: { checkedAt, status: "retained" } });
    expect(selectModelQuote(current).estimatePricing).toBeUndefined();
  });
  it("resolves two adapters' different units only against the exact same official price, while preserving genuine conflicts and protected records", () => {
    const id = "minimax-h3-image", label = "default ¥0.2/请求", specific = entry(id, "default ¥0.2/张", { sourceKey: "native", operation: "image.generate" });
    const { model, offer, read } = setup(id, label);
    const conflicting = (e: CatalogPriceEntry, overrides = {}): ModelDescriptor => ({ ...model, metadata: { ...model.metadata, priceStatus: "conflict",
      supplierPriceConflict: true, priceLabel: "价格存在冲突，待确认", catalogPriceEvidence: { schemaVersion: 1, status: "published", entries: [entry(id, label), e] }, ...overrides } });
    expect(read(conflicting(specific)).pricing?.billingUnit).toBe("image");
    for (const other of [{ sourceUrl: "https://other.invalid/pricing" }, { conflict: true }, { label: "default ¥0.3/张" },
      { status: "explicit-unpublished" as const, unpublishedCycles: 3 }, { checkedAt: later }]) {
      const m = conflicting({ ...specific, ...other });
      expect(read(m, offer)).toBe(m);
    }
    for (const protectedFields of [{ customBilling: true }, { source: "paid-test" }, { priceSource: "manual" }, { measuredPrice: { amount: .3 } },
      { supplierPriceAlternatives: [{ sourceUrl: "https://other.invalid" }] }]) {
      const m = conflicting(specific, protectedFields);
      expect(read(m)).toBe(m);
    }
  });
  it("supersedes only the earlier same-source scoped fallback without an independent operation tariff or withdrawal", () => {
    const id = "doubao-seedream-5-5", specific = entry(id, "default ¥0.12/张", { status: "unknown", operation: "image.generate" });
    const broad = entry(id, "", { checkedAt: later });
    const published = { kind: "per-image" as const, currency: "CNY", billingUnit: "image" as const, unitAmount: .12, confidence: "exact" as const, checkedAt: later, sourceUrl: cangyuanPricingUrl };
    expect(currentCangyuanPriceScopes([specific, broad], published)).toEqual([broad]);
    for (const changed of [{ sourceKey: "other" }, { sourceUrl: "https://other.invalid/pricing" }, { checkedAt: later }, { label: "default ¥0.16/张" },
      { unpublishedCycles: 1 }, { conditionStates: { high: { status: "unknown" as const, unpublishedCycles: 1 } } }])
      expect(currentCangyuanPriceScopes([{ ...specific, ...changed }, broad], published)).toHaveLength(2);
  });
  it("compares both original Miaowu receipts and never promotes changed, stale or differently scoped observations", () => {
    const id = "GPT-image-2", site = "https://api.miaowuai.store", publicUrl = site + "/api/pricing", url = site + "/v1/dream/model_schema?model=" + id;
    const publicLabel = "1080p $0.00714285714286/次";
    const published = entry(id, publicLabel, { sourceUrl: publicUrl });
    const schema = entry(id, "¥0.05/次", { sourceUrl: url, sourceKey: "schema", operation: "image.generate" });
    const m = (e: CatalogPriceEntry): ModelDescriptor => ({ id, name: id, operations: ["image.generate","image.edit"], metadata: {
      marketplaceGroup: "default", priceStatus: "conflict", supplierPriceConflict: true, priceSource: "supplier-catalog", imageSchemaStatus: "live",
      imageSchemaSourceUrl: url, catalogPriceEvidence: { schemaVersion: 1, status: "published", entries: [e, schema] } } });
    const offer: GroupModel = { id, capability: "image", metadata: { officialCatalogPriceGroupVerified: true,
      miaowuCatalogPricing: { kind: "per-request", billingUnit: "request", currency: "USD", checkedAt: earlier, sourceUrl: publicUrl,
        confidence: "exact", tiers: [{ id: "1080p", label: "1080p", dimension: "resolution", value: "1080p", price: .05 / 7 }] } } };
    const restored = recoverMiaowuImageTariff(m(published), "default", offer);
    expect(selectModelQuote(restored, { resolution: "1080p" }).amount).toBe(.05);
    expect(selectModelQuote(restored, { resolution: "2K" }).amount).toBeUndefined();
    for (const other of [{ ...published, label: "1080p $0.08/次" }, { ...published, checkedAt: later }, { ...published, sourceUrl: "https://other.invalid/pricing" }]) {
      const model = m(other); expect(recoverMiaowuImageTariff(model, "default", offer)).toBe(model);
    }
    const model = m(published); expect(recoverMiaowuImageTariff(model, "vip", offer)).toBe(model);
  });
  it("recovers both Seedream tiers when the public receipt replaces a single-tier observation", () => {
    const id = "seedream_5.5", base = "https://api.miaowuai.store", publicUrl = base + "/api/pricing", schemaUrl = base + "/v1/dream/model_schema?model=" + id;
    const publicAt = "2026-11-26T02:16:20Z", schemaAt = "2026-11-26T02:16:35Z";
    const offer = entry(id, "2K $0.0114285714286/次", { sourceUrl: publicUrl, checkedAt: "2026-11-25T02:08:57Z" });
    const schema = entry(id, "¥0.06–0.08/次", { sourceUrl: schemaUrl, checkedAt: "2026-11-26T02:33:59Z", sourceKey: "schema", operation: "image.generate" });
    const model: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], metadata: { marketplaceGroup: "default",
      priceStatus: "conflict", supplierPriceConflict: true, priceSource: "supplier-catalog", imageSchemaStatus: "live", imageSchemaSourceUrl: schemaUrl,
      catalogPriceEvidence: { schemaVersion: 1, status: "published", entries: [offer, schema] } } };
    const price: StructuredModelPricing = { kind: "per-request", currency: "CNY", billingUnit: "request", checkedAt: publicAt, sourceUrl: publicUrl,
      confidence: "exact", tiers: [{ id: "2K", label: "2K", dimension: "resolution", value: "2K", price: .08 }, { id: "1080p", label: "标准", dimension: "resolution", value: "1080p", price: .06 }] };
    const published = { id, capability: "image" as const, pricing: { ...price, sourceUrl: schemaUrl, checkedAt: schemaAt },
      metadata: { marketplaceGroup: "default", imageSchemaStatus: "live", imageSchemaSourceUrl: schemaUrl, imageSchemaCheckedAt: schemaAt,
        miaowuCatalogPricing: price, officialCatalogPriceGroupVerified: true, miaowuSchemaUsdExchangeRate: 7 } };
    const result = recoverMiaowuImageTariff(model, "default", published);
    expect(["1080p", "2K", "4K"].map(resolution => selectModelQuote(result, { resolution }).amount)).toEqual([.06, .08, undefined]);
    expect(recoverMiaowuImageTariff(model, "vip", published)).toBe(model);
    expect(recoverMiaowuImageTariff(model, "default", { ...published, pricing: { ...published.pricing, tiers: price.tiers!.slice(0, 1) } })).toBe(model);
  });
  it("exposes dynamic published settlement rates and their evidence without a generation estimate", () => {
    const { read } = setup("doubao-seedream-5-5-261028", "按条件/用量计费，详见供应商规则");
    const current = read();
    expect(current.pricing).toBeUndefined();
    expect(selectModelQuote(current).estimatePricing).toBeUndefined();
    expect(modelPriceEvidenceRows(current)[0]).toMatchObject({ kind: "published", amount: "≤261万像素 ¥0.1/张 · >261万像素 ¥0.2/张 + 参考图 ¥0.04/张", checkedAt, sourceUrl: cangyuanPricingUrl });
  });
});
