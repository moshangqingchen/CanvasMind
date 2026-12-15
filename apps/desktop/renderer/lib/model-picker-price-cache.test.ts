import { describe, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { modelPickerPriceData } from "./model-picker-data";
import { createModelPickerPriceDataCache } from "./model-picker-price-cache";

const model = (amount = .08): ModelDescriptor => ({ id: "image-family", name: "Image family", operations: ["image.generate", "image.edit"],
  pricing: { kind: "per-image", currency: "USD", unitAmount: amount, checkedAt: "2026-11-17T00:00:00Z", confidence: "exact" } });

describe("canvas presentation tariff cache", () => {
  it("parses one shared descriptor once for 200 nodes without changing its tariff", () => {
    const descriptor = model(), before = structuredClone(descriptor);
    const compute = vi.fn(modelPickerPriceData), resolve = createModelPickerPriceDataCache(compute);
    const values = Array.from({ length: 200 }, () => resolve(descriptor));
    expect(new Set(values)).toEqual(new Set([modelPickerPriceData(descriptor)]));
    expect(compute).toHaveBeenCalledTimes(1);
    expect(descriptor).toEqual(before);
  });

  it("does not merge equal model IDs from different group, currency or operation evidence", () => {
    const generate = model();
    generate.metadata = { supplierId: "supplier-a", groupId: "native" };
    generate.pricing!.evidence = { sourceKey: "native", checkedAt: "2026-11-17T00:00:00Z", status: "published", operations: ["image.generate"], sourceUrl: "https://example.invalid/native" };
    const edit = { ...model(.2), metadata: { supplierId: "supplier-b", groupId: "edit" } };
    edit.pricing = { ...edit.pricing!, currency: "CNY", evidence: { sourceKey: "edit", checkedAt: "2026-11-16T00:00:00Z", status: "retained", operations: ["image.edit"], sourceUrl: "https://example.invalid/edit" } };
    const compute = vi.fn(modelPickerPriceData), resolve = createModelPickerPriceDataCache(compute);
    expect(resolve(generate)).toBe(modelPickerPriceData(generate));
    expect(resolve(edit)).toBe(modelPickerPriceData(edit));
    expect(resolve(generate)).not.toBe(resolve(edit));
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("recomputes fresh descriptors immediately and expires at the next presentation pass", () => {
    const original = model(), refreshed = model(.3), compute = vi.fn(modelPickerPriceData);
    const firstPass = createModelPickerPriceDataCache(compute);
    expect(firstPass(original)).not.toBe(firstPass(refreshed));
    expect(firstPass(refreshed)).toContain("0.3");
    const nextPass = createModelPickerPriceDataCache(compute);
    expect(nextPass(refreshed)).toBe(firstPass(refreshed));
    expect(compute).toHaveBeenCalledTimes(3);
    // Even a caller reusing a descriptor object between passes cannot retain
    // yesterday's evidence: the next pass has a separate cache lifetime.
    refreshed.pricing = { ...refreshed.pricing!, unitAmount: .4 };
    expect(createModelPickerPriceDataCache(compute)(refreshed)).toContain("0.4");
  });

  it("keeps missing prices missing", () => {
    const resolve = createModelPickerPriceDataCache();
    expect(resolve(undefined)).toBe("—");
    expect(resolve(null)).toBe("—");
    expect(resolve({ id: "no-price", name: "No price", operations: [] })).toBe("—");
  });
});
