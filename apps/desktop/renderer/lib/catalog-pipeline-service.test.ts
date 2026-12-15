import { describe, expect, it, vi } from "vitest";
import { MemoryRepository, SupplierConflictError, catalogObservationIdentity, catalogPipelineSettingKey, type CatalogPipelineState,
  type JsonObject, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import type { DocumentedModelInterface, ModelDescriptor } from "@super-canvas/providers";
import type { CatalogReadItemSpec } from "./catalog-read-contracts";
import type { CatalogInventoryState } from "./catalog-inventory-policy";
import { CATALOG_JOB_LEASE_MS, claimCatalogReadJob, enqueueCatalogReadJobs, type CatalogSchedulerState } from "./catalog-read-scheduler";
import type { CatalogSchedulerClock } from "./catalog-scheduler-store";
import { chentuFallbackImageDescriptor } from "./chentu-catalog";
import { trackDesktopBackgroundWrite } from "./desktop-server";
import { currentInventoryModels } from "./model-scope-current-inventory";
import type { CatalogPriceState } from "./catalog-price-observations";
import type { CatalogPipelineChanges } from "./catalog-pipeline-diagnostics";
import { catalogModelVisible, classifyModelProductScope } from "./model-product-scope";

const directoryRoute = vi.hoisted(() => ({ retired: false }));
vi.mock("./catalog-source-plan", async importOriginal => {
  const original = await importOriginal<typeof import("./catalog-source-plan")>();
  return { ...original, catalogSourcePlan(connection: ProviderConnectionRecord, supplier?: SupplierRecord) {
    const scopes = original.catalogConnectionScopes(connection, supplier);
    const key = original.catalogReadItem("key-models", `${String(connection.config.baseUrl)}/${directoryRoute.retired ? "retired-models" : "models"}`, "key-membership", scopes.key, scopes.apply, true);
    return [key, ...(connection.config.fixturePrice ? [original.catalogReadItem("fixture-price", `${String(connection.config.baseUrl)}/pricing`,
      "price", scopes.key, scopes.apply)] : []), ...(connection.config.fixtureNative ? [original.catalogReadItem("fixture-native", `${String(connection.config.baseUrl)}/native`,
      "key-membership", scopes.key, scopes.apply, true)] : []),
    ...(connection.config.fixturePrivateSchema ? [original.catalogReadItem("fixture-schema", `${String(connection.config.baseUrl)}/schema`,
      "schema", scopes.key, scopes.apply)] : []),
    ...(connection.config.fixturePublicSchema ? [original.catalogReadItem("fixture-public-schema", `${supplier?.siteUrl ?? String(connection.config.baseUrl)}/public-schema`,
      "schema", scopes.anonymous, scopes.apply)] : []),
    ...(connection.config.fixtureHiddenDetail ? [original.catalogReadItem("fixture-hidden-detail", `${String(connection.config.baseUrl)}/hidden-detail`,
      "schema", scopes.anonymous, scopes.apply)] : [])];
  } };
});
vi.mock("./catalog-read-task", () => ({
  discoverCatalogModelTasks: () => [],
  async collectCatalogReadTask(task: { spec: CatalogReadItemSpec }, connection: ProviderConnectionRecord, _supplier: SupplierRecord | undefined,
    _models: ModelDescriptor[], deps: { fetchFor(spec: CatalogReadItemSpec): typeof fetch; context: object; now(): string }) {
    if (task.spec.entryId === "fixture-hidden-detail") return { skipped: "hidden-model", discovered: [], observation: {
      receipt: { spec: task.spec, context: deps.context, status: "deferred", complete: false, freshness: "unread", reason: "cancelled", checkedAt: deps.now() }, facts: { models: [] } } };
    const response = await deps.fetchFor(task.spec)(task.spec.sourceUrl);
    const body = await response.json() as { models?: ModelDescriptor[]; contracts?: DocumentedModelInterface[]; complete?: boolean };
    const complete = response.ok && body.complete !== false, models = body.models ?? [];
    return { discovered: [], observation: { receipt: { spec: task.spec, context: deps.context,
      status: response.ok ? "succeeded" : "failed", complete, freshness: "live", checkedAt: deps.now(),
      coverage: { domain: task.spec.role === "schema" ? "contract" : "key-list", modelIds: models.map(model => model.id), exhaustive: complete },
      ...(!complete ? { reason: response.status === 401 ? "authentication" : "incomplete" } : {}) }, facts: { models,
        ...(body.contracts ? { contracts: body.contracts, contractOrigin: new URL(String(connection.config.baseUrl)).origin } : {}) } } };
  },
}));

import { CATALOG_SCHEDULER_ENTRY, createCatalogPipelineService } from "./catalog-pipeline-service";

const environment = { USE_MEMORY_STORE: "ephemeral", SUPERCANVAS_CATALOG_READ_PREVIEW: "1" };
const rows = (count: number, prefix = "fixture-"): ModelDescriptor[] => Array.from({ length: count }, (_, i) =>
  ({ id: `${prefix}${i}`, name: `${prefix}${i}`, operations: ["image.generate"] }));
function fakeClock() {
  let now = Date.UTC(2001, 0, 1);
  const timers = new Map<number, () => void>(); let next = 1;
  const clock: CatalogSchedulerClock = { now: () => now,
    setTimeout: callback => { const id = next++; timers.set(id, callback); return id; }, clearTimeout: id => { timers.delete(Number(id)); } };
  return { clock, advance(ms: number) { now += ms; }, get timerCount() { return timers.size; } };
}
async function fixture(native = false, privateSchema = false, publicSchema = false) {
  const repository = new MemoryRepository(), timer = fakeClock();
  const supplier = await repository.saveSupplier({ id: "supplier", supplierKey: "fixture", name: "Fixture supplier", kind: "newapi",
    siteUrl: "https://fixture.invalid", apiUrl: "https://fixture.invalid/v1", scanStatus: "live", scanComplete: true,
    state: { version: 1, revision: 1, visibility: "visible", sourceId: "source-1", fingerprint: "source-fixture", history: [] }, catalog: { groups: [] } });
  const connection = await repository.saveConnection({ id: "connection", name: "Fixture Key", provider: "openai", encryptedSecret: "encrypted-fixture",
    config: { supplierId: supplier.id, supplierSourceId: "source-1", baseUrl: supplier.apiUrl, accountKeyGroupId: "fixture-group",
      fixtureNative: native, fixturePrivateSchema: privateSchema, fixturePublicSchema: publicSchema,
      modelScanStatus: "live", modelCatalogModels: rows(2), defaultModel: "fixture-1" } });
  let data = rows(3), nativeData = rows(1, "native-"), status = 200, retryAfter: string | undefined;
  const privateBinding: DocumentedModelInterface = { sourceUrl: "https://fixture.invalid/v1/schema",
    model: { ...rows(1)[0]!, inputKinds: ["text"], outputKinds: ["image"], parameters: [], limits: {} }, connector: {
    auth: { type: "bearer" }, submit: { method: "POST", path: "/private-submit", bodyMode: "json", mappings: [
      { target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
    ] }, output: { kind: "image", path: "$.data", urlPath: "$.url" } } };
  const publicBinding = { ...privateBinding, sourceUrl: "https://fixture.invalid/public-schema",
    connector: { ...privateBinding.connector, submit: { ...privateBinding.connector.submit, path: "/public-submit" } } };
  const fetcher = vi.fn<typeof fetch>(async url => Response.json(String(url).endsWith("/public-schema") ? { models: [], contracts: [publicBinding] }
    : String(url).endsWith("/schema") ? { models: [], contracts: [privateBinding] }
    : { models: String(url).endsWith("/native") ? nativeData : data }, { status, ...(retryAfter ? { headers: { "Retry-After": retryAfter } } : {}) }));
  const readers = vi.fn(async () => ({ apiKey: "fixture-only", fetchFor: () => fetcher }));
  const service = () => createCatalogPipelineService({ environment, repository, clock: timer.clock, sessionStartedAt: timer.clock.now() - 60_000,
    random: () => 0.5, readers });
  const state = async () => await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id)) as {
    identityEpoch: string; nextDispatchSeq: number; sources: Record<string, { lastAcceptedSeq: number }>; entries: Record<string, unknown>;
  };
  return { repository, timer, supplier, connection, fetcher, readers, service, state,
    setData(value: ModelDescriptor[]) { data = value; }, setNativeData(value: ModelDescriptor[]) { nativeData = value; },
    setStatus(value: number) { status = value; }, setRetryAfter(value?: string) { retryAfter = value; } };
}
const runOptions = { observationCycleId: "cycle-0", revision: "fixture-revision" };

describe("catalog slice-2 fixture service orchestration", () => {
  it("retires queued Key reads for a replaced endpoint without contacting it after restart", async () => {
    const f = await fixture();
    const service = f.service();
    await service.run(f.connection.id, runOptions);
    service.close();
    const state = await f.state();
    const scheduler = state.entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
    const current = Object.values(scheduler.jobs)[0]!.spec;
    const old = { ...current, sourceKey: "old-page", sourceUrl: "https://fixture.invalid/obsolete" };
    const queued = enqueueCatalogReadJobs(scheduler, [old], {
      ...runOptions, mode: "daily", now: f.timer.clock.now(), sessionStartedAt: 0, identityEpoch: state.identityEpoch,
    });
    state.entries[CATALOG_SCHEDULER_ENTRY] = queued.state;
    state.entries["task:old-page"] = { spec: old };
    await f.repository.setApplicationSetting(catalogPipelineSettingKey(f.supplier.id), state as unknown as JsonObject);
    f.timer.advance(86_400_000);
    const resumed = f.service();
    await resumed.run(f.connection.id, { ...runOptions, observationCycleId: "next" });
    f.timer.advance(2_100);
    await resumed.run(f.connection.id, { ...runOptions, observationCycleId: "next" });
    const after = (await f.state()).entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
    expect(after.jobs[queued.jobIds[0]!]!.status).toBe("superseded");
    expect(f.fetcher.mock.calls.map(([url]) => String(url))).toEqual([current.sourceUrl, current.sourceUrl]);
    resumed.close();
  });
  it("keeps Key timestamps, directory changes and failure recovery in sync across restarts", async () => {
    const value = await fixture();
    const read = async (cycle: number) => {
      if (cycle) value.timer.advance(24 * 60 * 60_000);
      const service = value.service();
      await service.run(value.connection.id, { ...runOptions, observationCycleId: `cycle-${cycle}` });
      service.close();
      return (await value.repository.getConnection(value.connection.id))!.config;
    };
    const now = () => new Date(value.timer.clock.now()).toISOString();
    const first = await read(0);
    expect(first).toMatchObject({ modelScanStatus: "live", modelScanCheckedAt: now(), modelScanComplete: true,
      modelScanLastSuccessAt: now(), modelAddedIds: ["fixture-2"], modelRemovedModels: [] });
    value.setStatus(500);
    expect(await read(1)).toMatchObject({ modelScanStatus: "failed", modelScanCheckedAt: now(), modelScanComplete: false,
      modelScanLastSuccessAt: first.modelScanLastSuccessAt, modelRemovedModels: [], scannedModelIds: first.scannedModelIds });
    value.setStatus(200);
    value.setData(rows(1));
    const current = await read(2);
    expect(current).toMatchObject({ modelScanStatus: "live", modelScanCheckedAt: now(), modelScanComplete: true,
      modelScanLastSuccessAt: now(), modelScanErrorCode: null, modelScanError: null, modelAddedIds: [],
      modelRemovedModels: [{ id: "fixture-1" }, { id: "fixture-2" }], defaultModel: "fixture-1" });
    value.setData(rows(3));
    expect(await read(3)).toMatchObject({ modelAddedIds: ["fixture-1", "fixture-2"], modelRemovedModels: [] });
  });
  it("does not let a later documentation observation update or erase the successful Key time and diff", async () => {
    const value = await fixture(false, true), service = value.service();
    await service.run(value.connection.id, runOptions);
    const key = (await value.repository.getConnection(value.connection.id))!.config;
    value.timer.advance(2_000);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "docs-only" });
    const later = (await value.repository.getConnection(value.connection.id))!.config;
    expect(later).toMatchObject({ modelScanStatus: "live", modelScanComplete: true, modelScanCheckedAt: key.modelScanCheckedAt,
      modelScanLastSuccessAt: key.modelScanLastSuccessAt, modelAddedIds: ["fixture-2"] });
    expect(value.fetcher).toHaveBeenCalledTimes(2);
    service.close();
  });
  it("refreshes membership in the same day, preserving the daily schema budget and the saved model", async () => {
    const f = await fixture(false, true);
    const interval = 300_000, start = f.timer.clock.now();
    const first = f.service();
    await first.run(f.connection.id, runOptions);
    f.timer.advance(2_100);
    await first.run(f.connection.id, runOptions);
    expect(f.fetcher).toHaveBeenCalledTimes(2);
    first.close();
    await f.repository.setApplicationSetting("supplierCatalogCheckMode", "live");
    const live = f.service();
    const run = (cycle: string) => live.run(f.connection.id, { ...runOptions, observationCycleId: cycle });
    const read = async () => (await f.repository.getConnection(f.connection.id))!.config;
    expect((await run("live:0")).nextWakeAt).toBe(start + interval);
    f.timer.advance(interval - 2_101);
    await run("live:0");
    expect(f.fetcher).toHaveBeenCalledTimes(2);
    f.setData([...rows(1), ...rows(1, "new-")]);
    f.timer.advance(1);
    expect((await run("live:1")).nextWakeAt).toBe(start + 2 * interval);
    expect(await read()).toMatchObject({ scannedModelIds: ["fixture-0", "new-0"], defaultModel: "fixture-1", modelScanComplete: true });
    await run("live:1");
    expect(f.fetcher).toHaveBeenCalledTimes(3);
    live.close();
    f.timer.advance(interval);
    f.setData([]);
    const resumed = f.service();
    await resumed.run(f.connection.id, { ...runOptions, observationCycleId: "live:2" });
    expect(await read()).toMatchObject({ scannedModelIds: ["fixture-0", "new-0"], modelScanComplete: false });
    f.timer.advance(interval);
    f.setData(rows(2));
    await resumed.run(f.connection.id, { ...runOptions, observationCycleId: "live:3" });
    expect(await read()).toMatchObject({ scannedModelIds: ["fixture-0", "fixture-1"], modelScanComplete: true });
    expect(f.fetcher.mock.calls.filter(([url]) => String(url).endsWith("/schema"))).toHaveLength(1);
    await f.repository.setApplicationSetting("supplierCatalogCheckMode", "daily");
    f.timer.advance(interval);
    await resumed.run(f.connection.id, { ...runOptions, observationCycleId: "daily:1" });
    expect(f.fetcher).toHaveBeenCalledTimes(5);
    resumed.close();
  });
  it("replaces a persisted Key-directory job when an upgrade corrects its URL", async () => {
    const value = await fixture(), service = value.service();
    try {
      directoryRoute.retired = true;
      await service.run(value.connection.id, { ...runOptions, budget: 0 });
      directoryRoute.retired = false;
      await service.run(value.connection.id, runOptions);
      const stored = await value.state(), queue = stored.entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
      const old = Object.values(queue.jobs).find(job => job.spec.sourceUrl.endsWith("/retired-models"));
      expect(old).toMatchObject({ status: "superseded", reason: "cancelled" });
      expect(old?.attemptConsumedAt).toBeUndefined();
      expect(value.fetcher.mock.calls.map(([url]) => String(url))).toEqual([`${String(value.connection.config.baseUrl)}/models`]);
    } finally {
      directoryRoute.retired = false;
      await service.close();
    }
  });
  it("resolves exact native media evidence before gating sparse Key IDs out of price and protocol work", async () => {
    const value = await fixture(), raw: ModelDescriptor[] = ["mj_imagine", "mj_blend", "mj_describe", "opaque-record"].map(id => ({ id, name: id, operations: [], metadata: { priceCheckedAt: "old" } }));
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config, baseUrl: "https://api.frimodel.com/v1",
      supplierKey: "frimodel", preset: "frimodel-openai-images", accountKeyGroup: "mj_image", modelGroup: "mj_image", fixturePrice: true,
      modelCatalogModels: raw, scannedModelIds: [] } });
    value.fetcher.mockImplementation(async input => Response.json({ models: String(input).endsWith("/pricing")
      ? raw.map(model => ({ ...model, metadata: { ...model.metadata, priceLabel: "$4/请求" } })) : raw }));
    const service = value.service();
    try {
      await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
      const saved = (await value.repository.getConnection(value.connection.id))!, models = currentInventoryModels(saved);
      expect(saved.config.scannedModelIds).toEqual(raw.map(model => model.id));
      for (const id of ["mj_imagine", "mj_blend"]) expect(models.find(model => model.id === id)).toMatchObject({ outputKinds: expect.arrayContaining(["image"]),
        metadata: { canvasRunnable: true, priceLabel: "$4/请求", protocol: "frimodel-midjourney-native" } });
      for (const id of ["mj_describe", "opaque-record"]) expect(Buffer.from(JSON.stringify(models.find(model => model.id === id)))).toEqual(Buffer.from(JSON.stringify(raw.find(model => model.id === id))));
      const prices = (await value.state()).entries[`prices:${saved.id}`] as CatalogPriceState;
      expect([...new Set(Object.values(prices.entries).map(row => row.modelId))].sort()).toEqual(["mj_blend", "mj_imagine"]);
    } finally { service.close(); }
  });

  it("cancels hidden detail jobs locally without accepting fabricated receipts or consuming a provider attempt", async () => {
    const value = await fixture();
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config, fixtureHiddenDetail: true } });
    const service = value.service();
    try {
      await service.run(value.connection.id, runOptions);
      value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
      const state = await value.state(), scheduler = state.entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
      const hidden = Object.values(scheduler.jobs).find(job => job.spec.entryId === "fixture-hidden-detail")!;
      expect(hidden).toMatchObject({ status: "superseded", reason: "cancelled" });
      expect(hidden.attemptConsumedAt).toBeUndefined(); expect(hidden.resultRef).toBeUndefined();
      expect(state.entries[`fact:${hidden.sourceKey}`]).toBeUndefined();
      expect(scheduler.sources[hidden.sourceKey]?.failureStreak).toBe(0);
      expect(value.fetcher.mock.calls.map(([input]) => String(input))).toEqual(["https://fixture.invalid/v1/models"]);
      await service.run(value.connection.id, runOptions);
      expect(value.fetcher).toHaveBeenCalledTimes(1);
    } finally { service.close(); }
  });

  it("preserves hidden unknown bytes through price refresh and restart while retaining raw members and visible work", async () => {
    const value = await fixture();
    const hidden: ModelDescriptor = { id: "opaque-record", name: "Opaque", operations: [], metadata: { priceLabel: "$1/请求" } };
    const visible: ModelDescriptor = { id: "opaque-visual", name: "Visual", operations: [], outputKinds: ["video"],
      metadata: { outputKindsSource: "inferred", priceLabel: "$2/请求" } };
    const historical = [hidden, visible], original = JSON.stringify(historical);
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config, fixturePrice: true,
      modelCatalogModels: historical, scannedModelIds: historical.map(model => model.id) } });
    const prices = historical.map((model, index) => ({ ...model, metadata: { ...model.metadata, priceLabel: index ? "$3/请求" : "$9/请求" } }));
    value.fetcher.mockImplementation(async input => Response.json({ models: String(input).endsWith("/pricing") ? prices : historical }));
    const service = value.service();
    try {
      await service.run(value.connection.id, runOptions);
      value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
      expect(value.fetcher.mock.calls.some(([input]) => String(input).endsWith("/pricing"))).toBe(true);
      const saved = (await value.repository.getConnection(value.connection.id))!;
      expect(saved.config.modelScanStatus).toBe("live");
      expect(saved.config.scannedModelIds).toEqual(historical.map(model => model.id));
      const stored = currentInventoryModels(saved);
      expect(stored.map(model => model.id)).toEqual(historical.map(model => model.id));
      expect(stored.map(model => classifyModelProductScope(model).kind)).toEqual(["unknown", "unknown"]);
      expect(stored.filter(model => catalogModelVisible(model, undefined, { audioVisible: false })).map(model => model.id)).toEqual([visible.id]);
      expect(Buffer.from(JSON.stringify(stored.find(model => model.id === hidden.id)))).toEqual(Buffer.from(JSON.stringify(hidden)));
      expect(stored.find(model => model.id === visible.id)).toMatchObject({ operations: [], metadata: { canvasRunnable: false, priceLabel: "$3/请求" } });
      const connector = saved.config.connector as { models?: Array<{ id: string }> } | undefined;
      expect(connector?.models?.some(model => historical.some(row => row.id === model.id)) ?? false).toBe(false);
      const state = await value.state();
      const priceState = state.entries[`prices:${saved.id}`] as CatalogPriceState;
      expect(Object.values(priceState.entries)).toEqual([expect.objectContaining({ modelId: visible.id, label: "$3/请求" })]);
      const changes = (state.entries[`changes:${saved.id}`] as CatalogPipelineChanges).records.flatMap(record => record.changes);
      expect(changes.some(change => change.modelId === hidden.id)).toBe(false);
      expect(changes.filter(change => change.kind === "price").map(change => change.modelId)).toEqual([visible.id]);
      const inventory = state.entries[`membership:${saved.id}`] as CatalogInventoryState;
      expect(Object.values(inventory.sources).flatMap(source => source.acceptedModels)).toEqual(historical);
      const restarted = new MemoryRepository(value.repository.exportSnapshot());
      expect(JSON.stringify((await restarted.getConnection(saved.id))!.config)).toBe(JSON.stringify(saved.config));
      expect(await restarted.getApplicationSetting(catalogPipelineSettingKey(value.supplier.id))).toEqual(state);
      expect(JSON.stringify(historical)).toBe(original);
    } finally { service.close(); }
  });
  it("unfreezes a hidden current member when its next same-Key receipt gains media evidence", async () => {
    const value = await fixture();
    const hidden: ModelDescriptor = { id: "opaque-record", name: "Opaque", operations: [], metadata: { priceLabel: "$1/请求", priceCheckedAt: "old" } };
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config, fixturePrice: true,
      modelCatalogModels: [hidden], scannedModelIds: [hidden.id] } });
    let current: ModelDescriptor = hidden;
    value.fetcher.mockImplementation(async input => Response.json({ models: [String(input).endsWith("/pricing")
      ? { ...current, metadata: { ...current.metadata, priceLabel: "$4/请求" } } : current] }));
    const service = value.service();
    try {
      await service.run(value.connection.id, runOptions);
      value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
      expect((await value.repository.getConnection(value.connection.id))!.config.modelCatalogModels).toEqual([hidden]);
      current = { ...hidden, outputKinds: ["image"], metadata: { ...hidden.metadata, outputKindsSource: "inferred" } };
      value.timer.advance(86_400_000);
      const next = { ...runOptions, observationCycleId: "new-media-evidence" };
      await service.run(value.connection.id, next); value.timer.advance(2_000); await service.run(value.connection.id, next);
      const saved = (await value.repository.getConnection(value.connection.id))!;
      expect(currentInventoryModels(saved)).toEqual([expect.objectContaining({ id: hidden.id, outputKinds: ["image"], metadata: expect.objectContaining({ priceLabel: "$4/请求" }) })]);
      expect(saved.config.scannedModelIds).toEqual([hidden.id]);
      const state = await value.state(), prices = state.entries[`prices:${saved.id}`] as CatalogPriceState;
      expect(Object.values(prices.entries)).toEqual([expect.objectContaining({ modelId: hidden.id, label: "$4/请求" })]);
    } finally { service.close(); }
  });

  it("publishes a same-ID current media fact without replacing its immutable historical text row", async () => {
    const value = await fixture();
    const text: ModelDescriptor = { id: "same-id", name: "Saved text", operations: [], outputKinds: ["text"],
      metadata: { outputKindsSource: "declared", priceLabel: "old quote", ordered: { z: 1, a: 2 } } };
    const media: ModelDescriptor = { id: text.id, name: "Current image", operations: ["image.generate"], outputKinds: ["image"],
      metadata: { outputKindsSource: "declared", operationsSource: "declared" } };
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config,
      modelCatalogModels: [text], scannedModelIds: [text.id] } });
    value.setData([media]);
    const service = value.service();
    try {
      await service.run(value.connection.id, runOptions);
      const saved = (await value.repository.getConnection(value.connection.id))!;
      expect(saved.config.modelScanStatus).toBe("live");
      expect(saved.config.scannedModelIds).toEqual([text.id]);
      expect(Buffer.from(JSON.stringify((saved.config.modelCatalogModels as unknown as ModelDescriptor[])[0]))).toEqual(Buffer.from(JSON.stringify(text)));
      expect(saved.config.modelScopeCurrentModels).toEqual([expect.objectContaining({ id: text.id, outputKinds: ["image"] })]);
      const restarted = new MemoryRepository(); await restarted.saveConnection(saved);
      expect(currentInventoryModels((await restarted.getConnection(saved.id))!)).toEqual([
        expect.objectContaining({ id: text.id, outputKinds: ["image"] }),
      ]);
      const inventory = (await value.state()).entries[`membership:${saved.id}`] as unknown as CatalogInventoryState;
      expect(Object.values(inventory.sources).flatMap(source => source.acceptedModels)).toEqual([media]);
    } finally { service.close(); }
  });
  it.each([false, true])("keeps historical text out of current Key membership, raw empty=%s", async empty => {
    const value = await fixture();
    const text: ModelDescriptor = { id: "old-language", name: "Saved text", operations: [], outputKinds: ["text"],
      metadata: { outputKindsSource: "declared", priceLabel: "old quote", ordered: { z: 1, a: 2 }, supplierCatalogModelStale: false } };
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config,
      modelCatalogModels: [text, ...rows(1, "expired-media-")], scannedModelIds: [text.id, "expired-media-0"] } });
    const raw = empty ? [] : [{ ...text, id: "current-language" }];
    value.setData(raw);
    const service = value.service();
    try {
      await service.run(value.connection.id, runOptions);
      // A first empty response must not erase saved media. Check the raw
      // archive after the same empty result has actually been confirmed.
      if (empty) for (let day = 1; day <= 2; day++) {
        const held = (await value.repository.getConnection(value.connection.id))!.config;
        expect(held).toMatchObject({ modelScanComplete: false, modelRemovedModels: [] });
        expect(held.modelCatalogModels).toEqual(expect.arrayContaining([text, expect.objectContaining({ id: "expired-media-0" })]));
        value.timer.advance(86_400_000);
        await service.run(value.connection.id, { ...runOptions, observationCycleId: `cycle-${day}` });
      }
      const saved = (await value.repository.getConnection(value.connection.id))!;
      expect(saved.config.modelScanStatus).toBe(empty ? "empty" : "live");
      expect(saved.config.scannedModelIds).toEqual(raw.map(model => model.id));
      const stored = saved.config.modelCatalogModels as unknown as ModelDescriptor[];
      expect(stored.map(model => model.id)).toEqual([text.id]);
      expect(Buffer.from(JSON.stringify(stored[0]))).toEqual(Buffer.from(JSON.stringify(text)));
      const pipeline = await value.state();
      const inventory = pipeline.entries[`membership:${saved.id}`] as unknown as CatalogInventoryState;
      expect(Object.values(inventory.sources).flatMap(source => source.acceptedModels.map(model => model.id))).toEqual(raw.map(model => model.id));
      const restarted = new MemoryRepository(); await restarted.saveConnection(saved);
      expect(Buffer.from(JSON.stringify(((await restarted.getConnection(saved.id))!.config.modelCatalogModels as unknown as ModelDescriptor[])[0])))
        .toEqual(Buffer.from(JSON.stringify(text)));
    } finally { service.close(); }
  });
  it.each(["parked-read", "deferred-lease", "started-write"])("prevents new writes after shutdown while preserving an existing lease: %s", async phase => {
    const value = await fixture(), lifecycle = { draining: false, writes: 0 };
    vi.stubEnv("SUPERCANVAS_DESKTOP", "true"); vi.stubGlobal("__superCanvasDesktopLifecycle", lifecycle);
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const read = value.repository.getCatalogPipelineState.bind(value.repository);
    const persist = value.repository.updateCatalogPipelineState.bind(value.repository);
    const actualWrite = vi.spyOn(value.repository, "updateCatalogPipelineState");
    const reserve = vi.spyOn(value.repository, "reserveCatalogObservation");
    if (phase === "parked-read") vi.spyOn(value.repository, "getCatalogPipelineState").mockImplementationOnce(async (...args) => {
      entered(); await gate; return read(...args);
    });
    if (phase === "started-write") actualWrite.mockImplementationOnce(async (...args) => {
      entered(); await gate; return persist(...args);
    });
    let deferred = false;
    const service = createCatalogPipelineService({ environment, repository: value.repository, clock: value.timer.clock,
      readers: value.readers, canContinue: () => !lifecycle.draining,
      trackWrite: async work => { let result!: Awaited<ReturnType<typeof work>>;
        await trackDesktopBackgroundWrite(async () => {
          if (phase === "deferred-lease" && !deferred) { deferred = true; entered(); await gate; }
          result = await work();
        }); return result;
      } });
    const pending = service.run(value.connection.id, runOptions).catch(error => error);
    try {
      await started;
      lifecycle.draining = true; service.close();
      expect(lifecycle.writes).toBe(phase === "parked-read" ? 0 : 1);
      expect(actualWrite).toHaveBeenCalledTimes(phase === "started-write" ? 1 : 0);
      release();
      expect(await pending).toBeInstanceOf(SupplierConflictError);
      expect(actualWrite).toHaveBeenCalledTimes(phase === "started-write" ? 1 : 0);
      expect(reserve).not.toHaveBeenCalled();
      expect(value.fetcher).not.toHaveBeenCalled();
      expect(lifecycle.writes).toBe(0);
      expect(await value.state()).toEqual(phase === "started-write" ? expect.any(Object) : undefined);
    } finally { release(); await pending; service.close(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
  it("does not write dispatcher cleanup or report a new cleanup failure after closing a pending read", async () => {
    const value = await fixture();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const originalFailure = new Error("isolated-read-ended-after-close");
    value.fetcher.mockImplementation(async () => { entered(); await gate; throw originalFailure; });
    const actualWrite = vi.spyOn(value.repository, "updateCatalogPipelineState");
    const service = value.service();
    const pending = service.run(value.connection.id, runOptions).catch(error => error);
    try {
      await started;
      service.close();
      const writesBeforeCloseSettled = actualWrite.mock.calls.length;
      const before = structuredClone(await value.state());
      release();
      expect(await pending).toBe(originalFailure);
      expect(actualWrite).toHaveBeenCalledTimes(writesBeforeCloseSettled);
      expect(await value.state()).toEqual(before);
      expect(value.fetcher).toHaveBeenCalledTimes(1);
    } finally { release(); await pending; service.close(); }
  });
  it("does not reuse an active automatic check as an explicit candidate confirmation", async () => {
    const value = await fixture(), service = value.service();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    value.fetcher.mockImplementation(async () => { entered(); await held; return Response.json({ models: rows(3) }); });
    const automatic = service.run(value.connection.id, runOptions);
    try {
      await started;
      expect(await service.run(value.connection.id, { ...runOptions, mode: "manual", observationCycleId: "explicit-confirm",
        manualConfirmation: { sourceKey: "fixture-source", candidateVersion: "fixture-candidate" } }))
        .toMatchObject({ published: 0, superseded: 1 });
      expect(value.fetcher).toHaveBeenCalledTimes(1);
    } finally { release(); }
    expect(await automatic).toMatchObject({ published: 1 });
    service.close();
  });
  it("adopts non-source preference changes without resetting the existing daily qualification", async () => {
    const value = await fixture(), service = value.service();
    await service.run(value.connection.id, runOptions);
    const calls = value.fetcher.mock.calls.length;
    const current = (await value.repository.getConnection(value.connection.id))!;
    await value.repository.saveConnection({ ...current, config: { ...current.config, defaultModel: "fixture-2" } });
    expect((await service.run(value.connection.id, runOptions)).superseded).toBe(0);
    expect(value.fetcher).toHaveBeenCalledTimes(calls);
    expect((await value.repository.getConnection(value.connection.id))?.config.defaultModel).toBe("fixture-2");
    service.close();
  });
  it("restores a paused source only after explicit successful manual refresh, retaining the next daily due", async () => {
    const value = await fixture(), service = value.service(); value.setStatus(401);
    for (let index = 0; index < 3; index++) {
      await service.run(value.connection.id, { ...runOptions, observationCycleId: `failed-${index}` });
      if (index < 2) value.timer.advance(86_400_000);
    }
    const queue = (await value.state()).entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
    expect(Object.values(queue.sources)[0]?.paused).toBe(true);
    const current = (await value.repository.getConnection(value.connection.id))!;
    const stamp = new Date(value.timer.clock.now()).toISOString();
    await value.repository.saveConnection({ ...current, config: { ...current.config, modelScanCheckedAt: stamp,
      modelScanStatus: "live", modelScanComplete: true, catalogCheckManualRequired: false, catalogCheckPaused: false } });
    const count = value.fetcher.mock.calls.length; value.setStatus(200);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "after-manual" });
    expect(value.fetcher).toHaveBeenCalledTimes(count);
    const resumed = (await value.state()).entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
    expect(Object.values(resumed.sources)[0]).toMatchObject({ paused: false, failureStreak: 0, nextEligibleAt: value.timer.clock.now() + 86_400_000 });
    value.timer.advance(86_400_000);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "next-daily" });
    expect(value.fetcher).toHaveBeenCalledTimes(count + 1); service.close();
  });
  it("restores an exact native adapter after a fresh Key success while preserving a current explicit denial", async () => {
    const value = await fixture(), model = chentuFallbackImageDescriptor("gpt-image-2-4k", "default")!;
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config, baseUrl: "https://tu.988236.xyz/v1",
      preset: "chentu-openai-images", supplierKey: "chentu", modelGroup: "default", accountKeyGroup: "default", accountKeyGroupId: "7", modelCatalogModels: [model] } });
    value.setData([model]); const service = value.service();
    const current = async () => ((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels as ModelDescriptor[])[0]!;
    await service.run(value.connection.id, runOptions);
    expect((await current()).metadata?.canvasRunnable).toBe(true);
    value.timer.advance(86_400_000); value.setStatus(401);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "native-auth-failed" });
    expect((await current()).metadata?.canvasRunnable).toBe(false);
    value.timer.advance(86_400_000); value.setStatus(200);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "native-key-restored" });
    expect((await current()).metadata).toMatchObject({ canvasRunnable: true, catalogContractStatus: "native" });
    value.timer.advance(86_400_000);
    value.setData([{ ...model, metadata: { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "HTTP 403 当前 Key 权限拒绝" } }]);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "native-current-refused" });
    expect((await current()).metadata).toMatchObject({ canvasRunnable: false, canvasUnavailableReason: "HTTP 403 当前 Key 权限拒绝" });
    service.close();
  });
  it("keeps a successful manual scan separate from an older cohort until fresh Key membership completes", async () => {
    const value = await fixture(false, false, true), service = value.service();
    await service.run(value.connection.id, { ...runOptions, budget: 1 });
    const oldState = await value.state(), oldInventory = oldState.entries["membership:connection"] as CatalogInventoryState;
    expect(Object.values(oldInventory.sources)[0]?.baseline?.modelIds).toEqual(rows(3).map(model => model.id));
    const current = (await value.repository.getConnection(value.connection.id))!;
    const manualModels: ModelDescriptor[] = [{ ...rows(1, "manual-")[0]!, parameters: [{ key: "quality", label: "Quality", control: "text", default: "max" }],
      pricing: { kind: "per-image", currency: "CNY", unitAmount: .777, checkedAt: new Date(value.timer.clock.now()).toISOString(), confidence: "exact" } }];
    await value.repository.saveConnection({ ...current, config: { ...current.config, modelCatalogModels: manualModels,
      scannedModelIds: manualModels.map(model => model.id), modelScanCheckedAt: new Date(value.timer.clock.now()).toISOString(),
      modelScanStatus: "live", modelScanComplete: true, catalogCheckManualRequired: false, catalogCheckPaused: false } });
    value.timer.advance(2_000);
    const requests = value.fetcher.mock.calls.length;
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "manual-followup" });
    expect(value.fetcher).toHaveBeenCalledTimes(requests + 1);
    expect(String(value.fetcher.mock.calls.at(-1)?.[0])).toContain("/public-schema");
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toEqual(manualModels);
    const held = await value.state(), inventory = held.entries["membership:connection"] as CatalogInventoryState;
    expect(inventory.visibleModels).toEqual(manualModels);
    expect(Object.values(inventory.sources)[0]?.baseline?.modelIds).toEqual(rows(3).map(model => model.id));
    expect(Object.values(inventory.sources)[0]?.acceptedModels.map(model => model.id)).not.toContain("manual-0");
    expect(held.identityEpoch).toBe(oldState.identityEpoch);
    expect(held.entries["manual-fence:connection"]).toBeTruthy();
    value.timer.advance(86_400_000); value.setData(rows(2, "next-"));
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "fresh-after-manual", budget: 1 });
    expect((await value.repository.getConnection(value.connection.id))?.config.scannedModelIds).toEqual(["next-0", "next-1"]);
    expect((await value.state()).entries["manual-fence:connection"]).toBeUndefined();
    service.close();
  });
  it("keeps legacy models view-only when the Key read fails even if a public contract is complete", async () => {
    const value = await fixture(false, false, true), service = value.service();
    const original = value.fetcher.getMockImplementation()!;
    value.fetcher.mockImplementation((input, init) => String(input).endsWith("/models")
      ? Promise.resolve(Response.json({ models: [] }, { status: 503 })) : original(input, init));
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    const current = await value.repository.getConnection(value.connection.id);
    const legacy = (current?.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "fixture-0");
    expect(legacy?.metadata?.catalogMembershipVerified).toBe(false);
    expect(legacy?.metadata?.canvasRunnable).toBe(false);
    expect(current?.config.defaultModel).toBe("fixture-1"); service.close();
  });
  it("keeps the legacy aggregate failure counter as history without inventing failures for each new source", async () => {
    const value = await fixture();
    await value.repository.saveConnection({ ...value.connection, config: { ...value.connection.config,
      catalogCheckFailureStreak: 2, catalogCheckPaused: false, catalogCheckLastResult: "failed" } });
    value.setStatus(401);
    const service = value.service(); await service.run(value.connection.id, runOptions);
    const state = await value.state(), scheduler = state.entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
    expect(Object.values(scheduler.sources)).toHaveLength(1);
    expect(Object.values(scheduler.sources)[0]).toMatchObject({ failureStreak: 1, paused: false });
    expect(state.entries["legacy:connection:connection"]).toMatchObject({ legacy: { catalogCheckFailureStreak: 2 } });
    service.close();
  });
  it("is fully inert with the emergency legacy-checker switch", async () => {
    const value = await fixture();
    const service = createCatalogPipelineService({ environment: { SUPERCANVAS_CATALOG_LEGACY_CHECKER: "1" }, repository: value.repository, readers: value.readers, clock: value.timer.clock });
    expect(await service.run(value.connection.id, runOptions)).toMatchObject({ enabled: false, published: 0 });
    expect(value.readers).not.toHaveBeenCalled(); expect(value.fetcher).not.toHaveBeenCalled();
    expect(await value.state()).toBeUndefined(); service.close();
  });
  it("commits normalized fact, queue result, source sequence and membership together", async () => {
    const value = await fixture(), service = value.service();
    expect(await service.run(value.connection.id, runOptions)).toMatchObject({ published: 1, pending: 0 });
    expect(value.fetcher).toHaveBeenCalledTimes(1);
    const state = await value.state(), scheduler = state.entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState;
    expect(state.nextDispatchSeq).toBe(2); expect(Object.values(state.sources)[0]?.lastAcceptedSeq).toBe(1);
    const job = Object.values(scheduler.jobs)[0]!;
    expect(job.status).toBe("completed"); expect(job.resultRef).toBeTruthy(); expect(state.entries[job.resultRef!]).toBeTruthy();
    expect((state.entries["membership:connection"] as CatalogInventoryState).visibleModels).toHaveLength(3);
    expect((await value.repository.getConnection(value.connection.id))?.config.defaultModel).toBe("fixture-1");
    service.close(); expect(value.timer.timerCount).toBe(0);
  });
  it("does not repeat completed reads after restart or duplicate POST in the same cycle", async () => {
    const value = await fixture(), first = value.service();
    const [a, b] = await Promise.all([first.run(value.connection.id, runOptions), first.run(value.connection.id, runOptions)]);
    expect(a).toEqual(b); first.close();
    const restarted = value.service(); await restarted.run(value.connection.id, runOptions);
    expect(value.fetcher).toHaveBeenCalledTimes(1); expect((await value.state()).nextDispatchSeq).toBe(2); restarted.close();
  });
  it("resumes an undispatched sibling after host spacing without replaying the completed source", async () => {
    const value = await fixture(true), first = value.service();
    expect(await first.run(value.connection.id, runOptions)).toMatchObject({ published: 1, pending: 1 }); first.close();
    const partial = await value.state(); expect((partial.entries["membership:connection"] as CatalogInventoryState).visibleModels).toHaveLength(3);
    value.timer.advance(2_000);
    const restarted = value.service(); expect(await restarted.run(value.connection.id, runOptions)).toMatchObject({ published: 1, pending: 0 });
    expect(value.fetcher).toHaveBeenCalledTimes(2);
    const state = await value.state(), membership = state.entries["membership:connection"] as CatalogInventoryState;
    expect(membership.visibleModels).toHaveLength(4);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelScanComplete).toBe(true);
    expect(Object.values((state.entries[CATALOG_SCHEDULER_ENTRY] as CatalogSchedulerState).jobs).every(job => job.status === "completed")).toBe(true);
    restarted.close();
  });
  it("holds connection removals until every required source in that cycle finishes", async () => {
    const value = await fixture(true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    value.setData(rows(1)); value.timer.advance(24 * 60 * 60_000);
    const next = { ...runOptions, observationCycleId: "cycle-1" };
    await service.run(value.connection.id, next);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(4);
    expect((await value.repository.getConnection(value.connection.id))?.config).toMatchObject({ modelScanComplete: false, modelRemovedModels: [] });
    value.timer.advance(2_000); await service.run(value.connection.id, next);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(2);
    expect((await value.repository.getConnection(value.connection.id))?.config).toMatchObject({ modelScanComplete: true,
      modelRemovedModels: [{ id: "fixture-1" }, { id: "fixture-2" }] });
    service.close();
  });
  it("does not retry a dispatched failure or unknown result on the same day", async () => {
    const value = await fixture(), first = value.service(); value.setStatus(500);
    await first.run(value.connection.id, runOptions); first.close(); value.timer.advance(CATALOG_JOB_LEASE_MS + 1);
    const restarted = value.service(); await restarted.run(value.connection.id, { ...runOptions, observationCycleId: "same-day-new-post" });
    expect(value.fetcher).toHaveBeenCalledTimes(1);
    const connection = await value.repository.getConnection(value.connection.id);
    expect((connection?.config.modelCatalogModels as ModelDescriptor[]).map(model => model.id)).toEqual(rows(2).map(model => model.id));
    expect(connection?.config.defaultModel).toBe("fixture-1"); restarted.close();
  });
  it("keeps two source candidates across task boundaries until three independent daily cycles", async () => {
    const value = await fixture(true), service = value.service(); value.setData(rows(100)); value.setNativeData(rows(100, "native-"));
    async function finishCycle(day: number) {
      const options = { ...runOptions, observationCycleId: `cycle-${day}` };
      await service.run(value.connection.id, options); value.timer.advance(2_000); await service.run(value.connection.id, options);
    }
    await finishCycle(0); value.setData(rows(40)); value.setNativeData(rows(40, "native-"));
    for (const day of [1, 2, 3]) {
      value.timer.advance(24 * 60 * 60_000); await finishCycle(day);
      const state = await value.state(), inventory = state.entries["membership:connection"] as CatalogInventoryState;
      expect(inventory.visibleModels).toHaveLength(day === 3 ? 80 : 200);
      if (day < 3) expect(Object.values(inventory.sources).map(source => source.candidate?.countedCycles.length)).toEqual([day, day]);
    }
    expect(value.fetcher).toHaveBeenCalledTimes(8); service.close();
  });
  it("retains historical display on explicit Key auth failure while denying current availability", async () => {
    const value = await fixture(), service = value.service(); value.setStatus(401);
    await service.run(value.connection.id, runOptions);
    const connection = await value.repository.getConnection(value.connection.id);
    expect(connection?.config.modelScanStatus).toBe("unauthorized");
    expect((connection?.config.modelCatalogModels as ModelDescriptor[]).map(model => model.id)).toEqual(rows(2).map(model => model.id));
    expect(connection?.config.defaultModel).toBe("fixture-1"); service.close();
  });
  it("keeps one required-source cohort across a host delay longer than a day and changing POST cycle IDs", async () => {
    const value = await fixture(true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    value.setData(rows(1)); value.timer.advance(24 * 60 * 60_000);
    value.setStatus(429); value.setRetryAfter(String(26 * 60 * 60));
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "first-shrink-cycle" });
    expect(value.fetcher).toHaveBeenCalledTimes(3);
    value.setStatus(200); value.setRetryAfter(); value.timer.advance(26 * 60 * 60_000);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "post-after-midnight" });
    expect(value.fetcher).toHaveBeenCalledTimes(4);
    expect(String(value.fetcher.mock.calls[3]![0])).toMatch(/\/native$/u);
    let state = await value.state();
    const firstFacts = Object.entries(state.entries).filter(([key]) => key.startsWith("fact:")).map(([, row]) => row as {
      receipt: { context: { observationCycleId: string } } });
    expect(firstFacts.every(row => row.receipt.context.observationCycleId === "first-shrink-cycle")).toBe(true);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(4);
    // A is due now, B is not: a new POST cannot split them into different new cycles.
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "post-before-b-due" });
    expect(value.fetcher).toHaveBeenCalledTimes(4);
    value.timer.advance(24 * 60 * 60_000);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "next-cohort" });
    value.timer.advance(2_000);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "different-post-id" });
    expect(value.fetcher).toHaveBeenCalledTimes(6);
    state = await value.state();
    const finalFacts = Object.entries(state.entries).filter(([key]) => key.startsWith("fact:")).map(([, row]) => row as {
      receipt: { context: { observationCycleId: string } } });
    expect(finalFacts.every(row => row.receipt.context.observationCycleId === "next-cohort")).toBe(true);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelScanComplete).toBe(true);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(2); service.close();
  });
  it("keeps all network and namespace writes off when automatic checks are disabled", async () => {
    const value = await fixture(); await value.repository.setApplicationSetting("supplierCatalogCheckMode", "off");
    const service = value.service(); await service.run(value.connection.id, runOptions);
    expect(value.fetcher).not.toHaveBeenCalled(); expect(value.readers).not.toHaveBeenCalled(); expect(await value.state()).toBeUndefined(); service.close();
  });
  it.each(["fixture-group", "different-group"])("does not relabel another Key's private schema as a sibling contract: %s", async groupId => {
    const value = await fixture(false, true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    const a = await value.repository.getConnection(value.connection.id);
    expect((a?.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "fixture-0")?.metadata?.canvasRunnable).toBe(true);
    const sibling = await value.repository.saveConnection({ ...value.connection, id: "connection-b", name: "Sibling fixture Key", encryptedSecret: "encrypted-fixture-b",
      config: { ...value.connection.config, accountKeyGroupId: groupId, fixturePrivateSchema: false } });
    value.timer.advance(2_000); await service.run(sibling.id, runOptions);
    const b = await value.repository.getConnection(sibling.id), connector = b?.config.connector as {
      modelOverrides?: Record<string, { submit?: { path?: string } }> } | undefined;
    expect((b?.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "fixture-0")?.metadata?.canvasRunnable).toBe(false);
    expect(connector?.modelOverrides?.["fixture-0"]?.submit?.path).not.toBe("/private-submit"); service.close();
  });
  it("restores runnable status immediately after a fresh complete Key success, using its saved valid contract", async () => {
    const value = await fixture(false, true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    value.timer.advance(24 * 60 * 60_000); value.setStatus(401);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "auth-failed-cycle" });
    expect((await value.repository.getConnection(value.connection.id))?.config.modelScanStatus).toBe("unauthorized");
    value.timer.advance(24 * 60 * 60_000); value.setStatus(200);
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "auth-restored-cycle" });
    const connection = await value.repository.getConnection(value.connection.id);
    expect(connection?.config.modelScanStatus).toBe("live");
    expect((connection?.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "fixture-0")?.metadata?.canvasRunnable).toBe(true);
    service.close();
  });
  it("does not reuse a private automatic contract after the Key identity changes", async () => {
    const value = await fixture(false, true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    const before = (await value.repository.getConnection(value.connection.id))!;
    expect((before.config.modelCatalogModels as ModelDescriptor[])[0]?.metadata?.canvasRunnable).toBe(true);
    await value.repository.saveConnection({ ...before, encryptedSecret: "new-encrypted-fixture",
      config: { ...before.config, fixturePrivateSchema: false } });
    value.timer.advance(2_000);
    await service.run(value.connection.id, { ...runOptions, mode: "manual", observationCycleId: "changed-key-explicit-refresh" });
    const after = await value.repository.getConnection(value.connection.id);
    expect(after?.config.modelScanStatus).toBe("live");
    expect((after?.config.modelCatalogModels as ModelDescriptor[])[0]?.metadata?.canvasRunnable).toBe(false);
    expect(after?.config.defaultModel).toBe("fixture-1"); service.close();
  });
  it("reads one shared public schema once and projects it to applicable same-group sibling Keys", async () => {
    const value = await fixture(false, false, true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    const sibling = await value.repository.saveConnection({ ...value.connection, id: "connection-b", name: "Same-group fixture sibling",
      encryptedSecret: "encrypted-fixture-b" });
    value.timer.advance(2_000); await service.run(sibling.id, runOptions);
    const b = await value.repository.getConnection(sibling.id), connector = b?.config.connector as {
      modelOverrides?: Record<string, { submit?: { path?: string } }> } | undefined;
    expect(value.fetcher.mock.calls.filter(([url]) => String(url).endsWith("/public-schema"))).toHaveLength(1);
    expect(value.fetcher).toHaveBeenCalledTimes(3);
    expect((b?.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "fixture-0")?.metadata?.canvasRunnable).toBe(true);
    expect(connector?.modelOverrides?.["fixture-0"]?.submit?.path).toBe("/public-submit"); service.close();
  });
  it("confirms an exact saved shrink candidate locally without reading credentials or sending HTTP", async () => {
    const value = await fixture(), service = value.service(); value.setData(rows(100));
    await service.run(value.connection.id, runOptions);
    value.timer.advance(24 * 60 * 60_000); value.setData(rows(40));
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "candidate-cycle" });
    const inventory = (await value.state()).entries["membership:connection"] as CatalogInventoryState;
    const source = Object.values(inventory.sources)[0]!;
    expect(source.candidate).toBeTruthy();
    const requests = value.fetcher.mock.calls.length, credentials = value.readers.mock.calls.length;
    await service.run(value.connection.id, { ...runOptions, mode: "manual", observationCycleId: "confirm-only",
      manualConfirmation: { sourceKey: source.sourceKey, candidateVersion: source.candidate!.version } });
    expect(value.fetcher).toHaveBeenCalledTimes(requests); expect(value.readers).toHaveBeenCalledTimes(credentials);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(40);
    service.close();
  });
  it("does not move a shared public contract's relative paths to a different API origin", async () => {
    const value = await fixture(false, false, true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    const sibling = await value.repository.saveConnection({ ...value.connection, id: "connection-b", name: "Different-origin fixture sibling",
      encryptedSecret: "encrypted-fixture-b", config: { ...value.connection.config, baseUrl: "https://other-api.invalid/v1" } });
    value.timer.advance(2_000); await service.run(sibling.id, runOptions);
    const b = await value.repository.getConnection(sibling.id);
    expect(value.fetcher.mock.calls.filter(([url]) => String(url).endsWith("/public-schema"))).toHaveLength(1);
    expect((b?.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "fixture-0")?.metadata?.canvasRunnable).toBe(false);
    service.close();
  });
  it("blocks automatic continuation after only supplier account credentials change and rotates on explicit refresh", async () => {
    const value = await fixture(false, true), service = value.service();
    await service.run(value.connection.id, runOptions); value.timer.advance(2_000); await service.run(value.connection.id, runOptions);
    const before = await value.repository.getApplicationSetting(catalogPipelineSettingKey(value.supplier.id)) as CatalogPipelineState;
    const supplier = (await value.repository.getSupplier(value.supplier.id))!;
    await value.repository.saveSupplier({ ...supplier, state: { ...supplier.state!, siteLogin: { authMode: "password", username: "fixture-new-account",
      encryptedPassword: "encrypted-fixture-password", siteUrl: supplier.siteUrl } } });
    value.timer.advance(2_000);
    const requests = value.fetcher.mock.calls.length, credentials = value.readers.mock.calls.length;
    expect(await service.run(value.connection.id, { ...runOptions, observationCycleId: "account-changed-auto" })).toMatchObject({ superseded: 1, published: 0 });
    expect(value.fetcher).toHaveBeenCalledTimes(requests); expect(value.readers).toHaveBeenCalledTimes(credentials);
    expect((await value.repository.getApplicationSetting(catalogPipelineSettingKey(value.supplier.id)) as CatalogPipelineState).identityEpoch).toBe(before.identityEpoch);
    await service.run(value.connection.id, { ...runOptions, mode: "manual", observationCycleId: "account-changed-explicit-refresh", budget: 1 });
    const after = await value.repository.getApplicationSetting(catalogPipelineSettingKey(value.supplier.id)) as CatalogPipelineState;
    expect(after.identityEpoch).not.toBe(before.identityEpoch);
    expect((await value.repository.getConnection(value.connection.id))?.config.defaultModel).toBe("fixture-1"); service.close();
  });
  it("rejects candidate confirmation when a later consumed attempt expired before any fact was saved", async () => {
    const value = await fixture(), service = value.service(); value.setData(rows(100));
    await service.run(value.connection.id, runOptions); value.timer.advance(24 * 60 * 60_000); value.setData(rows(40));
    await service.run(value.connection.id, { ...runOptions, observationCycleId: "candidate-cycle" });
    const saved = await value.repository.getApplicationSetting(catalogPipelineSettingKey(value.supplier.id)) as CatalogPipelineState;
    const inventory = saved.entries["membership:connection"] as unknown as CatalogInventoryState;
    const source = Object.values(inventory.sources)[0]!, candidateVersion = source.candidate!.version;
    const scheduler = saved.entries[CATALOG_SCHEDULER_ENTRY] as unknown as CatalogSchedulerState;
    const spec = Object.values(scheduler.jobs)[0]!.spec;
    value.timer.advance(24 * 60 * 60_000);
    const connection = (await value.repository.getConnection(value.connection.id))!, supplier = (await value.repository.getSupplier(value.supplier.id))!;
    const identity = catalogObservationIdentity(supplier, [connection]);
    await value.repository.reserveCatalogObservation({ identity, sourceKey: source.sourceKey, expectedMode: "daily", observationCycleId: "crashed-later-cycle" });
    const queued = enqueueCatalogReadJobs(scheduler, [spec], { now: value.timer.clock.now(), mode: "daily", identityEpoch: saved.identityEpoch,
      observationCycleId: "crashed-later-cycle", revision: "fixture-revision", sessionStartedAt: value.timer.clock.now() - 60_000 });
    const claimed = claimCatalogReadJob(queued.state, queued.jobIds[0]!, { now: value.timer.clock.now(), owner: "crashed-fixture-owner",
      mode: "daily", draining: false, identityEpoch: saved.identityEpoch });
    expect(claimed.claimed).toBe(true);
    await value.repository.updateCatalogPipelineState({ identity, expectedMode: "daily", expectedIdentityEpoch: saved.identityEpoch,
      state: [{ key: CATALOG_SCHEDULER_ENTRY, expected: scheduler as unknown as JsonObject, value: claimed.state as unknown as JsonObject }] });
    value.timer.advance(CATALOG_JOB_LEASE_MS + 1);
    const requests = value.fetcher.mock.calls.length, credentials = value.readers.mock.calls.length;
    expect(await service.run(value.connection.id, { ...runOptions, mode: "manual", observationCycleId: "confirm-before-recovery",
      manualConfirmation: { sourceKey: source.sourceKey, candidateVersion } })).toMatchObject({ superseded: 1, published: 0 });
    expect(value.fetcher).toHaveBeenCalledTimes(requests); expect(value.readers).toHaveBeenCalledTimes(credentials);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(100); service.close();
  });
  it("lets a same-supplier sibling on another API host finish while the first HTTP is still pending", async () => {
    const value = await fixture(), service = value.service();
    const sibling = await value.repository.saveConnection({ ...value.connection, id: "connection-b", name: "Concurrent fixture sibling",
      encryptedSecret: "encrypted-fixture-b", config: { ...value.connection.config, baseUrl: "https://other-api.invalid/v1" } });
    let entered!: () => void, release!: () => void;
    const firstStarted = new Promise<void>(resolve => { entered = resolve; });
    const firstHeld = new Promise<void>(resolve => { release = resolve; });
    value.fetcher.mockImplementation(async url => {
      if (new URL(String(url)).hostname === "fixture.invalid") { entered(); await firstHeld; return Response.json({ models: rows(3) }); }
      return Response.json({ models: rows(3, "sibling-") });
    });
    const a = service.run(value.connection.id, runOptions);
    try {
      await firstStarted;
      expect(await service.run(sibling.id, runOptions)).toMatchObject({ published: 1, pending: 0 });
      expect(value.fetcher).toHaveBeenCalledTimes(2);
      expect(((await value.repository.getConnection(sibling.id))?.config.modelCatalogModels as ModelDescriptor[]).map(model => model.id))
        .toEqual(rows(3, "sibling-").map(model => model.id));
      // A has not returned a receipt; only B may have accepted its source so far.
      expect(Object.values((await value.state()).sources).filter(source => source.lastAcceptedSeq > 0)).toHaveLength(1);
    } finally { release(); }
    expect(await a).toMatchObject({ published: 1, pending: 0 });
    const state = await value.state();
    expect(Object.values(state.sources).filter(source => source.lastAcceptedSeq > 0)).toHaveLength(2);
    expect((await value.repository.getConnection(value.connection.id))?.config.modelCatalogModels).toHaveLength(3);
    expect((await value.repository.getConnection(sibling.id))?.config.modelCatalogModels).toHaveLength(3);
    service.close();
  });
});

