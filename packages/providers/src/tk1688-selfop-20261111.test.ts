import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { NormalizedRequest } from "./contracts.js";
import { parseTk1688Marketplace } from "./tk1688-catalog.js";
import { isTk1688SelfopImageModel } from "./tk1688-model-policy.js";
import { isTk1688VideoModel, tk1688VideoModel, tk1688VideoTransport, normalizeTk1688VideoParameters, tk1688VideoRequestIssues } from "./tk1688-video-contract.js";
import { remainingVideoTransport } from "./remaining-video-contracts.js";
import { modelPriceAmount } from "./media-billing.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/tk1688-selfop-20261111.json", import.meta.url), "utf8"));
const parsed = () => parseTk1688Marketplace(fixture, undefined, { checkedAt: "2026-11-11" });
const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "tk", model, operation: "video.generate", prompt: "test", idempotencyKey: "test", parameters });

describe("Tk1688 exact first-party self-operated media", () => {
  it("includes 18 video and 15 image SKUs and keeps Key permission boundaries", () => {
    const result = parsed();
    expect(result.models).toHaveLength(33);
    expect(result.models.filter(model => model.outputKinds?.includes("video"))).toHaveLength(18);
    expect(result.models.filter(model => model.outputKinds?.includes("image"))).toHaveLength(15);
    const id = "dreamina-gpt-image-2-5-flare-4k";
    expect(parseTk1688Marketplace(fixture, undefined, { keyModelIds: [id] }).models.map(model => model.id)).toEqual([id]);
    expect(isTk1688SelfopImageModel(id)).toBe(true);
    expect(isTk1688SelfopImageModel(id + "@s999c1")).toBe(false);
  });

  it("recognizes the current live virtual selfop row alongside its identical offline legacy listing without forgiving identity or tariff conflicts", () => {
    const own = fixture.data.items.find((row: { alias: string }) => row.alias === "dreamina-gpt-image-2-5-flare-4k");
    const legacy = { ...own, self_operated: undefined, channel_alive: false, channel_no: `商品#${own.id}`, description: "legacy channel copy" };
    const payload = (other: unknown) => ({ success: true, data: { items: [own, other], total: 2, fx_rate_cny_per_usd: fixture.data.fx_rate_cny_per_usd } });
    const current = parseTk1688Marketplace(payload(legacy));
    expect(current.complete).toBe(true);expect(current.models).toHaveLength(1);expect(current.excludedModelIds).toEqual([]);
    expect(current.models[0]?.metadata).toMatchObject({ tk1688SelfOperated: true, tk1688SupportedResolutions: ["4K"] });
    for (const change of [{ input_price_usd: own.input_price_usd + .01 }, { supplier_id: own.supplier_id + 1 }, { id: own.id + 1 }])
      expect(parseTk1688Marketplace(payload({ ...legacy, ...change })).excludedModelIds).toContain(own.alias);
  });

  it("keeps each published SKU resolution and currency tariff without inventing a pixel table", () => {
    const image = parsed().models.find(model => model.id === "dreamina-gpt-image-2-5-flare-4k")!;
    expect(image.metadata).toMatchObject({ exclusiveResolutions: true, tk1688SupportedResolutions: ["4K"], tk1688SelfOperated: true });
    expect(image.parameters?.find(parameter => parameter.key === "resolution")?.options?.map(option => option.value)).toEqual(["auto", "4K"]);
    expect(image.parameters?.find(parameter => parameter.key === "quality")?.options?.at(-1)?.value).toBe("max");
    expect(image.pricing?.currency).toBe("CNY");
    const fx = fixture.data.fx_rate_cny_per_usd;
    expect(modelPriceAmount(image.pricing!, {})).toBeCloseTo(.084 * fx);
    const clip = parsed().models.find(model => model.id === "doubao-seedance-2-5-260628")!;
    expect(clip.outputKinds).toEqual(["video"]);
    expect(clip.pricing?.billingUnit).toBe("request");
    expect(modelPriceAmount(clip.pricing!, { duration: 15 })).toBeCloseTo(1.0815 * fx);
    expect(clip.parameters?.find(parameter => parameter.key === "duration")).toMatchObject({ min: 15, max: 15 });
  });

  it("maps multi-reference originals, ordered frame roles, count and the JSON task chain", () => {
    const id = "doubao-seedance-2-5-260628-sec-4k";
    expect(isTk1688VideoModel(id)).toBe(true);
    expect(isTk1688VideoModel(id + "@s999c1")).toBe(false);
    expect(tk1688VideoModel(id)?.metadata).toMatchObject({ videoOutputUpscaled: true, videoMinDuration: 4, videoMaxDuration: 30, generationVerified: false });
    expect(tk1688VideoModel("doubao-seedance-2-0-260128-sec-4k")?.metadata?.videoOutputUpscaled).toBe(false);
    const input = request(id, { duration: 6, resolution: "4k", ratio: "9:16", mode: "m2v", count: 2, images: ["https://media.example/image"], videos: ["https://media.example/video"], audios: ["https://media.example/audio"] });
    const before = structuredClone(input);
    expect(tk1688VideoRequestIssues(input)).toEqual([]);
    expect(normalizeTk1688VideoParameters(input)).toEqual({ seconds: 6, resolution: "4k", ratio: "9:16", mode: "m2v", count: 2, images: ["https://media.example/image"], videos: ["https://media.example/video"], audios: ["https://media.example/audio"] });
    expect(input).toEqual(before);
    const transport = remainingVideoTransport("tk1688", id)!;
    expect(transport.submit).toMatchObject({ path: "/v1/videos", bodyMode: "json" });
    expect(transport.poll?.path).toBe("/v1/videos/{taskId}");
    expect(transport.output?.path).toBe("$.urls");
    expect(tk1688VideoTransport("tx2.5-720p").submit?.bodyMode).toBe("multipart");
    const frames = request(id, { duration: 6 });
    frames.assets = [{ id: "last", kind: "image", role: "lastFrame", mimeType: "image/png", url: "https://media.example/last" }, { id: "first", kind: "image", role: "firstFrame", mimeType: "image/png", url: "https://media.example/first" }];
    expect(normalizeTk1688VideoParameters(frames)).toMatchObject({ mode: "first_last_frame", images: ["https://media.example/first", "https://media.example/last"] });
    expect(tk1688VideoRequestIssues(frames)).toEqual([]);
    frames.assets = frames.assets.slice(0, 1);
    expect(tk1688VideoRequestIssues(frames)).toEqual(expect.arrayContaining([expect.objectContaining({ path: "assets" })]));
  });

  it("rejects changed fixed clip specs and unconverted local media before generation", () => {
    const id = "doubao-seedance-2-5-260628";
    const input = request(id, { duration: 8, resolution: "1080p" }), before = structuredClone(input);
    expect(tk1688VideoRequestIssues(input).map(issue => issue.path)).toEqual(expect.arrayContaining(["parameters.duration", "parameters.resolution"]));
    expect(input).toEqual(before);
    const local = request("doubao-seedance-2-5-260628-sec", { duration: 4 });
    local.assets = [{ id: "local", kind: "image", mimeType: "image/png", data: new Uint8Array([1]) }];
    expect(tk1688VideoRequestIssues(local)).toEqual(expect.arrayContaining([expect.objectContaining({ path: "assets" })]));
  });
});
