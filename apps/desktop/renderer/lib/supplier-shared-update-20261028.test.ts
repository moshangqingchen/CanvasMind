import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { applyWeAIDocumentedImageContract } from "@super-canvas/providers/weai-current-image-contract";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { evaluateImageParameters } from "@super-canvas/providers/image-parameter-contract";
import { getImageEditingCapabilities, imageEditingRequestIssues, normalizeImageEditingParameters } from "@super-canvas/providers/image-editing-capabilities";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { modelEstimatedCost } from "./model-display";
import { modelPickerPriceCompact, modelPickerPriceData } from "./model-picker-data";
import { miaowuPriceContext } from "./miaowu-price-context";
import { parameterDescriptorsForValues } from "./model-parameters";
import { createNodeParameterQuote } from "./node-parameter-quote";

const miaowu: ModelDescriptor = { id: "seedance-2-fast", name: "seedance-2-fast", operations: ["video.generate"],
  pricing: { kind: "per-second", currency: "CNY", unitAmount: .16, confidence: "exact", checkedAt: "2026-10-28" },
  metadata: { marketplaceGroup: "dream", miaowuInputVideoPricing: { version: 1, modelId: "seedance-2-fast", group: "dream", currency: "CNY", unit: "second",
    sourceUrl: "https://api.miaowuai.store/v1/dream/model_schema?model=seedance-2-fast", checkedAt: "2026-10-28",
    rules: [{ resolution: "720p", price: .09 }, { resolution: "1080p", price: .15 }, { price: .09 }] } } };

describe("20261028 shared supplier contracts", () => {
  it("adds original input seconds once per request without replacing output seconds", () => {
    const parameters = { duration: 10, resolution: "720p", has_reference_video: true, reference_video_seconds: 5 };
    expect(modelEstimatedCost(miaowu, parameters)).toBe("2.05 CNY");
    expect(modelEstimatedCost(miaowu, { ...parameters, n: 2 })).toBe("4.1 CNY");
    expect(selectModelQuote(miaowu, parameters)).toMatchObject({ amount: .16, additionalRequestAmount: .45 });
    expect(modelEstimatedCost(miaowu, { duration: 10, has_reference_video: false })).toBe("1.6 CNY");
    expect(parameters).toEqual({ duration: 10, resolution: "720p", has_reference_video: true, reference_video_seconds: 5 });
  });
  it("does not show an incomplete or cross-currency quote as a total", () => {
    expect(modelEstimatedCost(miaowu, { duration: 10 })).toBeUndefined();
    expect(createNodeParameterQuote(miaowu, { duration: 10, has_reference_video: true }).unavailableNote).toContain("原视频");
    expect(modelEstimatedCost({ ...miaowu, pricing: { ...miaowu.pricing!, currency: "USD" } },
      { duration: 10, has_reference_video: true, reference_video_seconds: 5 })).toBeUndefined();
    expect(modelPickerPriceCompact(miaowu)).toContain("另计参考视频");
    expect(modelPickerPriceData(miaowu)).toContain("0.09 CNY / 输入秒");
  });
  it("uses complete linked asset durations, not saved quote-only values", () => {
    const assets = [{ id: "a", kind: "video" }, { id: "b", kind: "video" }];
    expect(miaowuPriceContext(miaowu, { reference_video_seconds: 99 }, assets, { a: 2, b: 3 })).toEqual({ has_reference_video: true, reference_video_seconds: 5 });
    expect(miaowuPriceContext(miaowu, { reference_video_seconds: 99 }, assets, { a: 2 })).toEqual({ has_reference_video: true, reference_video_seconds: undefined });
    expect(miaowuPriceContext(miaowu, { video_urls: ["https://example.test/video"] }, [], {})).toMatchObject({ has_reference_video: true });
  });
  it("keeps CODEX automatic controls and saved user values separate", () => {
    const c = { provider: "openai", config: { baseUrl: "https://asian-acc.we-token.cc/v1", accountKeyGroupId: 4 } };
    const model = applyUserImageSizePresets(applyWeAIDocumentedImageContract(c, { id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate"] }));
    const saved = { size: "3840x2160", quality: "high" };
    expect(parameterDescriptorsForValues("image-generation", "openai", model, saved)).toEqual([]);
    expect(evaluateImageParameters(model, saved).requestParameters).toEqual(saved);
  });
  it("uses Adobe long-edge tariff thresholds and preserves legal transparent WebP", () => {
    const c = { provider: "openai", config: { baseUrl: "https://asian-acc.we-token.cc/v1", accountKeyGroupId: 35 } };
    const model = applyUserImageSizePresets(applyWeAIDocumentedImageContract(c, { id: "gpt-image-2.5-sunburst", name: "sunburst", operations: ["image.generate", "image.edit"] }));
    expect(evaluateImageParameters(model, { size: "1536x864" }).pricingParameters.resolution).toBe("2K");
    expect(evaluateImageParameters(model, { size: "auto" }).pricingParameters.resolution).toBe("2K");
    for (const option of model.parameters!.find(p => p.key === "size")!.options!) {
      const tier = option.label.match(/^[124]K/u)?.[0];
      if (tier) expect(evaluateImageParameters(model, { size: option.value }).pricingParameters.resolution).toBe(tier);
    }
    expect(getImageEditingCapabilities(c, model.id).mask).toBeNull();
    const request = { connectionId: "test", idempotencyKey: "test", operation: "image.generate" as const, prompt: "test", model: model.id, parameters: { background: "transparent", output_format: "webp" } };
    expect(imageEditingRequestIssues(c, request)).toEqual([]);
    expect(normalizeImageEditingParameters(c, model.id, request.parameters)).toEqual(request.parameters);
    expect(imageEditingRequestIssues(c, { ...request, parameters: { background: "transparent", output_format: "jpeg" } }).length).toBeGreaterThan(0);
  });
});
