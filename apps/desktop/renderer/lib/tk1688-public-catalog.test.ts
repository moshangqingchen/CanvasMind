import { describe, expect, it, vi } from "vitest";
import { parseTk1688Marketplace, type ModelDescriptor, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn(async () => null) }));
vi.mock("./supplier-site-session", () => ({ openSupplierSiteSession: vi.fn(async () => undefined), supplierSiteLoginCacheIdentity: vi.fn(() => null) }));
import { mergeTk1688ModelInventory } from "./tk1688-catalog";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";

const ids = ["tx2.0-480p", "tx2.0-720p", "tx2.0-1080p", "tx2.0f-720p", "tx2.5-480p", "tx2.5-720p", "tx2.5-1080p"];
const rates = [.052253, .114956, .289132, .092314, .076637, .174175, .433697];
const checkedAt = "2026-10-29T11:20:00Z", sourceUrl = "https://tk1688.com";
const keys: ModelDescriptor[] = ids.map(id => ({ id, name: id, provider: "openai", operations: [] }));
const items = ids.map((base_model, index) => ({ base_model, alias: `${base_model}@s56c673`, charge_type: "per_second",
  input_price_usd: rates[index], status: "active", channel_alive: true, description: base_model.startsWith("tx2.5") ? "SD2.5官渠" : "SD2.0官渠" }));
const market = (rows = items) => ({ success: true, data: { items: rows, total: rows.length } });
const status = { success: true, data: { payment_fx_rate_cny_per_usd: 6.8896, platform_markup_percent: 20 } };
function publicCatalog(rows = items): SupplierCatalogDiscovery {
  const models = parseTk1688Marketplace(market(rows), status, { checkedAt }).models;
  return { kind: "newapi", status: "live", complete: true, checkedAt, groups: [{ id: "vip", label: "vip", source: "catalog",
    models: models.map(model => ({ id: model.id, capability: "video", metadata: { ...model.metadata,
      tk1688Parameters: model.parameters, tk1688Pricing: model.pricing }, limits: model.limits, inputKinds: model.inputKinds, outputKinds: model.outputKinds })) }] };
}

describe("Tk1688 public-price enrichment preserves Key permission", () => {
  it("does not lend a public smart image aggregate tariff to a bare Key when account visibility is unavailable", () => {
    const id = "gpt-image-2.5-flare", bare: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"] };
    const rows = [{ base_model: id, alias: id + "@s1c1", charge_type: "per_request", input_price_usd: .01,
      status: "active", channel_alive: true }, { base_model: id, alias: id + "@s2c2", charge_type: "per_request", input_price_usd: .02,
      status: "active", channel_alive: true }];
    const result = mergeTk1688ModelInventory([bare], market(rows as typeof items), status);
    expect(result).toHaveLength(1);expect(result[0]?.pricing).toBeUndefined();
    expect(result[0]?.metadata?.priceLabel).toBe("价格未公布");
    const old = { ...bare, pricing: { kind: "per-request" as const, currency: "CNY", unitAmount: 2, confidence: "snapshot" as const, checkedAt } };
    expect(mergeTk1688ModelInventory([old], market(rows as typeof items), status)[0]?.pricing).toEqual(old.pricing);
  });
  it("preserves the seven actual merchant intersections and their per-second quotes across save/readback", () => {
    const joined = mergeTk1688ModelInventory(keys, market(), status, { accountModelIds: items.map(row => row.alias), checkedAt });
    const source = structuredClone(joined);
    // A public same-family offer that this account cannot use must not replace
    // the restricted smart price or eligible alias list.
    const catalog = publicCatalog([...items, { ...items[0]!, alias: `${ids[0]}@s99c999`, input_price_usd: .001 }]);
    const rebound = applySupplierCatalogPrices(JSON.parse(JSON.stringify(joined)), "vip", catalog, sourceUrl);
    expect(rebound.map(model => model.id)).toEqual(ids.flatMap(id => [id]).concat(items.map(row => row.alias)));
    for (const [index, id] of ids.entries()) for (const fullId of [id, `${id}@s56c673`]) {
      const model = rebound.find(model => model.id === fullId)!;
      const original = source.find(model => model.id === fullId)!;
      expect(model.parameters).toEqual(original.parameters);
      expect(model.pricing).toEqual(original.pricing);
      expect(model.pricing).toMatchObject({ kind: "per-second", currency: "CNY", billingUnit: "second" });
      expect(model.pricing?.unitAmount).toBeCloseTo(rates[index]! * 6.8896, 8);
      expect(model.metadata).toMatchObject({ tk1688CatalogStale: false, tk1688PermissionSource: "key-inventory+account-inventory+marketplace" });
      if (fullId === id) expect(model.metadata?.tk1688EligibleMerchantAliases).toEqual([`${id}@s56c673`]);
      expect(selectModelQuote(model).estimatePricing).toEqual(model.pricing);
    }
    expect(joined).toEqual(source);
  });

  it("does not promote a failed account join to current or grant missing aliases from a complete public feed", () => {
    const partial = mergeTk1688ModelInventory(keys, market(), status, { checkedAt });
    const rebound = applySupplierCatalogPrices(partial, "vip", publicCatalog(), sourceUrl);
    expect(rebound.map(model => model.id)).toEqual(ids);
    for (const model of rebound) {
      expect(model.metadata).toMatchObject({ tk1688CatalogStale: true, priceStatus: "partial", tk1688PermissionSource: "key-inventory+marketplace" });
      expect(model.metadata?.catalogMembershipDerivation).toBeUndefined();
      expect(selectModelQuote(model).estimatePricing).toBeUndefined();
    }
  });

  it("does not invent a numeric Key quote for a raw Key-only descriptor or lose pipeline membership witnesses", () => {
    const raw = applySupplierCatalogPrices(keys, "vip", publicCatalog(), sourceUrl);
    expect(raw.every(model => model.pricing === undefined && model.metadata?.tk1688CatalogStale === true)).toBe(true);
    const joined = mergeTk1688ModelInventory(keys, market(), status, { accountModelIds: items.map(row => row.alias), checkedAt });
    const proof = { kind: "tk1688-three-way", observationCycleId: "same-cycle", key: { checkedAt }, account: { checkedAt }, marketplace: { checkedAt } };
    joined[0]!.metadata = { ...joined[0]!.metadata, catalogMembershipDerivation: proof };
    expect(applySupplierCatalogPrices(joined, "vip", publicCatalog(), sourceUrl)[0]!.metadata?.catalogMembershipDerivation).toEqual(proof);
  });
});
