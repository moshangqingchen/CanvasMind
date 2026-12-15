import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { discoverSupplierCatalog, type ModelDescriptor, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { currentSupplierUnitPrice, modelEstimatedCost } from "./model-display";
import { modelPriceEvidenceRows } from "./model-price-evidence";

vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn(async () => null) }));
vi.mock("./server", () => ({ repository: { getSupplierVerification: vi.fn(async () => null) } }));

const origin = "https://api.mikoto.vip";
const groupName = "生图（2k中质量）";
const channelsUrl = `${origin}/api/v1/channels/available`;
const groupsUrl = `${origin}/api/v1/groups/available`;
const now = "2026-10-29T13:00:00.000Z";

// Price-bearing fields copied from the two independent 2026-10-29 reads:
// groups raw 00312-51dc7fe1babdaa; channels raw 00317-a86b2670b0a8c5.
// The group wording does not name a currency. The image_output_price is an
// original field, not authority to convert .00003 into a flat per-image quote.
const group = {
  id: 16, name: groupName, description: "只有2.0的2k 只能中质量 0.07一张", platform: "openai",
  status: "active", rate_multiplier: .18, image_rate_independent: true, image_rate_multiplier: 1,
  peak_rate_enabled: false, image_price_1k: .07, image_price_2k: .07, image_price_4k: .07,
};
const channel = {
  name: "生图（2k4k中质量）", description: "支持原生4k高质量，一次0.07",
  platforms: [{ platform: "openai", groups: [{ id: 16, name: groupName, rate_multiplier: .18, peak_rate_enabled: false }],
    supported_models: [{ name: "gpt-image-2", pricing: { billing_mode: "image", input_price: .000005,
      output_price: .00001, image_output_price: .00003, per_request_price: .08, intervals: [] } }] }],
};

async function readCatalog(consistentUsdRevision = false): Promise<SupplierCatalogDiscovery> {
  const currentGroup = structuredClone(group), currentChannel = structuredClone(channel);
  if (consistentUsdRevision) {
    Object.assign(currentGroup, { currency: "USD", description: "只有2.0的2k 只能中质量 0.09一张",
      image_price_1k: .09, image_price_2k: .09, image_price_4k: .09 });
    currentChannel.description = "支持原生4k高质量，一次0.09";
    Object.assign(currentChannel.platforms[0]!.supported_models[0]!.pricing, { currency: "USD", per_request_price: .09 });
  }
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === groupsUrl) return Response.json({ code: 0, data: [currentGroup] });
    if (url === channelsUrl) return Response.json({ code: 0, data: [currentChannel] });
    return Response.json({ error: "Not provided by this captured source" }, { status: 404 });
  });
  const result = await discoverSupplierCatalog({ siteUrl: origin, apiUrl: origin, kind: "sub2api" }, fetcher);
  expect(fetcher.mock.calls.some(([url]) => String(url) === groupsUrl)).toBe(true);
  expect(fetcher.mock.calls.some(([url]) => String(url) === channelsUrl)).toBe(true);
  return result;
}

const automatic = (extra: ModelDescriptor["metadata"] = {}): ModelDescriptor => ({
  id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate", "image.edit"],
  inputKinds: ["text", "image"], outputKinds: ["image"],
  parameters: [{ key: "size", label: "尺寸", control: "dimensions", valueType: "string", default: "2048x2048" },
    { key: "quality", label: "质量", control: "select", valueType: "string", default: "medium",
      options: [{ label: "medium", value: "medium" }] }],
  pricing: { kind: "per-image", currency: "USD", billingUnit: "image", unitAmount: .08,
    sourceUrl: channelsUrl, checkedAt: "2026-10-24T04:00:00.000Z", confidence: "exact" },
  metadata: { priceSource: "supplier-catalog", supplierPriceGroupId: "16", priceLabel: "$0.08/张", ...extra },
});
const apply = (model: ModelDescriptor, catalog: SupplierCatalogDiscovery, name = groupName, groupId = "16", site = origin) =>
  applySupplierCatalogPrices([model], name, catalog, site, { supplierGroupId: groupId })[0]!;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => vi.useRealTimers());

describe("Mikoto group16 current source disagreement reaches the actual price selectors", () => {
  it("joins the exact official group and keeps all conflicting source values without inventing a currency", async () => {
    const catalog = await readCatalog(), row = catalog.groups.find(row => row.supplierGroupId === "16")!;
    expect(row.id).toBe(groupName);
    expect(row.models.map(model => model.id)).toEqual(["gpt-image-2"]);
    expect(row.details?.description).toBe(group.description);
    const model = apply(automatic(), catalog);
    expect(model.metadata?.supplierPriceConflict).toBe(true);
    expect(model.metadata?.priceStatus).toBe("conflict");
    expect(model.pricing).toBeUndefined();
    const rows = modelPriceEvidenceRows(model).filter(row => row.label.startsWith("冲突来源"));
    expect(rows.some(row => row.sourceUrl === groupsUrl && row.amount.startsWith("0.07") && !/USD|CNY|RMB/.test(row.amount))).toBe(true);
    expect(rows.some(row => row.sourceUrl === channelsUrl && row.amount.startsWith("0.08"))).toBe(true);
    expect(JSON.stringify(model.metadata?.supplierPriceAlternatives)).toContain("per_request_price");
    expect(JSON.stringify(model.metadata?.mikotoGroupPriceEvidence)).toContain('"image_output_price":0.00003');
    expect(rows.some(row => row.amount.startsWith("0.00003") && /\/\s*(?:张|次|image|request)/u.test(row.amount))).toBe(false);
  });

  it.each(["生图（2k4k 中质量）", groupName])("shows the group reference on %s without quoting any conflicting amount", async name => {
    const old = automatic(), before = structuredClone(old), catalog = await readCatalog();
    const model = apply(old, catalog, name);
    const parameters = { size_tier: "2K", size: "2048x2048", quality: "medium", n: 1 };
    expect(currentSupplierUnitPrice(model, parameters)).toContain("0.07");
    expect(currentSupplierUnitPrice(model, parameters)).toMatch(/分组|说明/);
    expect(currentSupplierUnitPrice(model, parameters)).toMatch(/冲突/);
    expect(modelEstimatedCost(model, parameters)).toBeUndefined();
    expect(modelEstimatedCost(model, { ...parameters, n: 2 })).toBeUndefined();
    expect(modelEstimatedCost(model, { ...parameters, size_tier: "4K", size: "3840x2160", quality: "high" })).toBeUndefined();
    expect(model.operations).toEqual(old.operations);
    expect(model.parameters).toEqual(old.parameters);
    expect(old).toEqual(before);
    expect(apply(model, catalog, name)).toEqual(model);
  });

  it("replaces an old automatic pipeline price without allowing its accepted quote to bypass the new conflict", async () => {
    const old = automatic({ catalogPriceEvidence: { schemaVersion: 1, entries: [] } });
    const model = apply(old, await readCatalog());
    expect(model.metadata?.supplierPriceConflict).toBe(true);
    expect(model.pricing).toBeUndefined();
    expect(currentSupplierUnitPrice(model, { quality: "medium", size: "2048x2048" })).toContain("0.07");
    expect(modelEstimatedCost(model, { quality: "medium", size: "2048x2048", n: 1 })).toBeUndefined();
    expect(model.metadata?.catalogPriceEvidence).toEqual(old.metadata?.catalogPriceEvidence);
  });

  it.each([
    { priceSource: "manual" }, { source: "manual" }, { customBilling: true },
    { protocolEvidence: "paid-test" }, { source: "paid-test" },
    { priceSource: "generated-result", measuredPrice: { amount: .08, requestId: "historical-only" } },
    { measuredPrice: { amount: .08, requestId: "historical-with-legacy-source" } },
  ])("preserves independently owned prices %j", async metadata => {
    const old = automatic(metadata), before = structuredClone(old);
    const model = apply(old, await readCatalog());
    expect(model.pricing).toEqual(old.pricing);
    expect(model.metadata?.supplierPriceConflict).not.toBe(true);
    expect(old).toEqual(before);
  });

  it.each(["failed", "stale-group", "stale-model", "future-price", "other-supplier", "other-group", "other-model"])(
    "does not borrow the group reference from invalid or unrelated evidence: %s", async kind => {
      const catalog = await readCatalog(), old = automatic(), row = catalog.groups.find(row => row.supplierGroupId === "16")!;
      if (kind === "failed") catalog.status = "failed";
      if (kind === "stale-group") row.details = { ...row.details!, stale: true };
      if (kind === "stale-model") row.models[0]!.metadata = { ...row.models[0]!.metadata, supplierCatalogModelStale: true };
      if (kind === "future-price") old.pricing!.checkedAt = "2026-10-30T13:00:00.000Z";
      if (kind === "other-model") old.id = "gpt-image-2.5";
      const model = apply(old, catalog, groupName, kind === "other-group" ? "39" : "16", kind === "other-supplier" ? "https://other.example" : origin);
      expect(model.metadata?.supplierPriceConflict).not.toBe(true);
      if (kind === "other-group") {
        // A descriptor owned by group16 cannot carry its old price into a
        // requested group39; the relevant negative is that .07 is not borrowed.
        expect(model.pricing?.unitAmount).not.toBe(.07);
        expect(model.pricing?.tiers?.some(tier => tier.price === .07)).not.toBe(true);
        expect(currentSupplierUnitPrice(model, {})).not.toContain("0.07");
      } else expect(model.pricing).toEqual(old.pricing);
    },
  );
  it("accepts a simulated later complete same-currency agreement through manual catalogue enrichment", async () => {
    const conflict = apply(automatic(), await readCatalog());
    expect(conflict.metadata?.supplierPriceConflict).toBe(true);
    vi.setSystemTime("2026-10-29T14:00:00.000Z");
    const model = apply(conflict, await readCatalog(true));
    expect(model.metadata?.supplierPriceConflict).not.toBe(true);
    expect(model.metadata?.priceStatus).not.toBe("conflict");
    expect(model.pricing).toMatchObject({ currency: "USD", kind: "per-image", billingUnit: "image", unitAmount: .09, confidence: "exact" });
    expect(currentSupplierUnitPrice(model, { quality: "medium", size: "2048x2048" })).not.toContain("价格冲突");
    expect(modelEstimatedCost(model, { quality: "medium", size: "2048x2048", n: 1 })).toBe("0.09 USD");
    expect(model.parameters).toEqual(conflict.parameters);
  });

});
