import { expect, it } from "vitest";
import type { ModelDescriptor, ModelParameterDescriptor } from "@super-canvas/providers";
import { imageDimensionsIntent } from "./image-dimensions-intent";
import { imageTierUnitPrice } from "./image-tier-price";

const size: ModelParameterDescriptor = { key: "size", label: "尺寸", control: "dimensions", allowCustomValue: true,
  options: [{ value: "1024x1024", label: "1K · 1:1 · 1024 × 1024" }, { value: "2048x2048", label: "2K · 1:1 · 2048 × 2048" }] };
const model: ModelDescriptor = { id: "exact-image-tariff", name: "Exact", operations: ["image.generate", "image.edit"],
  metadata: { imageUserSizePresets: "2026-10-11" }, parameters: [size,
    { key: "quality", label: "质量", control: "select", options: [{ value: "high", label: "高" }] },
    { key: "n", label: "数量", control: "number", min: 1, max: 4 }],
  pricing: { kind: "tiered", billingUnit: "image", currency: "CNY", confidence: "exact", checkedAt: "2026-11-17",
    tiers: [{ id: "1k", label: "1K", dimension: "resolution", value: "1K", price: .000001 },
      { id: "2k", label: "2K", dimension: "resolution", value: "2K", price: .025 }] } };
const context = { model, hasSizeControl: true, hasAspectRatioControl: true, aspectRatioKey: "aspect_ratio" };
it("prices each exact size intent with the same retained quality/count and operation as the explicit write", () => {
  const saved = { size: "1024x1024", size_tier: "1K", aspect_ratio: "16:9", n: 3, quality: "high", seed: 77 };
  const before = structuredClone(saved);
  const first = imageDimensionsIntent(saved, size, context, "image-generation", "1024x1024", "1K");
  const second = imageDimensionsIntent(saved, size, context, "image-generation", "2048x2048", "2K");
  expect(first).toMatchObject({ n: 3, quality: "high", seed: 77, size: "1024x1024", size_tier: "1K", aspect_ratio: "1:1" });
  expect(second).toMatchObject({ n: 3, quality: "high", seed: 77, size: "2048x2048", size_tier: "2K", aspect_ratio: "1:1" });
  expect(imageTierUnitPrice(model, first, "image.edit")).toBe("0.000001 CNY / 张");
  expect(imageTierUnitPrice(model, second, "image.edit")).toBe("0.025 CNY / 张");
  expect(imageTierUnitPrice({ ...model, metadata: { ...model.metadata, catalogUnavailablePriceOperations: ["image.edit"] } }, second, "image.edit")).toBe("—");
  expect(saved).toEqual(before);
});
it("updates an existing legacy tier only on an explicit pixel selection", () => {
  const migrated = { ...model, metadata: { ...model.metadata, imageResolutionTierParameter: "image_size", imageLegacyResolutionTierKeys: ["image_size", "imageSize", "resolution"] } };
  const saved = Object.freeze({ image_size: "1K", resolution: "1K", seed: 7 });
  const changed = imageDimensionsIntent(saved, size, { ...context, model: migrated }, "image-generation", "2048x2048", "2K");
  expect(changed).toMatchObject({ image_size: "2K", resolution: "2K", size_tier: "2K", size: "2048x2048", seed: 7 });
  expect(changed).not.toHaveProperty("imageSize");
  const automatic = imageDimensionsIntent(changed, size, { ...context, model: migrated }, "image-generation", "auto", null);
  expect(automatic).not.toHaveProperty("image_size"); expect(automatic).not.toHaveProperty("resolution");
  expect(saved).toEqual({ image_size: "1K", resolution: "1K", seed: 7 });
});
it("retains an independent tier and explicit unrelated fields when size has no coupling contract", () => {
  const independent = { ...model, metadata: { imageResolutionTierParameter: "image_size", imageNativeParameterContract: true } };
  const saved = { size: "auto", image_size: "4K", quality: "legacy", n: 8, custom: true };
  expect(imageDimensionsIntent(saved, size, { ...context, model: independent }, "image-generation", "1024x1024", null))
    .toMatchObject({ size: "1024x1024", image_size: "4K", quality: "legacy", n: 8, custom: true });
});
