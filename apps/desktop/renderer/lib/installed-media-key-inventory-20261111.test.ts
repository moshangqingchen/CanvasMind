import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, transport: vi.fn(), ambient: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));
vi.mock("./server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "installed-inventory-fixture-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(),
  assertSafeProviderEndpoint: async () => undefined, providerFetch: mocks.transport }));
vi.mock("@super-canvas/runtime", async original => ({ ...await original<typeof import("@super-canvas/runtime")>(), getRunService: mocks.ambient }));
vi.mock("./supplier-model-pricing", () => ({ enrichSupplierModelPrices: async (_connection: unknown, models: readonly ModelDescriptor[]) => [...models] }));
vi.mock("./supplier-verification", () => ({ enrichVerifiedSupplierModels: async (_id: string, models: readonly ModelDescriptor[]) => [...models] }));
vi.mock("./supplier-interface-documents", () => ({ readSupplierInterfaceDocuments: async () => [] }));
vi.mock("./catalog-source-plan", async original => {
  const actual = await original<typeof import("./catalog-source-plan")>();
  return { ...actual, catalogSourcePlan(connection: ProviderConnectionRecord, supplier?: SupplierRecord) {
    const scopes = actual.catalogConnectionScopes(connection, supplier);
    return [actual.catalogReadItem("key-models", `${String(connection.config.baseUrl)}/models`, "key-membership", scopes.key, scopes.apply, true)];
  } };
});
vi.mock("./catalog-read-task", async original => ({ ...await original<typeof import("./catalog-read-task")>(), discoverCatalogModelTasks: () => [] }));

import { AutoInterfaceAdapter, GenericRestAdapter, OpenAIImageAdapter, StaticConnectionResolver, encryptSecret, modelGenerationMediaKinds, scanProviderModelCatalog, type NormalizedRequest, type ProviderAdapter } from "@super-canvas/providers";
import { createCatalogPipelineService } from "./catalog-pipeline-service";
import { readProviderModelInventory } from "./provider-model-inventory";
import { filterPickerModels } from "./model-picker";
import { collectGenericKeyInventory } from "./provider-inventory-collector";
import { savedModelAvailabilityError } from "./model-availability";
import { withCatalogRepository } from "./catalog-repository-scope";
import { MIKOTO_IMAGE_1K_GROUP, MIKOTO_IMAGE_HIGH_GROUP, mikotoConnectorForGroup } from "./mikoto-presets";
import { applySupplierImageConstraints } from "@super-canvas/providers/supplier-image-constraints";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { collectCatalogDedicatedContracts } from "./catalog-dedicated-contracts";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { retainMiaowuLegacyDreamChatPrice } from "./miaowu-current-chat-contract";

type Sample = { supplierKey: string; baseUrl: string; groupId?: string | null; group: string; sampledAt: string; ids: string[]; missing: string[]; rows?: Record<string, unknown>[] };
const samples = JSON.parse(readFileSync(new URL("./fixtures/installed-media-key-inventory-20261111.json", import.meta.url), "utf8").replace(/^\uFEFF/u, "")) as Sample[];
const at = "2026-11-11T10:00:00.000Z";
beforeEach(() => {
  mocks.repository = new MemoryRepository();mocks.transport.mockReset();mocks.ambient.mockReset().mockImplementation(() => { throw Error("Unexpected ambient access or generation"); });
  vi.stubGlobal("fetch", mocks.ambient);
});

describe("Miaowu exact fast-deal installed139 historical automatic schema", () => {
  const id = "seedance-2.0-fast-deal";
  const actual = JSON.parse(readFileSync(new URL("./fixtures/miaowu-fast-deal-installed-139.json", import.meta.url), "utf8")) as {
    connection: ProviderConnectionRecord; supplier: SupplierRecord; credentialsOmitted: boolean };
  it.each([["139", "manual", "historical"], ["139", "daily", "historical"], ["140", "manual", "historical"], ["140", "daily", "historical"], ["140", "manual", "current"]])("%s %s %s refreshes actual config, persists/caches Chat and quotes only current prices", async (version, mode, tariff) => {
    const currentPrice = tariff === "current";
    const actual = JSON.parse(readFileSync(new URL(`./fixtures/miaowu-fast-deal-installed-${version}.json`, import.meta.url), "utf8")) as {
      connection: ProviderConnectionRecord; supplier: SupplierRecord; credentialsOmitted: boolean };
    expect(actual.credentialsOmitted).toBe(true);
    const original = structuredClone(actual.connection), connectionId = original.id;
    expect(models(original).find(model => model.id === id)?.metadata?.parameterSource).toBe(version === "139" ? "dream.video_schema" : "supplier-documented-contract");
    if (currentPrice) {
      // Synthetic current-price variant of the actual saved contract: its
      // explicit official Chat tariff must survive a later schema refresh.
      // This is not a claim that the current supplier has published that price.
      const priced = (model: ModelDescriptor): ModelDescriptor => model.id !== id ? model : { ...model,
        pricing: { kind: "per-request", currency: "CNY", billingUnit: "request", unitAmount: 1.4,
          sourceUrl: "https://api.miaowuai.store/api/pricing", checkedAt: at, confidence: "exact" },
        metadata: { ...model.metadata, priceStatus: "published", priceLabel: "¥1.4/次", pricingSource: "api/pricing", pricingCheckedAt: at } };
      original.config.modelCatalogModels = models(original).map(priced) as never;
      const connector = original.config.connector as unknown as import("@super-canvas/providers").RestConnectorConfig;
      connector.models = connector.models?.map(priced);
    }
    await mocks.repository.saveSupplier(actual.supplier);
    await mocks.repository.saveConnection({ ...original, encryptedSecret: encryptSecret("fixture-only-key", "installed-inventory-fixture-master") });
    const oldParameters = { duration: 12, resolution: "480p", aspect_ratio: "16:9" };
    const originalCanvas = await mocks.repository.saveCanvas({ id: "original-user-canvas", title: "Existing user canvas", graph: { schemaVersion: 1,
      nodes: [{ id: "user-node", data: { nodeType: "video-generation", connectionId, model: id, parameters: oldParameters } }], edges: [], viewport: { x: 0, y: 0, zoom: 1 } } });
    const sample = samples.find(sample => sample.supplierKey === "miaowu")!;
    mocks.transport.mockImplementation(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input));expect(init?.method ?? "GET").toBe("GET");
      if (url.pathname === "/models") return Response.json({ error: "site root" }, { status: 404 });
      if (url.pathname === "/v1/models") return Response.json({ data: sample.rows });
      if (url.pathname === "/v1/dream/model_list") return Response.json({ data: [] });
      if (url.pathname === "/api/pricing") return Response.json({ group_ratio: { default: 1 }, data: sample.ids.map(model_name =>
        ({ model_name, enable_groups: ["default"], supported_endpoint_types: ["openai"], ...(currentPrice && model_name === id ? { quota_type: 1, model_price: .2 } : {}) })) });
      throw Error(`Unexpected fixture read ${url.pathname}`);
    });
    const read = (query: string) => withCatalogRepository(mocks.repository, () => readProviderModelInventory(new Request(`http://localhost/api/providers/${connectionId}/models${query}`),
      { params: Promise.resolve({ id: connectionId }) }));
    if (mode === "daily") {
      // The actual fixture has just completed a manual scan. Exercise its next
      // eligible daily run after the existing 24-hour scheduling guard.
      const now = Date.now() + 25 * 60 * 60_000;
      const service = createCatalogPipelineService({ environment: {}, repository: mocks.repository, sessionStartedAt: now - 60_000,
        clock: { now: () => Date.now() + 25 * 60 * 60_000, setTimeout: (fn, delay) => setTimeout(fn, delay), clearTimeout: timer => clearTimeout(timer as ReturnType<typeof setTimeout>) },
        readers: async () => ({ apiKey: "fixture-only-key", fetchFor: () => mocks.transport }), random: () => .5 });
      try { const result = await service.run(connectionId, { observationCycleId: "miaowu-fast-deal", revision: "140-fixture" });expect(result.published, JSON.stringify(result)).toBeGreaterThan(0); }
      finally { service.close(); }
    }
    const refreshed = await read(mode === "manual" ? "?refresh=1" : "?cached=1&readonly=1");expect(refreshed.status).toBe(200);
    const saved = (await mocks.repository.getConnection(connectionId))!, model = models(saved).find(model => model.id === id)!;
    expect(model.metadata).toMatchObject({ canvasRunnable: true, protocol: "openai-chat", endpointPath: "/v1/chat/completions",
      parameterSource: "supplier-documented-contract", videoSchemaStale: true });
    expect(model.parameters).toEqual([]);expect(savedModelAvailabilityError(saved.config, id)).toBeNull();
    expect(model.metadata?.catalogContractStatus).not.toBe("pending");
    if (!currentPrice) { expect(model.metadata?.priceStatus).toBe("partial");expect(model.metadata?.priceLabel).toContain("（上次价格）"); }
    for (const savedModel of [model, ...(saved.config.connector as unknown as import("@super-canvas/providers").RestConnectorConfig).models!.filter(row => row.id === id)]) {
      if (currentPrice) {
        expect(selectModelQuote(savedModel, {}), JSON.stringify({ pricing: savedModel.pricing, priceStatus: savedModel.metadata?.priceStatus, priceLabel: savedModel.metadata?.priceLabel })).toMatchObject({ historical: false, amount: 1.4 });
        expect(savedModel.pricing?.sourceUrl).toBe("https://api.miaowuai.store/api/pricing");
      } else {
        expect(selectModelQuote(savedModel, {})).toMatchObject({ historical: true });expect(selectModelQuote(savedModel, {}).amount).toBeUndefined();
        expect(savedModel.pricing?.sourceUrl).toContain("/v1/dream/model_schema");expect(savedModel.pricing?.checkedAt).toBe("2026-10-28T09:01:23.593Z");
      }
      expect(savedModel.metadata?.catalogContractStatus).not.toBe("pending");
    }
    expect(saved.config.defaultModel).toBe(original.config.defaultModel);
    expect(await mocks.repository.getCanvas(originalCanvas.id)).toEqual(originalCanvas);
    const calls = mocks.transport.mock.calls.length, cached = await read("?cached=1&readonly=1");expect(cached.status).toBe(200);
    const cachedModel = (await cached.json() as ModelDescriptor[]).find(model => model.id === id)!;
    expect(cachedModel.parameters).toEqual(model.parameters);expect(cachedModel.pricing).toEqual(JSON.parse(JSON.stringify(model.pricing)));
    expect(cachedModel.metadata).toMatchObject({ canvasRunnable: true, parameterSource: "supplier-documented-contract", protocol: "openai-chat", ...(!currentPrice ? { priceStatus: "partial" } : {}) });
    expect(cachedModel.metadata?.catalogContractStatus).not.toBe("pending");expect(mocks.transport).toHaveBeenCalledTimes(calls);
    expect(selectModelQuote(cachedModel, {})).toMatchObject({ historical: !currentPrice });
    if (currentPrice) expect(selectModelQuote(cachedModel, {}).amount).toBe(1.4);else expect(selectModelQuote(cachedModel, {}).amount).toBeUndefined();
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "https://media.example/original.mp4" } }] }));
    const resolver = new StaticConnectionResolver([{ id: connectionId, provider: "rest", baseUrl: "https://api.miaowuai.store", apiKey: "offline", settings: saved.config }]);
    const adapter = new AutoInterfaceAdapter(resolver, new GenericRestAdapter(resolver, { fetch: fetcher }), { fetch: fetcher });
    const direct = new GenericRestAdapter(resolver, { fetch: fetcher });
    const request: NormalizedRequest = { connectionId, model: id, operation: "video.generate", prompt: "offline exact Chat", idempotencyKey: "offline",
      parameters: oldParameters }, before = structuredClone(request);
    const validation = await adapter.validate(request);expect(validation.valid).toBe(false);
    expect(validation.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: "parameters.duration" }), expect.objectContaining({ path: "parameters.resolution" })]));
    expect(validation.issues.some(issue => issue.message.includes("已保留原参数"))).toBe(true);expect(request).toEqual(before);
    expect((await direct.validate(request)).valid).toBe(false);await expect(direct.submit(request)).rejects.toThrow("已保留原参数");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(adapter.submit(request)).rejects.toThrow("已保留原参数");expect(fetcher).not.toHaveBeenCalled();
    expect((await adapter.submit({ ...request, parameters: {} })).status).toBe("succeeded");
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://api.miaowuai.store/v1/chat/completions");
    const body = JSON.parse(String(fetcher.mock.calls[0]![1]?.body));expect(body).toMatchObject({ model: id });
    expect(body).not.toHaveProperty("duration");expect(body).not.toHaveProperty("resolution");expect(body).not.toHaveProperty("seconds");
    expect(request).toEqual(before);
  });
  it("does not demote a newly documented Chat tariff or a live Dream/manual/paid price", () => {
    const actual = JSON.parse(readFileSync(new URL("./fixtures/miaowu-fast-deal-installed-140.json", import.meta.url), "utf8")) as { connection: ProviderConnectionRecord };
    const old = models(actual.connection).find(model => model.id === id)!;
    const current: ModelDescriptor = { ...old, pricing: { kind: "per-request", currency: "CNY", unitAmount: 2,
      sourceUrl: "https://api.miaowuai.store/api/pricing", checkedAt: at, confidence: "exact" }, metadata: { ...old.metadata, priceStatus: "published", priceLabel: "¥2/次" } };
    const quote = selectModelQuote(retainMiaowuLegacyDreamChatPrice(current), {});expect(quote).toMatchObject({ amount: 2, historical: false });
    for (const metadata of [{ source: "manual" }, { protocolEvidence: "paid-test" }, { parameterSource: "dream.video_schema" }]) {
      const protectedModel = { ...old, metadata: { ...old.metadata, ...metadata } };expect(retainMiaowuLegacyDreamChatPrice(protectedModel)).toBe(protectedModel);
    }
  });
  it("requires current same-Key OpenAI evidence and retains live Dream, manual/paid, group/source and actual refusal boundaries", () => {
    const original = structuredClone(actual.connection), model = models(original).find(model => model.id === id)!;
    const options = { identityEpoch: "epoch", observationCycleId: "cycle", membershipModelIds: [id] };
    const member = (connection: ProviderConnectionRecord): CatalogReadObservation => {
      const scopes = catalogConnectionScopes(connection, actual.supplier);
      return { receipt: { spec: catalogReadItem("key-models", "https://api.miaowuai.store/v1/models", "key-membership", scopes.key, scopes.apply, true),
        context: { ...options, runId: "fixture", dispatchSeq: 1 }, status: "succeeded", complete: true, freshness: "live", checkedAt: at },
        facts: { models: [{ id, name: id, operations: ["video.generate", "video.image-to-video"], outputKinds: ["video"], metadata: { endpointTypes: ["openai"] } }] } };
    };
    const result = (connection = original, candidate = model, rows = [member(connection)]) => collectCatalogDedicatedContracts(connection, actual.supplier, [candidate], rows, options);
    expect(result().nativeModels[0]?.metadata?.protocol).toBe("openai-chat");
    for (const change of [{ baseUrl: "https://foreign.invalid" }, { baseUrl: "https://api.miaowuai.store/private" }, { accountKeyGroupId: "14" },
      { manualProtocol: true }, { autoProtocol: false }, { manualModels: [{ id }] }, { autoModelInterfaces: { [id]: { model, connector: {} } } }, { usage: "disabled" }, { modelScanStatus: "unauthorized" }])
      expect(result({ ...original, config: { ...original.config, ...change } }).nativeModels).toEqual([]);
    for (const metadata of [{ source: "manual" }, { protocolEvidence: "paid-test" }, { catalogMembershipVerified: false },
      { canvasUnavailableReason: "HTTP 403 Key权限拒绝" }]) expect(result(original, { ...model, metadata: { ...model.metadata, ...metadata } }).nativeModels).toEqual([]);
    const current = member(original);
    for (const rows of [[], [{ ...current, receipt: { ...current.receipt, freshness: "unread" as const } }],
      [{ ...current, receipt: { ...current.receipt, context: { ...current.receipt.context, observationCycleId: "previous" } } }],
      [{ ...current, receipt: { ...current.receipt, spec: { ...current.receipt.spec, authScope: { ...current.receipt.spec.authScope, principalRef: "another-key" } } } }],
      [{ ...current, facts: { models: [{ ...current.facts.models[0]!, metadata: { endpointTypes: ["openai-video"] } }] } }]])
      expect(result(original, model, rows).nativeModels).toEqual([]);
    const scope = catalogConnectionScopes(original, actual.supplier), schema: CatalogReadObservation = { receipt: { ...current.receipt,
      spec: catalogReadItem(`schema:${id}`, `https://api.miaowuai.store/v1/dream/model_schema?model=${id}`, "schema", scope.key, { ...scope.apply, modelId: id }) },
      facts: { models: [], sourceFacts: { kind: "miaowu-schema", contract: { minSeconds: 5, maxSeconds: 15, resolutions: ["480p"], ratios: ["16:9"], maxInputImages: 1, maxInputVideos: 0, maxInputAudios: 0 } } } };
    const live = result(original, model, [current, schema]);expect(live.nativeModels).toEqual([]);
    expect(live.models[0]?.metadata?.parameterSource).toBe("dream.video_schema");expect(live.contracts.length).toBeGreaterThan(0);
  });
});
afterEach(() => { expect(mocks.ambient).not.toHaveBeenCalled();vi.unstubAllGlobals(); });

async function fixture(sample: Sample) {
  const supplier = await mocks.repository.saveSupplier({ id: "supplier", name: sample.supplierKey, supplierKey: sample.supplierKey, kind: "sub2api",
    siteUrl: new URL(sample.baseUrl).origin, apiUrl: sample.baseUrl, scanStatus: "live", scanComplete: true, catalog: { groups: [] },
    state: { version: 1, revision: 1, visibility: "visible", sourceId: "current-source", fingerprint: "fixture", history: [] } });
  const old = scanProviderModelCatalog({ data: sample.ids.filter(id => !sample.missing.includes(id)).map(id => ({ id })) }, { baseUrl: sample.baseUrl }).models;
  const connection = await mocks.repository.saveConnection({ id: "key", name: sample.group, provider: "openai",
    encryptedSecret: encryptSecret("fixture-only-key", "installed-inventory-fixture-master"), config: {
      baseUrl: sample.baseUrl, supplierKey: sample.supplierKey, supplierId: supplier.id, supplierSourceId: "current-source", usage: "canvas", customGroup: true,
      ...(sample.groupId ? { accountKeyGroupId: sample.groupId } : {}), accountKeyGroup: sample.group, modelGroup: sample.group,
      modelCatalogModels: old, scannedModelIds: old.map(model => model.id), modelScanStatus: "live", modelScanComplete: true,
      defaultModel: sample.missing[0], savedUserValues: { duration: 12, resolution: "720p" } } });
  mocks.transport.mockImplementation(async (url: unknown, init: RequestInit) => {
    expect(String(url)).toBe(`${sample.baseUrl}/models`);expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer fixture-only-key");
    return Response.json({ data: sample.rows ?? sample.ids.map(id => ({ id })) });
  });
  return { supplier, connection };
}
const models = (connection: ProviderConnectionRecord) => connection.config.modelCatalogModels as unknown as ModelDescriptor[];
function assertMissingRetained(sample: Sample, rows: ModelDescriptor[]) {
  expect(rows.map(model => model.id)).toEqual(expect.arrayContaining(sample.missing));
  const videoMenu = filterPickerModels(rows, "", "video", "all", []).map(model => model.id);
  expect(videoMenu).toEqual(expect.arrayContaining(sample.missing));
  if (sample.supplierKey === "secure" && sample.groupId === "14") expect(rows).toHaveLength(20);
  for (const id of sample.missing) {
    const model = rows.find(model => model.id === id)!;
    expect(model.metadata?.canvasRunnable, JSON.stringify({ id, metadata: model.metadata })).toBe(true);
    if (sample.supplierKey === "miaowu") { expect(model.metadata?.endpointPath).toBe("/v1/chat/completions");expect(model.parameters).toEqual([]); }
    else expect(model.parameters?.length).toBeGreaterThan(0);
    expect(modelGenerationMediaKinds(model)).toEqual(["video"]);
  }
}

describe("installed current-Key inventory regression, not descriptor-only coverage", () => {
  it.each(samples)("preserves $supplierKey/$group through actual collector, pipeline commit, saved API and video picker", async sample => {
    const { connection } = await fixture(sample);
    const service = createCatalogPipelineService({ environment: {}, repository: mocks.repository, sessionStartedAt: Date.now() - 60_000,
      readers: async () => ({ apiKey: "fixture-only-key", fetchFor: () => mocks.transport }), random: () => .5 });
    try {
      expect((await service.run(connection.id, { observationCycleId: "current-key", revision: "139-fixture" })).published).toBeGreaterThan(0);
      const saved = (await mocks.repository.getConnection(connection.id))!;
      assertMissingRetained(sample, models(saved));
      expect(saved.config.scannedModelIds).toEqual(expect.arrayContaining(sample.missing));
      expect(saved.config.defaultModel).toBe(connection.config.defaultModel);expect(saved.config.savedUserValues).toEqual(connection.config.savedUserValues);
      const reloaded = new MemoryRepository();await reloaded.saveSupplier((await mocks.repository.getSupplier("supplier"))!);await reloaded.saveConnection(structuredClone(saved));
      mocks.repository = reloaded;
      const calls = mocks.transport.mock.calls.length;
      const response = await readProviderModelInventory(new Request("http://localhost/api/providers/key/models?cached=1"), { params: Promise.resolve({ id: "key" }) });
      expect(response.status).toBe(200);assertMissingRetained(sample, await response.json() as ModelDescriptor[]);
      expect(mocks.transport).toHaveBeenCalledTimes(calls);
    } finally { service.close(); }
  });

  it.each(samples.filter(sample => sample.supplierKey !== "miaowu"))("preserves $supplierKey/$group through manual refresh, save and cache reload", async sample => {
    const { connection } = await fixture(sample);
    const response = await readProviderModelInventory(new Request("http://localhost/api/providers/key/models?refresh=1"), { params: Promise.resolve({ id: "key" }) });
    expect(response.status).toBe(200);assertMissingRetained(sample, await response.json() as ModelDescriptor[]);
    const saved = (await mocks.repository.getConnection(connection.id))!;assertMissingRetained(sample, models(saved));
    expect(saved.config.defaultModel).toBe(connection.config.defaultModel);expect(saved.config.savedUserValues).toEqual(connection.config.savedUserValues);
    for (const id of sample.missing) expect(savedModelAvailabilityError(saved.config, id)).toBeNull();
  });

  it("does not grant exact contracts to a foreign source/group, undeclared ID or a denied Key", async () => {
    const secure = samples.find(sample => sample.groupId === "14")!;
    for (const [baseUrl, officialGroupId, id] of [["https://foreign.invalid/v1", "14", "omni-1.2-flash"],
      [secure.baseUrl, "15", "omni-1.2-flash"], [secure.baseUrl, "14", "omni-made-up"],
      ["https://vapi.chuangxiangai.asia/v1", "28", "mu1-muse-video"]]) {
      const result = await collectGenericKeyInventory({ baseUrl: baseUrl!, officialGroupId: officialGroupId!, modelGroup: "renamed", apiKey: "fixture" },
        { fetch: async () => Response.json({ data: [{ id }] }), now: () => at });
      expect(result.models[0]?.metadata?.canvasRunnable).toBe(false);
    }
    const denied = await collectGenericKeyInventory({ baseUrl: secure.baseUrl, officialGroupId: "14", apiKey: "fixture" },
      { fetch: async () => Response.json({ error: "denied" }, { status: 403 }), now: () => at });
    expect(denied).toMatchObject({ status: "unauthorized", models: [] });
    const noOmni = await collectGenericKeyInventory({ baseUrl: secure.baseUrl, officialGroupId: "14", apiKey: "fixture" },
      { fetch: async () => Response.json({ data: [{ id: "veo_fast" }] }), now: () => at });
    expect(noOmni.models.map(model => model.id)).toEqual(["veo_fast"]);
  });

  it("retains Miaowu's three actual default-Key Chat IDs through its dedicated manual scanner and saved connector", async () => {
    const sample = samples.find(sample => sample.supplierKey === "miaowu")!, value = await fixture(sample);
    await mocks.repository.saveConnection({ ...value.connection, provider: "rest", config: { ...value.connection.config,
      baseUrl: new URL(sample.baseUrl).origin, customGroup: false, preset: "miaowu-openai-videos" } });
    mocks.transport.mockImplementation(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input));expect(init?.method ?? "GET").toBe("GET");
      if (url.pathname === "/v1/models") return Response.json({ data: sample.rows });
      if (url.pathname === "/v1/dream/model_list") return Response.json({ data: [] });
      if (url.pathname === "/api/pricing") return Response.json({ group_ratio: { default: 1 }, data: sample.missing.map(model_name =>
        ({ model_name, enable_groups: ["default"], supported_endpoint_types: ["openai"] })) });
      throw Error(`Unexpected fixture read ${url.pathname}`);
    });
    const response = await withCatalogRepository(mocks.repository, () => readProviderModelInventory(new Request("http://localhost/api/providers/key/models?refresh=1"),
      { params: Promise.resolve({ id: "key" }) }));
    expect(response.status).toBe(200);assertMissingRetained(sample, await response.json() as ModelDescriptor[]);
    const saved = (await mocks.repository.getConnection("key"))!;assertMissingRetained(sample, models(saved));
    const connector = saved.config.connector as unknown as { modelOverrides: Record<string, { submit?: { path?: string } }> };
    for (const id of sample.missing) expect(connector.modelOverrides[id]?.submit?.path).toBe("/v1/chat/completions");
  });
});

describe("Mikoto Image2.6 exact new Key models through saved pipeline and native requests", () => {
  const ids = ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
  it.each(["5", "39"])("restores group%s parameters and transmits every saved field and original reference bytes", async groupId => {
    const group = groupId === "5" ? MIKOTO_IMAGE_1K_GROUP : MIKOTO_IMAGE_HIGH_GROUP;
    const sample: Sample = { supplierKey: "mikoto", baseUrl: "https://api.mikoto.vip", groupId, group, sampledAt: at, ids, missing: ids };
    const value = await fixture(sample), provider = groupId === "5" ? "rest" : "openai";
    await mocks.repository.saveConnection({ ...value.connection, provider, config: { ...value.connection.config, customGroup: false, preset: "mikoto-pro",
      ...(groupId === "5" ? { connector: mikotoConnectorForGroup(MIKOTO_IMAGE_1K_GROUP) as never, modelProtocolTemplate: mikotoConnectorForGroup(MIKOTO_IMAGE_1K_GROUP) as never } : {}) } });
    const service = createCatalogPipelineService({ environment: {}, repository: mocks.repository, sessionStartedAt: Date.now() - 60_000,
      readers: async () => ({ apiKey: "fixture-only-key", fetchFor: () => mocks.transport }), random: () => .5 });
    try { await service.run("key", { observationCycleId: `mikoto-${groupId}`, revision: "139-fixture" }); } finally { service.close(); }
    const saved = (await mocks.repository.getConnection("key"))!;
    for (const model of models(saved)) {
      expect(model.metadata?.canvasRunnable, JSON.stringify(model.metadata)).toBe(true);
      expect(model.metadata?.imageNativeParameterContract).toBe(true);
      expect(model.parameters?.find(field => field.key === "size")?.control).toBe("dimensions");
      const sizeLabels = model.parameters?.find(field => field.key === "size")?.options?.map(option => option.label) ?? [];
      for (const tier of ["1K", "2K", "4K"]) expect(sizeLabels.some(label => label.startsWith(`${tier} · `))).toBe(true);
      expect(model.parameters?.find(field => field.key === "quality")).toMatchObject({ control: "select", allowCustomValue: true });
      expect(model.metadata?.imageUserQualityPresetSource).toBe("user-request");
      expect(model.parameters?.find(field => field.key === "n")?.max).toBeUndefined();
    }
    const response = await readProviderModelInventory(new Request("http://localhost/api/providers/key/models?cached=1"), { params: Promise.resolve({ id: "key" }) });
    expect(response.status).toBe(200);const cached = await response.json() as ModelDescriptor[];
    expect(cached.map(model => model.id)).toEqual(ids);
    for (const model of cached) {
      const labels = model.parameters?.find(field => field.key === "size")?.options?.map(option => option.label) ?? [];
      for (const tier of ["1K", "2K", "4K"]) expect(labels.some(label => label.startsWith(`${tier} · `))).toBe(true);
      expect(model.metadata?.imageUserSizePresetSource).toBe("user-request");
    }
    const original = new Uint8Array([137, 80, 78, 71, 0, 255, 10, 0]), png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aKcAAAAASUVORK5CYII=";
    const transport = vi.fn<typeof fetch>(async (_input, init) => {
      if ((init?.method ?? "GET") === "GET") return Response.json({ task_id: "imgtask_fixture", status: "completed", result: { data: [{ b64_json: png }] } });
      return groupId === "5" ? Response.json({ task_id: "imgtask_fixture", status: "processing" }, { status: 202 }) : Response.json({ data: [{ b64_json: png }] });
    });
    const connections = new StaticConnectionResolver([{ id: "key", provider, apiKey: "fixture-only-key", baseUrl: sample.baseUrl, settings: saved.config }]);
    const fallback: ProviderAdapter = provider === "rest" ? new GenericRestAdapter(connections, { fetch: transport }) : new OpenAIImageAdapter(connections, { fetch: transport });
    const adapter = new AutoInterfaceAdapter(connections, fallback, { fetch: transport });
    for (const id of ids) for (const operation of ["image.generate", "image.edit"] as const) {
      const request: NormalizedRequest = { connectionId: "key", model: id, prompt: "offline fixture", operation, idempotencyKey: "fixture",
        parameters: { n: 11, size: "3840x2160", size_tier: "4K", quality: "supplier-specific-quality", response_format: "b64_json" },
        ...(operation === "image.edit" ? { assets: [{ id: "original", kind: "image", data: original, filename: "original.png", mimeType: "image/png" }] } : {}) };
      expect(await adapter.validate(request)).toEqual({ valid: true, issues: [] });
      if (operation === "image.edit") expect((await adapter.validate({ ...request, assets: Array.from({ length: 17 }, (_, i) => ({
        id: `reference-${i}`, kind: "image", data: original, filename: "original.png", mimeType: "image/png" })) })).valid).toBe(true);
      const task = await adapter.submit(request), call = transport.mock.calls.at(-1)!;
      expect(String(call[0])).toBe(`${sample.baseUrl}/v1/images/${operation === "image.edit" ? "edits" : "generations"}${groupId === "5" ? "/async" : ""}`);
      const body = call[1]?.body;
      if (operation === "image.edit") {
        expect(body).toBeInstanceOf(FormData);
        const form = body as FormData;expect(form.get("model")).toBe(id);expect(form.get("quality")).toBe("supplier-specific-quality");
        expect(form.get("n")).toBe("11");expect(form.get("size")).toBe("3840x2160");expect(form.get("response_format")).toBe("b64_json");
        const file = form.getAll("image")[0] ?? form.getAll("image[]")[0];expect(file).toBeInstanceOf(Blob);
        expect(new Uint8Array(await (file as Blob).arrayBuffer())).toEqual(original);
      } else expect(JSON.parse(String(body))).toMatchObject({ model: id, n: 11, size: "3840x2160", quality: "supplier-specific-quality", response_format: "b64_json" });
      if (groupId === "5") expect((await adapter.poll(JSON.parse(JSON.stringify(task)))).status).toBe("succeeded");
    }
    expect(saved.config.defaultModel).toBe(ids[0]);expect(saved.config.savedUserValues).toEqual(value.connection.config.savedUserValues);
  });
  it("keeps foreign groups, missing Key IDs, current denial and manual/paid descriptors outside automatic Image2.6 repair", () => {
    const base: ModelDescriptor = { id: ids[0]!, name: ids[0]!, operations: ["image.generate", "image.edit"], parameters: [{ key: "quality", label: "old", control: "text", default: "high" }] };
    const config = { baseUrl: "https://api.mikoto.vip", accountKeyGroupId: "5", modelScanStatus: "live", scannedModelIds: [base.id] };
    for (const changed of [{ accountKeyGroupId: "16" }, { baseUrl: "https://foreign.invalid" }, { scannedModelIds: [] }, { manualProtocol: true },
      { modelScanStatus: "unauthorized" }, { usage: "disabled" }])
      expect(applySupplierImageConstraints({ provider: "rest", config: { ...config, ...changed } }, base)).toBe(base);
    for (const metadata of [{ source: "manual" }, { source: "paid-test" }, { protocolEvidence: "paid-test" },
      { catalogMembershipVerified: false }, { canvasRunnable: false, canvasUnavailableReason: "HTTP403 Key权限拒绝" }]) {
      const protectedModel = { ...base, metadata };
      expect(applySupplierImageConstraints({ provider: "rest", config }, protectedModel)).toBe(protectedModel);
    }
  });
  it("repairs the actual installed139 legacy group5 connector through manual route, durable save, cached API and native gen/edit requests", async () => {
    const actual = JSON.parse(readFileSync(new URL("./fixtures/mikoto-group5-installed-139.json", import.meta.url), "utf8")) as {
      connection: ProviderConnectionRecord; supplier: SupplierRecord; credentialsOmitted: boolean };
    expect(actual.credentialsOmitted).toBe(true);
    const id = actual.connection.id, original = structuredClone(actual.connection);
    await mocks.repository.saveSupplier(actual.supplier);
    await mocks.repository.saveConnection({ ...actual.connection, encryptedSecret: encryptSecret("fixture-only-key", "installed-inventory-fixture-master") });
    mocks.transport.mockImplementation(async (input: unknown, init: RequestInit) => {
      expect(String(input)).toBe("https://api.mikoto.vip/v1/models");expect(init.method).toBe("GET");
      return Response.json({ data: (original.config.scannedModelIds as string[]).map(id => ({ id })) });
    });
    const read = (query: string) => withCatalogRepository(mocks.repository, () => readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models${query}`),
      { params: Promise.resolve({ id }) }));
    const response = await read("?refresh=1");expect(response.status).toBe(200);
    const returned = await response.json() as ModelDescriptor[], saved = (await mocks.repository.getConnection(id))!;
    const connector = saved.config.connector as unknown as import("@super-canvas/providers").RestConnectorConfig;
    const oldConnector = original.config.connector as unknown as import("@super-canvas/providers").RestConnectorConfig;
    expect({ ...connector, models: undefined, modelOverrides: undefined }).toEqual({ ...oldConnector, models: undefined, modelOverrides: undefined });
    for (const [oldId, override] of Object.entries(oldConnector.modelOverrides ?? {})) expect(connector.modelOverrides?.[oldId]).toEqual(override);
    for (const modelId of ids) {
      expect(returned.find(row => row.id === modelId)?.metadata?.canvasRunnable).toBe(true);
      expect(models(saved).find(row => row.id === modelId)?.metadata?.canvasRunnable).toBe(true);
      expect(connector.models?.find(row => row.id === modelId)?.metadata?.canvasRunnable).toBe(true);
      expect(connector.modelOverrides?.[modelId]?.submit?.path, JSON.stringify(connector.modelOverrides)).toBe("/v1/images/generations/async");
      expect(connector.modelOverrides?.[modelId]?.operationOverrides?.["image.edit"]?.submit?.path).toBe("/v1/images/edits/async");
      expect(savedModelAvailabilityError(saved.config, modelId)).toBeNull();
    }
    expect(saved.config.defaultModel).toBe(original.config.defaultModel);
    const calls = mocks.transport.mock.calls.length, cached = await read("?cached=1");expect(cached.status).toBe(200);
    for (const modelId of ids) expect((await cached.clone().json() as ModelDescriptor[]).find(row => row.id === modelId)?.metadata?.canvasRunnable).toBe(true);
    expect(mocks.transport).toHaveBeenCalledTimes(calls);
    const raw = new Uint8Array([137, 80, 78, 71, 255, 0, 7]), transport = vi.fn<typeof fetch>(async () => Response.json({ task_id: "imgtask_140", status: "processing" }, { status: 202 }));
    const resolver = new StaticConnectionResolver([{ id, provider: "rest", baseUrl: "https://api.mikoto.vip", apiKey: "fixture", settings: saved.config }]);
    const adapter = new AutoInterfaceAdapter(resolver, new GenericRestAdapter(resolver, { fetch: transport }), { fetch: transport });
    for (const modelId of ids) for (const operation of ["image.generate", "image.edit"] as const) {
      await adapter.submit({ connectionId: id, model: modelId, operation, prompt: "offline actual139 fixture", idempotencyKey: "fixture",
        parameters: { size: "3840x2160", quality: "original-user-quality", n: 3, response_format: "b64_json" },
        ...(operation === "image.edit" ? { assets: [{ id: "original", kind: "image", data: raw, mimeType: "image/png", filename: "original.png" }] } : {}) });
      const call = transport.mock.calls.at(-1)!;expect(String(call[0])).toBe(`https://api.mikoto.vip/v1/images/${operation === "image.edit" ? "edits" : "generations"}/async`);
      if (operation === "image.generate") expect(JSON.parse(String(call[1]?.body))).toMatchObject({ model: modelId, n: 3, size: "3840x2160", quality: "original-user-quality", response_format: "b64_json" });
      else {
        const form = call[1]?.body as FormData;expect(form.get("model")).toBe(modelId);expect(form.get("response_format")).toBe("b64_json");
        expect(form.get("n")).toBe("3");expect(form.get("quality")).toBe("original-user-quality");
        expect(new Uint8Array(await (form.get("image") as Blob).arrayBuffer())).toEqual(raw);
      }
    }
  });
  it("does not insert group5 aliases across an actual139 wrong group/source or manual/paid/current-denial boundary", () => {
    const actual = JSON.parse(readFileSync(new URL("./fixtures/mikoto-group5-installed-139.json", import.meta.url), "utf8")) as { connection: ProviderConnectionRecord };
    for (const change of [{ accountKeyGroupId: "16" }, { baseUrl: "https://foreign.invalid" }, { scannedModelIds: ["gpt-image-2"] },
      { manualProtocol: true }, { autoProtocol: false }, { supplierArchived: true }, { usage: "disabled" }, { modelScanStatus: "unauthorized" }]) {
      const connection = structuredClone(actual.connection);connection.config = { ...connection.config, ...change };
      const bound = bindScannedModelProtocols(connection, models(connection));
      for (const id of ids) expect(bound.connector?.modelOverrides?.[id]).toBeUndefined();
    }
    for (const metadata of [{ source: "manual" }, { protocolEvidence: "paid-test" }, { catalogMembershipVerified: false },
      { canvasRunnable: false, canvasUnavailableReason: "HTTP403 Key权限拒绝" }]) {
      const connection = structuredClone(actual.connection);
      const input = models(connection).map(model => ids.includes(model.id) ? { ...model, metadata: { ...model.metadata, ...metadata } } : model);
      const bound = bindScannedModelProtocols(connection, input);
      for (const id of ids) expect(bound.connector?.modelOverrides?.[id]).toBeUndefined();
    }
  });
});
