import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor, StructuredModelPricing } from "@super-canvas/providers";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { modelEstimatedCost, modelPriceSummary } from "./model-display";
import { reduceCatalogPrices, type CatalogPriceState } from "./catalog-price-observations";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { CatalogReadObservation } from "./catalog-read-contracts";

const source = "https://api.3365api.cn/api/pricing";
const beforeAt = "2026-10-24T06:02:13.610Z", currentAt = "2026-10-26T05:03:29.843Z";
const examples = [["grok-imagine-image", .5, "$0.50 / 请求", "$0.5/请求"],
  ["grok-imagine-image-quality", .65, "$0.65 / 请求", "$0.65/请求"]] as const;
function fixture(id: string, amount: number, oldLabel: string, newLabel: string) {
  const pricing: StructuredModelPricing = { kind: "per-request", currency: "USD", unitAmount: amount, billingUnit: "request",
    sourceUrl: source, checkedAt: beforeAt, confidence: "exact" };
  const old: ModelDescriptor = { id, name: id, operations: ["image.generate"], pricing,
    metadata: { protocolEvidence: "paid-test", protocol: "openai-images", fixedOutputCount: 1, priceLabel: oldLabel } };
  const connection: ProviderConnectionRecord = { id: "original-existing-key", name: "Original connection", provider: "rest",
    config: { baseUrl: "https://api.3365api.cn", modelGroup: "图片视频模型综合分组", modelCatalogModels: [old] as never }, createdAt: beforeAt, updatedAt: beforeAt };
  const scopes = catalogConnectionScopes(connection);
  const observation: CatalogReadObservation = { receipt: {
    spec: catalogReadItem("pricing", source, "price", scopes.anonymous, scopes.apply),
    context: { runId: "new-free-read", observationCycleId: "new-free-read", identityEpoch: "original-source-epoch", dispatchSeq: 200 },
    checkedAt: currentAt, status: "succeeded", complete: true, freshness: "live",
    coverage: { domain: "price-fragment", modelIds: [id], groupIdentities: [scopes.apply.groupIdentity!], exhaustive: true },
  }, facts: { models: [{ id, name: id, operations: ["image.generate"], metadata: { priceLabel: newLabel } }] } };
  const run = (previous?: CatalogPriceState) => reduceCatalogPrices(previous, { connection, models: connection.config.modelCatalogModels as unknown as ModelDescriptor[],
    observations: [observation], identityEpoch: "original-source-epoch", mode: "daily", observedAt: currentAt });
  return { pricing, old, connection, observation, run };
}

describe("equivalent official request quote preserves structured prices", () => {
  it.each(examples)("keeps %s numeric quote and paid protocol across formatting-only catalogue reads", (id, amount, oldLabel, newLabel) => {
    const f = fixture(id, amount, oldLabel, newLabel), original = structuredClone(f.old);
    const result = f.run(), current = result.models[0]!;
    expect(current.pricing).toMatchObject({ kind: "per-request", currency: "USD", unitAmount: amount, billingUnit: "request", sourceUrl: source,
      checkedAt: currentAt, evidence: { status: "published", operations: ["image.generate"] } });
    expect(selectModelQuote(current).amount).toBe(amount);
    expect(modelPriceSummary(current, {})).toBe(`${amount} USD / 次`);
    expect(modelEstimatedCost(current, {})).toBe(`${amount} USD`);
    expect(current.operations).toEqual(original.operations);
    expect(current.metadata?.protocolEvidence).toBe("paid-test");
    expect(current.metadata?.protocol).toBe(original.metadata?.protocol);
    expect(f.old).toEqual(original);
    expect(result.changes).toEqual([]);
  });

  it.each(examples)("recovers %s from same scoped numeric history through a new equivalent official observation", (id, amount, oldLabel, newLabel) => {
    const f = fixture(id, amount, oldLabel, newLabel), seeded = f.run();
    const entry = Object.values(seeded.state.entries)[0]!;
    entry.history = [{ pricing: structuredClone(f.pricing), label: oldLabel, checkedAt: beforeAt, sourceUrl: source }];
    delete entry.pricing;
    entry.lastDispatchSeq = 100;
    const missing = { ...f.old, pricing: undefined, metadata: { ...f.old.metadata, priceLabel: newLabel, priceSource: "supplier-catalog" } };
    f.connection.config.modelCatalogModels = [missing] as never;
    const restored = f.run(seeded.state), current = restored.models[0]!;
    expect(modelEstimatedCost(current, {})).toBe(`${amount} USD`);
    expect(Object.values(restored.state.entries)[0]?.history).toEqual(expect.arrayContaining(entry.history));
    expect(current.metadata?.protocolEvidence).toBe("paid-test");
    f.connection.config.modelCatalogModels = JSON.parse(JSON.stringify(restored.models)) as never;
    expect(f.run(restored.state).models[0]?.pricing).toEqual(current.pricing);
  });

  it("does not infer a numeric price from changed, conditional, metered or ambiguous prose", () => {
    for (const label of ["$0.6/请求", "$0.5/秒", "$0.5/张", "$0.5/1M", "$0.5起/请求", "约$0.5/请求", "$0.5–0.65/请求", "$0.5/请求 · 4K另计", "¥0.5/请求"]) {
      const result = fixture("grok-imagine-image", .5, "$0.50 / 请求", label).run();
      expect(result.models[0]?.pricing, label).toBeUndefined();
      expect(modelEstimatedCost(result.models[0], {}), label).toBeUndefined();
    }
    const f = fixture("grok-imagine-image", .5, "$0.50 / 请求", "$0.5/请求");
    f.old.pricing!.sourceUrl = "https://other.invalid/api/pricing";
    expect(f.run().models[0]?.pricing).toBeUndefined();
  });

  it("does not revive an explicitly withdrawn, conflicting, measured or different-operation tariff", () => {
    for (const change of [
      (f: ReturnType<typeof fixture>) => { f.observation.facts.models[0]!.metadata = { ...f.observation.facts.models[0]!.metadata, supplierPriceConflict: true }; },
      (f: ReturnType<typeof fixture>) => { f.observation.facts.models[0]!.metadata = { ...f.observation.facts.models[0]!.metadata, catalogPricePresence: "explicit-unpublished" }; },
      (f: ReturnType<typeof fixture>) => { f.old.metadata = { ...f.old.metadata, priceSource: "generated-result", measuredPrice: { amount: .5, requestId: "original-paid-task" } }; },
      (f: ReturnType<typeof fixture>) => { f.old.pricing!.evidence = { sourceKey: "legacy", checkedAt: beforeAt, status: "published", operations: ["image.edit"] }; },
    ]) {
      const f = fixture("grok-imagine-image", .5, "$0.50 / 请求", "$0.5/请求"); change(f);
      expect(f.run().models[0]?.pricing).toBeUndefined();
    }
  });

  it.skipIf(!process.env.CATALOG_QUOTE_REPLAY_DATABASE)("replays the actual stopped126 source and recovers both existing-Key tariffs without any network or profile write", async () => {
    const moduleUrl = pathToFileURL(resolve("../../../.codex-logs/2026-10-17-supplier-protocol-repair/profile-safety-lib.mjs")).href;
    const { stableLogicalRead } = await import(/* @vite-ignore */ moduleUrl);
    const snapshot = await stableLogicalRead(process.env.CATALOG_QUOTE_REPLAY_DATABASE) as { sha256: string;
      db: { connections: ProviderConnectionRecord[]; suppliers: SupplierRecord[] };
      catalog: { states: Map<string, { entries: Record<string, unknown>; identityEpoch: string }> } };
    expect(snapshot.sha256).toBe(process.env.CATALOG_QUOTE_REPLAY_SHA256);
    const connection = snapshot.db.connections.find(c => c.name === "赛博阿飞 API · 图片视频模型综合分组")!;
    const supplier = snapshot.db.suppliers.find(s => s.id === connection.config.supplierId)!;
    const pipeline = snapshot.catalog.states.get(`supplierCatalogPipeline:${supplier.id}`)!;
    const state = pipeline.entries[`prices:${connection.id}`] as CatalogPriceState;
    const rows = Object.entries(pipeline.entries).filter(([key, value]) => key.startsWith("fact:") &&
      (value as CatalogReadObservation).receipt?.spec.sourceUrl === source && (value as CatalogReadObservation).receipt.status === "succeeded")
      .map(([, value]) => structuredClone(value) as CatalogReadObservation);
    expect(rows.length).toBeGreaterThan(0);
    let seq = Math.max(...Object.values(state.entries).map(e => e.lastDispatchSeq)) + 1;
    for (const row of rows) { row.receipt.context.dispatchSeq = seq++; row.receipt.context.identityEpoch = pipeline.identityEpoch; }
    const saved = (connection.config.modelCatalogModels as unknown as ModelDescriptor[]).filter(m => examples.some(([id]) => id === m.id));
    expect(saved).toHaveLength(2); expect(saved.every(m => m.pricing === undefined)).toBe(true);
    const result = reduceCatalogPrices(state, { connection, supplier, models: saved, observations: rows,
      identityEpoch: pipeline.identityEpoch, mode: "daily", observedAt: currentAt });
    const quotes = examples.map(([id, amount]) => {
      const restored = result.models.find(m => m.id === id)!;
      expect(selectModelQuote(restored).amount).toBe(amount);
      expect(modelEstimatedCost(restored, {})).toBe(`${amount} USD`);
      expect(restored.operations).toEqual(saved.find(m => m.id === id)!.operations);
      expect(restored.parameters).toEqual(saved.find(m => m.id === id)!.parameters);
      expect(restored.metadata?.protocolEvidence).toBe("paid-test");
      return { id, amount, cost: modelEstimatedCost(restored, {}), sourceUrl: restored.pricing?.sourceUrl, status: restored.pricing?.evidence?.status };
    });
    expect((await stableLogicalRead(process.env.CATALOG_QUOTE_REPLAY_DATABASE)).sha256).toBe(snapshot.sha256);
    writeFileSync(resolve("../../../.codex-temp/supplier-update-20261025/installed-sync/afei-price-pure-replay.json"), JSON.stringify({
      sourceDatabaseSha256: snapshot.sha256, quotes, sourceObservations: rows.length, noNetwork: true, noProfileWrite: true, passed: true,
    }, null, 2));
  });
});
