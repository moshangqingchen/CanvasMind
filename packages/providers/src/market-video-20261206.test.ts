import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { StaticConnectionResolver } from "./credentials.js";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { jijiuVideoModel, jijiuVideoPricingParameters, jijiuVideoRequestIssues } from "./jijiu-video-contract.js";
import { parseLangframeCatalog } from "./langframe-catalog.js";
import { LangframeAdapter } from "./langframe.js";
import { modelPriceAmount, selectedModelPriceTier } from "./media-billing.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/market-video-20261206.json", import.meta.url), "utf8")) as {
  checkedAt: string; jijiu: { model_name: string; enable_groups: string[] }[]; langframe: unknown;
};
function quote(id: string) {
  const row = fixture.jijiu.find(item => item.model_name === id)!;
  return jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: row.enable_groups[0]!,
    groupMultiplier: 1, kind: "video", checkedAt: fixture.checkedAt })!.pricing;
}
function request(model: string, parameters: Record<string, unknown>, assets: readonly ProviderAssetInput[] = []): NormalizedRequest {
  return { connectionId: "fixture", model, operation: "video.generate", prompt: "测试", parameters, assets, idempotencyKey: "test" };
}
const img: ProviderAssetInput = { id: "i", kind: "image", mimeType: "image/png", url: "https://media.example/1.png" };
const video: ProviderAssetInput = { id: "v", kind: "video", mimeType: "video/mp4", url: "https://media.example/2.mp4", durationSeconds: 10 };
const audio: ProviderAssetInput = { id: "a", kind: "audio", mimeType: "audio/wav", url: "https://media.example/3.wav", durationSeconds: 5 };
const catalog = parseLangframeCatalog(fixture.langframe, { checkedAt: fixture.checkedAt });

describe("December 6 catalog prices and current video request contracts", () => {
  it("preserves both archived WAN input rates and enforces the current per-reference duration limits", () => {
    const id = "wan3.0-video";
    expect(jijiuVideoModel(id)?.metadata?.videoFixedOutputResolution).toBe("720p");
    for (const resolution of ["720p", "1080p"]) expect(modelPriceAmount(quote(id), { resolution })).toBe(3);
    expect(jijiuVideoRequestIssues(request(id, { duration: 27, resolution: "1080p" }, [img, audio, video]))).toEqual([]);
    expect(jijiuVideoRequestIssues(request(id, { duration: 30 }, [img, { ...video, durationSeconds: 15 }, { ...audio, durationSeconds: 15 }]))).toEqual([]);
    for (const asset of [video, audio]) {
      for (const durationSeconds of [0.5, 16]) {
        expect(jijiuVideoRequestIssues(request(id, { duration: 10 }, [img, { ...asset, durationSeconds }]))).toContainEqual(expect.objectContaining({ path: "assets" }));
      }
    }
    expect(jijiuVideoRequestIssues(request(id, { duration: 10 }, [img, video, video]))).toContainEqual(expect.objectContaining({ message: expect.stringContaining("1 个视频") }));
    expect(jijiuVideoRequestIssues(request(id, { duration: 31 }, [img, video]))).toContainEqual(expect.objectContaining({ path: "parameters.duration" }));
    expect(jijiuVideoRequestIssues(request(id, { duration: 12, aspect_ratio: "1:1" })).length).toBeGreaterThan(0);
    expect(jijiuVideoRequestIssues(request("wan3.0-videoAS", { duration: 12, aspect_ratio: "1:1" }))).toEqual([]);
  });

  it("keeps Magi2 and each Seedance route's price and limits separate", () => {
    expect(jijiuVideoModel("Magi2")?.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max: 10 });
    expect(modelPriceAmount(quote("Magi2"), {})).toBe(1.5);
    const reference = "SD2.5特价301010线路三";
    expect(jijiuVideoModel(reference)?.limits).toMatchObject({ maxInputImages: 10, maxInputVideos: 5, maxInputAudios: 5, maxInputAssets: 20 });
    expect(quote(reference).tiers).toEqual([expect.objectContaining({ dimension: "fixed", price: 3.5 })]);
    expect(jijiuVideoRequestIssues(request(reference, { resolution: "480p" }))).toContainEqual(expect.objectContaining({ path: "parameters.resolution" }));
    expect(modelPriceAmount(quote(reference), { resolution: "720p" })).toBe(3.5);
    expect(modelPriceAmount(quote("SD2.5特价30-10线路二"), {})).toBe(4.7);
    for (const [id, rates] of [["满血seedance-2.5全参C", [.30,.43,.89]], ["稳定seedance-2.5全参D", [.27,.35,.89]], ["特惠seedance-2.5图音E", [.19,.23,.34]]] as const) {
      const pricing = quote(id);
      for (const has_reference_video of [true, false]) {
        expect(["480p","720p","1080p"].map(resolution => modelPriceAmount(pricing, jijiuVideoPricingParameters(id, { resolution, has_reference_video }, pricing)))).toEqual(rates);
      }
    }
  });

  it("separates 103token rates by resolution and reference video, including the flash resolution ceiling", () => {
    const models = catalog.models.filter(model => model.metadata?.langframeRequestFormat === "103token-video");
    expect(models).toHaveLength(3);
    for (const model of models) {
      const v20 = model.id.includes("2-0-"), flash = model.id.includes("-flash-");
      expect(model.limits).toMatchObject({ maxInputImages: v20 ? 9 : 10, maxInputVideos: v20 ? 3 : 5, maxInputAudios: v20 ? 3 : 5, maxInputAssets: v20 ? 15 : 20 });
      expect(model.pricing?.kind).toBe("token");
      expect(model.pricing?.tiers).toHaveLength(flash ? 4 : 6);
      for (const resolution of ["480P", "720P", "1080P"]) {
        const actual = [false, true].map(withVideo => selectedModelPriceTier(model.pricing!, { resolution, token_kind: "output", has_reference_video: withVideo })?.price);
        const expected = resolution === "1080P" ? flash ? [undefined, undefined] : v20 ? [41.272, 25.192] : [62.712, 37.52]
          : v20 || flash ? [37.52, 23.048] : [57.352, 34.304];
        expect(actual).toEqual(expected);
      }
    }
  });

  it("submits exact names to the public video route and enforces Magi's structured 4–12 seconds against its broader description", async () => {
    const models = catalog.models, magi = models.find(m => m.id === "Lz-magi-2-1080-J")!;
    expect(magi.limits).toMatchObject({ maxInputImages: 10, maxInputVideos: 3, maxInputAudios: 3, maxInputAssets: 16 });
    expect(modelPriceAmount(magi.pricing!, { resolution: "1080P" })).toBe(4.5);
    expect(magi.metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("4–12"), expect.stringContaining("参考视频")]));
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ taskId: "fixture-id", status: "queued" }));
    const adapter = new LangframeAdapter(new StaticConnectionResolver([{ id: "fixture", provider: "langframe", apiKey: "fixture",
      baseUrl: "https://vipprompt.cn/v1", settings: { scannedModelIds: models.map(model => model.id), modelCatalogModels: models } }]), { fetch: fetcher });
    expect((await adapter.validate(request(magi.id, { resolution: "1080P", duration: 13 }))).valid).toBe(false);
    for (const model of models) {
      const resolution = model.id === magi.id ? "1080P" : "720P";
      await adapter.submit(request(model.id, { resolution, duration: 6, aspect_ratio: "16:9" }));
      const [endpoint, init] = fetcher.mock.calls.at(-1)!;
      expect(String(endpoint)).toBe("https://vipprompt.cn/v1/videos");
      expect(JSON.parse(String(init?.body))).toEqual({ model: model.id, prompt: "测试", resolution, duration: 6, ratio: "16:9" });
      const withMedia = request(model.id, { resolution, duration: 10, aspect_ratio: "16:9" }, [img, video, audio]);
      expect((await adapter.validate(withMedia)).issues).toEqual([]);
      await adapter.submit(withMedia);
      expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]?.body))).toMatchObject({
        model: model.id, media: [{ type: "reference_image", url: img.url }, { type: "reference_video", url: video.url }, { type: "audio", url: audio.url }],
      });
    }
  });
});
