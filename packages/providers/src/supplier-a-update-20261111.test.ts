import { describe, expect, it } from "vitest";
import type { ModelDescriptor, NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { cangyuanDocumentedImageIssues, cangyuanDocumentedImageModel, cangyuanDocumentedImageTransport } from "./cangyuan-image-contract.js";
import { cangyuanVideoModel, normalizeCangyuanVideoParameters, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { cangyuanCurrentPricing, cangyuanSeedream55PriceLabel } from "./cangyuan-current-models.js";
import { applyChentuAzTokenImageCapabilities, isChentuAzImageModel } from "./chentu-az.js";
import { modelPriceAmount } from "./media-billing.js";

const request = (model: string, parameters: Record<string, unknown> = {}, assets?: ProviderAssetInput[], video = false): NormalizedRequest => ({
  model, parameters, assets, connectionId: "offline", idempotencyKey: "offline", prompt: "offline reference contract", operation: video ? "video.generate" : "image.generate",
});
const descriptor = (id: string): ModelDescriptor => ({ id, name: id, operations: [] });
const asset = (role: "reference" | "firstFrame" | "lastFrame" = "reference"): ProviderAssetInput => ({ id: role, kind: "image", role, url: `https://media.example/${role}.png`, mimeType: "image/png" });

describe("A suppliers exact November 11 media contracts", () => {
  it("keeps GPT2.6 native tier pixel budgets independent from the upscale full ID", () => {
    const p = { size: "3840x2160", quality: "max", output_format: "png", background: "transparent" };
    expect(cangyuanDocumentedImageIssues(request("gpt-image-2.6-flare-4k", p))).toEqual([]);
    expect(cangyuanDocumentedImageIssues(request("gpt-image-2.6-flare-1k", p))).toEqual(expect.arrayContaining([expect.objectContaining({ path: "parameters.size" })]));
    const native = cangyuanDocumentedImageModel(descriptor("gpt-image-2.6-sunburst-4k"));
    expect(native.limits?.maxInputImages).toBe(16);
    expect(native.parameters?.find(p => p.key === "quality")?.options?.map(p => p.value)).toContain("max");
    const upscale = cangyuanDocumentedImageModel(descriptor("gpt-image-2.6-sunburst"));
    expect(upscale.limits?.maxInputImages).toBe(9);
    expect(upscale.parameters?.some(p => p.key === "quality")).toBe(false);
    expect(cangyuanDocumentedImageIssues(request(upscale.id, { quality: "max" }))).toEqual(expect.arrayContaining([expect.objectContaining({ path: "parameters.quality" })]));
  });

  it("retains invalid saved Seedream5.5-x values instead of silently dropping pixels or 4K", () => {
    const id = "doubao-seedream-5-5-x", m = cangyuanDocumentedImageModel(descriptor(id));
    expect(m.parameters?.find(p => p.key === "resolution")?.options?.map(p => p.value)).toEqual(["1K", "1.5K", "2K"]);
    expect(m.parameters?.find(p => p.key === "aspect_ratio")?.options?.map(p => p.value)).toContain("1:3");
    expect(m.parameters?.some(p => p.key === "size")).toBe(false);
    expect(cangyuanDocumentedImageIssues(request(id, { resolution: "1.5K", aspect_ratio: "1:3", background: "transparent", output_format: "png" }, [asset()]))).toEqual([]);
    const stale = request(id, { resolution: "4K", size: "3840x2160" }), original = structuredClone(stale);
    expect(cangyuanDocumentedImageIssues(stale).map(p => p.path)).toEqual(expect.arrayContaining(["parameters.size", "parameters.resolution"]));
    expect(stale).toEqual(original);
  });

  it("checks native Seedream5.5 pixel, transparency and layer constraints before submission", () => {
    const id = "doubao-seedream-5-5-261028";
    expect(cangyuanDocumentedImageModel(descriptor(id)).parameters?.find(p => p.key === "size")?.options?.map(p => p.value)).toEqual(["1K", "1.5K", "2K", "auto"]);
    expect(cangyuanDocumentedImageIssues(request(id, { size: "2048x2048", output_format: "png", background: "transparent" }))).toEqual([]);
    expect(cangyuanDocumentedImageIssues(request(id, { size: "3840x2160" })).map(p => p.path)).toContain("parameters.size");
    const invalid = request(id, { size: "2048x2048", layer_decomposition: "true", output_format: "jpeg", background: "transparent" });
    expect(cangyuanDocumentedImageIssues(invalid).map(p => p.path)).toEqual(expect.arrayContaining(["assets", "parameters.background", "parameters.output_format", "parameters.size"]));
  });

  it("omits Midjourney's forbidden n and models four outputs as one billable request", () => {
    const id = "Midjourney-v8.2", m = cangyuanDocumentedImageModel(descriptor(id)), wire = cangyuanDocumentedImageTransport(id)!;
    expect(m.parameters?.some(p => p.key === "n")).toBe(false);
    expect(wire.submit?.template).not.toHaveProperty("n");
    expect(wire.submit?.mappings?.some(p => p.target === "/n")).toBe(false);
    expect(m.metadata).toMatchObject({ fixedRequestCount: 1, fixedResultCount: 4, multipleOutputsPerRequest: true });
    expect(cangyuanDocumentedImageIssues(request(id, { iw: .15 }, [asset()])).map(p => p.path)).toContain("parameters.iw");
  });

  it("keeps sd17 fifth-line image-only references distinct from the following lines", () => {
    const fifth = cangyuanVideoModel(descriptor("sd17-seedance-2.5-5")), sixth = cangyuanVideoModel(descriptor("sd17-seedance-2.5-6"));
    expect(fifth.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 0, maxInputAudios: 0 });
    expect(sixth.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 });
    const frame = request(fifth.id, { duration: 5 }, [asset("firstFrame")], true);
    expect(normalizeCangyuanVideoParameters(frame)).toHaveProperty("first_image_url");
    expect(validateCangyuanVideoRequest(frame).length).toBeGreaterThan(0);
    for (const suffix of [5, 6, 7, 8]) expect(validateCangyuanVideoRequest(request(`sd17-seedance-2.5-${suffix}`, { duration: 30, resolution: "720P" }, undefined, true))).toEqual([]);
  });

  it("validates Omni1.2 first and last frames independently of multi-reference mode", () => {
    const id = "gf1-gemini-omni-1.2-flash";
    expect(validateCangyuanVideoRequest(request(id, { duration: 15, resolution: "4K" }, [asset("firstFrame")], true))).toEqual([]);
    expect(validateCangyuanVideoRequest(request(id, { duration: 15 }, [asset("lastFrame")], true)).length).toBeGreaterThan(0);
    expect(validateCangyuanVideoRequest(request(id, { duration: 15 }, [asset("firstFrame"), asset()], true)).length).toBeGreaterThan(0);
    expect(validateCangyuanVideoRequest(request(id, { duration: 16 }, undefined, true)).map(p => p.path)).toContain("parameters.duration");
  });

  it("quotes Midjourney per request and Seedream-x per image without guessing native5.5 totals", () => {
    const mj = cangyuanCurrentPricing("Midjourney-v8.2", 'param("hd") == false || param("hd") == "false" ? tier("std", 0.29) : tier("hd", 0.39)', 1, "2026-11-11")!;
    expect(modelPriceAmount(mj, { hd: false })).toBe(.29);
    expect(modelPriceAmount(mj, {})).toBe(.39);
    const seed = cangyuanCurrentPricing("doubao-seedream-5-5-x", 'tier("default", n * 0.19)', 1, "2026-11-11")!;
    expect(seed).toMatchObject({ kind: "per-image", unitAmount: .19 });
    expect(cangyuanCurrentPricing("doubao-seedream-5-5-261028", 'tier("default", n * 0.19)', 1, "2026-11-11")).toBeUndefined();
    expect(cangyuanSeedream55PriceLabel("different-full-id", "anything", 1)).toBeUndefined();
  });

  it("does not impose the older AZ official-key low/1K restriction on token-group2.6", () => {
    const id = "AZ-gpt-image-2.6-flare", base: ModelDescriptor = { ...descriptor(id), operations: ["image.generate", "image.edit"], metadata: { protocol: "openai-images" } };
    const connection = { provider: "openai", config: { baseUrl: "https://tu.988236.xyz/v1", accountKeyGroup: "az渠道image系列token计费", usage: "canvas" } };
    expect(isChentuAzImageModel(id)).toBe(false);
    const current = applyChentuAzTokenImageCapabilities(connection, base);
    expect(current.parameters?.find(p => p.key === "size")).toBeDefined();
    expect(current.metadata?.fixedQuality).toBeUndefined();
    expect(applyChentuAzTokenImageCapabilities({ ...connection, config: { ...connection.config, accountKeyGroup: "image2官key" } }, base)).toEqual(base);
  });
});
