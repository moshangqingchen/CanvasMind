import { describe, expect, it } from "vitest";
import { cangyuanCurrentModel, cangyuanCurrentPricing, cangyuanCurrentRequestIssues, cangyuanCurrentTransport } from "./cangyuan-current-models.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { cangyuanVideoModel, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { modelPriceAmount } from "./media-billing.js";

const supplierSiteUrl = "https://ai.cangyuansuanli.cn";
const checkedAt = "2026-12-13T04:19:58.873Z";
const billing = 'has(param("quality"), "4k") || has(param("quality"), "4K") ? tier("4k", img_n * 0.10) : has(param("quality"), "2k") || has(param("quality"), "2K") ? tier("2k", img_n * 0.075) : tier("1k", img_n * 0.075)';

describe("沧元 12 月 12 日图片与视频目录", () => {
  it("uses Images paths, native quality and the exact Banana 3 tariff", () => {
    const id = "gemini-nano-banana-3";
    const model = cangyuanCurrentModel({ id, name: id, operations: [] });
    expect(model.operations).toEqual(["image.generate", "image.edit"]);
    expect(model.limits).toMatchObject({ maxInputImages: 14, maxOutputImages: 6 });
    expect(model.metadata).toMatchObject({ imageNativeResolutionParameter: "quality", supportsMask: false, maxInputImageBytes: 35 * 1024 * 1024 });
    const transport = cangyuanCurrentTransport(id)!;
    expect(transport.submit?.path).toBe("/v1/images/generations");
    expect(transport.operationOverrides?.["image.edit"]?.submit?.path).toBe("/v1/images/edits");
    expect(transport.operationOverrides?.["image.edit"]?.submit?.mappings?.map(m => m.target)).toEqual(expect.arrayContaining(["/images", "/quality", "/size"]));
    const issues = (parameters: Record<string, unknown>) => cangyuanCurrentRequestIssues({
      model: id, operation: "image.generate", connectionId: "offline", prompt: "示例", parameters,
    }, supplierSiteUrl).map(issue => issue.path);
    expect(issues({ quality: "4k", aspect_ratio: "16:9", n: 1, response_format: "url", async: true })).toEqual([]);
    expect(issues({ quality: "max", aspect_ratio: "1:0", n: 2 })).toEqual(expect.arrayContaining(["parameters.quality", "parameters.aspect_ratio", "parameters.n"]));
    expect(issues({ size: "4096x512" })).toEqual([]);
    expect(issues({ size: "4096x0" })).toContain("parameters.size");
    expect(issues({ aspect_ratio: "1:4", quality: "8k", layer: true, layer_max_count: 6, background: "transparent", thinking_level: "high" })).toEqual([]);
    expect(issues({ layer: true, layer_max_count: 7, background: "rgb" })).toEqual(expect.arrayContaining(["parameters.layer_max_count", "parameters.background"]));
    expect(model.metadata?.imageSupportedResolutions).toEqual(["1K", "2K", "4K", "8K"]);
    expect(model.parameters?.find(p => p.key === "layer_max_count")).toMatchObject({ min: 1, max: 6, visibleWhen: [{ parameter: "layer", values: [true] }] });
    const pricing = cangyuanCurrentPricing(id, billing, 2, checkedAt)!;
    expect(pricing.billingUnit).toBe("image");
    expect(["1k", "2k", "4k"].map(quality => modelPriceAmount(pricing, { quality }))).toEqual([.15, .15, .2]);
    expect(cangyuanCurrentPricing("gemini-nano-banana-2.1", billing, 2, checkedAt)).toBeUndefined();
  });

  it.each([["wan8-wan3.0", 6], ["wan8-wan3.0-2", 8.4]] as const)("keeps %s limits and own price for each group", (id, amount) => {
    const groups = ["VIDEO", "全模型-无claude/gpt"];
    for (const group of groups) {
      const pricing = cangyuanCatalogVideoPricing({ model_name: id, enable_groups: groups, billing_capability: "video", billing_mode: "tiered_expr",
        billing_expr: 'tier("default", n * ' + amount + ')' }, { supplierSiteUrl, group, checkedAt, multiplier: 1 })!.pricing!;
      expect(pricing.billingUnit).toBe("request");
      expect(modelPriceAmount(pricing, { resolution: "1080p", duration: 30 })).toBe(amount);
    }
    expect(cangyuanVideoModel({ id, name: id, operations: [] }).metadata).toMatchObject({
      videoReferenceImageLimit: 10, videoReferenceVideoLimit: 5, videoReferenceAudioLimit: 5,
    });
    const check = (duration: number, resolution: string) => validateCangyuanVideoRequest({ connectionId: "offline", model: id, operation: "video.generate",
      prompt: "示例", parameters: { duration, aspect_ratio: "16:9", resolution } });
    expect(check(30, "1080p")).toEqual([]);
    expect(check(4, "480p").length).toBeGreaterThanOrEqual(2);
  });
});
