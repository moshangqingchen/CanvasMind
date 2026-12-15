import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository,
  network: vi.fn(), catalog: vi.fn(), scan: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("@super-canvas/providers", async original => ({ ...(await original<typeof import("@super-canvas/providers")>()),
  providerFetch: mocks.network, discoverSupplierCatalog: mocks.catalog }));
vi.mock("../../../lib/chentu-server", () => ({ scanChentuConnection: mocks.scan }));
vi.mock("../../../lib/supplier-interface-discovery", async original => ({
  ...(await original<typeof import("../../../lib/supplier-interface-discovery")>()),
  discoverSupplierModelInterfaces: async (_connection: unknown, models: ModelDescriptor[]) => ({ models, bindings: {} }),
}));
import { createSupplierRecord } from "../../../lib/supplier-service";
import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { chentuCatalogFromPricing } from "../../../lib/chentu-catalog";
import { chentuConnectionConfig } from "../../../lib/chentu-presets";
import { bindScannedModelProtocols } from "../../../lib/scanned-model-protocols";
import { modelEstimatedCost, modelPriceSummary } from "../../../lib/model-display";

const origin = "https://tu.988236.xyz", group = "低价Adobe生图";
const oldAt = "2026-10-23T00:03:13.266Z", newAt = "2026-10-23T05:11:18.418Z";
const quotedIds = ["gpt-image-2-1k", "gpt-image-2-2k", "gpt-image-2-4k", "gpt-image-2自由传参"];
const missingIds = ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"];
const ids = [...quotedIds.slice(0, 3), ...missingIds, quotedIds[3]!];
const read = (id: string, query = "") => readProviderModelInventory(
  new Request(`http://localhost/api/providers/${id}/models${query}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  mocks.repository = new MemoryRepository();
  mocks.network.mockReset().mockRejectedValue(new Error("Regression must not contact a real supplier"));
  mocks.catalog.mockReset().mockRejectedValue(new Error("Saved reads must not rescan prices"));
  mocks.scan.mockReset().mockRejectedValue(new Error("Saved reads must not scan a Key"));
  vi.stubGlobal("fetch", mocks.network);
});
afterEach(() => { expect(mocks.network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function fixture() {
  const base = await createSupplierRecord({ name: "Chentu price regression", kind: "auto", siteUrl: origin, apiUrl: `${origin}/v1` });
  const catalog: SupplierCatalogDiscovery = { kind: "newapi", status: "live", complete: true, checkedAt: newAt,
    groups: [{ id: group, label: "Adobe渠道", source: "catalog", details: { source: "key-groups", description: "Adobe渠道", rateMultiplier: 1.375 },
      models: quotedIds.map(id => ({ id, name: id, capability: "image", protocol: "openai-images", outputKinds: ["image"],
        priceLabel: "¥0.055/请求", metadata: { modelFactsSource: "supplier-catalog", endpointTypes: ["image-generation", "openai"] } })) },
    { id: "other-group", label: "Other group", source: "catalog", models: quotedIds.map(id => ({ id, name: id, capability: "image", priceLabel: "¥99/请求" })) }] };
  const supplier = await mocks.repository.saveSupplier({ ...base, scanStatus: "live", scanComplete: true, scannedAt: newAt,
    catalog: { groups: catalog.groups } } as SupplierRecord);
  const old = chentuCatalogFromPricing({ group_ratio: { [group]: 1.25 }, usable_group: { [group]: "Adobe渠道" },
    data: ids.map(id => ({ model_name: id, model_price: missingIds.includes(id) ? .048 : .04, quota_type: 1,
      enable_groups: [group], supported_endpoint_types: ["image-generation", "openai"] })) }).groups[group]!;
  // Reconstruct the public fields of the 0.2.124 installed snapshot: this
  // legacy preset had no accountKeyGroup, connector or priceSource ownership.
  // No account record, encrypted secret or other profile content is copied.
  let connection = await mocks.repository.saveConnection({ id: "chentu-price-regression", provider: "openai", name: group,
    config: { ...chentuConnectionConfig(group, "gpt-image-2-4k"), supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId,
      modelScanStatus: "live", modelScanComplete: true, modelScanCheckedAt: newAt, modelScanLastSuccessAt: newAt,
      modelScanRequestId: "original-read", modelScanAttemptStatus: "live", scannedModelIds: ids, modelCatalogModels: old as never,
      savedUserValues: { size: "3840x2160", quality: "high", n: 1 } } });
  const stable = bindScannedModelProtocols(connection, old).models.map(model => {
    const metadata = { ...model.metadata, supplier: "chentu", modelGroup: group, groupRatio: 1.25,
      priceLabel: `￥ ${missingIds.includes(model.id) ? "0.06" : "0.05"} / 请求` } as Record<string, unknown>;
    for (const key of ["priceSource", "priceStatus", "priceCheckedAt", "priceLastAttemptAt", "priceSourceUrl", "supplierPriceGroup", "supplierPriceGroupId"])
      delete metadata[key];
    return { ...model, pricing: { ...model.pricing!, checkedAt: oldAt }, metadata };
  });
  connection = await mocks.repository.saveConnection({ ...connection, config: { ...connection.config, modelCatalogModels: stable as never } });
  expect(connection.config.accountKeyGroup).toBeUndefined();
  expect(connection.config.connector).toBeUndefined();
  return { connection, supplier, catalog };
}

function assertCurrentPrices(models: ModelDescriptor[]) {
  expect(models.map(model => model.id)).toEqual(ids);
  for (const model of models) {
    if (quotedIds.includes(model.id)) {
      expect(model.pricing).toMatchObject({ unitAmount: .055, currency: "CNY", kind: "per-request", checkedAt: newAt });
      expect(model.metadata).toMatchObject({ priceSource: "supplier-catalog", priceStatus: "available", supplierPriceGroup: group, groupRatio: 1.375 });
      expect(modelPriceSummary(model, { size: "3840x2160", quality: "high", n: 1 })).toBe("0.055 CNY / 次");
      expect(modelEstimatedCost(model, { size: "3840x2160", quality: "high", n: 1 })).toBe("0.055 CNY");
    } else {
      // Two 2.5 models absent from the new public group cannot borrow GPT2's price.
      expect(missingIds).toContain(model.id);
      expect(model.pricing).toMatchObject({ unitAmount: .06, checkedAt: oldAt });
    }
  }
}

function assertPreserved(original: ProviderConnectionRecord, saved: ProviderConnectionRecord) {
  for (const field of ["supplierId", "supplierSourceId", "baseUrl", "modelGroup", "accountKeyGroup", "defaultModel", "savedUserValues", "scannedModelIds"])
    expect(saved.config[field]).toEqual(original.config[field]);
  const previous = original.config.modelCatalogModels as unknown as ModelDescriptor[];
  for (const model of saved.config.modelCatalogModels as unknown as ModelDescriptor[]) {
    const before = previous.find(row => row.id === model.id)!;
    expect(model.parameters).toEqual(before.parameters);
    expect(model.operations).toEqual(before.operations);
  }
}

describe("Chentu legacy automatic quote persistence", () => {
  it.each(["?cached=1", "?cached=1&readonly=1"])("projects the fresh same-group price without network or writes on %s", async query => {
    const { connection } = await fixture();
    const save = vi.spyOn(mocks.repository, "saveConnection");
    const response = await read(connection.id, query);
    expect(response.status).toBe(200);
    assertCurrentPrices(await response.json() as ModelDescriptor[]);
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getConnection(connection.id)).toEqual(connection);
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it("persists ordinary-read repair once and keeps it across group switching and repository reload", async () => {
    const { connection, supplier } = await fixture();
    const save = vi.spyOn(mocks.repository, "saveConnection");
    const response = await read(connection.id);
    expect(response.status).toBe(200);
    assertCurrentPrices(await response.json() as ModelDescriptor[]);
    const saved = (await mocks.repository.getConnection(connection.id))!;
    assertCurrentPrices(saved.config.modelCatalogModels as unknown as ModelDescriptor[]);
    assertPreserved(connection, saved);
    for (const field of ["modelScanCheckedAt", "modelScanLastSuccessAt", "modelScanRequestId", "modelScanStatus"])
      expect(saved.config[field]).toEqual(connection.config[field]);
    expect(save).toHaveBeenCalledTimes(1);
    save.mockClear();
    assertCurrentPrices(await (await read(connection.id)).json() as ModelDescriptor[]);
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getSupplier(supplier.id)).toEqual(supplier);

    // Restore JSON-persisted state into a new repository, as on app restart.
    mocks.repository = new MemoryRepository();
    await mocks.repository.saveSupplier(JSON.parse(JSON.stringify(supplier)) as SupplierRecord);
    await mocks.repository.saveConnection(JSON.parse(JSON.stringify(saved)) as ProviderConnectionRecord);
    const other = await mocks.repository.saveConnection({ ...saved, id: "chentu-other-group", config: { ...saved.config,
      modelGroup: "other-group", modelCatalogModels: quotedIds.map(id => ({ id, name: id, operations: ["image.generate"], outputKinds: ["image"] })) } });
    const otherModels = await (await read(other.id, "?cached=1")).json() as ModelDescriptor[];
    expect(otherModels.every(model => model.pricing?.unitAmount === 99)).toBe(true);
    const restartedSave = vi.spyOn(mocks.repository, "saveConnection");
    assertCurrentPrices(await (await read(connection.id)).json() as ModelDescriptor[]);
    expect(restartedSave).not.toHaveBeenCalled();
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it("uses the current quote on explicit refresh even when the adapter supplies a legacy own-price descriptor", async () => {
    const { connection, catalog } = await fixture();
    mocks.catalog.mockResolvedValue(catalog);
    mocks.scan.mockImplementation(async () => ({ status: "live", checkedAt: newAt, modelIds: ids,
      connection: await mocks.repository.getConnection(connection.id), marketplaceGroup: null, catalogSource: "live",
      canvasModels: connection.config.modelCatalogModels, canvasDisplayModels: connection.config.modelCatalogModels }));
    const response = await read(connection.id, "?refresh=1");
    expect(response.status).toBe(200);
    assertCurrentPrices(await response.json() as ModelDescriptor[]);
    const saved = (await mocks.repository.getConnection(connection.id))!;
    assertCurrentPrices(saved.config.modelCatalogModels as unknown as ModelDescriptor[]);
    assertPreserved(connection, saved);
    expect(mocks.scan).toHaveBeenCalledWith(connection.id, { forcePricing: true, persist: true });
    expect(mocks.catalog).toHaveBeenCalledTimes(1);
    expect(saved.config.modelScanRequestId).not.toBe(connection.config.modelScanRequestId);
  });
});
