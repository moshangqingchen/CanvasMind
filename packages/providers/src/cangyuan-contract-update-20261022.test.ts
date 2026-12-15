import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { cangyuanVideoModel, validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import { StaticConnectionResolver } from "./credentials.js";
import { modelPriceAmount } from "./media-billing.js";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";

const f = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-contract-update-20261022.json", import.meta.url), "utf8"));
const baseUrl = "https://ai.cangyuansuanli.cn";
const input = (id: string, parameters: Record<string, unknown> = {}, assets: ProviderAssetInput[] = []): NormalizedRequest => ({
  connectionId: "offline", model: id, prompt: "offline contract", operation: "video.generate", parameters, assets, idempotencyKey: "offline" });
const image = (role: ProviderAssetInput["role"]): ProviderAssetInput => ({ id: String(role), kind: "image", role, mimeType: "image/png", url: `https://media.example/${role}.png` });

describe("Cangyuan 22 October current full model contracts", () => {
  it.each(["wan6-wan3.0", "sd7-seedance-2.0-720p", "sd7-seedance-2.0-1080p", "kling-o3"])("submits %s once and resumes the saved original task", async id => {
    const model = cangyuanVideoModel({ id, name: id, operations: [] });
    const connector: RestConnectorConfig = { auth: { type: "bearer" }, models: [model], restrictModels: true,
      submit: { path: "/outdated", method: "POST", bodyMode: "json" }, output: { path: "$.old", kind: "video" } };
    const resolver = new StaticConnectionResolver([{ id: "offline", provider: "rest", apiKey: "offline", baseUrl, settings: { connector: JSON.parse(JSON.stringify(connector)) } }]);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "original", status: "queued" }))
      .mockResolvedValueOnce(Response.json({ id: "original", status: "completed", video_url: "https://media.example/original.mp4" }));
    const request = input(id, { duration: 10, resolution: id === "wan6-wan3.0" ? "720P" : "1080p", aspect_ratio: "16:9",
      ...(id !== "kling-o3" ? { generate_audio: false } : {}) }, [image("reference")]);
    const before = structuredClone(request), adapter = () => new GenericRestAdapter(resolver, { fetch: fetcher });
    expect(await adapter().validate(request)).toEqual({ valid: true, issues: [] });
    expect(fetcher).not.toHaveBeenCalled();
    const task = await adapter().submit(request);
    expect(String(fetcher.mock.calls[0]![0])).toBe(`${baseUrl}/v1/videos`);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]!.body))).toMatchObject({ model: id, duration: 10, reference_image_urls: [request.assets![0]!.url] });
    const completed = await adapter().poll(JSON.parse(JSON.stringify(task)));
    expect(completed.status).toBe("succeeded");
    expect(String(fetcher.mock.calls[1]![0])).toBe(`${baseUrl}/v1/videos/original`);
    expect(await adapter().extractOutputs(completed.result)).toMatchObject([{ kind: "video", url: "https://media.example/original.mp4" }]);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(request).toEqual(before);
  });
  it("keeps WAN6's latest 1080P prohibition and frame/reference exclusivity without changing saved inputs", () => {
    const model = cangyuanVideoModel({ id: "wan6-wan3.0", name: "WAN6", operations: [] });
    expect(model.parameters?.find(p => p.key === "resolution")).toMatchObject({ default: "720P", allowCustomValue: true, options: [{ label: "480P", value: "480P" }, { label: "720P", value: "720P" }] });
    for (const request of [input(model.id, { resolution: "1080P" }), input(model.id, {}, [image("firstFrame"), image("reference")]), input(model.id, {}, [image("lastFrame")])]) {
      const before = structuredClone(request); expect(validateCangyuanVideoRequest(request).length).toBeGreaterThan(0); expect(request).toEqual(before);
    }
    expect(validateCangyuanVideoRequest(input(model.id, { duration: 6, resolution: "provider-open-value" }, [image("firstFrame")]))).toEqual([]);
  });
  it("validates Kling's image-only inputs, prompt limit and explicit 4k restriction, without recasting first-frame roles", () => {
    const id = "kling-o3", model = cangyuanVideoModel({ id, name: id, operations: [] });
    expect(model.limits).toMatchObject({ maxInputImages: 3, maxInputVideos: 0, maxInputAudios: 0, maxPromptCharacters: 2500 });
    for (const request of [input(id, { resolution: "4k" }), { ...input(id), prompt: "x".repeat(2501) }, input(id, {}, [image("firstFrame")]),
      input(id, { generate_audio: true }), input(id, {}, Array.from({ length: 4 }, (_, i) => ({ ...image("reference"), url: `https://media.example/${i}.png` })))])
      expect(validateCangyuanVideoRequest(request).length).toBeGreaterThan(0);
  });
  it.each(["doubao-seedance-2-0-mini-260615", "doubao-seedance-2-0-fast-260128"])("restores %s's exact official resolution suggestions without granting other groups", id => {
    const model = cangyuanVideoModel({ id, name: id, operations: [], metadata: { canvasRunnable: false } });
    expect(model.metadata?.canvasRunnable).toBe(false);
    expect(model.parameters?.find(p => p.key === "resolution")?.options?.map(o => o.value)).toEqual(["480p", "720p", "1080p", "4k"]);
    expect(validateCangyuanVideoRequest(input(id, { duration: 15, resolution: "4k" }))).toEqual([]);
  });
  it.each([["wan6-wan3.0", "480P", 1.9], ["wan6-wan3.0", "720P", 2.4], ["sd7-seedance-2.0-720p", "720p", 4.9],
    ["sd7-seedance-2.0-1080p", "1080p", 6.9], ["kling-o3", "1080p", 3.2], ["sd8-seedance-2.5-n", "480p", 7.9],
    ["sd8-seedance-2.5-n", "720p", 9.9], ["sd8-seedance-2.5-n", "1080p", 13.9]] as const)("quotes %s %s by request", (id, resolution, amount) => {
    const row = f.pricingRows.find((r: { model_name: string }) => r.model_name === id);
    for (const group of ["VIDEO", "全模型-无claude/gpt"]) {
      const quote = cangyuanCatalogVideoPricing(row, { supplierSiteUrl: baseUrl, group, multiplier: 1, checkedAt: f.checkedAt })!;
      expect(quote.pricing).toMatchObject({ billingUnit: "request", currency: "CNY" });
      expect(modelPriceAmount(quote.pricing!, { resolution, duration: 30 })).toBe(amount);
    }
    expect(cangyuanCatalogVideoPricing(row, { supplierSiteUrl: baseUrl, group: "IMAGE", multiplier: 1 })).toBeUndefined();
  });
});
