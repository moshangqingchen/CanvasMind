import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
const mocks = vi.hoisted(() => ({ connections: vi.fn(), suppliers: vi.fn() }));
vi.mock("./client-api", () => ({ fetchConnections: mocks.connections }));
vi.mock("./client-suppliers", () => ({ fetchSuppliers: mocks.suppliers }));
import { GenerationSchemeSchema, generationSchemeIdentity, validateGenerationScheme, resolveGenerationSchemeForApply } from "./generation-schemes";
import { createGenerationSchemeStore, GenerationSchemeConflict } from "./generation-schemes-store";
import type { SchemeConnection } from "./generation-scheme-contract";

const connection: SchemeConnection = { id: "key-a", provider: "openai", apiKeySet: true, credentialEpoch: "epoch-a", config: {
  supplierId: "supplier-a", supplierSourceId: "source-a", baseUrl: "https://scheme.fixture.invalid/v1", accountKeyGroupId: "16", accountKeyGroup: "Group A",
  usage: "canvas", modelScanStatus: "live", modelScanComplete: true, scannedModelIds: ["image-full-id"],
} };
const supplier = { id: "supplier-a", state: { sourceId: "source-a", visibility: "visible" } };
const model: ModelDescriptor = { id: "image-full-id", name: "Image", operations: ["image.generate", "image.edit"], metadata: { canvasRunnable: true }, parameters: [
  { key: "size", label: "尺寸", control: "dimensions", allowCustomValue: true, valueType: "string" },
  { key: "quality", label: "质量", control: "select", options: [{ value: "high", label: "高" }, { value: "max", label: "最高" }] },
] };
const scheme = () => GenerationSchemeSchema.parse({ version: 1, id: "scheme-a", name: "4K 最高质量", nodeType: "image-generation", ...generationSchemeIdentity(connection),
  model: model.id, parameters: { size: "3840x2160", size_tier: "4K", quality: "max" }, qualityMode: "custom", createdAt: "2026-10-27T00:00:00.000Z", updatedAt: "2026-10-27T00:00:00.000Z" });
const context = () => ({ connection: structuredClone(connection), supplier, nodeType: "image-generation" as const, models: [model] });
beforeEach(() => { vi.clearAllMocks(); mocks.connections.mockResolvedValue([structuredClone(connection)]); mocks.suppliers.mockResolvedValue([supplier]); });
afterEach(() => vi.unstubAllGlobals());

describe("exact named generation schemes", () => {
  it("keeps 4K and highest quality unchanged and accepts the current editing mode", () => {
    const value = scheme(), original = structuredClone(value);
    expect(validateGenerationScheme(value, { ...context(), operation: "image.edit" }).id).toBe(model.id);
    expect(value).toEqual(original);
  });
  it.each(["supplierSourceId", "baseUrl", "accountKeyGroupId", "supplierId"])("refuses a changed %s without searching other groups", field => {
    const current = context(); current.connection.config = { ...current.connection.config, [field]: field === "baseUrl" ? "https://other.fixture.invalid/v1" : "changed" };
    expect(() => validateGenerationScheme(scheme(), current)).toThrow(/已变化/);
  });
  it("refuses replaced credentials and a missing exact connection", () => {
    expect(() => validateGenerationScheme(scheme(), { ...context(), connection: { ...connection, credentialEpoch: "epoch-b" } })).toThrow(/Key 已变化/);
    expect(() => validateGenerationScheme(scheme(), { ...context(), connection: undefined })).toThrow(/原连接/);
  });
  it.each(["stale", "unauthorized", "empty", "failed"])("does not apply a %s snapshot as current permission", status => {
    expect(() => validateGenerationScheme(scheme(), { ...context(), scanStatus: status })).toThrow(/完整目录/);
  });
  it("does not borrow public IDs or incomplete Key membership", () => {
    expect(() => validateGenerationScheme(scheme(), { ...context(), complete: false })).toThrow(/完整目录/);
    expect(() => validateGenerationScheme(scheme(), { ...context(), connection: { ...connection, config: { ...connection.config, scannedModelIds: [] } } })).toThrow(/完整目录/);
    expect(() => validateGenerationScheme(scheme(), { ...context(), models: [{ ...model, id: "image-alias" }] })).toThrow(/原型号/);
  });
  it("keeps an unavailable model and unsupported editing operation blocked", () => {
    expect(() => validateGenerationScheme(scheme(), { ...context(), models: [{ ...model, metadata: { canvasRunnable: false } }] })).toThrow(/原型号/);
    expect(() => validateGenerationScheme(scheme(), { ...context(), operation: "image.edit", models: [{ ...model, operations: ["image.generate"] }] })).toThrow(/操作模式/);
  });
  it("rejects new bounds without clamping saved video parameters", () => {
    const video: ModelDescriptor = { id: "video-full", name: "Video", operations: ["video.generate"], metadata: { durationMaxByResolution: { "1080p": 15 } }, parameters: [
      { key: "duration", label: "时长", control: "number", valueType: "integer", min: 1, max: 30 },
      { key: "resolution", label: "分辨率", control: "text", valueType: "string" },
    ] };
    const value = { ...scheme(), nodeType: "video-generation" as const, model: video.id, parameters: { duration: 20, resolution: "1080p" } };
    expect(() => validateGenerationScheme(value, { ...context(), nodeType: "video-generation", models: [video], connection: { ...connection, config: { ...connection.config, scannedModelIds: [video.id] } } })).toThrow(/不能大于 15/);
    expect(value.parameters.duration).toBe(20);
  });
  it.each(["prompt", "negative_prompt", "maskAssetId", "reference_images", "apiKey", "password", "cookie", "input_video", "reference_image_urls", "reference_voice_ids", "start_frame", "image_guidance", "materials"])("never persists %s bindings or secrets", key => {
    expect(GenerationSchemeSchema.safeParse({ ...scheme(), parameters: { [key]: "must-not-store" } }).success).toBe(false);
  });
  it("rejects credential-bearing addresses and unknown structured values", () => {
    expect(GenerationSchemeSchema.safeParse({ ...scheme(), baseUrl: "https://u:secret@fixture.invalid" }).success).toBe(false);
    expect(GenerationSchemeSchema.safeParse({ ...scheme(), parameters: { private: { token: "secret" } } }).success).toBe(false);
  });
});

describe("global scheme persistence and revision protection", () => {
  it("shares schemes across fresh service instances and rejects concurrent stale edits", async () => {
    const values = new Map<string, unknown>();
    const repository = { getApplicationSetting: async (key: string) => structuredClone(values.get(key)), setApplicationSetting: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); } };
    const store = createGenerationSchemeStore(repository);
    expect(await store.read()).toEqual({ revision: 0, schemes: [] }); expect(values.size).toBe(0);
    await store.change({ action: "save", expectedRevision: 0, scheme: scheme() });
    expect((await createGenerationSchemeStore(repository).read()).schemes[0]!.name).toBe("4K 最高质量");
    const edits = await Promise.allSettled([store.change({ action: "rename", id: "scheme-a", name: "印刷", expectedRevision: 1 }), store.change({ action: "delete", id: "scheme-a", expectedRevision: 1 })]);
    expect(edits.map(row => row.status)).toEqual(["fulfilled", "rejected"]);
    expect((edits[1] as PromiseRejectedResult).reason).toBeInstanceOf(GenerationSchemeConflict);
    expect((await store.read()).schemes[0]!.parameters).toEqual(scheme().parameters);
    await store.change({ action: "delete", id: "scheme-a", expectedRevision: 2 });
    expect((await store.read()).schemes).toEqual([]);
  });
});

describe("application resolves saved state only", () => {
  it("uses only the exact local cached readonly model endpoint, never scans or submits", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json([model], { headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" } }));
    vi.stubGlobal("fetch", fetcher);
    const resolved = await resolveGenerationSchemeForApply(scheme(), "image-generation", "image.edit");
    expect(resolved.connection.id).toBe("key-a");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![0]).toBe("/api/providers/key-a/models?cached=1&readonly=1");
    expect(fetcher.mock.calls[0]![1].method).toBeUndefined();
  });
  it("refuses a credential/source change during the read without applying anything", async () => {
    mocks.connections.mockResolvedValueOnce([connection]).mockResolvedValueOnce([{ ...connection, credentialEpoch: "replaced" }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([model], { headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" } })));
    await expect(resolveGenerationSchemeForApply(scheme(), "image-generation")).rejects.toThrow(/核对期间连接已变化/);
  });
});
