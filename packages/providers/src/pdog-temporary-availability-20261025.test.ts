import { describe, expect, it, vi } from "vitest";
import { applyPdogImageCapabilities, pdogTemporaryImageAvailabilityIssues } from "./pdog-image-contract.js";
import { StaticConnectionResolver } from "./credentials.js";
import { PdogImageAdapter } from "./pdog-image.js";
import { supplierImageParameterIssues } from "./supplier-image-constraints.js";

const config = { baseUrl: "https://ai.whyshy.cn", accountKeyGroupId: "5", modelGroup: "【生图】image2/2.5-2K4K(原生)",
  supplierGroupDescription: "0.08一张 2.5系列模型临时不可用！" };
const model = { id: "gpt-image-2.5-flare", name: "Flare", operations: ["image.generate"] as const };

describe("pDog current group5 temporary warning", () => {
  it("retains controls/history but blocks each exact2.5 ID only when this current group declares the warning", () => {
    const current = applyPdogImageCapabilities({ provider: "openai", config }, model);
    expect(current.metadata).toMatchObject({ canvasRunnable: false, pdogTemporaryImage25Unavailable: true });
    expect(current.parameters?.find(p => p.key === "size")?.options?.map(o => o.value)).toContain("3840x2160");
    for (const id of ["gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"])
      expect(pdogTemporaryImageAvailabilityIssues(config, id)).toContainEqual(expect.objectContaining({ code: "supplier_temporarily_unavailable" }));
    expect(pdogTemporaryImageAvailabilityIssues(config, "gpt-image-2")).toEqual([]);
    expect(pdogTemporaryImageAvailabilityIssues({ ...config, accountKeyGroupId: "4" }, model.id)).toEqual([]);
    expect(pdogTemporaryImageAvailabilityIssues({ ...config, baseUrl: "https://other.example" }, model.id)).toEqual([]);
    const restored = applyPdogImageCapabilities({ provider: "openai", config: { ...config, supplierGroupDescription: "0.08一张" } }, current);
    expect(restored.metadata?.pdogTemporaryImage25Unavailable).toBeUndefined();
    expect(restored.metadata?.canvasRunnable).toBe(true);
  });
  it("rejects submit without network even when the Key still lists the model", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new PdogImageAdapter(new StaticConnectionResolver([{ id: "p", provider: "openai", baseUrl: config.baseUrl, apiKey: "test", settings: { ...config, scannedModelIds: [model.id] } }]), { fetch: fetcher });
    const request = { connectionId: "p", operation: "image.generate" as const, model: model.id, prompt: "test", idempotencyKey: "test" };
    await expect(adapter.submit(request)).rejects.toThrow("临时不可用");
    expect(fetcher).not.toHaveBeenCalled();
    expect(supplierImageParameterIssues({ provider: "rest", config }, request)).toContainEqual(expect.objectContaining({ code: "supplier_temporarily_unavailable" }));
  });
  it("keeps the legacy custom wire contract but blocks group5 current temporary restrictions", () => {
    const legacy = { provider: "openai", config: { ...config, customGroup: true } };
    for (const id of ["gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]) {
      const request = { connectionId: "legacy", operation: "image.generate" as const, model: id, prompt: "x", idempotencyKey: "x" };
      expect(supplierImageParameterIssues(legacy, request)).toContainEqual(expect.objectContaining({ code: "supplier_temporarily_unavailable" }));
      expect(applyPdogImageCapabilities(legacy, { ...model, id }).metadata?.pdogTemporaryImage25Unavailable).toBe(true);
      expect(supplierImageParameterIssues({ ...legacy, config: { ...legacy.config, accountKeyGroupId: "4" } }, request)).toEqual([]);
      expect(supplierImageParameterIssues({ ...legacy, config: { ...legacy.config, accountKeyGroupId: undefined } }, request)).toEqual([]);
    }
  });
});
