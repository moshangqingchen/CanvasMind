import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cangyuanDocumentedImageIssues, cangyuanDocumentedImageModel, cangyuanDocumentedImageTransport, cangyuanImageAllowsEmptyPrompt } from "./cangyuan-image-contract.js";
import { cangyuanVideoModel, cangyuanVideoTransport, normalizeCangyuanVideoParameters, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import type { NormalizedRequest } from "./contracts.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import { StaticConnectionResolver } from "./credentials.js";
import { canApplyCangyuanCurrentContract } from "./cangyuan-current-models.js";
const req = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ model, parameters, connectionId: "offline", operation: "video.generate", prompt: "offline", idempotencyKey: "offline" });
describe("Cangyuan exact 25 October contracts", () => {
  it("quotes the new video identities with the current group multiplier exactly once", () => {
    const fixture = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-contract-update-20261025.json", import.meta.url), "utf8"));
    for (const [id, resolution, amount] of [["sd16-seedance-2.5-3", "480p", 9.6], ["sd16-seedance-2.5-3", "720p", 10.8], ["sd16-seedance-2.5-3", "1080p", 13.2], ["gv5-grok-imagine-1.5", "720P", .95], ["sd17-seedance-2.5-3", "720P", 2.9]] as const) {
      const row = fixture.pricingRows.find((r: { model_name: string }) => r.model_name === id);
      const q = cangyuanCatalogVideoPricing(row, { supplierSiteUrl: "https://ai.cangyuansuanli.cn", group: "VIDEO", multiplier: 2, checkedAt: fixture.checkedAt })!;
      expect(q.pricing?.billingUnit).toBe("request");
      expect(modelPriceAmount(q.pricing!, { resolution, duration: 30 })).toBeCloseTo(amount * 2);
      expect(cangyuanCatalogVideoPricing(row, { supplierSiteUrl: "https://ai.cangyuansuanli.cn", group: "IMAGE", multiplier: 1 })).toBeUndefined();
    }
  });
  it("classifies MJ describe as text without manufacturing an image transport", () => {
    const m = cangyuanDocumentedImageModel({ id: "mj2-midjourney-describe", name: "describe", operations: ["image.generate"], outputKinds: ["image"] });
    expect(m.outputKinds).toEqual(["text"]); expect(m.operations).toEqual([]); expect(m.metadata?.canvasRunnable).toBe(false);
    expect(cangyuanDocumentedImageTransport(m.id)).toBeUndefined();
    expect(cangyuanDocumentedImageIssues({ ...req(m.id), operation: "image.generate" })).toHaveLength(1);
  });
  it("maps the two current MJ image operations with their own material limits", () => {
    for (const [id, max] of [["mj2-midjourney", 5], ["mj2-midjourney-blend", 2]] as const) {
      const m = cangyuanDocumentedImageModel({ id, name: id, operations: [] });
      expect(m.operations).toEqual(["image.generate", "image.edit"]); expect(m.limits?.maxInputImages).toBe(max);
      const t = cangyuanDocumentedImageTransport(id)!;
      expect(t.submit?.path).toBe("/v1/images/generations");
      expect(t.operationOverrides?.["image.edit"]?.submit?.path).toBe("/v1/images/edits");
      expect(t.operationOverrides?.["image.edit"]?.submit?.mappings).toContainEqual(expect.objectContaining({ target: "/images", source: { kind: "assets", assetKind: "image" } }));
      expect(m.parameters?.find(p => p.key === "n")).toMatchObject({ min: 1, max: 1 });
    }
    expect(cangyuanImageAllowsEmptyPrompt("mj2-midjourney-blend")).toBe(true);
    expect(cangyuanImageAllowsEmptyPrompt("gpt-image-2")).toBe(false);
  });
  it("permits the documented empty Blend prompt only with the exact automatic saved connector", async () => {
    const id = "mj2-midjourney-blend", transport = cangyuanDocumentedImageTransport(id)!, m = cangyuanDocumentedImageModel({ id, name: id, operations: [] });
    const connector: RestConnectorConfig = { auth: { type: "bearer" }, submit: transport.submit!, output: transport.output!, modelOverrides: { [id]: transport }, models: [m] };
    const settings = { connector, modelCatalogModels: [m], scannedModelIds: [id], usage: "canvas" };
    expect(canApplyCangyuanCurrentContract(settings, "https://ai.cangyuansuanli.cn", id)).toBe(true);
    expect(canApplyCangyuanCurrentContract({ ...settings, manualProtocol: true }, "https://ai.cangyuansuanli.cn", id)).toBe(false);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "blend-original", status: "queued" }));
    const a = new GenericRestAdapter(new StaticConnectionResolver([{ id: "offline", provider: "rest", apiKey: "offline", baseUrl: "https://ai.cangyuansuanli.cn", settings }]), { fetch: fetcher });
    const input: NormalizedRequest = { ...req(id), operation: "image.edit", prompt: "", assets: [{ id: "alpha", kind: "image", mimeType: "image/png", url: "https://media.example/original-alpha.png" }] };
    const before = structuredClone(input);
    expect(await a.validate(input)).toEqual({ valid: true, issues: [] }); await a.submit(input);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ model: id, prompt: "", images: [input.assets![0]!.url] });
    expect(input).toEqual(before); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("uses exact sd16 pricing UI controls without borrowing the missing static schema", () => {
    const m = cangyuanVideoModel({ id: "sd16-seedance-2.5-3", name: "new", operations: [] });
    expect(m.metadata?.videoContractSourceStatus).toBe("pricing-video-ui-params");
    expect(m.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 5, max: 30 });
    expect(m.parameters?.find(p => p.key === "resolution")?.options?.map(o => o.value)).toEqual(["480p", "720p", "1080p"]);
    expect(m.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 });
    expect(cangyuanVideoTransport(m.id)?.submit?.mappings).toContainEqual(expect.objectContaining({ target: "/generate_audio" }));
    expect(validateCangyuanVideoRequest(req(m.id, { duration: 30, resolution: "1080p", generate_audio: true }))).toEqual([]);
    expect(validateCangyuanVideoRequest(req(m.id, { duration: 31 }))).not.toEqual([]);
  });
  it("uses the newer sd17 duration limits and rejects saved frame roles instead of reassigning them", () => {
    const id = "sd17-seedance-2.5-3", input = { ...req(id, { duration: 30, resolution: "720P" }), assets: [{ id: "original", kind: "image" as const, role: "firstFrame" as const, mimeType: "image/png", url: "https://media.example/original.png" }] };
    expect(validateCangyuanVideoRequest(req(id, { duration: 5 }))).toEqual([]);
    expect(validateCangyuanVideoRequest(req(id, { duration: 30 }))).not.toEqual([]);
    expect(validateCangyuanVideoRequest(input)).not.toEqual([]);
    expect(normalizeCangyuanVideoParameters(input)).toHaveProperty("first_image_url", input.assets[0]!.url);
    expect(normalizeCangyuanVideoParameters(input)).not.toHaveProperty("reference_image_urls");
  });
  it("preserves gv5 first-frame support while refusing tail frames and mixed reference modes", () => {
    const id = "gv5-grok-imagine-1.5", m = cangyuanVideoModel({ id, name: id, operations: [] });
    expect(m.metadata).toMatchObject({ supportsFirstLastFrames: true, supportsLastFrame: false });
    expect(m.limits?.maxInputImages).toBe(5);
    expect(validateCangyuanVideoRequest(req(id, { duration: 15, first_image_url: "https://media.example/first.png" }))).toEqual([]);
    expect(validateCangyuanVideoRequest(req(id, { duration: 15, last_image_url: "https://media.example/last.png" }))).not.toEqual([]);
    expect(validateCangyuanVideoRequest(req(id, { first_image_url: "https://media.example/first.png", reference_image_urls: ["https://media.example/ref.png"] }))).not.toEqual([]);
  });
});
