import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chentuCatalogFromPricing, resolveChentuScannedGroup } from "./chentu-catalog";
import { coerceParameterInput, normalizedParametersForModel, parameterDescriptorsForValues } from "./model-parameters";
import { videoDurationControl, videoDurationControlContext } from "./video-duration-control";

const fixture = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/chentu-pricing-20261114.json", import.meta.url), "utf8"));
const keyIds = ["wan3.0-vedio-deal", "wan3.0-video-prime-1080", "wan-3.0-video", "wan-3.0-per-second"];
const resolved = resolveChentuScannedGroup(chentuCatalogFromPricing(fixture), "wan系列视频", keyIds);

describe("Chentu 14 November same-Key open video duration controls", () => {
  it.each(keyIds)("keeps %s's declared integer duration editable without inventing bounds", id => {
    const model = resolved.canvasModels.find(candidate => candidate.id === id)!;
    expect(model).toBeDefined();
    expect(model.metadata?.durationRangeUnverified).toBe(true);
    const descriptor = parameterDescriptorsForValues("video-generation", "openai", model, { duration: 17 })
      .find(parameter => parameter.key === "duration")!;
    expect(descriptor).toMatchObject({ control: "number", valueType: "integer", allowCustomValue: true, min: 1, step: 1 });
    expect(descriptor.max).toBeUndefined();
    expect(descriptor.default).toBeUndefined();
    for (const value of [17, 38, undefined]) {
      expect(videoDurationControl("video-generation", descriptor, value, true, false, videoDurationControlContext(model))).toBeUndefined();
    }
    expect(coerceParameterInput(descriptor, "17")).toBe(17);
    expect(coerceParameterInput(descriptor, "")).toBeUndefined();
    expect(normalizedParametersForModel("video-generation", "openai", model, { duration: 17 })).toHaveProperty("duration", 17);
    expect(normalizedParametersForModel("video-generation", "openai", model, {})).not.toHaveProperty("duration");
  });
});
