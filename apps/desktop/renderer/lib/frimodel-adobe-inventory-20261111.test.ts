import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import { AutoInterfaceAdapter, OpenAIImageAdapter, StaticConnectionResolver, type ModelDescriptor } from "@super-canvas/providers";
import { createCatalogPipelineService } from "./catalog-pipeline-service";
import { collectCatalogReadTask } from "./catalog-read-task";
import { catalogSourcePlan } from "./catalog-source-plan";
import { normalizedParametersForModel } from "./model-parameters";
import { effectiveImageCapabilities } from "./supplier-capabilities";
import { collectCatalogDedicatedContracts } from "./catalog-dedicated-contracts";
const state = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository }));
vi.mock("./server", () => ({ get repository() { return state.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "offline-only" }));
import { GET } from "../app/api/providers/[id]/models/route";

// Same saved Key, GET /v1/models 2026-11-11T09:55:24.548Z. No stable numeric
// group ID exists for this legacy connection; retain its exact official name.
const ids = ["gpt-image-2-low", "gpt-image-2-ad", "gpt-image-2.5-flare-adobe", "gpt-image-2-adobe", "gpt-image-2.5-sunburst-adobe", "gpt-image-2.6-sunburst-adobe", "gpt-image-2-medium", "gpt-image-2.6-flare-adobe"];
const at = "2026-11-11T09:55:24.548Z", group = "gpt_image_adobe", baseUrl = "https://api.frimodel.com/v1", png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aKcAAAAASUVORK5CYII=";
const pricing = { success: true, group_ratio: { [group]: 1 }, data: ids.map(id => ({ model_name: id, enable_groups: [group], supported_endpoint_types: ["image-generation", "openai"],
  ...(["gpt-image-2-ad", "gpt-image-2.6-flare-adobe", "gpt-image-2.6-sunburst-adobe"].includes(id) ? {
    quota_type: 0, model_ratio: 37.5, model_price: 0, completion_ratio: 2, billing_mode: "tiered_expr", billing_expr: `tier("base", fixed(${id === "gpt-image-2-ad" ? .075 : .085}))`,
  } : { quota_type: 1, model_price: .05 }) })) };
beforeEach(() => { state.repository = new MemoryRepository(); });

async function fixture() {
  const supplier = await state.repository.saveSupplier({ id: "fri-source", supplierKey: "frimodel", name: "FriModel", kind: "newapi", siteUrl: "https://platform.frimodel.com", apiUrl: baseUrl,
    scanStatus: "live", scanComplete: true, state: { version: 1, revision: 1, visibility: "visible", sourceId: "fri-current", fingerprint: "offline", history: [] }, catalog: { groups: [] } });
  const connection = await state.repository.saveConnection({ id: "2197cdd4-ecc6-47e2-bd83-3602097eb520", provider: "openai", name: "Legacy Adobe Key", encryptedSecret: "unchanged-fixture-ciphertext",
    config: { supplierId: supplier.id, supplierSourceId: "fri-current", supplierKey: "frimodel", preset: "frimodel-openai-images", baseUrl, usage: "canvas", modelGroup: group,
      defaultModel: "gpt-image-2-adobe", userParameters: { size: "2497x3313", quality: "max" }, modelScanStatus: "stale", scannedModelIds: ["gpt-image-2-adobe"],
      modelCatalogModels: [{ id: "gpt-image-2-adobe", name: "old", operations: ["image.generate", "image.edit"], inputKinds: ["text", "image"], outputKinds: ["image"], parameters: [], metadata: { protocol: "frimodel-images" } }] } });
  let now = Date.parse(at);
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    expect(init?.method ?? "GET").toBe("GET");now += 2_000;
    const url = String(input);
    if (url === `${baseUrl}/models`) return Response.json({ data: ids.map(id => ({ id, supported_endpoint_types: [] })) });
    if (url.endsWith("/api/pricing")) return Response.json(pricing);
    if (url.endsWith("/api/status")) return Response.json({ success: true, data: {} });
    if (url.endsWith("/api/user/self/groups")) return Response.json({ success: true, data: { [group]: { ratio: 1, desc: "Adobe图片 支持1K/2K/4K" } } });
    return new Response(null, { status: 404 });
  });
  const service = createCatalogPipelineService({ repository: state.repository, environment: {}, clock: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined },
    sessionStartedAt: now - 60_000, readers: async () => ({ apiKey: "synthetic-fixture-only", fetchFor: () => fetcher }), random: () => .5 });
  return { supplier, connection, fetcher, service };
}

describe("Fri legacy Adobe exact Key pipeline", () => {
  it("reads all eight Key IDs, publishes their own native contract/price, persists and returns them to the menu", async () => {
    const f = await fixture(), plan = catalogSourcePlan(f.connection, f.supplier);
    const key = await collectCatalogReadTask({ spec: plan.find(row => row.entryId === "key-models")! }, f.connection, f.supplier, [], {
      enabled: true, apiKey: "synthetic-fixture-only", fetchFor: () => f.fetcher, now: () => at,
      context: { identityEpoch: "fixture", observationCycleId: "fixture", runId: "fixture", dispatchSeq: 1 } });
    expect(key.observation.receipt.status).toBe("succeeded");expect(key.observation.facts.models.map(model => model.id).sort()).toEqual([...ids].sort());
    try {
      await f.service.run(f.connection.id, { observationCycleId: "legacy-adobe", revision: "offline", budget: 16 });
      const saved = (await state.repository.getConnection(f.connection.id))!, models = saved.config.modelCatalogModels as ModelDescriptor[];
      expect(models.map(model => model.id).sort()).toEqual([...ids].sort());
      for (const model of models) {
        expect(model.operations).toEqual(["image.generate", "image.edit"]);
        expect(model.metadata).toMatchObject({ canvasRunnable: true, catalogMembershipVerified: true, catalogNativeContract: { adapter: "frimodel-images" } });
        expect(model.parameters?.find(p => p.key === "size")?.control).toBe("dimensions");
        expect(model.parameters?.find(p => p.key === "n")?.min).toBe(1);
      }
      expect(saved.encryptedSecret).toBe(f.connection.encryptedSecret);expect(saved.config.defaultModel).toBe(f.connection.config.defaultModel);
      expect(saved.config.userParameters).toEqual(f.connection.config.userParameters);
      for (const id of ["gpt-image-2-ad", "gpt-image-2.6-flare-adobe", "gpt-image-2.6-sunburst-adobe"]) {
        const model = models.find(model => model.id === id)!;
        expect(model.pricing).toMatchObject({ kind: "tiered", currency: "USD", billingUnit: "request", confidence: "exact",
          sourceUrl: "https://platform.frimodel.com/api/pricing", tiers: [{ id: "base", price: id === "gpt-image-2-ad" ? .075 : .085, otherwise: true }] });
      }
      const before = structuredClone(saved), calls = f.fetcher.mock.calls.length;
      const response = await GET(new Request(`http://localhost/api/providers/${saved.id}/models?cached=1&readonly=1`), { params: Promise.resolve({ id: saved.id }) });
      expect(response.status).toBe(200);const returned = await response.json() as ModelDescriptor[];
      expect(returned.map(model => model.id).sort()).toEqual([...ids].sort());
      for (const model of returned) {
        const menu = effectiveImageCapabilities({ supplier: f.supplier, connection: saved, model, fingerprint: "offline" }).model;
        expect(menu.operations).toContain("image.edit");expect(menu.metadata?.canvasRunnable).toBe(true);
        expect(normalizedParametersForModel("image-generation", "openai", menu, before.config.userParameters as Record<string, unknown>)).toMatchObject(before.config.userParameters as Record<string, unknown>);
      }
      expect(await state.repository.getConnection(saved.id)).toEqual(before);expect(f.fetcher).toHaveBeenCalledTimes(calls);
    } finally { f.service.close(); }
  });

  it.each(ids)("keeps full ID %s and original multipart edit bytes on the actual adapter", async id => {
    const f = await fixture(), raw = new Uint8Array(Buffer.from(png, "base64"));
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => init?.method === "GET" ? Response.json({ data: ids.map(id => ({ id })) }) : Response.json({ data: [{ b64_json: png }] }));
    const settings = { ...f.connection.config, scannedModelIds: ids, modelScanStatus: "live" };
    const resolver = new StaticConnectionResolver([{ id: f.connection.id, provider: "openai", baseUrl, apiKey: "synthetic-fixture-only", settings }]);
    const image = new OpenAIImageAdapter(resolver, { fetch: fetcher }), adapter = new AutoInterfaceAdapter(resolver, image, { fetch: fetcher });
    const quality = /-(low|medium)$/u.exec(id)?.[1] ?? (id.includes("2.6") ? "Vendor-Custom-QUALITY" : id.includes("2.5") ? "max" : "high");
    const input = { connectionId: f.connection.id, model: id, operation: "image.edit" as const, prompt: "offline fixture", idempotencyKey: "offline", parameters: { size: "3840x2160", quality, n: 1, output_format: "png" },
      assets: [{ id: "original", kind: "image" as const, mimeType: "image/png", filename: "original.png", data: raw }] };
    expect((await adapter.validate(input)).valid).toBe(true);await adapter.submit(input);
    const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");expect(posts).toHaveLength(1);
    expect(posts[0]![0]).toBe(`${baseUrl}/images/edits`);const body = posts[0]![1]?.body as FormData;
    expect(body.get("model")).toBe(id);expect(body.get("size")).toBe("3840x2160");expect(body.get("quality")).toBe(quality);
    expect(new Uint8Array(await (body.get("image") as Blob).arrayBuffer())).toEqual(raw);
    f.service.close();
  });
  it("does not borrow another group's receipt, erase denials or submit an Adobe 2.6 ID absent from this Key", async () => {
    const f = await fixture(), spec = catalogSourcePlan(f.connection, f.supplier).find(row => row.entryId === "key-models")!;
    const read = await collectCatalogReadTask({ spec }, f.connection, f.supplier, [], { enabled: true, apiKey: "synthetic-fixture-only", fetchFor: () => f.fetcher, now: () => at,
      context: { identityEpoch: "fixture", observationCycleId: "fixture", runId: "fixture", dispatchSeq: 1 } });
    const wrong = { ...f.connection, config: { ...f.connection.config, modelGroup: "gpt_image_web" } };
    expect(collectCatalogDedicatedContracts(wrong, f.supplier, read.observation.facts.models, [read.observation], {
      identityEpoch: "fixture", observationCycleId: "fixture", membershipModelIds: ids }).nativeModels).toEqual([]);
    const blocked = read.observation.facts.models.map(model => ({ ...model, metadata: { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "403 forbidden" } }));
    expect(collectCatalogDedicatedContracts(f.connection, f.supplier, blocked, [read.observation], {
      identityEpoch: "fixture", observationCycleId: "fixture", membershipModelIds: ids }).nativeModels).toEqual([]);
    for (const extra of [{ scannedModelIds: [] }, { modelGroup: "gpt_image_web", scannedModelIds: ids }, { usage: "agent", scannedModelIds: ids },
      { modelScanStatus: "unauthorized", scannedModelIds: ids }]) {
      const fetcher = vi.fn<typeof fetch>();
      const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: f.connection.id, provider: "openai", baseUrl, apiKey: "synthetic-fixture-only", settings: { ...f.connection.config, ...extra } }]), { fetch: fetcher });
      await expect(adapter.submit({ connectionId: f.connection.id, model: "gpt-image-2.6-flare-adobe", operation: "image.generate", prompt: "offline", parameters: {}, idempotencyKey: "offline" })).rejects.toThrow();
      expect(fetcher).not.toHaveBeenCalled();
    }
    f.service.close();
  });
});
