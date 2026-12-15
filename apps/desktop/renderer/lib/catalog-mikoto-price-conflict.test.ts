import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord } from "@super-canvas/db";
import { discoverSupplierCatalog, type ModelDescriptor } from "@super-canvas/providers";
import { createCatalogPipelineService } from "./catalog-pipeline-service";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { currentSupplierUnitPrice, modelEstimatedCost } from "./model-display";
import { readProviderModelInventory } from "./provider-model-inventory";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository,
  unexpectedNetwork: vi.fn(async () => { throw new Error("No network is permitted in the pipeline fixture"); }) }));
vi.mock("./server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("@super-canvas/providers", async original => ({ ...(await original<typeof import("@super-canvas/providers")>()),
  providerFetch: mocks.unexpectedNetwork }));
vi.mock("./catalog-source-plan", async importOriginal => {
  const actual = await importOriginal<typeof import("./catalog-source-plan")>();
  return { ...actual, catalogSourcePlan(connection: ProviderConnectionRecord, supplier: Parameters<typeof actual.catalogSourcePlan>[1]) {
    return actual.catalogSourcePlan(connection, supplier).filter(spec => ["key-models", "supplier:sub2api-groups:site-account",
      "supplier:available-channels:site-account"].includes(spec.entryId));
  } };
});

const origin = "https://api.mikoto.vip", groupName = "生图（2k中质量）";
const groupsUrl = `${origin}/api/v1/groups/available`, channelsUrl = `${origin}/api/v1/channels/available`;
const parameters = { quality: "medium", size: "2048x2048", n: 1 };
const providerShapes = [
  { provider: "rest", id: "0b6fe0eb-6ced-4f27-ade5-00fc2129aab0" },
  { provider: "openai", id: "aae4f988-e82f-4950-b0ca-263cdfbcf874" },
] as const;
const sourceBodies = () => ({
  groups: { code: 0, data: [{ id: 16, name: groupName, description: "只有2.0的2k 只能中质量 0.07一张", platform: "openai",
    status: "active", rate_multiplier: .18, image_rate_independent: true, image_rate_multiplier: 1,
    peak_rate_enabled: false, image_price_1k: .07, image_price_2k: .07, image_price_4k: .07 }] },
  channels: { code: 0, data: [{ name: "生图（2k4k中质量）", description: "支持原生4k高质量，一次0.07", platforms: [{ platform: "openai",
    groups: [{ id: 16, name: groupName, rate_multiplier: .18, peak_rate_enabled: false }],
    supported_models: [{ name: "gpt-image-2", pricing: { billing_mode: "image", input_price: .000005, output_price: .00001,
      image_output_price: .00003, per_request_price: .08, intervals: [] } }] }] }] },
});
const automatic = (metadata: ModelDescriptor["metadata"] = {}): ModelDescriptor => ({
  id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate", "image.edit"], inputKinds: ["text", "image"], outputKinds: ["image"],
  parameters: [{ key: "quality", label: "质量", control: "select", valueType: "string", default: "medium", options: [{ label: "medium", value: "medium" }] }],
  pricing: { kind: "per-image", currency: "USD", unitAmount: .08, billingUnit: "image", confidence: "exact",
    sourceUrl: channelsUrl, checkedAt: "2026-10-24T04:00:00.000Z" },
  metadata: { priceSource: "supplier-catalog", priceLabel: "$0.08/张", supplierPriceGroupId: "16", ...metadata },
});

async function fixture(shape: typeof providerShapes[number], protectedMetadata?: ModelDescriptor["metadata"]) {
  const bodies = sourceBodies(), calls: string[] = [], failures = { groups: false, channels: false };
  const fetcher = vi.fn<typeof fetch>(async input => {
    const url = String(input); calls.push(url);
    if (url === groupsUrl) return Response.json(failures.groups ? { error: "local simulated upstream failure" } : bodies.groups, { status: failures.groups ? 503 : 200 });
    if (url === channelsUrl) return Response.json(failures.channels ? { error: "local simulated upstream failure" } : bodies.channels, { status: failures.channels ? 503 : 200 });
    if (url === `${origin}/models` || url === `${origin}/v1/models`) return Response.json({ object: "list", data: [{ id: "gpt-image-2", object: "model" }] });
    return Response.json({ error: "No body for this local fixture entry" }, { status: 404 });
  });
  const catalog = await discoverSupplierCatalog({ siteUrl: origin, apiUrl: origin, kind: "sub2api" }, fetcher);
  const initial = applySupplierCatalogPrices([automatic(protectedMetadata)], groupName, catalog, origin, { supplierGroupId: "16" })[0]!;
  let now = Date.parse(catalog.checkedAt) + 60_000;
  const repository = new MemoryRepository(); mocks.repository = repository;
  const supplier = await repository.saveSupplier({ id: "supplier-85a8c80adddefe307e2fc6fa", supplierKey: "mikoto", name: "Mikoto", siteUrl: origin,
    apiUrl: origin, kind: "sub2api", scanStatus: "live", scanComplete: true, scannedAt: catalog.checkedAt, catalog: { groups: catalog.groups },
    state: { version: 1, revision: 1, visibility: "visible", sourceId: "5ae01778-c682-4a45-bfbc-a326e812d66d", fingerprint: "local-fixture",
      history: [], siteLogin: { encryptedSecret: "local-fixture-only" } } } as never);
  const connection = await repository.saveConnection({ id: shape.id, name: "Mikoto stable16", provider: shape.provider, encryptedSecret: "local-fixture-only",
    config: { supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, preset: "mikoto-pro", baseUrl: origin,
      accountKeyGroup: groupName, accountKeyGroupId: "16", usage: "canvas", modelScanStatus: "live", modelScanComplete: true,
      modelCatalogModels: [initial], scannedModelIds: [initial.id] } } as never);
  const service = createCatalogPipelineService({ environment: { USE_MEMORY_STORE: "ephemeral", SUPERCANVAS_CATALOG_READ_PREVIEW: "1" }, repository,
    clock: { now: () => now, setTimeout: (callback, ms) => { now += Math.max(ms, 1); queueMicrotask(callback); return 0; }, clearTimeout: () => {} },
    sessionStartedAt: now - 60_000, random: () => .5, readers: async () => ({ apiKey: "local-fixture-only", fetchFor: () => fetcher }) });
  const run = async (cycle = "same-supplier-group-cycle") => {
    const start = calls.length;
    for (let index = 0; index < 8; index++) {
      await service.run(connection.id, { observationCycleId: cycle, revision: cycle, mode: "manual", budget: 20 }); now += 20_000;
    }
    return calls.slice(start);
  };
  const read = async () => {
    const saved = (await repository.getConnection(connection.id))!, before = structuredClone(saved);
    const savedSupplier = (await repository.getSupplier(supplier.id))!, sourceBefore = structuredClone(savedSupplier), callCount = calls.length;
    const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${connection.id}/models?cached=1&readonly=1`),
      { params: Promise.resolve({ id: connection.id }) });
    expect(response.status).toBe(200);
    const models = await response.json() as ModelDescriptor[], model = models.find(row => row.id === initial.id)!;
    expect(model).toBeDefined(); expect(calls).toHaveLength(callCount); expect(mocks.unexpectedNetwork).not.toHaveBeenCalled();
    expect(await repository.getConnection(connection.id)).toEqual(before); expect(await repository.getSupplier(supplier.id)).toEqual(sourceBefore);
    return { saved: (saved.config.modelCatalogModels as unknown as ModelDescriptor[]).find(row => row.id === initial.id)!, api: model };
  };
  return { initial, bodies, failures, calls, repository, supplier, connection, service, run, read, advanceDay: () => { now += 86_400_000; } };
}

beforeEach(() => { mocks.unexpectedNetwork.mockClear(); });

describe("Mikoto group16 source disagreement survives the complete scheduled publication and real cached API", () => {
  it.each(providerShapes)("retains both sources and no exact total in $provider saved/API descriptors", async shape => {
    const value = await fixture(shape);
    try {
      expect(value.initial.metadata?.supplierPriceConflict).toBe(true);
      const calls = await value.run(); expect(calls).toContain(groupsUrl); expect(calls).toContain(channelsUrl);
      const { saved, api } = await value.read();
      for (const model of [saved, api]) {
        expect(model.metadata?.supplierPriceConflict).toBe(true); expect(model.metadata?.priceStatus).toBe("conflict");
        expect(model.pricing).toBeUndefined(); expect(currentSupplierUnitPrice(model, parameters)).toContain("分组说明 0.07/张");
        expect(currentSupplierUnitPrice(model, parameters)).toContain("价格冲突"); expect(modelEstimatedCost(model, parameters)).toBeUndefined();
        const alternatives = model.metadata?.supplierPriceAlternatives as { rawAmount: number; sourceUrl: string }[];
        expect(alternatives.map(row => [row.rawAmount, row.sourceUrl])).toEqual([[.07, groupsUrl], [.08, channelsUrl]]);
        expect(JSON.stringify(model.metadata?.mikotoGroupPriceEvidence)).toContain('"image_output_price":0.00003');
        const evidence = model.metadata?.mikotoGroupPriceEvidence as { checkedAt: string; groupCheckedAt: string; channelCheckedAt: string };
        const originalEvidence = value.initial.metadata?.mikotoGroupPriceEvidence as { checkedAt: string };
        expect(Date.parse(evidence.checkedAt)).toBeGreaterThan(Date.parse(originalEvidence.checkedAt));
        expect(Date.parse(evidence.groupCheckedAt)).toBeGreaterThan(Date.parse(originalEvidence.checkedAt));
        expect(Date.parse(evidence.channelCheckedAt)).toBeGreaterThan(Date.parse(originalEvidence.checkedAt));
        expect(Date.parse(evidence.checkedAt)).toBe(Math.max(Date.parse(evidence.groupCheckedAt), Date.parse(evidence.channelCheckedAt)));
      }
    } finally { value.service.close(); }
  });

  it.each(providerShapes.flatMap(shape => [
    { ...shape, owner: "manual", metadata: { priceSource: "manual" } },
    { ...shape, owner: "paid-test", metadata: { protocolEvidence: "paid-test", source: "paid-test" } },
  ]))("preserves $owner evidence through $provider scheduled saves and API", async shape => {
    const value = await fixture(shape, shape.metadata);
    try {
      await value.run(); const { saved, api } = await value.read();
      for (const model of [saved, api]) {
        expect(model.pricing).toEqual(value.initial.pricing);
        for (const [key, expected] of Object.entries(shape.metadata)) expect(model.metadata?.[key]).toEqual(expected);
        expect(model.metadata?.supplierPriceConflict).not.toBe(true);
      }
    } finally { value.service.close(); }
  });
  // Simulated later source revision: this is not evidence that the live supplier
  // has changed either amount or declared a currency.
  it.each(providerShapes)("clears an old conflict only after a later complete same-currency two-source agreement for $provider", async shape => {
    const value = await fixture(shape);
    try {
      await value.run(); const first = await value.read(); expect(first.saved.metadata?.supplierPriceConflict).toBe(true);
      const group = value.bodies.groups.data[0]!;
      Object.assign(group, { currency: "USD", description: "只有2.0的2k 只能中质量 0.09一张",
        image_price_1k: .09, image_price_2k: .09, image_price_4k: .09 });
      const channel = value.bodies.channels.data[0]!;
      channel.description = "支持原生4k高质量，一次0.09";
      Object.assign(channel.platforms[0]!.supported_models[0]!.pricing, { currency: "USD", per_request_price: .09 });
      value.advanceDay(); const calls = await value.run("second-complete-cycle");
      expect(calls).toContain(groupsUrl); expect(calls).toContain(channelsUrl);
      const { saved, api } = await value.read();
      for (const model of [saved, api]) {
        expect(model.metadata?.supplierPriceConflict).not.toBe(true); expect(model.metadata?.priceStatus).not.toBe("conflict");
        expect(model.pricing).toMatchObject({ currency: "USD", billingUnit: "image", unitAmount: .09, confidence: "exact" });
        expect(currentSupplierUnitPrice(model, parameters)).not.toContain("价格冲突");
        expect(modelEstimatedCost(model, parameters)).toBe("0.09 USD");
      }
    } finally { value.service.close(); }
  });

  it.each(["groups", "channels"] as const)("retains the previous conflict without faking fresh evidence if the later %s source fails", async failing => {
    const value = await fixture(providerShapes[1]);
    try {
      await value.run(); const first = await value.read(); expect(first.saved.metadata?.supplierPriceConflict).toBe(true);
      value.failures[failing] = true; value.advanceDay(); await value.run("second-incomplete-cycle");
      const { saved, api } = await value.read();
      for (const model of [saved, api]) {
        expect(model.metadata?.supplierPriceConflict).toBe(true); expect(model.pricing).toBeUndefined();
        expect(model.metadata?.mikotoGroupPriceEvidence).toEqual(first.saved.metadata?.mikotoGroupPriceEvidence);
        expect(modelEstimatedCost(model, parameters)).toBeUndefined();
      }
    } finally { value.service.close(); }
  });

  it.each([
    { owner: "legacy measured", metadata: { measuredPrice: { requestId: "fixture-measured-only", amount: .08, currency: "USD" } } },
    { owner: "custom billing", metadata: { customBilling: true } },
  ])("preserves $owner price ownership during final publication and API", async ({ metadata }) => {
    const value = await fixture(providerShapes[1], metadata);
    try {
      await value.run(); const { saved, api } = await value.read();
      for (const model of [saved, api]) {
        expect(model.pricing).toEqual(value.initial.pricing);
        for (const [key, expected] of Object.entries(metadata)) expect(model.metadata?.[key]).toEqual(expected);
        expect(model.metadata?.supplierPriceConflict).not.toBe(true);
      }
    } finally { value.service.close(); }
  });

});
