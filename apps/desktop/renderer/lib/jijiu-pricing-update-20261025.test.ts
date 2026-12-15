import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jijiuVideoModel } from "@super-canvas/providers/jijiu-video-contract";
import { jijiuCatalogMediaPricing } from "../../../../packages/providers/src/jijiu-catalog-pricing";
import { jiasuVideoModel } from "../../../../packages/providers/src/jiasu-video-contract";
import { modelEstimatedCost, modelPriceSummary } from "./model-display";
const frozen = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/jijiu-contract-update-20261025.json", import.meta.url), "utf8"));
function model(id: string) {
  const row = frozen.data.find((m: {model_name: string}) => m.model_name === id), value = jijiuVideoModel(id, undefined, row.enable_groups[0])!;
  return { ...value, pricing: jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: row.enable_groups[0], groupMultiplier: 1 })!.pricing };
}
describe("Jijiu October25 actual request quote projection", () => {
  it("selects D's video-reference tier without changing wire resolution or adding input duration", () => {
    const value = model("稳定seedance-2.5全参D"), p = { duration: 10, resolution: "720p", has_reference_video: true };
    expect(modelPriceSummary(value, p)).toBe("0.44 CNY / 秒"); expect(modelEstimatedCost(value, p)).toBe("4.4 CNY"); expect(p.resolution).toBe("720p");
    expect(modelEstimatedCost(value, { ...p, has_reference_video: false })).toBe("3.99 CNY");
    expect(modelEstimatedCost(value, { duration: 10, resolution: "720p" })).toBeUndefined();
  });
  it("uses E's output-only duration and refuses its saved removed480p tier", () => {
    const value = model("稳定seedance-2.5全参E");
    expect(modelEstimatedCost(value, { duration: 10, resolution: "1080p", has_reference_video: true })).toBe("10 CNY");
    expect(modelEstimatedCost(value, { duration: 10, resolution: "480p" })).toBeUndefined();
  });
  it("shows conditional official25 rates but withholds an uncertain total for reference-video billing", () => {
    const value = model("官转seedance-2.5全参");
    expect(modelPriceSummary(value, { duration: 10, resolution: "720p", has_reference_video: true })).toBe("0.48 CNY / 秒");
    expect(modelEstimatedCost(value, { duration: 10, resolution: "720p", has_reference_video: true })).toBeUndefined();
    expect(modelEstimatedCost(value, { duration: 10, resolution: "720p", has_reference_video: false })).toBe("7.5 CNY");
    const special = model("SD2.5特价301010线路一");
    expect(modelEstimatedCost(special, { duration: 5, resolution: "720p" })).toBe("6.5 CNY");
    expect(modelEstimatedCost(special, { duration: 5, resolution: "480p" })).toBeUndefined();
  });
  it("does not turn a Jiasu routed facade quote into a final model charge", () => {
    const value = { ...jiasuVideoModel("sd-2.5-J4-官转")!, pricing: { kind: "per-request" as const, currency: "CNY", billingUnit: "request" as const, unitAmount: 1, confidence: "exact" as const, checkedAt: "2026-10-25" } };
    const params = { duration: 5, routing_preference: "price", routing_order: ["sd-2.5-J2-1"] };
    expect(modelEstimatedCost(value, params)).toBeUndefined(); expect(modelPriceSummary(value, params)).toContain("实际成交型号");
  });
});
