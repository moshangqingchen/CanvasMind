import { describe, expect, it } from "vitest";
import { resolutionPriceParts, resolutionPriceUnitNote } from "./resolution-price-presentation";
describe("resolution tariff presentation", () => {
  it("preserves tiny numbers and separates their exact currency/unit without conversion", () => {
    expect(resolutionPriceParts("0.000001 CNY / 张")).toEqual({ amount: "0.000001", unit: "CNY / 张" });
    expect(resolutionPriceParts("1e-7 CNY / 张")).toEqual({ amount: "1e-7", unit: "CNY / 张" });
    expect(resolutionPriceParts("1,250 CNY / 张")).toEqual({ amount: "1,250", unit: "CNY / 张" });
    expect(resolutionPriceParts("参考图编辑 · 0.125–0.25 USD / 张 · 历史条件价")).toEqual({ amount: "0.125–0.25", unit: "USD / 张" });
    expect(resolutionPriceUnitNote([{ label: "1K", unit: "CNY / 张" }, { label: "2K", unit: "CNY / 张" }, { label: "4K", unit: null }])).toBe("单位：CNY / 张");
  });
  it("preserves legacy currency symbols and rejects partial or multiple rates", () => {
    expect(resolutionPriceParts("¥0.1/张")).toEqual({ amount: "0.1", unit: "¥ / 张" });
    expect(resolutionPriceParts("$1e-7/张")).toEqual({ amount: "1e-7", unit: "$ / 张" });
    expect(resolutionPriceParts("1,25 CNY / 张")).toEqual({ amount: "—", unit: null });
    expect(resolutionPriceParts("1e--7 CNY / 张")).toEqual({ amount: "—", unit: null });
    expect(resolutionPriceParts("1K 0.1 CNY / 张；4K 0.2 CNY / 张")).toEqual({ amount: "—", unit: null });
    expect(resolutionPriceParts("0.1 CNY / 张 0.2 USD / 张")).toEqual({ amount: "—", unit: null });
  });
  it("does not invent a number or common currency for missing or mixed tariffs", () => {
    expect(resolutionPriceParts("—")).toEqual({ amount: "—", unit: null });
    expect(resolutionPriceParts("按实际 Token 计费")).toEqual({ amount: "—", unit: null });
    expect(resolutionPriceUnitNote([{ label: "1K", unit: "USD / 张" }, { label: "2K", unit: "CNY / 张" }]))
      .toBe("单位：1K USD / 张；2K CNY / 张");
  });
});
