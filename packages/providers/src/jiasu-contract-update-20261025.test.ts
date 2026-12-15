import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jiasuVideoModel, jiasuVideoModelIds, normalizeJiasuVideoParameters, jiasuVideoTransport, jiasuVideoRequestIssues } from "./jiasu-video-contract.js";
import { JIASU_VIDEO_UPDATE_20261025 } from "./jiasu-video-update-20261025.js";
import { jiasuCatalogMediaPricing, jiasuCatalogRecord } from "./jiasu-catalog-pricing.js";
import type { NormalizedRequest } from "./contracts.js";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/jiasu-plaza-20261025.json", import.meta.url), "utf8"));
const request = (id: string, parameters = {}): NormalizedRequest => ({ connectionId: "offline", idempotencyKey: "offline", operation: "video.generate", prompt: "offline", model: id, parameters });

describe("Jiasu October25 new public video IDs and route contract", () => {
  it.each(JIASU_VIDEO_UPDATE_20261025.map(row => row.id))("recovers current exact model %s and its own tariff", id => {
    const row = fixture.data.find((m: { model_name: string }) => m.model_name === id);
    expect(jiasuVideoModelIds()).toContain(id);
    const model = jiasuVideoModel(id, { id, name: id, operations: [], metadata: { jiasuCatalogRecord: jiasuCatalogRecord(row) } }, "vip")!;
    expect(model.operations).toContain("video.generate"); expect(model.metadata?.jiasuContractGroup).toBe("vip");
    expect(model.metadata?.generationVerified).toBe(false);
    const pricing = jiasuCatalogMediaPricing(row, { supplierSiteUrl: "https://ai.jiasuapi.com", group: "vip", groupMultiplier: 1, currency: "CNY" });
    expect(pricing?.pricing.billingUnit).toBe(row.video_billing.unit === "per_second" ? "second" : "request");
    expect(jiasuCatalogMediaPricing(row, { supplierSiteUrl: "https://ai.jiasuapi.com", group: "other-group", groupMultiplier: 1, currency: "CNY" })).toBeUndefined();
  });
  it("passes explicit route selection exactly once and never changes the input order", () => {
    const parameters = { duration: 6, routing_order: ["sd-2.5-J4-m-官转", "sd-2.5-J2-1"], routing_preference: "price" }, input = request("sd-2.5-J4-官转", parameters), before = structuredClone(input);
    expect(jiasuVideoRequestIssues(input)).toEqual([]);
    expect(normalizeJiasuVideoParameters(input)).toMatchObject(parameters);
    expect(jiasuVideoTransport(jiasuVideoModel(input.model!)!).submit?.mappings?.map(m => m.target)).toEqual(expect.arrayContaining(["/routing_order", "/routing_preference"]));
    expect(input).toEqual(before);
    expect(jiasuVideoRequestIssues(request(input.model!, { routing_preference: "cheapest", routing_order: "other" })).map(i => i.path)).toEqual(expect.arrayContaining(["parameters.routing_preference", "parameters.routing_order"]));
  });
  it("enforces the current exact720p reference prohibition and480p duration intersection", () => {
    expect(jiasuVideoRequestIssues(request("sd-2.5-J2-1", { resolution: "720p", videos: ["https://media.example/v"] }))).toContainEqual(expect.objectContaining({ path: "assets" }));
    expect(jiasuVideoModel("sd-2.5-J4-m1-官转")?.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max: 25 });
    const p = { duration: 30 }; expect(jiasuVideoRequestIssues(request("sd-2.5-J4-m1-官转", p))).toContainEqual(expect.objectContaining({ path: "parameters.duration" })); expect(p.duration).toBe(30);
  });
  it("updates720p image limit without borrowing1080p audio/video limits", () => {
    const id = "sd-2.5-J3-doubao", model = jiasuVideoModel(id)!;
    expect(model.limits?.maxInputImages).toBe(10); expect(model.limits?.maxInputAudios).toBeUndefined();
    expect(jiasuVideoRequestIssues(request(id, { resolution: "720p", images: Array(11).fill("https://media.example/i") }))).toContainEqual(expect.objectContaining({ path: "assets" }));
    expect(jiasuVideoRequestIssues(request(id, { resolution: "1080p", videos: ["https://media.example/v"] }))).toContainEqual(expect.objectContaining({ path: "assets" }));
    const stale = jiasuVideoModel(id, { id, name: id, operations: [], limits: { maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 }, metadata: {
      jiasuCatalogCheckedAt: "2026-10-22", jiasuCatalogDescription: "720p:30图10视频10音频；1080p:9图3音频", jiasuApiParameters: [] } })!;
    expect(stale.limits?.maxInputImages).toBe(10); expect(stale.limits?.maxInputAudios).toBeUndefined();
  });
});
