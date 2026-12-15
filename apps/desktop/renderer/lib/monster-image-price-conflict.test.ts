import { expect, it, vi } from "vitest";
import { parseSupplierCatalog, type ModelDescriptor, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { modelPriceEvidenceRows } from "./model-price-evidence";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";

vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn() }));
vi.mock("./server", () => ({ repository: {} }));
const site = "https://api.eaheng.com", group = "B4-GPT生图原生官K渠道（2.5Max高质量）", checkedAt = "2026-11-23T10:10:55.182Z";
const ids = ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
const intervals = [{ tier_label: "1K", per_request_price: .134 }, { tier_label: "2K", per_request_price: .201 }, { tier_label: "4K", per_request_price: .268 }];
const description = "不同模型质量价格不同。token计费。";
const models: ModelDescriptor[] = ids.map(id => ({ id, name: id, operations: ["image.generate", "image.edit"] }));
const catalog = (fresh: boolean, id = 18): SupplierCatalogDiscovery => ({
  ...parseSupplierCatalog({ data: { groups: [{ id, name: group, rate_multiplier: 60, description,
    models: fresh ? ids.map(name => ({ name, platform: "openai", pricing: { billing_mode: "image", intervals } })) : [] }] } },
  { supplierSiteUrl: site, checkedAt }), status: "live", checkedAt: fresh ? checkedAt : "2026-11-20T01:05:01Z", complete: true,
});
it.each([true, false])("shows both exact group sources and withholds final estimates, live=%s", fresh => {
  const result = applySupplierCatalogPrices(models, group, catalog(fresh), site, { supplierGroupId: "18", savedCatalog: !fresh });
  for (const model of result) {
    expect(model.metadata).toMatchObject({ supplierPriceConflict: true, supplierPriceGroupId: "18" });
    expect(selectModelQuote(model, { size_tier: "4K" }, { operation: "image.generate" }).pricing).toBeUndefined();
    const rows = modelPriceEvidenceRows(model);
    expect(rows.map(r => r.amount)).toEqual(["0.134 USD", "0.201 USD", "0.268 USD", "按 Token 计费，价格随型号和质量变化"]);
    expect(rows.map(r => r.sourceUrl)).toEqual([site + "/api/v1/model-plaza", site + "/api/v1/model-plaza", site + "/api/v1/model-plaza", site + "/api/v1/groups/available"]);
  }
});
it("preserves the independent group's live quote and manual prices", () => {
  expect(catalog(true, 24).groups[0]?.models[0]?.metadata?.sub2apiPlazaPricing).toBeDefined();
  const manual: ModelDescriptor = { ...models[0]!, pricing: { kind: "per-image", currency: "USD", unitAmount: 1, checkedAt, confidence: "exact" },
    metadata: { priceSource: "manual" } };
  expect(applySupplierCatalogPrices([manual], group, catalog(true), site, { supplierGroupId: "18" })[0]?.pricing).toEqual(manual.pricing);
});
