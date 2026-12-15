import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";
const f = JSON.parse(readFileSync(new URL("../../../lib/fixtures/secure60-price-retention-139.json", import.meta.url), "utf8"));
const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, models: [] as ModelDescriptor[], discover: vi.fn(), list: vi.fn(), network: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("../../../lib/master-key", () => ({ requireServerMasterKey: () => "offline-only" }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(), discoverSupplierCatalog: mocks.discover, providerFetch: mocks.network,
  decryptSecret: () => "synthetic-fixture-only" }));
vi.mock("@super-canvas/runtime", async original => ({ ...await original<typeof import("@super-canvas/runtime")>(), getRunService: () => ({ adapters: () => new Map([["openai", { listModels: mocks.list }]]) }) }));
vi.mock("../../../lib/supplier-site-session", async original => ({ ...await original<typeof import("../../../lib/supplier-site-session")>(), openSupplierSiteSession: async () => undefined, currentSupplierSiteLogin: () => undefined, supplierSiteLoginCacheIdentity: () => null }));
vi.mock("../../../lib/supplier-interface-discovery", async original => ({ ...await original<typeof import("../../../lib/supplier-interface-discovery")>(), discoverSupplierModelInterfaces: async (_c: unknown, models: ModelDescriptor[]) => ({ models, bindings: {} }) }));
vi.mock("../../../lib/supplier-document", async original => ({ ...await original<typeof import("../../../lib/supplier-document")>(), readSupplierDocument: async () => undefined }));
import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { enrichSupplierModelPrices } from "../../../lib/supplier-model-pricing";
import { modelEstimatedCost, modelPriceSummary } from "../../../lib/model-display";

beforeEach(() => {
  mocks.repository = new MemoryRepository();mocks.models = structuredClone(f.models);
  mocks.list.mockReset().mockImplementation(async () => structuredClone(mocks.models));mocks.network.mockReset().mockImplementation(async (url, init) => {
    expect(String(url)).toBe("https://token.secure-skill.com/v1/models");expect(init?.method).toBe("GET");
    return Response.json({ data: mocks.models.map(model => ({ id: model.id, output_modalities: ["video"], supported_endpoint_types: ["openai-video"] })) });
  });
  mocks.discover.mockReset().mockResolvedValue({ kind: "sub2api", status: "failed", complete: false, groups: [], checkedAt: f.source.failedAt });
});
async function fixture() {
  const supplier = await mocks.repository.saveSupplier(structuredClone(f.supplier) as SupplierRecord);
  const connection = await mocks.repository.saveConnection({ id: "82ae3217-91a0-4c0e-84a6-d7eecfd8caa4", name: "Original Secure60", provider: "openai", encryptedSecret: "unchanged-synthetic-only",
    config: { supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, supplierKey: "secure-skill", baseUrl: supplier.apiUrl, usage: "canvas", customGroup: true, modelGroup: "海外sd-fast/mini", accountKeyGroup: "海外sd-fast/mini", accountKeyGroupId: "60",
      modelScanStatus: "live", scannedModelIds: mocks.models.map(m => m.id), modelCatalogModels: mocks.models as never, defaultModel: mocks.models[0]!.id, userParameters: { duration: 15, resolution: "720p" } } });
  return { supplier, connection };
}
function quote(model: ModelDescriptor) {
  const source = f.supplier.catalog.groups[0].models.find((m: { id: string }) => m.id === model.id).metadata.secureSkillCatalogPricing;
  expect(model.pricing).toEqual(source);expect(model.pricing).toMatchObject({ kind: "token", currency: "CNY", checkedAt: f.source.quoteAt });
  expect(model.pricing?.unitAmount).toBeUndefined();expect(model.pricing?.billingUnit).toBeUndefined();
  expect(model.metadata).toMatchObject({ supplierPriceGroupId: "60", priceStatus: "partial", priceCheckedAt: f.source.quoteAt, priceLastAttemptAt: f.source.failedAt, priceLastAttemptStatus: "failed" });
  expect(modelPriceSummary(model, { resolution: "720p", has_reference_video: "false" })).toContain(model.id.endsWith("fast") ? "22.2" : "11.5");
  expect(modelEstimatedCost(model, { duration: 15, resolution: "720p" })).toBeUndefined();
}
describe("Secure60 actual139 conditional Token quote retention", () => {
  it("keeps the successful same-source stable60 tariff in refresh response, saved model and cached API after a partial independent read failure", async () => {
    const { connection } = await fixture();
    const read = (query: string) => readProviderModelInventory(new Request(`http://localhost/api/providers/${connection.id}/models${query}`), { params: Promise.resolve({ id: connection.id }) });
    const response = await read("?refresh=1");expect(response.status).toBe(200);const models = await response.json() as ModelDescriptor[];expect(models).toHaveLength(2);
    expect(mocks.discover).toHaveBeenCalledOnce();models.forEach(quote);
    const saved = (await mocks.repository.getConnection(connection.id))!;(saved.config.modelCatalogModels as ModelDescriptor[]).forEach(quote);
    expect(saved.encryptedSecret).toBe(connection.encryptedSecret);expect(saved.config.defaultModel).toBe(connection.config.defaultModel);expect(saved.config.userParameters).toEqual(connection.config.userParameters);
    const cache = await read("?cached=1&readonly=1");expect(cache.status).toBe(200);const cached = await cache.json() as ModelDescriptor[];cached.forEach(quote);
    expect(cached.map(m => m.pricing)).toEqual(models.map(m => m.pricing));expect(mocks.network).toHaveBeenCalledOnce();
  });
  it.each(["source", "group", "id", "quote-origin", "duplicate-group"])("does not reuse a %s mismatch", async changed => {
    const { supplier, connection } = await fixture(), saved = structuredClone(supplier), config = { ...connection.config }, model = structuredClone(mocks.models[0]!);
    if (changed === "source") config.supplierSourceId = "other-source";
    if (changed === "group") config.accountKeyGroupId = "59";
    if (changed === "id") model.id += "-other";
    if (changed === "quote-origin") (saved.catalog.groups[0]!.models[0]!.metadata!.secureSkillCatalogPricing as NonNullable<ModelDescriptor["pricing"]>).sourceUrl = "https://other.example/pricing";
    if (changed === "duplicate-group") saved.catalog.groups.push(structuredClone(saved.catalog.groups[0]!));
    const output = await enrichSupplierModelPrices({ config }, [model], true, true, { savedSupplier: saved });
    expect(output[0]?.pricing).toBeUndefined();expect(mocks.network).not.toHaveBeenCalled();
  });
  it("uses newer successfully published exact-group tariffs and preserves manual prices", async () => {
    const { supplier, connection } = await fixture();const fresh = structuredClone(supplier.catalog.groups[0]!);
    const pricing = fresh.models[0]!.metadata!.secureSkillCatalogPricing as NonNullable<ModelDescriptor["pricing"]>;
    pricing.checkedAt = f.source.failedAt;pricing.tiers = pricing.tiers!.map(t => ({ ...t, price: t.price + 1 }));
    fresh.models[0]!.priceLabel = "新同组Token价";
    mocks.discover.mockResolvedValue({ kind: "sub2api", status: "live", complete: true, groups: [fresh], checkedAt: f.source.failedAt } as SupplierCatalogDiscovery);
    const [current] = await enrichSupplierModelPrices(connection, [mocks.models[0]!], true, true);
    expect(current?.pricing).toEqual(pricing);expect(current?.metadata?.priceStatus).toBe("available");
    const manual: ModelDescriptor = { ...mocks.models[0]!, pricing: { kind: "per-request", currency: "CNY", unitAmount: 9, confidence: "exact", checkedAt: f.source.quoteAt }, metadata: { priceSource: "manual", priceLabel: "¥9/次" } };
    expect((await enrichSupplierModelPrices(connection, [manual], true, true))[0]).toEqual(manual);
  });
});
