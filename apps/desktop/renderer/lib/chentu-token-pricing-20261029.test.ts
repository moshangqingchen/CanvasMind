import { describe, expect, it, vi } from "vitest";
import { parseSupplierCatalog, type ModelDescriptor, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelEstimatedCost } from "./model-display";

vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn(async () => null) }));
vi.mock("./server", () => ({ repository: { getSupplierVerification: vi.fn(async () => null) } }));

// Exact full IDs and the resulting multiplier-applied token labels from the
// 2026-10-29 official /api/pricing sample. No generated request is performed.
const rows = [
  ["doubao-seedance-2-0-mini-260615", "seedance系列视频", 12, 12],
  ["doubao-seedance-2-0-260128", "seedance系列视频", 32.1, 32.1],
  ["doubao-seedance-2-5-260628", "seedance系列视频", 48.8, 48.8],
  ["AZ-gpt-image-2.5-flare", "az渠道image系列token计费", 12.5, 75],
  ["AZ-gpt-image-2.5-sunburst", "az渠道image系列token计费", 12.5, 75],
] as const;

describe("Chentu current token catalog survives persistence and cached API enrichment", () => {
  it.each(rows)("keeps %s in its exact group with token billing", (id, group, inputPerMillion, outputPerMillion) => {
    const checkedAt = "2026-10-29T08:00:00Z", source = "https://tu.988236.xyz";
    const image = id.startsWith("AZ-");
    const model: ModelDescriptor = { id, name: id, operations: image ? ["image.generate", "image.edit"] : ["video.generate"],
      outputKinds: [image ? "image" : "video"] };
    const catalog: SupplierCatalogDiscovery = { kind: "newapi", status: "live", complete: true, checkedAt, groups: [{
      id: group, label: group, source: "catalog", models: [{ id, capability: image ? "image" : "video",
        priceLabel: `输入 ¥${inputPerMillion}/1M · 输出 ¥${outputPerMillion}/1M` }],
    }] };
    const fresh = applySupplierCatalogPrices([model], group, catalog, source)[0]!;
    const saved = JSON.parse(JSON.stringify(fresh)) as ModelDescriptor;
    const reopened = applySupplierCatalogPrices([saved], group, catalog, source, { savedCatalog: true })[0]!;
    for (const descriptor of [fresh, saved, reopened]) {
      expect(descriptor.pricing).toMatchObject({ kind: "token", currency: "CNY", inputPerMillion, outputPerMillion, checkedAt });
      expect(descriptor.pricing?.unitAmount).toBeUndefined();
      expect(descriptor.pricing?.billingUnit).toBeUndefined();
    }
    expect(applySupplierCatalogPrices([model], "other-group", catalog, source)[0]?.pricing).toBeUndefined();
  });
  it("retains the fast model's own usage-token expression through catalog parse and reload", () => {
    const id = "doubao-seedance-2-0-fast-260128", group = "seedance系列视频", checkedAt = "2026-10-29T08:00:00Z";
    const parsed = parseSupplierCatalog({ group_ratio: { [group]: 1 }, data: [{ model_name: id, quota_type: 0,
      model_ratio: 37.5, completion_ratio: 1, model_price: 0, enable_groups: [group], billing_mode: "tiered_expr",
      billing_expr: 'tier("base", u("tokens") * 19 / 1000000)', billing_usage_schema: { tokens: { type: "number", unit: "token" } },
    }] }, { supplierSiteUrl: "https://tu.988236.xyz", currency: "CNY", checkedAt });
    const catalog = { ...parsed, kind: "newapi", status: "live", complete: true, checkedAt } as SupplierCatalogDiscovery;
    const model: ModelDescriptor = { id, name: id, operations: ["video.generate"], outputKinds: ["video"] };
    const fresh = applySupplierCatalogPrices([model], group, catalog, "https://tu.988236.xyz")[0]!;
    const reopened = applySupplierCatalogPrices(JSON.parse(JSON.stringify([fresh])), group, catalog, "https://tu.988236.xyz", { savedCatalog: true })[0]!;
    for (const result of [fresh, reopened]) {
      expect(result.pricing).toMatchObject({ kind: "token", currency: "CNY", tiers: [{ price: 19,
        conditions: [{ parameter: "token_kind", operator: "equals", value: "tokens" }] }] });
      expect(result.pricing?.inputPerMillion).toBeUndefined();
      expect(result.pricing?.outputPerMillion).toBeUndefined();
      expect(result.pricing?.unitAmount).toBeUndefined();
      expect(result.metadata?.priceLabel).toBe("计费 Token ¥19/1M");
      for (const parameters of [{}, { duration: 5, resolution: "720p" }, { duration: 15, n: 3 }, { token_kind: "tokens" }]) {
        expect(modelEstimatedCost(result, parameters)).toBeUndefined();
      }
    }
  });
});
