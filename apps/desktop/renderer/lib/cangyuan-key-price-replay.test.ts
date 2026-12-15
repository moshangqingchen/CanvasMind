import { describe, expect, it } from "vitest";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { cangyuanCurrentPricing, type ModelDescriptor } from "@super-canvas/providers";
import { mediaPricingLabel, selectModelQuote } from "@super-canvas/providers/media-billing";
import { reduceCatalogPrices, type CatalogPriceEntry, type CatalogPriceState } from "./catalog-price-observations";
import { cangyuanPricingUrl } from "./cangyuan-price-scopes";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { CatalogReadObservation } from "./catalog-read-contracts";

const previousAt = "2026-12-02T10:14:12.216Z", checkedAt = "2026-12-02T10:31:44.972Z";
const expression = '(param("hd")==true||param("hd")=="true"||has(param("prompt"),"--hd"))?(!(param("speed")=="fast"||has(param("prompt"),"--fast"))?tier("hd-relax",n*0.39):tier("hd-fast",n*0.49)):(!(param("speed")=="fast"||has(param("prompt"),"--fast"))?tier("relax",n*0.29):tier("fast",n*0.39))';
const operations: ModelDescriptor["operations"] = ["image.generate", "image.edit"];
function fixture(group = "IMAGE", rateExpression = expression) {
  const model: ModelDescriptor = { id: "midjourney", name: "midjourney", operations };
  const tariff = cangyuanCurrentPricing(model.id, rateExpression, 1, checkedAt)!;
  tariff.evidence = { sourceKey: "account-pricing", status: "published", checkedAt, sourceUrl: cangyuanPricingUrl,
    operations, dependencies: { supplierGroup: group, requestCount: 1, groupRatio: 1 } };
  const conn = { id: "key", config: { supplierId: "supplier", modelGroup: group, baseUrl: "https://ai.cangyuansuanli.cn",
    modelCatalogModels: [model] } } as unknown as ProviderConnectionRecord;
  const offer = { ...model, pricing: tariff, priceLabel: mediaPricingLabel(tariff),
    metadata: { priceStatus: "published", priceSource: "supplier-catalog" } };
  const supplier = { id: "supplier", siteUrl: conn.config.baseUrl, catalog: { groups: [{ id: group, source: "catalog",
    status: "available", models: [offer] }] } } as unknown as SupplierRecord;
  const state: CatalogPriceState = { schemaVersion: 1, connectionId: "key", identityEpoch: "epoch", groupIdentity: "name:"+group, entries: {} };
  const entry: CatalogPriceEntry = { sourceKey: "account-pricing", modelId: model.id, conditionKey: "tariff", status: "published",
    checkedAt: previousAt, sourceUrl: cangyuanPricingUrl, label: "按条件/用量计费，详见供应商规则", scopePriority: 1, unpublishedCycles: 0, lastDispatchSeq: 33, history: [] };
  state.entries.a = entry;
  state.entries.b = { ...entry, operation: "image.generate", status: "unknown" };
  state.entries.c = { ...entry, sourceKey: "anonymous-pricing", operation: "image.generate", scopePriority: 0 };
  const run = (prior: CatalogPriceState = state, models = [model]) => reduceCatalogPrices(prior, { connection: conn, supplier,
    models, observations: [], identityEpoch: "epoch", mode: "daily", observedAt: "2026-12-02T11:00:00.000Z" });
  return { state, conn, model, offer, tariff, supplier, run };
}

describe("Cangyuan Midjourney saved group tariff and legacy Key receipts", () => {
  it.each(["IMAGE", "全模型-无claude/gpt"])("replays the three-speed offer for %s into both canvas operations", group => {
    const current = '(param("speed") == "turbo" || has(param("prompt"), "--turbo")) ? tier("turbo", n * 0.59) : (param("speed") == "fast" || has(param("prompt"), "--fast")) ? tier("fast", n * 0.49) : tier("relax", n * 0.39)';
    const { run } = fixture(group, current);
    const snapshot = run();
    for (const state of [snapshot, run(snapshot.state, snapshot.models)]) {
      for (const operation of operations) {
        const model = state.models[0]!;
        expect(selectModelQuote(model, { speed: "turbo" }, { operation }).amount).toBe(.59);
        expect(selectModelQuote(model, { speed: "fast", prompt: "海面 --hd" }, { operation }).amount).toBe(.49);
      }
    }
  });
  it.each(["IMAGE", "全模型-无claude/gpt"])("recovers both operations in %s at the original sample time and survives replay", group => {
    const { run, offer } = fixture(group);
    const first = run();
    const repeated = run(first.state, first.models);
    for (const result of [first, repeated]) {
      const m = result.models[0]!;
      expect(m.metadata).toMatchObject({ priceStatus: "published", priceCheckedAt: checkedAt, priceLabel: offer.priceLabel, catalogUnavailablePriceOperations: [] });
      expect(m.pricing?.evidence).toMatchObject({ operations, sourceKey: "account-pricing", dependencies: { supplierGroup: group } });
      expect(Object.values(result.state.entries)).toHaveLength(3);
      for (const operation of operations) {
        for (const [params, amount] of [[{},.29],[{speed:"fast"},.39],[{hd:true},.39],[{prompt:"test --hd --fast"},.49]] as const)
          expect(selectModelQuote(m, params, { operation }).amount).toBe(amount);
      }
    }
  });
  it.each([
    { status: "explicit-unpublished" as const, unpublishedCycles: 3 }, { unpublishedCycles: 1 },
    { conflict: true, checkedAt: "2026-12-02T11:00:00.000Z" }, { checkedAt: "2026-12-02T11:00:00.000Z" },
    { sourceUrl: "https://another.invalid/api/pricing" }, { conditionStates: { fast: { status: "unknown" as const, unpublishedCycles: 1 } } },
    { scopePriority: 2 }, { label: "new tariff under review" }
  ])("preserves scoped contrary evidence %o", contrary => {
    const { state, run } = fixture();
    Object.assign(state.entries.b!, contrary);
    expect(run().models[0]?.pricing).toBeUndefined();
  });
  it("applies three later explicit withdrawals to a previously repaired Key and never revives the retired offer on reopen", () => {
    const { run, conn, supplier } = fixture(), scope = catalogConnectionScopes(conn, supplier);
    let current = run();
    expect(current.models[0]?.pricing).toBeDefined();
    for (let day = 1; day <= 3; day++) {
      const observedAt = new Date(Date.parse(checkedAt) + day * 86_400_000).toISOString();
      const fact: CatalogReadObservation = { receipt: { spec: { ...catalogReadItem("pricing", cangyuanPricingUrl, "price", scope.account, scope.apply),
        sourceKey: "account-pricing" }, context: { runId: "daily-" + day, observationCycleId: "daily-" + day,
          identityEpoch: "epoch", dispatchSeq: 33 + day }, checkedAt: observedAt, status: "succeeded", complete: true, freshness: "live",
        coverage: { domain: "price-fragment", modelIds: ["midjourney"], groupIdentities: ["name:IMAGE"], exhaustive: true } },
        facts: { models: [], priceStates: [{ modelId: "midjourney", groupIdentity: "name:IMAGE", state: "explicit-unpublished" }] } };
      current = reduceCatalogPrices(current.state, { connection: conn, supplier, models: current.models, observations: [fact],
        identityEpoch: "epoch", mode: "daily", observedAt });
    }
    const withdrawn = Object.values(current.state.entries).find(entry => !entry.operation && entry.sourceKey === "account-pricing");
    expect(withdrawn).toMatchObject({ status: "explicit-unpublished", unpublishedCycles: 3 });
    expect(withdrawn?.pricing).toBeUndefined();
    expect(run(current.state, current.models).models[0]?.pricing).toBeUndefined();
  });
  it("only joins the exact supplier, group, model, published offer and dual-operation evidence", () => {
    for (const mutate of [
      (f: ReturnType<typeof fixture>) => { f.tariff.evidence!.dependencies = { ...f.tariff.evidence!.dependencies, supplierGroup: "VIDEO" }; },
      (f: ReturnType<typeof fixture>) => { f.tariff.evidence!.operations = ["image.generate"]; },
      (f: ReturnType<typeof fixture>) => { f.supplier.catalog.groups[0]!.status = "missing"; },
      (f: ReturnType<typeof fixture>) => { f.conn.config.baseUrl = "https://other.invalid"; },
      (f: ReturnType<typeof fixture>) => { f.model.id = "Midjourney-v8.2"; },
    ]) {
      const value = fixture(); mutate(value);
      expect(value.run().models[0]?.pricing).toBeUndefined();
    }
  });
});
