import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { createNodeParameterQuote, missingParameterHint, missingRequiredParameters } from "./node-parameter-quote";

const rate = { kind: "per-image", currency: "CNY", billingUnit: "image", confidence: "exact", checkedAt: "2026-12-12T00:00:00Z" } as const;
const fields = ["series", "quality"].map(key => ({
  key, label: key === "series" ? "模型系列" : "质量", control: "select" as const, required: true,
  options: (key === "series" ? ["a", "b"] : ["high", "low"]).map(value => ({ value, label: value })),
}));
const tiers = [0.423529412, 0.470588236, 0.08, 0.2].map((price, i) => ({
  price, id: String(i), label: String(i), conditionMode: "all" as const, conditions: [
    { parameter: "series", value: i % 2 ? "b" : "a", operator: "equals" as const },
    { parameter: "quality", value: i < 2 ? "high" : "low", operator: "equals" as const },
  ],
}));
const model: ModelDescriptor = { id: "fixture", name: "Fixture", operations: ["image.generate", "image.edit"], parameters: fields, pricing: { ...rate, tiers } };
describe("unselected tariffs", () => {
  it("prices only the unselected choices and keeps the unit amount separate from the requested quantity", () => {
    const p = Object.freeze({ quality: "high", n: 2 });
    const q = createNodeParameterQuote(model, p, "image.generate");
    expect(q.priceRange).toBe("0.8471–0.9412 CNY（参考）");
    expect(q.unitPriceRange).toBe("0.4235–0.4706 CNY / 张");
    expect(q.estimate).toBeUndefined();
    expect(missingParameterHint(q.missingParameters!)).toBe("请选择模型系列");
    expect(p).not.toHaveProperty("series");
    expect(createNodeParameterQuote(model, { n: 1 }, "image.generate").priceRange).toBe("0.08–0.4706 CNY（参考）");
    expect(createNodeParameterQuote(model, { ...p, series: "a" }, "image.generate").displayCost).toBe("0.847058824 CNY");
  });

  it("does not extrapolate absent, stale, incompatible or open-ended tariff branches", () => {
    const evidence = { sourceKey: "fixture", status: "published" as const, checkedAt: rate.checkedAt };
    const subset = (entries: NonNullable<ModelDescriptor["pricing"]>["tiers"]) => ({ ...model, pricing: { ...rate, tiers: entries } });
    for (const m of [
      subset(tiers.slice(0, 1)), subset([tiers[0]!, { ...tiers[1]!, evidence: { ...evidence, status: "retained" } }]),
      subset([tiers[0]!, { ...tiers[1]!, evidence: { ...evidence, operations: ["image.edit"] } }]),
      { ...model, parameters: fields.map(p => ({ ...p, allowCustomValue: true })) },
      { ...model, metadata: { priceStatus: "conflict" } },
      { ...model, metadata: { priceSource: "generated-result" } },
    ]) {
      const q = createNodeParameterQuote(m, { quality: "high" }, "image.generate");
      expect(q.displayCost).toBe("—");
      expect(q.referencePrice).toBeUndefined();
    }
  });

  it("respects operation, conditional requirements, valid zeroes and false switches without requiring unrelated fields", () => {
    const data: ModelDescriptor = { ...model, parameters: [
      { key: "toggle", control: "toggle", required: true, default: false, label: "开关" },
      { key: "seed", control: "number", required: true, label: "种子" },
      { ...fields[0]!, operations: ["image.edit"], visibleWhen: [{ parameter: "toggle", values: [true] }] },
      { key: "note", control: "text", label: "备注", constraints: [{ when: [{ parameter: "toggle", values: [true] }], required: true }] },
    ] };
    expect(missingRequiredParameters(data, { seed: 0 }, "image.generate")).toEqual([]);
    expect(missingParameterHint(missingRequiredParameters(data, { seed: 0, toggle: true, note: " " }, "image.generate"))).toBe("请填写备注");
    expect(missingParameterHint(missingRequiredParameters(data, { seed: 0, toggle: true, note: "ok" }, "image.edit"))).toBe("请选择模型系列");
  });

  it("uses a resolution-specific rate only as a reference until length is known", () => {
    const video: ModelDescriptor = { id: "video", name: "Video", operations: ["video.generate"],
      pricing: { ...rate, kind: "tiered", billingUnit: "second", tiers: ["720p", "1080p"].map((value, i) => ({
        label: value, dimension: "resolution", value, id: value, price: i ? 0.4 : 0.2 })) } };
    expect(createNodeParameterQuote(video, { resolution: "1080p" })).toMatchObject({ displayCost: "—", referencePrice: "0.4 CNY / 秒" });
    expect(createNodeParameterQuote(video, { resolution: "1080p", duration: 5 }).displayCost).toBe("2 CNY");
    expect(createNodeParameterQuote(video, { resolution: "1080p", duration: 0 }).referencePrice).toBeUndefined();
  });
});
