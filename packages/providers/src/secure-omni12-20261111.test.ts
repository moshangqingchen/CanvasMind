import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { GenericRestAdapter } from "./rest.js";
import { normalizeRemainingVideoParameters, remainingVideoModel, remainingVideoRequestIssues, remainingVideoTransport, secureOmni12BillingSeconds } from "./remaining-video-contracts.js";

const id = "omni-1.2-flash", context = { group: "veo&omni视频", officialGroupId: "14", currentKeyModelIds: [id] };
const request = (parameters: Record<string, unknown> = {}, assets: ProviderAssetInput[] = []): NormalizedRequest => ({ connectionId: "offline", model: id, operation: "video.generate", prompt: "offline fixture", idempotencyKey: "offline-only", parameters, assets });
const image = (n: number): ProviderAssetInput => ({ id: `image${n}`, kind: "image", mimeType: "image/png", url: `https://assets.example/original${n}.png` });
const video: ProviderAssetInput = { id: "video", kind: "video", mimeType: "video/mp4", url: "https://assets.example/source.mp4", durationSeconds: 27.4 };

describe("Secure exact Omni1.2 and shared current full IDs", () => {
  it("keeps the independent3–15 range,7 images and per-second identity on stable14", () => {
    const m = remainingVideoModel("secure", id, undefined, context)!;
    expect(m.parameters?.find(p => p.key === "duration")).toMatchObject({ control: "number", min: 3, max: 15, default: 8 });
    expect(m.limits).toMatchObject({ maxInputImages: 7, maxInputVideos: 1, maxTotalInputVideoDurationSeconds: 30 });
    expect(m.metadata).toMatchObject({ billingUnit: "second", videoContractCheckedAt: "2026-11-11" });
    for (const duration of [3, 15]) expect(remainingVideoRequestIssues("secure", request({ duration }, [image(1)]), context)).toEqual([]);
    for (const duration of [2, 16, 20, 30, 40]) expect(remainingVideoRequestIssues("secure", request({ duration }), context)).toContainEqual(expect.objectContaining({ path: "parameters.duration" }));
    expect(remainingVideoModel("secure", id, undefined, { ...context, officialGroupId: "999" })).toBeUndefined();
    expect(remainingVideoModel("secure", "veo_fast", undefined, { group: "flow-大户", officialGroupId: "47" })).toBeDefined();
    expect(remainingVideoRequestIssues("secure", request({}, Array.from({ length: 8 }, (_, n) => image(n))), context)).toContainEqual(expect.objectContaining({ path: "assets" }));
  });

  it("serializes the original model,Job task and normalized documented fields once", async () => {
    const input = request({ seconds: "15s", aspectRatio: "portrait", resolution: "360" }, [image(1), image(2)]), before = structuredClone(input);
    expect(remainingVideoRequestIssues("secure", input, context)).toEqual([]);
    const parameters = normalizeRemainingVideoParameters("secure", input, context);
    expect(parameters.generationConfig).toEqual({ videoConfig: { duration: 15, aspectRatio: "9:16", resolution: "360p" } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "job-original", status: "queued" })).mockResolvedValueOnce(Response.json({ id: "job-original", status: "completed", video_url: "https://assets.example/result.mp4" }));
    const m = remainingVideoModel("secure", id, undefined, context)!;
    const transport = remainingVideoTransport("secure", id, context)!;
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "offline", provider: "rest", apiKey: "fixture", baseUrl: "https://token.secure-skill.com", settings: {} }]),
      { fetch: fetcher, config: { models: [m], ...transport } as never });
    const task = await adapter.submit({ ...input, parameters });
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://token.secure-skill.com/v1/jobs");
    const body = JSON.parse(String(fetcher.mock.calls[0]![1]?.body));
    expect(body).toMatchObject({ model: id, generationConfig: parameters.generationConfig });
    expect(body.messages[0].content.slice(1).map((item: { image_url: { url: string } }) => item.image_url.url)).toEqual(input.assets!.map(a => a.url));
    expect(body).not.toHaveProperty("duration");
    const done = await adapter.poll(task);
    expect(done).toMatchObject({ providerTaskId: "job-original", status: "succeeded" });
    expect(String(fetcher.mock.calls[1]![0])).toBe("https://token.secure-skill.com/v1/jobs/job-original");
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(input).toEqual(before);
  });

  it("edits the original video without an invented duration and retains invalid saved input", () => {
    const input = request({ resolution: "1080p" }, [video]), before = structuredClone(input);
    expect(remainingVideoRequestIssues("secure", input, context)).toEqual([]);
    expect(normalizeRemainingVideoParameters("secure", input, context)).toMatchObject({ video_url: video.url, generationConfig: { videoConfig: { aspectRatio: "16:9", resolution: "1080p" } } });
    expect(normalizeRemainingVideoParameters("secure", input, context).generationConfig).not.toHaveProperty("videoConfig.duration");
    expect(remainingVideoRequestIssues("secure", request({ duration: 8 }, [video]), context)).toContainEqual(expect.objectContaining({ path: "parameters.duration" }));
    expect(remainingVideoRequestIssues("secure", request({ duration: "auto" }, [video]), context)).toEqual([]);
    for (const invalid of [{ ...video, durationSeconds: 31 }, { ...video, durationSeconds: undefined }])
      expect(remainingVideoRequestIssues("secure", request({}, [invalid as ProviderAssetInput]), context)).toContainEqual(expect.objectContaining({ path: "assets" }));
    expect(input).toEqual(before);
  });

  it("quotes actual source seconds only from the same documented model and complete preview facts", () => {
    const model = remainingVideoModel("secure", id, undefined, context)!;
    expect(secureOmni12BillingSeconds(model, { duration: 15, has_reference_video: false })).toBe(15);
    expect(secureOmni12BillingSeconds(model, { generationConfig: { videoConfig: { duration: "15s" } }, has_reference_video: false })).toBe(15);
    expect(secureOmni12BillingSeconds(model, { duration: "auto", has_reference_video: true, reference_video_seconds: 27.4, reference_video_count: 1 })).toBe(27.4);
    for (const p of [{ has_reference_video: true }, { has_reference_video: true, reference_video_seconds: 31 },
      { has_reference_video: true, reference_video_seconds: 27.4, duration: 8 }, { has_reference_video: true, reference_video_seconds: 27.4, reference_video_count: 2 },
      { has_reference_video: true, reference_video_seconds: 27.4, generationConfig: { videoConfig: { duration: 8 } } },
      { duration: 15, seconds: 3, has_reference_video: false }]) expect(secureOmni12BillingSeconds(model, p)).toBeUndefined();
    expect(secureOmni12BillingSeconds({ ...model, metadata: { ...model.metadata, supplier: "other" } }, { duration: 8 })).toBeUndefined();
  });

  it("keeps conflicting aliases and VEO options visible to validation", () => {
    expect(remainingVideoRequestIssues("secure", request({ duration: 3, seconds: "3s", aspect_ratio: "9:16", ratio: "portrait", resolution: "720" }), context)).toEqual([]);
    for (const p of [{ duration: 3, seconds: 15 }, { aspect_ratio: "16:9", generationConfig: { videoConfig: { aspectRatio: "9:16" } } },
      { resolution: "720p", generationConfig: { videoConfig: { resolution: "1080p" } } }, { quality: "quality" }, { stream: true }, { resolution: "4k" }]) {
      const input = request(p), before = structuredClone(input);
      expect(remainingVideoRequestIssues("secure", input, context).length).toBeGreaterThan(0);
      expect(input).toEqual(before);
    }
    expect(remainingVideoModel("secure", "omni", undefined, context)?.metadata?.videoDurationValues).toEqual([4, 6, 8, 10, 20, 30, 40]);
  });

  it.each(["wan-3.0-video", "wan3.0-vedio-deal", "wan3.0-video-prime-1080"])("keeps Chentu's documented directory full ID %s and open input", model => {
    const m = remainingVideoModel("chentu", model)!;
    expect(m.id).toBe(model);
    expect(m.metadata?.videoContractCheckedAt).toBe("2026-11-11");
    const input = { ...request({ duration: 17, resolution: "native-open-value", ratio: "7:5" }), model };
    expect(remainingVideoRequestIssues("chentu", input)).toEqual([]);
    expect(normalizeRemainingVideoParameters("chentu", input)).toMatchObject(input.parameters!);
  });
});
