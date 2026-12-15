import { describe, expect, it, vi } from "vitest";
import { applyWeAIImageDimensionContract, weAIModelDescriptors } from "./weai-models.js";
import { applyWeAIDocumentedImageContract, weAICurrentImageScope, weAIDocumentedImageIssues, weAIDocumentedImageWireParameters } from "./weai-current-image-contract.js";
import { applyUserImageSizePresets } from "./image-size-presets.js";
import { applyBananaImageCapabilities, bananaImageRoute } from "./banana-image-contract.js";
import { BananaImageAdapter } from "./banana-image.js";
import { StaticConnectionResolver } from "./credentials.js";
import type { ModelDescriptor, NormalizedRequest } from "./contracts.js";
const connection = (id: string) => ({ provider: "weai", config: { baseUrl: "https://asian-acc.we-token.cc/v1", accountKeyGroupId: id, usage: "canvas" } });
const base: ModelDescriptor = { id: "gpt-image-2.5-flare", name: "original", operations: ["image.generate", "image.edit"], outputKinds: ["image"] };
const request = (parameters: Record<string, unknown>): NormalizedRequest => ({ connectionId: "offline", operation: "image.generate", model: base.id, prompt: "offline", idempotencyKey: "offline", parameters });

describe("We-AI exact current image contracts", () => {
  it.each(["4", "6"])("replaces stale control declarations for CODEX group %s without mutating stored selections", id => {
    const model = applyWeAIImageDimensionContract(connection(id), { ...base, parameters: [{ key: "quality", label: "quality", control: "text", default: "max" }] });
    expect(model.parameters?.map(p => p.key)).toEqual(["n"]);
    expect(model.metadata).toMatchObject({ imageQualityParameterUnsupported: true, imageSizePresetsForbidden: true, imageSizeOptionsCompleteEnum: true });
    expect(applyUserImageSizePresets(model).parameters?.map(p => p.key)).toEqual(["n"]);
    const original = request({ size: "3840x2160", quality: "max", n: 1 }), before = structuredClone(original);
    expect(weAIDocumentedImageIssues(connection(id), original)).toHaveLength(2); expect(original).toEqual(before);
    expect(weAIDocumentedImageIssues(connection(id), request({ size: "auto", quality: "auto", n: 1 }))).toEqual([]);
    expect(weAIDocumentedImageWireParameters(connection(id), base.id, { size: "auto", quality: "auto", n: 1 })).toEqual({ n: 1 });
    expect(weAIDocumentedImageWireParameters(connection(id), base.id, original.parameters!)).toEqual(original.parameters);
    for (const parameters of [{ width: 3840 }, { height: 2160 }, { imageSize: "4K" }]) expect(weAIDocumentedImageIssues(connection(id), request(parameters))).toHaveLength(1);
  });
  it("installs Adobe35 full controls, exact highest quality and restrictions for both operations", () => {
    const model = applyWeAIImageDimensionContract(connection("35"), base);
    expect(model.parameters?.find(p => p.key === "quality")).toMatchObject({ default: "max", options: ["auto", "low", "medium", "high", "xhigh", "max"].map(value => ({ value, label: value })) });
    expect(model.parameters?.find(p => p.key === "size")?.options?.some(o => o.value === "2880x2880")).toBe(true);
    expect(model.limits).toMatchObject({ maxInputImages: 16, maxOutputImages: 10 });
    expect(weAIDocumentedImageIssues(connection("35"), request({ size: "3840x2160", quality: "max", n: 10, background: "transparent", output_format: "webp", response_format: "url" }))).toEqual([]);
    expect(weAIDocumentedImageIssues(connection("35"), request({ size: "4096x4096" }))).not.toEqual([]);
    for (const parameters of [{ width: 3840, height: 2160 }, { imageSize: "4K" }]) expect(weAIDocumentedImageIssues(connection("35"), request(parameters))).not.toEqual([]);
    expect(weAIDocumentedImageIssues(connection("35"), { ...request({}), operation: "image.edit", assets: [{ id: "mask", kind: "image", role: "mask", mimeType: "image/png", url: "https://media.example/original-mask.png" }] })).toContainEqual(expect.objectContaining({ code: "unsupported_mask" }));
    expect(weAIModelDescriptors(base.id, false, "生图-openai-adobe-image2.5专属")[0]?.metadata?.weaiCurrentImageContract).toBe("2026-10-28");
  });
  it("scopes 2.6 planning and animated GIF to the current Adobe group", () => {
    const id = "gpt-image-2.6-flare";
    const model = applyWeAIImageDimensionContract(connection("35"), { ...base, id });
    expect(model.parameters?.find(p => p.key === "quality")).toMatchObject({ default: "high" });
    expect(model.parameters?.find(p => p.key === "output_format")?.options?.some(o => o.value === "gif")).toBe(true);
    const gif = { ...request({ size: "896x896", quality: "high", complexity: "high", output_format: "gif", frame_count: 8, frame_duration_ms: 20 }), model: id };
    expect(weAIDocumentedImageIssues(connection("35"), gif)).toEqual([]);
    for (const parameters of [{ quality: "max" }, { size: "1024x1024" }, { frame_count: 17 }, { frame_duration_ms: 19 }, { background: "transparent" }])
      expect(weAIDocumentedImageIssues(connection("35"), { ...gif, parameters: { ...gif.parameters, ...parameters } })).not.toEqual([]);
    expect(applyWeAIImageDimensionContract(connection("4"), { ...base, id }).parameters?.map(p => p.key)).toEqual(["n"]);
    expect(weAICurrentImageScope(connection("6"), id)).toMatchObject({ kind: "codex", image26: true });
    expect(weAICurrentImageScope(connection("23"), id)).toBeUndefined();
  });
  it("does not borrow documents across source, stable group or protected protocol evidence", () => {
    for (const c of [{ ...connection("4"), config: { ...connection("4").config, baseUrl: "https://asian-acc.we-token.cc.evil.invalid" } }, connection("19"), connection("999"),
      { ...connection("4"), config: { ...connection("4").config, manualProtocol: true } }]) expect(weAICurrentImageScope(c, base.id)).toBeUndefined();
    for (const metadata of [{ source: "manual" }, { protocolEvidence: "paid-test" }]) { const m = { ...base, metadata }; expect(applyWeAIDocumentedImageContract(connection("35"), m)).toBe(m); }
    expect(weAICurrentImageScope(connection("35"), "gpt-image-2.5-flare-high")).toBeUndefined();
  });
  it("sends independently selected includeThoughts as a JSON boolean and extracts the actual final image", async () => {
    const id = "gemini-nano-banana-2.1", c = { ...connection("33"), config: { ...connection("33").config, scannedModelIds: [id], modelScanStatus: "live" } }, route = bananaImageRoute(c, id)!;
    expect(route).toMatchObject({ includeThoughts: true, weaiGroup: "aistudio" });
    const descriptor = applyBananaImageCapabilities(c, { ...base, id });
    expect(descriptor.parameters?.find(p => p.key === "include_thoughts")).toMatchObject({ control: "toggle", default: false });
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ candidates: [{ content: { parts: [{ text: "summary", thought: true }, { inlineData: { mimeType: "image/png", data: "AAECA/8=" } }] } }] }));
    const resolver = new StaticConnectionResolver([{ id: "offline", provider: "weai", apiKey: "offline", baseUrl: c.config.baseUrl, settings: c.config }]);
    const adapter = new BananaImageAdapter(resolver, route, descriptor, { fetch: fetcher });
    const task = await adapter.submit({ ...request({ image_size: "4K", includeThoughts: true }), model: id });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body)).generationConfig.thinkingConfig).toEqual({ includeThoughts: true });
    expect(await adapter.extractOutputs(task.result)).toHaveLength(1);
    fetcher.mockClear();
    for (const p of [{ include_thoughts: "true" }, { includeThoughts: true, include_thoughts: false }]) await expect(adapter.submit({ ...request(p), model: id })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    expect(bananaImageRoute(connection("12"), "gemini-3-pro-image")?.includeThoughts).toBeUndefined();
    expect(bananaImageRoute({ ...c, config: { ...c.config, accountKeyGroupId: "999", modelGroup: "aistudio香蕉" } }, id)).toBeUndefined();
  });
});
