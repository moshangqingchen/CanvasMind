import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import { OpenAIImageAdapter } from "./openai.js";
import { applySupplierImageConstraints, supplierImageParameterIssues } from "./supplier-image-constraints.js";
import { resolveImageModelContract } from "./image-model-contract.js";
import { mikotoH3VideoContract, mikotoH3VideoModel, mikotoH3VideoRequestIssues, mikotoH3VideoTransport, isMikotoH3VideoScope, normalizeMikotoH3VideoParameters } from "./mikoto-video-contract.js";

const baseUrl = "https://api.mikoto.vip/v1";
const image = { id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate", "image.edit"] as const,
  parameters: [{ key: "size", label: "size", control: "dimensions" as const }] };
const medium = { provider: "openai", config: { baseUrl, accountKeyGroupId: "16", modelGroup: "生图（2k4k 中质量）" } };

describe("Mikoto announcement49 exact medium-group temporary limit", () => {
  it("keeps current 2K ratios and original choices while recording the temporary ceiling separately", () => {
    const descriptor = applySupplierImageConstraints(medium, image);
    const field = descriptor.parameters?.find(p => p.key === "size");
    expect(field).toMatchObject({ allowCustomValue: true });
    expect(field?.max).toBeUndefined();
    expect(field?.options?.map(o => o.value)).not.toContain("3840x2160");
    expect(descriptor.metadata?.imageResolutionTiers).toEqual(["2K"]);
    expect(descriptor.metadata).toMatchObject({ imageTemporaryMaxDimension: 2560, imageTemporaryDimensionLimitGroupId: "16" });
    const shared = resolveImageModelContract(medium, image);
    expect(shared.metadata?.imageTemporaryMaxDimension).toBe(2560);
    expect(shared.parameters?.find(p => p.key === "size")?.max).toBeUndefined();
    // All current 2K ratios remain; the 2026-10-29 declaration now excludes 4K.
    const values = shared.parameters?.find(p => p.key === "size")?.options?.map(o => o.value);
    expect(values).toContain("2560x1440");
    expect(values).not.toContain("3840x2160");
    const parameters = Object.freeze({ size: "3840x2160", quality: "medium" });
    expect(supplierImageParameterIssues(medium, { connectionId: "m", model: image.id, operation: "image.generate", prompt: "x", idempotencyKey: "x", parameters }))
      .toContainEqual(expect.objectContaining({ code: "temporary_image_size_limit" }));
    expect(parameters.size).toBe("3840x2160");
  });
  it("blocks an oversized actual request before network and allows the boundary", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "m", provider: "openai", baseUrl, apiKey: "test", settings: medium.config }]), { fetch: fetcher });
    const request = { connectionId: "m", operation: "image.generate" as const, model: image.id, prompt: "test", idempotencyKey: "test" };
    await expect(adapter.submit({ ...request, parameters: { size: "3840x2160", quality: "medium" } })).rejects.toThrow("2560");
    expect(fetcher).not.toHaveBeenCalled();
    expect((await adapter.validate({ ...request, parameters: { size: "2560x1440", quality: "medium" } })).valid).toBe(true);
  });
  it("uses stable group identity and never borrows this limit for high quality or another supplier", () => {
    const request = { connectionId: "m", operation: "image.generate" as const, model: image.id, prompt: "test", idempotencyKey: "test", parameters: { size: "3840x2160" } };
    expect(supplierImageParameterIssues({ ...medium, config: { ...medium.config, modelGroup: "renamed" } }, request)).toContainEqual(expect.objectContaining({ code: "temporary_image_size_limit" }));
    for (const config of [{ ...medium.config, accountKeyGroupId: "39" }, { ...medium.config, baseUrl: "https://other.example/v1" }]) {
      expect(applySupplierImageConstraints({ provider: "openai", config }, image).metadata?.imageTemporaryMaxDimension).toBeUndefined();
      expect(supplierImageParameterIssues({ provider: "openai", config }, request).some(i => i.code === "temporary_image_size_limit")).toBe(false);
    }
  });
  it("enforces the current stable group16 limit on legacy imported customGroup connections without changing their wire controls", () => {
    const legacy = { ...medium, config: { ...medium.config, customGroup: true } };
    const descriptor = applySupplierImageConstraints(legacy, image);
    expect(descriptor.metadata?.imageTemporaryMaxDimension).toBe(2560);
    expect(descriptor.parameters?.find(p => p.key === "size")?.max).toBeUndefined();
    expect(descriptor.parameters?.find(p => p.key === "size")?.options?.map(o => o.value)).not.toContain("3840x2160");
    const request = { connectionId: "legacy", operation: "image.generate" as const, model: image.id, prompt: "x", idempotencyKey: "x", parameters: { size: "3840x2160", quality: "medium" } };
    expect(supplierImageParameterIssues(legacy, request)).toContainEqual(expect.objectContaining({ code: "temporary_image_size_limit" }));
    expect(supplierImageParameterIssues(legacy, { ...request, parameters: { size: "2560x1440", quality: "medium" } })).toEqual([]);
    expect(supplierImageParameterIssues({ ...legacy, config: { ...legacy.config, accountKeyGroupId: "39" } }, request)).toEqual([]);
    expect(supplierImageParameterIssues({ ...legacy, config: { ...legacy.config, accountKeyGroupId: undefined } }, request)).toEqual([]);
  });
});

describe("Mikoto official H3 client contract without invented group permission", () => {
  const model = { id: "minimax-h3", name: "H3", operations: [] };
  const config = { baseUrl, accountKeyGroupId: "43", accountKeyGroup: "minimax h3", modelScanStatus: "live" };
  it("requires a same-group current Key model and rejects other scopes", () => {
    expect(mikotoH3VideoContract({ config: { ...config, scannedModelIds: [] } }, model)).toBeUndefined();
    expect(mikotoH3VideoContract({ config: { ...config, scannedModelIds: [model.id] } }, model)?.limits).toMatchObject({ maxInputImages: 9, maxInputVideos: 3, maxInputAudios: 3 });
    for (const changed of [{ officialGroupId: "39" }, { baseUrl: "https://other.example/v1" }, { manualProtocol: true }])
      expect(isMikotoH3VideoScope(model.id, { baseUrl, officialGroupId: "43", ...changed })).toBe(false);
    expect(mikotoH3VideoModel("minimax-h3-other")).toBeUndefined();
  });
  it("keeps the documented submit/query paths, independent fields, full ID and ordered materials", () => {
    const request = { connectionId: "m", model: "minimax-h3-video", operation: "video.generate" as const, prompt: "test", idempotencyKey: "test",
      parameters: { seconds: "15", resolution: "2k", ratio: "9:16", images: ["https://media.example/a.png", "https://media.example/b.png"] } };
    expect(normalizeMikotoH3VideoParameters(request)).toEqual({ duration: 15, resolution: "2k", aspect_ratio: "9:16", images: request.parameters.images });
    const transport = mikotoH3VideoTransport(request.model)!;
    expect(transport.submit).toMatchObject({ path: "/v1/videos/generations", bodyMode: "json", idempotent: false });
    expect(transport.poll?.path).toBe("/v1/tasks/{taskId}");
    expect(transport.submit?.mappings?.map(m => m.target)).toEqual(["/model", "/prompt", "/duration", "/aspect_ratio", "/resolution", "/images", "/videos", "/audios"]);
    expect(mikotoH3VideoRequestIssues(request)).toEqual([]);
    const bad = Object.freeze({ duration: 30, resolution: "4k", aspect_ratio: "1:1", generate_audio: true });
    expect(mikotoH3VideoRequestIssues({ ...request, parameters: bad })).toHaveLength(4);
    expect(bad.duration).toBe(30);
  });
});
