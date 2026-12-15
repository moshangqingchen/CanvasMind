import { expect, it } from "vitest";
import { normalizeRemainingVideoParameters, remainingVideoModel, remainingVideoRequestIssues, remainingVideoTransport } from "./remaining-video-contracts.js";
import type { NormalizedRequest } from "./contracts.js";

it("keeps MAGI channel membership, input roles and the unpublished reference surcharge scoped to the group", () => {
  const scope = { officialGroupId: 75, group: "magi-2官转8折" };
  const model = remainingVideoModel("secure", "magi-2", undefined, scope)!;
  expect(model.limits).toMatchObject({ maxInputImages: 10, maxInputVideos: 5, maxInputAudios: 5 });
  expect(model.metadata?.referenceVideoPricingUnpublished).toBe(true);
  expect(remainingVideoModel("secure", "magi-2-times", undefined, scope)).toBeUndefined();
  expect(remainingVideoModel("secure", "magi-2", undefined, { ...scope, officialGroupId: 70 })).toBeUndefined();
  expect(remainingVideoModel("secure", "magi-2-times", undefined, { officialGroupId: 74 })).toBeDefined();
  expect(remainingVideoModel("secure", "magi-2-times", undefined, { group: "magi-2分组" })).toBeDefined();
  expect(remainingVideoModel("secure", "magi-2-times", undefined, { group: "magi-2分组", officialGroupId: 75 })).toBeUndefined();
  const request: NormalizedRequest = { connectionId: "fixture", model: "magi-2", prompt: "video", operation: "video.image-to-video",
    parameters: { duration: 4, aspect_ratio: "9:16" }, idempotencyKey: "fixture",
    assets: [{ id: "i", kind: "image", mimeType: "image/png", url: "https://media.example/image.png" }] };
  expect(remainingVideoRequestIssues("secure", request, scope)).toEqual([]);
  expect(normalizeRemainingVideoParameters("secure", request, scope)).toMatchObject({ duration: 4, resolution: "1080p", ratio: "9:16", image_urls: ["https://media.example/image.png"] });
  expect(remainingVideoTransport("secure", "magi-2", scope)?.submit?.path).toBe("/v1/videos");
});
