import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import { ProviderHttpError, type ModelDescriptor } from "@super-canvas/providers";
const mocks = vi.hoisted(() => ({
  repository: undefined as unknown as MemoryRepository,
  fetch: vi.fn(),
  unexpectedFetch: vi.fn(),
  prices: vi.fn(),
  interfaces: vi.fn(),
}));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("../../../lib/master-key", () => ({ requireServerMasterKey: () => "unit-test-key" }));
vi.mock("@super-canvas/providers", async (importOriginal) => ({ ...await importOriginal<typeof import("@super-canvas/providers")>(), fetchProviderJson: mocks.fetch, providerFetch: mocks.unexpectedFetch, decryptSecret: () => "unit-test-token" }));
// This suite checks catalog authentication and declared manual contracts.
// Price and interface-document reads have their own suites;
// replacing fetchProviderJson alone leaves those independent network paths live.
vi.mock("../../../lib/supplier-model-pricing", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../lib/supplier-model-pricing")>(),
  enrichSupplierModelPrices: mocks.prices,
}));
vi.mock("../../../lib/supplier-interface-discovery", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../lib/supplier-interface-discovery")>(),
  discoverSupplierModelInterfaces: mocks.interfaces,
}));
import { GET } from "./[id]/models/route";
beforeEach(async () => {
  mocks.repository = new MemoryRepository(); mocks.fetch.mockReset();
  mocks.unexpectedFetch.mockReset().mockRejectedValue(new Error("Unexpected external read in manual model contract test"));
  mocks.prices.mockReset().mockImplementation(async (_connection: unknown, models: readonly ModelDescriptor[]) => [...models]);
  mocks.interfaces.mockReset().mockImplementation(async (_connection: unknown, models: readonly ModelDescriptor[]) => ({ models: [...models], bindings: {} }));
  await mocks.repository.saveConnection({ id: "manual", provider: "openai", name: "Manual", encryptedSecret: "test-encrypted", config: { customGroup: true, modelGroup: "Manual", baseUrl: "https://example.com/v1", usage: "canvas", manualModels: [{ id: "custom-model", capability: "image", protocol: "openai-images" }] } });
});
afterEach(() => expect(mocks.unexpectedFetch).not.toHaveBeenCalled());
const read = () => GET(new Request("http://localhost/api/providers/manual/models?refresh=1"), { params: Promise.resolve({ id: "manual" }) });
describe("manual model scan behavior", () => {
  it("returns only image/video models from a mixed authenticated inventory while retaining raw members and unknown history", async () => {
    mocks.fetch.mockResolvedValue({ data: [{ id: "custom-model" }, { id: "claude-sonnet-4-6" }, { id: "suno-v4" }] });
    const response = await read();
    expect(response.status).toBe(200);
    const models = await response.json() as ModelDescriptor[];
    expect(models.map(model => model.id)).toEqual(["custom-model"]);
    expect(models[0]?.operations).toEqual(["image.generate", "image.edit"]);
    const saved = await mocks.repository.getConnection("manual");
    expect(saved?.config.scannedModelIds).toEqual(["custom-model", "claude-sonnet-4-6", "suno-v4"]);
    expect((saved?.config.modelCatalogModels as ModelDescriptor[]).map(model => model.id)).toEqual(["custom-model", "claude-sonnet-4-6"]);
    expect((saved?.config.modelCatalogModels as ModelDescriptor[])[1]).toMatchObject({ operations: [], metadata: { canvasRunnable: false } });
  });
  it("never falls back to manual models after an explicit 401", async () => {
    mocks.fetch.mockRejectedValue(new ProviderHttpError("unauthorized", { kind: "authentication", phase: "connect", retryable: false, submissionMayHaveOccurred: false, status: 401 }));
    const response = await read();
    expect(response.status).toBe(401);
    expect(response.headers.get("X-Model-Scan-Status")).toBe("unauthorized");
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect((await mocks.repository.getConnection("manual"))?.config.modelScanStatus).toBe("unauthorized");
    mocks.fetch.mockRejectedValue(new ProviderHttpError("not found", { kind: "invalid_request", phase: "connect", retryable: false, submissionMayHaveOccurred: false, status: 404 }));
    expect((await read()).status).toBe(502);
    expect((await mocks.repository.getConnection("manual"))?.config.modelScanStatus).toBe("unauthorized");
  });
  it("keeps independent manual records when a catalog endpoint is missing", async () => {
    mocks.fetch.mockRejectedValue(new ProviderHttpError("not found", { kind: "invalid_request", phase: "connect", retryable: false, submissionMayHaveOccurred: false, status: 404 }));
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Status")).toBe("stale");
    expect(await response.json()).toMatchObject([{ id: "custom-model", metadata: { source: "manual" } }]);
    expect((await mocks.repository.getConnection("manual"))?.config.manualModels).toHaveLength(1);
  });
  it("uses a declared manual protocol for an authenticated unknown model ID", async () => {
    mocks.fetch.mockResolvedValue({ data: [{ id: "custom-model" }] });
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Status")).toBe("live");
    expect(await response.json()).toMatchObject([{ id: "custom-model", operations: ["image.generate", "image.edit"], metadata: { protocol: "openai-images" } }]);
    expect((await mocks.repository.getConnection("manual"))?.config.scannedModelIds).toEqual(["custom-model"]);
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      mocks.unexpectedFetch,
      "https://example.com/v1/models",
      expect.objectContaining({ method: "GET", headers: { authorization: "Bearer unit-test-token" } }),
      expect.objectContaining({ phase: "connect" }),
    );
    expect(mocks.prices).toHaveBeenCalledOnce();
    expect(mocks.interfaces).toHaveBeenCalledOnce();
    expect(mocks.prices.mock.calls[0]?.[1]).toMatchObject([{ id: "custom-model", outputKinds: ["image"], metadata: { source: "manual" } }]);
    expect(mocks.interfaces.mock.calls[0]?.[1]).toMatchObject([{ id: "custom-model", outputKinds: ["image"], metadata: { source: "manual" } }]);
  });
});
