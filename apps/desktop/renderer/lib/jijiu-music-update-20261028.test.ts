import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
const id = "suno-v6-mini";
const pending = (): ModelDescriptor => ({ id, name: id, operations: ["music.generate"], inputKinds: ["text"], outputKinds: ["audio"], metadata: {
  catalogCapability: "music", operationsSource: "inferred", canvasRunnable: false, canvasUnavailableReason: "尚未验证该模型的音乐生成调用协议",
} });
const connection = (config: Record<string, unknown> = {}) => ({ provider: "openai", config: { baseUrl: "https://newapi.jijiucanvas.com/v1", modelGroup: "音频音乐生成模型", accountKeyGroup: "音频音乐生成模型", usage: "canvas", modelScanStatus: "live", scannedModelIds: [id], ...config } });

describe("Jijiu historical music catalog protection", () => {
  it.each([{ scannedModelIds: [] }, { usage: "agent" }, { usage: "disabled" }, { supplierArchived: true }, { modelScanStatus: "unauthorized" }, { accountKeyGroup: "音频音乐生成模型", modelGroup: "default" }])("keeps historical music out of the active catalog without changing its saved permission evidence: %j", config => {
    const record = connection(config), original = pending();
    const before = JSON.stringify({ record, original });
    expect(bindScannedModelProtocols(record, [original]).models).toEqual([]);
    expect(JSON.stringify({ record, original })).toBe(before);
  });
  it("does not overwrite a paid/manual exact interface", () => {
    const original = { ...pending(), metadata: { source: "paid-test", protocolEvidence: "paid-test", catalogCapability: "music", canvasRunnable: false, canvasUnavailableReason: "当前Key未返回" } };
    const record = connection(), before = JSON.stringify({ record, original });
    expect(bindScannedModelProtocols(record, [original]).models).toEqual([]);
    expect(JSON.stringify({ record, original })).toBe(before);
    expect(original.metadata.protocolEvidence).toBe("paid-test");
    expect(original.metadata.canvasRunnable).toBe(false);
    expect(original.metadata).not.toHaveProperty("jijiuMusicSynchronous");
  });
});
