import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";
vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn(async () => null) }));
vi.mock("./server", () => ({ repository: { getSupplierVerification: vi.fn(async () => null) } }));
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelPickerPriceData } from "./model-picker-data";
import { loadChentuCatalog, resolveChentuScannedGroup } from "./chentu-catalog";

const group = "低价Adobe生图", origin = "https://tu.988236.xyz", sourceUrl = `${origin}/api/pricing`;
const oldAt = "2026-10-23T00:03:13.266Z", checkedAt = "2026-10-23T05:11:18.418Z";
const ids = ["gpt-image-2-1k", "gpt-image-2-2k", "gpt-image-2-4k", "gpt-image-2自由传参"];
const original = (id = ids[2]!): ModelDescriptor => ({ id, name: `${id} · ￥ 0.05 / 请求`, operations: ["image.generate", "image.edit"],
  outputKinds: ["image"], parameters: [{ key: "quality", label: "质量", control: "select", options: [{ value: "high", label: "最高" }], default: "high" }],
  pricing: { kind: "per-request", currency: "CNY", unitAmount: .05, sourceUrl, checkedAt: oldAt, confidence: "exact" },
  metadata: { supplier: "chentu", modelGroup: group, protocol: "openai-images", groupRatio: 1.25,
    priceLabel: "￥ 0.05 / 请求", billingLabel: "按次计费", liveInventory: true, canvasRunnable: true } });
const current = (amount = .055, ratio = 1.375): SupplierCatalogDiscovery => ({ kind: "newapi", status: "live", complete: true, checkedAt,
  groups: [{ id: group, label: group, source: "catalog", details: { source: "key-groups", rateMultiplier: ratio },
    models: ids.map(id => ({ id, capability: "image", priceLabel: `¥${amount}/请求`, metadata: {} })) }] });
const apply = (model: ModelDescriptor, catalog = current(), site = origin, selectedGroup = group) =>
  applySupplierCatalogPrices([model], selectedGroup, catalog, site)[0]!;
const network = vi.fn();
beforeEach(() => { network.mockReset().mockRejectedValue(new Error("Unexpected HTTP")); vi.stubGlobal("fetch", network); });
afterEach(() => { expect(network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe("safe adoption of legacy Chentu automatic quotes", () => {
  it("replaces a failed price fetch's built-in labels with the independently saved exact-group quote", async () => {
    const fallback = await loadChentuCatalog({ force: true, fetch: vi.fn(async () => new Response(null, { status: 503 })) });
    expect(fallback.source).toBe("fallback");
    const models = resolveChentuScannedGroup(fallback, group, ids).canvasModels;
    expect(models).toHaveLength(4);
    for (const model of models) {
      expect(model.pricing).toBeUndefined();
      expect(model.metadata?.priceStatus).toBe("partial");
      const legacy = structuredClone(model);
      const legacyMetadata = { ...legacy.metadata };
      for (const key of ["priceSource", "supplierPriceGroup", "priceSourceUrl", "priceCheckedAt", "priceStatus"]) delete legacyMetadata[key];
      legacy.metadata = legacyMetadata;
      for (const input of [model, legacy]) {
        const next = apply(input, current(.06, 1.5));
        expect(next.pricing).toMatchObject({ currency: "CNY", kind: "per-request", unitAmount: .06, sourceUrl, checkedAt });
        expect(next.metadata).toMatchObject({ groupRatio: 1.5, priceLabel: "¥0.06/请求", priceSource: "supplier-catalog" });
        expect(next.parameters).toEqual(input.parameters);
        expect(next.operations).toEqual(input.operations);
        expect(apply(next, current(.062, 1.55)).pricing?.unitAmount).toBe(.062);
      }
    }
  });

  it.each(["manual", "paid-test", "other-origin", "other-group", "different-label", "different-ratio"])("does not reinterpret an unowned fallback lookalike: %s", kind => {
    const old = original(); delete old.pricing;
    const metadata: Record<string, unknown> = { ...old.metadata, billingLabel: "按请求", priceLabel: "￥ 0.05 / 请求" };
    if (kind === "manual") metadata.source = "manual";
    if (kind === "paid-test") metadata.protocolEvidence = "paid-test";
    if (kind === "different-label") metadata.priceLabel = "￥ 0.07 / 请求";
    if (kind === "different-ratio") metadata.groupRatio = 1.2;
    old.metadata = metadata;
    const next = apply(old, current(.06, 1.5), kind === "other-origin" ? "https://another.example" : origin,
      kind === "other-group" ? "other" : group);
    expect(next.pricing).toBeUndefined();
    expect(next.metadata?.priceLabel).toBe(old.metadata.priceLabel);
  });
  it.each(ids)("updates %s from its own current quote, removes its old generated suffix and preserves parameters", id => {
    const old = original(id), next = apply(old);
    expect(next.pricing).toEqual({ ...old.pricing, unitAmount: .055, checkedAt });
    expect(next.metadata).toMatchObject({ priceSource: "supplier-catalog", supplierPriceGroup: group,
      priceSourceUrl: sourceUrl, priceCheckedAt: checkedAt, groupRatio: 1.375, priceLabel: "¥0.055/请求" });
    expect(next.name).toBe(id);
    expect(next.parameters).toEqual(old.parameters);
    expect(next.operations).toEqual(old.operations);
    expect(modelPickerPriceData(next)).toContain("0.055");
    expect(old.pricing?.unitAmount).toBe(.05);
    expect(old.metadata?.priceSource).toBeUndefined();
  });

  it("updates again after save/reopen and follows later catalog values instead of a hard-coded tariff", () => {
    const first = JSON.parse(JSON.stringify(apply(original()))) as ModelDescriptor;
    const later = current(.064, 1.6); later.checkedAt = "2026-10-24T05:00:00Z";
    const next = apply(first, later);
    expect(next.pricing?.unitAmount).toBe(.064);
    expect(next.pricing?.checkedAt).toBe(later.checkedAt);
    expect(next.metadata?.groupRatio).toBe(1.6);
    expect(next.metadata?.priceLabel).toBe("¥0.064/请求");
    expect(applySupplierCatalogPrices([next], group, later, origin, { savedCatalog: true })[0]).toEqual(next);
    expect(apply(next, current()).pricing).toEqual(next.pricing);
  });

  it("accepts a valid target group while an unrelated directory read is incomplete", () => {
    const catalog = current(); catalog.complete = false;
    expect(apply(original(), catalog).pricing?.unitAmount).toBe(.055);
  });

  it.each(["manual", "generated-result"])("preserves %s ownership", priceSource => {
    const old = original(); old.metadata = { ...old.metadata, priceSource };
    expect(apply(old).pricing).toEqual(old.pricing);
  });

  it.each(["manual-source", "paid-test", "measured", "other-vendor", "old-label-mismatch", "unknown-old-time"])("requires automatic provenance: %s", kind => {
    const old = original();
    if (kind === "manual-source") old.metadata = { ...old.metadata, source: "manual" };
    if (kind === "paid-test") old.metadata = { ...old.metadata, protocolEvidence: "paid-test" };
    if (kind === "measured") old.metadata = { ...old.metadata, measuredPrice: { amount: .05 } };
    if (kind === "other-vendor") old.pricing!.sourceUrl = "https://another.example/api/pricing";
    if (kind === "old-label-mismatch") old.metadata = { ...old.metadata, priceLabel: "￥ 0.07 / 请求" };
    if (kind === "unknown-old-time") old.pricing!.checkedAt = "unknown";
    expect(apply(old).pricing).toEqual(old.pricing);
    if (["manual-source", "paid-test", "measured"].includes(kind)) {
      const owned = { ...old, metadata: { ...old.metadata, priceSource: "supplier-catalog", supplierPriceGroup: group, priceCheckedAt: oldAt } };
      expect(apply(owned).pricing).toEqual(old.pricing);
      expect(apply(owned).metadata?.groupRatio).toBe(1.25);
    }
  });

  it.each(["failed", "unauthorized", "stale-group", "stale-model", "conflict", "missing-ratio", "invalid-ratio", "full-id",
    "other-group", "other-source", "old-catalog", "currency", "conditional-label", "conflicting-structured-price"])("retains the accepted quote when current evidence is %s", kind => {
    const old = original(), catalog = current(), selected = catalog.groups[0]!, row = selected.models.find(row => row.id === old.id)!;
    if (kind === "failed" || kind === "unauthorized") catalog.status = kind;
    if (kind === "stale-group") selected.details!.stale = true;
    if (kind === "stale-model") row.metadata = { ...row.metadata, supplierCatalogModelStale: true };
    if (kind === "conflict") row.metadata = { ...row.metadata, supplierPriceConflict: true };
    if (kind === "missing-ratio") delete selected.details!.rateMultiplier;
    if (kind === "invalid-ratio") selected.details!.rateMultiplier = -1;
    if (kind === "full-id") row.id = "gpt-image-2-4k-other";
    if (kind === "other-group") selected.id = "another-group";
    if (kind === "old-catalog") catalog.checkedAt = "2026-10-22T00:00:00Z";
    if (kind === "currency") row.priceLabel = "$0.055/请求";
    if (kind === "conditional-label") row.priceLabel = "¥0.055/请求 · 仅2K";
    if (kind === "conflicting-structured-price") row.metadata = { ...row.metadata, officialCatalogPricing: { ...old.pricing, unitAmount: .09, checkedAt } };
    for (const input of [old, { ...old, metadata: { ...old.metadata, priceSource: "supplier-catalog", supplierPriceGroup: group, priceCheckedAt: oldAt } }]) {
      const next = apply(input, catalog, kind === "other-source" ? "https://another.example" : origin,
        kind === "other-group" ? "another-group" : group);
      expect(next.pricing).toEqual(old.pricing);
      expect(next.metadata?.groupRatio).toBe(1.25);
      expect(next.metadata?.priceLabel).toBe(old.metadata?.priceLabel);
    }
  });

  it("retains user-authored title notes while updating the automatic quote", () => {
    const old = original(); old.name += " · 用户备注";
    expect(apply(old).name).toBe(old.name);
    expect(apply(old).pricing?.unitAmount).toBe(.055);
  });
});
