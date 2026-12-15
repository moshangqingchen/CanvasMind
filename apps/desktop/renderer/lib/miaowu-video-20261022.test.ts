import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenericRestAdapter, StaticConnectionResolver, type ModelDescriptor, type NormalizedRequest } from "@super-canvas/providers";
import { modelPriceAmount } from "@super-canvas/providers/media-billing";
import { miaowuConnectorForModels } from "./miaowu-catalog";
import { applyMiaowuVideoSchema, parseMiaowuVideoSchema } from "./miaowu-video-schema";
import { scanMiaowuKeyModels } from "./miaowu-server";

const fixture = JSON.parse(readFileSync(new URL("./miaowu-native-20261022.fixture.json", import.meta.url), "utf8"));
const base = "https://api.miaowuai.store";
function modelFor(id: string, sourceUrl = `${base}/v1/dream/model_schema?model=${encodeURIComponent(id)}`): ModelDescriptor {
  return applyMiaowuVideoSchema({ id, name: id, operations: ["video.generate"], outputKinds: ["video"], metadata: { marketplaceGroup: "default", parameterSource: "key-model-scan" } },
    { id, sourceUrl, checkedAt: fixture.checkedAt, status: "live", httpStatus: 200, contract: parseMiaowuVideoSchema(id, fixture.data.find((r: { id: string }) => r.id === id)) });
}
afterEach(() => vi.unstubAllGlobals());

describe("Miaowu latest native schema and price integration", () => {
  it.each([["seedance-2.0-pro", 5, 15, 9, 3, 3], ["seedance-2.5-deal", 4, 30, 30, 10, 10], ["seedance-2.5-pro", 10, 30, 30, 10, 10]] as const)(
    "exposes %s exact limits and recovers the same task without changing saved choices", async (id, min, max, images, videos, audios) => {
      const model = modelFor(id);
      expect(model.parameters?.find(p => p.key === "duration")).toMatchObject({ min, max });
      expect(model.limits).toMatchObject({ maxInputImages: images, maxInputVideos: videos, maxInputAudios: audios });
      const connector = miaowuConnectorForModels([model]);
      const resolver = new StaticConnectionResolver([{ id: "offline", provider: "rest", baseUrl: base, apiKey: "offline", settings: {
        connector: JSON.parse(JSON.stringify(connector)), modelCatalogModels: [model], modelGroup: "default", accountKeyGroup: "default", usage: "canvas", scannedModelIds: [id], modelScanStatus: "live" } }]);
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "same-original-task", status: "queued" }))
        .mockResolvedValueOnce(Response.json({ id: "same-original-task", status: "completed", url: "/v1/videos/same-original-task/content" }));
      const request: NormalizedRequest = { connectionId: "offline", operation: "video.image-to-video", model: id, prompt: "offline", idempotencyKey: "offline",
        parameters: { duration: max, resolution: "720p", aspect_ratio: "16:9", mode: "saved-legacy-mode" }, assets: [
          { id: "image", kind: "image", mimeType: "image/png", url: "https://media.example/original-alpha.png" },
          { id: "video", kind: "video", mimeType: "video/mp4", url: "https://media.example/original.mp4" },
          { id: "audio", kind: "audio", mimeType: "audio/mpeg", url: "https://media.example/original.mp3" }] };
      const before = structuredClone(request), adapter = () => new GenericRestAdapter(resolver, { fetch: fetcher });
      const task = await adapter().submit(request);
      expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ model: id, seconds: max, resolution: "720p", ratio: "16:9",
        image_urls: [request.assets![0]!.url], video_urls: [request.assets![1]!.url], audio_urls: [request.assets![2]!.url] });
      expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).not.toHaveProperty("mode");
      const done = await adapter().poll(JSON.parse(JSON.stringify(task)));
      expect(done.status).toBe("succeeded");
      expect(await adapter().extractOutputs(done.result)).toMatchObject([{ url: `${base}/v1/videos/same-original-task/content` }]);
      expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
      expect(request).toEqual(before);
      expect((await adapter().validate({ ...request, parameters: { ...request.parameters, duration: max + 1 } })).valid).toBe(false);
    });
  it("applies native default-group display prices once and keeps them conditional on resolution", () => {
    for (const [id, resolution, rate, unit] of [["seedance-2.0-pro", "480p", .28, "second"], ["seedance-2.0-pro", "720p", .56, "second"],
      ["seedance-2.5-deal", "480p", .375, "second"], ["seedance-2.5-deal", "720p", .625, "second"], ["seedance-2.5-pro", "720p", 6, "request"]] as const) {
      const model = modelFor(id); expect(model.pricing).toMatchObject({ currency: "CNY", billingUnit: unit });
      expect(modelPriceAmount(model.pricing!, { resolution, duration: 15 })).toBe(rate);
    }
    expect(modelFor("seedance-2.5-pro").limits?.maxPromptCharacters).toBe(5000);
    const model = modelFor("seedance-2.0-pro");
    const differentGroup = applyMiaowuVideoSchema({ ...model, pricing: undefined, metadata: { marketplaceGroup: "vip" } }, {
      id: model.id, sourceUrl: `${base}/v1/dream/model_list`, checkedAt: fixture.checkedAt, status: "live", contract: parseMiaowuVideoSchema(model.id, fixture.data.find((r: { id: string }) => r.id === model.id)) });
    expect(differentGroup.pricing).toBeUndefined();
  });
  it("uses fresh same-Key inline schemas after individual 503s, retaining real source and failure evidence", async () => {
    const noNetwork = vi.fn(async () => { throw new Error("Real network forbidden"); }); vi.stubGlobal("fetch", noNetwork);
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      expect(init?.method).toBe("GET"); expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer offline");
      const url = new URL(String(input));
      if (url.pathname === "/v1/models") return Response.json({ data: [{ id: "seedance-2.0-pro" }] });
      if (url.pathname === "/v1/dream/model_list") return Response.json(fixture);
      return Response.json({ error: "upstream temporarily unavailable" }, { status: 503 });
    });
    const scan = await scanMiaowuKeyModels("offline", { fetch: fetcher, baseUrl: base });
    const receipt = scan.videoSchemas?.["seedance-2.0-pro"];
    expect(receipt).toMatchObject({ status: "live", sourceUrl: `${base}/v1/dream/model_list`, schemaEndpointFailure: { httpStatus: 503 } });
    expect(applyMiaowuVideoSchema({ id: "seedance-2.0-pro", name: "pro", operations: ["video.generate"], outputKinds: ["video"], metadata: { marketplaceGroup: "default" } }, receipt).pricing?.unitAmount).toBe(.56);
    expect(noNetwork).not.toHaveBeenCalled();
  });
  it.each([401, 403, 404])("does not override individual HTTP%s with an inline schema", async status => {
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input));
      return Response.json(url.pathname === "/v1/models" ? { data: [] } : url.pathname === "/v1/dream/model_list" ? { data: [fixture.data.find((r: { id: string }) => r.id === "seedance-2.0-pro")] } : { error: "denied" },
        { status: url.pathname.endsWith("model_schema") ? status : 200 });
    });
    const receipt = (await scanMiaowuKeyModels("offline", { fetch: fetcher, baseUrl: base })).videoSchemas?.["seedance-2.0-pro"];
    expect(receipt?.status).toBe(status === 404 ? "unsupported" : "unauthorized"); expect(receipt?.contract).toBeUndefined();
  });
});
