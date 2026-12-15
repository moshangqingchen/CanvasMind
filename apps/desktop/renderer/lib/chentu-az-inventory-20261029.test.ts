import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, upstream: vi.fn(), models: [] as ModelDescriptor[] }));
vi.mock("./server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "unit-test-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...(await original<typeof import("@super-canvas/providers")>()),
  providerFetch: mocks.upstream, decryptSecret: () => "unit-test-key",
  scanProviderModelCatalog: () => ({ models: structuredClone(mocks.models), groups: [], checkedAt: "2026-10-29T08:00:00Z" }) }));
vi.mock("./supplier-service", async original => ({ ...(await original<typeof import("./supplier-service")>()),
  getSupplierRecord: (id: string) => mocks.repository.getSupplier(id), assertCurrentSupplierConnection: async () => undefined }));
vi.mock("./supplier-model-pricing", async original => ({ ...(await original<typeof import("./supplier-model-pricing")>()),
  enrichSupplierModelPrices: async (_connection: unknown, models: ModelDescriptor[]) => models }));
vi.mock("./supplier-interface-discovery", async original => ({ ...(await original<typeof import("./supplier-interface-discovery")>()),
  discoverSupplierModelInterfaces: async (_connection: unknown, models: ModelDescriptor[]) => ({ models, bindings: {} }) }));
import { GET } from "../app/api/providers/[id]/models/route";

beforeEach(() => { mocks.repository = new MemoryRepository(); mocks.upstream.mockReset(); });
describe("Chentu AZ token group model API and persisted inventory", () => {
  it.each(["?cached=1", "?cached=1&readonly=1", "?refresh=1"])("retains user presets, token units and saved choices through %s", async query => {
    const group = "az渠道image系列token计费", at = "2026-10-29T08:00:00Z";
    const ids = ["AZ-gpt-image-2.5-flare", "AZ-gpt-image-2.5-sunburst"];
    mocks.models = ids.map(id => ({ id, name: id, operations: ["image.generate", "image.edit"], outputKinds: ["image"],
      pricing: { kind: "token", currency: "CNY", inputPerMillion: 12.5, outputPerMillion: 75, confidence: "exact", checkedAt: at },
      metadata: { endpointTypes: ["image-generation", "openai"], supplierGroupDescription: "token计费", canvasRunnable: true } }));
    const supplier = await mocks.repository.saveSupplier({ id: "ct-supplier", supplierKey: "chentu", name: "辰途 API",
      siteUrl: "https://tu.988236.xyz", apiUrl: "https://tu.988236.xyz/v1", kind: "newapi", scanStatus: "live", scanComplete: true,
      catalog: { groups: [{ id: group, label: group, models: [] }] },
      state: { sourceId: "ct-source", fingerprint: "ct-fingerprint", version: 1, revision: 1, visibility: "visible", history: [] },
      createdAt: at, updatedAt: at } as SupplierRecord);
    const before = await mocks.repository.saveConnection({ id: "ct-token", name: "Original", provider: "openai", encryptedSecret: "original-ciphertext",
      config: { baseUrl: supplier.apiUrl, supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, customGroup: true, usage: "canvas",
        accountKeyGroup: group, modelGroup: group, defaultModel: ids[0]!, scannedModelIds: ids, modelScanStatus: "live", modelScanComplete: true,
        modelCatalogModels: mocks.models as never, userParameters: { size: "2497x3313", quality: "max" } } });
    mocks.upstream.mockImplementation(async () => Response.json({ data: ids.map(id => ({ id })) }));
    const response = await GET(new Request(`http://localhost/api/providers/${before.id}/models${query}`), { params: Promise.resolve({ id: before.id }) });
    expect(response.status, response.status === 200 ? undefined : await response.clone().text()).toBe(200);
    const rows = await response.json() as ModelDescriptor[];
    const saved = (await mocks.repository.getConnection(before.id))!;
    const check = (model: ModelDescriptor) => {
      expect(model.metadata?.imageUserSizePresetTiers).toEqual(["1K", "2K", "4K"]);
      expect(model.metadata?.imageUserSizePresetSource).toBe("user-request");
      expect(model.parameters?.find(p => p.key === "quality")?.default).toBe("max");
      expect(model.parameters?.find(p => p.key === "size")?.options?.some(p => p.value === "3840x2160")).toBe(true);
      expect(model.pricing).toEqual(mocks.models.find(row => row.id === model.id)!.pricing);
    };
    rows.forEach(check);
    expect(rows.map(row => row.id).sort()).toEqual([...ids].sort());
    if (query === "?refresh=1") (saved.config.modelCatalogModels as unknown as ModelDescriptor[]).forEach(check);
    else { expect(saved).toEqual(before); expect(mocks.upstream).not.toHaveBeenCalled(); }
    expect(saved.encryptedSecret).toBe(before.encryptedSecret);
    expect(saved.config.userParameters).toEqual(before.config.userParameters);
    expect(saved.config.defaultModel).toBe(before.config.defaultModel);
  });
});
