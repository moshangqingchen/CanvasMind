import { describe, expect, it } from "vitest";
import { parseSupplierCatalog } from "@super-canvas/providers";
import { chentuCatalogFromPricing, chentuVideoConnectorForModels, resolveChentuScannedGroup } from "./chentu-catalog";
import { miaowuPriceContext } from "./miaowu-price-context";
import { modelEstimatedCost } from "./model-display";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";

const group = "视频模型", site = "https://tu.988236.xyz", id = "happywan-线路4";
const row = { model_name: id, enable_groups: [group], supported_endpoint_types: ["openai-video"], billing_mode: "per_second",
  description: "生成视频与参考视频按所选分辨率分别计费，不提供按条计费。",
  billing_usage_schema: { reference_seconds: { type: "number", unit: "second" } },
  video_unit_prices: { per_second: { resolutions: { "480p": .11, "720p": .16, "1080p": .3 } } } };
const checkedAt = "2026-12-13T04:19:59.199Z";

describe("辰途广场分组报价和通用目录", () => {
  it("calculates route 4 only with known input duration, including after a price refresh", () => {
    const catalog = { ...parseSupplierCatalog({ group_ratio: { [group]: 1 }, data: [row] }, { supplierSiteUrl: site, multiplier: 1, currency: "CNY", checkedAt }),
      status: "live" as const, checkedAt, complete: true };
    const model = applySupplierCatalogPrices([{ id, name: id, operations: ["video.generate"], outputKinds: ["video"] }], group, catalog, site)[0]!;
    const p = { resolution: "720p", duration: 6 }, assets = [{ id: "clip", kind: "video" }];
    expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, assets, { clip: 4 }) })).toBe("1.6 CNY");
    expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, [], {}) })).toBe("0.96 CNY");
    expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, assets, {}) })).toBeUndefined();
  });
  it("uses a scoped transport and never expands a Key from the marketplace", () => {
    const stable = "seedream稳定生图", original = "seedream生图", image = "seedream-5.0-pro全参";
    const catalog = chentuCatalogFromPricing({ group_ratio: { [group]: 1, [stable]: 1.4, [original]: 1 }, data: [row, {
      model_name: image, enable_groups: [stable], quota_type: 1, model_price: .085714285714, supported_endpoint_types: ["openai"] }] });
    const video = resolveChentuScannedGroup(catalog, group, [id]).canvasModels;
    expect(video[0]?.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max: 45, default: 5 });
    expect(chentuVideoConnectorForModels(video).modelOverrides?.[id]?.submit?.path).toBe("/v1/videos");
    expect(resolveChentuScannedGroup(catalog, group, []).canvasModels).toEqual([]);
    expect(resolveChentuScannedGroup(catalog, original, [image]).canvasModels).toEqual([]);
    const model = resolveChentuScannedGroup(catalog, stable, [image]).canvasModels[0];
    expect(model?.operations).toEqual(["image.generate"]);
    expect(model?.parameters?.find(p => p.key === "size")?.options?.some(o => o.label.startsWith("4K"))).toBe(true);
    expect(model?.pricing?.unitAmount).toBeCloseTo(.12);
  });
});
