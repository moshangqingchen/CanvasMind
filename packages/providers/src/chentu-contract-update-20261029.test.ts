import { describe, expect, it } from "vitest";
import type { ModelDescriptor, NormalizedRequest } from "./contracts.js";
import { normalizeRemainingVideoParameters, remainingVideoModel, remainingVideoRequestIssues, remainingVideoTransport } from "./remaining-video-contracts.js";

const ids = ["doubao-seedance-2-0-mini-260615", "doubao-seedance-2-0-260128", "doubao-seedance-2-5-260628", "doubao-seedance-2-0-fast-260128"];
const request = (model: string, duration: number): NormalizedRequest => ({ connectionId: "test", model, operation: "video.generate", prompt: "test", idempotencyKey: "no-network", parameters: { duration, resolution: "720p", aspect_ratio: "16:9" } });

describe("Chentu exact new directory videos sampled 2026-10-29", () => {
  it.each(ids)("uses declared generic wire fields and user duration bounds for %s without fixed-price conversion", id => {
    const current: ModelDescriptor = { id, name: id, operations: ["video.generate"], pricing: { kind: "token", currency: "CNY", inputPerMillion: 12, checkedAt: "2026-10-29", confidence: "snapshot" }, metadata: { supplierBillingExpression: "preserved verbatim" } };
    const model = remainingVideoModel("chentu", id, current)!;
    const max = id.includes("2-5") ? 30 : 15;
    expect(model.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 1, max, step: 1 });
    expect(model.metadata).toMatchObject({ durationRangeSource: "user-fallback", supplierBillingExpression: "preserved verbatim", endpointPath: "/v1/videos" });
    expect(model.metadata).not.toHaveProperty("billingUnit");
    expect(model.pricing).toEqual(current.pricing);
    const input = request(id, max), original = structuredClone(input);
    expect(normalizeRemainingVideoParameters("chentu", input)).toMatchObject({ duration: max, resolution: "720p", ratio: "16:9" });
    expect(input).toEqual(original);
    expect(remainingVideoRequestIssues("chentu", input)).toEqual([]);
    expect(remainingVideoRequestIssues("chentu", request(id, max + 1))).toEqual(expect.arrayContaining([expect.objectContaining({ path: "parameters.duration" })]));
    const transport = remainingVideoTransport("chentu", id)!;
    expect(transport.submit).toMatchObject({ path: "/v1/videos", method: "POST", bodyMode: "json" });
    expect(transport.poll?.path).toBe("/v1/videos/{taskId}");
    expect(transport.output?.path).toBe("$.download_url");
    expect(transport.submit?.mappings?.map(m => m.target)).toEqual(expect.arrayContaining(["/images", "/duration", "/ratio", "/resolution"]));
    expect(transport.submit?.mappings?.map(m => m.target)).not.toEqual(expect.arrayContaining(["/reference_videos", "/reference_audios"]));
  });
});
