import { expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { applyImageResolutionModelSelection, type CurrentImageResolutionState } from "./image-resolution-action";

const model = (tier: "1K" | "4K"): ModelDescriptor => ({
  id: `image-family-${tier.toLowerCase()}`, name: tier, operations: ["image.generate", "image.edit"],
  metadata: { imageFixedResolution: tier, supplier: "fixture", modelGroup: "group-a", protocol: "fixture-images" },
  parameters: [
    { key: "size", label: "尺寸", control: "dimensions", options: [{ value: tier === "1K" ? "1536x864" : "3840x2160", label: "16:9" }] },
    { key: "quality", label: "质量", control: "select", options: [{ value: "low", label: "低" }, { value: "high", label: "高" }] },
    { key: "n", label: "数量", control: "number", valueType: "integer", min: 1, max: 4 },
  ],
});
const low = model("1K"), high = model("4K");
const selection = { targetModelId: high.id, expectedModelId: low.id, expectedConnectionIdentity: "group-a/key-1" };
const current = (): CurrentImageResolutionState => ({ connectionIdentity: selection.expectedConnectionIdentity, provider: "rest",
  models: [low, high], currentModelId: low.id, operation: "image.generate", parameters: { size: "1536x864", quality: "high", n: 1 } });

it("finishes pending edits, then uses the latest parameters in one atomic custom selection", () => {
  const latest = current(), order: string[] = [], commit = vi.fn();
  const changed = applyImageResolutionModelSelection(selection, {
    finishEdits: () => { order.push("finish"); latest.parameters = { size: "1600x900", quality: "low", n: 3, maskAssetId: "mask", seed: 17 }; },
    readCurrent: () => { order.push("read"); return latest; },
    commit,
  });
  expect(changed).toBe(true); expect(order).toEqual(["finish", "read"]);
  expect(commit).toHaveBeenCalledExactlyOnceWith({ model: high.id, qualityMode: "custom",
    parameters: { size: "1600x900", quality: "low", n: 3, maskAssetId: "mask", seed: 17 } });
});

it.each(["currentModelId", "connectionIdentity"] as const)("rejects a stale action after %s changes during draft completion", field => {
  const latest = current(), commit = vi.fn();
  expect(applyImageResolutionModelSelection(selection, { finishEdits: () => { latest[field] = "changed"; }, readCurrent: () => latest, commit })).toBe(false);
  expect(commit).not.toHaveBeenCalled();
});

it("recomputes the material operation after draft completion and rejects an incompatible target", () => {
  const latest = current(), commit = vi.fn();
  latest.models = [low, { ...high, operations: ["image.generate"] }];
  expect(applyImageResolutionModelSelection(selection, { finishEdits: () => { latest.operation = "image.edit"; }, readCurrent: () => latest, commit })).toBe(false);
  expect(commit).not.toHaveBeenCalled();
});

it("does not commit if the node was removed while finishing the current edit", () => {
  const commit = vi.fn();
  expect(applyImageResolutionModelSelection(selection, { finishEdits: () => undefined, readCurrent: () => null, commit })).toBe(false);
  expect(commit).not.toHaveBeenCalled();
});
