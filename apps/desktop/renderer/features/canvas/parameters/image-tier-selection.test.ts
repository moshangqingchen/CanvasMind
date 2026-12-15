import { expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { declaredFixedImageTier, imageTierPresentation, planImageResolutionModelChange } from "./image-tier-selection";

const model = (tier: "1K" | "2K" | "4K", overrides: Partial<ModelDescriptor> = {}): ModelDescriptor => ({
  id: `image-family-${tier.toLowerCase()}`, name: tier, operations: ["image.generate", "image.edit"],
  metadata: { imageFixedResolution: tier, supplier: "fixture", modelGroup: "group-a", protocol: "fixture-images" },
  parameters: [
    { key: "size", label: "尺寸", control: "dimensions", options: [
      { value: "auto", label: "自动（供应商默认）" },
      { value: tier === "4K" ? "3840x2160" : "1536x864", label: `${tier} · 16:9` },
    ] },
    { key: "quality", label: "质量", control: "select", default: "high", options: [{ value: "low", label: "低" }, { value: "high", label: "高" }] },
    { key: "n", label: "数量", control: "number", valueType: "integer", min: 1, max: 4 },
  ], ...overrides,
});
const low = model("1K"), high = model("4K");
const scope = { connectionIdentity: "connection/source/account/group/key-epoch", provider: "rest", models: [low, high], operation: "image.edit" as const };

it("distinguishes parameter, fixed and independently billed model tiers", () => {
  expect(imageTierPresentation({ ...scope, selected: low, parameters: {} }).kind).toBe("model");
  expect(imageTierPresentation({ ...scope, models: [low], selected: low, parameters: {} })).toMatchObject({ kind: "fixed", fixedTier: "1K" });
  const parameter = { ...low, id: "ordinary-image", metadata: {} };
  expect(imageTierPresentation({ ...scope, selected: parameter, parameters: {} }).kind).toBe("parameter");
});

it("does not turn one historical output sample into a fixed contract or hide other parameter tiers", () => {
  const historical = model("1K", { metadata: { imageSupportedResolutions: ["1K"], imageRequestResolutions: ["1K", "2K", "4K"],
    imageUnsupportedResolutions: [], imageTierSource: "historical-request-output-sample" } });
  expect(declaredFixedImageTier(historical)).toBeUndefined();
  expect(imageTierPresentation({ ...scope, models: [historical], selected: historical, parameters: {} }).kind).toBe("parameter");
  expect(declaredFixedImageTier({ ...historical, metadata: { imageSupportedResolutions: ["1K"], imageUnsupportedResolutions: ["2K", "4K"] } })).toBe("1K");
  expect(declaredFixedImageTier({ ...historical, metadata: { imageSupportedResolutions: ["1K"], imageResolutionMode: "fixed-model-tier-and-ratio" } })).toBe("1K");
});

it("does not infer a sibling route from suffix alone, another group, an operation gap or ambiguous rows", () => {
  for (const candidate of [
    model("4K", { metadata: {} }),
    model("4K", { metadata: { ...high.metadata, modelGroup: "group-b" } }),
    model("4K", { metadata: { ...high.metadata, canvasRunnable: false } }),
    model("4K", { operations: ["image.generate"] }),
  ]) expect(imageTierPresentation({ ...scope, models: [low, candidate], selected: low, parameters: {} }).kind).toBe("fixed");
  expect(imageTierPresentation({ ...scope, models: [low, high, high], selected: low, parameters: {} }).kind).toBe("fixed");
});

it("keeps legal quality, count, masks and unrelated values while changing size and model together", () => {
  const parameters = { size: "1536x864", size_tier: "1K", quality: "low", n: 3, seed: 42, maskAssetId: "mask", background: "transparent", output_format: "png" };
  const before = JSON.stringify([scope.models, parameters]);
  const plan = planImageResolutionModelChange({ ...scope, currentModelId: low.id, targetModelId: high.id, parameters });
  expect(plan).toMatchObject({ modelId: high.id, parameters: { ...parameters, size: "3840x2160", size_tier: "4K" }, retainedIssueKeys: [] });
  expect(plan?.changedKeys.sort()).toEqual(["size", "size_tier"]);
  expect(JSON.stringify([scope.models, parameters])).toBe(before);
});

it("retains an old unsupported value and reports it instead of silently taking target defaults", () => {
  const plan = planImageResolutionModelChange({ ...scope, currentModelId: low.id, targetModelId: high.id,
    parameters: { size: "1536x864", quality: "legacy-quality", n: 8 } });
  expect(plan?.parameters).toMatchObject({ quality: "legacy-quality", n: 8 });
  expect(plan?.retainedIssueKeys.sort()).toEqual(["n", "quality"]);
});

it("refuses a stale identity and a no-op selection", () => {
  expect(planImageResolutionModelChange({ ...scope, currentModelId: low.id, expectedModelId: "older-model", targetModelId: high.id, parameters: {} })).toBeNull();
  expect(planImageResolutionModelChange({ ...scope, currentModelId: low.id, targetModelId: high.id, parameters: {}, expectedConnectionIdentity: "older-key" })).toBeNull();
  expect(planImageResolutionModelChange({ ...scope, currentModelId: low.id, targetModelId: low.id, parameters: {} })).toBeNull();
  expect(planImageResolutionModelChange({ ...scope, models: [low, low, high], currentModelId: low.id, targetModelId: high.id, parameters: {} })).toBeNull();
});

it("chooses from the destination's current operation and quality constraints instead of its raw pixel menu", () => {
  const constrained = { ...high, parameters: high.parameters!.map(item => item.key !== "size" ? item : {
    ...item, operations: ["image.edit" as const], constraints: [{ when: [{ parameter: "quality", values: ["low"] }],
      options: [{ value: "4096x4096", label: "4K · 1:1" }] }],
  }) };
  const plan = planImageResolutionModelChange({ ...scope, models: [low, constrained], currentModelId: low.id, targetModelId: high.id,
    parameters: { size: "1536x864", quality: "low", n: 3 } });
  expect(plan?.parameters).toEqual({ size: "4096x4096", quality: "low", n: 3 });
  expect(plan?.retainedIssueKeys).toEqual([]);
  expect(plan?.parameters.size).not.toBe("3840x2160");
});

it("uses the latest supplied values and never imports a previously saved target selection", () => {
  const plan = planImageResolutionModelChange({ ...scope, currentModelId: low.id, targetModelId: high.id, parameters: { size: "auto", quality: "low", n: 4 } });
  expect(plan?.parameters).toEqual({ size: "auto", quality: "low", n: 4 });
});

it.each(["3210x2220", "2:1", "legacy-size"])("does not invent a tier request field or rewrite independent/old size %s", size => {
  const plan = planImageResolutionModelChange({ ...scope, currentModelId: low.id, targetModelId: high.id,
    parameters: { size, quality: "low", n: 2 } });
  expect(plan?.parameters).toEqual({ size, quality: "low", n: 2 });
});

it.each(["empty", "inferred"])("can plan an unknown-operation member with an exact fixed-tier contract (%s)", provenance => {
  const models = [low, high].map(item => ({ ...item, operations: provenance === "empty" ? [] : item.operations,
    metadata: { ...item.metadata, ...(provenance === "inferred" ? { operationsSource: "inferred" } : {}) } }));
  const context = { ...scope, models, parameters: { size: "1536x864", quality: "low", n: 3 } };
  expect(imageTierPresentation({ ...context, selected: models[0] }).kind).toBe("model");
  expect(planImageResolutionModelChange({ ...context, currentModelId: low.id, targetModelId: high.id }))
    .toMatchObject({ modelId: high.id, parameters: { size: "3840x2160", quality: "low", n: 3 } });
});

it("keeps the versioned application preset tier as a real preference, not a fabricated protocol field", () => {
  const models = [low, high].map(item => ({ ...item, metadata: { ...item.metadata, imageUserSizePresets: "2026-10-11" } }));
  expect(planImageResolutionModelChange({ ...scope, models, currentModelId: low.id, targetModelId: high.id, parameters: { size: "1536x864" } })?.parameters)
    .toEqual({ size: "3840x2160", size_tier: "4K" });
});
