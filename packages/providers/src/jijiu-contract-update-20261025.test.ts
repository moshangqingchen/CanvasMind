import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jijiuVideoModel, jijiuVideoRequestIssues, normalizeJijiuVideoParameters, jijiuVideoTransport, jijiuVideoPricingParameters } from "./jijiu-video-contract.js";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import type { NormalizedRequest } from "./contracts.js";
const frozen = JSON.parse(readFileSync(new URL("./fixtures/jijiu-contract-update-20261025.json", import.meta.url), "utf8"));
const request = (model: string, parameters = {}, assets: NormalizedRequest["assets"] = []): NormalizedRequest => ({ model, parameters, assets, prompt: "offline", connectionId: "offline", idempotencyKey: "offline", operation: "video.generate" });
const media = (kind: "video" | "audio", seconds = 3) => ({ id: kind, kind, mimeType: kind === "video" ? "video/mp4" : "audio/mpeg", url: `https://media.example/${kind}`, durationSeconds: seconds });
const quote = (id: string) => { const row = frozen.data.find((m: {model_name: string}) => m.model_name === id); return jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: row.enable_groups[0], groupMultiplier: 1 })!.pricing; };

describe("Jijiu October25 current material and billing contracts", () => {
  it.each(["官转seedance-2.0全参", "官转seedance-2.5全参", "稳定seedance-2.5全参D", "SD2.5特价301010线路一", "SD2.5特价301010线路三", "SD2.5特价301010线路四"])("recognizes exact current ID %s without changing its group", id => {
    const model = jijiuVideoModel(id)!;
    expect(model.metadata).toMatchObject({ videoContractCheckedAt: id === "SD2.5特价301010线路一" ? "2026-12-07" : id === "SD2.5特价301010线路三" ? "2026-12-08" : id === "稳定seedance-2.5全参D" ? "2026-12-02" : "2026-10-25", generationVerified: false });
    expect(jijiuVideoRequestIssues(request(id), undefined, "different-group")).toContainEqual(expect.objectContaining({ path: "model" }));
    expect(jijiuVideoTransport(id).submit?.path).toBe("/v1/videos");
    expect(quote(id)).toBeDefined();
  });
  it.each(["稳定seedance-2.5全参D", "稳定seedance-2.5全参E"])("uses the new exact URL fields for %s and retires obsolete input billing", id => {
    const model = jijiuVideoModel(id, { id, name: id, operations: [], metadata: { billingIncludesInputDuration: true, jijiuReferenceVideoDurationBilling: true, referenceVideoObjects: true } })!;
    expect(model.limits?.maxInputVideos).toBe(10);
    expect(model.metadata?.billingIncludesInputDuration).toBeUndefined();
    expect(model.metadata?.jijiuReferenceVideoDurationBilling).toBeUndefined();
    const input = request(id, { duration: 5, resolution: "720p", image_refs: ["https://media.example/image"] }, [media("video"), media("audio")]);
    expect(jijiuVideoRequestIssues(input)).toEqual([]);
    expect(normalizeJijiuVideoParameters(input)).toEqual({ seconds: 5, resolution: "720p", images: ["https://media.example/image"], videos: ["https://media.example/video"], audios: ["https://media.example/audio"] });
    expect(jijiuVideoTransport(id).submit?.mappings?.map(m => m.target)).toEqual(["/model", "/prompt", "/seconds", "/resolution", "/aspect_ratio", "/images", "/videos", "/audios"]);
  });
  it("preserves E's restored480p choice and still requires measured bounded references", () => {
    const input = request("稳定seedance-2.5全参E", { duration: 5, resolution: "480p" }, [media("video", 1)]), before = structuredClone(input);
    expect(jijiuVideoRequestIssues(input).map(i => i.path)).toEqual(["assets"]); expect(input).toEqual(before);
    expect(jijiuVideoModel(input.model!)?.metadata?.videoSupportedResolutions).toEqual(["480p", "720p", "1080p"]);
  });
  it("uses the current line-two reference declaration after the published duration conflict was resolved", () => {
    const id = "SD2.5特价30-10线路二", input = request(id, { duration: 3 }, [media("video")]), before = structuredClone(input);
    expect(jijiuVideoModel(id)?.metadata?.videoContractSourceConflict).toBeUndefined();
    expect(jijiuVideoRequestIssues(input).map(i => i.path)).toEqual(["parameters.duration"]); expect(input).toEqual(before);
    expect(jijiuVideoRequestIssues(request(id, { duration: 5, images: ["https://media.example/i"] }))).toEqual([]);
  });
  it("uses line-three reference fields now explicitly supplied by the current guide", () => {
    const id = "SD2.5特价301010线路三";
    expect(jijiuVideoModel(id)?.operations).toEqual(["video.generate", "video.image-to-video"]);
    expect(jijiuVideoRequestIssues(request(id, { duration: 5 }))).toEqual([]);
    expect(jijiuVideoRequestIssues(request(id, { images: ["https://media.example/i"] }))).toEqual([]);
    expect(jijiuVideoRequestIssues(request(id, { audios: ["https://media.example/a"] }))).toEqual([]);
  });
  it("maps official variable-count and conditional tariffs without evaluating arbitrary code", () => {
    expect(modelPriceAmount(quote("SD2.5特价301010线路一"), { resolution: "480p" })).toBe(5.5);
    expect(modelPriceAmount(quote("SD2.5特价301010线路三"), {})).toBe(7);
    expect(modelPriceAmount(quote("官转seedance-2.5全参"), { resolution: "720p", has_video_ref: true })).toBe(.48);
    expect(modelPriceAmount(quote("官转seedance-2.5全参"), { resolution: "720p", has_video_ref: false })).toBe(.75);
    expect(modelPriceAmount(quote("官转seedance-2.5全参"), { resolution: "720p" })).toBeUndefined();
    const input = { resolution: "720p", has_reference_video: true };
    const p = jijiuVideoPricingParameters("稳定seedance-2.5全参D", input);
    expect(modelPriceAmount(quote("稳定seedance-2.5全参D"), p)).toBe(.44); expect(input.resolution).toBe("720p");
    expect(modelPriceAmount(quote("稳定seedance-2.5全参D"), jijiuVideoPricingParameters("稳定seedance-2.5全参D", { resolution: "720p" }))).toBeUndefined();
  });
  it("does not transfer new official2.0 video references or exceed fixed720p line-four bounds", () => {
    expect(jijiuVideoRequestIssues(request("官转seedance-2.0全参", { duration: 5 }, [media("video")]))).not.toEqual([]);
    expect(jijiuVideoRequestIssues(request("官转seedance-2.0全参", { duration: 5 }, [media("audio")]))).not.toEqual([]);
    expect(normalizeJijiuVideoParameters(request("SD2.5特价301010线路四", { duration: 10, resolution: "720p" }))).toEqual({ seconds: 10 });
    expect(jijiuVideoRequestIssues(request("SD2.5特价301010线路四", { duration: 9, resolution: "1080p" }))).toHaveLength(2);
  });
});
