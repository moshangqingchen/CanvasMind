import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { currentInventoryModels, modelScopeCurrentFields, modelScopeCurrentModels } from "./model-scope-current-inventory";

const text: ModelDescriptor = { id: "same-id", name: "Historical text", operations: [], outputKinds: ["text"],
  metadata: { outputKindsSource: "declared", priceLabel: "old text quote", ordered: { z: 1, a: 2 } } };
const image: ModelDescriptor = { id: text.id, name: "Current image", operations: ["image.generate"], outputKinds: ["image"],
  metadata: { outputKindsSource: "declared", priceLabel: "current image quote" } };
const connection = { id: "connection", provider: "openai", config: { modelCatalogModels: [text],
  modelScanStatus: "live", scannedModelIds: [text.id] } };

describe("server-owned same-ID current inventory", () => {
  it("does not add an empty server-owned column to an unaffected legacy connection", () => {
    const before = JSON.stringify(connection);
    expect(modelScopeCurrentFields(connection, [], [])).toEqual({});
    expect(modelScopeCurrentFields(connection, [{ ...image, id: "different" }], ["different"])).toEqual({});
    expect(modelScopeCurrentFields(connection, [image], [image.id])).toEqual({ modelScopeCurrentModels: [image] });
    expect(JSON.stringify(connection)).toBe(before);
  });
  it("still explicitly clears an existing current-fact column when its last member disappears", () => {
    const saved = { ...connection, config: { ...connection.config, modelScopeCurrentModels: [image] } };
    expect(modelScopeCurrentFields(saved, [], [])).toEqual({ modelScopeCurrentModels: [] });
    expect(modelScopeCurrentFields({ ...saved, config: { ...saved.config, modelScopeCurrentModels: [] } }, [], []))
      .toEqual({ modelScopeCurrentModels: [] });
    expect(saved.config.modelScopeCurrentModels).toEqual([image]);
  });
  it("stores only the current member whose immutable historical text row needs an overlay", () => {
    const unrelated = { ...image, id: "new-media" };
    const before = JSON.stringify(connection);
    expect(modelScopeCurrentModels(connection, [image, unrelated], [image.id, unrelated.id])).toEqual([image]);
    expect(modelScopeCurrentModels(connection, [image], [])).toEqual([]);
    expect(modelScopeCurrentModels(connection, [], [image.id])).toEqual([]);
    expect(modelScopeCurrentModels(connection, [text], [text.id])).toEqual([]);
    expect(JSON.stringify(connection)).toBe(before);
  });
  it("replaces the overlay on a complete scan and never unions a former member back", () => {
    const prior = { ...connection, config: { ...connection.config, modelScopeCurrentModels: [image] } };
    expect(modelScopeCurrentModels(prior, [{ ...image, id: "another-model" }], ["another-model"])).toEqual([]);
    expect(modelScopeCurrentModels(prior, [image], ["another-model"])).toEqual([]);
    expect(prior.config.modelScopeCurrentModels).toEqual([image]);
  });
  it("also preserves an old declared text row that predates the operations field", () => {
    const legacyText = { id: text.id, name: text.name, outputKinds: text.outputKinds, metadata: text.metadata };
    const legacy = { ...connection, config: { ...connection.config, modelCatalogModels: [legacyText] } };
    expect(modelScopeCurrentModels(legacy, [image], [text.id])).toEqual([image]);
    expect(currentInventoryModels({ ...legacy, config: { ...legacy.config, modelScopeCurrentModels: [image] } })).toEqual([image]);
    expect(legacy.config.modelCatalogModels[0]).not.toHaveProperty("operations");
  });
  it("delegates current reading without mutating the old text bytes, prices or member set", () => {
    const saved = { ...connection, config: { ...connection.config, modelScopeCurrentModels: [image] } };
    const before = JSON.stringify(saved);
    expect(currentInventoryModels(saved)).toEqual([image]);
    expect(currentInventoryModels({ ...saved, config: { ...saved.config, scannedModelIds: [] } })).toEqual([text]);
    expect(currentInventoryModels({ ...saved, config: { ...saved.config, modelScanStatus: "empty" } })).toEqual([text]);
    expect(JSON.stringify(saved)).toBe(before);
  });
});
