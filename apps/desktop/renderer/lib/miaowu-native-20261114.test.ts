import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encryptSecret, GenericRestAdapter, StaticConnectionResolver, selectModelQuote, type ModelDescriptor, type RestConnectorConfig } from "@super-canvas/providers";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import { miaowuCatalogFromPricing, miaowuConnectorForModels, miaowuModelsForGroup } from "./miaowu-catalog";
import { applyMiaowuImageSchema, parseMiaowuImageSchema } from "./miaowu-image-schema";
import { applyMiaowuVideoSchema, parseMiaowuVideoSchema } from "./miaowu-video-schema";
import { scanMiaowuConnection, syncMiaowuConnection } from "./miaowu-server";
import { MIAOWU_BASE_URL, MIAOWU_PRESET_ID } from "./miaowu-presets";

const fixture = JSON.parse(readFileSync(new URL("./miaowu-native-20261114.fixture.json", import.meta.url), "utf8"));
const newlyNative = ["seedance-2.5-flash", "seedance-2.5-flash-s", "seedance-2.5-tj", "seedance_v2.0", "seedream_5.5"];
const models = () => miaowuModelsForGroup(miaowuCatalogFromPricing(fixture.pricing), "default");
function currentModel(id: string): ModelDescriptor {
  const base = models().find(model => model.id === id)!;
  const receipt = { id, sourceUrl: `${MIAOWU_BASE_URL}/v1/dream/model_schema?model=${encodeURIComponent(id)}`, checkedAt: fixture.checkedAt, status: "live" as const };
  return fixture.schemas[id].type === "image"
    ? applyMiaowuImageSchema(base, { ...receipt, contract: parseMiaowuImageSchema(id, fixture.schemas[id]) })
    : applyMiaowuVideoSchema(base, { ...receipt, contract: parseMiaowuVideoSchema(id, fixture.schemas[id]) });
}
afterEach(() => {
  delete (globalThis as Record<string, unknown>).__superCanvasRepository;
  delete (globalThis as Record<string, unknown>).__superCanvasMiaowuCatalog;
  vi.unstubAllEnvs(); vi.unstubAllGlobals();
});

describe("Miaowu 14 November exact native update", () => {
  it("parses all 46 same-Key schemas, including Seedream 5.5's automatic reference route", () => {
    expect(fixture.mediaModelIds).toHaveLength(46);
    for (const id of fixture.mediaModelIds) expect(() => currentModel(id)).not.toThrow();
    expect(currentModel("seedream_5.5")).toMatchObject({ operations: ["image.generate", "image.edit"], limits: { maxInputImages: 9 },
      pricing: { billingUnit: "request", currency: "CNY", tiers: [{ value: "2K", price: .08 }] } });
    for (const id of ["mjv8.2", "niji7", "seedance-2.5-cheap", "DB-SD-2.5"]) expect(fixture.mediaModelIds).not.toContain(id);
  });

  it.each(newlyNative)("preserves %s's exact current parameters through a saved connector and request", async id => {
    const model = currentModel(id), image = model.outputKinds?.includes("image");
    const fields = fixture.schemas[id].request_schema.properties.params.properties;
    const resolution = fields.size.enum[0], ratio = fields.ratio.enum[0];
    const duration = image ? undefined : fields.seconds["x-dream-integer-string-max"];
    const connector = structuredClone(miaowuConnectorForModels([model]));
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ id: "offline-task", status: "queued" }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "same-key", provider: "rest", baseUrl: MIAOWU_BASE_URL, apiKey: "synthetic",
      settings: { connector, modelCatalogModels: connector.models, scannedModelIds: [id], modelScanStatus: "live" } }]), { fetch: fetcher });
    await adapter.submit({ connectionId: "same-key", idempotencyKey: "offline", model: id, operation: image ? "image.edit" : "video.image-to-video", prompt: "reference",
      parameters: { resolution, aspect_ratio: ratio, ...(duration ? { duration } : {}) },
      assets: [{ id: "original", kind: "image", mimeType: "image/png", url: "https://media.example/original.png" }] });
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${MIAOWU_BASE_URL}/v1/${image ? "images" : "videos"}`);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ model: id, prompt: "reference", resolution, ratio,
      ...(duration ? { seconds: duration } : {}), image_urls: ["https://media.example/original.png"] });
    expect(selectModelQuote(model, { resolution, duration, has_reference_video: false }).amount).toBe(fixture.schemas[id].pricing_display.groups.default.rules[0].price);
  });

  it("prices fixed-cost output plus measured input-video seconds without multiplying output cost by output duration", () => {
    const model = currentModel("seedance-2.0-fast-deal");
    expect(model.metadata?.miaowuInputVideoPricing).toMatchObject({ unit: "second", rules: [{ resolution: "720p", price: .2 }, { price: .2 }] });
    expect(selectModelQuote(model, { resolution: "720p", duration: 15, has_reference_video: true, reference_video_seconds: 7 })).toMatchObject({ amount: 2.3, additionalRequestAmount: 1.4, historical: false, estimatePricing: { billingUnit: "request" } });
    expect(selectModelQuote(model, { resolution: "720p", duration: 15, has_reference_video: true }).amount).toBeUndefined();
    expect(selectModelQuote(model, { resolution: "720p", duration: 15, has_reference_video: false })).toMatchObject({ amount: 2.3 });
  });

  it("scans and resynchronizes every new native ID while preserving selection and keeping generic-only names out of guessed media routes", async () => {
    const master = "offline-master", key = "offline-key";
    vi.stubEnv("MASTER_KEY", master);
    const unexpected = vi.fn(async () => { throw new Error("Unexpected network"); }); vi.stubGlobal("fetch", unexpected);
    let saved: ProviderConnectionRecord = { id: "same-key", name: "Miaowu default", provider: "rest", encryptedSecret: encryptSecret(key, master), createdAt: "original", updatedAt: "original",
      config: { preset: MIAOWU_PRESET_ID, baseUrl: MIAOWU_BASE_URL, supplierKey: "miaowu", modelGroup: "default", accountKeyGroup: "default", usage: "canvas", defaultModel: "user-saved-model" } };
    (globalThis as Record<string, unknown>).__superCanvasRepository = {
      getConnection: async () => structuredClone(saved),
      saveConnection: async (value: ProviderConnectionRecord) => (saved = { ...value, createdAt: "original", updatedAt: "saved" }),
    };
    const transport = vi.fn<typeof fetch>(async (url, init) => {
      const u = new URL(String(url));
      if (u.pathname === "/api/pricing") return Response.json(fixture.pricing);
      expect(init?.method).toBe("GET");
      if (u.pathname === "/v1/models") return Response.json(fixture.openaiModels);
      if (u.pathname === "/v1/dream/model_list") return Response.json({ data: fixture.mediaModelIds.map((id: string) => fixture.schemas[id]) });
      if (u.pathname === "/v1/dream/model_schema") return Response.json(fixture.schemas[u.searchParams.get("model")!]);
      throw new Error(`Unexpected path ${u.pathname}`);
    });
    const scan = await scanMiaowuConnection(saved.id, { fetch: transport, forcePricing: true });
    expect(scan).toMatchObject({ status: "live", complete: true });
    const synced = await syncMiaowuConnection(saved.id);
    for (const current of [scan.connection!, synced!]) {
      expect(current.config.defaultModel).toBe("user-saved-model");
      const connector = current.config.connector as unknown as RestConnectorConfig;
      for (const id of newlyNative) expect(connector.models?.find(m => m.id === id)?.metadata?.canvasRunnable).toBe(true);
      for (const id of ["mjv8.2", "niji7"]) {
        expect((current.config.scannedModelIds as string[])).toContain(id);
        const model = connector.models?.find(m => m.id === id);
        expect(model?.outputKinds ?? []).not.toContain("image");
        expect(connector.modelOverrides?.[id]).toBeUndefined();
      }
    }
    expect(unexpected).not.toHaveBeenCalled();
  });
});
