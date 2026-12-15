import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import { applyUserImageSizePresets, OpenAIImageAdapter, StaticConnectionResolver, type ModelDescriptor } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, upstream: vi.fn(), models: [] as ModelDescriptor[] }));
vi.mock("./server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "unit-test-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...(await original<typeof import("@super-canvas/providers")>()),
  providerFetch: mocks.upstream, decryptSecret: () => "unit-test-saved-key",
  scanProviderModelCatalog: () => ({ models: structuredClone(mocks.models), groups: [], checkedAt: "2026-10-29T08:00:48.000Z" }) }));
vi.mock("./supplier-service", async original => ({ ...(await original<typeof import("./supplier-service")>()),
  getSupplierRecord: (id: string) => mocks.repository.getSupplier(id), assertCurrentSupplierConnection: async () => undefined }));
vi.mock("./supplier-model-pricing", async original => ({ ...(await original<typeof import("./supplier-model-pricing")>()),
  enrichSupplierModelPrices: async (_connection: unknown, models: ModelDescriptor[]) => models }));
vi.mock("./supplier-interface-discovery", async original => ({ ...(await original<typeof import("./supplier-interface-discovery")>()),
  discoverSupplierModelInterfaces: async (_connection: unknown, models: ModelDescriptor[]) => ({ models, bindings: {} }) }));

import { GET } from "../app/api/providers/[id]/models/route";
import { normalizedParametersForModel } from "./model-parameters";
import { supplierImageMenuContract } from "./supplier-image-menu-contract";

const newIds = ["gpt-image-2-4k", "gpt-image-2.5-4k"];
const oldIds = ["gpt-image-2-w", "gpt-image-2.5"];
const at = "2026-10-29T08:00:48.000Z";
const description = "Codex 图片（仅支持 1K，目前临时改为 Web 渠道）";

// Reproduces installed 0.2.132's readonly response: automatic 1K shortcuts,
// original generic group description, exact full IDs, and original USD price.
function cachedModel(id: string, group: string): ModelDescriptor {
  return applyUserImageSizePresets({ id, name: id, operations: ["image.generate", "image.edit"],
    parameters: [{ key: "size", label: "尺寸", control: "dimensions", default: "auto", allowCustomValue: true,
      options: [{ value: "auto", label: "自动（省略 size）" }] }],
    pricing: { kind: "per-request", billingUnit: "request", currency: "USD", unitAmount: 0.006, checkedAt: at, confidence: "exact" },
    metadata: { protocol: "frimodel-images", supportsImageEdit: true, modelGroup: group, supplierGroupDescription: description,
      priceSource: "supplier-catalog", priceStatus: "available", canvasRunnable: true } });
}

async function setup(group: string) {
  const ids = [...newIds, ...oldIds];
  const supplier = await mocks.repository.saveSupplier({ id: "fri-supplier", supplierKey: "frimodel", name: "FriModel",
    siteUrl: "https://platform.frimodel.com", apiUrl: "https://api.frimodel.com/v1", kind: "newapi", scanStatus: "live", scanComplete: true,
    catalog: { groups: [{ id: group, label: group, models: [], details: { source: "key-groups", description, supportedResolutions: ["1K"], exclusiveResolutions: true } }] },
    state: { sourceId: "fri-source", fingerprint: "fri-fingerprint", version: 1, revision: 1, visibility: "visible", history: [] },
    createdAt: at, updatedAt: at } as SupplierRecord);
  mocks.models = ids.map(id => cachedModel(id, group));
  const connection = await mocks.repository.saveConnection({ id: "fri-connection", name: "Original name", provider: "openai", encryptedSecret: "unchanged-key-ciphertext",
    config: { baseUrl: supplier.apiUrl, supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, customGroup: true, usage: "canvas",
      accountKeyGroup: group, modelGroup: group, defaultModel: oldIds[0], scannedModelIds: ids, modelScanStatus: "live", modelScanComplete: true,
      modelCatalogModels: mocks.models as never, userParameters: { size: "2497x3313", quality: "max" } }, createdAt: at, updatedAt: at } as ProviderConnectionRecord);
  mocks.upstream.mockImplementation(async () => Response.json({ data: ids.map(id => ({ id })) }));
  return { connection, read: (query: string) => GET(new Request(`http://localhost/api/providers/${connection.id}/models${query}`), { params: Promise.resolve({ id: connection.id }) }) };
}

beforeEach(() => { mocks.repository = new MemoryRepository(); mocks.upstream.mockReset(); });

describe("Fri exact 4K variants override the old group label", () => {
  it.each(["codex_image", "gpt_image_web"].flatMap(group => ["?cached=1", "?cached=1&readonly=1", "?refresh=1"].map(query => [group, query])))
    ("projects %s %s with 4K controls while retaining the older exact 1K models", async (group, query) => {
      const { connection, read } = await setup(group!);
      const before = structuredClone(connection);
      const response = await read(query!);
      expect(response.status, response.status === 200 ? undefined : await response.clone().text()).toBe(200);
      const rows = await response.json() as ModelDescriptor[];
      for (const id of newIds) {
        const model = rows.find(row => row.id === id)!;
        expect(model.metadata).toMatchObject({ imageSupportedResolutions: ["4K"], imageUserSizePresetTiers: ["4K"],
          imageResolutionTierSource: "official-full-model-id", supplierGroupDescription: description, imageUserSizePresetSource: "user-request" });
        expect(model.parameters?.find(p => p.key === "size")?.options?.map(o => o.value)).toContain("3840x2160");
        expect(model.parameters?.find(p => p.key === "size")).toMatchObject({ control: "dimensions", allowCustomValue: true });
        expect(model.parameters?.find(p => p.key === "size")?.max).toBeUndefined();
        expect(model.parameters?.find(p => p.key === "quality")?.default).toBe(id.includes("2.5") ? "max" : "high");
        expect(model.operations).toContain("image.edit");
        expect(model.pricing).toEqual(cachedModel(id, group!).pricing);
        expect(normalizedParametersForModel("image-generation", "openai", model, before.config.userParameters as Record<string, unknown>))
          .toMatchObject(before.config.userParameters as Record<string, unknown>);
        expect(applyUserImageSizePresets(supplierImageMenuContract(connection, model)).parameters).toEqual(model.parameters);
      }
      for (const id of oldIds) {
        const model = rows.find(row => row.id === id)!;
        expect(model.metadata).toMatchObject({ imageFixedResolution: "1K", imageUserSizePresetTiers: ["1K"] });
        expect(model.parameters?.find(p => p.key === "size")?.options?.some(o => o.label.startsWith("4K ·"))).toBe(false);
      }
      const saved = (await mocks.repository.getConnection(connection.id))!;
      expect(saved.encryptedSecret).toBe(before.encryptedSecret);
      expect(saved.config.userParameters).toEqual(before.config.userParameters);
      expect(saved.config.defaultModel).toBe(before.config.defaultModel);
      if (query !== "?refresh=1") { expect(saved).toEqual(before); expect(mocks.upstream).not.toHaveBeenCalled(); }
    });

  it.each(newIds)("retains %s's full ID, 4K dimensions, quality and original image bytes in the mocked edit request", async id => {
    const { connection } = await setup("codex_image");
    const model = applyUserImageSizePresets(supplierImageMenuContract(connection, cachedModel(id, "codex_image")));
    const fetcher = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => Response.json({ data: [{ b64_json: "aW1hZ2U=" }] }));
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: connection.id, provider: "openai", apiKey: "fixture-key",
      baseUrl: String(connection.config.baseUrl), settings: { ...connection.config, modelCatalogModels: [model] } }]), { fetch: fetcher });
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2]);
    const quality = id.includes("2.5") ? "max" : "high";
    await adapter.submit({ connectionId: connection.id, model: id, operation: "image.edit", prompt: "offline fixture", idempotencyKey: "offline-fixture",
      parameters: { size: "3840x2160", quality, output_format: "png" }, assets: [{ id: "reference", kind: "image", role: "reference", mimeType: "image/png", data: bytes }] });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://api.frimodel.com/v1/images/edits");
    const body = fetcher.mock.calls[0]![1]!.body as FormData;
    expect(body.get("model")).toBe(id); expect(body.get("size")).toBe("3840x2160"); expect(body.get("quality")).toBe(quality);
    const image = body.get("image") ?? body.get("image[]");
    expect(new Uint8Array(await (image as Blob).arrayBuffer())).toEqual(bytes);
  });

  it("does not transfer the exact group exception or erase a current Key denial", () => {
    const model = cachedModel(newIds[0]!, "codex_image");
    for (const config of [{ baseUrl: "https://other.example/v1", accountKeyGroup: "codex_image" },
      { baseUrl: "https://api.frimodel.com/v1", accountKeyGroup: "other" },
      { baseUrl: "https://api.frimodel.com/v1", accountKeyGroup: "codex_image", manualProtocol: true }])
      expect(supplierImageMenuContract({ provider: "openai", config }, model).metadata?.imageResolutionTierSource).not.toBe("official-full-model-id");
    const denied = supplierImageMenuContract({ provider: "openai", config: { baseUrl: "https://api.frimodel.com/v1", accountKeyGroup: "codex_image" } },
      { ...model, metadata: { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "current Key denied" } });
    expect(denied.metadata).toMatchObject({ canvasRunnable: false, canvasUnavailableReason: "current Key denied" });
  });
});
