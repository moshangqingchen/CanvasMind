import { describe, expect, it } from "vitest";
import { parseProviderModelFacts, scanProviderModelCatalog } from "./model-catalog.js";
import { classifyModelProductScope, currentModelCatalog, isModelInProductScope, type ModelProductScopeFacts } from "./model-product-scope.js";
import { modelGenerationMediaKinds } from "./model-media.js";
import { parseTk1688Marketplace } from "./tk1688-catalog.js";

const declared = (outputs: string[], extra: Partial<ModelProductScopeFacts> = {}): ModelProductScopeFacts => ({
  id: "opaque", outputKinds: outputs, metadata: { outputKindsSource: "declared" }, ...extra,
});
const classify = (model: ModelProductScopeFacts) => classifyModelProductScope(model).kind;
const scanned = (row: Record<string, unknown>) => scanProviderModelCatalog([row]).models[0]!;

describe("model product scope evidence", () => {
  it.each(["gpt-pro", "claude-pro", "gemini-pro", "nano-banana", "gpt-image-2"])("never removes an ID-only row by name: %s", id => {
    expect(classify({ id })).toBe("unknown");
    expect(isModelInProductScope({ id })).toBe(true);
  });
  it("classifies output, never multimodal input or a chat transport", () => {
    expect(classify(declared(["text"], { id: "gpt-image-pro", inputKinds: ["image", "video", "audio"] }))).toBe("text-only");
    expect(classify(declared(["image"], { metadata: { outputKindsSource: "declared", endpointTypes: ["chat-completions"] } }))).toBe("media");
    expect(classify(declared(["text", "image"]))).toBe("media");
    expect(classify(declared(["text", "video"]))).toBe("media");
  });
  it("keeps conflicting output and operation evidence without granting a new operation", () => {
    const model = declared(["text"], { operations: ["image.generate"], metadata: { outputKindsSource: "declared", operationsSource: "declared" } });
    const before = JSON.stringify(model), result = classifyModelProductScope(model);
    expect(result).toMatchObject({ kind: "conflict", retained: true, needsReview: true, mediaKinds: ["image"] });
    expect(JSON.stringify(model)).toBe(before);
    expect(modelGenerationMediaKinds({ ...model, operations: ["image.generate"] } as Parameters<typeof modelGenerationMediaKinds>[0])).toEqual([]);
  });
  it("does not turn inferred outputs or a connected status into declared media", () => {
    const model = { id: "opaque", outputKinds: ["image"], operations: ["image.generate"],
      metadata: { outputKindsSource: "inferred", operationsSource: "inferred", autoInterfaceStatus: "connected" } };
    expect(classifyModelProductScope(model)).toMatchObject({ kind: "unknown", retained: true, mediaKinds: ["image"] });
    expect(classify({ id: "opaque", operations: ["image.generate"], metadata: { autoInterfaceStatus: "connected" } })).toBe("unknown");
    expect(classify({ id: "opaque", operations: ["image.generate"], metadata: { protocolEvidence: "supplier-documentation" } })).toBe("media");
  });
  it("retains a raw text declaration conflicting with a weak media default", () => {
    expect(classify({ id: "opaque", output_modalities: ["text"], outputKinds: ["image"], metadata: { outputKindsSource: "inferred" } })).toBe("conflict");
    expect(classify({ id: "opaque", output_modalities: ["text"], operations: ["image.generate"], metadata: { operationsSource: "inferred" } })).toBe("conflict");
  });
  it("retains operation conflict evidence when a catalog row cannot store top-level operations", () => {
    const row = declared(["text"], { metadata: { outputKindsSource: "declared", operationsSource: "declared", modelScopeOperations: ["image.generate"] } });
    expect(classify(row)).toBe("conflict");
    expect(classify({ id: "opaque", metadata: { operationsSource: "inferred", modelScopeOperations: ["image.generate"] } })).toBe("unknown");
    expect(modelGenerationMediaKinds({ id: row.id, operations: [], outputKinds: ["text"], metadata: row.metadata })).toEqual([]);
  });
  it("uses generation endpoints but never equates chat transport to text-only", () => {
    expect(classify({ id: "opaque", metadata: { endpointTypes: ["chat-completions", "/v1/chat/completions"] } })).toBe("unknown");
    expect(classify(declared(["text"], { metadata: { outputKindsSource: "declared", endpointTypes: ["/v1/images/generations"] } }))).toBe("conflict");
    expect(classify({ id: "opaque", metadata: { endpointTypes: ["/v1/videos"] } })).toBe("media");
  });
  it("separates declared categories from name-based catalog guesses", () => {
    expect(classify({ id: "opaque", capability: "chat" })).toBe("unknown");
    expect(classify({ id: "opaque", capability: "chat", metadata: { catalogGenerationDeclarationSource: "official-category-tag" } })).toBe("text-only");
    expect(classify({ id: "opaque", capability: "chat", outputKinds: ["image"], metadata: { langframeCatalog: true } })).toBe("conflict");
  });
  it("keeps audio in scope, including an exact transcription contract with text output", () => {
    expect(classify(declared(["audio"]))).toBe("audio-music");
    expect(classify({ id: "opaque", operations: ["music.generate"] })).toBe("audio-music");
    expect(classify(declared(["text"], { inputKinds: ["audio"], metadata: { outputKindsSource: "declared",
      cangyuanAudioCatalogContract: 1, cangyuanAudioRequest: { path: "/v1/audio/transcriptions" } } }))).toBe("audio-music");
    const podcast = { id: "mu1-muse-podcast", metadata: { endpointTypes: ["/v1/videos"] } };
    expect(classifyModelProductScope(podcast, { modelId: podcast.id, sourceUrl: "https://ai.cangyuansuanli.cn/v1" }).kind).toBe("audio-music");
    expect(classifyModelProductScope(podcast, { modelId: podcast.id, sourceUrl: "https://unrelated.example" }).kind).toBe("media");
  });
  it.each([["image"], ["video"], ["text", "audio", "image"], ["audio", "video"]].map(outputs => ({ outputs })))
  ("does not hide a podcast's newly declared media outputs behind its old audio identity: %j", ({ outputs }) => {
    const row = { id: "mu1-muse-podcast", output_modalities: outputs, operations: [],
      metadata: { endpointTypes: ["/v1/videos"], canvasRunnable: false } };
    const before = JSON.stringify(row);
    expect(classifyModelProductScope(row, { modelId: row.id, sourceUrl: "https://ai.cangyuansuanli.cn/v1" }))
      .toMatchObject({ kind: "media", retained: true });
    expect(JSON.stringify(row)).toBe(before);
    expect(row.operations).toEqual([]);
    expect(row.metadata.canvasRunnable).toBe(false);
  });
  it("keeps podcast inference audio but retains strong operation evidence and output conflicts", () => {
    const id = "mu1-muse-podcast", identity = { modelId: id, sourceUrl: "https://ai.cangyuansuanli.cn/v1" };
    const legacy = { id, outputKinds: ["video"], operations: ["video.generate"],
      metadata: { outputKindsSource: "inferred", operationsSource: "inferred", endpointTypes: ["/v1/videos"] } };
    expect(classifyModelProductScope(legacy, identity).kind).toBe("audio-music");
    expect(classifyModelProductScope({ ...legacy, metadata: { ...legacy.metadata, operationsSource: "declared" } }, identity).kind).toBe("media");
    expect(classifyModelProductScope({ ...legacy, output_modalities: ["text"], metadata: { ...legacy.metadata, operationsSource: "declared" } }, identity))
      .toMatchObject({ kind: "conflict", retained: true, needsReview: true });
  });
  it.each([["audio"], ["audio", "text"]].map(inputKinds => ({ inputKinds })))
  ("retains ambiguous transcription-shaped rows without guessing audio from their name: %j", ({ inputKinds }) => {
    for (const id of ["opaque", "whisper-1"]) {
      const model = declared(["text"], { id, inputKinds, operations: [] });
      const before = JSON.stringify(model), result = classifyModelProductScope(model);
      expect(result).toMatchObject({ kind: "unknown", retained: true, needsReview: true, mediaKinds: [] });
      expect(JSON.stringify(model)).toBe(before);
      expect(modelGenerationMediaKinds({ id, inputKinds, operations: [], outputKinds: ["text"], metadata: model.metadata } as Parameters<typeof modelGenerationMediaKinds>[0])).toEqual([]);
    }
  });
  it.each([["image", "text"], ["video", "text"], ["image", "audio", "text"], ["video", "audio", "text"]].map(inputKinds => ({ inputKinds })))
  ("still excludes explicitly text-only visual understanding rows: %j", ({ inputKinds }) => {
    expect(classify(declared(["text"], { id: "opaque", inputKinds, operations: [] }))).toBe("text-only");
  });
  it("recognizes an exact audio contract without relying on the model name", () => {
    expect(classify(declared(["text"], { id: "opaque", inputKinds: ["audio", "text"], operations: [],
      metadata: { outputKindsSource: "declared", cangyuanAudioCatalogContract: 1,
        cangyuanAudioRequest: { path: "/v1/audio/transcriptions" } } }))).toBe("audio-music");
  });
  it("keeps exact identity in each result and rejects mismatched identity facts", () => {
    const model = declared(["text"]);
    for (const groupId of ["first", "second"]) expect(classifyModelProductScope(model, {
      modelId: model.id, connectionId: "c", supplierId: "s", sourceId: "source", groupId,
    })).toMatchObject({ kind: "text-only", identity: { groupId, modelId: model.id } });
    expect(classifyModelProductScope(model, { modelId: "different" })).toMatchObject({ kind: "conflict", retained: true });
  });
});

describe("raw output provenance survives normalization", () => {
  it.each([
    { output_modalities: ["text", "future-output"] },
    { capabilities: { outputModalities: ["text", "future-output"] } },
    { architecture: { output_modalities: ["text", "future-output"] } },
    { documentation: { capabilities: { output_modalities: ["text", "future-output"] } } },
    { metadata: { outputModalities: ["text", "future-output"] } },
  ])("retains an unrecognized output instead of proving text-only: %j", row => {
    const model = scanned({ id: "opaque", ...row });
    expect(model.outputKinds).toEqual(["text"]);
    expect(model.metadata?.modelOutputEvidence).toMatchObject({ basis: "raw-field", values: ["text", "future-output"], complete: false });
    expect(classify(model)).toBe("unknown");
    const rescanned = scanned({ ...model });
    expect(rescanned.outputKinds).toEqual(model.outputKinds);
    expect(rescanned.operations).toEqual(model.operations);
    expect(rescanned.metadata?.modelOutputEvidence).toEqual(model.metadata?.modelOutputEvidence);
    expect(classify(rescanned)).toBe("unknown");
  });
  it("does not promote source-less normalized text on a second read", () => {
    const first = scanned({ id: "opaque", outputKinds: ["text"] });
    expect(first.metadata?.outputKindsSource).toBe("declared"); // Existing runtime behavior stays unchanged.
    expect(first.metadata?.modelOutputNormalizedDeclared).toBe(false);
    expect(classify(first)).toBe("unknown");
    expect(classify(scanned({ ...first }))).toBe("unknown");
    expect(classify(scanned({ ...declared(["text"]) }))).toBe("text-only");
  });
  it.each([[[]], [["text", null]], [["text", {}]]])("does not exclude incomplete raw arrays: %j", outputs => {
    expect(classify(scanned({ id: "opaque", output_modalities: outputs }))).toBe("unknown");
  });
  it("does not mutate or drop the original raw values while preserving runtime normalization", () => {
    const row = Object.freeze({ id: "opaque", output_modalities: Object.freeze(["images", "text", "future-output"]) });
    const before = JSON.stringify(row), facts = parseProviderModelFacts(row);
    expect(facts.outputKinds).toEqual(["image", "text"]);
    expect(facts.metadata.modelOutputEvidence).toMatchObject({ values: ["images", "text", "future-output"], complete: false });
    expect(JSON.stringify(row)).toBe(before);
  });
  it("preserves nested raw media even when a saved normalized field takes precedence at runtime", () => {
    const model = scanned({ id: "opaque", outputKinds: ["text"], metadata: { outputKindsSource: "declared" },
      capabilities: { output_modalities: ["image"] } });
    expect(model.outputKinds).toEqual(["text"]);
    expect(classify(model)).toBe("media");
    expect(model.metadata?.modelOutputEvidence).toMatchObject({ values: ["image"], basis: "raw-field" });
  });
});

describe("Tk1688 billing is not output evidence", () => {
  const item = { id: 1, base_model: "banana-2.1", alias: "banana-2.1@s1c1", charge_type: "per_token",
    input_price_usd: .9, output_price_usd: 5, modalities: ["text", "image"], status: "active", channel_alive: true };
  const parse = (...items: Record<string, unknown>[]) => parseTk1688Marketplace({ success: true, data: { items, total: items.length } },
    { success: true, data: { payment_fx_rate_cny_per_usd: 7 } }).models;
  it("retains token pricing and old runtime restrictions without manufacturing a text declaration", () => {
    const models = parse(item);
    expect(models).toHaveLength(2);
    for (const model of models) {
      expect(classify(model)).toBe("unknown");
      expect(model.operations).toEqual([]);
      expect(model.outputKinds).toEqual(["text"]);
      expect(modelGenerationMediaKinds(model)).toEqual([]);
      expect(model.metadata?.modelOutputEvidence).toMatchObject({ basis: "local-inference", field: "tk1688.charge_type" });
    }
    expect(models[1]?.pricing).toMatchObject({ kind: "token", currency: "CNY", inputPerMillion: 6.3, outputPerMillion: 35 });
    expect(models[1]?.metadata?.tk1688OriginalPricing).toMatchObject({ currency: "USD" });
    expect(classify({ id: item.alias, outputKinds: ["text"], metadata: { tk1688Catalog: true, outputKindsSource: "declared" } })).toBe("unknown");
  });
  it("keeps real raw multi-output evidence independent of the old execution projection", () => {
    const models = parse({ ...item, output_modalities: ["text", "image"] });
    for (const model of models) {
      expect(classify(model)).toBe("media");
      expect(model.outputKinds).toEqual(["text"]);
      expect(modelGenerationMediaKinds(model)).toEqual([]);
    }
  });
  it("only excludes a smart route when every eligible merchant positively declares text-only", () => {
    expect(parse({ ...item, output_modalities: ["text"] }).map(classify)).toEqual(["text-only", "text-only"]);
    const mixed = parse({ ...item, output_modalities: ["text"] }, { ...item, id: 2, alias: "banana-2.1@s2c2" });
    expect(mixed.map(classify)).toEqual(["unknown", "text-only", "unknown"]);
    expect(classify(parse({ ...item, output_modalities: ["text", "future-output"] })[0]!)).toBe("unknown");
  });
});

describe("server-owned current catalog projection", () => {
  const archived = Object.freeze({ ...declared(["text"], { id: "changed" }), name: "Old text", operations: [],
    metadata: { outputKindsSource: "declared", priceLabel: "Historical price", catalogMembershipVerified: false } });
  const current = Object.freeze({ id: "changed", name: "Current image", operations: ["image.generate"], outputKinds: ["image"],
    metadata: { outputKindsSource: "declared", operationsSource: "declared", priceLabel: "Current price" } });
  const config = () => ({ modelScanStatus: "live", scannedModelIds: ["changed"], modelCatalogModels: [archived], modelScopeCurrentModels: [current] });
  it("accepts an absent connection without manufacturing a catalog", () => {
    expect(currentModelCatalog()).toEqual([]);
  });
  it("keeps legacy ID-only and malformed historical facts intact without promoting them to overlay authority", () => {
    const legacy = { id: "legacy", name: "Saved name", priceLabel: "Saved price" };
    const malformed = { id: "changed", outputKinds: "text", operations: "invalid historical field" };
    const value = { ...config(), scannedModelIds: ["legacy", "changed"], modelCatalogModels: [legacy, malformed] };
    const result = currentModelCatalog(value);
    expect(result).toEqual([legacy, malformed]); expect(result[0]).toBe(legacy); expect(result[1]).toBe(malformed);
    expect(value.modelCatalogModels).toEqual([legacy, malformed]);
  });
  it("reads current facts without modifying the archived row, raw membership or either price", () => {
    const value = config(), before = JSON.stringify(value), result = currentModelCatalog(value);
    expect(result).toEqual([current]); expect(result[0]).toBe(current);
    expect(value.modelCatalogModels[0]).toBe(archived);
    expect(JSON.stringify(value)).toBe(before);
    expect(result[0]?.metadata?.catalogMembershipVerified).toBeUndefined();
    expect(value.modelCatalogModels[0]?.metadata.catalogMembershipVerified).toBe(false);
  });
  it.each(["live", "partial", "failed", "stale"])("keeps same-identity saved current facts after %s", modelScanStatus => {
    expect(currentModelCatalog({ ...config(), modelScanStatus })).toEqual([current]);
  });
  it.each(["unauthorized", "empty", "unscanned", "identity_changed", "unknown", undefined])("never uses the overlay in %s status", modelScanStatus => {
    expect(currentModelCatalog({ ...config(), modelScanStatus })).toEqual([archived]);
  });
  it("cannot add an ID, revive lost membership or replace an unrelated media history row", () => {
    expect(currentModelCatalog({ ...config(), scannedModelIds: [] })).toEqual([archived]);
    expect(currentModelCatalog({ ...config(), scannedModelIds: [42] })).toEqual([archived]);
    expect(currentModelCatalog({ ...config(), modelCatalogModels: [] })).toEqual([]);
    const existing = { ...current, name: "Existing media" };
    expect(currentModelCatalog({ ...config(), modelCatalogModels: [existing] })).toEqual([existing]);
  });
  it.each([null, {}, "invalid", [{ id: "changed", operations: "image.generate" }],
    [{ ...current, outputKinds: "image" }], [{ ...current, metadata: [] }], [{ ...current, operations: [true] }]].map(value => ({ value })))
  ("ignores malformed overlay shape: %j", ({ value: modelScopeCurrentModels }) => {
    expect(currentModelCatalog({ ...config(), modelScopeCurrentModels })).toEqual([archived]);
  });
  it("keeps unknown/conflict rejection facts and never copies an audio/text row into the overlay", () => {
    const unknown = { id: "changed", name: "Unresolved", operations: [], metadata: { canvasRunnable: false, canvasUnavailableReason: "原来的原因" } };
    expect(currentModelCatalog({ ...config(), modelScopeCurrentModels: [unknown] })).toEqual([unknown]);
    const conflict = { ...current, outputKinds: ["text"] };
    expect(currentModelCatalog({ ...config(), modelScopeCurrentModels: [conflict] })).toEqual([conflict]);
    expect(currentModelCatalog({ ...config(), modelScopeCurrentModels: [{ ...current, operations: [], outputKinds: ["audio"] }] })).toEqual([archived]);
    expect(currentModelCatalog({ ...config(), modelScopeCurrentModels: [{ ...current, operations: [], outputKinds: ["text"] }] })).toEqual([archived]);
  });
});
