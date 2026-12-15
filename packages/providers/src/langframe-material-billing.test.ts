import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import { LangframeAdapter } from "./langframe.js";
import { langframeInputVideoRates, langframeModelsForKey, parseLangframeCatalog } from "./langframe-catalog.js";
import { selectModelQuote } from "./media-billing.js";

const fixture = (extra: Record<string, unknown>) => {
  const models = [{ name: "happywan-wan4", billingMode: "second", resolutions: ["480P", "720P"],
    durations: [4, 5], secPrices: { 480: .13, 720: .269 }, referenceVideoSecPrices: { 480: .139, 720: .269 },
    videoSecondsBilling: "input-plus-output", ...extra }];
  const catalog = parseLangframeCatalog({ ok: true, groups: [{ name: "视频", type: "video", models }] },
    { checkedAt: "2026-12-13T04:19:01Z" });
  return langframeModelsForKey(JSON.parse(JSON.stringify(catalog.groups)))[0]!;
};

describe("狼帧客户素材上限与参考视频计费", () => {
  it("preserves a zero cap, a combined cap and narrower per-resolution rules across reload", async () => {
    const customerMaterialLimits = { maxImages: 50, maxVideos: 0, maxAudios: "varies", maxMedia: 30 };
    const model = fixture({ maxVideos: 10, maxAudios: 10, maxReferences: 70, customerMaterialLimits,
      referenceLimits: [{ resolutions: ["720P"], durations: [4, 5], maxAudios: 0 }] });
    expect(model.limits).toMatchObject({ maxInputVideos: 0, maxInputImages: 50, maxInputAudios: 10, maxInputAssets: 30 });
    expect(model.inputKinds).not.toContain("video");
    expect(model.metadata?.rawParams).toMatchObject({ customerMaterialLimits });
    const fetch = vi.fn(), uploadReference = vi.fn();
    const adapter = new LangframeAdapter(new StaticConnectionResolver([{ id: "wolf", provider: "langframe",
      apiKey: "offline", baseUrl: "https://vipprompt.cn", settings: { scannedModelIds: [model.id], modelCatalogModels: [model] } }]),
      { fetch, uploadReference });
    const request = { connectionId: "wolf", operation: "video.generate" as const, prompt: "test", model: model.id,
      parameters: { resolution: "720P", duration: 5 }, idempotencyKey: "offline" };
    for (const kind of ["video", "audio"] as const) {
      const assets = [{ id: "ref", kind, filename: "ref.mp4", mimeType: kind + "/mp4", data: new Uint8Array([1]) }];
      const result = await adapter.validate({ ...request, assets });
      expect(result.issues.some(issue => issue.message.includes(`0 个${kind}`))).toBe(true);
      await expect(adapter.submit({ ...request, assets })).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(uploadReference).not.toHaveBeenCalled();
  });

  it("does not interpret null, varies or higher customer caps as permission to expand a limit", () => {
    const model = fixture({ customerMaterialLimits: { maxImages: null, maxVideos: 10, maxAudios: "varies", maxMedia: null },
      maxVideos: 3, maxReferences: 9 });
    expect(model.limits).toEqual({ maxInputVideos: 3, maxInputAssets: 9 });
  });

  it("charges input and output seconds at the normal price, retaining the legacy rate table as evidence", () => {
    const model = fixture({});
    expect(langframeInputVideoRates(model)?.[0]).toEqual({ resolution: "480P", rate: .13 });
    const reference = { resolution: "480P", has_reference_video: true, reference_video_seconds: 2.5 };
    expect(selectModelQuote(model, reference)).toMatchObject({ amount: .13, additionalRequestAmount: .325 });
    expect(selectModelQuote(model, { ...reference, reference_video_seconds: undefined }).amount).toBeUndefined();
    expect(selectModelQuote(model, { ...reference, has_reference_video: false }).amount).toBeUndefined();
    expect(selectModelQuote(model, { ...reference, has_reference_video: false, reference_video_seconds: 0 }).amount).toBe(.13);
    expect(selectModelQuote({ ...model, id: "other" }, reference).amount).toBeUndefined();
    expect(selectModelQuote(fixture({ videoSecondsBilling: undefined }), { ...reference, hasReferenceVideo: true }).amount).toBe(.139);
  });

  it("adds the reference fee to one fixed request and never substitutes a different tier", () => {
    const model = fixture({ name: "happywan-wan4-prime-VIP条", billingMode: "request", requestPrices: { 480: 3.9, 720: 5.9 },
      referenceVideoSecPrices: { 480: .18 }, videoSecondsBilling: "request-plus-input" });
    const params = { resolution: "480P", duration: 5, has_reference_video: true, reference_video_seconds: 2 };
    expect(selectModelQuote(model, params)).toMatchObject({ amount: 3.9, additionalRequestAmount: .36 });
    expect(selectModelQuote(model, { ...params, resolution: "720P" }).amount).toBeUndefined();
  });
});
