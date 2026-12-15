import { describe, expect, it } from "vitest";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { collectCatalogDedicatedContracts } from "./catalog-dedicated-contracts";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { CatalogReadObservation } from "./catalog-read-contracts";

const names: Record<string, string> = { "4": "生图-openai-codex-按次", "6": "生图-openai-codex-token计费", "19": "AZURE-openai", "24": "生图-openai-adb-token计费", "35": "生图-openai-adb-image2.5专属" };
const at = "2026-11-11T10:00:00.000Z";
function fixture(group: string, id: string) {
  const connection: ProviderConnectionRecord = { id: `offline-${group}`, name: "offline", provider: "weai", encryptedSecret: "synthetic-only", createdAt: at, updatedAt: at,
    config: { supplierKey: "weai", baseUrl: "https://asian-acc.we-token.cc/v1", usage: "canvas", modelScanStatus: "stale", scannedModelIds: ["gpt-image-2"],
      accountKeyGroupId: group, accountKeyGroup: names[group], modelGroup: names[group] } };
  const model: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], inputKinds: ["text", "image"], outputKinds: ["image"] };
  const scopes = catalogConnectionScopes(connection);
  const observed: CatalogReadObservation = { receipt: { spec: catalogReadItem("key-models", "https://asian-acc.we-token.cc/v1/models", "key-membership", scopes.key, scopes.apply, true),
    context: { identityEpoch: "epoch", observationCycleId: "cycle", runId: "offline", dispatchSeq: 1 }, status: "succeeded", complete: true, freshness: "live", checkedAt: at,
    coverage: { domain: "key-list", modelIds: [id], exhaustive: true } }, facts: { models: [model] } };
  const options = { identityEpoch: "epoch", observationCycleId: "cycle", membershipModelIds: [id] };
  return { connection, model, observed, options };
}
describe("fresh scoped Key context for exact native contracts", () => {
  it.each(Object.keys(names).flatMap(group => ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"].map(id => [group, id])))
    ("binds WeAI stable group %s / %s using current Key evidence instead of yesterday's IDs", (group, id) => {
      const f = fixture(group!, id!);
      const result = collectCatalogDedicatedContracts(f.connection, undefined, [f.model], [f.observed], f.options);
      expect(result.nativeModels[0]?.metadata?.catalogNativeContract).toMatchObject({ adapter: "weai-images" });
      expect(result.nativeModels[0]?.metadata?.canvasRunnable).toBe(true);
      expect(f.connection.config.scannedModelIds).toEqual(["gpt-image-2"]);
    });
  it("does not borrow stale cycle, source, group, Key or account credentials", () => {
    const f = fixture("24", "gpt-image-2.6-flare");
    const receipts = [
      { ...f.observed, receipt: { ...f.observed.receipt, freshness: "unread" as const } },
      { ...f.observed, receipt: { ...f.observed.receipt, context: { ...f.observed.receipt.context, observationCycleId: "old" } } },
      { ...f.observed, receipt: { ...f.observed.receipt, spec: { ...f.observed.receipt.spec, applyScope: { ...f.observed.receipt.spec.applyScope, groupIdentity: "site-id:19" } } } },
      { ...f.observed, receipt: { ...f.observed.receipt, spec: { ...f.observed.receipt.spec, authScope: { ...f.observed.receipt.spec.authScope, principalRef: "other-key" } } } },
      { ...f.observed, receipt: { ...f.observed.receipt, spec: { ...f.observed.receipt.spec, authScope: { ...f.observed.receipt.spec.authScope, kind: "site-account" as const } } } },
    ];
    for (const receipt of receipts) expect(collectCatalogDedicatedContracts(f.connection, undefined, [f.model], [receipt], f.options).nativeModels).toEqual([]);
    const wrong = { ...f.connection, config: { ...f.connection.config, accountKeyGroupId: "23" } };
    expect(collectCatalogDedicatedContracts(wrong, undefined, [f.model], [f.observed], f.options).nativeModels).toEqual([]);
  });
  it("keeps complete IDs aligned when the native binder filters text from a mixed Key directory", () => {
    const f = fixture("24", "gpt-image-2.6-flare"), text: ModelDescriptor = { id: "gpt-6.1-sol", name: "text", operations: [], inputKinds: ["text"], outputKinds: ["text"], metadata: { catalogCapability: "text", outputKindsSource: "declared" } };
    const flare: ModelDescriptor = { ...f.model, pricing: { kind: "per-request", billingUnit: "request", currency: "USD", unitAmount: .075, checkedAt: at, confidence: "exact" } },
      sunburst: ModelDescriptor = { ...f.model, id: "gpt-image-2.6-sunburst", name: "original Sunburst", pricing: { kind: "per-request", billingUnit: "request", currency: "USD", unitAmount: .085, checkedAt: at, confidence: "exact" } };
    const rows = [text, flare, sunburst], observed = { ...f.observed, facts: { models: rows }, receipt: { ...f.observed.receipt,
      coverage: { domain: "key-list" as const, modelIds: rows.map(model => model.id), exhaustive: true } } };
    const result = collectCatalogDedicatedContracts(f.connection, undefined, rows, [observed], { ...f.options, membershipModelIds: rows.map(model => model.id) });
    expect(result.models.map(model => model.id)).toEqual(rows.map(model => model.id));
    expect(new Set(result.models.map(model => model.id)).size).toBe(rows.length);
    expect(result.nativeModels.map(model => model.id)).toEqual([flare.id, sunburst.id]);
    expect(result.models[0]?.outputKinds).toEqual(["text"]);
    expect(result.models[0]?.metadata?.catalogNativeContract).toBeUndefined();
    expect(result.models[1]?.metadata?.catalogNativeContract).toMatchObject({ adapter: "weai-images" });
    for (const original of rows) {
      const returned = result.models.find(model => model.id === original.id)!;
      expect(returned.name).toBe(original.name);expect(returned.pricing).toEqual(original.pricing);
    }
  });
});
