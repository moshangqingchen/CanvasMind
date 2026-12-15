import { describe, expect, it } from "vitest";
import { remainingVideoModel, normalizeRemainingVideoParameters, remainingVideoRequestIssues } from "@super-canvas/providers/remaining-video-contracts";
import { modelEstimatedCost } from "./model-display";
import { normalizedParametersForModel, parameterDescriptorsForValues, setParameterValue } from "./model-parameters";
import { secureOmni12PriceContext } from "./secure-omni12-price-context";
import { createNodeParameterQuote } from "./node-parameter-quote";

const id = "omni-1.2-flash", context = { group: "veo&omni视频", officialGroupId: "14", currentKeyModelIds: [id] };
const model = remainingVideoModel("secure", id, { id, name: id, operations: ["video.generate"], pricing: {
  kind: "per-second", billingUnit: "second", unitAmount: .12, currency: "CNY", confidence: "exact", checkedAt: "2026-11-11",
} }, context)!;
const assets = [{ id: "source", kind: "video" }];

describe("Secure Omni1.2 current quote and explicit source-duration choice", () => {
  it("quotes actual source seconds while incomplete and contradictory media facts remain unknown", () => {
    const p = { duration: "auto", resolution: "720p", ...secureOmni12PriceContext(model, assets, { source: 27.4 }) };
    expect(modelEstimatedCost(model, p)).toBe("3.288 CNY");
    expect(modelEstimatedCost(model, { duration: 15, has_reference_video: false })).toBe("1.8 CNY");
    const incompleteDurations: Record<string, number>[] = [{}, { source: 31 }, { source: 0 }];
    for (const durations of incompleteDurations) {
      const missing = { duration: "auto", ...secureOmni12PriceContext(model, assets, durations) };
      expect(modelEstimatedCost(model, missing)).toBeUndefined();
      expect(createNodeParameterQuote(model, missing).displayCost).toBe("—");
    }
    expect(modelEstimatedCost(model, { ...p, duration: 8 })).toBeUndefined();
    expect(secureOmni12PriceContext({ ...model, metadata: { ...model.metadata, supplier: "other" } }, assets, { source: 27.4 })).toEqual({});
  });

  it("retains saved seconds until the user explicitly chooses follow-source and clears conflicting aliases", () => {
    const saved = { duration: 15, seconds: 10, generationConfig: { videoConfig: { duration: 20, resolution: "720p" } } }, before = structuredClone(saved);
    const descriptors = parameterDescriptorsForValues("video-generation", "rest", model, saved, undefined, { hasReferenceVideo: true });
    expect(descriptors.find(p => p.key === "duration")).toMatchObject({ control: "select", default: "auto", options: [{ value: "auto", label: "跟随源视频" }] });
    expect(normalizedParametersForModel("video-generation", "rest", model, saved, { hasReferenceVideo: true })).toMatchObject(saved);
    expect(saved).toEqual(before);
    const selected = setParameterValue(saved, "duration", "auto", model);
    expect(selected).toMatchObject({ duration: "auto", generationConfig: { videoConfig: { resolution: "720p" } } });
    expect(selected).not.toHaveProperty("seconds");
    expect(selected).not.toHaveProperty("generationConfig.videoConfig.duration");
    const request = { connectionId: "offline", model: id, operation: "video.generate" as const, prompt: "fixture", idempotencyKey: "offline",
      parameters: selected, assets: [{ id: "source", kind: "video" as const, mimeType: "video/mp4", url: "https://media.example/source.mp4", durationSeconds: 27.4 }] };
    expect(remainingVideoRequestIssues("secure", request, context)).toEqual([]);
    expect(normalizeRemainingVideoParameters("secure", request, context).generationConfig).not.toHaveProperty("videoConfig.duration");
    expect(saved).toEqual(before);
  });

  it("keeps generation duration controls and other suppliers independent", () => {
    expect(parameterDescriptorsForValues("video-generation", "rest", model, {}, undefined, { hasReferenceVideo: false }).find(p => p.key === "duration"))
      .toMatchObject({ control: "number", min: 3, max: 15 });
    const other = { ...model, metadata: { ...model.metadata, supplier: "other" } };
    expect(parameterDescriptorsForValues("video-generation", "rest", other, {}, undefined, { hasReferenceVideo: true }).find(p => p.key === "duration")?.control).toBe("number");
  });

  it.each(["per-second", "per-request"] as const)("multiplies exact Tk self-operated %s count=3 once", kind => {
    const id = kind === "per-second" ? "doubao-seedance-2-5-260628-sec-720p" : "doubao-seedance-2-5-260628";
    const tk = remainingVideoModel("tk1688", id, { id, name: "fixture", operations: ["video.generate"],
      pricing: { kind, billingUnit: kind === "per-second" ? "second" : "request", unitAmount: 2, currency: "CNY", confidence: "exact", checkedAt: "2026-11-11" } })!;
    const duration = kind === "per-second" ? 5 : 15;
    expect(modelEstimatedCost(tk, { count: 3, duration })).toBe(kind === "per-second" ? "30 CNY" : "6 CNY");
    expect(modelEstimatedCost(tk, { count: 0, duration })).toBeUndefined();
  });
});
