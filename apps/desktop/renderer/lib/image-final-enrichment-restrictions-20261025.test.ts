import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, upstream: vi.fn(), description: "", models: [] as ModelDescriptor[] }));
vi.mock("./server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "unit-test-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...(await original<typeof import("@super-canvas/providers")>()),
  providerFetch: mocks.upstream, decryptSecret: () => "unit-test-saved-key",
  scanProviderModelCatalog: () => ({ models: structuredClone(mocks.models), groups: [], checkedAt: "2026-10-26T06:00:00.000Z" }) }));
vi.mock("./supplier-service", async original => ({ ...(await original<typeof import("./supplier-service")>()),
  getSupplierRecord: (id: string) => mocks.repository.getSupplier(id), assertCurrentSupplierConnection: async () => undefined }));
vi.mock("./supplier-model-pricing", async original => ({ ...(await original<typeof import("./supplier-model-pricing")>()),
  enrichSupplierModelPrices: async (_connection: unknown, models: ModelDescriptor[]) => models.map(model => ({ ...model,
    metadata: { ...model.metadata, supplierGroupDescription: mocks.description } })) }));
vi.mock("./supplier-interface-discovery", async original => ({ ...(await original<typeof import("./supplier-interface-discovery")>()),
  discoverSupplierModelInterfaces: async (_connection: unknown, models: ModelDescriptor[]) => ({ models, bindings: {} }) }));
vi.mock("./supplier-verification", () => ({ enrichVerifiedSupplierModels: async (_id: string, models: ModelDescriptor[]) => models }));

import { GET } from "../app/api/providers/[id]/models/route";
import { supplierImageParameterIssues } from "@super-canvas/providers/supplier-image-constraints";

const at = "2026-10-24T06:00:00.000Z";
const pdogIds = ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"];
const pdogWarning = "0.08一张 2.5系列模型临时不可用！";
function image(id: string): ModelDescriptor {
  return { id, name: id, operations: ["image.generate", "image.edit"], inputKinds: ["text", "image"], outputKinds: ["image"],
    parameters: [{ key: "size", label: "尺寸", control: "dimensions", valueType: "string", allowCustomValue: true,
      options: [{ label: "4K", value: "3840x2160" }, { label: "2K", value: "2560x1440" }] }],
    metadata: { canvasRunnable: true, supplierGroupDescription: "旧说明", protocol: "openai-images" } };
}
async function setup(kind: "pdog" | "mikoto", stableGroup = kind === "pdog" ? "5" : "16") {
  const origin = kind === "pdog" ? "https://ai.whyshy.cn" : "https://api.mikoto.vip";
  const group = kind === "pdog" ? "【生图】image2/2.5-2K4K(原生)" : "生图（2k4k 中质量）";
  const ids = kind === "pdog" ? pdogIds : ["gpt-image-2"];
  const supplier = await mocks.repository.saveSupplier({ id: `${kind}-supplier`, supplierKey: kind, name: kind, siteUrl: origin, apiUrl: origin, kind: "sub2api",
    catalog: { groups: [] }, state: { sourceId: `${kind}-source`, fingerprint: `${kind}-fingerprint`, version: 1, revision: 1, visibility: "visible", history: [] },
    scanStatus: "live", scanComplete: true, createdAt: at, updatedAt: at } as SupplierRecord);
  const connection = await mocks.repository.saveConnection({ id: `${kind}-legacy-connection`, name: "User connection", provider: "openai", encryptedSecret: "original-ciphertext",
    config: { baseUrl: origin, supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, customGroup: true, usage: "canvas", accountKeyGroupId: stableGroup,
      accountKeyGroup: group, modelGroup: group, defaultModel: ids[0], scannedModelIds: ids, modelScanStatus: "live", modelScanComplete: true,
      modelCatalogModels: ids.map(image) as never, userParameters: { size: "3840x2160", quality: "max" } }, createdAt: at, updatedAt: at } as ProviderConnectionRecord);
  mocks.upstream.mockImplementation(async () => Response.json({ data: ids.map(id => ({ id })) }));
  mocks.models = ids.map(image);
  return { connection, read: (query: string) => GET(new Request(`http://localhost/api/providers/${connection.id}/models${query}`), { params: Promise.resolve({ id: connection.id }) }) };
}
beforeEach(() => { mocks.repository = new MemoryRepository(); mocks.upstream.mockReset(); mocks.description = ""; });
afterEach(() => vi.restoreAllMocks());

describe("final supplier restrictions after live and saved price enrichment", () => {
  it("persists and returns exact pDog5 temporary flags when the warning first arrives after protocol binding", async () => {
    const { connection, read } = await setup("pdog"); mocks.description = pdogWarning;
    const before = structuredClone(connection);
    const response = await read("?refresh=1"); expect(response.status).toBe(200);
    const api = await response.json() as ModelDescriptor[];
    const saved = (await mocks.repository.getConnection(connection.id))!;
    for (const rows of [api, saved.config.modelCatalogModels as unknown as ModelDescriptor[]]) {
      expect(rows.find(m => m.id === "gpt-image-2")?.metadata?.canvasRunnable).toBe(true);
      for (const id of pdogIds.slice(1)) expect(rows.find(m => m.id === id)?.metadata).toMatchObject({ pdogTemporaryImage25Unavailable: true, canvasRunnable: false });
    }
    if (saved.config.connector) expect((saved.config.connector as { models: ModelDescriptor[] }).models.every(m => !pdogIds.slice(1).includes(m.id))).toBe(true);
    expect(saved.encryptedSecret).toBe(before.encryptedSecret);
    expect(saved.config.userParameters).toEqual(before.config.userParameters);
    expect(saved.config.defaultModel).toBe(before.config.defaultModel);
    expect(mocks.upstream).toHaveBeenCalled();
  });

  it.each(["?cached=1", "?cached=1&readonly=1"])("projects a newly read pDog5 warning on %s without network or saved mutations", async query => {
    const { connection, read } = await setup("pdog"); mocks.description = pdogWarning;
    const before = await mocks.repository.getConnection(connection.id), save = vi.spyOn(mocks.repository, "saveConnection");
    const response = await read(query); expect(response.status).toBe(200);
    const rows = await response.json() as ModelDescriptor[];
    for (const id of pdogIds.slice(1)) expect(rows.find(m => m.id === id)?.metadata).toMatchObject({ pdogTemporaryImage25Unavailable: true, canvasRunnable: false });
    expect(save).not.toHaveBeenCalled(); expect(await mocks.repository.getConnection(connection.id)).toEqual(before);
    expect(mocks.upstream).not.toHaveBeenCalled();
  });

  it("offers current Mikoto16 2K choices while keeping old user values and the temporary2560 restriction on saved/API rows", async () => {
    const { connection, read } = await setup("mikoto"); mocks.description = "只有2.0的2k 只能中质量 0.07一张";
    const response = await read("?refresh=1"); expect(response.status).toBe(200);
    const saved = (await mocks.repository.getConnection(connection.id))!;
    for (const rows of [await response.json() as ModelDescriptor[], saved.config.modelCatalogModels as unknown as ModelDescriptor[]]) {
      const m = rows.find(m => m.id === "gpt-image-2")!;
      expect(m.metadata).toMatchObject({ imageFixedResolution: "2K", imageResolutionTiers: ["2K"], imageTemporaryMaxDimension: 2560 });
      expect(m.parameters?.find(p => p.key === "size")?.options?.map(o => o.value)).toContain("2560x1440");
      expect(m.parameters?.find(p => p.key === "size")?.options?.map(o => o.value)).not.toContain("3840x2160");
      expect(m.parameters?.find(p => p.key === "quality")?.options?.map(o => o.value)).toEqual(["medium"]);
      expect(m.parameters?.find(p => p.key === "size")?.max).toBeUndefined();
    }
    expect(saved.config.userParameters).toEqual(connection.config.userParameters);
    expect(supplierImageParameterIssues(saved, { connectionId: saved.id, model: "gpt-image-2", operation: "image.generate", prompt: "x", idempotencyKey: "x", parameters: { size: "3840x2160" } }))
      .toContainEqual(expect.objectContaining({ code: "temporary_image_size_limit" }));
  });

  it("does not apply a warning to an unknown custom stable group", async () => {
    const { read } = await setup("pdog", "999"); mocks.description = pdogWarning;
    const response = await read("?refresh=1"); expect(response.status).toBe(200);
    const models = await response.json() as ModelDescriptor[];
    expect(models.some(m => m.metadata?.pdogTemporaryImage25Unavailable === true)).toBe(false);
  });
});
