import { describe, expect, it, vi } from "vitest";
import { applySupplierImageConstraints, supplierImageParameterIssues } from "./supplier-image-constraints.js";
import { resolveImageModelContract } from "./image-model-contract.js";
import { StaticConnectionResolver } from "./credentials.js";
import { OpenAIImageAdapter } from "./openai.js";

// https://api.mikoto.vip/api/v1/groups/available read 2026-10-29T08:01:15.867Z:
// group16 name=生图（2k中质量）, description=只有2.0的2k 只能中质量 0.07一张.
const baseUrl = "https://api.mikoto.vip/v1";
const model = { id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate", "image.edit"] as const,
  parameters: [{ key: "size", label: "size", control: "dimensions" as const, options: [{ value: "3840x2160", label: "4K · 16:9 · 3840 × 2160" }] },
    { key: "quality", label: "quality", control: "select" as const, default: "high", options: [{ value: "high", label: "高" }] }],
  metadata: { imageUserSizePresets: true, imageUserSizeSourceOptions: [{ value: "3840x2160", label: "4K · 16:9 · 3840 × 2160" }] } };
const connection = { provider: "openai", config: { baseUrl, accountKeyGroupId: "16", modelGroup: "生图（2k中质量）" } };
const request = { connectionId: "m", model: model.id, operation: "image.generate" as const, prompt: "offline", idempotencyKey: "offline" };

describe("Mikoto stable group16 2K medium declaration", () => {
  it.each(["生图（2k中质量）", "生图（2k4k 中质量）", "renamed"])("keeps fixed medium and 2K after a group rename: %s", name => {
    const result = resolveImageModelContract({ ...connection, config: { ...connection.config, modelGroup: name } }, model);
    expect(result.metadata).toMatchObject({ imageFixedResolution: "2K", imageResolutionTiers: ["2K"], imageTemporaryMaxDimension: 2560 });
    expect(result.parameters?.find(p => p.key === "quality")?.options?.map(o => o.value)).toEqual(["medium"]);
    const sizes = result.parameters?.find(p => p.key === "size")?.options ?? [];
    expect(sizes.some(o => /^2K/u.test(o.label))).toBe(true);
    expect(sizes.some(o => /^(?:1K|4K)/u.test(o.label))).toBe(false);
  });
  it("rejects old higher-tier or quality choices without rewriting them and keeps 2K requests valid", async () => {
    const parameters = Object.freeze({ size: "2560x1440", size_tier: "4K", quality: "high" });
    const issues = supplierImageParameterIssues(connection, { ...request, parameters });
    expect(issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: "parameters.size_tier" }), expect.objectContaining({ path: "parameters.quality" })]));
    expect(parameters).toEqual({ size: "2560x1440", size_tier: "4K", quality: "high" });
    expect(supplierImageParameterIssues(connection, { ...request, parameters: { size: "2560x1440", size_tier: "2K", quality: "medium" } })).toEqual([]);
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "m", provider: "openai", baseUrl, apiKey: "offline-only", settings: connection.config }]), { fetch: fetcher });
    await expect(adapter.submit({ ...request, parameters })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    expect(supplierImageParameterIssues({ ...connection, config: { ...connection.config, customGroup: true } },
      { ...request, parameters: { size: "1024x1024", quality: "medium" } })).toContainEqual(expect.objectContaining({ path: "parameters.size" }));
  });
  it("does not borrow group16 restrictions for another stable group, supplier, model or manual contract", () => {
    for (const config of [{ ...connection.config, accountKeyGroupId: "39" }, { ...connection.config, baseUrl: "https://other.example/v1" }, { ...connection.config, manualProtocol: true }])
      expect(applySupplierImageConstraints({ ...connection, config }, model).metadata?.imageFixedResolution).toBeUndefined();
    expect(applySupplierImageConstraints(connection, { ...model, id: "gpt-image-2.5-flare" }).metadata?.imageFixedResolution).toBeUndefined();
    expect(applySupplierImageConstraints({ ...connection, config: { baseUrl, customGroup: true, modelGroup: "生图（2k中质量）" } }, model).metadata?.imageFixedResolution).toBeUndefined();
  });
});
