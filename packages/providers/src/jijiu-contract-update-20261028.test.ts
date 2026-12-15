import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { jijiuVideoModel, jijiuVideoRequestIssues, normalizeJijiuVideoParameters, jijiuVideoTransport } from "./jijiu-video-contract.js";
import { jijiuCatalogMediaPricing } from "./jijiu-catalog-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
const frozen = JSON.parse(readFileSync(new URL("./fixtures/jijiu-contract-update-20261028.json", import.meta.url), "utf8"));
const request = (model: string, parameters = {}, assets: NormalizedRequest["assets"] = []): NormalizedRequest => ({ model, parameters, assets, prompt: "offline", connectionId: "fixture", idempotencyKey: "fixture", operation: "video.generate" });
const asset = (kind: "image" | "video" | "audio") => ({ id: kind, kind, mimeType: kind === "video" ? "video/mp4" : kind === "audio" ? "audio/mpeg" : "image/png", url: `https://media.example/${kind}`, durationSeconds: 3 });
const quote = (id: string) => { const row = frozen.data.find((r: { model_name: string }) => r.model_name === id); return jijiuCatalogMediaPricing(row, { supplierSiteUrl: "https://newapi.jijiucanvas.com", group: row.enable_groups[0], groupMultiplier: 1 })!.pricing; };

describe("Jijiu October28 exact contracts and live tariff grammar", () => {
  it.each(["SD2.0特价稳定903z", "SD2.0mini特价稳定903z"])("maps %s reference originals and enforces its own bounds", id => {
    const input = request(id, { duration: 10, resolution: "720p" }, [asset("image"), asset("audio")]);
    expect(jijiuVideoRequestIssues(input, undefined, "视频SD2.0")).toEqual([]);
    expect(normalizeJijiuVideoParameters(input)).toEqual({ seconds: 10, images: ["https://media.example/image"], audios: ["https://media.example/audio"] });
    expect(jijiuVideoTransport(id).submit?.mappings?.map(m => m.target)).toEqual(["/model", "/prompt", "/seconds", "/aspect_ratio", "/images", "/audios"]);
    expect(jijiuVideoRequestIssues(request(id, { duration: 3 }))).toContainEqual(expect.objectContaining({ path: "parameters.duration" }));
    expect(jijiuVideoRequestIssues(input, undefined, "视频SD2.5")).toContainEqual(expect.objectContaining({ path: "model" }));
    expect(jijiuVideoRequestIssues(request(id, {}, [asset("video")])).length).toBeGreaterThan(0);
  });
  it("retains original large files and distinguishes mini's forbidden adaptive value", () => {
    const id = "SD2.0mini特价稳定903z", input = request(id, { aspect_ratio: "adaptive" }, [{ ...asset("image"), data: new Uint8Array(15_000_001) }]);
    expect(jijiuVideoRequestIssues(input).map(i => i.path)).toEqual(expect.arrayContaining(["assets", "parameters.aspect_ratio"]));
    expect(input.assets?.[0]?.data?.byteLength).toBe(15_000_001);
    expect(input.parameters?.aspect_ratio).toBe("adaptive");
  });
  it("exposes E's restored480p, explicit720p default and full declared ratio set", () => {
    const id = "稳定seedance-2.5全参E", model = jijiuVideoModel(id)!;
    expect(model.metadata).toMatchObject({ videoContractCheckedAt: "2026-10-28", videoParameterConfirmedDefaults: { resolution: "720p" } });
    expect(model.parameters?.find(p => p.key === "resolution")).toMatchObject({ default: "720p", options: [{ value: "480p" }, { value: "720p" }, { value: "1080p" }] });
    expect(jijiuVideoRequestIssues(request(id, { duration: 4, resolution: "480p", aspect_ratio: "21:9" }))).toEqual([]);
    expect(jijiuVideoRequestIssues(request(id, { aspect_ratio: "adaptive" }))).not.toEqual([]);
    expect(modelPriceAmount(quote(id), { resolution: "480p" })).toBe(.27);
    expect(modelPriceAmount(quote(id), { resolution: "1080p" })).toBe(1.129);
  });
  it("connects line three's documented media fields,4-second minimum and current per-request quote", () => {
    const id = "SD2.5特价301010线路三", input = request(id, { duration: 4, resolution: "720p", aspect_ratio: "16:9" }, [asset("image"), asset("video")]);
    expect(jijiuVideoRequestIssues(input)).toEqual([]);
    expect(normalizeJijiuVideoParameters(input)).toEqual({ seconds: 4, aspect_ratio: "16:9", images: ["https://media.example/image"], videos: ["https://media.example/video"] });
    expect(jijiuVideoRequestIssues(request(id, {}, [asset("audio")]))).toEqual([]);
    expect(jijiuVideoRequestIssues(request(id, { aspect_ratio: "adaptive" }))).not.toEqual([]);
    expect(modelPriceAmount(quote(id), {})).toBe(4);
  });
  it("keeps historical tariff evidence while the current WAN rejects reference videos", () => {
    const id = "wan3.0-video特价1080", input = request(id, { duration: 5 }, [asset("video")]), before = structuredClone(input);
    expect(jijiuVideoModel(id)?.metadata?.videoContractSourceConflict).toBeUndefined();
    expect(jijiuVideoRequestIssues(input)).toContainEqual(expect.objectContaining({ path: "assets", message: expect.stringContaining("0 个视频") }));
    expect(input).toEqual(before);
    expect(jijiuVideoRequestIssues(request("wan3.0-video特价1080", { duration: 6 }))).not.toEqual([]);
    expect(modelPriceAmount(quote("SD2.5特价30-10线路二"), {})).toBe(3);
    expect(modelPriceAmount(quote("wan3.0-video特价1080"), {})).toBe(6);
  });
});
