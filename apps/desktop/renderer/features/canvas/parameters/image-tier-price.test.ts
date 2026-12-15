import { expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { createNodeParameterQuote } from "../../../lib/node-parameter-quote";
import { resolutionPriceParts } from "./resolution-price-presentation";
import { imageTierUnitPrice } from "./image-tier-price";
const model: ModelDescriptor = {
  id: "image-4k", name: "4K", operations: ["image.generate"],
  parameters: [
    { key: "quality", label: "质量", control: "select", default: "high", options: [{ value: "low", label: "低" }, { value: "high", label: "高" }] },
    { key: "n", label: "数量", control: "number", valueType: "integer", min: 1, max: 4, default: 1 },
  ],
  pricing: { kind: "tiered", billingUnit: "image", currency: "CNY", confidence: "exact", checkedAt: "2026-11-16",
    tiers: [
      { id: "low", label: "低", dimension: "quality", value: "low", price: 0.000001 },
      { id: "high", label: "高", dimension: "quality", value: "high", price: 0.000005 },
    ] },
};
it("uses the candidate's quality conditions, keeps tiny unit prices and never labels a three-image total as unit price", () => {
  expect(imageTierUnitPrice(model, { quality: "low", n: 3 })).toBe("0.000001 CNY / 张");
  expect(imageTierUnitPrice(model, { quality: "high", n: 3 })).toBe("0.000005 CNY / 张");
});
it("does not put validation text or an unpriced combination into the candidate price", () => {
  expect(imageTierUnitPrice(model, { quality: "legacy", n: 3 })).toBe("—");
  expect(imageTierUnitPrice({ ...model, pricing: undefined }, { quality: "low", n: 3 })).toBe("—");
  expect(imageTierUnitPrice(model, { quality: "high", n: 8 })).toBe("—");
});

it("does not borrow a generate tariff for an explicitly unavailable edit operation", () => {
  const dual: ModelDescriptor = { ...model, operations: ["image.generate", "image.edit"],
    metadata: { catalogUnavailablePriceOperations: ["image.edit"] } };
  expect(imageTierUnitPrice(dual, { quality: "low", n: 2 }, "image.generate")).toBe("0.000001 CNY / 张");
  expect(imageTierUnitPrice(dual, { quality: "low", n: 2 }, "image.edit")).toBe("—");
});

it("uses an exact edit-only price evidence branch for edit, without leaking it to generate", () => {
  const dual: ModelDescriptor = { ...model, operations: ["image.generate", "image.edit"], pricing: { ...model.pricing!,
    evidence: { sourceKey: "fixture-edit", status: "published", operations: ["image.edit"], checkedAt: "2026-11-16" } } };
  expect(imageTierUnitPrice(dual, { quality: "high", n: 2 }, "image.edit")).toBe("0.000005 CNY / 张");
  expect(imageTierUnitPrice(dual, { quality: "high", n: 2 }, "image.generate")).toBe("—");
});

it("labels a matching retained unit tariff while leaving the current estimate empty", () => {
  const stamp = "2026-11-11T12:30:00Z";
  const saved: ModelDescriptor = { ...model, operations: ["image.generate", "image.edit"],
    metadata: { priceStatus: "partial", catalogUnavailablePriceOperations: ["image.edit"] },
    pricing: { ...model.pricing!, checkedAt: stamp, sourceUrl: "https://example.com/catalog" } };
  const params = { quality: "low", n: 3 };
  const price = imageTierUnitPrice(saved, params, "image.generate");
  expect(price).toBe(`上次 0.000001 CNY / 张 · ${stamp}`);
  expect(resolutionPriceParts(price)).toEqual({ amount: "0.000001", unit: "CNY / 张（上次报价）" });
  expect(createNodeParameterQuote(saved, params, "image.generate").estimate).toBeUndefined();
  expect(imageTierUnitPrice(saved, params, "image.edit")).toBe("—");
  expect(imageTierUnitPrice(saved, { quality: "invalid" }, "image.generate")).toBe("—");
  expect(imageTierUnitPrice({ ...saved, metadata: { ...saved.metadata, supplierPriceConflict: true } }, params, "image.generate")).toBe("—");
});
