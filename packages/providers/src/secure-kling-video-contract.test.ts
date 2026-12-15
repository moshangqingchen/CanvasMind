import { describe, expect, it, vi } from "vitest";
import type { ModelDescriptor, NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { StaticConnectionResolver } from "./credentials.js";
import { createDefaultProviderRegistry } from "./registry.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import { isSecureKlingScope, secureKlingVideoModel, secureKlingVideoTransport } from "./secure-kling-video-contract.js";

const modelId = "kling-video-v4", baseUrl = "https://token.secure-skill.com/v1";
const video = (id = "video", extra: Partial<ProviderAssetInput> = {}): ProviderAssetInput => ({ id, kind: "video", mimeType: "video/mp4", url: `https://media.example/${id}.mp4`, durationSeconds: 3, width: 1280, height: 720, ...extra });
const request = (parameters: Record<string, unknown> = {}, assets: ProviderAssetInput[] = []): NormalizedRequest => ({ connectionId: "fixture", model: modelId, operation: assets.length ? "video.image-to-video" : "video.generate", prompt: "Offline contract fixture", idempotencyKey: "offline-kling", parameters, assets });
function adapter(group: string, fetcher: typeof fetch, rest = false) {
  const current: ModelDescriptor = { id: modelId, name: modelId, operations: ["video.generate", "video.image-to-video"], metadata: { videoReferenceAudioLimit: 3 } };
  const native = secureKlingVideoTransport();
  const connector: RestConnectorConfig = { auth: { type: "bearer" }, models: [current], submit: native.submit!, output: native.output!, ...native };
  const resolver = new StaticConnectionResolver([{ id: "fixture", provider: rest ? "rest" : "openai", baseUrl, apiKey: "offline-original-key", settings: { ...(rest ? { connector } : {}), usage: "canvas", accountKeyGroupId: group, scannedModelIds: [modelId], modelScanStatus: "live", modelCatalogModels: [current] } }]);
  return rest ? new GenericRestAdapter(resolver, { fetch: fetcher }) : createDefaultProviderRegistry(resolver, { fetch: fetcher }).get("openai");
}

describe("Secure current Kling reference contract", () => {
  it("covers the documented stable groups and replaces stale audio capabilities", () => {
    for (const group of ["61", "67", "68", "77"]) expect(isSecureKlingScope(modelId, { baseUrl, officialGroupId: group })).toBe(true);
    for (const context of [{ baseUrl, officialGroupId: "66" }, { baseUrl: "https://other.example", officialGroupId: "68" }, { baseUrl, officialGroupId: "68", manualProtocol: true }]) expect(isSecureKlingScope(modelId, context)).toBe(false);
    const model = secureKlingVideoModel(undefined, { officialGroupId: "68" });
    expect(model.inputKinds).not.toContain("audio");
    expect(model.limits).toMatchObject({ maxInputImages: 10, maxInputVideos: 5, maxInputAudios: 0, maxInputAssets: 15, maxInputVideoDurationSeconds: 30, maxTotalInputVideoDurationSeconds: 30 });
    for (const key of ["enable_audio", "keep_original_sound"]) expect(model.parameters?.find(p => p.key === key)?.options).toEqual([{ label: "关闭", value: false }]);
    expect(model.metadata).toMatchObject({ videoReferenceAudioLimit: 0, videoReferenceVideoMinDimension: 700, videoReferenceVideoMaxDimension: 4553, videoReferenceVideoMaxPixels: 8294400, generationVerified: false });
  });

  it.each([false, true])("submits group68 JSON and retains the original task, Key and upstream result; REST=%s", async rest => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "original-kling-task", status: "queued" }))
      .mockResolvedValueOnce(Response.json({ id: "original-kling-task", status: "completed", output: [{ url: "https://upstream.example/original.mp4" }] }));
    const provider = adapter("68", fetcher, rest), input = request({ duration: 30, resolution: "1080p", ratio: "auto", enable_audio: false, keep_original_sound: false }, [video()]), before = structuredClone(input);
    expect((await provider.validate(input)).valid).toBe(true);
    const task = await provider.submit(input), done = await provider.poll(task);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([baseUrl + "/videos", baseUrl + "/videos/original-kling-task"]);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ model: modelId, prompt: input.prompt, duration: 30, resolution: "1080p", ratio: "auto", enable_audio: false, keep_original_sound: false, media: [{ type: "reference_video", url: input.assets![0]!.url }] });
    expect(done.status).toBe("succeeded");
    expect(await provider.extractOutputs(done.result)).toMatchObject([{ kind: "video", url: "https://upstream.example/original.mp4" }]);
    for (const call of fetcher.mock.calls) expect(new Headers(call[1]?.headers).get("authorization")).toBe("Bearer offline-original-key");
    expect(input).toEqual(before);
  });

  const invalid = [
    request({ audio_url: "https://media.example/a.wav" }), request({ audio_urls: ["https://media.example/a.wav"] }), request({ audios: ["https://media.example/a.wav"] }),
    request({ media: [{ type: "reference_audio", url: "https://media.example/a.wav" }] }),
    request({}, [{ id: "audio", kind: "audio", mimeType: "audio/wav", url: "https://media.example/a.wav" }]),
    ...["enable_audio", "keep_original_sound"].flatMap(key => [request({ [key]: true }), request({ [key]: "false" }, [video()])]),
    ...[{ durationSeconds: 2.9 }, { durationSeconds: 30.1 }, { durationSeconds: undefined }, { width: 699 }, { height: 699 }, { width: 4554 }, { height: 4554 }, { width: 3000, height: 3000 }, { width: undefined }, { height: undefined }].map(facts => request({}, [video("bad", facts)])),
    request({}, [video("one", { durationSeconds: 16 }), video("two", { durationSeconds: 15 })]),
    request({}, Array.from({ length: 6 }, (_, i) => video(String(i)))),
    request({}, Array.from({ length: 11 }, (_, i) => ({ id: String(i), kind: "image" as const, mimeType: "image/png", url: `https://media.example/${i}.png` }))),
  ];
  it.each(invalid)("rejects invalid audio, duration, dimensions and counts before any fetch (%#)", async input => {
    for (const rest of [false, true]) { const fetcher = vi.fn<typeof fetch>(), provider = adapter("68", fetcher, rest), before = structuredClone(input);
      expect((await provider.validate(input)).valid).toBe(false);await expect(provider.submit(input)).rejects.toThrow();expect(fetcher).not.toHaveBeenCalled();expect(input).toEqual(before); }
  });

  it("sends the 4K tier on group 77 and checks actual key membership", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "test-task", status: "queued" }));
    const input = request({ resolution: "4K" });
    expect(isSecureKlingScope(modelId, { baseUrl, officialGroupId: "77", currentKeyModelIds: [] })).toBe(false);
    expect((await adapter("68", fetcher).validate(input)).valid).toBe(false);
    expect(secureKlingVideoModel(undefined, { officialGroupId: "77" }).metadata?.videoSupportedResolutions).toEqual(["720p", "1080p", "4k"]);
    await adapter("77", fetcher).submit(input);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({ model: modelId, resolution: "4k" });
  });

  it("allows exact source boundaries and raw public-video aliases without inventing probe fields", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "raw-url-task", status: "queued" })), provider = adapter("68", fetcher);
    for (const facts of [{ durationSeconds: 3, width: 700, height: 700 }, { durationSeconds: 30, width: 3840, height: 2160 }, { durationSeconds: 3, width: 4553, height: 700 }]) expect((await provider.validate(request({}, [video("boundary", facts)]))).valid).toBe(true);
    const assets = [...Array.from({ length: 10 }, (_, i) => ({ id: `i${i}`, kind: "image" as const, mimeType: "image/png", url: `https://media.example/${i}.png` })), ...Array.from({ length: 5 }, (_, i) => video(String(i)))];
    expect((await provider.validate(request({}, assets))).valid).toBe(true);
    const input = request({ videos: ["https://media.example/original.mp4"], enable_audio: false });await provider.submit(input);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ model: modelId, prompt: input.prompt, duration: 10, enable_audio: false, media: [{ type: "reference_video", url: "https://media.example/original.mp4" }] });
  });
});
