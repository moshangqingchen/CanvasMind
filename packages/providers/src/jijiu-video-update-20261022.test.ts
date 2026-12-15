import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jijiuVideoModel, jijiuVideoRequestIssues, jijiuVideoTransport, normalizeJijiuVideoParameters } from "./jijiu-video-contract.js";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { scanProviderModelCatalog } from "./model-catalog.js";
import type { NormalizedRequest } from "./contracts.js";
const request = (model: string, parameters = {}, assets: NormalizedRequest["assets"] = []): NormalizedRequest => ({ model, parameters, assets, connectionId: "offline", operation: "video.generate", prompt: "offline", idempotencyKey: "offline" });
const frozen = JSON.parse(readFileSync(new URL("./fixtures/jijiu-contract-update-20261022.json", import.meta.url), "utf8"));
describe("Jijiu October 22 exact new video contracts", () => {
  it.each([["wan3.0-video特价720", "720p", "视频WAN3", 3], ["wan3.0-video特价1080", "1080p", "视频WAN3", 4], ["Minimax-h3-933特价", "768p", "视频-MnimaxH3", .05], ["SD2.0特价933-线路七", "720p", "视频SD2.0", 3]] as const)("discovers and prices %s in its exact group", (id, resolution, group, amount) => {
    const model = scanProviderModelCatalog({ data: [{ id }] }, { baseUrl: "https://newapi.jijiucanvas.com/v1" }).models[0]!;
    expect(model.metadata).toMatchObject({ jijiuVideoContract: true, canvasRunnable: true, videoSupportedResolutions: expect.arrayContaining([resolution]) });
    const row = frozen.data.find((row: { model_name: string }) => row.model_name === id);
    const price = jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group, groupMultiplier: frozen.group_ratio[group] })!;
    expect(price.pricing.unitAmount ?? price.pricing.tiers?.[0]?.price).toBe(amount);
    expect(price.pricing.billingUnit).toBe(id.startsWith("Minimax") ? "second" : "request");
    expect(jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: "other", groupMultiplier: 1 })).toBeUndefined();
    expect(jijiuVideoRequestIssues(request(id, { duration: id.includes("线路七") ? 10 : 5 }), undefined, "other")).not.toEqual([]);
    expect(jijiuVideoTransport(id).poll?.path).toBe("/v1/videos/{taskId}");
    expect(jijiuVideoTransport(id).output?.contentFallback?.path).toBe("/v1/videos/{taskId}/content");
  });
  it.each(["wan3.0-video特价720"])("does not round or send a fixed resolution for %s", id => {
    const input = request(id, { duration: 7, resolution: "4k" }); const before = structuredClone(input);
    expect(jijiuVideoRequestIssues(input).map(row => row.path)).toEqual(expect.arrayContaining(["parameters.duration", "parameters.resolution"])); expect(input).toEqual(before);
    expect(jijiuVideoModel(id)?.metadata).toMatchObject({ videoDurationValues: [5, 10, 15, 30], videoParameterConfirmedDefaults: { duration: 30 } });
    const parameters = { duration: 15, resolution: id.endsWith("720") ? "720p" : "1080p", reference_audio_urls: [{ url: "https://media.example/a.mp3", durationMs: 3000 }], reference_image_urls: ["https://media.example/a.png"] };
    expect(jijiuVideoRequestIssues(request(id, parameters))).toEqual([]);
    expect(normalizeJijiuVideoParameters(request(id, parameters))).toEqual({ seconds: 15, reference_image_urls: parameters.reference_image_urls, reference_audio_urls: parameters.reference_audio_urls });
    expect(jijiuVideoRequestIssues(request(id, { videos: ["https://media.example/v.mp4"] }))).not.toEqual([]);
  });
  it("keeps MiniMax separate from the old open-duration/optimizer protocol", () => {
    const id = "Minimax-h3-933特价";
    expect(jijiuVideoModel(id)?.parameters?.map(p => p.key)).toEqual(["duration", "resolution", "aspect_ratio"]);
    expect(jijiuVideoRequestIssues(request(id, { duration: 31, prompt_optimizer: true, aspect_ratio: "2:1" })).length).toBeGreaterThanOrEqual(3);
    expect(normalizeJijiuVideoParameters(request(id, { duration: 20, resolution: "1080p", aspect_ratio: "9:16" }))).toEqual({ seconds: 20, resolution: "1080p", aspect_ratio: "9:16" });
  });
  it("enforces SD2.5 line-two current limits without changing saved inputs", () => {
    const id = "SD2.5特价30-10线路二", input = request(id, { duration: 3 }, [{ id: "v", kind: "video", mimeType: "video/mp4", url: "https://media.example/v", durationSeconds: 31 }, { id: "a", kind: "audio", mimeType: "audio/mpeg", url: "https://media.example/a", durationSeconds: 1 }, { id: "i", kind: "image", mimeType: "image/png", url: "https://media.example/i", data: new Uint8Array(20_000_001) }]);
    const originalBytes = input.assets![2]!.data; expect(jijiuVideoRequestIssues(input).map(issue => issue.path)).toEqual(["parameters.duration", "assets", "assets"]); expect(input.parameters).toEqual({ duration: 3 }); expect(input.assets![2]!.data).toBe(originalBytes);
  });
  it("only exposes evidenced line-seven text fields, with catalog bounds rather than family fallback", () => {
    const model = jijiuVideoModel("SD2.0特价933-线路七")!;
    expect(model.operations).toEqual(["video.generate"]); expect(model.metadata?.durationRangeSource).toBeUndefined();
    expect(jijiuVideoRequestIssues(request(model.id, { duration: 10, aspect_ratio: "adaptive", resolution: "720p" }))).toEqual([]);
    expect(jijiuVideoRequestIssues(request(model.id, { duration: 9 }))).not.toEqual([]);
  });
});
