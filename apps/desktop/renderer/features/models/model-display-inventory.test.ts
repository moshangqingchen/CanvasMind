import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { manualProviderModelDescriptors } from "../../lib/manual-provider-models";
import { modelPickerDisplayInventory } from "./model-display-inventory";
import { modelInventoryIdentity, projectModelPicker, savedKeyModelInventory, type ModelInventoryConnection } from "./model-projection";

const image: ModelDescriptor = { id: "historical-image", name: "Historical image", operations: ["image.generate", "image.edit"], outputKinds: ["image"] };
const video: ModelDescriptor = { id: "historical-video", name: "Historical video", operations: ["video.generate"], outputKinds: ["video"] };
const connection = (status: string): ModelInventoryConnection => ({ id: "connection", provider: "openai", apiKeySet: true,
  config: { modelScanStatus: status, modelScanCheckedAt: "2026-11-16T00:00:00Z", modelScanLastSuccessAt: "2026-11-14T00:00:00Z",
    scannedModelIds: [image.id, video.id], modelCatalogModels: [image, video],
    manualModels: [{ id: "manual-image", capability: "image", protocol: "openai-images" }] } });

afterEach(() => vi.unstubAllGlobals());

describe("display-only retained model catalog", () => {
  it.each(["unauthorized", "empty"])("retains the All catalog after %s without restoring execution permissions", status => {
    const fetch = vi.fn(() => { throw new Error("No IO allowed"); }); vi.stubGlobal("fetch", fetch);
    const source = connection(status), before = JSON.stringify(source);
    const models = modelPickerDisplayInventory(source, [], "image-generation");
    expect(models.map(model => model.id)).toEqual(["historical-image", "manual-image"]);
    expect(manualProviderModelDescriptors(source)).toEqual([]);
    const projection = projectModelPicker({ connectionIdentity: modelInventoryIdentity(source), inventory: savedKeyModelInventory(source),
      models, nodeType: "image-generation", hasImageInput: false, savedModelId: "historical-image" });
    expect(projection.available).toEqual([]);
    expect(projection.all.every(row => Boolean(row.disabledReason))).toBe(true);
    expect(projection.selected?.id).toBe("historical-image");
    expect(projection.retainedSelection).toBe(true);
    expect(JSON.stringify(source)).toBe(before);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("retains source and full ID, keeps current descriptors on collision, and never adds a saved unknown ID", () => {
    const source = connection("live");
    const current = { ...image, name: "Current exact model" };
    const models = modelPickerDisplayInventory(source, [current], "image-generation");
    expect(models.find(model => model.id === image.id)?.name).toBe(current.name);
    expect(models.find(model => model.id === "manual-image")?.metadata?.source).toBe("manual");
    expect(modelPickerDisplayInventory(source, [], "video-generation").map(model => model.id)).toEqual([video.id]);
    expect(models.some(model => model.id === "unknown-selection")).toBe(false);
  });

  it("does not let an ID-only selected-value placeholder hide its saved descriptor after denial", () => {
    const source = connection("unauthorized");
    const models = modelPickerDisplayInventory(source, [{ id: image.id, name: image.id, operations: [] }], "image-generation");
    expect(models.map(model => model.id)).toEqual([image.id, "manual-image"]);
    expect(models[0]!.operations).toEqual(image.operations);
    expect(models[0]!.name).toBe(image.name);
  });

  it("ignores a UI placeholder even when its real model ID would infer image output", () => {
    const source = connection("unauthorized");
    const real = { ...image, id: "gpt-image-2" };
    source.config.modelCatalogModels = [real];
    const models = modelPickerDisplayInventory(source, [{ id: real.id, name: real.id, operations: [], metadata: { selectionPlaceholder: true } }], "image-generation");
    expect(models[0]!.operations).toEqual(real.operations);
    expect(models[0]!.name).toBe(real.name);
  });
});
