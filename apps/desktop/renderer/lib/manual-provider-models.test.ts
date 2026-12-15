import { describe, expect, it } from "vitest";
import { manualProviderModelDescriptors, mergeManualProviderModels, validateManualProviderModels } from "./manual-provider-models";

const connection = { provider: "openai", config: { usage: "canvas", modelGroup: "手动组", manualModels: [{ id: "my-custom-model", capability: "image", protocol: "openai-images" }] } };
describe("manual image/video models", () => {
  it.each(["chat", "music"])("rejects new %s entries", capability => {
    expect(() => validateManualProviderModels("rest", { manualModels: [{ id: "removed", capability, protocol: "rest" }] })).toThrow();
  });
  it("keeps a legacy mixed list's image entries while dropping retired text entries", () => {
    expect(manualProviderModelDescriptors({ ...connection, config: { ...connection.config, manualModels: [
      ...connection.config.manualModels, { id: "chat", capability: "chat", protocol: "responses" },
    ] } }).map(model => model.id)).toEqual(["my-custom-model"]);
  });
  it("never turns a Key's declared text output into a manual image model", () => {
    expect(mergeManualProviderModels(connection, [{ id: "my-custom-model", name: "Text model", operations: [], outputKinds: ["text"],
      metadata: { canvasRunnable: false, outputKindsSource: "declared", operationsSource: "declared" } }], true)).toEqual([]);
  });
  it("retains actual media generation over a chat transport, but excludes vision-only text and music", () => {
    expect(mergeManualProviderModels({ provider: "rest", config: {} }, [
      { id: "media-image", name: "Image", operations: ["image.generate"], outputKinds: ["image"], metadata: { protocol: "chat-completions" } },
      { id: "media-video", name: "Video", operations: ["video.generate"], outputKinds: ["video"], metadata: { protocol: "chat-completions" } },
      { id: "vision", name: "Vision", operations: [], inputKinds: ["text", "image"], outputKinds: ["text"] },
      { id: "suno", name: "Music", operations: ["music.generate"], outputKinds: ["audio"] },
    ], true).map(model => model.id)).toEqual(["media-image", "media-video"]);
  });
  it("retains a manually specified image protocol for an unknown authenticated ID", () => {
    expect(manualProviderModelDescriptors(connection)[0]?.operations).toContain("image.generate");
    expect(mergeManualProviderModels(connection, [{ id: "my-custom-model", name: "model", operations: [], metadata: { canvasRunnable: false, canvasUnavailableReason: "尚未验证该模型的画布调用协议" } }], true)[0]?.operations).toContain("image.generate");
  });
  it("cannot expand authoritative permission or revive explicitly denied media", () => {
    expect(mergeManualProviderModels(connection, [{ id: "other", name: "Other", operations: ["image.generate"] }], true).map(model => model.id)).toEqual(["other"]);
    expect(manualProviderModelDescriptors({ ...connection, config: { ...connection.config, modelScanStatus: "unauthorized" } })).toEqual([]);
    expect(mergeManualProviderModels(connection, [{ id: "my-custom-model", name: "Denied", operations: ["image.generate"], metadata: { canvasRunnable: false, canvasUnavailableReason: "当前 Key 无权限" } }], true)[0]?.metadata?.canvasRunnable).toBe(false);
  });
  it("requires an exact REST video transport", () => {
    expect(() => validateManualProviderModels("openai", { manualModels: [{ id: "sora", capability: "video", protocol: "openai-videos" }] })).toThrow("视频");
    expect(() => validateManualProviderModels("rest", { connector: { models: [{ id: "kling", operations: ["video.generate"] }] }, manualModels: [{ id: "kling", capability: "video", protocol: "rest" }] })).not.toThrow();
    expect(() => validateManualProviderModels("rest", { connector: { models: [{ id: "kling", operations: ["video.generate"] }] }, manualModels: [{ id: "not-configured", capability: "video", protocol: "rest" }] })).toThrow();
  });
});
