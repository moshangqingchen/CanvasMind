import { describe, expect, it } from "vitest";
import { quoteMiaowuInputVideo, type MiaowuInputVideoPricing } from "./miaowu-input-video-pricing.js";
const pricing: MiaowuInputVideoPricing = { version: 1, modelId: "kling-omni-4.0", group: "default", currency: "CNY", unit: "second", checkedAt: "2026-10-28",
  sourceUrl: "https://api.miaowuai.store/v1/dream/model_schema?model=kling-omni-4.0", rules: [{ resolution: "720p", price: .09 }, { resolution: "1080p", price: .15 }, { price: .09 }] };
const model = { id: pricing.modelId, metadata: { marketplaceGroup: "default", miaowuInputVideoPricing: pricing } };
describe("Miaowu separate input-video seconds", () => {
  it("quotes measured source duration separately and never substitutes output seconds", () => {
    expect(quoteMiaowuInputVideo(model, { resolution: "1080p", duration: 30, has_reference_video: true, reference_video_seconds: 7 })).toMatchObject({ applies: true, complete: true, currency: "CNY", rate: .15, seconds: 7, additionalAmount: 1.05 });
    expect(quoteMiaowuInputVideo(model, { size: "720p", video_urls: [{ durationSeconds: 2.5 }, { durationSeconds: 3.5 }] })).toMatchObject({ complete: true, rate: .09, seconds: 6, additionalAmount: .54 });
    expect(quoteMiaowuInputVideo(model, { resolution: "720p", duration: 30, has_reference_video: true }).complete).toBe(false);
    expect(quoteMiaowuInputVideo(model, { resolution: "720p", video_urls: [{ duration: 30 }] }).complete).toBe(false);
  });
  it("requires known reference presence and exact model, group, origin and valid rates", () => {
    expect(quoteMiaowuInputVideo(model, {})).toMatchObject({ applies: true, complete: false });
    expect(quoteMiaowuInputVideo(model, { has_reference_video: false })).toEqual({ applies: false, complete: true, additionalAmount: 0 });
    expect(quoteMiaowuInputVideo(model, { video_urls: [] })).toEqual({ applies: false, complete: true, additionalAmount: 0 });
    for (const changed of [{ metadata: model.metadata }, { ...model, id: "same-name-other" }, { ...model, metadata: { ...model.metadata, marketplaceGroup: "vip" } },
      { ...model, metadata: { ...model.metadata, miaowuInputVideoPricing: { ...pricing, sourceUrl: "https://other.invalid/api/pricing" } } },
      { ...model, metadata: { ...model.metadata, miaowuInputVideoPricing: { ...pricing, rules: [{ price: -1 }] } } }])
      expect(quoteMiaowuInputVideo(changed, { has_reference_video: true, reference_video_seconds: 5 }).complete).toBe(false);
    expect(quoteMiaowuInputVideo(model, { has_reference_video: false, video_urls: ["https://media.example/original.mp4"] }).complete).toBe(false);
    for (const video_urls of ["https://media.example/original.mp4", "", [null], [12]]) expect(quoteMiaowuInputVideo(model, { has_reference_video: false, video_urls }).complete).toBe(false);
  });
});
