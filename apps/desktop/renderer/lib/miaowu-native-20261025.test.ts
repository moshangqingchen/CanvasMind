import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GenericRestAdapter, StaticConnectionResolver, type ModelDescriptor, type NormalizedRequest } from "@super-canvas/providers";
import { modelPriceAmount } from "@super-canvas/providers/media-billing";
import { miaowuConnectorForModels } from "./miaowu-catalog";
import { parseMiaowuVideoSchema, applyMiaowuVideoSchema } from "./miaowu-video-schema";
import { parseMiaowuImageSchema, applyMiaowuImageSchema } from "./miaowu-image-schema";
import { scanMiaowuKeyModels } from "./miaowu-server";

const fixture = JSON.parse(readFileSync(new URL("./miaowu-native-20261025.fixture.json", import.meta.url), "utf8"));
const base = "https://api.miaowuai.store";
function model(id: string, group = "default"): ModelDescriptor {
  const raw = fixture.data.find((m: { id: string }) => m.id === id), kind = raw.type;
  const m: ModelDescriptor = { id, name: id, operations: [], outputKinds: [kind], metadata: { marketplaceGroup: group } };
  const receipt = { id, sourceUrl: `${base}/v1/dream/model_schema?model=${encodeURIComponent(id)}`, checkedAt: fixture.checkedAt, status: "live" as const };
  return kind === "video" ? applyMiaowuVideoSchema(m, { ...receipt, contract: parseMiaowuVideoSchema(id, raw) })
    : applyMiaowuImageSchema(m, { ...receipt, contract: parseMiaowuImageSchema(id, raw) });
}
const request = (id: string, parameters: Record<string, unknown>): NormalizedRequest => ({ connectionId: "offline", model: id, operation: "video.generate", prompt: "offline contract", idempotencyKey: "no-charge", parameters });
function adapter(m: ModelDescriptor, fetcher = vi.fn<typeof fetch>()) {
  return new GenericRestAdapter(new StaticConnectionResolver([{ id: "offline", provider: "rest", baseUrl: base, apiKey: "offline", settings: {
    connector: miaowuConnectorForModels([m]), modelCatalogModels: [m], modelGroup: "default", accountKeyGroup: "default", usage: "canvas", scannedModelIds: [m.id], modelScanStatus: "live" } }]), { fetch: fetcher });
}

describe("Miaowu 25 October exact native media contracts", () => {
  it("reads all 25 exact schemas without family aliases or copying default-group prices", () => {
    expect(fixture.data).toHaveLength(25);
    for (const raw of fixture.data) {
      const current = model(raw.id);
      expect(current.metadata?.parameterControlsUnavailable).toBe(false);
      expect(current.outputKinds).toContain(raw.type);
      expect(model(raw.id, "unquoted-group").pricing).toBeUndefined();
    }
    expect(model("midjourney-mj-v8.2").operations).toContain("image.edit");
    expect(model("midjourney-niji-v7").outputKinds).toEqual(["image"]);
  });
  it.each(["doubao-seedance-2.0", "doubao-seedance-2.0-fast", "doubao-seedance-2.0-mini", "doubao-seedance-2.5"])("keeps invalid saved %s duration and reports it before any POST", async id => {
    const m = model(id), fetcher = vi.fn<typeof fetch>(), a = adapter(m, fetcher);
    const input = request(id, { duration: 7, resolution: "720p", aspect_ratio: "16:9" }), before = structuredClone(input);
    expect(m.parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual(id.endsWith("2.5") ? [5, 10, 15, 30] : [5, 10, 15]);
    expect((await a.validate(input)).valid).toBe(false);
    expect(input).toEqual(before); expect(fetcher).not.toHaveBeenCalled();
  });
  it("applies the 1080p tariff while rejecting removed reference-video input", async () => {
    const m = model("seedance-2.5-deal");
    expect(m.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 0, maxInputAudios: 10 });
    expect(m.parameters?.find(p => p.key === "resolution")?.options?.map(o => o.value)).toContain("1080p");
    expect(modelPriceAmount(m.pricing!, { resolution: "480p", duration: 15 })).toBe(.25);
    expect(modelPriceAmount(m.pricing!, { resolution: "720p", duration: 15 })).toBe(.45);
    expect(modelPriceAmount(m.pricing!, { resolution: "1080p", duration: 15 })).toBe(.5625);
    const input = { ...request(m.id, { duration: 15, resolution: "1080p", aspect_ratio: "16:9" }), assets: [{ id: "v", kind: "video" as const, mimeType: "video/mp4", url: "https://assets.example/original.mp4" }] };
    expect((await adapter(m).validate(input)).valid).toBe(false);
    expect(model("wan3.0-vedio-deal").limits?.maxInputVideos).toBe(5);
    expect(modelPriceAmount(model("vidu-q4").pricing!, { resolution: "1080p" })).toBe(1.2);
  });
  it("keeps generic membership separate from the native media removals and never recreates aliases", async () => {
    const oldIds = ["seedance-2.0-deal", "seedance-2.5-pro", "niji7", "mjv8.2"];
    const fetcher = vi.fn<typeof fetch>(async input => {
      const u = new URL(String(input));
      if (u.pathname === "/v1/models") return Response.json({ data: oldIds.map(id => ({ id })) });
      if (u.pathname.endsWith("model_list")) return Response.json(fixture);
      return Response.json(fixture.data.find((m: { id: string }) => m.id === u.searchParams.get("model")));
    });
    const scan = await scanMiaowuKeyModels("offline", { fetch: fetcher, baseUrl: base });
    expect(scan.modelIds).toEqual(expect.arrayContaining(oldIds));
    expect(scan.mediaDirectory?.models).toHaveLength(25);
    expect(scan.mediaDirectory?.models.map(m => m.id)).not.toEqual(expect.arrayContaining(["seedance-2.0-deal", "seedance-2.5-pro"]));
    expect(scan.imageSchemas?.["midjourney-mj-v8.2"]?.status).toBe("live");
    expect(scan.imageSchemas?.niji7).toBeUndefined();
    expect(scan.videoSchemas?.["seedance-2.0-deal"]).toBeUndefined();
  });
});
