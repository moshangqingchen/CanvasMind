import { describe, expect, it, vi } from "vitest";
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));
import { AutoInterfaceAdapter } from "./auto-interface-adapter.js";
import { StaticConnectionResolver } from "./credentials.js";
import { isTk1688GrokImageConnection, isTk1688GrokImageModel, TK1688_GROK_IMAGE_IDS, tk1688GrokImageModel } from "./tk1688-grok-image-contract.js";
import { normalizeTk1688ImageSizeContract } from "./tk1688-image-size-contract.js";
import { normalizeTk1688CnyModel } from "./tk1688-catalog.js";
import { resolveImageModelContract } from "./image-model-contract.js";
import { applyUserImageSizePresets } from "./image-size-presets.js";
import type { FetchImplementation, ModelDescriptor, NormalizedRequest, ProviderAdapter, ResolvedProviderConnection } from "./contracts.js";
import type { RestConnectorConfig } from "./rest.js";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aKcAAAAASUVORK5CYII=", baseUrl = "https://api.tk1688.com/v1";
function fixture(id: string = TK1688_GROK_IMAGE_IDS[0], settings: Record<string, unknown> = {}, explicit?: "manual" | "paid-test") {
  const old: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"], outputKinds: ["image"],
    metadata: { tk1688Catalog: true, ...(explicit ? { source: explicit } : { autoInterfaceStatus: "incomplete", tk1688ContractPending: true }) },
    parameters: [{ key: "quality", label: "old", control: "select", options: [{ value: "high", label: "old" }] },
      { key: "n", label: "old", control: "number", min: 1, max: 4 }] };
  const connector: RestConnectorConfig = { auth: { type: "bearer" }, models: [old], restrictModels: true,
    submit: { path: explicit ? "/v1/user-images" : "/v1/obsolete-images", method: "POST", bodyMode: "json", mappings: [
      { target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/quality", source: { kind: "request", path: "$.parameters.quality" } }] },
    output: { path: "$.data", kind: "image", base64Path: "b64_json" } };
  const connection: ResolvedProviderConnection = { id: "offline-tk", provider: "openai", apiKey: "fixture-only", baseUrl,
    settings: { usage: "canvas", modelScanStatus: "live", scannedModelIds: [id], modelCatalogModels: [old],
      autoModelInterfaces: { [id]: { model: old, connector, sourceUrl: "https://tk1688.com/docs/" } }, ...settings } };
  const fetcher = vi.fn<FetchImplementation>(async (_url, init) => init?.method === "POST" ? Response.json({ data: [{ b64_json: png }] })
    : new Response(new Uint8Array(Buffer.from(png, "base64")), { headers: { "content-type": "image/png" } }));
  const fallback = { validate: vi.fn(async () => ({ valid: true, issues: [] })), submit: vi.fn(async () => { throw Error("unexpected fallback"); }), extractOutputs: vi.fn(async () => []) } as unknown as ProviderAdapter;
  const adapter = new AutoInterfaceAdapter(new StaticConnectionResolver([connection]), fallback, { fetch: fetcher });
  const request = (parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: connection.id, model: id,
    operation: "image.generate", prompt: "offline reference", parameters, idempotencyKey: "offline" });
  return { adapter, fetcher, fallback, connection, old, request };
}

describe("Tk exact documented Grok Images contract", () => {
  it.each(TK1688_GROK_IMAGE_IDS)("sends %s unchanged with only declared JSON generation fields", async id => {
    const f = fixture(id), saved = structuredClone(f.connection), input = f.request({ n: 128, size: "3840x2160", size_tier: "4K", aspect_ratio: "16:9", response_format: "b64_json" });
    expect(await f.adapter.validate(input)).toEqual({ valid: true, issues: [] });expect(f.fetcher).not.toHaveBeenCalled();
    const task = await f.adapter.submit(input);
    expect(f.fetcher).toHaveBeenCalledOnce();expect(f.fetcher.mock.calls[0]![0]).toBe(`${baseUrl}/images/generations`);
    expect(JSON.parse(String(f.fetcher.mock.calls[0]![1]?.body))).toEqual({ model: id, prompt: input.prompt, n: 128, size: "3840x2160", response_format: "b64_json" });
    expect((await f.adapter.extractOutputs(task.result))[0]?.data).toEqual(new Uint8Array(Buffer.from(png, "base64")));
    const recovered = new AutoInterfaceAdapter(new StaticConnectionResolver([]), f.fallback, { fetch: f.fetcher });
    expect((await recovered.poll(JSON.parse(JSON.stringify(task)))).status).toBe("succeeded");
    expect(f.fetcher).toHaveBeenCalledOnce();expect(f.connection).toEqual(saved);
  });
  it("uses default n=1/url, omits automatic size and preserves original edit bytes, Base64 payload and order", async () => {
    const f = fixture(), raw = new Uint8Array(Buffer.from(png, "base64")), other = new Uint8Array([0, 255, 1, 0, 128]);
    const input: NormalizedRequest = { ...f.request({ size: "auto" }), operation: "image.edit", assets: [
      { id: "a", kind: "image", data: raw, url: "https://assets.example/thumbnail.jpg", filename: "original.png", mimeType: "image/png" },
      { id: "b", kind: "image", data: other, mimeType: "image/webp" },
      { id: "c", kind: "image", url: `data:image/png;base64,${png}` },
      { id: "d", kind: "image", url: "https://assets.example/original.png" }] };
    const saved = structuredClone(input);await f.adapter.submit(input);
    expect(f.fetcher).toHaveBeenCalledTimes(2);expect(f.fetcher.mock.calls[0]![0]).toBe("https://assets.example/original.png");
    expect(new Headers(f.fetcher.mock.calls[0]![1]?.headers).has("authorization")).toBe(false);
    expect(f.fetcher.mock.calls[1]![0]).toBe(`${baseUrl}/images/edits`);
    expect(JSON.parse(String(f.fetcher.mock.calls[1]![1]?.body))).toEqual({ model: input.model, prompt: input.prompt, n: 1, response_format: "url",
      images: [png, Buffer.from(other).toString("base64"), png, png] });
    expect(input).toEqual(saved);
  });
  it("reports a URL download failure as preparation failure without sending generation or credentials", async () => {
    const f = fixture();f.fetcher.mockImplementation(async () => new Response("missing", { status: 404 }));
    await expect(f.adapter.submit({ ...f.request(), operation: "image.edit", assets: [{ id: "a", kind: "image", url: "https://assets.example/missing.png" }] })).rejects.toThrow("素材准备失败，尚未提交生成");
    expect(f.fetcher).toHaveBeenCalledOnce();expect(f.fetcher.mock.calls[0]![1]?.method).not.toBe("POST");
  });
  it("rejects undeclared fields, invalid n, masks and unprepared/private/non-HTTPS references before submission", async () => {
    for (const parameters of [{ n: 129 }, { quality: "high" }, { background: "transparent" }, { output_format: "png" }, { mask: "x" }, { size: "0x12" }]) {
      const f = fixture();await expect(f.adapter.submit(f.request(parameters))).rejects.toThrow();expect(f.fetcher).not.toHaveBeenCalled();
    }
    for (const url of ["D:/local.png", "http://assets.example/a.png", "https://127.0.0.1/a.png", "data:image/png;base64,%%%%", ""]) {
      const f = fixture();await expect(f.adapter.submit({ ...f.request(), operation: "image.edit", assets: [{ id: "a", kind: "image", url }] })).rejects.toThrow("素材准备失败，尚未提交生成");expect(f.fetcher).not.toHaveBeenCalled();
    }
    const f = fixture();await expect(f.adapter.submit({ ...f.request(), operation: "image.edit", assets: [] })).rejects.toThrow("素材准备失败，尚未提交生成");
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it("keeps exact source, complete identity, current Key and manual/paid boundaries", async () => {
    expect(isTk1688GrokImageModel("grok-imagine-image-2.0@s230c825")).toBe(false);expect(isTk1688GrokImageModel("grok-imagine-video")).toBe(false);
    expect(isTk1688GrokImageConnection({ provider: "openai", config: { baseUrl: "https://other.example/v1" } }, TK1688_GROK_IMAGE_IDS[0])).toBe(false);
    for (const settings of [{ scannedModelIds: [] }, { scannedModelIds: undefined }, { supplierArchived: true }, { usage: "agent" }, { usage: "disabled" }, { modelScanStatus: "unauthorized" }]) {
      const f = fixture(undefined, settings);await expect(f.adapter.submit(f.request())).rejects.toThrow("权限");expect(f.fetcher).not.toHaveBeenCalled();expect(f.fallback.submit).not.toHaveBeenCalled();
    }
    for (const explicit of ["manual", "paid-test"] as const) {
      const f = fixture(undefined, {}, explicit);await f.adapter.submit(f.request({ quality: "high", n: 1 }));expect(f.fetcher.mock.calls[0]![0]).toBe(`${baseUrl}/user-images`);
      expect(JSON.parse(String(f.fetcher.mock.calls[0]![1]?.body))).toEqual({ model: TK1688_GROK_IMAGE_IDS[0], quality: "high" });
    }
    for (const metadata of [{ catalogMembershipVerified: false }, { canvasRunnable: false, canvasUnavailableReason: "disabled" },
      { canvasRunnable: false, canvasUnavailableReason: "not-returned" }]) {
      const f = fixture(), blocked = { ...f.old, metadata: { ...f.old.metadata, ...metadata } };
      expect(tk1688GrokImageModel(f.old.id, blocked)?.metadata?.canvasRunnable).toBe(false);
      const denied = fixture(undefined, { modelCatalogModels: [blocked] });
      await expect(denied.adapter.submit(denied.request())).rejects.toThrow("权限");expect(denied.fetcher).not.toHaveBeenCalled();
    }
  });
  it("does not resurrect old generic quality/n=4 after save, read and repeated projections", () => {
    const f = fixture();let model = tk1688GrokImageModel(f.old.id, f.old)!;
    for (let i = 0; i < 3; i++) {
      model = JSON.parse(JSON.stringify(model)) as ModelDescriptor;
      model = applyUserImageSizePresets(resolveImageModelContract({ provider: "openai", config: { baseUrl } }, normalizeTk1688CnyModel(normalizeTk1688ImageSizeContract(model))));
      expect(model.parameters?.find(p => p.key === "quality")).toBeUndefined();expect(model.parameters?.find(p => p.key === "n")?.max).toBe(128);
      expect(model.metadata?.tk1688ContractPending).toBeUndefined();expect(model.metadata?.generationVerified).toBe(false);
    }
  });
});
