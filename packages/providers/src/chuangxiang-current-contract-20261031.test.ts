import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { StaticConnectionResolver } from "./credentials.js";
import { AutoInterfaceAdapter } from "./auto-interface-adapter.js";
import { OpenAIImageAdapter } from "./openai.js";
import { chuangxiangVideoModel, normalizeChuangxiangVideoParameters, validateChuangxiangVideoRequest } from "./chuangxiang-video-contract.js";
import { chuangxiangWanBillingSeconds } from "./chuangxiang-wan-video-contract.js";

type Capability = { min_duration: number; max_duration: number; default_duration: number; durations?: number[];
  resolutions: string[]; default_resolution: string; max_count: number; max_reference_images: number;
  max_reference_videos?: number; max_reference_audios?: number; rules: string[]; parameters: { name: string }[] };
const captured = JSON.parse(fs.readFileSync(new URL("./fixtures/chuangxiang-video-contract-20261031.json", import.meta.url), "utf8")) as {
  models: { id: string; capabilities: Capability }[];
};
const asset = (kind: "image" | "video" | "audio", id = kind): ProviderAssetInput => ({ id, kind, mimeType: `${kind}/sample`, url: `https://assets.example/${id}`, durationSeconds: 3 });
const request = (model: string, parameters: Record<string, unknown> = {}, assets: ProviderAssetInput[] = []): NormalizedRequest => ({
  connectionId: "cx", idempotencyKey: "offline-only", operation: "video.generate", prompt: "Offline contract", model, parameters, assets,
});
function fixture(id: string, group = "27", origin = "https://vapi.chuangxiangai.asia") {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => Response.json(init?.method === "POST"
    ? { request_id: "original-task", status: "queued" }
    : { request_id: "original-task", status: "completed", data: [{ url: "https://assets.example/result.mp4" }] }));
  const resolver = new StaticConnectionResolver([{ id: "cx", provider: "openai", baseUrl: origin, apiKey: "offline-key", settings: {
    baseUrl: origin, accountKeyGroupId: group, accountKeyGroup: "视频", usage: "canvas", scannedModelIds: [id], modelScanStatus: "live",
    modelCatalogModels: [chuangxiangVideoModel(id)],
  } }]);
  return { adapter: new AutoInterfaceAdapter(resolver, new OpenAIImageAdapter(resolver, { fetch: fetcher }), { fetch: fetcher }), fetcher };
}

describe("October 31 Chuangxiang exact public video contracts", () => {
  it.each(captured.models)("projects current $id bounds, defaults, limits and valid requests", ({ id, capabilities: c }) => {
    const model = chuangxiangVideoModel(id), duration = model.parameters?.find(p => p.key === "duration");
    expect(model.metadata).toMatchObject({ videoMinDuration: c.min_duration, videoMaxDuration: c.max_duration, videoSupportedResolutions: c.resolutions });
    expect(duration?.default).toBe(c.default_duration);
    expect(model.parameters?.find(p => p.key === "resolution")?.default).toBe(c.default_resolution);
    expect(model.parameters?.find(p => p.key === "n")?.max).toBe(c.max_count);
    expect(model.metadata?.videoReferenceImageLimit).toBe(c.max_reference_images);
    if (c.max_reference_videos !== undefined) expect(model.limits?.maxInputVideos).toBe(c.max_reference_videos);
    if (c.max_reference_audios !== undefined) expect(model.limits?.maxInputAudios).toBe(c.max_reference_audios);
    const refs = id.startsWith("omni-v2v") ? [asset("video")] : [];
    const input = request(id, { duration: c.default_duration, resolution: c.default_resolution }, refs);
    expect(validateChuangxiangVideoRequest(input)).toEqual([]);
    for (const invalid of [-1, c.min_duration - 1, c.max_duration + 1])
      expect(validateChuangxiangVideoRequest({ ...input, parameters: { ...input.parameters, duration: invalid } })).toContainEqual(expect.objectContaining({ path: "parameters.duration" }));
    if (c.durations) expect(duration?.options?.map(o => o.value)).toEqual(c.durations);
  });

  it.each(["gv5-grok-imagine-1.5", "mm4-minimax-h3", "sd16-seedance-2.5-3", "sd8-seedance-2.0-mini", "sd8-seedance-2.5"])("submits and resumes exact %s through the real adapter", async id => {
    const c = captured.models.find(m => m.id === id)!.capabilities, f = fixture(id);
    const refs = [asset("image"), ...(c.max_reference_videos ? [asset("video")] : []), ...(c.max_reference_audios ? [asset("audio")] : [])];
    const input = request(id, { duration: c.default_duration, resolution: c.default_resolution, ...(id === "sd16-seedance-2.5-3" ? { generate_audio: false } : {}) }, refs), before = structuredClone(input);
    const task = await f.adapter.submit(input);
    expect(input).toEqual(before);
    expect(f.fetcher).toHaveBeenCalledOnce();
    const [url, init] = f.fetcher.mock.calls[0]!;
    expect(String(url)).toBe("https://vapi.chuangxiangai.asia/v1/videos/generations");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer offline-key");
    expect(JSON.parse(String(init?.body))).toEqual({ model: id, prompt: input.prompt, ...input.parameters, n: 1,
      reference_image_urls: [asset("image").url], ...(c.max_reference_videos ? { reference_videos: [asset("video").url] } : {}),
      ...(c.max_reference_audios ? { reference_audios: [asset("audio").url] } : {}) });
    const state = await f.adapter.poll(JSON.parse(JSON.stringify(task)));
    expect(state.status).toBe("succeeded");
    expect(String(f.fetcher.mock.calls[1]![0])).toBe("https://vapi.chuangxiangai.asia/v1/videos/generations/original-task");
    expect(await f.adapter.extractOutputs(state.result)).toMatchObject([{ kind: "video", url: "https://assets.example/result.mp4" }]);
    expect(f.fetcher.mock.calls.filter(([, call]) => call?.method === "POST")).toHaveLength(1);
  });

  it("preserves old WAN automatic values while rejecting them before submission and quotation", async () => {
    const id = "wan3.0-video-720p", f = fixture(id), input = request(id, { duration: -1 });
    expect(normalizeChuangxiangVideoParameters(input).duration).toBe(-1);
    await expect(f.adapter.submit(input)).rejects.toThrow();
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(chuangxiangWanBillingSeconds(id, { duration: -1, has_reference_video: false })).toBeUndefined();
    expect(chuangxiangWanBillingSeconds(id, { duration: 8, has_reference_video: false })).toBe(8);
    expect(chuangxiangVideoModel(id).parameters?.find(p => p.key === "duration")?.options?.some(o => o.value === -1)).toBe(false);
  });

  it("enforces first-only GV5, required Omni video and updated SD17 discrete durations", () => {
    const first = { ...asset("image"), role: "firstFrame" as const }, last = { ...asset("image", "last"), role: "lastFrame" as const };
    expect(validateChuangxiangVideoRequest(request("gv5-grok-imagine-1.5", { duration: 5 }, [first]))).toEqual([]);
    for (const refs of [[first, last], [first, asset("image")]]) expect(validateChuangxiangVideoRequest(request("gv5-grok-imagine-1.5", { duration: 5 }, refs))).not.toEqual([]);
    expect(chuangxiangVideoModel("gv5-grok-imagine-1.5").metadata).toMatchObject({ supportsFirstLastFrames: true, supportsLastFrame: false });
    expect(validateChuangxiangVideoRequest(request("omni-v2v", { duration: 10 }, [asset("image")]))).not.toEqual([]);
    expect(chuangxiangVideoModel("sd17-seedance-2.5-3").parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual([5, 10, 15]);
    expect(validateChuangxiangVideoRequest(request("sd17-seedance-2.5-3", { duration: 30 }))).not.toEqual([]);
  });
});
