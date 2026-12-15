import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { cangyuanVideoModel, cangyuanVideoTransport, isCangyuanVideoRequest, normalizeCangyuanVideoParameters, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { decemberVideoContracts } from "./cangyuan-video-contracts-december.js";

const origin = "https://ai.cangyuansuanli.cn";
const image = "https://assets.example/reference.png";
const video = "https://assets.example/reference.mp4";
const audio = "https://assets.example/reference.mp3";
const request = (model: string, parameters: Record<string, unknown>): NormalizedRequest => ({
  model, parameters, operation: "video.generate", connectionId: "offline", prompt: "示例", idempotencyKey: "offline",
});
const model = (id: string) => cangyuanVideoModel({ id, name: id, operations: [], metadata: { canvasRunnable: false } });
const paths = (id: string, parameters: Record<string, unknown>) => validateCangyuanVideoRequest(request(id, parameters)).map(issue => issue.path);

describe("沧元 12 月 2 日视频接口与广场", () => {
  it.each(Object.keys(decemberVideoContracts))("%s uses its own source, keeps Key permission, and maps only published fields", id => {
    const contract = decemberVideoContracts[id]!;
    const descriptor = model(id);
    expect(contract.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(descriptor.metadata).toMatchObject({
      canvasRunnable: false, documentationUrl: `${origin}/docs-static/models/${id}.json`,
      videoContractSourceLastReviewed: contract.sourceLastReviewed, videoContractDocumentSha256: contract.sourceSha256,
    });
    const transport = cangyuanVideoTransport(id)!;
    expect(transport.submit).toMatchObject({ path: "/v1/videos", method: "POST" });
    expect(transport.submit?.mappings?.map(m => m.target)).toEqual(["/model", "/prompt", ...contract.fields.map(f => `/${f}`)]);
    expect(transport.poll).toMatchObject({ path: "/v1/videos/{taskId}", method: "GET" });
    expect(isCangyuanVideoRequest(id, "https://example.org")).toBe(false);
  });

  it("keeps similarly named MAGI models, native metadata, audio accompaniment and pending documents separate", () => {
    expect(model("MAGI-2").metadata).toMatchObject({ videoReferenceVideoLimit: 3, videoContractSourceLastReviewed: "2026-11-30" });
    expect(model("sd10-magi-2").metadata).toMatchObject({ videoReferenceVideoLimit: 5, nativePolicy: "native", videoContractSourceLastReviewed: "2026-11-26" });
    expect(paths("MAGI-2", { duration: 4, resolution: "480p" })).toEqual(["parameters.duration", "parameters.resolution"]);
    expect(paths("sd10-magi-2", { duration: 4, resolution: "480p" })).toEqual([]);
    const input = { duration: 4, resolution: "1080p", reference_audios: [audio] };
    expect(paths("sd28-magi-2", input)).toEqual(["assets"]);
    expect(paths("sd28-magi-2", { ...input, reference_videos: [video] })).toEqual([]);
    expect(paths("sd28-magi-2", { ...input, reference_image_urls: [image] })).toEqual([]);
    for (const id of ["magi-2", "sd15-seedance-2.0-2", "mu1-muse-podcast", "topaz-video-upscale"]) expect(decemberVideoContracts[id]).toBeUndefined();
  });

  it("keeps HappyWan TE limits, first-frame modes and zero-valued flags scoped to each full ID", () => {
    for (const id of ["happywan-TE", "happywan-prime-TE"]) {
      expect(paths(id, { duration: 45, resolution: "1080P" })).toEqual([]);
      expect(paths(id, { duration: 2, first_image_url: image })).toEqual(expect.arrayContaining(["parameters.duration", "assets"]));
    }
    const params = { duration: 2, resolution: "480P", first_image_url: image, seed: 0, generate_audio: false, watermark: false, prompt_extend: false };
    expect(paths("happywan-TE-s", params)).toEqual([]);
    expect(normalizeCangyuanVideoParameters(request("happywan-TE-s", params))).toEqual(params);
    expect(paths("happywan-TE-s", { ...params, reference_image_urls: [image] })).toContain("assets");
    expect(paths("wan3.0-TE", { duration: 30, resolution: "480P" })).toEqual(["parameters.resolution"]);
    expect(paths("wan3.0-TE", { duration: 30, aspect_ratio: "adaptive", resolution: "720P" })).toEqual([]);
  });

  it("preserves saved WAN 3 resolution and enforces file, webpage and frame exclusions", () => {
    const id = "wan3.0-video", file = "https://media.example/brief.pdf", link = "https://site.example/page";
    expect(paths(id, { resolution: "480p", duration: 2, first_image_url: image })).toEqual([]);
    expect(normalizeCangyuanVideoParameters(request(id, { resolution: "480p", seed: 0, file_url: file })))
      .toEqual({ resolution: "480P", seed: 0, file_url: file, prompt_extend: true });
    expect(paths(id, { link_url: link, reference_image_urls: [image] })).toEqual([]);
    expect(paths(id, { file_url: file, link_url: link })).toContain("parameters.link_url");
    expect(paths(id, { file_url: file, first_image_url: image })).toContain("assets");
    expect(paths(id, { file_url: file, prompt_extend: false })).toContain("parameters.prompt_extend");
    expect(paths(id, { link_url: "file:///D:/local.mp4" })).toContain("parameters.link_url");
    expect(paths("seedance-2.5-TE", { duration: 5, resolution: "480P", aspect_ratio: "adaptive" })).toEqual([]);
    expect(paths("seedance-2.5-TE", { duration: 5, resolution: "4K", aspect_ratio: "adaptive" })).toContain("parameters.aspect_ratio");
  });

  it("keeps the December 6 SD8 request at its fixed 720p and publishes the new per-second model independently", () => {
    const fixed = "sd8-seedance-2.5", variable = "seedance-2.5-s";
    expect(model(fixed).metadata).toMatchObject({ videoFixedResolution: "720p", videoContractDocumentSha256: "672bde5932dc7e8c20b4991742b05eaf1de1bfeb07a07b6ad17d9d04d2f234e7" });
    expect(model(fixed).parameters?.find(p => p.key === "duration")).toMatchObject({ min: 5, max: 30, default: 30 });
    expect(paths(fixed, { duration: 30 })).toEqual([]);
    expect(paths(fixed, { resolution: "480p" })).toContain("parameters.resolution");
    expect(model(variable).metadata?.documentationUrl).toBe("https://ai.cangyuansuanli.cn/api/pricing");
    expect(model(variable).limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10, maxPromptCharacters: 45000 });
    expect(model(variable).parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max: 30, default: 5 });
    expect(paths(variable, { resolution: "4k", duration: 4, generate_audio: false })).toEqual([]);
    expect(paths(variable, { first_image_url: image })).toContain("parameters.first_image_url");
    expect(cangyuanVideoTransport(variable)?.submit?.path).toBe("/v1/videos");
    expect(cangyuanVideoTransport(variable)?.poll?.path).toBe("/v1/videos/{taskId}");
    expect(model("seedance-2.5-flash").limits?.maxInputVideos).toBe(5);
    expect(paths("seedance-2.5-flash", { reference_videos: [video] })).toEqual([]);
  });

  it("checks reference-dependent KL4 durations and preserves selected frame roles", () => {
    for (const [id, referenceSeconds, plainSeconds] of [["kl4-kling-4.0-flash", 11, 10], ["kl4-kling-4.0", 6, 5]] as const) {
      expect(paths(id, { resolution: "720p", duration: plainSeconds })).toEqual([]);
      expect(paths(id, { resolution: "720p", duration: referenceSeconds })).toEqual(["parameters.duration"]);
      expect(paths(id, { resolution: "720p", duration: plainSeconds, reference_image_urls: [image] })).toEqual(["parameters.duration"]);
      expect(paths(id, { resolution: "720p", duration: referenceSeconds, reference_image_urls: [image] })).toEqual([]);
      expect(model(id).limits?.maxInputImages).toBe(10);
    }
    const saved = { ...request("sd27-seedance-2.5", { duration: 5 }), assets: [{ id: "first", kind: "image" as const, role: "firstFrame" as const, mimeType: "image/png", url: image }] };
    expect(normalizeCangyuanVideoParameters(saved)).toEqual({ duration: 5, first_image_url: image });
    expect(validateCangyuanVideoRequest(saved)).toContainEqual(expect.objectContaining({ path: "assets" }));
  });

  it("enforces measured reference durations and public group-specific restrictions", () => {
    const input = request("sd19-seedance-2.5", { duration: 5 });
    const clip = { id: "clip", kind: "video" as const, mimeType: "video/mp4", url: video };
    expect(validateCangyuanVideoRequest({ ...input, assets: [{ ...clip, durationSeconds: 15 }] })).toEqual([]);
    for (const seconds of [1.9, 15.1]) expect(validateCangyuanVideoRequest({ ...input, assets: [{ ...clip, durationSeconds: seconds }] }))
      .toContainEqual(expect.objectContaining({ path: "parameters.reference_videos" }));
    expect(paths("sd21-seedance-2.5-s", { duration: 5, resolution: "1080p" })).toEqual(["parameters.resolution"]);
    expect(model("sd14-seedance-2.5-flash-s").metadata?.videoFixedResolution).toBe("720p");
    expect(paths("sd14-seedance-2.5-flash-s", { duration: 5, resolution: "720p" })).toEqual(["parameters.resolution"]);
    expect(model("sd27-seedance-2.0-fast").limits?.maxPromptCharacters).toBe(15000);
    expect(model("sd27-seedance-2.0").limits?.maxPromptCharacters).toBeUndefined();
  });

  it("preserves string audio fields without manufacturing values for an optional parameter", () => {
    const id = "sd28-seedance-2.5-s";
    expect(model(id).parameters?.find(p => p.key === "generate_audio")).toMatchObject({ control: "text", valueType: "string" });
    expect(paths(id, { duration: 4, resolution: "720p", generate_audio: "false" })).toEqual([]);
    expect(paths(id, { duration: 4, resolution: "720p", generate_audio: false })).toEqual(["parameters.generate_audio"]);
    expect(model("kling-4.0-flash").parameters?.find(p => p.key === "duration")?.default).toBeUndefined();
  });
});
