import { describe, expect, it } from "vitest";
import { isRemainingVideoModel, remainingVideoModel, remainingVideoTransport, normalizeRemainingVideoParameters, remainingVideoRequestIssues } from "./remaining-video-contracts.js";
import type { NormalizedRequest } from "./contracts.js";
const id = "minimax-h3-video", context = { baseUrl: "https://api.mikoto.vip/v1", officialGroupId: "43", group: "minimax h3", currentKeyModelIds: [id] };
describe("Mikoto H3 current exact Key integration", () => {
  it("requires scope and actual Key membership at every shared dispatch", () => {
    expect(isRemainingVideoModel("mikoto", id, context)).toBe(true);
    for (const patch of [{ currentKeyModelIds: [] }, { currentKeyModelIds: ["minimax-h3"] }, { officialGroupId: "44" }, { baseUrl: "https://other.example/v1" }, { manualProtocol: true }]) {
      const input = { ...context, ...patch };
      expect(isRemainingVideoModel("mikoto", id, input)).toBe(false);
      expect(remainingVideoModel("mikoto", id, undefined, input)).toBeUndefined();
      expect(remainingVideoTransport("mikoto", id, input)).toBeUndefined();
    }
  });
  it("normalizes the verified native material fields before the specialized transport", () => {
    const request: NormalizedRequest = { model: id, connectionId: "offline", idempotencyKey: "offline", operation: "video.generate", prompt: "offline",
      parameters: { seconds: 4, resolution: "720p", ratio: "16:9" }, assets: [{ id: "i", kind: "image", mimeType: "image/png", url: "https://media.example/i" }] };
    expect(remainingVideoRequestIssues("mikoto", request, context)).toEqual([]);
    expect(normalizeRemainingVideoParameters("mikoto", request, context)).toEqual({ duration: 4, resolution: "720p", aspect_ratio: "16:9", images: ["https://media.example/i"] });
    expect(remainingVideoTransport("mikoto", id, context)?.submit?.path).toBe("/v1/videos/generations");
  });
});
