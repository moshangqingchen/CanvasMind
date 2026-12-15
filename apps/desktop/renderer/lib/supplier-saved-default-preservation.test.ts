import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord } from "@super-canvas/db";
import { encryptSecret } from "@super-canvas/providers";
import { syncMikotoConnection } from "./mikoto-server";
import { MIKOTO_IMAGE_GROUP, mikotoConnectionConfig } from "./mikoto-presets";
import { scanCyberAfeiConnection } from "./cyberafei-server";
import { CYBERAFEI_BASE_URL, CYBERAFEI_PRESET_ID } from "./cyberafei-catalog";
import { loadCangyuanCatalog, syncCangyuanConnection } from "./cangyuan-catalog";
import { cangyuanImageConnectionConfig } from "./provider-presets";

const globals = globalThis as Record<string, unknown>;
const masterKey = "offline-default-preservation-master";
let repository: MemoryRepository;

beforeEach(() => {
  repository = new MemoryRepository();
  globals.__superCanvasRepository = repository;
  process.env.MASTER_KEY = masterKey;
  delete globals.__superCanvasCyberAfeiCatalog;
  delete globals.__superCanvasCangyuanCatalog;
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Real network forbidden"); }));
});
afterEach(() => {
  delete globals.__superCanvasRepository;
  delete globals.__superCanvasCyberAfeiCatalog;
  delete globals.__superCanvasCangyuanCatalog;
  delete process.env.MASTER_KEY;
  vi.unstubAllGlobals();
});

async function saveConnection(config: ProviderConnectionRecord["config"], provider = "rest") {
  return repository.saveConnection({ id: "owned-default-test", name: "User chosen name", provider,
    encryptedSecret: encryptSecret("offline-only-key", masterKey), config });
}
function expectIdentity(before: ProviderConnectionRecord, after: ProviderConnectionRecord | null) {
  expect(after).toMatchObject({ id: before.id, name: before.name, encryptedSecret: before.encryptedSecret, createdAt: before.createdAt });
}

describe("supplier refresh preserves saved default IDs independently of current availability", () => {
  it.each(["removed-user-model", " exact-user-model ", "", "  ", undefined])("Mikoto preset sync preserves %s and becomes idempotent", async defaultModel => {
    const config = { ...mikotoConnectionConfig(MIKOTO_IMAGE_GROUP), defaultModel } as ProviderConnectionRecord["config"];
    if (defaultModel === undefined) delete config.defaultModel;
    const before = await saveConnection(config);
    const first = await syncMikotoConnection(before.id);
    expectIdentity(before, first);
    expect(first?.config.defaultModel).toBe(defaultModel);
    expect(Object.hasOwn(first!.config, "defaultModel")).toBe(Object.hasOwn(before.config, "defaultModel"));
    const save = vi.spyOn(repository, "saveConnection");
    expect(await syncMikotoConnection(before.id)).toEqual(first);
    expect(save).not.toHaveBeenCalled();
  });
  it.each(["removed-user-model", " exact-user-model ", "", "  ", undefined])("Cangyuan live catalog sync preserves the exact original choice %s", async defaultModel => {
    const upstream = vi.fn(async () => Response.json({ data: [{ model_name: "gpt-image-2", model_price: 0.017, request_unit: "image", enable_groups: ["IMAGE"] }] }));
    await loadCangyuanCatalog({ force: true, fetch: upstream });
    const config = { ...cangyuanImageConnectionConfig("IMAGE"), defaultModel } as ProviderConnectionRecord["config"];
    if (defaultModel === undefined) delete config.defaultModel;
    const before = await saveConnection(config);
    const after = await syncCangyuanConnection(before.id);
    expectIdentity(before, after);
    expect(after?.config.defaultModel).toBe(defaultModel);
    expect(Object.hasOwn(after!.config, "defaultModel")).toBe(Object.hasOwn(before.config, "defaultModel"));
    expect(upstream).toHaveBeenCalledTimes(3);
    const save = vi.spyOn(repository, "saveConnection");
    expect(await syncCangyuanConnection(before.id)).toEqual(after);
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    { usage: "canvas", ids: ["gpt-image-2"], defaultModel: "removed-user-model", expected: "removed-user-model" },
    { usage: "canvas", ids: ["gpt-image-2"], defaultModel: "", expected: "" },
    { usage: "canvas", ids: ["gpt-image-2"], defaultModel: "  ", expected: "  " },
    { usage: "canvas", ids: ["gpt-image-2"], defaultModel: undefined, expected: undefined },
    { usage: "agent", ids: ["gpt-4o"], defaultModel: "removed-user-chat", expected: "removed-user-chat" },
    { usage: "agent", ids: ["gpt-4o"], defaultModel: "", expected: "" },
    { usage: "canvas", ids: [], defaultModel: "removed-user-model", expected: "removed-user-model" },
    { usage: "canvas", ids: [], defaultModel: "", expected: "" },
    { usage: "disabled", ids: ["gpt-image-2"], defaultModel: "gpt-image-2", expected: "gpt-image-2" },
    { usage: "disabled", ids: [], defaultModel: "gpt-image-2", expected: "gpt-image-2" },
  ])("Cyber keyed persisted $usage/$ids refresh keeps the saved choice and authoritative inventory", async row => {
    const group = "图片视频模型综合分组";
    const config: ProviderConnectionRecord["config"] = { preset: CYBERAFEI_PRESET_ID, supplierKey: "cyberafei", baseUrl: CYBERAFEI_BASE_URL,
      modelGroup: group, usage: row.usage, ...(row.defaultModel === undefined ? {} : { defaultModel: row.defaultModel }) };
    const before = await saveConnection(config);
    const upstream = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method ?? "GET").toBe("GET");
      if (String(url).endsWith("/v1/models")) return Response.json({ data: row.ids.map(id => ({ id })) });
      return Response.json({ group_ratio: { [group]: 1 }, usable_group: { [group]: group }, data: [
        { model_name: "gpt-image-2", quota_type: 1, model_price: 0.01, enable_groups: [group], supported_endpoint_types: ["image-generation"] },
        { model_name: "gpt-4o", quota_type: 0, model_ratio: 1, completion_ratio: 1, enable_groups: [group], supported_endpoint_types: ["openai"] },
      ] });
    });
    const scan = await scanCyberAfeiConnection(before.id, { fetch: upstream, forcePricing: true });
    expect(scan.status).toBe(row.ids.length ? "live" : "empty");
    expectIdentity(before, scan.connection);
    expect(scan.connection?.config.defaultModel).toBe(row.expected);
    expect(Object.hasOwn(scan.connection!.config, "defaultModel")).toBe(Object.hasOwn(before.config, "defaultModel"));
    expect(scan.connection?.config.scannedModelIds).toEqual(row.ids);
    expect(scan.connection?.config.usage).toBe(row.usage === "agent" ? "disabled" : row.usage);
    expect(scan.connection?.config).not.toHaveProperty("requestTimeoutMs");
    expect(scan.connection?.config.allowedModels).toBeUndefined();
    if (row.usage === "agent") {
      expect(scan.canvasModels).toEqual([]);
      expect(scan.connection?.config.connector).toBeUndefined();
      expect(scan.connection?.config.defaultModel).toBe(before.config.defaultModel);
    }
    expect(await repository.getConnection(before.id)).toEqual(scan.connection);
  });
  it.each([
    { usage: "canvas", ids: ["gpt-image-2"] },
    { usage: "disabled", ids: ["gpt-image-2"] },
    { usage: "agent", ids: ["gpt-4o"] },
    { usage: "canvas", ids: [] },
    { usage: "disabled", ids: [] },
  ])("Cyber refresh preserves a custom timeout for $usage/$ids across repeated saves", async row => {
    const group = "图片视频模型综合分组";
    const before = await saveConnection({ preset: CYBERAFEI_PRESET_ID, supplierKey: "cyberafei", baseUrl: CYBERAFEI_BASE_URL,
      modelGroup: group, usage: row.usage, defaultModel: "saved-model", requestTimeoutMs: 123_456,
      ...(row.usage === "disabled" ? { disabledReason: "用户已停用" } : {}) });
    const upstream = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method ?? "GET").toBe("GET");
      if (String(url).endsWith("/v1/models")) return Response.json({ data: row.ids.map(id => ({ id })) });
      return Response.json({ group_ratio: { [group]: 1 }, usable_group: { [group]: group }, data: [
        { model_name: "gpt-image-2", quota_type: 1, model_price: 0.01, enable_groups: [group], supported_endpoint_types: ["image-generation"] },
        { model_name: "gpt-4o", quota_type: 0, model_ratio: 1, completion_ratio: 1, enable_groups: [group], supported_endpoint_types: ["openai"] },
      ] });
    });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const scan = await scanCyberAfeiConnection(before.id, { fetch: upstream, forcePricing: true });
      expect(scan.status).toBe(row.ids.length ? "live" : "empty");
      expectIdentity(before, scan.connection);
      expect(scan.connection?.config).toMatchObject({ usage: row.usage === "agent" ? "disabled" : row.usage, requestTimeoutMs: 123_456,
        defaultModel: "saved-model", scannedModelIds: row.ids });
      if (row.usage === "agent") {
        expect(scan.canvasModels).toEqual([]);
        expect(scan.connection?.config.connector).toBeUndefined();
        expect(scan.connection?.config.allowedModels).toBeUndefined();
      }
      if (row.usage === "disabled" && row.ids.length) expect(scan.connection?.config.disabledReason).toBe("用户已停用");
      expect(await repository.getConnection(before.id)).toEqual(scan.connection);
    }
  });
  it("Cyber permission denial retains the original default and never persists a replacement", async () => {
    const before = await saveConnection({ preset: CYBERAFEI_PRESET_ID, supplierKey: "cyberafei", baseUrl: CYBERAFEI_BASE_URL,
      modelGroup: "图片视频模型综合分组", usage: "canvas", defaultModel: "my-unavailable-model" });
    const save = vi.spyOn(repository, "saveConnection");
    const upstream = vi.fn(async (url: string | URL | Request) => String(url).endsWith("/v1/models")
      ? Response.json({ error: { message: "permission denied" } }, { status: 403 })
      : Response.json({ data: [] }));
    const scan = await scanCyberAfeiConnection(before.id, { fetch: upstream, forcePricing: true });
    expect(scan.status).toBe("unauthorized");
    expect(scan.connection).toEqual(before);
    expect(await repository.getConnection(before.id)).toEqual(before);
    expect(save).not.toHaveBeenCalled();
  });
});
