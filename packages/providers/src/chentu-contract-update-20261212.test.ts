import { describe, expect, it, vi } from "vitest";
import { chentuSeedreamDescriptor } from "./chentu-seedream.js";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";
import { StaticConnectionResolver } from "./credentials.js";
import { OpenAIImageAdapter } from "./openai.js";
import { normalizeRemainingVideoParameters, remainingVideoModel, remainingVideoRequestIssues, remainingVideoTransport } from "./remaining-video-contracts.js";
import { chentuDecemberOfferContract, parseSupplierCatalog } from "./supplier-catalog.js";

const site = "https://tu.988236.xyz";
const group = "视频模型";
const context = { group, baseUrl: site };
const request = (model: string, parameters: Record<string, unknown>, assets: ProviderAssetInput[] = []): NormalizedRequest =>
  ({ model, parameters, assets, operation: "video.generate", idempotencyKey: "fixture", connectionId: "fixture", prompt: "测试" });
const issues = (req: NormalizedRequest) => remainingVideoRequestIssues("chentu", req, context).map(issue => issue.path);
const clip = (kind: "video" | "audio", durationSeconds: number): ProviderAssetInput =>
  ({ id: kind, kind, durationSeconds, mimeType: kind === "video" ? "video/mp4" : "audio/mpeg", url: `https://media.example/${kind}` });

describe("辰途 12 月 12 日广场与视频专册", () => {
  it.each([
    ["seedance-2.0-Fast-线路7", "720p", 15, 16, 9],
    ["seedance-2.0-Mini-线路7", "720p", 4, 3, 9],
    ["seedance2.0-满血特惠线路7", "4k", 15, 30, 9],
    ["seedance2.5flash-满血特惠线路7", "480p", 16, 31, 10],
    ["seedance2.5-满血特惠线路7", "1080p", 20, 16, 30],
  ] as const)("scopes %s and preserves its published choices", (id, resolution, duration, invalid, count) => {
    expect(chentuDecemberOfferContract(site, "default", id)).toBeUndefined();
    expect(chentuDecemberOfferContract(site + ".invalid", group, id)).toBeUndefined();
    expect(chentuDecemberOfferContract(site, group, id)).toMatchObject({
      protocol: "openai-videos", limits: { maxInputImages: count }, metadata: { generationVerified: false },
    });
    const params = { duration, resolution, aspect_ratio: "21:9" };
    expect(issues(request(id, params))).toEqual([]);
    expect(issues(request(id, { ...params, duration: invalid }))).toContain("parameters.duration");
    expect(issues(request(id, params, [clip("video", 3)]))).toContain("assets");
    expect(issues(request(id, { ...params, references: [{ source: "https://media.example/clip" }] }))).toContain("assets");
    expect(normalizeRemainingVideoParameters("chentu", request(id, params), context))
      .toMatchObject({ seconds: duration, resolution, aspect_ratio: "21:9" });
    expect(remainingVideoTransport("chentu", id, context)).toMatchObject({
      submit: { path: "/v1/videos" }, poll: { path: "/v1/videos/{taskId}" }, output: { contentFallback: { path: "/v1/videos/{taskId}/content" } },
    });
  });
  it("preserves the exact route 7 duration list and Mini prompt limit", () => {
    const duration = remainingVideoModel("chentu", "seedance2.5-满血特惠线路7", undefined, context)?.parameters?.find(x => x.key === "duration");
    expect(duration?.options?.map(x => x.value)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 20, 25, 30]);
    const mini = request("seedance-2.0-Mini-线路7", { resolution: "480p" });
    expect(issues({ ...mini, prompt: "图".repeat(112001) })).toEqual(expect.arrayContaining(["prompt", "parameters.resolution"]));
  });
  it("applies HappyWan route 4 reference timing, input order and billing without borrowing another route", () => {
    const id = "happywan-线路4", parameters = { resolution: "720p" };
    const video = clip("video", 45), audio = clip("audio", 44);
    const good = request(id, parameters, [video, audio]);
    expect(issues(good)).toEqual([]);
    expect(normalizeRemainingVideoParameters("chentu", good, context)).toMatchObject({
      seconds: 5, reference_videos: [video.url], reference_audios: [audio.url],
    });
    expect(issues(request(id, parameters, [audio]))).toContain("assets");
    expect(issues(request(id, parameters, [video, clip("video", 1)]))).toContain("assets");
    expect(issues(request(id, { duration: 46 }))).toContain("parameters.duration");
    expect(chentuDecemberOfferContract(site, group, "seedance-2.5-满血2-线路4")?.limits)
      .toMatchObject({ maxInputImages: 30, maxInputAudios: 10, maxInputVideos: 10, maxInputAssets: 50 });
  });
  it("keeps the image alias scoped and uses its own group rate", () => {
    const id = "seedream-5.0-pro全参", stable = "seedream稳定生图";
    expect(chentuDecemberOfferContract(site, "seedream生图", id)).toBeUndefined();
    expect(chentuDecemberOfferContract("https://token.secure-skill.com", stable, id)).toBeUndefined();
    const offer = parseSupplierCatalog({ group_ratio: { [stable]: 1.4 }, data: [{ model_name: id, model_price: .085714285714,
      quota_type: 1, enable_groups: [stable], supported_endpoint_types: ["openai"] }] }, { supplierSiteUrl: site, currency: "CNY" }).groups[0]?.models[0];
    expect(offer).toMatchObject({ capability: "image", protocol: "openai-images", priceLabel: "¥0.12/请求",
      metadata: { generationVerified: false, modelScopeOperations: ["image.generate"] } });
    expect(offer?.metadata?.canvasRunnable).not.toBe(true);
  });
  it.each(["seedream-5.0-pro全参", "seedream-5.0-pro", "seedream-5.5"])("passes explicit size, count and return format for %s", async id => {
    const stable = "seedream稳定生图";
    const model = chentuSeedreamDescriptor(id, stable)!;
    expect(model.parameters?.find(p => p.key === "size")?.options?.some(o => o.label.startsWith("4K"))).toBe(true);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ data: [{ b64_json: "YQ==" }] }));
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "fixture", provider: "openai", apiKey: "fixture", baseUrl: site + "/v1",
      settings: { supplierKey: "chentu", modelGroup: stable, accountKeyGroup: stable, modelScanStatus: "live", scannedModelIds: [id], modelCatalogModels: [model] } }]), { fetch: fetcher });
    const parameters = { n: 2, size: "3840x2160", response_format: "b64_json" };
    const req = { ...request(id, parameters), operation: "image.generate" as const };
    expect((await adapter.validate(req)).issues).toEqual([]);
    await adapter.submit(req);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({ model: id, ...parameters });
  });
});
