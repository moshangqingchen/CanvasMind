import { describe, expect, it } from "vitest";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { normalizeRemainingVideoParameters, remainingVideoModel, remainingVideoRequestIssues, remainingVideoTransport } from "./remaining-video-contracts.js";
import { chentuDecemberOfferContract } from "./supplier-catalog.js";

const site = "https://tu.988236.xyz";
const context = { group: "视频模型", baseUrl: site };
const request = (model: string, parameters: Record<string, unknown>, assets: ProviderAssetInput[] = []): NormalizedRequest => ({
  model, prompt: "测试", operation: "video.generate", connectionId: "fixture", idempotencyKey: "offline", parameters, assets,
});
const reference = (kind: "image" | "video" | "audio", id: string): ProviderAssetInput => ({
  id, kind, mimeType: { image: "image/png", video: "video/mp4", audio: "audio/mpeg" }[kind], url: `https://assets.example/${id}`,
});
const issues = (r: NormalizedRequest) => remainingVideoRequestIssues("chentu", r, context).map(x => x.path);

describe("辰途视频模型分组的 HappyWan 线路", () => {
  it.each(["happywan-官", "happywan-线路2", "happywan-特价线路7"])("keeps %s scoped to its documented marketplace group", id => {
    const offer = chentuDecemberOfferContract(site, context.group, id);
    expect(offer).toMatchObject({ capability: "video", protocol: "openai-videos", limits: { maxInputImages: 50, maxInputVideos: 10, maxInputAudios: 10 } });
    expect(offer?.metadata?.canvasRunnable).not.toBe(true);
    expect(offer?.metadata?.generationVerified).toBe(false);
    expect(chentuDecemberOfferContract(site, "default", id)).toBeUndefined();
    expect(remainingVideoModel("chentu", id, undefined, { ...context, group: "default" })).toBeUndefined();
    expect(remainingVideoTransport("chentu", id, context)?.submit.path).toBe("/v1/videos");
  });

  it("preserves frame and reference roles on the official channel", () => {
    const first = { ...reference("image", "first"), role: "firstFrame" as const };
    const last = { ...reference("image", "last"), role: "lastFrame" as const };
    const frameRequest = request("happywan-官", { duration: 45, resolution: "720p" }, [first, last]);
    expect(issues(frameRequest)).toEqual([]);
    expect(normalizeRemainingVideoParameters("chentu", frameRequest, context)).toMatchObject({ seconds: 45, resolution: "720p", first_frame: first.url, last_frame: last.url });
    const video = reference("video", "video"), audio = reference("audio", "audio"), image = reference("image", "image");
    const refRequest = request("happywan-官", { duration: 4, resolution: "480p" }, [image, video, audio]);
    expect(issues(refRequest)).toEqual([]);
    expect(normalizeRemainingVideoParameters("chentu", refRequest, context)).toMatchObject({ reference_images: [image.url], reference_videos: [video.url], reference_audios: [audio.url] });
  });

  it("exposes and enforces route 2 timings for each resolution", () => {
    const duration = chentuDecemberOfferContract(site, context.group, "happywan-线路2")?.parameters?.find(p => p.key === "duration");
    expect(duration?.constraints).toEqual([{ when: [{ parameter: "resolution", values: ["720p"] }], max: 10 }, { when: [{ parameter: "resolution", values: ["1080p"] }], min: 5, max: 5 }]);
    for (const [size, good, bad] of [["480p", 20, 21], ["720p", 10, 11], ["1080p", 5, 4], ["1080p", 5, 6]] as const) {
      expect(issues(request("happywan-线路2", { resolution: size, duration: good }))).toEqual([]);
      expect(issues(request("happywan-线路2", { resolution: size, duration: bad }))).toContain("parameters.duration");
    }
  });

  it("keeps the exact declared route 7 reference limits and blocks unverified reference fields", () => {
    const id = "happywan-特价线路7", params = { duration: 2, resolution: "480p", aspect_ratio: "adaptive" };
    expect(issues(request(id, params))).toEqual([]);
    expect(normalizeRemainingVideoParameters("chentu", request(id, params), context)).toMatchObject({ seconds: 2, resolution: "480p", aspect_ratio: "adaptive" });
    for (const kind of ["image", "video", "audio"] as const) {
      expect(issues(request(id, params, [reference(kind, kind)]))).toContain("assets");
      expect(issues(request(id, { ...params, [`reference_${kind}s`]: [reference(kind, kind).url] }))).toContain("assets");
    }
  });
});
