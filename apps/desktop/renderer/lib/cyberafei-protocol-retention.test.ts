import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type SupplierRecord } from "@super-canvas/db";
const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository }));
vi.mock("@super-canvas/db", async original => ({ ...(await original<typeof import("@super-canvas/db")>()), getRepository: () => mocks.repository }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "offline-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...(await original<typeof import("@super-canvas/providers")>()), decryptSecret: (value: string) => value }));
import { cyberAfeiCatalogFromPricing, cyberAfeiConnectorForGroup, resolveCyberAfeiScannedGroup } from "./cyberafei-catalog";
import { scanCyberAfeiConnection } from "./cyberafei-server";
import { modelEstimatedCost } from "./model-display";

const origin = "https://api.3365api.cn", group = "特价seedance2.0", sourceId = "offline-current-source";
const ids = ["leonardo-seedance-2.5", "seedance-2.0:i2v", "seedance2.5"];
const rows = ids.map(id => ({ model_name: id, enable_groups: [group], tags: ["视频模型"],
  supported_endpoint_types: id === "seedance-2.0:i2v" ? ["openai"] : ["openai", "openai-video"] }));
const pricing = { group_ratio: { [group]: 1 }, data: rows };
async function fixture() {
  const catalog = cyberAfeiCatalogFromPricing(pricing), models = resolveCyberAfeiScannedGroup(catalog, group, ids).canvasModels;
  const supplier = { id: "offline-supplier", name: "offline Afei", kind: "newapi", siteUrl: origin, apiUrl: origin,
    supplierKey: "cyberafei", scanStatus: "live", scannedAt: "2026-10-28T06:00:00.000Z", createdAt: "2026-10-28T06:00:00.000Z", updatedAt: "2026-10-28T06:00:00.000Z",
    state: { version: 1, sourceId, fingerprint: "offline-public-source", history: [], visibility: "visible", revision: 0 },
    catalog: { groups: [{ id: group, label: group, source: "catalog", models: rows.map(row => ({
      id: row.model_name, name: row.model_name, capability: "video", outputKinds: ["video"], priceLabel: "$1/请求",
      metadata: { endpointTypes: row.supported_endpoint_types, outputKindsSource: "declared" },
    })) }] } } as SupplierRecord;
  await mocks.repository.saveSupplier(supplier);
  return mocks.repository.saveConnection({ id: "offline-connection", name: "offline exact Key", provider: "rest", encryptedSecret: "offline-original-key",
    config: { preset: "cyberafei-api", supplierKey: "cyberafei", baseUrl: origin, supplierId: supplier.id, supplierSourceId: sourceId,
      usage: "canvas", modelGroup: group, defaultModel: ids[0], modelScanStatus: "live", scannedModelIds: ids,
      modelCatalogModels: models, connector: cyberAfeiConnectorForGroup(group, models) } as never });
}
const transport = (modelIds: string[], status = 200) => vi.fn<typeof fetch>(async input => {
  const url = String(input);
  if (url === origin + "/api/pricing") return Response.json({ error: "temporary pricing outage" }, { status: 503 });
  if (url === origin + "/v1/models") return Response.json({ data: modelIds.map(id => ({ id })) }, { status });
  throw new Error("Unexpected offline fixture path");
});
beforeEach(() => { mocks.repository = new MemoryRepository(); vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No real network allowed"))); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("same-source Afei protocol retention", () => {
  it("resolves all three actual IDs with their exact documented transports and group context", () => {
    const catalog = cyberAfeiCatalogFromPricing(pricing), resolved = resolveCyberAfeiScannedGroup(catalog, group, ids);
    expect(resolved.canvasModels.map(m => m.id)).toEqual(ids);
    expect(resolved.canvasModels.every(m => m.operations.includes("video.generate") && m.outputKinds?.includes("video"))).toBe(true);
    const connector = cyberAfeiConnectorForGroup(group, resolved.canvasModels);
    expect(connector.modelOverrides?.[ids[0]!]?.submit?.path).toBe("/v1/videos");
    expect(connector.modelOverrides?.[ids[1]!]?.submit?.path).toBe("/v1/chat/completions");
    expect(connector.modelOverrides?.[ids[2]!]?.submit?.path).toBe("/v1/videos");
  });
  it("retains same-source public protocols after transient pricing failure without inventing a fresh price", async () => {
    const before = await fixture(), fetch = transport(ids), result = await scanCyberAfeiConnection(before.id, { fetch, forcePricing: true });
    expect(result).toMatchObject({ status: "live", catalogSource: "stale" });
    expect(result.canvasModels.map(m => m.id)).toEqual(ids);
    const saved = (await mocks.repository.getConnection(before.id))!;
    expect(saved.encryptedSecret).toBe(before.encryptedSecret);
    expect(saved.config.defaultModel).toBe(ids[0]); expect(saved.config.usage).toBe("canvas"); expect(saved.config.disabledReason).toBeUndefined();
    expect((saved.config.connector as unknown as { models: { id: string }[] }).models.map(m => m.id)).toEqual(ids);
    for (const model of result.canvasModels) { expect(model.pricing).toBeUndefined(); expect(model.metadata?.priceStatus).toBe("partial"); expect(model.metadata?.priceLabel).toContain("上次价格"); expect(modelEstimatedCost(model, { duration: 10, resolution: "720p" })).toBeUndefined(); }
    expect(fetch.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  });
  it("uses the new Key's actual IDs rather than a previous Key's model permission", async () => {
    const before = await fixture();
    await mocks.repository.saveConnection({ ...before, encryptedSecret: "offline-replacement-key" });
    const result = await scanCyberAfeiConnection(before.id, { fetch: transport([ids[2]!]), forcePricing: true });
    expect(result.canvasModels.map(m => m.id)).toEqual([ids[2]]);
    expect(result.modelIds).toEqual([ids[2]]);
  });
  it("keeps authoritative empty and denied Key results authoritative", async () => {
    const before = await fixture(), empty = await scanCyberAfeiConnection(before.id, { fetch: transport([]), forcePricing: true });
    expect(empty.canvasModels).toEqual([]); expect(empty.status).toBe("empty"); expect((await mocks.repository.getConnection(before.id))?.config.connector).toBeUndefined();
    const restored = await fixture(), snapshot = structuredClone(restored);
    const denied = await scanCyberAfeiConnection(restored.id, { fetch: transport([], 403), forcePricing: true });
    expect(denied.status).toBe("unauthorized"); expect(denied.canvasModels).toEqual([]); expect(await mocks.repository.getConnection(restored.id)).toEqual(snapshot);
  });
  it("does not override explicit same-Key video capability blocks", async () => {
    const before = await fixture();
    await mocks.repository.saveConnection({ ...before, config: { ...before.config, capabilityBlocks: [{ capability: "video", reason: "group_permission_denied", detectedAt: "2026-10-28" }] } });
    const result = await scanCyberAfeiConnection(before.id, { fetch: transport(ids), forcePricing: true });
    expect(result.canvasModels).toEqual([]); expect(result.marketplaceGroup?.models.every(m => m.canvasRunnable === false)).toBe(true);
  });
  it("uses fresh model facts even when independent account prose is stale", async () => {
    const before = await fixture(), supplier = (await mocks.repository.getSupplier("offline-supplier"))!;
    supplier.catalog!.groups[0]!.details = { source: "key-groups", stale: true, description: "retained account prose" };
    await mocks.repository.saveSupplier(supplier);
    const result = await scanCyberAfeiConnection(before.id, { fetch: transport(ids), forcePricing: true });
    expect(result.catalogSource).toBe("stale"); expect(result.canvasModels.map(m => m.id)).toEqual(ids);
  });
  it("does not treat a stale model row as fresh public endpoint evidence", async () => {
    const before = await fixture(), supplier = (await mocks.repository.getSupplier("offline-supplier"))!;
    const m = supplier.catalog!.groups[0]!.models.find(m => m.id === ids[0])!;m.metadata = { ...m.metadata, supplierCatalogModelStale: true };
    await mocks.repository.saveSupplier(supplier);
    const result = await scanCyberAfeiConnection(before.id, { fetch: transport(ids), forcePricing: true });
    expect(result.canvasModels.some(m => m.id === ids[0])).toBe(false);
  });
  it.each(["manual", "paid-test"])("does not convert %s model evidence into official public declarations", async source => {
    const before = await fixture(), supplier = (await mocks.repository.getSupplier("offline-supplier"))!;
    const m = supplier.catalog!.groups[0]!.models.find(m => m.id === ids[0])!;m.metadata = { ...m.metadata, source };
    await mocks.repository.saveSupplier(supplier);
    const result = await scanCyberAfeiConnection(before.id, { fetch: transport(ids), forcePricing: true });
    expect(result.canvasModels.some(m => m.id === ids[0])).toBe(false);
  });
  it.each(["different-source", "different-group", "different-origin", "manual-group"])("refuses retained protocol evidence from %s", async mismatch => {
    const before = await fixture(), supplier = (await mocks.repository.getSupplier("offline-supplier"))!;
    if (mismatch === "different-source") supplier.state!.sourceId = "other-source";
    if (mismatch === "different-group") supplier.catalog!.groups[0]!.id = "other-group";
    if (mismatch === "different-origin") supplier.siteUrl = "https://other.example";
    if (mismatch === "manual-group") supplier.catalog!.groups[0]!.source = "manual";
    await mocks.repository.saveSupplier(supplier);
    const result = await scanCyberAfeiConnection(before.id, { fetch: transport(ids), forcePricing: true, persist: false });
    expect(result.catalogSource).toBe("unavailable"); expect(result.canvasModels.some(m => m.id === ids[0])).toBe(false);
  });
  it("does not publish over a Key changed while the free read was in flight", async () => {
    const before = await fixture(), fetch = transport(ids);
    const concurrent = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (String(input).endsWith("/v1/models")) await mocks.repository.saveConnection({ ...before, encryptedSecret: "offline-concurrent-key" });
      return fetch(input, init);
    });
    await scanCyberAfeiConnection(before.id, { fetch: concurrent, forcePricing: true });
    const saved = (await mocks.repository.getConnection(before.id))!;
    expect(saved.encryptedSecret).toBe("offline-concurrent-key"); expect(saved.config).toEqual(before.config);
  });
});
