import { mkdtemp, mkdir, readFile, rename, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "../src/memory.js";
import { FileRepository } from "../src/file.js";
import { CATALOG_PIPELINE_MAX_BYTES, catalogObservationIdentity, catalogObservationGroupIdentity, catalogPipelineSettingKey, type CatalogObservationCommit, type CatalogObservationReservation, type CatalogPipelineUpdate } from "../src/catalog-observation.js";
import type { ProviderConnectionRecord, SupplierRecord } from "../src/types.js";

const temporaryRoot = fileURLToPath(new URL("../../../.codex-temp/catalog-observation-tests/", import.meta.url));
const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    if (!resolve(directory).startsWith(resolve(temporaryRoot) + sep)) throw new Error("Unexpected test directory");
    await rm(directory, { recursive: true, force: true });
  }
});

describe.each(["memory", "file"] as const)("catalog queue-only atomic state: %s", backend => {
  async function fixture() {
    const path = backend === "file" ? await testPath() : undefined;
    const repository = path ? new FileRepository(path) : new MemoryRepository();
    return { repository, path, ...await seed(repository) };
  }
  function update(supplier: SupplierRecord, connections: ProviderConnectionRecord[], state: CatalogPipelineUpdate["state"],
    extra: Partial<CatalogPipelineUpdate> = {}): CatalogPipelineUpdate {
    return { identity: catalogObservationIdentity(supplier, connections), expectedMode: "daily", state, ...extra };
  }
  it("can initialize a queue without reserving or accepting an observation", async () => {
    const { repository, path, supplier, connections } = await fixture(), before = repository.exportSnapshot();
    const state = await repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", value: { status: "deferred", nextEligibleAt: "2001-01-02T00:00:00Z" } }],
      { initialEntries: { migration: { paused: true, nextEligibleAt: "2001-01-03T00:00:00Z" } } }));
    expect(state).toMatchObject({ schemaVersion: 1, nextDispatchSeq: 1, sources: {}, entries: {
      queue: { status: "deferred" }, migration: { paused: true } } });
    expect(repository.exportSnapshot().connections).toEqual(before.connections);
    expect(repository.exportSnapshot().suppliers).toEqual(before.suppliers);
    if (repository instanceof FileRepository && path) {
      await repository.flush();
      expect(await new FileRepository(path)
        .getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toEqual(state);
    }
  });
  it("reads a detached catalog header and only selected keys/prefixes", async () => {
    const { repository, supplier, connections } = await fixture();
    await repository.updateCatalogPipelineState(update(supplier, connections, [
      { key: "scheduler:v1", value: { status: "queued" } },
      { key: "fact:one", value: { models: ["fixture-model"] } },
      { key: "fact:two", value: { models: ["fixture-second"] } },
      { key: "unrelated", value: { payload: "x".repeat(10_000) } },
    ]));
    const selected = await repository.getCatalogPipelineState(supplier.id, ["scheduler:v1"], ["fact:"]);
    expect(Object.keys(selected!.entries).sort()).toEqual(["fact:one", "fact:two", "scheduler:v1"]);
    selected!.entries["fact:one"]!.models = ["caller-edited"];
    selected!.sources.bad = { lastDispatchedSeq: 1, lastAcceptedSeq: 1 };
    const empty = await repository.getCatalogPipelineState(supplier.id, []);
    expect(empty!.entries).toEqual({}); expect(empty!.sources.bad).toBeUndefined();
    const all = await repository.getCatalogPipelineState(supplier.id);
    expect(all!.entries["fact:one"]!.models).toEqual(["fixture-model"]); expect(all!.entries.unrelated).toBeDefined();
    expect((await repository.getCatalogPipelineState(supplier.id, undefined, ["fact:"]))!.entries).toEqual({
      "fact:one": { models: ["fixture-model"] }, "fact:two": { models: ["fixture-second"] } });
    expect(await repository.getCatalogPipelineState("missing")).toBeUndefined();
  });
  it("can return selected state after a queue update without truncating storage or the atomic commit", async () => {
    const { repository, supplier, connections } = await fixture();
    const header = await repository.updateCatalogPipelineState(update(supplier, connections, [
      { key: "large", value: { payload: "x".repeat(10_000) } }, { key: "queue", value: { status: "queued" } },
    ], { resultEntryKeys: [] }));
    expect(header.entries).toEqual({});
    const selected = await repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", expected: { status: "queued" }, value: { status: "running" } }], { resultEntryKeys: ["queue"] }));
    expect(selected.entries).toEqual({ queue: { status: "running" } });
    selected.entries.queue!.status = "caller-edit";
    const full = await repository.getCatalogPipelineState(supplier.id);
    expect(full!.entries).toMatchObject({ large: { payload: "x".repeat(10_000) }, queue: { status: "running" } });
    expect(full!.identityEpoch).toBe(header.identityEpoch);
    const token = await reserve(repository, supplier, connections[0]!);
    const committed = await repository.commitCatalogObservation({ reservation: token,
      state: [{ key: "fact:new", value: { complete: true } }], resultEntryPrefixes: ["fact:"] });
    expect(committed.entries).toEqual({ "fact:new": { complete: true } });
    const accepted = await repository.getCatalogPipelineState(supplier.id);
    expect(accepted!.sources[token.sourceKey]?.lastAcceptedSeq).toBe(token.dispatchSeq);
    expect(accepted!.entries).toMatchObject({ large: { payload: "x".repeat(10_000) }, queue: { status: "running" }, "fact:new": { complete: true } });
  });
  it("validates generic replacement objects again while caching only owned stored references", async () => {
    const { repository, supplier, connections } = await fixture();
    const state = await repository.updateCatalogPipelineState(update(supplier, connections, [{ key: "queue", value: { status: "queued" } }]));
    // A generic setting is cloned on write; it has not been blessed by a typed transaction.
    await repository.setApplicationSetting(catalogPipelineSettingKey(supplier.id), state);
    const stringify = vi.spyOn(JSON, "stringify");
    try {
      await repository.getCatalogPipelineState(supplier.id, []);
      const once = stringify.mock.calls.filter(([value]) => value && typeof value === "object" &&
        (value as { supplierId?: unknown }).supplierId === supplier.id).length;
      await repository.getCatalogPipelineState(supplier.id, []);
      expect(stringify.mock.calls.filter(([value]) => value && typeof value === "object" &&
        (value as { supplierId?: unknown }).supplierId === supplier.id)).toHaveLength(once);
      expect(once).toBe(1);
    } finally { stringify.mockRestore(); }
    await repository.setApplicationSetting(catalogPipelineSettingKey(supplier.id), { ...state, schemaVersion: 999 });
    await expect(repository.getCatalogPipelineState(supplier.id, [])).rejects.toThrow("格式无效");
  });
  it("queue and lease updates retain dispatch and accepted sequences exactly", async () => {
    const { repository, supplier, connections } = await fixture(), token = await reserve(repository, supplier, connections[0]!);
    const before = await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id)) as { sources: unknown; nextDispatchSeq: number };
    const first = await repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", value: { status: "queued", lease: "lease-1" } }], { expectedIdentityEpoch: token.identityEpoch }));
    const second = await repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", expected: first.entries.queue, value: { status: "deferred", reason: "host-cooldown" } }],
      { expectedIdentityEpoch: token.identityEpoch }));
    expect(second.identityEpoch).toBe(token.identityEpoch); expect(second.nextDispatchSeq).toBe(before.nextDispatchSeq);
    expect(second.sources).toEqual(before.sources); expect(second.sources[token.sourceKey]?.lastAcceptedSeq).toBe(0);
    await repository.commitCatalogObservation({ reservation: token, state: [{ key: "receipt", value: { complete: true } }] });
    const accepted = await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id)) as { sources: unknown };
    expect(accepted.sources).toMatchObject({ [token.sourceKey]: { lastAcceptedSeq: token.dispatchSeq } });
  });
  it("permits off-mode cancellation while off-mode dispatch remains forbidden", async () => {
    const { repository, supplier, connections } = await fixture(), token = await reserve(repository, supplier, connections[0]!);
    await repository.updateCatalogPipelineState(update(supplier, connections, [{ key: "queue", value: { status: "queued" } }]));
    await repository.setApplicationSetting("supplierCatalogCheckMode", "off");
    const before = repository.exportSnapshot(), state = await repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", expected: { status: "queued" }, value: { status: "superseded", reason: "disabled" } }],
      { expectedMode: "off", expectedIdentityEpoch: token.identityEpoch }));
    expect(state.nextDispatchSeq).toBe(2); expect(state.sources[token.sourceKey]?.lastAcceptedSeq).toBe(0);
    expect(repository.exportSnapshot().connections).toEqual(before.connections); expect(repository.exportSnapshot().suppliers).toEqual(before.suppliers);
    await expect(repository.reserveCatalogObservation({ identity: catalogObservationIdentity(supplier, connections), sourceKey: "off",
      observationCycleId: "day-off", expectedMode: "off" })).rejects.toThrow("设置已改变");
    await expect(repository.updateCatalogPipelineState(update(supplier, connections, []))).rejects.toThrow("设置已改变");
  });
  it("serializes unrelated entry patches against the latest queue", async () => {
    const { repository, supplier, connections } = await fixture(), token = await reserve(repository, supplier, connections[0]!);
    await Promise.all([repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue:a", value: { status: "queued" } }], { expectedIdentityEpoch: token.identityEpoch })),
    repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue:b", value: { status: "deferred" } }], { expectedIdentityEpoch: token.identityEpoch }))]);
    expect(await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toMatchObject({ nextDispatchSeq: 2,
      sources: { [token.sourceKey]: { lastDispatchedSeq: 1, lastAcceptedSeq: 0 } },
      entries: { "queue:a": { status: "queued" }, "queue:b": { status: "deferred" } } });
  });
  it("rejects same-entry contention atomically without accepting either read", async () => {
    const { repository, supplier, connections } = await fixture(), token = await reserve(repository, supplier, connections[0]!);
    await repository.updateCatalogPipelineState(update(supplier, connections, [{ key: "queue", value: { status: "queued" } }]));
    const results = await Promise.allSettled(["owner-a", "owner-b"].map(owner => repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", expected: { status: "queued" }, value: { status: "running", owner } }], { expectedIdentityEpoch: token.identityEpoch }))));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    const failed = results.find(result => result.status === "rejected") as PromiseRejectedResult;
    expect(String(failed.reason)).toContain("任务或计数已改变");
    expect(await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toMatchObject({ nextDispatchSeq: 2,
      sources: { [token.sourceKey]: { lastAcceptedSeq: 0 } }, entries: { queue: { status: "running" } } });
  });
  it("rejects a stale identity epoch and every patch in that transaction", async () => {
    const { repository, supplier, connections } = await fixture(); await reserve(repository, supplier, connections[0]!);
    const before = repository.exportSnapshot();
    await expect(repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "new-entry", value: { status: "queued" } }], { expectedIdentityEpoch: "old-epoch" }))).rejects.toThrow("身份代次已改变");
    expect(repository.exportSnapshot()).toEqual(before);
  });
  it("rolls back earlier queue patches when a later entry CAS fails", async () => {
    const { repository, supplier, connections } = await fixture(); await reserve(repository, supplier, connections[0]!);
    await repository.updateCatalogPipelineState(update(supplier, connections, [{ key: "queue", value: { status: "running", owner: "new-owner" } }]));
    const before = repository.exportSnapshot();
    await expect(repository.updateCatalogPipelineState(update(supplier, connections, [
      { key: "first-patch", value: { count: 9 } },
      { key: "queue", expected: { status: "queued" }, value: { status: "completed" } },
    ]))).rejects.toThrow("任务或计数已改变");
    expect(repository.exportSnapshot()).toEqual(before);
  });
  it("checks source/config identities before any queue changes", async () => {
    const { repository, supplier, connections } = await fixture(); await reserve(repository, supplier, connections[0]!);
    await repository.saveConnection({ ...connections[0]!, encryptedSecret: "changed-encrypted-fixture" });
    const before = repository.exportSnapshot();
    await expect(repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "queue", value: { status: "queued" } }]))).rejects.toThrow("Key 或分组身份已改变");
    expect(repository.exportSnapshot()).toEqual(before);
  });
  it("enforces namespace hard budget without leaking state or sequence changes", async () => {
    const { repository, supplier, connections } = await fixture(); await reserve(repository, supplier, connections[0]!);
    const before = repository.exportSnapshot();
    await expect(repository.updateCatalogPipelineState(update(supplier, connections,
      [{ key: "oversized", value: { diagnostic: "x".repeat(CATALOG_PIPELINE_MAX_BYTES) } }]))).rejects.toThrow("体积保护上限");
    expect(repository.exportSnapshot()).toEqual(before);
  });
});

describe("FileRepository queue-only durability barrier", () => {
  it.each(["create", "update"])("rename failure rolls back queue-only transaction completely: %s", async phase => {
    const path = await testPath(); let fail = false;
    const repository = new FileRepository(path, async (from, to) => {
      if (fail) throw Object.assign(new Error("fixture-queue-rename-error"), { code: "EIO" });
      return rename(from, to);
    });
    const { supplier, connections } = await seed(repository);
    const token = phase === "update" ? await reserve(repository, supplier, connections[0]!) : undefined;
    const beforeDisk = await readFile(path, "utf8"), beforeMemory = repository.exportSnapshot(); fail = true;
    await expect(repository.updateCatalogPipelineState({ identity: catalogObservationIdentity(supplier, connections), expectedMode: "daily",
      ...(token ? { expectedIdentityEpoch: token.identityEpoch } : {}), state: [{ key: "queue", value: { status: "queued" } }] }))
      .rejects.toThrow("fixture-queue-rename-error");
    expect(await readFile(path, "utf8")).toBe(beforeDisk); expect(repository.exportSnapshot()).toEqual(beforeMemory);
  });
  it("holds foreground mutations behind one durable queue publication", async () => {
    const path = await testPath(); let hold = false, entered!: () => void, release!: () => void, renames = 0;
    const writing = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
    const repository = new FileRepository(path, async (from, to) => {
      renames++; if (hold) { entered(); await held; } return rename(from, to);
    });
    const { supplier, connections } = await seed(repository), token = await reserve(repository, supplier, connections[0]!);
    const connection = connections[0]!, before = repository.exportSnapshot(); hold = true; renames = 0;
    const queue = repository.updateCatalogPipelineState({ identity: catalogObservationIdentity(supplier, connections), expectedMode: "daily",
      expectedIdentityEpoch: token.identityEpoch, state: [{ key: "queue", value: { status: "running", owner: "fixture-owner" } }] });
    await writing;
    const foreground = repository.saveConnection({ ...connection, name: "Foreground queue barrier name" });
    expect(repository.exportSnapshot()).toEqual(before);
    release(); await Promise.all([queue, foreground]);
    expect(renames).toBe(2);
    const disk = new FileRepository(path);
    expect((await disk.getConnection(connection.id))?.name).toBe("Foreground queue barrier name");
    expect((await disk.getSupplier(supplier.id))?.catalog).toEqual(supplier.catalog);
    expect(await disk.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toMatchObject({ nextDispatchSeq: 2,
      sources: { [token.sourceKey]: { lastAcceptedSeq: 0 } }, entries: { queue: { status: "running", owner: "fixture-owner" } } });
  });
});
async function testPath() {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(join(temporaryRoot, "observation-"));
  directories.push(directory); return join(directory, "state.json");
}
async function seed(repository: MemoryRepository) {
  const supplier = await repository.saveSupplier({ id: "supplier", name: "Fixture supplier", supplierKey: "fixture",
    siteUrl: "https://fixture.invalid", apiUrl: "https://fixture.invalid/v1", kind: "newapi", scanStatus: "live", scanComplete: true,
    state: { version: 1, revision: 2, visibility: "visible", sourceId: "source-a", fingerprint: "same-source", history: [] },
    catalog: { groups: ["a", "b"].map(id => ({ id: `local-${id}`, supplierGroupId: `official-${id}`, label: id,
      models: [{ id: `model-${id}`, capability: "image" as const, priceLabel: "¥0.10/张" }] })) } });
  const connections = await Promise.all(["a", "b"].map(id => repository.saveConnection({ id: `connection-${id}`, name: `Key ${id}`,
    provider: "openai", encryptedSecret: `encrypted-fixture-${id}`, config: { supplierId: supplier.id, supplierSourceId: "source-a",
      accountKeyGroupId: `official-${id}`, baseUrl: supplier.apiUrl, defaultModel: `model-${id}`, modelCatalogModels: [{ id: `model-${id}`, price: "old" }],
      connector: { endpoint: "/images/generations", models: [{ id: `model-${id}` }] } } })));
  return { supplier, connections };
}
async function reserve(repository: MemoryRepository, supplier: SupplierRecord, connection: ProviderConnectionRecord, sourceKey = connection.id) {
  return repository.reserveCatalogObservation({ identity: catalogObservationIdentity(supplier, [connection]), sourceKey,
    observationCycleId: "day-1", expectedMode: "daily", initialEntries: { migration: { nextEligibleAt: "2026-10-18T00:00:00Z", paused: true } } });
}
function change(token: CatalogObservationReservation, connection: ProviderConnectionRecord): CatalogObservationCommit {
  return { reservation: token, groups: [{ kind: "fields", groupId: `site-id:${connection.config.accountKeyGroupId}`,
    fields: { expected: { models: [{ id: String(connection.config.defaultModel), capability: "image", priceLabel: "¥0.10/张" }] },
      set: { models: [{ id: String(connection.config.defaultModel), capability: "image", priceLabel: "¥0.20/张" }] } } }],
    connections: [{ connectionId: connection.id, fields: { expected: { modelCatalogModels: connection.config.modelCatalogModels }, set: { modelCatalogModels: [{ id: connection.config.defaultModel, price: "new" }] } } }],
    state: [{ key: `job:${token.sourceKey}`, value: { status: "completed", count: 1 } }] };
}
describe("catalog observation atomic storage", () => {
  it.each(["memory", "file"] as const)("registers the server-owned current-fact field without granting other field ownership in %s", async backend => {
    const file = backend === "file" ? await testPath() : undefined, repository = file ? new FileRepository(file) : new MemoryRepository();
    const { supplier, connections } = await seed(repository), connection = connections[0]!;
    const historical = structuredClone(connection.config.modelCatalogModels);
    const current = [{ id: "model-a", operations: ["image.generate"], outputKinds: ["image"], metadata: { priceLabel: "current exact price" } }];
    const token = await reserve(repository, supplier, connection);
    await repository.commitCatalogObservation({ reservation: token, connections: [{ connectionId: connection.id, fields: {
      expected: {}, set: { modelScopeCurrentModels: current },
    } }], state: [{ key: "current-fact-accepted", value: { accepted: true } }] });
    const saved = (await repository.getConnection(connection.id))!;
    expect(saved.config.modelScopeCurrentModels).toEqual(current);
    expect(saved.config.modelCatalogModels).toEqual(historical);
    expect(saved.config.defaultModel).toBe(connection.config.defaultModel);
    expect(catalogObservationIdentity(supplier, [saved])).toEqual(catalogObservationIdentity(supplier, [connection]));
    if (file) expect((await new FileRepository(file).getConnection(connection.id))?.config.modelScopeCurrentModels).toEqual(current);

    const later = await reserve(repository, supplier, saved), before = repository.exportSnapshot();
    await expect(repository.commitCatalogObservation({ reservation: later, connections: [{ connectionId: saved.id, fields: {
      expected: { modelScopeCurrentModels: current }, set: { modelScopeCurrentModels: [], arbitraryBrowserField: true } as never,
    } }], state: [{ key: "must-not-publish", value: { accepted: true } }] })).rejects.toThrow("非所有权字段");
    expect(repository.exportSnapshot()).toEqual(before);
    await repository.saveConnection({ ...saved, config: { ...saved.config, modelScopeCurrentModels: [] } });
    const beforeConflict = repository.exportSnapshot();
    await expect(repository.commitCatalogObservation({ reservation: later, connections: [{ connectionId: saved.id, fields: {
      expected: { modelScopeCurrentModels: current }, set: { modelScopeCurrentModels: [{ id: "stale-current" }] },
    } }] })).rejects.toThrow("目标字段已改变");
    expect(repository.exportSnapshot()).toEqual(beforeConflict);
  });
  it.each(["memory", "file"] as const)("updates only the unique nonmissing stable-ID alias and preserves history in %s", async backend => {
    const file = backend === "file" ? await testPath() : undefined, repository = file ? new FileRepository(file) : new MemoryRepository();
    const { supplier, connections } = await seed(repository), connection = connections[0]!;
    const original = supplier.catalog.groups[0]!;
    const historical = { ...original, id: "old-alias", label: "Historical alias", status: "missing" as const,
      models: [{ id: "historical-only", capability: "image" as const, priceLabel: "Historical price" }], details: { source: "model-plaza" as const, stale: true } };
    const current = { ...original, id: "current-alias", status: "available" as const };
    const updated = await repository.saveSupplier({ ...supplier, catalog: { groups: [historical, current, ...supplier.catalog.groups.slice(1)] } });
    const token = await reserve(repository, updated, connection);await repository.commitCatalogObservation(change(token, connection));
    const after = (await repository.getSupplier(supplier.id))!;
    expect(after.catalog.groups[0]).toEqual(historical);
    expect(after.catalog.groups[1]).toMatchObject({ id: current.id, supplierGroupId: original.supplierGroupId, status: "available", models: [{ id: "model-a", priceLabel: "¥0.20/张" }] });
    expect((await repository.getConnection(connection.id))!.encryptedSecret).toBe(connection.encryptedSecret);
    expect((await repository.getConnection(connection.id))!.config.defaultModel).toBe(connection.config.defaultModel);
    if (file) expect((await new FileRepository(file).getSupplier(supplier.id))!.catalog).toEqual(after.catalog);
    const latest = (await repository.getConnection(connection.id))!, nextToken = await reserve(repository, after, latest);
    const expected = after.catalog.groups[1]!.models;
    await repository.saveSupplier({ ...after, catalog: { groups: after.catalog.groups.map(group => group.id === current.id
      ? { ...group, models: [{ id: "foreground-edit", capability: "image" as const }] } : group) } });
    const beforeConflict = repository.exportSnapshot();
    await expect(repository.commitCatalogObservation({ reservation: nextToken, groups: [{ kind: "fields", groupId: `site-id:${original.supplierGroupId}`,
      fields: { expected: { models: expected }, set: { models: [{ id: "stale-new-price", capability: "image" }] } } }],
      state: [{ key: "must-not-publish", value: { status: "completed" } }] })).rejects.toThrow("目标字段已改变");
    expect(repository.exportSnapshot()).toEqual(beforeConflict);
  });
  it.each(["available", "missing"] as const)("keeps two %s stable-ID aliases ambiguous and commits nothing", async status => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository);
    const duplicate = await repository.saveSupplier({ ...supplier, catalog: { groups: [
      { ...supplier.catalog.groups[0]!, status }, { ...supplier.catalog.groups[0]!, id: "other-alias", status },
    ] } });
    const token = await reserve(repository, duplicate, connections[0]!), before = repository.exportSnapshot();
    await expect(repository.commitCatalogObservation(change(token, connections[0]!))).rejects.toThrow("分组身份不唯一");
    expect(repository.exportSnapshot()).toEqual(before);
  });
  it("accepts disjoint groups/sources against latest records without whole-supplier CAS", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository);
    const a = await reserve(repository, supplier, connections[0]!), b = await reserve(repository, supplier, connections[1]!);
    await repository.saveSupplier({ ...supplier, name: "Foreground name", state: { ...supplier.state!, revision: 90 } });
    await repository.saveConnection({ ...connections[1]!, name: "Foreground sibling name" });
    await Promise.all([repository.commitCatalogObservation(change(a, connections[0]!)), repository.commitCatalogObservation(change(b, connections[1]!))]);
    const current = await repository.getSupplier(supplier.id);
    expect(current?.name).toBe("Foreground name"); expect(current?.state?.revision).toBe(90);
    expect(current?.catalog.groups.map(group => group.models[0]?.priceLabel)).toEqual(["¥0.20/张", "¥0.20/张"]);
    expect((await repository.getConnection(connections[1]!.id))?.name).toBe("Foreground sibling name");
    const state = await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id));
    expect(state).toMatchObject({ schemaVersion: 1, nextDispatchSeq: 3, entries: { migration: { paused: true }, "job:connection-a": { count: 1 }, "job:connection-b": { count: 1 } } });
  });
  it("rejects same-field changes and the matching state patch together", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const token = await reserve(repository, supplier, connection);
    await repository.saveConnection({ ...connection, config: { ...connection.config, modelCatalogModels: [{ id: "manual-newer" }] } });
    await expect(repository.commitCatalogObservation(change(token, connection))).rejects.toThrow("目标字段已改变");
    expect((await repository.getSupplier(supplier.id))?.catalog).toEqual(supplier.catalog);
    expect(await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).not.toHaveProperty("entries.job:connection-a");
  });
  it.each(["site", "secret", "group", "source", "archive", "login", "mode", "manual-supplier", "manual-key", "manual-time"])("rejects identity/config changes: %s", async kind => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const token = await reserve(repository, supplier, connection);
    if (kind === "site") await repository.saveSupplier({ ...supplier, apiUrl: "https://different.invalid/v1" });
    if (kind === "secret") await repository.saveConnection({ ...connection, encryptedSecret: "new-encrypted-fixture" });
    if (kind === "group") await repository.saveConnection({ ...connection, config: { ...connection.config, accountKeyGroupId: "different" } });
    if (kind === "source") await repository.saveSupplier({ ...supplier, state: { ...supplier.state!, sourceId: "source-b" } });
    if (kind === "archive") await repository.saveSupplier({ ...supplier, state: { ...supplier.state!, visibility: "deleted" } });
    if (kind === "login") await repository.saveSupplier({ ...supplier, state: { ...supplier.state!, siteLogin: { authMode: "password", username: "fixture", encryptedPassword: "opaque" , siteUrl: supplier.siteUrl } } });
    if (kind === "mode") await repository.setApplicationSetting("supplierCatalogCheckMode", "off");
    if (kind === "manual-supplier") await repository.saveSupplier({ ...supplier, state: { ...supplier.state!, scanId: "manual-newer" } });
    if (kind === "manual-key") await repository.saveConnection({ ...connection, config: { ...connection.config, modelScanRequestId: "manual-newer" } });
    if (kind === "manual-time") await repository.saveConnection({ ...connection, config: { ...connection.config, modelScanCheckedAt: "2026-10-18T00:00:00Z" } });
    await expect(repository.commitCatalogObservation(change(token, connection))).rejects.toThrow();
    expect((await repository.getSupplier(supplier.id))?.catalog).toEqual(supplier.catalog);
  });
  it("disabled checks cannot reserve and leave no namespace", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository);
    await repository.setApplicationSetting("supplierCatalogCheckMode", "off");
    await expect(reserve(repository, supplier, connections[0]!)).rejects.toThrow("设置已改变");
    expect(await repository.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toBeUndefined();
  });
  it("later dispatch or accepted result supersedes old seq and duplicate application", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const old = await reserve(repository, supplier, connection), newer = await reserve(repository, supplier, connection);
    expect(newer.dispatchSeq).toBe(old.dispatchSeq + 1);
    await expect(repository.commitCatalogObservation(change(old, connection))).rejects.toThrow("更新的请求替代");
    await repository.commitCatalogObservation(change(newer, connection));
    await expect(repository.commitCatalogObservation(change(newer, connection))).rejects.toThrow("更新的请求替代");
  });
  it("explicit identity invalidation rejects previous receipts without resetting monotonic seq", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository);
    const old = await reserve(repository, supplier, connections[0]!);
    const manual = await repository.reserveCatalogObservation({ identity: catalogObservationIdentity(supplier, connections), sourceKey: "manual-refresh",
      observationCycleId: "manual-1", expectedMode: "daily", invalidatePrevious: true });
    expect(manual.dispatchSeq).toBe(2); expect(manual.identityEpoch).not.toBe(old.identityEpoch);
    await expect(repository.commitCatalogObservation(change(old, connections[0]!))).rejects.toThrow("更新的请求替代");
  });
  it("entry CAS conflicts cannot publish catalogs or accepted source seq", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const token = await reserve(repository, supplier, connection);
    const input = change(token, connection); input.state![0]!.expected = { status: "not-current" };
    const before = repository.exportSnapshot();
    await expect(repository.commitCatalogObservation(input)).rejects.toThrow("任务或计数已改变");
    expect(repository.exportSnapshot()).toEqual(before);
  });
  it("limits patches to known owned fields and retains ledger evidence", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const token = await reserve(repository, supplier, connection), input = change(token, connection);
    input.connections![0]!.fields!.set = { defaultModel: "forbidden" } as never;
    await expect(repository.commitCatalogObservation(input)).rejects.toThrow("非所有权字段");
    const unknown = { ...input, connections: [{ connectionId: "unguarded" }] };
    await expect(repository.commitCatalogObservation(unknown)).rejects.toThrow();
  });
  it("patches nested model lists without replacing caller's endpoints or user values", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const token = await reserve(repository, supplier, connection);
    await repository.commitCatalogObservation({ reservation: token, connections: [{ connectionId: connection.id,
      connectorModels: { expected: (connection.config.connector as { models: unknown }).models, value: [{ id: "new-model" }] } }] });
    const row = await repository.getConnection(connection.id);
    expect(row?.config.connector).toEqual({ endpoint: "/images/generations", models: [{ id: "new-model" }] });
    expect(row?.config.defaultModel).toBe("model-a");
  });
  it("projects the actual inventory status fields and preserves independent measured evidence", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), original = connections[0]!;
    const connection = await repository.saveConnection({ ...original, config: { ...original.config,
      measuredPriceEvidence: { requestId: "fixture-measured-record", amount: 0.31 }, ledger: { observedAt: "old-measurement" } } });
    const token = await reserve(repository, supplier, connection);
    const checkedAt = "2026-10-17T03:00:00Z";
    await repository.commitCatalogObservation({ reservation: token, connections: [{ connectionId: connection.id, fields: {
      expected: {}, set: { modelScanCheckedAt: checkedAt, modelScanLastSuccessAt: checkedAt,
        modelScanAttemptStatus: "live", modelScanGroups: ["official-a"], modelScanHttpStatus: null, modelScanUpstreamErrorCode: null },
    } }] });
    const current = (await repository.getConnection(connection.id))!;
    expect(current.config).toMatchObject({ modelScanCheckedAt: checkedAt, modelScanLastSuccessAt: checkedAt,
      modelScanAttemptStatus: "live", modelScanGroups: ["official-a"], modelScanHttpStatus: null, modelScanUpstreamErrorCode: null,
      measuredPriceEvidence: connection.config.measuredPriceEvidence, ledger: connection.config.ledger });
    const forbidden = await reserve(repository, supplier, current);
    await expect(repository.commitCatalogObservation({ reservation: forbidden, connections: [{ connectionId: connection.id,
      fields: { expected: {}, set: { modelScannedAt: checkedAt } as never } }] })).rejects.toThrow("非所有权字段");
  });
  it("keeps name/official group namespaces distinct and never deletes measured evidence", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository), connection = connections[0]!;
    const ledger = { amount: 0.31, currency: "CNY", unit: "image" as const, checkedAt: "2026-10-10T00:00:00Z", observedAt: "2026-10-10T00:00:00Z",
      sourceUrl: "https://fixture.invalid/ledger", supplierGroupId: "official-a", modelId: "model-a", resolution: "4K", parameters: { n: 1, resolution: "4K" }, sample: true as const, billingMode: "observed" };
    const updated = await repository.saveSupplier({ ...supplier, catalog: { groups: [
      { ...supplier.catalog.groups[0]!, details: { source: "model-plaza", referencePrice: "old reference", ledgerPrices: [ledger] } },
      ...supplier.catalog.groups.slice(1), { id: "official-a", label: "Numeric-looking local name", models: [] },
    ] } });
    const token = await reserve(repository, updated, connection);
    await repository.commitCatalogObservation({ reservation: token, groups: [
      { kind: "fields", groupId: catalogObservationGroupIdentity(updated.catalog.groups[0]!), details: { expected: { referencePrice: "old reference" }, set: { referencePrice: undefined } } },
      { kind: "fields", groupId: "name:official-a", fields: { expected: { label: "Numeric-looking local name" }, set: { label: "Local name survives independently" } } },
    ] });
    const current = (await repository.getSupplier(supplier.id))!;
    expect(current.catalog.groups[0]?.details?.ledgerPrices).toEqual([ledger]);
    expect(current.catalog.groups[0]?.details).not.toHaveProperty("referencePrice");
    expect(current.catalog.groups[2]?.label).toBe("Local name survives independently");
    const deletion = await reserve(repository, current, connection);
    await expect(repository.commitCatalogObservation({ reservation: deletion, groups: [{ kind: "remove", groupId: "site-id:official-a", expected: current.catalog.groups[0]! }] })).rejects.toThrow("实测证据");
  });
  it("rejects duplicate stable group identities and invalid namespace schemas", async () => {
    const repository = new MemoryRepository(), { supplier, connections } = await seed(repository);
    const duplicate = await repository.saveSupplier({ ...supplier, catalog: { groups: [supplier.catalog.groups[0]!, { ...supplier.catalog.groups[0]!, id: "other-local-name" }] } });
    const token = await reserve(repository, duplicate, connections[0]!);
    await expect(repository.commitCatalogObservation(change(token, connections[0]!))).rejects.toThrow("分组身份不唯一");
    await repository.setApplicationSetting(catalogPipelineSettingKey(supplier.id), { schemaVersion: 999 });
    await expect(reserve(repository, duplicate, connections[0]!)).rejects.toThrow("状态格式无效");
  });
  it("serializes concurrent disjoint FileRepository observations without sibling conflicts", async () => {
    const path = await testPath(), repository = new FileRepository(path), { supplier, connections } = await seed(repository);
    const [a, b] = await Promise.all([reserve(repository, supplier, connections[0]!), reserve(repository, supplier, connections[1]!)]);
    expect([a.dispatchSeq, b.dispatchSeq].sort()).toEqual([1, 2]);
    await Promise.all([repository.commitCatalogObservation(change(a, connections[0]!)), repository.commitCatalogObservation(change(b, connections[1]!))]);
    const disk = new FileRepository(path);
    expect((await disk.getSupplier(supplier.id))?.catalog.groups.map(group => group.models[0]?.priceLabel)).toEqual(["¥0.20/张", "¥0.20/张"]);
    expect(await disk.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toMatchObject({ nextDispatchSeq: 3, entries: { "job:connection-a": { count: 1 }, "job:connection-b": { count: 1 } } });
  });
  it("a prepared sidecar and one main rename publish directory and queue/counter state together", async () => {
    const path = await testPath(); const writes: string[] = [];
    const repository = new FileRepository(path, async (from, to) => { writes.push(String(to)); return rename(from, to); });
    const { supplier, connections } = await seed(repository), token = await reserve(repository, supplier, connections[0]!); writes.length = 0;
    await repository.commitCatalogObservation(change(token, connections[0]!));
    expect(writes.filter(target => target === path)).toHaveLength(1);
    expect(writes.filter(target => target !== path)).toHaveLength(2);
    const disk = new FileRepository(path);
    expect((await disk.getSupplier(supplier.id))?.catalog.groups[0]?.models[0]?.priceLabel).toBe("¥0.20/张");
    expect(await disk.getApplicationSetting(catalogPipelineSettingKey(supplier.id))).toMatchObject({ entries: { "job:connection-a": { count: 1 } }, sources: { "connection-a": { lastAcceptedSeq: token.dispatchSeq } } });
  });
  it.each(["reserve", "publish"])("rename failure leaves both disk and memory unchanged: %s", async phase => {
    const path = await testPath(); let fail = false;
    const repository = new FileRepository(path, async (from, to) => { if (fail) throw Object.assign(new Error("fixture-rename-error"), { code: "EIO" }); return rename(from, to); });
    const { supplier, connections } = await seed(repository), token = await reserve(repository, supplier, connections[0]!);
    const beforeDisk = await readFile(path, "utf8"), beforeMemory = repository.exportSnapshot(); fail = true;
    await expect(phase === "publish" ? repository.commitCatalogObservation(change(token, connections[0]!)) : reserve(repository, supplier, connections[0]!)).rejects.toThrow("fixture-rename-error");
    expect(await readFile(path, "utf8")).toBe(beforeDisk); expect(repository.exportSnapshot()).toEqual(beforeMemory);
  });
  it("foreground saves wait behind publication and preserve their changes", async () => {
    const path = await testPath(); let hold = false, entered!: () => void, release!: () => void;
    const writing = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
    const repository = new FileRepository(path, async (from, to) => { if (hold) { entered(); await held; } return rename(from, to); });
    const { supplier, connections } = await seed(repository), connection = connections[0]!, token = await reserve(repository, supplier, connection); hold = true;
    const automatic = repository.commitCatalogObservation(change(token, connection)); await writing;
    const foreground = repository.saveConnection({ ...connection, name: "Foreground name survives" });
    expect((await repository.getSupplier(supplier.id))?.catalog).toEqual(supplier.catalog);
    release(); await Promise.all([automatic, foreground]);
    expect((await repository.getConnection(connection.id))?.name).toBe("Foreground name survives");
    expect((await new FileRepository(path).getConnection(connection.id))?.name).toBe("Foreground name survives");
    expect((await new FileRepository(path).getSupplier(supplier.id))?.catalog.groups[0]?.models[0]?.priceLabel).toBe("¥0.20/张");
  });
});
