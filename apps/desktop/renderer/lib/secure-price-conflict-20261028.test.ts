import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSupplierPricingChannels, type ModelDescriptor, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelEstimatedCost } from "./model-display";
import { modelPriceEvidenceRows } from "./model-price-evidence";

const wire = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/secure-price-conflict-20261028.json", import.meta.url), "utf8"));
const page = wire.reads.find((row: { url: string }) => row.url.endsWith("/pricing/channels"));
const catalog: SupplierCatalogDiscovery = { kind: "sub2api", status: "live", complete: true, checkedAt: wire.checkedAt,
  groups: parseSupplierPricingChannels(page.payload, "CNY", { supplierSiteUrl: wire.siteUrl, sourceUrl: page.url, checkedAt: wire.checkedAt }) };
const original: ModelDescriptor = { id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate"],
  pricing: { kind: "per-image", billingUnit: "image", currency: "CNY", unitAmount: .07, checkedAt: "2026-10-26", confidence: "exact" },
  metadata: { priceLabel: "0.07 CNY / 张" } };
const apply = (model: ModelDescriptor) => applySupplierCatalogPrices([model], "adobe-image2-mid", catalog, wire.siteUrl, { supplierGroupId: "4" })[0]!;

describe("Secure4 captured conflicting prices reach cached UI and fee preview", () => {
  it.each([{}, { priceSource: "supplier-catalog" }, { catalogPriceEvidence: { schemaVersion: 1, entries: [] } }])("blocks an old automatic quote without erasing its evidence %j", extra => {
    const model = { ...original, metadata: { ...original.metadata, ...extra } }, before = structuredClone(model);
    const current = apply(model);
    expect(current.pricing).toBeUndefined();
    expect(current.metadata).toMatchObject({ supplierPriceConflict: true, priceStatus: "conflict", supplierPricePreviousAutomatic: { pricing: original.pricing } });
    expect(modelEstimatedCost(current, { n: 1 })).toBeUndefined();
    const rows = modelPriceEvidenceRows(current);
    expect(rows.filter(row => row.label.startsWith("冲突来源"))).toHaveLength(4);
    expect(rows.some(row => row.amount.startsWith("0.1"))).toBe(true);
    expect(rows.some(row => row.amount.startsWith("0.07"))).toBe(true);
    expect(apply(current)).toEqual(current);
    expect(model).toEqual(before);
  });
  it("preserves user prices and exact paid evidence, and does not borrow another group", () => {
    for (const extra of [{ source: "manual" }, { protocolEvidence: "paid-test" }, { priceSource: "generated-result", measuredPrice: { amount: .07 } }, { customBilling: true }]) {
      const model = { ...original, metadata: { ...original.metadata, ...extra } };
      expect(apply(model).pricing).toEqual(model.pricing);
      expect(apply(model).metadata?.supplierPriceConflict).not.toBe(true);
    }
    expect(applySupplierCatalogPrices([original], "other-group", catalog, wire.siteUrl, { supplierGroupId: "65" })[0]?.metadata?.supplierPriceConflict).not.toBe(true);
  });
});
