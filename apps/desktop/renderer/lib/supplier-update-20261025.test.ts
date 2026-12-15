import { describe, expect, it, vi } from "vitest";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import { OpenAIImageAdapter, StaticConnectionResolver, type ModelDescriptor } from "@super-canvas/providers";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { collectCatalogDedicatedContracts } from "./catalog-dedicated-contracts";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import { emptyCatalogContractState } from "./catalog-contract-policy";
import type { CatalogReadObservation } from "./catalog-read-contracts";

const at = "2026-10-26T03:59:00Z";
const row = (id: string): ModelDescriptor => ({ id, name: id, operations: [], metadata: {} });
const connection = (): ProviderConnectionRecord => ({ id: "fri-current", name: "Current Fri MJ", provider: "openai", encryptedSecret: "fixture",
  createdAt: at, updatedAt: at, config: { baseUrl: "https://api.frimodel.com/v1", supplierKey: "frimodel", preset: "frimodel-openai-images",
    accountKeyGroup: "mj_image", modelGroup: "mj_image", usage: "canvas", modelScanStatus: "live", scannedModelIds: [] } });
function member(value: ProviderConnectionRecord, models: ModelDescriptor[]): CatalogReadObservation {
  const scopes = catalogConnectionScopes(value);
  return { receipt: { spec: catalogReadItem("key-models", "https://api.frimodel.com/v1/models", "key-membership", scopes.key, scopes.apply, true),
    context: { identityEpoch: "epoch", observationCycleId: "cycle", runId: "fixture", dispatchSeq: 1 }, status: "succeeded", complete: true,
    freshness: "live", checkedAt: at, coverage: { domain: "key-list", exhaustive: true, modelIds: models.map(m => m.id) } }, facts: { models } };
}

describe("supplier update native integration", () => {
  it("gives only fresh same-Key Fri MJ image operations a native route and keeps Describe as text", () => {
    const c = connection(), models = [row("mj_imagine"), row("mj_blend"), row("mj_describe")];
    const dedicated = collectCatalogDedicatedContracts(c, undefined, models, [member(c, models)], { identityEpoch: "epoch", observationCycleId: "cycle", membershipModelIds: models.map(m => m.id) });
    expect(dedicated.nativeModels.map(m => m.id)).toEqual(["mj_imagine", "mj_blend"]);
    const scopes = catalogConnectionScopes(c);
    const bound = bindScannedModelProtocols(c, dedicated.models, c, { catalogContracts: emptyCatalogContractState(), sourceId: scopes.apply.supplierSourceId,
      groupIdentity: scopes.apply.groupIdentity!, nativeModels: dedicated.nativeModels });
    expect(bound.models.find(m => m.id === "mj_imagine")?.metadata).toMatchObject({ canvasRunnable: true, imageSizePresetsForbidden: true });
    expect(bound.models.find(m => m.id === "mj_imagine")?.parameters?.some(p => p.key === "size")).toBe(false);
    const wrong = { ...c, config: { ...c.config, accountKeyGroup: "another-group", modelGroup: "another-group" } };
    expect(collectCatalogDedicatedContracts(wrong, undefined, models, [member(wrong, models)], { identityEpoch: "epoch", observationCycleId: "cycle", membershipModelIds: models.map(m => m.id) }).nativeModels).toEqual([]);
  });

  it("keeps a current pDog temporary refusal across accepted-contract projection and cached reads", () => {
    const model: ModelDescriptor = { id: "gpt-image-2.5-flare", name: "Flare", operations: ["image.generate", "image.edit"],
      inputKinds: ["text", "image"], outputKinds: ["image"], parameters: [], limits: {}, metadata: { canvasRunnable: true } };
    const c = { provider: "openai", config: { baseUrl: "https://ai.whyshy.cn/v1", supplierKey: "custom", accountKeyGroupId: "5", modelGroup: "【生图】image2/2.5-2K4K(原生)",
      supplierGroupDescription: "0.08一张 2.5系列模型临时不可用！", scannedModelIds: [model.id], modelScanStatus: "live", usage: "canvas" } };
    const result = bindScannedModelProtocols(c, [model], c, { catalogContracts: emptyCatalogContractState(), sourceId: "pdog-source", groupIdentity: "site-id:5", nativeModels: [model] });
    expect(result.models[0]?.metadata).toMatchObject({ canvasRunnable: false, pdogTemporaryImage25Unavailable: true });
    expect(bindScannedModelProtocols(c, result.models).models[0]?.metadata?.canvasRunnable).toBe(false);
  });

  it("dispatches Fri native submit, same-task poll and extraction through the public OpenAI adapter", async () => {
    const c = connection();c.config.scannedModelIds = ["mj_imagine"];
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (init?.method === "POST") { expect(url).toBe("https://api.frimodel.com/mj/submit/imagine");return Response.json({ code: 1, result: "original-mj-task" }); }
      expect(url).toBe("https://api.frimodel.com/mj/task/original-mj-task/fetch");
      return Response.json({ id: "original-mj-task", status: "SUCCESS", imageUrl: "https://media.example/original.png" });
    });
    const resolver = new StaticConnectionResolver([{ id: c.id, provider: "openai", baseUrl: String(c.config.baseUrl), apiKey: "fixture", settings: c.config }]);
    const adapter = new OpenAIImageAdapter(resolver, { fetch: fetcher });
    const task = await adapter.submit({ connectionId: c.id, model: "mj_imagine", operation: "image.generate", prompt: "native", parameters: {}, idempotencyKey: "fixture" });
    const done = await adapter.poll(task);
    expect(done.providerTaskId).toBe("original-mj-task");
    expect((await adapter.extractOutputs(done.result))[0]?.url).toBe("https://media.example/original.png");
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });
});
