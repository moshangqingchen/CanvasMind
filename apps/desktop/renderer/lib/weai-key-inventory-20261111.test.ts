import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import { OpenAIImageAdapter, StaticConnectionResolver, type ModelDescriptor } from "@super-canvas/providers";
import { classifyModelProductScope } from "@super-canvas/providers/model-product-scope";
import { createCatalogPipelineService } from "./catalog-pipeline-service";
import { collectCatalogReadTask } from "./catalog-read-task";
import { catalogSourcePlan } from "./catalog-source-plan";
import { normalizedParametersForModel } from "./model-parameters";
const state = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository }));
vi.mock("./server", () => ({ get repository() { return state.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "offline-only" }));
import { GET } from "../app/api/providers/[id]/models/route";

// Exact same-Key GET /v1/models samples, 2026-11-11T09:55:23–24Z.
// These legacy memberships conflict with the guide's abbreviated group table;
// retain the current Key IDs without extending the Adobe35 parameter contract.
const ids = ["gpt-image-1", "gpt-image-1.5", "gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
const groups = [{ id: "24", name: "生图-openai-adb-token计费" }, { id: "19", name: "AZURE-openai" }];
const baseUrl = "https://asian-acc.we-token.cc/v1", at = "2026-11-11T09:55:24.476Z";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aKcAAAAASUVORK5CYII=";
beforeEach(() => { state.repository = new MemoryRepository(); });

async function fixture(group: typeof groups[number]) {
  const supplier = await state.repository.saveSupplier({ id: "weai-source", supplierKey: "weai", name: "We-AI", kind: "openai-compatible", siteUrl: "https://asian-acc.we-token.cc", apiUrl: baseUrl,
    scanStatus: "live", scanComplete: true, state: { version: 1, revision: 1, visibility: "visible", sourceId: "weai-current", fingerprint: "offline", history: [] }, catalog: { groups: [] } });
  const connection = await state.repository.saveConnection({ id: `weai-${group.id}`, provider: "weai", name: group.name, encryptedSecret: "unchanged-fixture-ciphertext",
    config: { supplierId: supplier.id, supplierSourceId: "weai-current", supplierKey: "weai", preset: "weai", baseUrl, usage: "canvas", modelGroup: group.name,
      accountKeyGroup: group.name, accountKeyGroupId: group.id, defaultModel: "gpt-image-2", userParameters: { size: "3840x2160", quality: "max", n: 1 },
      modelScanStatus: "live", scannedModelIds: ["gpt-image-2"], modelCatalogModels: [{ id: "gpt-image-2", name: "old", operations: ["image.generate", "image.edit"], inputKinds: ["text", "image"], outputKinds: ["image"], parameters: [] }] } });
  let now = Date.parse(at);
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    expect(init?.method ?? "GET").toBe("GET"); now += 2_000;
    if (String(input) === `${baseUrl}/models`) return Response.json({ data: ["gpt-6", ...ids].map(id => ({ id })) });
    return new Response(null, { status: 404 });
  });
  const service = createCatalogPipelineService({ repository: state.repository, environment: {}, clock: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined },
    sessionStartedAt: now - 60_000, readers: async () => ({ apiKey: "synthetic-fixture-only", fetchFor: () => fetcher }), random: () => .5 });
  return { supplier, connection, fetcher, service };
}

describe("We-AI live Key inventory survives old static group filters", () => {
  it.each(groups)("publishes all exact image IDs for group $id through collector, persistence and cached API", async group => {
    const f = await fixture(group), plan = catalogSourcePlan(f.connection, f.supplier);
    const key = await collectCatalogReadTask({ spec: plan.find(row => row.entryId === "key-models")! }, f.connection, f.supplier, [], {
      enabled: true, apiKey: "synthetic-fixture-only", fetchFor: () => f.fetcher, now: () => at,
      context: { identityEpoch: "fixture", observationCycleId: "fixture", runId: "fixture", dispatchSeq: 1 } });
    expect(key.observation.receipt.status).toBe("succeeded");
    expect(key.observation.facts.models.filter(model => model.operations.some(op => op.startsWith("image."))).map(model => model.id).sort()).toEqual([...ids].sort());
    try {
      await f.service.run(f.connection.id, { observationCycleId: "current-key", revision: "offline", budget: 16 });
      const saved = (await state.repository.getConnection(f.connection.id))!, stored = saved.config.modelCatalogModels as ModelDescriptor[];
      expect(stored.map(model => model.id).sort()).toEqual(["gpt-6", ...ids].sort());
      const review = stored.find(model => model.id === "gpt-6")!;
      expect(classifyModelProductScope(review)).toMatchObject({ kind: "unknown", retained: true });
      expect(review).toMatchObject({ operations: [], metadata: { canvasRunnable: false } });
      expect([...(saved.config.scannedModelIds as string[])].sort()).toEqual(["gpt-6", ...ids].sort()); // Raw membership is not a display filter or an execution contract.
      const models = stored.filter(model => ids.includes(model.id));
      expect(models.map(model => model.id).sort()).toEqual([...ids].sort());
      for (const model of models) {
        expect(model.metadata).toMatchObject({ canvasRunnable: true, catalogMembershipVerified: true, catalogNativeContract: { adapter: "weai-images" } });
        expect(model.parameters?.find(p => p.key === "size")?.control).toBe("dimensions");
        expect(model.parameters?.find(p => p.key === "n")?.max).toBe(10);
        if (model.id.includes("2.5")) expect(model.parameters?.find(p => p.key === "quality")).toMatchObject({ default: "max", allowCustomValue: true });
        if (group.id === "19") {
          expect(model.parameters?.find(p => p.key === "frame_count")).toBeUndefined();
          expect(model.metadata?.weaiMaskFieldIgnored).toBeUndefined();
        }
      }
      expect(saved.encryptedSecret).toBe(f.connection.encryptedSecret); expect(saved.config.defaultModel).toBe(f.connection.config.defaultModel);
      expect(saved.config.userParameters).toEqual(f.connection.config.userParameters);
      const before = structuredClone(saved), calls = f.fetcher.mock.calls.length;
      const response = await GET(new Request(`http://localhost/api/providers/${saved.id}/models?cached=1&readonly=1`), { params: Promise.resolve({ id: saved.id }) });
      expect(response.status).toBe(200); const returned = await response.json() as ModelDescriptor[];
      expect(returned.map(model => model.id).sort()).toEqual([...ids].sort());
      expect(returned.find(model => model.id === "gpt-6")).toBeUndefined();
      expect(response.headers.get("X-Model-Inventory-Raw-Count")).toBe("8");
      expect(response.headers.get("X-Model-Inventory-Visible-Count")).toBe("7");
      for (const model of returned.filter(model => ids.includes(model.id))) expect(normalizedParametersForModel("image-generation", "weai", model, before.config.userParameters as Record<string, unknown>)).toMatchObject(before.config.userParameters as Record<string, unknown>);
      expect(await state.repository.getConnection(saved.id)).toEqual(before); expect(f.fetcher).toHaveBeenCalledTimes(calls);
    } finally { f.service.close(); }
  });
  it.each(groups.flatMap(group => ids.map(id => ({ group, id }))))("sends group $group.id/$id with selected size, quality and original edit bytes", async ({ group, id }) => {
    const f = await fixture(group), raw = new Uint8Array(Buffer.from(png, "base64"));
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [{ b64_json: png }] }));
    const resolver = new StaticConnectionResolver([{ id: f.connection.id, provider: "weai", baseUrl, apiKey: "synthetic-fixture-only", settings: { ...f.connection.config, scannedModelIds: ids } }]);
    const adapter = new OpenAIImageAdapter(resolver, { profile: "weai", fetch: fetcher });
    const quality = id.includes("2.5") ? "max" : "high";
    const request = { connectionId: f.connection.id, model: id, operation: "image.edit" as const, prompt: "offline fixture", idempotencyKey: "offline", parameters: { size: "3840x2160", quality, n: 1, output_format: "png" },
      assets: [{ id: "original", kind: "image" as const, mimeType: "image/png", filename: "original.png", data: raw }] };
    expect((await adapter.validate(request)).issues).toEqual([]); await adapter.submit(request);
    expect(fetcher).toHaveBeenCalledTimes(1); expect(fetcher.mock.calls[0]![0]).toBe(`${baseUrl}/images/edits`);
    const body = fetcher.mock.calls[0]![1]?.body as FormData;
    expect(body.get("model")).toBe(id); expect(body.get("size")).toBe("3840x2160"); expect(body.get("quality")).toBe(quality);
    expect(new Uint8Array(await (body.get("image") as Blob).arrayBuffer())).toEqual(raw);
    f.service.close();
  });
});
