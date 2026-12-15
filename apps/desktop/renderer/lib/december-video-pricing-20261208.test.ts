import { describe, expect, it } from "vitest";
import { modelPriceAmount, monsterImageBillingConflict, parseSupplierCatalog, type ModelDescriptor } from "@super-canvas/providers";
import { cangyuanCatalogFromPricing } from "./cangyuan-catalog";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelEstimatedCost } from "./model-display";
import { miaowuPriceContext } from "./miaowu-price-context";
import { reduceCatalogPrices } from "./catalog-price-observations";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { ProviderConnectionRecord } from "@super-canvas/db";

const checkedAt = "2026-12-08T12:00:00Z";
const cangyuan = "https://ai.cangyuansuanli.cn";
const groups = ["VIDEO", "全模型-无claude/gpt"];
const base = { quota_type: 1, enable_groups: groups, supported_endpoint_types: ["openai-video"] };
const flat = { ...base, model_name: "happywan-TE", model_price: 2.5, billing_mode: "per_request", request_unit: "generation",
  video_ui_params: { id: "happywan-TE" }, description: "¥3.9 / 条（480P / 720P / 1080P 同价）。" };
const expr = (id: string, expression: string) => ({ ...base, model_name: id, billing_capability: "video",
  video_ui_params: { id }, billing_mode: "tiered_expr", billing_expr: expression });
const payload = { group_ratio: { VIDEO: 1, "全模型-无claude/gpt": .5 }, data: [flat,
  expr("happywan-TE-s", 'has(param("resolution"), "480") ? tier("480p", (vs == 0 ? 5 : vs) * 0.165) : has(param("resolution"), "720") ? tier("720p", (vs == 0 ? 5 : vs) * 0.33) : tier("1080p", (vs == 0 ? 5 : vs) * 0.57)'),
  expr("happywan-prime-TE", 'tier("base", n * 3.9)'),
  expr("seedance-2.5-TE", 'has(param("resolution"), "4K") || has(param("resolution"), "4k") ? tier("4k", n * 19.8) : has(param("resolution"), "1080") ? tier("1080p", n * 14.8) : has(param("resolution"), "480") ? tier("480p", n * 3) : tier("720p", n * 3.8)'),
  expr("wan3.0-TE", 'has(param("resolution"), "1080") ? tier("1080p", n * 6) : tier("720p", n * 5)'),
] };
function refreshPrice(model: ModelDescriptor, group: string, source: string, groups: ReturnType<typeof parseSupplierCatalog>["groups"],
  path = "/api/pricing", groupId?: string) {
  const connection: ProviderConnectionRecord = { id: "key", name: group, provider: "openai", createdAt: checkedAt, updatedAt: checkedAt,
    config: { baseUrl: source, modelGroup: group, ...(groupId ? { accountKeyGroupId: groupId } : {}), modelCatalogModels: [model] as never } };
  const scope = catalogConnectionScopes(connection);
  return reduceCatalogPrices(undefined, { connection, models: [model], identityEpoch: "current", mode: "daily", observedAt: checkedAt,
    observations: [{ facts: { models: [], supplierGroups: groups }, receipt: {
      spec: catalogReadItem("supplier:pricing:anonymous", source + path, "catalog-offer", scope.anonymous, scope.apply),
      status: "succeeded", complete: true, freshness: "live", checkedAt,
      context: { observationCycleId: "refresh", runId: "refresh", identityEpoch: "current", dispatchSeq: 1 },
      coverage: { domain: "offers", modelIds: [model.id], groupIdentities: [scope.apply.groupIdentity!], exhaustive: true },
    } }] }).models[0]!;
}
describe("December supplier prices", () => {
  it("keeps all three live Monster group 18 declarations without applying older model snapshots to gpt-image-2.6", () => {
    const id = "gpt-image-2.6", site = "https://api.eaheng.com", name = "B4-GPT生图原生渠道（2.6Max高质量 0.18/张）";
    const description = "不同模型质量价格不同。token计费。", intervals = ["1K","2K","4K"].map(tier_label => ({ tier_label, per_request_price: 1.8 }));
    const model: ModelDescriptor = { id, name: id, operations: ["image.generate"], outputKinds: ["image"],
      pricing: { kind: "per-image", unitAmount: 1.8, currency: "USD", checkedAt: "2026-12-07T00:00:00Z", confidence: "exact", sourceUrl: site + "/api/v1/model-plaza" } };
    const row = { name: id, pricing: { billing_mode: "image", intervals } };
    const catalog = { ...parseSupplierCatalog({ data: { groups: [{ id: 18, name, description, models: [row] }] } }, { supplierSiteUrl: site, checkedAt }),
      checkedAt, complete: true, status: "live" as const };
    const incoming = catalog.groups[0]?.models[0]?.metadata;
    expect(incoming?.supplierPriceAlternatives).toMatchObject([
      { rawCurrency: null, displayCurrency: "USD", values: intervals.map(t => ({ resolution: t.tier_label, rawAmount: 1.8 })) },
      { text: "按 Token 计费，价格随型号和质量变化" }, { rawCurrency: null, rawAmount: .18, text: name }]);
    for (const result of [refreshPrice(model, name, site, catalog.groups, "/api/v1/model-plaza", "18"),
      applySupplierCatalogPrices([model],name,catalog,site,{supplierGroupId:"18"})[0]!]) {
      expect(result.pricing).toBeUndefined();
      expect(result.metadata?.supplierPriceAlternatives).toHaveLength(3);
      expect(modelEstimatedCost(result, { resolution: "4K" })).toBeUndefined();
    }
    const context = { siteUrl: site, groupId: 18, groupName: name, description, modelId: id, checkedAt };
    expect(monsterImageBillingConflict({ ...context, saved: true, checkedAt: "2026-11-22T00:00:00Z" })).toBeUndefined();
    expect(monsterImageBillingConflict({ ...context, groupId: 19, pricing: row.pricing })).toBeUndefined();
    expect(monsterImageBillingConflict({ ...context, pricing: { ...row.pricing, intervals: intervals.slice(1) } })).toBeUndefined();
  });
  it("preserves structured Langframe video rates when its marketplace row becomes a Key price observation", () => {
    const id = "Lz-happywan", group = "视频", source = "https://vipprompt.cn";
    const pricing = { kind: "tiered", currency: "CNY", billingUnit: "request", confidence: "exact", checkedAt,
      sourceUrl: source + "/api/relay/groups?stats=1", tiers: [{ id: "480P", dimension: "resolution", label: "480P", value: "480P", price: 4.5 }] };
    const groups = [{ id: group, label: group, source: "catalog" as const, models: [{ id, capability: "video" as const, priceLabel: "480P ¥4.5/次",
      metadata: { langframePricing: pricing } }] }];
    const fresh = refreshPrice({ id, name: id, operations: ["video.generate"] }, group, source, groups);
    expect(modelPriceAmount(fresh.pricing!, { resolution: "480P" })).toBe(4.5);
    expect(fresh.pricing?.billingUnit).toBe("request");
  });
  it("retains FriModel's fixed price per image request through discovery and the selected connection", () => {
    const site = "https://platform.frimodel.com", id = "gemini-nano-banana-3";
    const row = { model_name: id, enable_groups: ["gemini_image", "gemini_pro"], supported_endpoint_types: ["gemini", "openai"],
      quota_type: 0, model_price: 0, model_ratio: 37.5, completion_ratio: 4,
      billing_mode: "tiered_expr", billing_expr: 'tier("base", fixed(0.055))' };
    for (const ratio of [1, .5]) {
      const catalog = { ...parseSupplierCatalog({ group_ratio: { gemini_image: 1, gemini_pro: ratio }, data: [row] },
        { supplierSiteUrl: site, currency: "USD", multiplier: 1, checkedAt }), status: "live" as const, checkedAt, complete: true };
      for (const group of row.enable_groups) {
        const model: ModelDescriptor = { id, name: id, operations: ["image.generate"], outputKinds: ["image"] };
        const priced = applySupplierCatalogPrices([model], group, catalog, site)[0]!;
        expect(priced.pricing).toMatchObject({ billingUnit: "request", currency: "USD" });
        expect(modelEstimatedCost(priced, {})).toBe(`${group === "gemini_pro" ? .055 * ratio : .055} USD`);
        expect(modelEstimatedCost(refreshPrice(model, group, site, catalog.groups), {})).toBe(modelEstimatedCost(priced, {}));
      }
    }
  });
  it("blocks the conflicting fixed price in shared and dedicated catalogs, including saved offers", () => {
    const catalog = { ...parseSupplierCatalog(payload, { supplierSiteUrl: cangyuan, currency: "CNY", multiplier: 1, checkedAt }),
      status: "live" as const, checkedAt, complete: true };
    const dedicated = cangyuanCatalogFromPricing(payload, checkedAt);
    for (const group of ["VIDEO", "全模型-无claude/gpt"] as const) {
      const row = catalog.groups.find(g => g.id === group)!.models.find(m => m.id === flat.model_name)!;
      expect(row).toMatchObject({ priceLabel: "—", metadata: { supplierPriceConflict: true } });
      const old: ModelDescriptor = { id: flat.model_name, name: flat.model_name, operations: ["video.generate"], pricing: {
        kind: "per-request", unitAmount: 2.5, currency: "CNY", sourceUrl: cangyuan + "/api/pricing", checkedAt: "2026-12-07T00:00:00Z", confidence: "exact" } };
      const saved = applySupplierCatalogPrices([old], group, catalog, cangyuan)[0]!;
      const projected = refreshPrice(old, group, cangyuan, catalog.groups);
      expect(projected.pricing).toBeUndefined();
      expect(projected.metadata).toMatchObject({ supplierPriceConflict: true, priceLabel: "—" });
      expect(projected.metadata?.supplierPriceAlternatives).toHaveLength(2);
      expect(saved.pricing).toBeUndefined();
      expect(modelEstimatedCost(saved, { duration: 5 })).toBeUndefined();
      const models = dedicated.groups[group];
      expect(models.find(m => m.id === flat.model_name)).toMatchObject({ metadata: { supplierPriceConflict: true } });
      expect(dedicated.marketplaceGroups.find(g => g.id === group)?.models.find(m => m.id === flat.model_name)?.priceLabel).toBe("—");
      const ratio = payload.group_ratio[group];
      const id = "seedance-2.5-TE";
      const oldTE: ModelDescriptor = { id, name: id, operations: ["video.generate"], outputKinds: ["video"], metadata: {
        priceSource: "supplier-catalog", priceStatus: "partial", supplierPriceGroup: group, priceLabel: "720p ¥3.8/次（上次价格）" },
        pricing: { kind: "tiered", currency: "CNY", billingUnit: "request", confidence: "exact", checkedAt: "2026-12-06T00:00:00Z",
          sourceUrl: cangyuan + "/api/pricing", tiers: [{ id: "720p", label: "720p", dimension: "resolution", value: "720p", price: 3.8 }] } };
      const merged = applySupplierCatalogPrices([oldTE], group, catalog, cangyuan)[0]!;
      for (const price of [models.find(m => m.id === id)?.pricing, merged.pricing, refreshPrice(oldTE, group, cangyuan, catalog.groups).pricing]) {
        expect(price?.tiers).toHaveLength(4);
        expect(modelPriceAmount(price!, { resolution: "480P", duration: 8 })).toBe(3 * ratio);
      }
      for (const [id, resolution, amount] of [["happywan-TE-s", "480P", .165], ["happywan-TE-s", "720P", .33],
        ["happywan-TE-s", "1080P", .57], ["wan3.0-TE", "1080P", 6], ["wan3.0-TE", "720P", 5], ["happywan-prime-TE", "720P", 3.9]] as const) {
        const price = models.find(m => m.id === id)!.pricing!;
        expect(modelPriceAmount(price, { resolution, duration: 5 })).toBeCloseTo(amount * ratio);
        expect(price.billingUnit).toBe(id.endsWith("-s") ? "second" : "request");
      }
    }
  });

  it("adds actual source-video seconds only to the official Chentu combined-duration rate", () => {
    const group = "视频模型", id = "happywan-官", site = "https://tu.988236.xyz";
    const row = { model_name: id, enable_groups: [group], supported_endpoint_types: ["openai-video"], billing_mode: "per_second",
      description: "按「输出时长 + 参考视频总时长」合并按秒结算", video_unit_prices: { per_second: { resolutions: { "720p": .23 } } } };
    const catalog = { ...parseSupplierCatalog({ group_ratio: { [group]: 1 }, data: [row] }, { supplierSiteUrl: site, multiplier: 1, currency: "CNY", checkedAt }),
      status: "live" as const, checkedAt, complete: true };
    const model = applySupplierCatalogPrices([{ id, name: id, operations: ["video.generate"], outputKinds: ["video"] }], group, catalog, site)[0]!;
    const p = { resolution: "720p", duration: 6 }, assets = [{ id: "clip", kind: "video" }];
    expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, assets, { clip: 4 }) })).toBe("2.3 CNY");
    expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, [], {}) })).toBe("1.38 CNY");
    expect(modelEstimatedCost(model, { ...p, ...miaowuPriceContext(model, p, assets, {}) })).toBeUndefined();
    const projected = refreshPrice({ id, name: id, operations: ["video.generate"] }, group, site, catalog.groups);
    expect(modelEstimatedCost(projected, { ...p, ...miaowuPriceContext(projected, p, assets, { clip: 4 }) })).toBe("2.3 CNY");
  });
});
