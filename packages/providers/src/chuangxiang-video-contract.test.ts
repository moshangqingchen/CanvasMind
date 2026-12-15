import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { CHUANGXIANG_VIDEO_TIMEOUT_MS, chuangxiangVideoModel, isChuangxiangVideoConnection, normalizeChuangxiangVideoParameters, validateChuangxiangVideoRequest } from "./chuangxiang-video-contract.js";

const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "test", idempotencyKey: "test", operation: "video.generate", prompt: "云朵", model, parameters });
const image = (role: "reference" | "firstFrame" | "lastFrame", id = role) => ({ id, kind: "image" as const, role, mimeType: "image/jpeg", url: `https://assets.example/${id}.jpg` });
describe("current Chuangxiang video contract", () => {
  it("scopes the contract to the official video group and exact public models", () => {
    const config = { baseUrl: "https://vapi.chuangxiangai.asia/v1", accountKeyGroup: "视频" };
    expect(isChuangxiangVideoConnection(config, "sd10-seedance-2.0")).toBe(true);
    for (const altered of [{ ...config, baseUrl: "https://other.example" }, { ...config, accountKeyGroup: "生图" }, { ...config, usage: "agent" }]) expect(isChuangxiangVideoConnection(altered, "sd10-seedance-2.0")).toBe(false);
    expect(isChuangxiangVideoConnection(config, "sd10-seedance-99")).toBe(false);
  });
  it.each([["sd10-seedance-2.0-fast", [5, 10, 15]], ["sd10-seedance-2.0-mini", [5, 10]], ["ve1-veo-3.1-fast", [4, 6, 8]]])("enforces discrete durations for %s", (id, seconds) => {
    const model = chuangxiangVideoModel(String(id));
    expect(model.parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual(seconds);
    expect(validateChuangxiangVideoRequest(request(String(id), { duration: -1 }))).not.toEqual([]);
    expect(validateChuangxiangVideoRequest(request(String(id), { duration: (seconds as number[])[0] }))).toEqual([]);
  });
  it("maps all reference types and frame roles without multiplying a per-request price", () => {
    const r = { ...request("sd11-seedance-2.5", { duration: 15 }), assets: [image("reference"), image("firstFrame"), image("lastFrame"), { id: "audio", kind: "audio" as const, mimeType: "audio/mpeg", url: "https://assets.example/a.mp3" }] };
    expect(normalizeChuangxiangVideoParameters(r)).toEqual({ duration: 15, n: 1, reference_image_urls: ["https://assets.example/reference.jpg"], reference_audios: ["https://assets.example/a.mp3"], first_image_url: "https://assets.example/firstFrame.jpg", last_image_url: "https://assets.example/lastFrame.jpg" });
    const pricing = { kind: "per-request" as const, currency: "CNY", unitAmount: 5.2, checkedAt: "today", confidence: "snapshot" as const };
    expect(chuangxiangVideoModel("sd10-seedance-2.0", { id: "sd10-seedance-2.0", name: "sd10", operations: ["video.generate"], pricing }).pricing).toEqual(pricing);
    expect(CHUANGXIANG_VIDEO_TIMEOUT_MS).toBe(1_800_000);
  });
  it("rejects unsupported references, invalid HTTPS sources and incompatible frame combinations", () => {
    expect(validateChuangxiangVideoRequest(request("sd10-seedance-2.0", { duration: 5, reference_audios: ["https://assets.example/a.mp3"] }))).toEqual([]);
    expect(validateChuangxiangVideoRequest(request("wan5-wan3.0", { reference_image_urls: ["https://assets.example/a.jpg"] }))).not.toEqual([]);
    for (const url of ["data:image/png;base64,a", "C:/a.jpg", "https://localhost/a.jpg", "https://example.com/v1/files/a"]) expect(validateChuangxiangVideoRequest(request("sd11-seedance-2.0", { reference_image_urls: [url] }))).not.toEqual([]);
    expect(validateChuangxiangVideoRequest({ ...request("sd14-seedance-2.0"), assets: [image("reference"), image("firstFrame")] })).not.toEqual([]);
    expect(validateChuangxiangVideoRequest({ ...request("ve1-veo-3.1-fast", { duration: 8 }), assets: [image("lastFrame")] })).not.toEqual([]);
    expect(validateChuangxiangVideoRequest(request("sd12-seedance-2.0", { reference_audios: ["https://assets.example/a.mp3"] }))).not.toEqual([]);
    expect(validateChuangxiangVideoRequest(request("omni-v2v", { reference_videos: [] }))).not.toEqual([]);
  });
  it("uses SD11 2.5's separate limits while SD13 excludes audio and frames", () => {
    expect(chuangxiangVideoModel("sd11-seedance-2.5").metadata).toMatchObject({ videoReferenceImageLimit: 30, videoReferenceVideoLimit: 10, videoReferenceAudioLimit: 10 });
    expect(chuangxiangVideoModel("sd13-seedance-2.5").limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 0 });
  });
  it("uses the current SD10 duration ranges and passes an attached original to SD18 editing once", () => {
    for (const [id, max] of [["sd10-seedance-2.0", 15], ["sd10-seedance-2.5", 28]] as const) {
      expect(chuangxiangVideoModel(id).parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max, default: 10 });
      expect(validateChuangxiangVideoRequest(request(id, { duration: max - 1 }))).toEqual([]);
      expect(validateChuangxiangVideoRequest(request(id, { duration: max + 1 }))).not.toEqual([]);
    }
    const video = { id: "v", kind: "video" as const, mimeType: "video/mp4", url: "https://assets.example/v.mp4" };
    const edit = { ...request("sd18-seedance-2.5", { mode: "extend" }), assets: [video] };
    const normalized = normalizeChuangxiangVideoParameters(edit);
    expect(normalized).toEqual({ mode: "extend", video: video.url, n: 1 });
    expect(normalizeChuangxiangVideoParameters({ ...edit, parameters: normalized })).toEqual(normalized);
    expect(validateChuangxiangVideoRequest(edit)).toEqual([]);
    expect(validateChuangxiangVideoRequest(request("sd18-seedance-2.5", { mode: "extend" }))).not.toEqual([]);
  });
  it("provides Muse's native fields and leaves resolution unset", () => {
    const id = "mu1-muse-video-60s";
    const model = chuangxiangVideoModel(id);
    expect(model.metadata?.videoResolutionParameterUnsupported).toBe(true);
    expect(model.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 1, max: 60, default: 60 });
    expect(model.parameters?.map(p => p.key)).toEqual(expect.arrayContaining(["camera_movement", "negative_prompt", "seed", "style"]));
    expect(validateChuangxiangVideoRequest(request(id, { duration: 60, seed: 1, style: "paint" }))).toEqual([]);
    expect(validateChuangxiangVideoRequest(request(id, { resolution: "720p" }))).not.toEqual([]);
  });
  it("replaces stale generic frame/audio flags with the exact documented combination rules", () => {
    const stale = { id: "sd11-seedance-2.0", name: "SD11", operations: ["video.generate" as const], metadata: { supportsFirstLastFrames: false, allowFrameMediaMix: false, requiresImageWithAudio: true } };
    expect(chuangxiangVideoModel(stale.id, stale).metadata).toMatchObject({ supportsFirstLastFrames: true, allowFrameMediaMix: true, requiresImageWithAudio: false });
    expect(chuangxiangVideoModel("sd14-seedance-2.0").metadata?.allowFrameMediaMix).toBe(false);
    expect(chuangxiangVideoModel("sd10-seedance-2.0").metadata?.supportsFirstLastFrames).toBe(false);
    expect(validateChuangxiangVideoRequest({ ...request(stale.id), assets: [image("firstFrame"), image("reference")] })).toEqual([]);
    expect(validateChuangxiangVideoRequest(request("sd12-seedance-2.0", { reference_videos: ["https://assets.example/v.mp4"], reference_audios: ["https://assets.example/a.mp3"] }))).toEqual([]);
  });
  it("covers all eight relisted IDs and keeps MM3 reference seconds distinct from output capability", () => {
    for (const id of ["gv3-grok-video-1.5", "mm3-minimax-h3-2k", "niulai-pro", "sd15-seedance-2.0", "sd15-seedance-2.5", "sd7-seedance-2.0-1080p", "sd7-seedance-2.0-720p", "sd8-seedance-2.5"]) {
      expect(isChuangxiangVideoConnection({ baseUrl: "https://vapi.chuangxiangai.asia", modelGroup: "视频" }, id)).toBe(true);
      expect(chuangxiangVideoModel(id).outputKinds).toEqual(["video"]);
    }
    expect(chuangxiangVideoModel("mm3-minimax-h3-2k").parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual([15]);
    expect(chuangxiangVideoModel("sd8-seedance-2.5").parameters?.find(p => p.key === "duration")).toMatchObject({ min: 5, max: 30, default: 5 });
    expect(chuangxiangVideoModel("sd8-seedance-2.5").parameters?.find(p => p.key === "resolution")?.options?.map(o => o.value)).toEqual(["480p", "720p"]);
    expect(validateChuangxiangVideoRequest(request("sd8-seedance-2.5", { duration: 30, resolution: "720p" }))).toEqual([]);
    const video = { id: "v", kind: "video" as const, mimeType: "video/mp4", url: "https://assets.example/v.mp4", durationSeconds: 9.2 };
    expect(normalizeChuangxiangVideoParameters({ ...request("mm3-minimax-h3-2k"), assets: [video] }).reference_videos).toEqual([{ url: video.url, duration: 9.2 }]);
    expect(validateChuangxiangVideoRequest({ ...request("mm3-minimax-h3-2k", { duration: 15 }), assets: [video] })).toEqual([]);
    expect(validateChuangxiangVideoRequest({ ...request("mm3-minimax-h3-2k"), assets: [{ ...video, durationSeconds: undefined }] })).not.toEqual([]);
    expect(validateChuangxiangVideoRequest({ ...request("mm3-minimax-h3-2k"), assets: [{ ...video, durationSeconds: 15.1 }] })).not.toEqual([]);
    expect(validateChuangxiangVideoRequest(request("sd11-seedance-2.0", { generate_audio: true, seed: 7 }))).not.toEqual([]);
  });
  it("binds the new SD8 S identity to its fixed duration, resolution and separate media limits", () => {
    const id = "sd8-seedance-2.5-s";
    expect(isChuangxiangVideoConnection({ baseUrl: "https://vapi.chuangxiangai.asia/v1", accountKeyGroup: "视频" }, id)).toBe(true);
    const model = chuangxiangVideoModel(id, { id, name: id, operations: ["video.generate"],
      metadata: { videoSupportedResolutions: ["1080p"], videoResolutionParameterUnsupported: true, supportsFirstLastFrames: true } });
    expect(model.parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual([30]);
    expect(model.parameters?.find(p => p.key === "resolution")?.options?.map(o => o.value)).toEqual(["720p"]);
    expect(model.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 });
    expect(model.inputKinds).toEqual(["text", "image", "image[]", "video", "video[]", "audio", "audio[]"]);
    expect(model.metadata).toMatchObject({ supportsFirstLastFrames: false, videoResolutionParameterUnsupported: false });
    const urls = (count: number, extension: string) => Array.from({ length: count }, (_, i) => `https://assets.example/${i}.${extension}`);
    const valid = { duration: 30, resolution: "720p", reference_image_urls: urls(30, "jpg"), reference_videos: urls(10, "mp4"), reference_audios: urls(10, "mp3") };
    expect(validateChuangxiangVideoRequest(request(id, valid))).toEqual([]);
    for (const [field, value] of [["reference_image_urls", urls(31, "jpg")], ["reference_videos", urls(11, "mp4")], ["reference_audios", urls(11, "mp3")],
      ["duration", 15], ["resolution", "1080p"], ["first_image_url", "https://assets.example/frame.jpg"]] as const) {
      expect(validateChuangxiangVideoRequest(request(id, { ...valid, [field]: value }))).not.toEqual([]);
    }
    const previousSelection = request(id, { duration: 15, resolution: "1080p" });
    expect(normalizeChuangxiangVideoParameters(previousSelection)).toMatchObject({ duration: 15, resolution: "1080p" });
    expect(previousSelection.parameters).toEqual({ duration: 15, resolution: "1080p" });
  });
});
