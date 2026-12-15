import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jiasuVideoModel, jiasuVideoModelIds, jiasuVideoRequestIssues, normalizeJiasuVideoParameters } from "./jiasu-video-contract.js";
import { jiasuCatalogMediaPricing, jiasuCatalogRecord } from "./jiasu-catalog-pricing.js";
import { jijiuVideoModel, jijiuVideoRequestIssues, jijiuVideoTransport, normalizeJijiuVideoParameters } from "./jijiu-video-contract.js";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { parseLangframeCatalog, langframeModelsForKey } from "./langframe-catalog.js";
import { modelPriceAmount } from "./media-billing.js";
import type { ModelDescriptor, NormalizedRequest } from "./contracts.js";

const jia = JSON.parse(readFileSync(new URL("./fixtures/jiasu-plaza-20261029.json", import.meta.url), "utf8"));
const jijiu = JSON.parse(readFileSync(new URL("./fixtures/jijiu-contract-update-20261029.json", import.meta.url), "utf8"));
const wolf = JSON.parse(readFileSync(new URL("./fixtures/langframe-catalog-20261029.json", import.meta.url), "utf8"));
const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ model, parameters, connectionId: "offline", idempotencyKey: "offline", operation: "video.generate", prompt: "offline" });
const jiaRow = (id: string) => jia.public.data.find((m: { model_name: string }) => m.model_name === id);
const jiaModel = (id: string): ModelDescriptor => ({ id, name: id, operations: [], metadata: { jiasuCatalogCheckedAt: jia.sampledAt, jiasuCatalogRecord: jiasuCatalogRecord(jiaRow(id)) } });

describe("C suppliers October29 exact current contracts", () => {
  it("uses Jiasu's new j3 deal duration/resolutions and per-item tariffs independently", () => {
    const id = "sd-2.5-j3-特惠", current = jiaModel(id), m = jiasuVideoModel(id, current, "vip")!;
    expect(jiasuVideoModelIds()).toContain(id);
    expect(m.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max: 30 });
    expect(m.parameters?.find(p => p.key === "resolution")?.options?.map(x => x.value)).toEqual(["480p", "720p", "1080p"]);
    const quote = jiasuCatalogMediaPricing(jiaRow(id), { supplierSiteUrl: "https://ai.jiasuapi.com", group: "vip", groupMultiplier: 1, currency: "CNY" })!.pricing;
    for (const [resolution, price] of [["480p", 5], ["720p", 6], ["1080p", 7]] as const) {
      const input = request(id, { duration: 30, resolution, ratio: "16:9" });
      expect(jiasuVideoRequestIssues(input, current, "vip")).toEqual([]);
      expect(normalizeJiasuVideoParameters(input, current, "vip")).toMatchObject({ duration: 30, resolution });
      expect(modelPriceAmount(quote, { duration: 30, resolution })).toBe(price);
    }
  });

  it("retains J1's newly explicit10 video references without inferring301010 abbreviations", () => {
    expect(jiasuVideoModel("sd-2.5-J1")?.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 });
    expect(jiasuVideoModel("sd-2.5-j3-特惠")?.limits?.maxInputImages).toBeUndefined();
    for (const id of ["sd-2.5-d3-mea", "seedance-933-111", "sd-2.5-d2-mea", "seedance-2.5-按条"]) {
      expect(jiasuVideoModelIds()).toContain(id);
      expect(jia.plaza.data.some((r: { model_name: string }) => r.model_name === id)).toBe(false);
      expect(jiasuCatalogMediaPricing(jiaRow(id), { supplierSiteUrl: "https://ai.jiasuapi.com", group: "vip", groupMultiplier: 1, currency: "CNY" })).toBeUndefined();
    }
  });

  it("migrates Jijiu C to its current resolutions and 4–30 seconds without changing saved invalid values", () => {
    const id = "满血seedance-2.5全参C", m = jijiuVideoModel(id)!;
    expect(m.metadata).toMatchObject({ videoMinDuration: 4, videoMaxDuration: 30, videoContractCheckedAt: "2026-12-02" });
    expect(m.metadata?.videoContractNote).toContain("分辨率");
    const valid = request(id, { duration: 5, resolution: "1080p", aspect_ratio: "21:9" });
    expect(jijiuVideoRequestIssues(valid)).toEqual([]);
    expect(normalizeJijiuVideoParameters(valid)).toEqual({ seconds: 5, resolution: "1080p", aspect_ratio: "21:9" });
    expect(jijiuVideoTransport(id).submit?.mappings?.map(m => m.target)).toContain("/resolution");
    const stale = request(id, { duration: 3, resolution: "4K" }), before = structuredClone(stale);
    expect(jijiuVideoRequestIssues(stale).map(i => i.path)).toEqual(expect.arrayContaining(["parameters.duration", "parameters.resolution"]));
    expect(stale).toEqual(before);
    const row = jijiu.data.find((r: { model_name: string }) => r.model_name === id);
    expect(modelPriceAmount(jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: "稳定满血视频模型", groupMultiplier: 1 })!.pricing, {})).toBe(.399);
    expect(m.metadata?.videoContractSourceConflict).toBeUndefined();
  });

  it("reads every new Langframe full ID and preserves structured pricing over conflicting prose", () => {
    const catalog = parseLangframeCatalog(wolf, { checkedAt: "2026-10-29T08:00:06.000Z" });
    expect(catalog.complete).toBe(true);
    for (const id of ["wwan3.0-SVIP支持真人10-5-5", "SD2.5-M9-1080P-支持真人", "SD2.5-SS-满参支持人脸-720/条"]) {
      const model = catalog.models.find(m => m.id === id)!;
      expect(model.operations).toContain("video.generate");
      expect(model.parameters?.find(p => p.key === "duration")?.options?.map(x => x.value)).toEqual(Array.from({ length: 26 }, (_, n) => n + 5));
      expect(langframeModelsForKey(catalog.groups, [], [id]).map(m => m.id)).toEqual([id]);
    }
    const ss = catalog.models.find(m => m.id === "SD2.5-SS-满参支持人脸-720/条")!;
    expect(modelPriceAmount(ss.pricing!, {})).toBe(9.9);
    expect(ss.metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("描述价格8.8元/次")]));
    const wan = catalog.models.find(m => m.id === "wwan3.0-SVIP支持真人10-5-5")!;
    expect(wan.limits).toMatchObject({ maxInputImages: 10, maxInputVideos: 5, maxInputAudios: 5 });
    expect(modelPriceAmount(wan.pricing!, { resolution: "720P" })).toBe(.39);
    expect(modelPriceAmount(wan.pricing!, { resolution: "1080P" })).toBe(.69);
  });
});
