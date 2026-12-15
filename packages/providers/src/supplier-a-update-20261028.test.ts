import { describe, expect, it, vi } from "vitest";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "203.0.113.10", family: 4 }]) }));
import { StaticConnectionResolver } from "./credentials.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import type { ModelDescriptor, NormalizedRequest, ProviderAssetInput, ResolvedProviderConnection } from "./contracts.js";
import { mikotoH3VideoModel, mikotoH3VideoRequestIssues, mikotoH3VideoTransport, normalizeMikotoH3VideoParameters } from "./mikoto-video-contract.js";
import { isMikotoAsyncImageContract } from "./mikoto-async-image-contract.js";
import { isSecureKlingScope, normalizeSecureKlingVideoParameters, secureKlingVideoModel, secureKlingVideoRequestIssues } from "./secure-kling-video-contract.js";
import { remainingVideoModel, remainingVideoTransport } from "./remaining-video-contracts.js";

const model: ModelDescriptor = { id: "gpt-image-2", name: "fixture", operations: ["image.generate", "image.edit"],
  parameters: [{ key: "n", label: "count", control: "number", min: 1, max: 4, valueType: "integer" }] };
const imageConfig: RestConnectorConfig = { auth: { type: "bearer" }, models: [model],
  submit: { path: "/v1/images/generations/async", method: "POST", bodyMode: "json", template: { n: 1 },
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } },
      { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      { target: "/n", source: { kind: "request", path: "$.parameters.n" }, omitIfUndefined: true }],
    response: { taskIdPath: "$.task_id", statusPath: "$.status" } },
  poll: { path: "/v1/images/tasks/{taskId}", method: "GET", bodyMode: "none", response: { statusPath: "$.status" } },
  output: { path: "$.result.data", kind: "image", urlPath: "url", base64Path: "b64_json" },
  statusMap: { running: "running", success: "succeeded", error: "failed" } };
const imageRequest: NormalizedRequest = { connectionId: "fixture", model: model.id, operation: "image.generate", prompt: "offline fixture", idempotencyKey: "offline", parameters: { n: 2 } };
const connection = (config = imageConfig): ResolvedProviderConnection => ({ id: "fixture", provider: "rest", apiKey: "offline-key", baseUrl: "https://api.mikoto.vip", settings: { connector: config } });
const asset = (kind: "image" | "video" | "audio", n: number): ProviderAssetInput => ({ id: `${kind}-${n}`, kind,
  ...(kind === "video" ? { durationSeconds: 3, width: 1280, height: 720 } : {}),
  mimeType: kind === "image" ? "image/png" : kind === "video" ? "video/mp4" : "audio/mp3", url: `https://media.example/${kind}-${n}` });

describe("Mikoto current image task receipts", () => {
  it("keeps the exact original id, all returned images and declared multi-image count", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "imgtask_original", status: "processing", expires_at: 1793059200 }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ task_id: "imgtask_original", status: "completed", image_url: "https://media.example/first.png",
        result: { data: [{ url: "https://media.example/first.png" }, { url: "https://media.example/second.png" }] } }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([connection()]), { fetch: fetcher });
    const original = structuredClone(imageRequest);
    const task = await adapter.submit(imageRequest);
    expect(task).toMatchObject({ providerTaskId: "imgtask_original", status: "running" });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ n: 2 });
    const done = await adapter.poll(task);
    expect(done.status).toBe("succeeded");
    expect(String(fetcher.mock.calls[1]![0])).toBe("https://api.mikoto.vip/v1/images/tasks/imgtask_original");
    expect(new Headers(fetcher.mock.calls[1]![1]?.headers).get("authorization")).toBe("Bearer offline-key");
    expect((await adapter.extractOutputs(done.result)).map(v => v.url)).toEqual(["https://media.example/first.png", "https://media.example/second.png"]);
    expect(imageRequest).toEqual(original);
  });
  it("uses the first-image convenience URL only when the full array is empty", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ task_id: "original", status: "completed", image_url: "https://media.example/fallback.png", result: { data: [] } }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([connection()]), { fetch: fetcher });
    expect(await adapter.extractOutputs((await adapter.submit(imageRequest)).result)).toEqual([{ kind: "image", url: "https://media.example/fallback.png" }]);
  });
  it("retains unknown-state task identity and never submits again", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "original", status: "processing" }))
      .mockResolvedValueOnce(Response.json({ id: "original", status: "provider_new_state" }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([connection()]), { fetch: fetcher });
    const task = await adapter.submit(imageRequest);
    await expect(adapter.poll(task)).rejects.toMatchObject({ details: { phase: "poll", retryable: false, providerTaskId: "original" } });
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(task.providerTaskId).toBe("original");
  });
  it("blocks a replacement credential before querying the accepted task", async () => {
    let c = connection();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ task_id: "original", status: "processing" }));
    const adapter = new GenericRestAdapter({ resolve: async () => c }, { fetch: fetcher });
    const task = await adapter.submit(imageRequest);
    c = { ...c, apiKey: "replacement-key" };
    await expect(adapter.poll(task)).rejects.toMatchObject({ details: { phase: "poll", kind: "authentication", providerTaskId: "original" } });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.stringify(task.result)).not.toContain("offline-key");
  });
  it("does not manufacture a task id or change Gemini's distinct task contract", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ status: "processing" }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([connection()]), { fetch: fetcher });
    await expect(adapter.submit(imageRequest)).rejects.toMatchObject({ details: { submissionMayHaveOccurred: true, retryable: false } });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(isMikotoAsyncImageContract(connection().baseUrl, { ...imageConfig, submit: { ...imageConfig.submit, path: "/v1beta/models/gemini:generateContent/async" }, poll: { path: "/v1beta/images/tasks/{taskId}" } })).toBe(false);
  });
});

describe("Mikoto H3 formal document", () => {
  it("archives nested MP4 URL arrays without treating thumbnails as video", async () => {
    const id = "minimax-h3-video", desc = mikotoH3VideoModel(id)!;
    const config = { ...imageConfig, models: [desc] };
    const c = { ...connection(config), settings: { connector: config, accountKeyGroupId: "43", accountKeyGroup: "minimax h3", scannedModelIds: [id] } };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ code: 200, data: { id: "h3_original" } }))
      .mockResolvedValueOnce(Response.json({ code: 200, data: { status: "completed", result: { images: [{ url: ["https://media.example/poster.png", "https://api.mikoto.vip/generated-video/original.mp4"] }] } } }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([c]), { fetch: fetcher });
    const task = await adapter.submit({ ...imageRequest, model: id, operation: "video.generate", parameters: { duration: 4, resolution: "2K" } });
    expect(task.providerTaskId).toBe("h3_original");
    const state = await adapter.poll(task);
    expect(await adapter.extractOutputs(state.result)).toEqual([{ kind: "video", mimeType: "video/mp4", url: "https://api.mikoto.vip/generated-video/original.mp4" }]);
    expect(desc.metadata?.resultRetention).toMatchObject({ seconds: 21600, certainty: "supplier-declared" });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ resolution: "2k" });
  });
  it("uses independent 9/3/3 bounds and refuses local/data material aliases", () => {
    const r = { ...imageRequest, model: "minimax-h3-video", operation: "video.generate" as const,
      parameters: { duration: 15, resolution: "2K" }, assets: [...Array.from({ length: 9 }, (_, i) => asset("image", i)), ...Array.from({ length: 3 }, (_, i) => asset("video", i)), ...Array.from({ length: 3 }, (_, i) => asset("audio", i))] };
    expect(mikotoH3VideoRequestIssues(r)).toEqual([]);
    expect(normalizeMikotoH3VideoParameters(r).resolution).toBe("2k");
    expect(mikotoH3VideoRequestIssues({ ...r, assets: [], parameters: { audios: ["data:audio/mp3;base64,AAE="] } })).not.toEqual([]);
    expect(mikotoH3VideoTransport(r.model)?.pollIntervalMs).toBe(5000);
  });
});

describe("Secure Kling exact scope and material conditions", () => {
  const request = (parameters: Record<string, unknown> = {}, assets: ProviderAssetInput[] = []): NormalizedRequest => ({ ...imageRequest, model: "kling-video-v4", operation: "video.generate", parameters, assets });
  it("keeps stable67's narrower source restriction without granting another group", () => {
    for (const id of ["61", "67", "68"]) expect(isSecureKlingScope("kling-video-v4", { baseUrl: "https://token.secure-skill.com/v1", officialGroupId: id })).toBe(true);
    expect(isSecureKlingScope("kling-video-v4", { baseUrl: "https://token.secure-skill.com/v1", officialGroupId: "66" })).toBe(false);
    expect(secureKlingVideoRequestIssues(request({ duration: 3 }), { officialGroupId: "61" })).toEqual([]);
    expect(secureKlingVideoRequestIssues(request({ duration: 3 }), { officialGroupId: "67" })).not.toEqual([]);
    expect(secureKlingVideoModel(undefined, { officialGroupId: "67" }).parameters?.find(f => f.key === "duration")).toMatchObject({ min: 4, max: 30, default: 10 });
    expect(normalizeSecureKlingVideoParameters(request({ duration: 4, seconds: 9 }))).toEqual({ duration: 4 });
  });
  it("keeps omitted ratio mode-sensitive and sends explicit false audio only in mixed mode", () => {
    const onlyImages = request({}, [asset("image", 0)]);
    expect(normalizeSecureKlingVideoParameters(onlyImages)).toMatchObject({ duration: 10 });
    expect(normalizeSecureKlingVideoParameters(onlyImages)).not.toHaveProperty("ratio");
    expect(secureKlingVideoRequestIssues(request({ ratio: "auto" }, onlyImages.assets))).not.toEqual([]);
    const mixed = request({ ratio: "auto", enable_audio: false }, [asset("video", 0)]);
    expect(secureKlingVideoRequestIssues(mixed)).toEqual([]);
    expect(normalizeSecureKlingVideoParameters(mixed)).toMatchObject({ ratio: "auto", enable_audio: false });
    expect(secureKlingVideoRequestIssues(request({ enable_audio: true, keep_original_sound: true }, mixed.assets))).not.toEqual([]);
    expect(secureKlingVideoRequestIssues(request({ enable_audio: "false" }, mixed.assets))).not.toEqual([]);
  });
  it("validates per-kind and combined media bounds, retaining all original choices", () => {
    const assets = [...Array.from({ length: 10 }, (_, i) => asset("image", i)), ...Array.from({ length: 5 }, (_, i) => asset("video", i))];
    const valid = request({ duration: 30, resolution: "1080p", ratio: "21:9" }, assets), before = structuredClone(valid);
    expect(secureKlingVideoRequestIssues(valid)).toEqual([]);
    expect(secureKlingVideoRequestIssues({ ...valid, assets: [...assets, asset("video", 3)] })).not.toEqual([]);
    expect(valid).toEqual(before);
    expect(secureKlingVideoRequestIssues(request({ duration: 31 }))).not.toEqual([]);
    expect(secureKlingVideoRequestIssues(request({ size: "854x480" }))).not.toEqual([]);
  });
  it("keeps a real JSON false value through the complete REST adapter", async () => {
    const context = { baseUrl: "https://token.secure-skill.com/v1", officialGroupId: "61" };
    const desc = remainingVideoModel("secure", "kling-video-v4", undefined, context)!;
    const transport = remainingVideoTransport("secure", desc.id, context)!;
    const config: RestConnectorConfig = { ...imageConfig, models: [desc], ...transport, submit: transport.submit!, output: transport.output! };
    const c = { ...connection(config), baseUrl: context.baseUrl, settings: { connector: config, accountKeyGroupId: "61", scannedModelIds: [desc.id] } };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "kling_original", status: "queued" }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([c]), { fetch: fetcher });
    await adapter.submit(request({ enable_audio: false }, [asset("video", 0)]));
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ duration: 10, enable_audio: false });
  });
});

describe("Jijiu historical music compatibility", () => {
  const musicRequest: NormalizedRequest = { ...imageRequest, model: "suno-v6-mini", operation: "music.generate", parameters: { n: 1 } };
  function musicConnection(): ResolvedProviderConnection {
    // A previously saved row remains readable but cannot reopen new music submission.
    return { ...connection(), baseUrl: "https://newapi.jijiucanvas.com/v1", settings: {
      accountKeyGroup: "音频音乐生成模型", scannedModelIds: [musicRequest.model],
      connector: { ...imageConfig, models: [{ id: musicRequest.model!, name: musicRequest.model!, operations: ["chat"] }] },
    } };
  }
  it("retains two historical original m4a links without a submission or fabricated asynchronous poll", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([musicConnection()]), { fetch: fetcher });
    const archived = { connectionId: musicRequest.connectionId, config: { ...imageConfig, poll: undefined,
      output: { kind: "audio" as const, path: "$.jijiuMusicOutputs", urlPath: "url", defaultMimeType: "audio/mp4" } },
      remote: { data: [{ url: "https://media.example/song-one.m4a" }, { download_url: "https://media.example/song-two.m4a" }] } };
    const before = structuredClone(archived);
    expect(await adapter.extractOutputs(archived)).toEqual([
      { kind: "audio", mimeType: "audio/mp4", url: "https://media.example/song-one.m4a" },
      { kind: "audio", mimeType: "audio/mp4", url: "https://media.example/song-two.m4a" },
    ]);
    expect(archived).toEqual(before);
    expect(archived.config.poll).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects retired music before submit and keeps current image empty receipts non-retryable", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [{ message: { content: "No output" } }] }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([musicConnection()]), { fetch: fetcher });
    await expect(adapter.submit(musicRequest)).rejects.toThrow(/音乐生成功能已移除/);
    expect(fetcher).not.toHaveBeenCalled();
    const synchronous: RestConnectorConfig = { models: [model], auth: { type: "none" },
      submit: { path: "/generate", method: "POST", bodyMode: "json", template: {} },
      output: { path: "$.data", kind: "image", urlPath: "url", requireOutput: true } };
    const images = new GenericRestAdapter(new StaticConnectionResolver([
      { ...connection(synchronous), baseUrl: "https://media-provider.example" },
    ]), { fetch: fetcher });
    await expect(images.submit(imageRequest)).rejects.toMatchObject({ details: { submissionMayHaveOccurred: true, retryable: false } });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("POST");
  });
});
