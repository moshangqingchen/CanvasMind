import { describe, expect, it } from "vitest";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { collectCatalogDedicatedContracts } from "./catalog-dedicated-contracts";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { modelEstimatedQuote } from "./model-display";

describe("November 11 live catalog projection", () => {
  it.each(["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"])("keeps exact Mikoto %s usable after refresh", id => {
    const checkedAt = "2026-11-11T08:00:00Z";
    const connection: ProviderConnectionRecord = { id: "offline", name: "fixture", provider: "openai", encryptedSecret: "offline-only", createdAt: checkedAt, updatedAt: checkedAt,
      config: { supplierKey: "mikoto", baseUrl: "https://api.mikoto.vip/v1", accountKeyGroupId: "39", modelGroup: "gpt-image-2.5", usage: "canvas", modelScanStatus: "live", scannedModelIds: [id] } };
    const model: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], inputKinds: ["text", "image"], outputKinds: ["image"] };
    const scopes = catalogConnectionScopes(connection), options = { identityEpoch: "epoch", observationCycleId: "cycle", membershipModelIds: [id] };
    const observed: CatalogReadObservation = { receipt: { spec: catalogReadItem("key-models", "https://api.mikoto.vip/v1/models", "key-membership", scopes.key, scopes.apply, true),
      context: { ...options, runId: "offline", dispatchSeq: 1 }, status: "succeeded", complete: true, freshness: "live", checkedAt,
      coverage: { domain: "key-list", exhaustive: true, modelIds: [id] } }, facts: { models: [model] } };
    const result = collectCatalogDedicatedContracts(connection, undefined, [model], [observed], options);
    expect(result.nativeModels[0]?.metadata?.catalogNativeContract).toMatchObject({ adapter: "mikoto-images" });
    expect(result.nativeModels[0]?.metadata?.canvasRunnable).toBe(true);
    const other = { ...connection, config: { ...connection.config, baseUrl: "https://unrelated.example/v1" } };
    expect(collectCatalogDedicatedContracts(other, undefined, [model], [observed], options).nativeModels).toEqual([]);
  });
  it("multiplies the new per-image rate by selected output count", () => {
    const model: ModelDescriptor = { id: "doubao-seedream-5-5-x", name: "fixture", operations: ["image.generate"],
      parameters: [{ key: "n", label: "count", control: "number", valueType: "integer", min: 1, max: 10, default: 1 }],
      pricing: { kind: "per-image", billingUnit: "image", unitAmount: .19, currency: "CNY", checkedAt: "2026-11-11", confidence: "exact" } };
    expect(modelEstimatedQuote(model, { n: 3 })?.cost).toBe("0.57 CNY");
  });
  it.each(["grok-imagine-image-2.0", "grok-imagine-image-quality"])("projects the documented Tk %s contract only after exact Key membership", id => {
    const checkedAt = "2026-11-11T08:00:00Z";
    const connection: ProviderConnectionRecord = { id: "tk", name: "fixture", provider: "openai", encryptedSecret: "offline-only", createdAt: checkedAt, updatedAt: checkedAt,
      config: { supplierKey: "custom-tk", baseUrl: "https://api.tk1688.com/v1", usage: "canvas", modelScanStatus: "live", scannedModelIds: [id] } };
    const model: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], outputKinds: ["image"],
      parameters: [{ key: "quality", label: "legacy quality", control: "text" }, { key: "n", label: "legacy count", control: "number", max: 4 }],
      metadata: { tk1688Catalog: true } };
    const scopes = catalogConnectionScopes(connection), options = { identityEpoch: "epoch", observationCycleId: "cycle", membershipModelIds: [id] };
    const observed: CatalogReadObservation = { receipt: { spec: catalogReadItem("key-models", "https://api.tk1688.com/v1/models", "key-membership", scopes.key, scopes.apply, true),
      context: { ...options, runId: "offline", dispatchSeq: 1 }, status: "succeeded", complete: true, freshness: "live", checkedAt,
      coverage: { domain: "key-list", exhaustive: true, modelIds: [id] } }, facts: { models: [model] } };
    const result = collectCatalogDedicatedContracts(connection, undefined, [model], [observed], options);
    expect(result.nativeModels[0]?.metadata?.catalogNativeContract).toMatchObject({ adapter: "tk1688-grok-images" });
    expect(result.nativeModels[0]?.parameters?.find(p => p.key === "quality")).toBeUndefined();
    expect(result.nativeModels[0]?.parameters?.find(p => p.key === "n")?.max).toBe(128);
    expect(collectCatalogDedicatedContracts(connection, undefined, [model], [], options).nativeModels).toEqual([]);
    for (const metadata of [{ source: "manual" }, { protocolEvidence: "paid-test" }]) {
      const custom = { ...model, metadata };
      expect(collectCatalogDedicatedContracts(connection, undefined, [custom], [{ ...observed, facts: { models: [custom] } }], options).nativeModels).toEqual([]);
    }
  });
});
