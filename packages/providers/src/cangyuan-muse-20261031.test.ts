import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "203.0.113.10", family: 4 }]) }));
import type { NormalizedRequest } from "./contracts.js";
import { cangyuanCurrentModel, cangyuanCurrentPricing, cangyuanCurrentRequestIssues, cangyuanCurrentTransport, cangyuanMuseDirectorPriceLabel, cangyuanOfficialImagePricing, isCangyuanCurrentModel } from "./cangyuan-current-models.js";
import { cangyuanVideoModel, cangyuanVideoTransport, isCangyuanVideoModel, normalizeCangyuanVideoParameters, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { StaticConnectionResolver } from "./credentials.js";
import { modelPriceAmount } from "./media-billing.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";

const latestVideoRecords = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-video-20261214.json", import.meta.url), "utf8")) as
  Record<string, { checkedAt: string; sha256: string; lastReviewed: string; fields: string[] }>;
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-muse-20261031.json", import.meta.url), "utf8"));
const baseUrl = "https://ai.cangyuansuanli.cn";
const imageId = "mu1-muse-image";
const videoCases = [["mu1-muse-video", 10, 0.6], ["mu1-muse-video-20s", 20, 1], ["mu1-muse-video-30s", 30, 1.2],
  ["mu1-muse-video-40s", 40, 1.6], ["mu1-muse-video-50s", 50, 2], ["mu1-muse-video-60s", 60, 2.4]] as const;
const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "offline-muse", model,
  operation: model === imageId ? "image.generate" : "video.generate", prompt: "离线合同测试", idempotencyKey: "offline-only", parameters });
const image = (id = "original") => ({ id, kind: "image" as const, mimeType: "image/png", url: `https://media.example/${id}.png` });
const video = (durationSeconds?: number) => ({ id: "source-video", kind: "video" as const, mimeType: "video/mp4", url: "https://media.example/source.mp4", durationSeconds });
afterEach(() => vi.unstubAllGlobals());

describe("current Cangyuan image channels and director billing", () => {
  it("keeps web and official GPT Image 2.6 contracts separate", () => {
    const web = "gpt-image-2.6", official = "gpt-image-2.6-flare-o";
    const image = (id: string) => cangyuanCurrentModel({ id, name: id, operations: [] });
    expect(image(web).limits).toMatchObject({ maxInputImages: 9, maxOutputImages: 1 });
    expect(image(web).parameters?.some(parameter => parameter.key === "quality")).toBe(false);
    expect(image(web).metadata).toMatchObject({ imageQualityParameterUnsupported: true, supportsMask: false });
    expect(image(official).limits).toMatchObject({ maxInputImages: 16, maxOutputImages: 10 });
    expect(image(official).parameters?.find(parameter => parameter.key === "quality")).toMatchObject({ default: "max" });
    expect(image(official).metadata?.supportsMask).toBe(true);
    const input = (id: string, parameters: Record<string, unknown>): NormalizedRequest => ({ ...request(id, parameters), operation: "image.generate" });
    expect(cangyuanCurrentRequestIssues(input(web, { output_format: "gif", frame_count: 64 }), baseUrl)).toEqual([]);
    expect(cangyuanCurrentRequestIssues(input(web, { quality: "max" }), baseUrl)).toContainEqual(expect.objectContaining({ path: "parameters.quality" }));
    expect(cangyuanCurrentRequestIssues(input(official, { output_format: "svg" }), baseUrl)).toContainEqual(expect.objectContaining({ path: "parameters.output_format" }));
    expect(cangyuanCurrentTransport(web)?.operationOverrides?.["image.edit"]?.submit?.path).toBe("/v1/images/edits");
  });
  it("keeps component charges separate from task estimates", () => {
    const expression = 'tier("base", tin / 1e6 * 5 + iin / 1e6 * 8 + iout / 1e6 * 30)';
    const quote = cangyuanOfficialImagePricing("gpt-image-2.6-flare-o", "IMAGE-GPT-OpenAiKey", expression, 4.8, "current");
    expect(quote?.pricing.tiers?.map(tier => tier.price)).toEqual([24, 38.4, 144]);
    expect(modelPriceAmount(quote!.pricing, { n: 1 })).toBeUndefined();
    expect(cangyuanOfficialImagePricing("gpt-image-2.6-flare-o", "IMAGE", expression, 1, "current")).toBeUndefined();
    expect(cangyuanMuseDirectorPriceLabel("mu1-muse-director", 'tier("default", img_n * 0.06 + vs * 0.04)', 1)).toBe("生成图片 ¥0.06/张 + 成片 ¥0.04/秒");
  });
});

describe("Cangyuan Muse exact media contracts published 31 October", () => {
  it("exposes image generation and reference edits with 1–4 outputs and the published encoding enum", () => {
    expect(isCangyuanCurrentModel(imageId)).toBe(true);
    const model = cangyuanCurrentModel({ id: imageId, name: imageId, operations: [] });
    expect(model.operations).toEqual(["image.generate", "image.edit"]);
    expect(model.limits).toMatchObject({ maxInputImages: 4, maxOutputImages: 1 });
    expect(model.metadata?.imageContractDocumentSha256).toBe("313b9ddc1ec85b917c8e4d6982319e8a8182c18bb62e1463c7a806f875c4a99d");
    expect(model.parameters?.find(p => p.key === "n")).toMatchObject({ min: 1, max: 1 });
    expect(model.parameters?.find(p => p.key === "output_format")?.options?.map(o => o.value)).toEqual(["png", "jpeg", "webp"]);
    expect(model.parameters?.find(p => p.key === "aspect_ratio")).toMatchObject({ allowCustomValue: true });
    const input = { ...request(imageId, { n: 1, aspect_ratio: "7:5", style: "cinematic", seed: 18, negative_prompt: "blurry", output_format: "webp" }), operation: "image.edit" as const,
      assets: Array.from({ length: 4 }, (_, i) => image(String(i))) };
    expect(cangyuanCurrentRequestIssues(input, baseUrl)).toEqual([]);
    for (const changes of [{ n: 2 }, { size: "3840x2160" }, { aspect_ratio: "3840x2160" }, { quality: "high" }, { background: "transparent" }, { output_format: "gif" }])
      expect(cangyuanCurrentRequestIssues({ ...input, parameters: { ...input.parameters, ...changes } }, baseUrl)).not.toEqual([]);
    expect(cangyuanCurrentRequestIssues({ ...input, assets: [...input.assets, image("fifth")] }, baseUrl)).not.toEqual([]);
  });

  it.each(videoCases)("keeps %s duration bounded by its own schema and routes original reference roles", (id, maximum) => {
    expect(isCangyuanVideoModel(id)).toBe(true);
    const model = cangyuanVideoModel({ id, name: id, operations: [] });
    expect(model.metadata?.videoContractDocumentSha256).toBe(latestVideoRecords[id]!.sha256);
    expect(model.metadata?.videoContractSourceLastReviewed).toBe("2026-11-01");
    expect(model.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 1, max: maximum, step: 1 });
    expect(model.parameters?.find(p => p.key === "aspect_ratio")).toMatchObject({ allowCustomValue: true });
    expect(model.parameters?.some(p => ["resolution", "generate_audio"].includes(p.key))).toBe(false);
    const input = { ...request(id, { duration: maximum, aspect_ratio: "7:5", seed: 7 }), operation: "video.image-to-video" as const,
      assets: [{ ...image("first"), role: "firstFrame" as const }, image("reference")] };
    expect(validateCangyuanVideoRequest(input)).toEqual([]);
    expect(normalizeCangyuanVideoParameters(input)).toMatchObject({ first_image_url: input.assets[0]!.url, reference_image_urls: [input.assets[1]!.url] });
    for (const duration of [0, maximum + 1, 1.5]) expect(validateCangyuanVideoRequest(request(id, { duration }))).not.toEqual([]);
    expect(validateCangyuanVideoRequest(request(id, { camera_movement: "fixed", mute_voice: true, style_preset: "anime" }))).toEqual([]);
    expect(validateCangyuanVideoRequest(request(id, { mute_voice: "true" }))).not.toEqual([]);
    expect(cangyuanVideoTransport(id)?.submit?.mappings?.map(m => m.target)).toEqual(expect.arrayContaining(["/camera_movement", "/mute_voice", "/style_preset", "/negative_prompt"]));
    expect(validateCangyuanVideoRequest({ ...request(id), assets: [{ ...image(), role: "lastFrame" }] })).not.toEqual([]);
    expect(validateCangyuanVideoRequest({ ...request(id), assets: Array.from({ length: 5 }, (_, i) => image(String(i))) })).not.toEqual([]);
    expect(validateCangyuanVideoRequest({ ...request(id), assets: [{ id: "audio", kind: "audio", mimeType: "audio/mpeg", url: "https://media.example/audio.mp3" }] })).not.toEqual([]);
  });

  it.each(videoCases.slice(1))("checks %s continuation against measured source duration without rewriting saved choices", (id, maximum) => {
    const input = { ...request(id, { duration: maximum }), assets: [video(maximum - 1)] }, saved = structuredClone(input);
    expect(validateCangyuanVideoRequest(input)).toEqual([]);
    expect(input).toEqual(saved);
    for (const seconds of [undefined, maximum - 0.9]) expect(validateCangyuanVideoRequest({ ...input, assets: [video(seconds)] })).not.toEqual([]);
    expect(validateCangyuanVideoRequest({ ...input, parameters: { duration: maximum - 1 } })).not.toEqual([]);
    expect(validateCangyuanVideoRequest({ ...input, parameters: {} })).not.toEqual([]);
    expect(cangyuanVideoModel({ id, name: id, operations: [] }).metadata?.referenceNeedsDuration).toBe(true);
  });

  it("prices Muse images by count and videos by request, excluding the audio podcast", () => {
    const imagePrice = cangyuanCurrentPricing(imageId, fixture.documents[imageId].pricing.billing_expr, 1, "current")!;
    expect(imagePrice.billingUnit).toBe("image");
    expect(modelPriceAmount(imagePrice, { n: 4 })).toBe(0.06);
    for (const [id, duration, price] of videoCases) {
      const pricing = cangyuanCurrentPricing(id, fixture.documents[id].pricing.billing_expr, 1, "current")!;
      expect(pricing.billingUnit).toBe("request");
      expect(modelPriceAmount(pricing, { duration })).toBe(price);
      expect(cangyuanCurrentPricing(id, fixture.documents[id].pricing.billing_expr + ";unsafe()", 1, "current")).toBeUndefined();
    }
    expect(cangyuanCurrentPricing("mu1-muse-podcast", 'tier("default", n * 0.60)', 1, "current")).toBeUndefined();
    expect(isCangyuanVideoModel("mu1-muse-podcast")).toBe(false);
  });

  it.each([imageId, "mu1-muse-video-20s"])("submits and resumes %s through the exact media routes with mocked HTTP", async id => {
    const imageRequest = id === imageId;
    const model = imageRequest ? cangyuanCurrentModel({ id, name: id, operations: [] }) : cangyuanVideoModel({ id, name: id, operations: [] });
    const transport = imageRequest ? cangyuanCurrentTransport(id)! : cangyuanVideoTransport(id)!;
    const connector: RestConnectorConfig = { ...transport, submit: transport.submit!, output: transport.output!, auth: { type: "bearer" }, models: [model] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "muse-task", status: "queued" }))
      .mockResolvedValueOnce(Response.json({ id: "muse-task", status: "completed", ...(imageRequest ? { data: [{ url: "https://media.example/result.png" }] } : { video_url: "https://media.example/result.mp4" }) }));
    const unexpected = vi.fn<typeof fetch>().mockRejectedValue(new Error("Real network prohibited"));
    vi.stubGlobal("fetch", unexpected);
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "offline-muse", provider: "rest", apiKey: "synthetic-muse-key", baseUrl,
      settings: { ...(imageRequest ? { preset: "cangyuan-gpt-image-2" } : {}), connector } }]), { fetch: fetcher });
    const input: NormalizedRequest = imageRequest ? { ...request(id, { aspect_ratio: "16:9", n: 1, style: "anime", seed: 8, output_format: "webp" }), operation: "image.edit", assets: [image()] }
      : { ...request(id, { duration: 20, aspect_ratio: "16:9" }), assets: [video(19), image()] };
    const task = await adapter.submit(input), first = fetcher.mock.calls[0]!;
    expect(first[0]).toBe(baseUrl + (imageRequest ? "/v1/images/edits" : "/v1/videos"));
    const body = JSON.parse(String(first[1]?.body));
    expect(body).toMatchObject(imageRequest ? { model: id, n: 1, size: "16:9", style: "anime", seed: 8, output_format: "webp", images: [image().url] }
      : { model: id, duration: 20, reference_image_urls: [image().url], reference_videos: [video().url] });
    expect(body).not.toHaveProperty("camera_movement");
    expect(body).not.toHaveProperty("quality");
    const result = await adapter.poll(JSON.parse(JSON.stringify(task)));
    expect(fetcher.mock.calls[1]?.[0]).toBe(baseUrl + (imageRequest ? "/v1/images/edits/muse-task" : "/v1/videos/muse-task"));
    expect(result.status).toBe("succeeded");
    expect((await adapter.extractOutputs(result.result))[0]?.kind).toBe(imageRequest ? "image" : "video");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(unexpected).not.toHaveBeenCalled();
  });
});
