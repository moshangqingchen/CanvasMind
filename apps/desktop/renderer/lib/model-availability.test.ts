import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { inventoryChanges, modelAvailability, savedModelAvailabilityError, savedModelMediaError } from "./model-availability";
const model = (id: string): ModelDescriptor => ({ id, name: id, operations: ["image.generate"] });
describe("model availability after supplier refresh", () => {
  it("uses a current same-ID media fact without changing history or accepting it outside the Key receipt", () => {
    const old = { ...model("changed-output"), operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const current = { ...model(old.id), outputKinds: ["image"], metadata: { outputKindsSource: "declared" } };
    const config = { modelScanStatus: "live", scannedModelIds: [old.id], modelCatalogModels: [old], modelScopeCurrentModels: [current] };
    const before = JSON.stringify(config);
    expect(savedModelAvailabilityError(config, old.id)).toBeNull();
    expect(savedModelMediaError(config, old.id, "image")).toBeNull();
    expect(savedModelMediaError({ ...config, scannedModelIds: [] }, old.id, "image")).not.toBeNull();
    expect(savedModelAvailabilityError({ ...config, modelScanStatus: "unauthorized" }, old.id)).toContain("鉴权失败");
    expect(JSON.stringify(config)).toBe(before);
  });
  it("does not persist text-only scope changes as removed IDs or newly discovered models", () => {
    const text: ModelDescriptor = { id: "retired-text", name: "Text", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const previous = { modelCatalogModels: [text, model("media")], scannedModelIds: [text.id, "media"],
      modelRemovedModels: [{ id: text.id, name: text.name }] };
    const before = JSON.stringify(previous);
    expect(inventoryChanges(previous, [model("media"), { ...text, id: "new-text" }]))
      .toEqual({ modelAddedIds: [], modelRemovedModels: [], modelScanPendingBaseline: null });
    expect(JSON.stringify(previous)).toBe(before);
  });
  it("blocks a removed saved selection without selecting another model or group", () => {
    const config = { modelScanStatus: "live", modelCatalogModels: [model("gemini-image")],
      defaultModel: "gpt-image-2.5-sunburst", modelGroup: "geminiResponseUrl" };
    expect(savedModelAvailabilityError(config, "gpt-image-2.5-sunburst")).toContain("已不在当前分组");
    expect(savedModelAvailabilityError(config)).toContain("已不在当前分组");
    expect(savedModelAvailabilityError(config, "gemini-image")).toBeNull();
    expect(savedModelAvailabilityError({ ...config, defaultModel: "" })).toContain("请先选择");
    expect(config.defaultModel).toBe("gpt-image-2.5-sunburst");
    expect(config.modelGroup).toBe("geminiResponseUrl");
  });
  it("respects empty, revoked, and unsupported inventories while leaving legacy unscanned connections unchanged", () => {
    expect(savedModelAvailabilityError({ modelScanStatus: "empty" }, "old")).toContain("为空");
    expect(savedModelAvailabilityError({ modelScanStatus: "unauthorized" }, "old")).toContain("鉴权失败");
    expect(savedModelAvailabilityError({ modelScanStatus: "live", modelCatalogModels: [
      { ...model("unsupported"), metadata: { canvasRunnable: false } },
    ] }, "unsupported")).toContain("不可用于画布");
    expect(savedModelAvailabilityError({ modelScanStatus: "failed", modelCatalogModels: [model("kept")] }, "removed")).toContain("已不在当前分组");
    expect(savedModelAvailabilityError({}, "legacy-image")).toBeNull();
    expect(savedModelAvailabilityError({ modelScanStatus: "live" }, "legacy-image")).toBeNull();
  });
  it("tracks additions, removals, and restoration without losing old removed IDs", () => {
    const first = inventoryChanges({ modelCatalogModels: [model("old"), model("kept")] }, [model("kept"), model("new")]);
    expect(first.modelAddedIds).toEqual(["new"]);
    expect(first.modelRemovedModels.map(m => m.id)).toEqual(["old"]);
    const second = inventoryChanges({ ...first, modelCatalogModels: [model("kept"), model("new")] }, [model("old"), model("new")]);
    expect(second.modelRemovedModels.map(m => m.id)).toEqual(["kept"]);
    expect(second.modelAddedIds).toEqual(["old"]);
  });
  it("retains minimal media evidence for opaque IDs across incomplete scans and restart", () => {
    const old = [{ ...model("fixture-0"), metadata: { priceLabel: "do not persist" } },
      { id: "fixture-1", name: "Video", operations: [], metadata: { catalogCapability: "video" } }];
    const pending = inventoryChanges({ modelCatalogModels: old }, [], false);
    expect(pending.modelRemovedModels).toEqual([]);
    expect(JSON.stringify(pending.modelScanPendingBaseline)).not.toContain("priceLabel");
    const next = inventoryChanges(JSON.parse(JSON.stringify(pending)), [], false);
    const confirmed = inventoryChanges(next, [model("fixture-2")]);
    expect(confirmed.modelRemovedModels.map(row => row.id)).toEqual(["fixture-0", "fixture-1"]);
    expect(confirmed.modelAddedIds).toEqual(["fixture-2"]);
    expect(confirmed.modelScanPendingBaseline).toBeNull();
  });
  it("checks ID-only scans independently of the public listing, saved descriptors and manual entries", () => {
    const config = { modelScanStatus: "live", modelScanComplete: true, scannedModelIds: ["current"],
      defaultModel: "old", manualModels: [model("old")], connector: { models: [model("old")] } };
    expect(savedModelAvailabilityError(config)).toContain("已不在当前分组");
    expect(savedModelAvailabilityError(config, "current")).toBeNull();
    expect(savedModelAvailabilityError({ ...config, modelCatalogModels: [model("old")] })).toContain("已不在当前分组");
    expect(savedModelAvailabilityError({ ...config, modelCatalogModels: [model("old")] }, "current")).toContain("尚未同步");
    expect(savedModelAvailabilityError({ ...config, scannedModelIds: ["old"] })).toBeNull();
    expect(savedModelAvailabilityError({ ...config, modelScanStatus: "unscanned" })).toBeNull();
  });
  it("distinguishes partial inventories and historical entries from confirmed removal", () => {
    const config = { modelScanStatus: "failed", modelScanComplete: false,
      scannedModelIds: ["kept"], modelCatalogModels: [model("kept")] };
    expect(savedModelAvailabilityError(config, "kept")).toBeNull();
    expect(savedModelAvailabilityError(config, "missing")).toContain("读取不完整");
    expect(savedModelAvailabilityError({ ...config, modelCatalogModels: [
      { ...model("kept"), metadata: { canvasRunnable: true, catalogMembershipVerified: false } },
    ] }, "kept")).toContain("访问权限");
    expect(savedModelAvailabilityError({ ...config, modelCatalogModels: [
      { ...model("kept"), metadata: { publicCatalogOnly: true } },
    ] }, "kept")).toContain("访问权限");
  });
  it("never labels cached models available after failed authentication or a network failure", () => {
    expect(modelAvailability(model("image"), "failed").label).toBe("待确认");
    expect(modelAvailability(model("image"), "unauthorized").label).toBe("鉴权失败");
    expect(modelAvailability({ ...model("unsupported"), operations: [] }, "live").label).toBe("协议待适配");
    expect(modelAvailability(model("image"), "live").label).toBe("可用");
  });
  it("shows paid verification without treating an authentication failure as available", () => {
    const tested = { ...model("tested"), metadata: { imageCapabilitiesVerifiedAt: "2026-09-20", imageCapabilityNote: "实际像素可能调整" } };
    expect(modelAvailability(tested, "live")).toMatchObject({ label: "已实测", detail: expect.stringContaining("实际像素可能调整") });
    expect(modelAvailability(tested, "failed").label).toBe("待确认");
    expect(modelAvailability(tested, "unauthorized").label).toBe("鉴权失败");
    expect(modelAvailability({ ...tested, metadata: { ...tested.metadata, canvasRunnable: false } }, "live").label).toBe("协议待适配");
  });
});
