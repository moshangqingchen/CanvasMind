import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { jijiuVideoModel, jijiuVideoPricingParameters, jijiuVideoRequestIssues, normalizeJijiuVideoParameters } from "./jijiu-video-contract.js";
import { parseLangframeCatalog } from "./langframe-catalog.js";
import { LangframeAdapter } from "./langframe.js";
import { StaticConnectionResolver } from "./credentials.js";
import { modelPriceAmount } from "./media-billing.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/c-media-update-20261111.json", import.meta.url), "utf8"));
const row = (id: string) => fixture.jijiu.payload.data.find((value: Record<string, unknown>) => value.model_name === id);
const quote = (id: string) => jijiuCatalogMediaPricing(row(id), { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: row(id).enable_groups[0], groupMultiplier: 1 })!.pricing;
const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "c", model, operation: "video.generate", prompt: "test", idempotencyKey: "test", parameters });

describe("November 11 exact C supplier evidence", () => {
  it("quotes the current per-request tariffs without multiplying by duration", () => {
    for (const [id, amount] of [["SD2.0mini特价稳定903z", .9], ["SD2.0特价稳定903z", 2.8], ["SD2.0fast特价稳定903z", 1], ["SD2.5特价301010线路一", 5.5]] as const) {
      expect(quote(id).billingUnit).toBe("request");
      for (const duration of [5, 10, 30]) expect(modelPriceAmount(quote(id), { duration, resolution: "720p" }), id).toBe(amount);
    }
    expect(modelPriceAmount(quote("SD2.5特价S"), { resolution: "480p" })).toBe(.25);
    expect(modelPriceAmount(quote("SD2.5特价S"), { resolution: "720p" })).toBe(.35);
  });

  it("retains the exact D final billing branch for declared reference-video selectors", () => {
    const pricing = quote("稳定seedance-2.5全参D");
    expect(modelPriceAmount(pricing, jijiuVideoPricingParameters("稳定seedance-2.5全参D", { resolution: "480p", has_reference_video: false }))).toBe(.33);
    expect(modelPriceAmount(pricing, jijiuVideoPricingParameters("稳定seedance-2.5全参D", { resolution: "480p", has_reference_video: true }))).toBe(1.35);
    expect(modelPriceAmount(pricing, { resolution: "4k" })).toBeUndefined();
  });

  it("uses the updated mini and fixed 301010 request bounds while preserving old input", () => {
    expect(jijiuVideoModel("SD2.0mini特价稳定903z")?.metadata).toMatchObject({ videoMinDuration: 4, videoFixedOutputResolution: "720p", videoContractCheckedAt: "2026-11-11" });
    expect(normalizeJijiuVideoParameters(request("SD2.0mini特价稳定903z", { duration: 4, resolution: "720p" }))).toEqual({ seconds: 4 });
    const input = request("SD2.5特价301010线路一", { duration: 3, resolution: "1080p" }), before = structuredClone(input);
    expect(jijiuVideoRequestIssues(input).map(issue => issue.path)).toEqual(expect.arrayContaining(["parameters.duration", "parameters.resolution"]));
    expect(input).toEqual(before);
    expect(jijiuVideoRequestIssues(request("SD2.5特价301010线路一", { duration: 5, resolution: "720p" }))).toEqual([]);
  });

  it("sends the automatic ratio only on the line whose request guide allows adaptive output", () => {
    const first = "SD2.5特价301010线路一", second = "SD2.5特价30-10线路二";
    const auto = { duration: 5, resolution: "720p", aspect_ratio: "auto" };
    expect(jijiuVideoModel(second)?.parameters?.find(p => p.key === "aspect_ratio")?.options?.map(o => o.value)).toContain("auto");
    expect(jijiuVideoRequestIssues(request(second, auto))).toEqual([]);
    expect(normalizeJijiuVideoParameters(request(second, auto))).toEqual({ seconds: 5, aspect_ratio: "auto" });
    expect(jijiuVideoRequestIssues(request(first, auto)).map(issue => issue.path)).toContain("parameters.aspect_ratio");
  });

  it("retains four seconds for line-two input with or without ten reference images", () => {
    const input = request("SD2.5特价30-10线路二", { duration: 4, aspect_ratio: "21:9" });
    expect(jijiuVideoRequestIssues(input)).toEqual([]);
    input.parameters = { ...input.parameters, images: Array.from({ length: 10 }, (_, i) => `https://media.example/${i}.png`) };
    expect(jijiuVideoRequestIssues(input)).toEqual([]);
    input.parameters.duration = 5;
    expect(jijiuVideoRequestIssues(input)).toEqual([]);
  });

  it("keeps H3 resolution tariffs and requires an image only when video or audio is supplied", async () => {
    const model = parseLangframeCatalog(fixture.lang.payload, { checkedAt: fixture.lang.source.sampledAt }).models.find(value => value.id === "MiniMax-H3-VIP通道")!;
    expect(modelPriceAmount(model.pricing!, { resolution: "768P" })).toBe(1);
    expect(modelPriceAmount(model.pricing!, { resolution: "2K" })).toBe(2);
    expect(modelPriceAmount(model.pricing!, { resolution: "1080P" })).toBeUndefined();
    expect(model.limits?.requiresInputImage).not.toBe(true);
    const adapter = new LangframeAdapter(new StaticConnectionResolver([{ id: "c", provider: "langframe", apiKey: "fixture", baseUrl: "https://vipprompt.cn/v1", settings: { scannedModelIds: [model.id], modelCatalogModels: [model] } }]));
    const input = request(model.id, { duration: 4, resolution: "768P", ratio: "16:9" });
    expect((await adapter.validate(input)).valid).toBe(true);
    input.assets = [{ id: "audio", kind: "audio", mimeType: "audio/mpeg", data: new Uint8Array([1]) }];
    expect((await adapter.validate(input)).issues).toEqual(expect.arrayContaining([expect.objectContaining({ message: "此完整型号使用参考视频或音频时需要至少一张参考图片" })]));
  });
});
