import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseJiasuVideoApiExampleTemplate, readJiasuVideoApiExampleTemplate } from "./jiasu-api-examples.js";
import { jiasuVideoApiExampleContract, latestJiasuVideoApiExampleContract } from "./jiasu-api-example-contract.js";
import { jiasuVideoModel, jiasuVideoModelIds, jiasuVideoRequestIssues, normalizeJiasuVideoParameters } from "./jiasu-video-contract.js";
import { jiasuCatalogMediaPricing, jiasuCatalogRecord } from "./jiasu-catalog-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import type { ModelDescriptor, NormalizedRequest } from "./contracts.js";
const frozen = JSON.parse(readFileSync(new URL("./fixtures/jiasu-plaza-20261028.json", import.meta.url), "utf8"));
const split = JSON.parse(readFileSync(new URL("./fixtures/jiasu-api-examples-20261028.json", import.meta.url), "utf8"));
const request = (id: string, parameters = {}): NormalizedRequest => ({ connectionId: "offline", idempotencyKey: "offline", operation: "video.generate", prompt: "offline", model: id, parameters });
const model = (id: string): ModelDescriptor => { const raw = frozen.plaza.data.find((m: { model_name: string }) => m.model_name === id); return { id, name: id, operations: [], metadata: { jiasuCatalogCheckedAt: "2026-10-28T06:12:03.928Z", jiasuCatalogRecord: jiasuCatalogRecord(raw) } }; };

describe("Jiasu October28 declaration and split API examples", () => {
  it("reads the API template from current published pricing-route chunks without executing scripts", async () => {
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      expect(init?.headers).toBeUndefined();
      expect(init?.method ?? "GET").toBe("GET");
      if (String(url) === "https://ai.jiasuapi.com/") return new Response(`<script src="${new URL(split.entryUrl).pathname}"></script>`);
      if (String(url) === split.entryUrl) return new Response(split.routeAndRuntimeExcerpt);
      if (String(url) === split.templateUrl) return new Response(split.templateBody);
      return Response.json({}, { status: 404 });
    });
    const template = await readJiasuVideoApiExampleTemplate(fetcher, split.sampledAt);
    expect(template).toMatchObject({ sourceUrl: split.templateUrl, sourceSha256: split.templateSha256, sourceStatus: "live", values: { duration: 5, ratio: "16:9", resolution: "720p" }, fields: ["model", "prompt", "duration", "ratio", "resolution", "images", "audios"] });
    expect(fetcher.mock.calls.length).toBeLessThanOrEqual(18);
    expect(fetcher.mock.calls.every(([url]) => new URL(String(url)).origin === "https://ai.jiasuapi.com")).toBe(true);
    expect(latestJiasuVideoApiExampleContract("sd-2.5-j5-v2", jiasuVideoApiExampleContract("sd-2.5-j5-v2", template!))?.sourceUrl).toBe(split.templateUrl);
    expect(parseJiasuVideoApiExampleTemplate(split.templateBody, "https://foreign.invalid/static/js/async/8080.bb1fcef103.js", split.sampledAt)).toBeUndefined();
    expect(parseJiasuVideoApiExampleTemplate(split.templateBody, split.templateUrl + "?token=example", split.sampledAt)).toBeUndefined();
  });
  it("does not invent optional script paths when the runtime map or exact pricing route is missing", async () => {
    const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith("/") ? new Response('<script src="/static/js/index.0123456789.js"></script>') : new Response('const untrusted="https://foreign.invalid/static/js/async/8080.0123456789.js";'));
    expect(await readJiasuVideoApiExampleTemplate(fetcher, split.sampledAt)).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("exposes j5-v2's two explicit resolutions, retaining chosen1080p on the wire and its tariff", () => {
    const id = "sd-2.5-j5-v2", m = jiasuVideoModel(id, model(id), "vip")!;
    expect(m.parameters?.find(p => p.key === "resolution")?.options?.map(x => x.value)).toEqual(["720p", "1080p"]);
    const input = request(id, { duration: 5, resolution: "1080p" });
    expect(jiasuVideoRequestIssues(input, model(id), "vip")).toEqual([]);
    expect(normalizeJiasuVideoParameters(input, model(id), "vip").resolution).toBe("1080p");
    const raw = frozen.plaza.data.find((m: { model_name: string }) => m.model_name === id);
    const quote = jiasuCatalogMediaPricing(raw, { supplierSiteUrl: "https://ai.jiasuapi.com", group: "vip", groupMultiplier: 1, currency: "CNY" })!;
    expect(modelPriceAmount(quote.pricing, { resolution: "1080p" })).toBe(9);
    const j3 = frozen.plaza.data.find((m: { model_name: string }) => m.model_name === "sd-2.5-J3-doubao");
    expect(modelPriceAmount(jiasuCatalogMediaPricing(j3, { supplierSiteUrl: "https://ai.jiasuapi.com", group: "vip", groupMultiplier: 1, currency: "CNY" })!.pricing, { resolution: "1080p" })).toBe(4.5);
  });
  it.each(["sd-2.5-J3-1080", "sd2.0-933-hm", "sd2.0-900-hm", "sd2.5-30-10-10-hm"])("recognizes public-only %s without turning zero placeholders into a quote", id => {
    expect(jiasuVideoModelIds()).toContain(id);
    expect(jiasuVideoModel(id)?.metadata?.generationVerified).toBe(false);
    const row = frozen.public.data.find((m: { model_name: string }) => m.model_name === id);
    expect(jiasuCatalogMediaPricing(row, { supplierSiteUrl: "https://ai.jiasuapi.com", group: "vip", groupMultiplier: 1, currency: "CNY" })).toBeUndefined();
    expect(frozen.plaza.data.some((m: { model_name: string }) => m.model_name === id)).toBe(false);
  });
});
