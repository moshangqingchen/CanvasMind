import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { remainingVideoModel, remainingVideoTransport, normalizeRemainingVideoParameters, remainingVideoRequestIssues } from "./remaining-video-contracts.js";
import { parseSupplierKeyGroups } from "./supplier-catalog.js";

const id = "seedance-2.0-933";
const context = { baseUrl: "https://api.mikoto.vip/v1", officialGroupId: 46, group: "seedance", currentKeyModelIds: [id] };
const request: NormalizedRequest = { model: id, operation: "video.generate", connectionId: "offline", idempotencyKey: "offline", prompt: "测试",
  parameters: { seconds: 7, aspect_ratio: "9:16", resolution: "720p", generate_audio: false },
  assets: [{ id: "image", kind: "image", url: "https://assets.example/one.png", mimeType: "image/png" }] };

describe("Mikoto seedance group 46", () => {
  it("keeps the current group quote and the separately dated announcement", () => {
    const [group] = parseSupplierKeyGroups({ data: [{ id: 46, name: "seedance", description: "seedance-2.0-933 ￥3.4/条 参考9图片" }] },
      "sub2api", { supplierSiteUrl: "https://api.mikoto.vip", checkedAt: "2026-12-06T08:12:00Z" })!;
    expect(group?.models[0]?.metadata).toMatchObject({ officialCatalogPricing: { unitAmount: 3.4 }, supplierPriceAlternatives: [
      { rawAmount: 3.4 }, { rawAmount: 3.7, publishedAt: "2026-11-26T19:34:42.532124+08:00" },
    ] });
  });

  it("reads the exact Seedream IDs and preserves the currency of the group description", () => {
    const data = [{ id: 45, name: "seedream", description: "seedream-5.5 0.06一张\nseedream-5.5-b 0.065一张（老司机专用）" },
      { id: 47, name: "image 满参 AZ+官key", description: "稳点满参 只有2.0 2.5flare 2.5sunburst\n0.22一张" }];
    const [dream, az] = parseSupplierKeyGroups({ data }, "sub2api", { supplierSiteUrl: "https://api.mikoto.vip", checkedAt: "2026-12-06T08:12:00Z" })!;
    expect(dream?.models.map(m => [m.id, m.priceLabel])).toEqual([["seedream-5.5", "0.06/张"], ["seedream-5.5-b", "0.065/张"]]);
    expect(dream?.models[1]?.metadata?.officialCatalogPricing).toBeUndefined();
    expect(az?.models).toEqual([]);
  });
  it.each([
    ["seedance-2.0-903", 15, 9, 0, 3, 3.2], ["seedance-2.0-fast-903", 15, 9, 0, 3, 1.5],
    [id, 15, 9, 3, 3, 3.4], ["seedance-2.5", 30, 30, 10, 10, 5.4],
  ] as const)("projects the signed-in group limits and per-call price of %s", (name, max, images, videos, audios, price) => {
    const model = remainingVideoModel("mikoto", name, undefined, { ...context, currentKeyModelIds: [name] });
    expect(model?.limits).toMatchObject({ maxInputImages: images, maxInputVideos: videos, maxInputAudios: audios });
    expect(model?.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 4, max });
    expect(model?.pricing).toMatchObject({ unitAmount: price, kind: "per-request", currency: "CNY" });
  });

  it("only activates for this actual group, origin and key", () => {
    for (const change of [{ officialGroupId: 34 }, { currentKeyModelIds: [] }, { baseUrl: "https://other.example/v1" }, { manualProtocol: true }]) {
      expect(remainingVideoModel("mikoto", id, undefined, { ...context, ...change })).toBeUndefined();
      expect(remainingVideoTransport("mikoto", id, { ...context, ...change })).toBeUndefined();
    }
  });

  it("maps the aspect ratio, URL arrays and explicit false through JSON, polls nested status and takes the external file", () => {
    expect(remainingVideoRequestIssues("mikoto", request, context)).toEqual([]);
    expect(normalizeRemainingVideoParameters("mikoto", request, context)).toEqual({ duration: 7, ratio: "9:16", resolution: "720p", generate_audio: false, images: ["https://assets.example/one.png"] });
    const transport = remainingVideoTransport("mikoto", id, context);
    expect(transport?.submit).toMatchObject({ path: "/v1/videos/generations", bodyMode: "json" });
    expect(transport?.poll).toMatchObject({ path: "/v1/videos/{taskId}", response: { statusPath: "$.data.status" } });
    expect(transport?.output?.path).toBe("$.data.result.video_url");
    expect(transport?.output?.contentFallback).toBeUndefined();
  });

  it("reports invalid saved fields and each model's reference limits before submission", () => {
    const model = "seedance-2.0-903";
    const bad = { ...request, model, parameters: { ratio: "9:16", aspect_ratio: "1:1", duration: 17, generate_audio: "true", size: "2k", videos: ["https://assets.example/video.mp4"] } };
    const paths = remainingVideoRequestIssues("mikoto", bad, { ...context, currentKeyModelIds: [model] }).map(x => x.path);
    expect(paths).toEqual(expect.arrayContaining(["assets", "parameters.duration", "parameters.generate_audio", "parameters.ratio", "parameters.size"]));
  });
});
