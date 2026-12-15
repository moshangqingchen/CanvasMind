import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type JsonObject } from "@super-canvas/db";
import { GenericRestAdapter, StaticConnectionResolver, remainingVideoModel, remainingVideoTransport, type ModelDescriptor, type RestConnectorConfig } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, prices: vi.fn(), network: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("../../../lib/supplier-model-pricing", () => ({ enrichSupplierModelPrices: mocks.prices }));
vi.mock("../../../lib/supplier-verification", () => ({ enrichVerifiedSupplierModels: async (_id: string, models: ModelDescriptor[]) => models }));

import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { bindScannedModelProtocols } from "../../../lib/scanned-model-protocols";
import { MIAOWU_CHAT_VIDEO_OVERRIDE, MIAOWU_MODELS, miaowuConnectionConfig } from "../../../lib/miaowu-presets";
import { miaowuCatalogFromPricing, miaowuConnectorForModels, miaowuModelsForGroup } from "../../../lib/miaowu-catalog";
import { applyMiaowuVideoSchema, parseMiaowuVideoSchema } from "../../../lib/miaowu-video-schema";

const id = "cached-transport-repair";
const modelId = "seedance-2.0-deal";
const read = (query = "") => readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models${query}`),
  { params: Promise.resolve({ id }) });

beforeEach(() => {
  mocks.repository = new MemoryRepository();
  mocks.prices.mockReset().mockImplementation(async (_connection: unknown, models: ModelDescriptor[]) => models);
  mocks.network.mockReset().mockRejectedValue(new Error("Cache repair must not contact upstream"));
  vi.stubGlobal("fetch", mocks.network);
});
afterEach(() => { expect(mocks.network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function fixture(changed: "connector" | "modelProtocolTemplate" = "connector") {
  const model = structuredClone(MIAOWU_MODELS.find(row => row.id === modelId)!);
  let connection = await mocks.repository.saveConnection({ id, provider: "rest", name: "Miaowu cached transport", config: {
    ...miaowuConnectionConfig("default", modelId, [model]), modelScanStatus: "live", scannedModelIds: [modelId],
    modelScanRequestId: "current-request", modelScanCheckedAt: "2026-10-09T00:00:00Z", modelScanComplete: true,
    modelCatalogModels: [model],
  } });
  // Produce a current snapshot through the real binder, then restore an older
  // connector inventory while retaining the current displayed descriptors.
  for (let pass = 0; pass < 3; pass++) {
    const bound = bindScannedModelProtocols(connection, connection.config.modelCatalogModels as unknown as ModelDescriptor[]);
    connection = await mocks.repository.saveConnection({ ...connection, config: { ...connection.config,
      modelCatalogModels: bound.models as never, connector: bound.connector as never, modelProtocolTemplate: bound.templateConnector as never } });
  }
  const stable = connection;
  const config = { ...stable.config };
  for (const key of [changed]) {
    const connector = config[key] as unknown as RestConnectorConfig;
    config[key] = { ...connector, models: [] } as never;
  }
  const original = await mocks.repository.saveConnection({ ...stable, config });
  const rebound = bindScannedModelProtocols(original, original.config.modelCatalogModels as unknown as ModelDescriptor[]);
  expect(rebound.models).toEqual(original.config.modelCatalogModels);
  expect(rebound.models[0]?.metadata?.canvasRunnable).toBe(true);
  return { original, rebound };
}

describe("cached protocol repair persistence", () => {
  it("keeps menu reads readonly and persists the existing exact transport repair only at explicit run preparation", async () => {
    const { original } = await fixture();
    const save = vi.spyOn(mocks.repository, "saveConnection");
    expect((await read("?readonly=1")).status).toBe(200);
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getConnection(id)).toEqual(original);
    expect((await read("?purpose=run")).status).toBe(200);
    expect(save).toHaveBeenCalled();
    const prepared = (await mocks.repository.getConnection(id))!;
    expect((prepared.config.connector as unknown as RestConnectorConfig).models?.map(model => model.id)).toContain(modelId);
    expect(prepared.config.defaultModel).toBe(original.config.defaultModel);
  });
  it.each(["dreamina-seedance-2-0-fast", "dreamina-seedance-2-0-mini"])("returns the complete Secure60 %s menu contract on repeated readonly reads without saving", async modelId => {
    const baseUrl = "https://token.secure-skill.com/v1";
    const current = remainingVideoModel("secure", modelId, undefined, { baseUrl, officialGroupId: "60" })!;
    const priceLabel = modelId.endsWith("fast") ? "480p ¥22.2/1M tokens；含参考视频 ¥13.2/1M tokens" : "480p ¥11.5/1M tokens；含参考视频 ¥7/1M tokens";
    const model = { ...current, metadata: { ...current.metadata, canvasRunnable: true, priceLabel,
      operationsSource: "declared", outputKindsSource: "declared" } };
    const original = await mocks.repository.saveConnection({ id, provider: "openai", name: "Secure60 exact mapped Key", encryptedSecret: "fixture-ciphertext", config: {
      baseUrl, supplierKey: "4stoken", accountKeyGroup: "海外sd-fast/mini", modelGroup: "海外sd-fast/mini", accountKeyGroupId: "60", accountKeyId: "fixture-existing-key",
      usage: "canvas", modelScanStatus: "live", modelScanComplete: true, scannedModelIds: [modelId], modelCatalogModels: [model] as never,
      userParameters: { duration: 12, resolution: "1080p", generate_audio: true },
    } });
    const save = vi.spyOn(mocks.repository, "saveConnection");
    for (let pass = 0; pass < 2; pass++) {
      const response = await read("?cached=1&readonly=1");
      expect(response.status).toBe(200);
      const models = await response.json() as ModelDescriptor[];
      expect(models).toHaveLength(1);
      expect(models[0]?.metadata).toMatchObject({ canvasRunnable: true, priceLabel, parameterSource: "supplier-documented-contract", videoMinDuration: 1, videoMaxDuration: 15 });
      expect(models[0]?.parameters?.map(parameter => parameter.key)).toEqual(expect.arrayContaining(["duration", "aspect_ratio", "resolution", "generate_audio", "watermark", "seed", "return_last_frame"]));
      expect(models[0]?.operations).toEqual(["video.generate", "video.image-to-video"]);
    }
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getConnection(id)).toEqual(original);
  });

  it("projects Secure61's current Kling contract on readonly reads without persisting over the saved entry", async () => {
    const model: ModelDescriptor = { id: "kling-video-v4", name: "kling-video-v4", operations: ["video.generate", "video.image-to-video"], inputKinds: ["text", "image"], outputKinds: ["video"], parameters: [],
      metadata: { canvasRunnable: false, canvasUnavailableReason: "当前分组列出此型号，但尚未提供其参数与调用合同", priceLabel: "720p ¥0.35/秒 · 1080p ¥0.45/秒" } };
    const original = await mocks.repository.saveConnection({ id, provider: "openai", name: "Secure61 catalog", config: {
      baseUrl: "https://token.secure-skill.com/v1", supplierKey: "4stoken", accountKeyGroupId: "61", accountKeyGroup: "kling-video-v4", usage: "canvas",
      modelScanStatus: "live", scannedModelIds: [model.id], modelCatalogModels: [model] as never,
    } });
    const save = vi.spyOn(mocks.repository, "saveConnection");
    const response = await read("?cached=1&readonly=1");
    expect(response.status).toBe(200);
    const models = await response.json() as ModelDescriptor[];
    expect(models).toMatchObject([{ id: model.id, parameters: expect.arrayContaining([
      expect.objectContaining({ key: "duration", min: 3, max: 30, default: 10 }),
      expect.objectContaining({ key: "enable_audio", valueType: "boolean" }),
      expect.objectContaining({ key: "keep_original_sound", valueType: "boolean" }),
    ]), metadata: { canvasRunnable: true, priceLabel: model.metadata?.priceLabel, videoContractCheckedAt: "2026-10-31T11:22:35.694Z",
      videoReferenceImageLimit: 10, videoReferenceVideoLimit: 5, videoReferenceAudioLimit: 0, videoReferenceTotalLimit: 15 } }]);
    expect(models[0]?.parameters?.find(parameter => parameter.key === "duration")?.required).not.toBe(true);
    expect(models[0]?.parameters?.find(parameter => parameter.key === "aspect_ratio")?.default).toBe("");
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getConnection(id)).toEqual(original);
  });

  async function nativeMiaowuFixture() {
    const model = structuredClone(MIAOWU_MODELS.find(row => row.id === modelId)!);
    model.metadata = { ...model.metadata, canvasRunnable: true, parameterSource: "dream.video_schema", videoSchemaStatus: "live", videoSchemaStale: false };
    const config = miaowuConnectionConfig("default", modelId, [model]);
    const connector = structuredClone(config.connector as unknown as RestConnectorConfig);
    connector.modelOverrides = { ...connector.modelOverrides, [modelId]: structuredClone(MIAOWU_CHAT_VIDEO_OVERRIDE) };
    return mocks.repository.saveConnection({ id, provider: "rest", name: "Native schema with legacy transport", config: {
      ...config, connector: connector as never, modelProtocolTemplate: structuredClone(connector) as never,
      modelCatalogModels: [model] as never, modelScanStatus: "live", scannedModelIds: [modelId], modelScanComplete: true,
    } });
  }

  it("removes a legacy Chat override from both saved transports once the exact native schema is known", async () => {
    await nativeMiaowuFixture();
    expect((await read()).status).toBe(200);
    const saved = (await mocks.repository.getConnection(id))!;
    for (const key of ["connector", "modelProtocolTemplate"]) {
      const connector = saved.config[key] as unknown as RestConnectorConfig;
      expect(connector.modelOverrides?.[modelId]).toBeUndefined();
      expect(connector.submit.path).toBe("/v1/videos");
      expect(connector.poll?.path).toBe("/v1/videos/{taskId}");
    }
    const save = vi.spyOn(mocks.repository, "saveConnection");
    expect((await read()).status).toBe(200);
    expect(save).not.toHaveBeenCalled();
  });

  it("does not resurrect an old Chat override when a fresh connector intentionally uses the native base", async () => {
    const previous = await nativeMiaowuFixture();
    const current = structuredClone(previous);
    const connector = current.config.connector as unknown as RestConnectorConfig;
    const overrides = { ...connector.modelOverrides };
    delete overrides[modelId];
    connector.modelOverrides = overrides;
    const result = bindScannedModelProtocols(current, current.config.modelCatalogModels as unknown as ModelDescriptor[], previous);
    expect(result.connector?.modelOverrides?.[modelId]).toBeUndefined();
    expect(result.templateConnector?.modelOverrides?.[modelId]).toBeUndefined();
  });

  async function currentFastDealFixture() {
    const fixture = JSON.parse(readFileSync(new URL("../../../lib/miaowu-native-20261114.fixture.json", import.meta.url), "utf8"));
    const exactId = "seedance-2.0-fast-deal";
    const base = miaowuModelsForGroup(miaowuCatalogFromPricing(fixture.pricing), "default").find(model => model.id === exactId)!;
    const native = applyMiaowuVideoSchema(base, { id: exactId, sourceUrl: `https://api.miaowuai.store/v1/dream/model_schema?model=${exactId}`,
      checkedAt: fixture.checkedAt, status: "live", contract: parseMiaowuVideoSchema(exactId, fixture.schemas[exactId]) });
    const automatic = remainingVideoTransport("miaowu", exactId)!;
    const connector = miaowuConnectorForModels([native]);
    connector.modelOverrides = { [exactId]: structuredClone(automatic) };
    const connection = await mocks.repository.saveConnection({ id, provider: "rest", name: "Current native with prior automatic Chat template", config: {
      ...miaowuConnectionConfig("default", "keep-user-selection", [native]), modelScanStatus: "live", modelScanComplete: true,
      scannedModelIds: [exactId], modelCatalogModels: [native] as never, connector: connector as never, modelProtocolTemplate: structuredClone(connector) as never,
    } });
    return { connection, native, exactId, automatic };
  }

  it.each(["fresh", "cached"])("replaces fast-deal's exact automatic Chat template on %s binding and sends every native parameter", async phase => {
    const { connection, native, exactId } = await currentFastDealFixture();
    if (phase === "fresh") {
      const current = structuredClone(connection);
      const connector = current.config.connector as unknown as RestConnectorConfig;
      delete connector.modelOverrides;
      const bound = bindScannedModelProtocols(current, [native], connection);
      expect(bound.connector?.modelOverrides?.[exactId]).toBeUndefined();
      expect(bound.templateConnector?.modelOverrides?.[exactId]).toBeUndefined();
      await mocks.repository.saveConnection({ ...current, config: { ...current.config, connector: bound.connector as never,
        modelProtocolTemplate: bound.templateConnector as never, modelCatalogModels: bound.models as never } });
    }
    expect((await read()).status).toBe(200);
    const saved = (await mocks.repository.getConnection(id))!;
    expect(saved.config.defaultModel).toBe("keep-user-selection");
    for (const key of ["connector", "modelProtocolTemplate"]) {
      const connector = saved.config[key] as unknown as RestConnectorConfig;
      expect(connector.modelOverrides?.[exactId]).toBeUndefined();
      expect(connector.submit.path).toBe("/v1/videos");
      expect(connector.poll?.path).toBe("/v1/videos/{taskId}");
    }
    const transport = vi.fn<typeof fetch>(async () => Response.json({ id: "offline-task", status: "queued" }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "offline", provider: "rest", baseUrl: "https://api.miaowuai.store",
      apiKey: "synthetic", settings: saved.config }]), { fetch: transport });
    await adapter.submit({ connectionId: "offline", idempotencyKey: "offline", model: exactId, operation: "video.generate", prompt: "native route",
      parameters: { duration: 15, resolution: "720p", aspect_ratio: "16:9" }, assets: [
        { id: "image", kind: "image", mimeType: "image/png", url: "https://fixture.invalid/original.png" },
        { id: "video", kind: "video", mimeType: "video/mp4", url: "https://fixture.invalid/original.mp4" },
        { id: "audio", kind: "audio", mimeType: "audio/mpeg", url: "https://fixture.invalid/original.mp3" },
      ] });
    expect(transport.mock.calls[0]?.[0]).toBe("https://api.miaowuai.store/v1/videos");
    expect(JSON.parse(String(transport.mock.calls[0]?.[1]?.body))).toEqual({ model: exactId, prompt: "native route", seconds: 15, resolution: "720p", ratio: "16:9",
      image_urls: ["https://fixture.invalid/original.png"], video_urls: ["https://fixture.invalid/original.mp4"], audio_urls: ["https://fixture.invalid/original.mp3"] });
    const save = vi.spyOn(mocks.repository, "saveConnection");
    expect((await read()).status).toBe(200);
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["manual", "paid-source", "paid-evidence", "manual-protocol", "auto-disabled", "manual-model", "binding", "custom", "operation", "other-group", "stale", "schema-unread"])("keeps fast-deal's %s route when considering automatic Chat retirement", async kind => {
    const { connection, native, exactId, automatic } = await currentFastDealFixture();
    const connector = connection.config.connector as unknown as RestConnectorConfig;
    if (kind === "manual" || kind === "paid-source") native.metadata = { ...native.metadata, source: kind === "manual" ? "manual" : "paid-test" };
    if (kind === "paid-evidence") native.metadata = { ...native.metadata, protocolEvidence: "paid-test" };
    if (kind === "manual-protocol") connection.config.manualProtocol = true;
    if (kind === "auto-disabled") connection.config.autoProtocol = false;
    if (kind === "manual-model") connection.config.manualModels = [{ id: exactId, capability: "video", protocol: "rest" }];
    if (kind === "binding") connection.config.autoModelInterfaces = { [exactId]: { model: native, connector: automatic,
      sourceUrl: "https://api.miaowuai.store/docs/openai-chat", checkedAt: "2026-11-14T10:00:00Z" } } as never;
    if (kind === "custom") connector.modelOverrides![exactId]!.submit!.path = "/custom/video";
    if (kind === "operation") connector.operationOverrides = { "video.generate": { submit: { ...connector.submit, path: "/custom/video" } } };
    if (kind === "other-group") connection.config.accountKeyGroup = "vip";
    if (kind === "stale") native.metadata = { ...native.metadata, videoSchemaStale: true };
    if (kind === "schema-unread") native.metadata = { ...native.metadata, videoSchemaStatus: undefined };
    const bound = bindScannedModelProtocols(connection, [native]);
    expect(bound.connector?.modelOverrides?.[exactId]).toEqual(connector.modelOverrides?.[exactId]);
    if (kind === "operation") expect(bound.connector?.operationOverrides).toEqual(connector.operationOverrides);
  });

  it.each(["manual", "paid-test"])("keeps %s provenance present only in the previous saved inventory", async source => {
    const { connection, native, exactId } = await currentFastDealFixture();
    const previous = structuredClone(connection);
    const previousModel = structuredClone(native);
    previousModel.metadata = { ...previousModel.metadata, source };
    previous.config.modelCatalogModels = [previousModel] as never;
    const bound = bindScannedModelProtocols(connection, [native], previous);
    expect(bound.connector?.modelOverrides?.[exactId]).toEqual((connection.config.connector as unknown as RestConnectorConfig).modelOverrides?.[exactId]);
    expect(bound.templateConnector?.modelOverrides?.[exactId]).toEqual((connection.config.modelProtocolTemplate as unknown as RestConnectorConfig).modelOverrides?.[exactId]);
  });

  it.each(["manual", "paid", "custom", "denied", "stale", "other-group"])("preserves a %s contract when considering legacy override removal", async kind => {
    const connection = await nativeMiaowuFixture();
    const model = (connection.config.modelCatalogModels as unknown as ModelDescriptor[])[0]!;
    if (kind === "manual") model.metadata = { ...model.metadata, source: "manual" };
    if (kind === "paid") model.metadata = { ...model.metadata, protocolEvidence: "paid-test" };
    if (kind === "denied") model.metadata = { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "上游 403 权限未开通" };
    if (kind === "stale") model.metadata = { ...model.metadata, videoSchemaStale: true };
    if (kind === "other-group") connection.config.accountKeyGroup = "vip";
    const connector = connection.config.connector as unknown as RestConnectorConfig;
    if (kind === "custom") connector.modelOverrides![modelId]!.submit!.path = "/custom/video/chat";
    const override = structuredClone(connector.modelOverrides![modelId]);
    const result = bindScannedModelProtocols(connection, [model]);
    if (kind === "denied") expect(result.models[0]?.metadata).toMatchObject({ canvasRunnable: false, canvasUnavailableReason: "上游 403 权限未开通" });
    else expect(result.connector?.modelOverrides?.[modelId]).toEqual(override);
  });

  it.each(["manual", "paid"])("preserves %s evidence stored only in the current connector", async kind => {
    const previous = await nativeMiaowuFixture();
    const current = structuredClone(previous);
    const connector = current.config.connector as unknown as RestConnectorConfig;
    const model = connector.models!.find(row => row.id === modelId)!;
    model.metadata = { ...model.metadata, ...(kind === "manual" ? { source: "manual" } : { protocolEvidence: "paid-test" }) };
    const result = bindScannedModelProtocols(current, current.config.modelCatalogModels as unknown as ModelDescriptor[], previous);
    expect(result.connector?.modelOverrides?.[modelId]).toEqual(MIAOWU_CHAT_VIDEO_OVERRIDE);
  });

  it.each(["connector", "modelProtocolTemplate"] as const)("persists a %s-only repair with unchanged models and does not write again", async changed => {
    const { original, rebound } = await fixture(changed);
    const save = vi.spyOn(mocks.repository, "saveConnection");
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rebound.models);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[1]).toEqual({ expected: original });
    const saved = (await mocks.repository.getConnection(id))!;
    expect(saved.config.connector).toEqual(rebound.connector);
    expect(saved.config.modelProtocolTemplate).toEqual(rebound.templateConnector);
    expect(saved.config.modelCatalogModels).toEqual(original.config.modelCatalogModels);
    expect(saved.config.scannedModelIds).toEqual([modelId]);
    expect(saved.config.modelScanCheckedAt).toBe(original.config.modelScanCheckedAt);
    expect(saved.config.modelScanRequestId).toBe("current-request");
    expect((saved.config.connector as unknown as RestConnectorConfig).models?.map(model => model.id)).toEqual([modelId]);
    save.mockClear();
    expect((await read()).status).toBe(200);
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getConnection(id)).toEqual(saved);
  });

  it("keeps an explicit cached=1 read non-writing even when a transport repair is needed", async () => {
    const { original, rebound } = await fixture();
    const save = vi.spyOn(mocks.repository, "saveConnection");
    const response = await read("?cached=1");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rebound.models);
    expect(save).not.toHaveBeenCalled();
    expect(await mocks.repository.getConnection(id)).toEqual(original);
  });

  it.each(["replace", "delete"] as const)("discards a delayed repair after concurrent connection %s", async action => {
    const { original } = await fixture();
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const pending = new Promise<void>(resolve => { release = resolve; });
    mocks.prices.mockImplementationOnce(async (_connection: unknown, models: ModelDescriptor[]) => { entered(); await pending; return models; });
    const responsePromise = read();
    await started;
    const current = action === "replace" ? await mocks.repository.saveConnection({ ...original, name: "New user choice",
      config: { ...original.config, modelScanRequestId: "newer-request", customUserChoice: true } }, { expected: original }) : null;
    if (action === "delete") await mocks.repository.deleteConnection(id);
    const save = vi.spyOn(mocks.repository, "saveConnection");
    release();
    const response = await responsePromise;
    expect(response.status).toBe(409);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[1]).toEqual({ expected: original });
    expect(await mocks.repository.getConnection(id)).toEqual(current);
  });
});

it("reprojects the eight 0.2.152 Genimage native menu rows through a read-only saved GET", async () => {
  const saved = JSON.parse(readFileSync(new URL("../../../lib/fixtures/genimage-open-ratios-152.json", import.meta.url), "utf8")) as {
    groups: Record<string, string[]>; models: ModelDescriptor[];
  };
  let count = 0;
  for (const [group, ids] of Object.entries(saved.groups)) {
    const rows = saved.models.filter(model => ids.includes(model.id));
    const original = await mocks.repository.saveConnection({ id, name: group, provider: "openai", config: {
      baseUrl: "https://genimage.pro/v1", usage: "canvas", modelGroup: group, accountKeyGroup: group,
      modelScanStatus: "live", modelScanComplete: true, scannedModelIds: ids, modelCatalogModels: rows,
    } as unknown as JsonObject });
    const response = await read("?cached=1&readonly=1");
    expect(response.status).toBe(200);
    const returned = await response.json() as ModelDescriptor[];
    for (const row of rows) {
      const shape = row.parameters?.find(p => p.key === "aspect_ratio");
      expect(shape?.options).toHaveLength(1);
      const projected = returned.find(model => model.id === row.id)!;
      const ratio = projected.parameters?.find(p => p.key === "aspect_ratio");
      expect(ratio?.options?.map(p => p.value)).toEqual(["auto", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "9:21"]);
      expect(ratio).toMatchObject({ allowCustomValue: true, default: "auto" });
      expect(projected.metadata?.imageUserNativeRatioPresetSource).toBe("user-request");
      expect(projected.parameters?.filter(p => p.key !== "aspect_ratio")).toEqual(row.parameters?.filter(p => p.key !== "aspect_ratio"));
      count++;
    }
    expect(await mocks.repository.getConnection(id)).toEqual(original);
  }
  expect(count).toBe(8);
});
