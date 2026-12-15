import { describe, expect, it } from "vitest";
import { parseSupplierCatalog, type ModelDescriptor } from "@super-canvas/providers";
import { cangyuanCatalogFromPricing } from "./cangyuan-catalog";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelEstimatedCost } from "./model-display";
import { miaowuPriceContext } from "./miaowu-price-context";

const checkedAt = "2026-12-13T04:19:58.873Z";
const site = "https://ai.cangyuansuanli.cn";
const id = "happywan-TE-s";
const groups = ["VIDEO", "全模型-无claude/gpt"] as const;
const billing = 'has(param("resolution"), "480") ? tier("480p", (vs == 0 ? 5 * 0.165 : vs * 0.165) + ivs * 0.165) : has(param("resolution"), "720") ? tier("720p", (vs == 0 ? 5 * 0.33 : vs * 0.33) + ivs * 0.33) : tier("1080p", (vs == 0 ? 5 * 0.57 : vs * 0.57) + ivs * 0.57)';
const row = { model_name: id, quota_type: 1, enable_groups: groups, supported_endpoint_types: ["openai-video"],
  billing_mode: "tiered_expr", billing_capability: "video", video_ui_params: { id }, billing_expr: billing };
const payload = { group_ratio: { VIDEO: 1, "全模型-无claude/gpt": .5 }, data: [row] };

describe("沧元 HappyWan 输出时长与参考视频时长", () => {
  it.each(groups)("sums all reference clips for %s and leaves incomplete totals blank", group => {
    const catalog = { ...parseSupplierCatalog(payload, { supplierSiteUrl: site, currency: "CNY", multiplier: 1, checkedAt }),
      status: "live" as const, checkedAt, complete: true };
    const source: ModelDescriptor = { id, name: id, operations: ["video.generate"], outputKinds: ["video"] };
    const shared = applySupplierCatalogPrices([source], group, catalog, site)[0]!;
    const dedicated = cangyuanCatalogFromPricing(payload, checkedAt).groups[group].find(m => m.id === id)!;
    for (const model of [shared, dedicated]) {
      expect(model.metadata?.billingIncludesInputDuration).toBe(true);
      const assets = [{ id: "a", kind: "video" }, { id: "b", kind: "video" }];
      const p = { resolution: "720P", duration: 5, aspect_ratio: "16:9" };
      expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, assets, { a: 2, b: 3 }) })).toBe(group === "VIDEO" ? "3.3 CNY" : "1.65 CNY");
      expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, assets, { a: 2 }) })).toBeUndefined();
      expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, [], {}) })).toBe(group === "VIDEO" ? "1.65 CNY" : "0.825 CNY");
    }
  });
});
