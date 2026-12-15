import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type SupplierRecord } from "@super-canvas/db";
import { normalizeTk1688CnyModel, type ModelDescriptor, type SupplierCatalogDiscovery } from "@super-canvas/providers";
const f = JSON.parse(readFileSync(new URL("../../../lib/fixtures/tk1688-smart-price-139.json", import.meta.url), "utf8"));
const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, list: vi.fn(), network: vi.fn(), discover: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(), providerFetch: mocks.network, discoverSupplierCatalog: mocks.discover }));
vi.mock("@super-canvas/runtime", async original => ({ ...await original<typeof import("@super-canvas/runtime")>(), getRunService: () => ({ adapters: () => new Map([["openai", { listModels: mocks.list }]]) }) }));
vi.mock("../../../lib/supplier-interface-discovery", async original => ({ ...await original<typeof import("../../../lib/supplier-interface-discovery")>(), discoverSupplierModelInterfaces: async (_c: unknown, models: ModelDescriptor[]) => ({ models, bindings: {} }) }));
vi.mock("../../../lib/supplier-document", async original => ({ ...await original<typeof import("../../../lib/supplier-document")>(), readSupplierDocument: async () => undefined }));
import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { applySupplierCatalogPrices } from "../../../lib/supplier-model-pricing";
import { applyTk1688PublicCatalogModel } from "../../../lib/tk1688-catalog";
import { catalogSourcePlan } from "../../../lib/catalog-source-plan";
import { collectCatalogReadTask } from "../../../lib/catalog-read-task";
import { projectCatalogTk1688Membership } from "../../../lib/catalog-tk1688-membership";
import type { CatalogReadObservation } from "../../../lib/catalog-read-contracts";

beforeEach(() => {
  mocks.repository = new MemoryRepository();mocks.list.mockReset().mockImplementation(async () => structuredClone(f.refresh));
  mocks.network.mockReset().mockRejectedValue(Error("No HTTP allowed"));
  mocks.discover.mockReset().mockResolvedValue({ kind: "newapi", status: "failed", complete: false, groups: [], checkedAt: "2026-11-11T11:15:00Z" });
});
async function fixture() {
  const supplier = await mocks.repository.saveSupplier(structuredClone(f.supplier) as SupplierRecord);
  const connection = await mocks.repository.saveConnection({ id: "02221ca6-0bde-463d-a0a6-10dc5b0ccb78", name: "Original vip", provider: "openai", encryptedSecret: "same-original-key-fixture",
    config: { supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, supplierKey: "tk1688", baseUrl: supplier.apiUrl, modelGroup: "vip", accountKeyGroup: "vip", usage: "canvas",
      modelScanStatus: "live", scannedModelIds: f.ids, modelCatalogModels: structuredClone(f.refresh), defaultModel: "gpt-image-2", userParameters: { size: "3840x2160", quality: "high" } } });
  return { supplier, connection };
}
const quote = (id: string) => f.supplier.catalog.groups.flatMap((g: { models: Array<{ id: string }> }) => g.models).find((m: { id: string }) => m.id === id);
const catalog = { kind: "newapi", status: "live", complete: false, checkedAt: f.supplier.scannedAt, groups: f.supplier.catalog.groups } as SupplierCatalogDiscovery;
const noPublicPrice = (rows: ModelDescriptor[]) => {expect(rows).toHaveLength(12);for(const row of rows) {expect(row.pricing).toBeUndefined();expect(String(row.metadata?.priceLabel)).not.toMatch(/\d|自动路由|上次价格/u);}};

describe("actual139 Tk vip public smart historical labels", () => {
  it("keeps all 12 original-Key refresh prices empty through save and repeated readonly cached API", async () => {
    const { connection } = await fixture();
    const read = (query: string) => readProviderModelInventory(new Request(`http://localhost/api/providers/${connection.id}/models${query}`), { params: Promise.resolve({ id: connection.id }) });
    const refreshed = await read("?refresh=1");expect(refreshed.status).toBe(200);noPublicPrice(await refreshed.json());
    const saved = (await mocks.repository.getConnection(connection.id))!;noPublicPrice(saved.config.modelCatalogModels as ModelDescriptor[]);
    for(let i = 0; i < 2; i++) {const response = await read("?cached=1&readonly=1");expect(response.status).toBe(200);noPublicPrice(await response.json());}
    expect(saved.encryptedSecret).toBe(connection.encryptedSecret);expect(saved.config.defaultModel).toBe(connection.config.defaultModel);expect(saved.config.userParameters).toEqual(connection.config.userParameters);
    expect(mocks.network).not.toHaveBeenCalled();
  });
  it("guards the actual stale public rows before generic historical-price retention", () => {
    noPublicPrice(applySupplierCatalogPrices(structuredClone(f.refresh), "vip", catalog, "https://tk1688.com", { savedCatalog: true }));
  });
  it("does not give a raw unowned bare ID a public label or nested numeric tariff", () => {
    const id = "gpt-image-2", original: ModelDescriptor = { id, name: id, operations: ["image.generate"], outputKinds: ["image"] };
    const row = quote(id), amount = { kind: "per-request", currency: "CNY", unitAmount: 1, confidence: "exact", checkedAt: catalog.checkedAt };
    const projected = applyTk1688PublicCatalogModel(original, { ...row, metadata: { ...row.metadata, tk1688Pricing: amount } }, catalog.checkedAt);
    expect(projected.pricing).toBeUndefined();expect(projected.metadata?.tk1688Pricing).toBeUndefined();expect(projected.metadata?.priceLabel).toBe("价格未公布");
    const reopened = normalizeTk1688CnyModel(JSON.parse(JSON.stringify(projected)) as ModelDescriptor);
    expect(reopened.pricing).toBeUndefined();expect(reopened.metadata?.priceLabel).toBe("价格未公布");
    const nestedOnly = applyTk1688PublicCatalogModel({ ...original, metadata: { tk1688Pricing: amount } }, row, catalog.checkedAt);
    expect(normalizeTk1688CnyModel(nestedOnly).pricing).toBeUndefined();
  });
  it.each(["same-key-old", "manual", "paid-test", "accepted-three-way"])("preserves an existing %s quote rather than replacing it with a public interval", scenario => {
    const id = "gpt-image-2", previous = structuredClone(f.refresh.find((m: ModelDescriptor) => m.id === id)) as ModelDescriptor;
    previous.pricing = { kind: "per-request", currency: "CNY", unitAmount: .08, confidence: "exact", checkedAt: "2026-11-10T10:00:00Z" };
    previous.metadata = { ...previous.metadata, priceLabel: "¥0.08/次", priceStatus: "partial", priceSource: scenario === "manual" ? "manual" : "supplier-catalog",
      ...(scenario === "paid-test" ? { protocolEvidence: "paid-test" } : {}), ...(scenario === "accepted-three-way" ? { tk1688CatalogStale: false, tk1688PermissionSource: "key-inventory+account-inventory+marketplace", catalogPriceEvidence: { schemaVersion: 1 } } : {}) };
    const output = applySupplierCatalogPrices([previous], "vip", catalog, "https://tk1688.com", { savedCatalog: true })[0]!;
    expect(output.pricing).toEqual(previous.pricing);expect(output.metadata?.priceLabel).toBe("¥0.08/次");
  });
  it.each(["key-epoch", "account-epoch", "group", "missing-account"])("does not turn %s receipt evidence into a cached smart interval", async changed => {
    const { supplier, connection } = await fixture();
    supplier.state!.siteLogin = { username: "fixture", encryptedPassword: "fixture", siteUrl: "https://tk1688.com" };
    const id = "gpt-image-2", alias = id + "@s1c581", at = "2026-11-11T11:15:00Z", identityEpoch = "same-identity", observationCycleId = "same-cycle";
    const plan = catalogSourcePlan(connection, supplier);
    const fetcher: typeof fetch = async url => {
      if (String(url).endsWith("/v1/models")) return Response.json({ data: [{ id }] });
      if (String(url).endsWith("/api/user/models")) return Response.json({ success: true, data: [id, alias] });
      return Response.json({ success: true, data: { items: [{ id: 1998, base_model: id, alias, charge_type: "per_request", input_price_usd: .1, status: "active", channel_alive: true }], total: 1 } });
    };
    let rows: CatalogReadObservation[] = await Promise.all(["key-models", "tk1688-marketplace", "tk1688-account-models"].map(async (entryId, i) => (await collectCatalogReadTask({ spec: plan.find(p => p.entryId === entryId)! }, connection, supplier, [],
      { enabled: true, apiKey: "fixture", fetchFor: () => fetcher, now: () => at, context: { identityEpoch, observationCycleId, dispatchSeq: i + 1, runId: "fixture" } })).observation));
    if(changed === "key-epoch") rows[0]!.receipt.spec.authScope.credentialEpoch = "different-key";
    if(changed === "account-epoch") rows[2]!.receipt.spec.authScope.credentialEpoch = "different-account";
    if(changed === "group") rows[2]!.receipt.spec.applyScope.groupIdentity = "name:default";
    if(changed === "missing-account") rows = rows.slice(0, 2);
    const projection = projectCatalogTk1688Membership(connection, supplier, rows, { identityEpoch, observationCycleId });
    const raw = projection.observations.find(row => row.receipt.spec.role === "key-membership")!.facts.models;
    expect(raw.map(m => m.id)).not.toContain(alias);
    const described = applyTk1688PublicCatalogModel(raw.find(m => m.id === id)!, quote(id), catalog.checkedAt);
    expect(described.pricing).toBeUndefined();expect(String(described.metadata?.priceLabel)).not.toMatch(/\d|自动路由/u);
  });
});
