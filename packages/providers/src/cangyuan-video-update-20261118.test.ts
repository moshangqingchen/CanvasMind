import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { cangyuanVideoModel, cangyuanVideoTransport, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { selectModelQuote } from "./media-billing.js";

const origin = "https://ai.cangyuansuanli.cn";
const rows: { model_name: string; billing_expr: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/cangyuan-video-pricing-20261118.json", import.meta.url), "utf8"));
const options = { supplierSiteUrl: origin, group: "VIDEO", multiplier: 1 };
function request(model: string, parameters: Record<string, unknown>): NormalizedRequest {
  return { connectionId: "offline", operation: "video.generate", model, prompt: "test", parameters, idempotencyKey: "offline" };
}

describe("沧元 11 月 18 日视频目录", () => {
  it.each(rows)("maps $model_name to its documented transport and group tariff", row => {
    const model = cangyuanVideoModel({ id: row.model_name, name: row.model_name, operations: [] });
    expect(model.metadata?.documentationUrl).toBe(`${origin}/docs-static/models/${row.model_name}.json`);
    expect(cangyuanVideoTransport(row.model_name)?.submit?.path).toBe("/v1/videos");
    expect(cangyuanVideoTransport(row.model_name)?.poll?.path).toBe("/v1/videos/{taskId}");
    const quote = cangyuanCatalogVideoPricing(row, options);
    expect(quote?.pricing?.billingUnit).toBe(row.billing_expr.includes("vs") ? "second" : "request");
    expect(cangyuanCatalogVideoPricing(row, { ...options, group: "IMAGE" })).toBeUndefined();
  });
  it("preserves WAN7's forbidden ratio and distinguishes SD23 from its fixed-720p sibling", () => {
    const wan = request("wan7-wan3.0-2", { aspect_ratio: "21:9", duration: 5 });
    expect(validateCangyuanVideoRequest(wan).map(x => x.path)).toContain("parameters.aspect_ratio");
    expect(validateCangyuanVideoRequest(request("sd23-seedance-2.5-2", { aspect_ratio: "21:9", duration: 4 }))).toEqual([]);
    expect(validateCangyuanVideoRequest(request("sd23-seedance-2.5", { aspect_ratio: "16:9", duration: 6, resolution: "1080p" })).map(x => x.path))
      .toEqual(["parameters.resolution"]);
    expect(validateCangyuanVideoRequest(request("sd23-seedance-2.5", { aspect_ratio: "16:9", duration: 6, resolution: "720p",
      reference_audios: ["https://media.example/audio.mp3"] }))).toEqual([]);
  });
  it("validates WAN7-3 and Vidu Q4 without borrowing neighboring model constraints", () => {
    const wan = request("wan7-wan3.0-3", { aspect_ratio: "21:9", duration: 30, resolution: "1080p",
      reference_videos: ["https://assets.example.com/reference.mp4"] });
    expect(validateCangyuanVideoRequest(wan)).toEqual([]);
    expect(validateCangyuanVideoRequest({ ...wan, parameters: { ...wan.parameters, resolution: "480P", duration: 4 } }).map(x => x.path))
      .toEqual(["parameters.duration", "parameters.resolution"]);
    const vidu = { ...request("vd1-vidu-q4", { aspect_ratio: "21:9", duration: 2 }), operation: "video.image-to-video" as const };
    expect(validateCangyuanVideoRequest(vidu).map(x => x.path)).toEqual(["assets"]);
    expect(validateCangyuanVideoRequest({ ...vidu, parameters: { ...vidu.parameters,
      reference_image_urls: ["https://assets.example.com/reference.png"], reference_audios: ["https://assets.example.com/reference.mp3"] } })).toEqual([]);
    const transport = cangyuanVideoTransport("vd1-vidu-q4")!;
    expect(transport.submit).toMatchObject({ method: "POST", path: "/v1/videos" });
    expect(transport.poll).toMatchObject({ method: "GET", path: "/v1/videos/{taskId}" });
    expect(transport.submit?.mappings?.map(mapping => mapping.target)).toEqual([
      "/model", "/prompt", "/aspect_ratio", "/duration", "/resolution", "/reference_image_urls", "/reference_audios",
    ]);
  });
  it("adds the SD21 per-clip fee once per reference, independently of the output seconds", () => {
    const row = rows.find(item => item.model_name === "sd21-seedance-2.5-2")!;
    const pricing = cangyuanCatalogVideoPricing(row, options)!.pricing!;
    const quote = (context: Record<string, unknown>) => selectModelQuote({ id: row.model_name, pricing }, { resolution: "720p", ...context });
    expect(quote({ reference_video_count: 2 })).toMatchObject({ amount: 0.765, additionalRequestAmount: 1.23 });
    expect(quote({ has_reference_video: true }).amount).toBeUndefined();
    expect(quote({ has_reference_video: false })).toMatchObject({ additionalRequestAmount: 0 });
  });
});
