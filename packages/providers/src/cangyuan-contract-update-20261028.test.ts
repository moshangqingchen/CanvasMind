import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cangyuanVideoModel, cangyuanVideoTransport, normalizeCangyuanVideoParameters, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { cangyuanDocumentedImageModel } from "./cangyuan-image-contract.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import type { NormalizedRequest } from "./contracts.js";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-contract-update-20261028.json", import.meta.url), "utf8"));
const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "offline", model, operation: "video.generate", prompt: "offline", idempotencyKey: "offline", parameters });

describe("Cangyuan 28 October captured contracts", () => {
  it.each([["sd8-seedance-2.0-mini", 4, 15, 3, 0, 1], ["mm4-minimax-h3", 5, 15, 9, 3, 3]] as const)("maps %s with its own bounds, input roles and unchanged original fields", (id, min, max, images, videos, audios) => {
    const m = cangyuanVideoModel({ id, name: id, operations: [] });
    expect(m.parameters?.find(p => p.key === "duration")).toMatchObject({ min, max });
    expect(m.limits).toMatchObject({ maxInputImages: images, maxInputVideos: videos, maxInputAudios: audios });
    expect(m.metadata).toMatchObject({ videoContractDocumentSha256: fixture.documents[id].sha256, supportsFirstLastFrames: false });
    expect(cangyuanVideoTransport(id)?.submit?.path).toBe("/v1/videos");
    expect(cangyuanVideoTransport(id)?.poll?.path).toBe("/v1/videos/{taskId}");
    expect(validateCangyuanVideoRequest(request(id, { duration: max, resolution: "720p" }))).toEqual([]);
    const old = request(id, { duration: max + 1 }); const before = structuredClone(old);
    expect(validateCangyuanVideoRequest(old)).not.toEqual([]); expect(old).toEqual(before);
    const framed = { ...request(id), assets: [{ id: "original", kind: "image" as const, role: "firstFrame" as const, url: "https://media.example/original.png", mimeType: "image/png" }] };
    expect(validateCangyuanVideoRequest(framed)).not.toEqual([]);
    expect(normalizeCangyuanVideoParameters(framed)).toHaveProperty("first_image_url");
    expect(normalizeCangyuanVideoParameters(framed)).not.toHaveProperty("reference_image_urls");
  });
  it("retains the conflicting SD17 suggested default but never sends or selects 30 seconds", () => {
    const id = "sd17-seedance-2.5-3", m = cangyuanVideoModel({ id, name: id, operations: [] });
    const duration = m.parameters?.find(p => p.key === "duration");
    expect(duration).toMatchObject({ min: 5, max: 15, options: [5, 10, 15].map(value => ({ label: `${value} 秒`, value })) });
    expect(duration?.default).toBeUndefined();
    expect(m.metadata?.videoContractWarnings).toContainEqual(expect.stringContaining("suggestedDefault仍为30"));
    for (const seconds of [5, 10, 15]) expect(validateCangyuanVideoRequest(request(id, { duration: seconds }))).toEqual([]);
    for (const seconds of [7, 30]) expect(validateCangyuanVideoRequest(request(id, { duration: seconds }))).not.toEqual([]);
    expect(duration?.required).toBe(true);
    expect(validateCangyuanVideoRequest(request(id))).toContainEqual(expect.objectContaining({ path: "parameters.duration" }));
  });
  it.each([["sd8-seedance-2.5", "480p", .4, "second"], ["sd8-seedance-2.5", "720p", .6, "second"], ["mm4-minimax-h3", "768P", 2.9, "request"], ["mm4-minimax-h3", "2K", 3.8, "request"], ["sd8-seedance-2.0-mini", "720p", .95, "request"]] as const)("preserves %s %s pricing unit and exact group multiplier", (id, resolution, price, billingUnit) => {
    const row = fixture.pricingRows.find((r: { model_name: string }) => r.model_name === id);
    const parsed = cangyuanCatalogVideoPricing(row, { supplierSiteUrl: "https://ai.cangyuansuanli.cn", group: "VIDEO", multiplier: 2, checkedAt: fixture.checkedAt });
    expect(parsed?.pricing?.billingUnit).toBe(billingUnit);
    expect(modelPriceAmount(parsed!.pricing!, { resolution, duration: 15 })).toBeCloseTo(price * 2);
    expect(cangyuanCatalogVideoPricing(row, { supplierSiteUrl: "https://ai.cangyuansuanli.cn", group: "IMAGE", multiplier: 1 })).toBeUndefined();
  });
  it("adds only the exact image documents' new ratio and pixel suggestions", () => {
    for (const id of ["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2-4k"]) {
      const m = cangyuanDocumentedImageModel({ id, name: id, operations: [] });
      expect(m.parameters?.find(p => p.key === "aspect_ratio")?.options).toContainEqual({ label: "9:21", value: "9:21" });
      expect(m.parameters?.find(p => p.key === "aspect_ratio")?.allowCustomValue).toBe(true);
      if (!id.endsWith("-4k")) expect(m.parameters?.find(p => p.key === "size")?.options?.some(o => o.value === "656x1536")).toBe(true);
    }
  });
});
