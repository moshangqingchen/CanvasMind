import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MemoryRepository } from "@super-canvas/db";
import type { ModelDescriptor, NormalizedRequest } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, projectGenericEndpoint: false,
  transport: vi.fn(), documents: vi.fn(), unexpectedNetwork: vi.fn(), lookup: vi.fn(async () => [{ address: "203.0.113.10", family: 4 }]) }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("@super-canvas/db", async original => ({ ...await original<typeof import("@super-canvas/db")>(), getRepository: () => mocks.repository }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("../../../lib/master-key", () => ({ requireServerMasterKey: () => "miaowu-inventory-test-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(), providerFetch: mocks.transport }));
vi.mock("../../../lib/supplier-interface-documents", () => ({ readSupplierInterfaceDocuments: mocks.documents }));
// This regression exercises the real inventory service, Miaowu scanner, public
// media parser and protocol binder. Other suppliers' price discovery is outside
// that boundary; the actual Miaowu parser has already produced these quotes.
vi.mock("../../../lib/supplier-model-pricing", async original => ({ ...await original<typeof import("../../../lib/supplier-model-pricing")>(),
  enrichSupplierModelPrices: async (_connection: unknown, models: readonly ModelDescriptor[]) => models.map(model => mocks.projectGenericEndpoint
    ? { ...model, metadata: { ...model.metadata, endpointTypes: ["openai"], supplierCatalogEndpointTypes: ["openai"] } } : model) }));
import { createDefaultProviderRegistry, encryptSecret, StaticConnectionResolver } from "@super-canvas/providers";
import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { MIAOWU_BASE_URL, MIAOWU_PRESET_ID, MIAOWU_CONNECTOR, MIAOWU_CHAT_VIDEO_OVERRIDE } from "../../../lib/miaowu-presets";

const publicPricing = JSON.parse(readFileSync(new URL("../../../lib/miaowu-catalog-20261008.fixture.json", import.meta.url), "utf8"));
const directories = JSON.parse(readFileSync(new URL("../../../lib/miaowu-server-20261008.fixture.json", import.meta.url), "utf8"));
const nativeVideoIds: string[] = directories.dreamModels.filter((model: { type: string }) => model.type === "video").map((model: { id: string }) => model.id);
const nativeImageIds: string[] = directories.dreamModels.filter((model: { type: string }) => model.type === "image").map((model: { id: string }) => model.id);
const nativeMediaIds = [...nativeVideoIds, ...nativeImageIds];
const key = "miaowu-inventory-test-key";
const connectionId = "miaowu-inventory";
let dreamStatus = 200;
let genericStatus = 200;
const readInventory = (query = "refresh=1") => readProviderModelInventory(
  new Request(`http://localhost/api/providers/${connectionId}/models${query ? `?${query}` : ""}`), { params: Promise.resolve({ id: connectionId }) });

beforeEach(async () => {
  mocks.repository = new MemoryRepository();
  dreamStatus = 200;
  genericStatus = 200;
  mocks.projectGenericEndpoint = false;
  delete (globalThis as Record<string, unknown>).__superCanvasMiaowuCatalog;
  mocks.documents.mockReset().mockResolvedValue([]);
  mocks.unexpectedNetwork.mockReset().mockRejectedValue(new Error("Unexpected real network"));
  vi.stubGlobal("fetch", mocks.unexpectedNetwork);
  mocks.transport.mockReset().mockImplementation(async (url: string | URL | Request, init?: RequestInit) => {
    const request = new URL(String(url));
    expect(request.origin).toBe(MIAOWU_BASE_URL);
    if (request.pathname === "/api/pricing") return Response.json(publicPricing);
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${key}`);
    if (request.pathname === "/v1/models") return Response.json({ data: directories.openaiModels }, { status: genericStatus });
    if (request.pathname === "/v1/dream/model_list") return Response.json({ data: directories.dreamModels }, { status: dreamStatus });
    if (request.pathname === "/v1/dream/model_schema") {
      expect([...request.searchParams.keys()]).toEqual(["model"]);
      expect(nativeMediaIds).toContain(request.searchParams.get("model"));
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return Response.json({ error: { message: "This historical schema is not available in the isolated fixture" } }, { status: 404 });
    }
    throw new Error("Unapproved test endpoint");
  });
  await mocks.repository.saveConnection({ id: connectionId, provider: "rest", name: "Miaowu isolated inventory",
    encryptedSecret: encryptSecret(key, "miaowu-inventory-test-master"), config: { preset: MIAOWU_PRESET_ID,
      supplierKey: "miaowu", baseUrl: MIAOWU_BASE_URL, modelGroup: "default", accountKeyGroup: "default",
      supplierSourceId: "isolated-source", defaultModel: "sora-2", usage: "canvas" } });
});
afterEach(() => {
  try { expect(mocks.unexpectedNetwork).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); delete (globalThis as Record<string, unknown>).__superCanvasMiaowuCatalog; }
});

describe("Miaowu authenticated union through the shared inventory entry", () => {
  it("keeps the canvas media view identical through fresh, saved and readonly reads without granting unclassified Key IDs media permissions", async () => {
    const pricedIds = ["niji7", "mjv8.2", "future-opaque-model"];
    const unknownIds = [...pricedIds, "future-key-only-model"];
    const knownId = "dreamina-seedance-2.0-fast";
    const before = (await mocks.repository.getConnection(connectionId))!;
    const config = { ...before.config }; delete config.supplierSourceId;
    mocks.repository = new MemoryRepository();
    await mocks.repository.saveConnection({ ...before, config });
    mocks.transport.mockImplementation(async (url: string | URL | Request) => {
      const pathname = new URL(String(url)).pathname;
      if (pathname === "/api/pricing") return Response.json({ group_ratio: { default: 1 }, data: pricedIds.map(model_name => ({
        model_name, quota_type: 1, model_price: 0.028571428571428574, enable_groups: ["default"], supported_endpoint_types: ["openai"],
      })) });
      if (pathname === "/v1/models") return Response.json({ data: [...unknownIds, knownId].map(id => ({ id })) });
      if (pathname === "/v1/dream/model_list") return Response.json({ data: [] });
      throw new Error(`Unapproved endpoint ${pathname}`);
    });
    const freshResponse = await readInventory();
    expect(freshResponse.status).toBe(200);
    const fresh: ModelDescriptor[] = await freshResponse.json();
    expect(fresh.map(model => model.id)).toEqual([knownId]);
    expect(fresh.find(model => model.id === knownId)?.outputKinds).toEqual(["video"]);
    for (const id of unknownIds) expect(fresh.find(model => model.id === id)).toBeUndefined();
    const saved = (await mocks.repository.getConnection(connectionId))!;
    const savedModels = saved.config.modelCatalogModels as unknown as ModelDescriptor[];
    expect(savedModels.map(model => model.id).sort()).toEqual([knownId, ...unknownIds].sort());
    expect(savedModels.find(model => model.id === knownId)).toEqual(fresh[0]);
    for (const id of unknownIds) expect(savedModels.find(model => model.id === id)).toMatchObject({ operations: [], metadata: { canvasRunnable: false } });
    expect([...(saved.config.scannedModelIds as string[])].sort()).toEqual([knownId, ...unknownIds].sort());
    // Saved supplier pricing contributes its generic endpoint only on this read,
    // reproducing the installed fresh -> readonly capability escalation trigger.
    mocks.projectGenericEndpoint = true;
    const scanCalls = mocks.transport.mock.calls.length;
    const projection = (models: ModelDescriptor[]) => models.map(({ id, operations, inputKinds, outputKinds, limits, parameters, pricing, metadata }) =>
      ({ id, operations, inputKinds, outputKinds, limits, parameters, pricing, priceLabel: metadata?.priceLabel }));
    for (let pass = 0; pass < 2; pass++) {
      const response = await readInventory("cached=1&readonly=1");
      expect(response.status).toBe(200);
      expect(projection(await response.json())).toEqual(projection(fresh));
    }
    expect(await mocks.repository.getConnection(connectionId)).toEqual(saved);
    expect(mocks.transport).toHaveBeenCalledTimes(scanCalls);
    const paid = vi.fn<typeof fetch>();
    const registry = createDefaultProviderRegistry(new StaticConnectionResolver([{ id: connectionId, provider: "rest",
      baseUrl: MIAOWU_BASE_URL, apiKey: key, settings: saved.config }]), { fetch: paid });
    const adapter = await registry.forConnection(connectionId);
    for (const id of unknownIds) {
      const request: NormalizedRequest = { idempotencyKey: `reject-${id}`, connectionId, model: id, operation: "video.image-to-video", prompt: "test",
        assets: [{ id: "reference", kind: "image", mimeType: "image/png", url: "https://media.example/source.png" }] };
      expect((await adapter.validate(request)).valid).toBe(false);
      await expect(adapter.submit(request)).rejects.toThrow();
    }
    expect(paid).not.toHaveBeenCalled();
  });

  it("persists a freshly scanned native route without reviving the previous automatic Chat override", async () => {
    const previous = (await mocks.repository.getConnection(connectionId))!;
    const connector = structuredClone(MIAOWU_CONNECTOR);
    connector.modelOverrides = { ...connector.modelOverrides, "seedance-2.0-deal": structuredClone(MIAOWU_CHAT_VIDEO_OVERRIDE) };
    await mocks.repository.saveConnection({ ...previous, config: { ...previous.config,
      connector: connector as never, modelProtocolTemplate: structuredClone(connector) as never } });
    const response = await readInventory();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Complete")).toBe("true");
    const saved = (await mocks.repository.getConnection(connectionId))!;
    for (const key of ["connector", "modelProtocolTemplate"]) {
      const transport = saved.config[key] as unknown as typeof connector;
      expect(transport.modelOverrides?.["seedance-2.0-deal"]).toBeUndefined();
      expect(transport.submit.path).toBe("/v1/videos");
    }
  });

  it("returns newly discovered native models on an ordinary read without persisting the preview", async () => {
    const original = (await mocks.repository.getConnection(connectionId))!;
    // A legacy connection has a prior Key scan but no saved model snapshot.
    // A genuinely unscanned connection intentionally performs a persisted scan.
    const before = await mocks.repository.saveConnection({ ...original, config: { ...original.config,
      modelScanStatus: "live", scannedModelIds: directories.openaiModels.map((model: { id: string }) => model.id),
    } });
    const response = await readInventory("");
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Complete")).toBe("true");
    const models: ModelDescriptor[] = await response.json();
    expect(models).toHaveLength(23);
    expect(models.find(model => model.id === "dola-seedance-2.5")).toMatchObject({
      pricing: { currency: "CNY", unitAmount: .875 }, operations: ["video.generate", "video.image-to-video"],
    });
    expect(models.find(model => model.id === "dola-seedance-2.5")?.metadata?.canvasRunnable).not.toBe(false);
    expect(models.find(model => model.id === "GPT-image-2")).toMatchObject({
      operations: ["image.generate", "image.edit"], pricing: { currency: "CNY", unitAmount: .05 },
    });
    expect(await mocks.repository.getConnection(connectionId)).toEqual(before);
  });

  it("persists the real 23-ID union and connects five exact Chat contracts without borrowing the 18 native prices", async () => {
    const response = await readInventory();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Complete")).toBe("true");
    const models: ModelDescriptor[] = await response.json();
    expect(models).toHaveLength(23);
    expect(models.filter(model => model.pricing)).toHaveLength(18);
    expect(models.find(model => model.id === "dola-seedance-2.5")).toMatchObject({ outputKinds: ["video"],
      pricing: { currency: "CNY", unitAmount: .875 }, metadata: { canvasRunnable: true } });
    expect(models.filter(model => model.metadata?.miaowuVideoContractPending)).toHaveLength(0);
    const chatIds = ["dreamina-seedance-2.0-fast", "dreamina-seedance-2.0-mini", "seedance-2.0-fast-deal", "seedance-2.5-deal", "video-editing"];
    for (const id of chatIds) {
      const model = models.find(model => model.id === id)!;
      expect(model).toMatchObject({ id, parameters: [], outputKinds: ["video"], metadata: { canvasRunnable: true, protocol: "openai-chat", generationVerified: false } });
      expect(model.pricing).toBeUndefined();
    }
    const saved = (await mocks.repository.getConnection(connectionId))!;
    expect(saved.config).toMatchObject({ modelScanComplete: true, modelScanAttemptStatus: "live", modelScanError: null });
    expect(saved.config.scannedModelIds).toHaveLength(23);
    expect(saved.config.modelCatalogModels).toEqual(models);
    expect(saved.config.modelScanLastSuccessAt).toBe(response.headers.get("X-Model-Scan-Last-Success-At"));
    const scanCalls = mocks.transport.mock.calls.map(([url, init]) => ({ url: new URL(String(url)), init }));
    expect(scanCalls.filter(call => call.url.pathname !== "/v1/dream/model_schema").map(call => call.url.pathname).sort()).toEqual([
      "/api/pricing", "/v1/dream/model_list", "/v1/models",
    ]);
    const schemaCalls = scanCalls.filter(call => call.url.pathname === "/v1/dream/model_schema");
    expect(schemaCalls.map(call => call.url.searchParams.get("model")).sort()).toEqual([...nativeMediaIds].sort());
    expect(schemaCalls.every(call => call.init?.method === "GET")).toBe(true);
    expect(Object.keys(saved.config.miaowuVideoSchemas as object).sort()).toEqual([...nativeVideoIds].sort());
    expect(Object.keys(saved.config.miaowuImageSchemas as object).sort()).toEqual([...nativeImageIds].sort());
    const submit = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      return Response.json({ choices: [{ message: { content: `[Video](https://media.example/${body.model}.mp4)` } }] });
    });
    const registry = createDefaultProviderRegistry(new StaticConnectionResolver([{ id: connectionId, provider: "rest", baseUrl: MIAOWU_BASE_URL,
      apiKey: key, settings: saved.config }]), { fetch: submit });
    const adapter = await registry.forConnection(connectionId);
    for (const id of chatIds) {
      const input: NormalizedRequest = { connectionId, model: id, operation: "video.generate", prompt: "Ocean", idempotencyKey: `scanned-${id}`,
        parameters: {}, assets: id === "video-editing"
          ? [{ id: "source", kind: "video", mimeType: "video/mp4", url: "https://media.example/source.mp4" }] : [] };
      const unsupported = { ...input, parameters: { duration: 8, resolution: "4K" } };
      expect((await adapter.validate(unsupported)).valid).toBe(false);
      await expect(adapter.submit(unsupported)).rejects.toThrow();
      expect((await adapter.validate(input)).valid).toBe(true);
      const task = await adapter.submit(input);
      expect(await adapter.extractOutputs(task.result)).toEqual([{ kind: "video", url: `https://media.example/${id}.mp4` }]);
      const [url, init] = submit.mock.calls.at(-1)!;
      expect(String(url)).toBe(`${MIAOWU_BASE_URL}/v1/chat/completions`);
      expect(JSON.parse(String(init?.body))).toEqual({ model: id, stream: false, messages: [{ role: "user",
        content: id === "video-editing" ? "Ocean\n参考视频 1: https://media.example/source.mp4" : "Ocean" }] });
    }
    expect(submit).toHaveBeenCalledTimes(chatIds.length);
    expect(mocks.transport).toHaveBeenCalledTimes(scanCalls.length);
  });

  it.each([404, 401, 403])("preserves this attempt's generic 15 and partial status when Dream returns HTTP %s", async status => {
    dreamStatus = status;
    const response = await readInventory();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Status")).toBe("live");
    expect(response.headers.get("X-Model-Scan-Complete")).toBe("false");
    expect(response.headers.get("X-Model-Scan-Error-Code")).toBe("incomplete_directory");
    expect(response.headers.get("X-Model-Scan-Http-Status")).toBe(String(status));
    expect(response.headers.get("X-Model-Scan-Last-Success-At")).toBeNull();
    const models: ModelDescriptor[] = await response.json();
    expect(models).toHaveLength(15);
    expect(models.map(model => model.id).sort()).toEqual(directories.openaiModels.map((model: { id: string }) => model.id).sort());
    expect(models.filter(model => model.pricing)).toHaveLength(10);
    expect(models.some(model => model.id === "dola-seedance-2.5")).toBe(false);
    const saved = (await mocks.repository.getConnection(connectionId))!;
    expect(saved.config).toMatchObject({ modelScanStatus: "live", modelScanAttemptStatus: "failed", modelScanComplete: false,
      modelScanErrorCode: "incomplete_directory", modelScanHttpStatus: status, modelScanLastSuccessAt: null });
    expect(saved.config.modelScanError).toBeTruthy();
    expect(saved.config.modelCatalogModels).toEqual(models);
    expect(saved.config.scannedModelIds).toHaveLength(15);
    expect(mocks.documents).not.toHaveBeenCalled();
  });

  it.each([404, 401])("retains or revokes only Dream-scoped history and keeps cached partial state after HTTP %s", async status => {
    const first = await readInventory();
    expect(first.headers.get("X-Model-Scan-Complete")).toBe("true");
    const lastSuccess = first.headers.get("X-Model-Scan-Last-Success-At");
    dreamStatus = status;
    const response = await readInventory();
    const models: ModelDescriptor[] = await response.json();
    const expectedCount = status === 404 ? 23 : 15;
    expect(models).toHaveLength(expectedCount);
    expect(response.headers.get("X-Model-Scan-Complete")).toBe("false");
    expect(response.headers.get("X-Model-Scan-Last-Success-At")).toBe(lastSuccess);
    const saved = (await mocks.repository.getConnection(connectionId))!;
    expect(saved.config).toMatchObject({ modelScanStatus: "live", modelScanAttemptStatus: "failed", modelScanComplete: false,
      modelScanLastSuccessAt: lastSuccess, modelScanErrorCode: "incomplete_directory" });
    expect(saved.config.scannedModelIds).toHaveLength(expectedCount);
    expect(saved.config.modelCatalogModels).toEqual(models);
    if (status === 404) expect(models.find(model => model.id === "dola-seedance-2.5")?.metadata).toMatchObject({ mediaDirectoryStale: true });
    else expect(models.some(model => model.id === "dola-seedance-2.5")).toBe(false);
    expect(saved.config.modelRemovedModels).toEqual([]);
    const calls = mocks.transport.mock.calls.length;
    for (const query of ["cached=1", ""]) {
      const cached = await readInventory(query);
      expect(cached.headers.get("X-Model-Scan-Complete")).toBe("false");
      expect(cached.headers.get("X-Model-Scan-Last-Success-At")).toBe(lastSuccess);
      const cachedModels: ModelDescriptor[] = await cached.json();
      expect(cachedModels.map(model => model.id)).toEqual(models.map(model => model.id));
    }
    expect(mocks.transport).toHaveBeenCalledTimes(calls);
  });

  it("keeps a generic-directory authentication failure closed even though public quotes are available", async () => {
    genericStatus = 401;
    const response = await readInventory();
    expect(response.status).toBe(401);
    expect(response.headers.get("X-Model-Scan-Complete")).toBe("false");
    expect(response.headers.get("X-Model-Scan-Status")).toBe("unauthorized");
    expect(mocks.transport.mock.calls.some(([url]) => String(url).includes("/v1/dream/"))).toBe(false);
    const saved = (await mocks.repository.getConnection(connectionId))!;
    expect(saved.config.modelScanStatus).toBe("unauthorized");
    expect(saved.config.modelCatalogModels).toBeUndefined();
  });
});
