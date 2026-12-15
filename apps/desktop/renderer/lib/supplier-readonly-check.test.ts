import { describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import { checkSupplierReadOnly } from "./supplier-readonly-check";
import type { CatalogReadItemSpec } from "./catalog-read-contracts";

vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(),
  assertSafeProviderEndpoint: vi.fn(async () => undefined) }));

const checkedAt = "2026-10-22T11:00:00.000Z", before = "2026-10-21T11:00:00.000Z";
const supplier: SupplierRecord = { id: "account-a", supplierKey: "custom", name: "个人账号 A", siteUrl: "https://fixture.invalid",
  apiUrl: "https://fixture.invalid/v1", kind: "newapi", catalog: { groups: [] }, scanStatus: "unscanned", createdAt: before, updatedAt: before,
  state: { version: 1, revision: 1, visibility: "visible", sourceId: "source-a", fingerprint: "fixture", history: [] } };
const connection: ProviderConnectionRecord = { id: "key-a", name: "组 7", provider: "openai", encryptedSecret: "opaque-secret",
  config: { supplierId: supplier.id, supplierSourceId: "source-a", baseUrl: supplier.apiUrl, accountKeyGroupId: "7",
    modelScanCheckedAt: before, modelScanLastSuccessAt: before, modelScanComplete: true,
    modelCatalogModels: [{ id: "old", name: "Old", operations: ["image.generate"], outputKinds: ["image"] }] }, createdAt: before, updatedAt: before };
function repositoryFor(rows = [connection], record = supplier) {
  const snapshot = new MemoryRepository().exportSnapshot();
  snapshot.suppliers = [structuredClone(record)]; snapshot.connections = structuredClone(rows);
  return new MemoryRepository(snapshot);
}
function readersFor(ids: string[], source?: (spec: CatalogReadItemSpec) => Response,
  keyRows = ids.map(id => ({ id, output_modalities: ["image"] }))) {
  return vi.fn(async () => ({ apiKey: "fixture-secret-must-not-leak", fetchFor: (spec: CatalogReadItemSpec) => vi.fn<typeof fetch>(async (_input, init) => {
    expect(init?.method ?? "GET").toBe("GET");
    return spec.entryId === "key-models" ? Response.json({ data: keyRows }) : source?.(spec) ?? new Response(null, { status: 503 });
  }) }));
}

describe("explicit supplier read-only checks", () => {
  it("uses the current same-ID media baseline and leaves historical text plus its overlay untouched on a check", async () => {
    const archived = { id: "changed", name: "Text archive", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const current = { id: archived.id, name: "Current media", operations: ["image.generate"], outputKinds: ["image"], metadata: { outputKindsSource: "declared" } };
    const stored = { ...connection, config: { ...connection.config, modelScanStatus: "live", scannedModelIds: [archived.id],
      modelCatalogModels: [archived], modelScopeCurrentModels: [current] } } as ProviderConnectionRecord;
    const repository = repositoryFor([stored]), snapshot = JSON.stringify(repository.exportSnapshot());
    const report = await checkSupplierReadOnly(supplier.id, { repository, readers: readersFor(["other"]) });
    expect(report.connections[0]).toMatchObject({ addedModelIds: ["other"], missingModelIds: [archived.id] });
    expect(JSON.stringify(repository.exportSnapshot())).toBe(snapshot);
    const reopened = new MemoryRepository(repository.exportSnapshot());
    expect((await reopened.getConnection(stored.id))?.config).toMatchObject({ modelCatalogModels: [archived], modelScopeCurrentModels: [current] });
  });
  it("keeps raw Key receipt counts and storage unchanged when the product view contains only excluded text", async () => {
    const text = { id: "vision-reader", name: "Vision reader", inputKinds: ["image", "text"], outputKinds: ["text"], operations: [], metadata: { outputKindsSource: "declared" } };
    const stored = { ...connection, config: { ...connection.config, modelCatalogModels: [text], scannedModelIds: [text.id] } } as ProviderConnectionRecord;
    const repository = repositoryFor([stored]), original = JSON.stringify(repository.exportSnapshot());
    const readers = vi.fn(async () => ({ apiKey: "fixture", fetchFor: (spec: CatalogReadItemSpec) => async () => spec.entryId === "key-models"
      ? Response.json({ data: [{ id: text.id, input_modalities: ["image", "text"], output_modalities: ["text"] }] }) : new Response(null, { status: 503 }) }));
    const report = await checkSupplierReadOnly(supplier.id, { repository, readers });
    expect(report.connections[0]).toMatchObject({ currentModelCount: 0, rawModelCount: 1, hiddenModelCount: 1, excludedTextModelCount: 1,
      addedModelIds: [], missingModelIds: [], firstDiscoveredModelIds: [] });
    expect(report.sources.find(source => source.entryId === "key-models")?.modelCount).toBe(1);
    expect(JSON.stringify(repository.exportSnapshot())).toBe(original);
    const reopened = new MemoryRepository(repository.exportSnapshot());
    expect(JSON.stringify((await reopened.getConnection(stored.id))?.config.modelCatalogModels)).toBe(JSON.stringify([text]));
    const empty = await checkSupplierReadOnly(supplier.id, { repository, readers: readersFor([]) });
    expect(empty.connections[0]).toMatchObject({ currentModelCount: 0, rawModelCount: 0, hiddenModelCount: 0, excludedTextModelCount: 0, missingModelIds: [] });
  });

  it("does not reintroduce excluded old text through bare scanned IDs or report scope narrowing as removal", async () => {
    const stored = { ...connection, config: { ...connection.config, scannedModelIds: ["vision-reader", "picture"], modelCatalogModels: [
      { id: "vision-reader", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } },
      { id: "picture", operations: ["image.generate"], outputKinds: ["image"] },
    ] } } as ProviderConnectionRecord;
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([stored]), readers: readersFor(["picture"]) });
    expect(report.connections[0]).toMatchObject({ currentModelCount: 1, addedModelIds: [], missingModelIds: [] });
    const sparse = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([stored]),
      readers: readersFor([], undefined, [{ id: "vision-reader", output_modalities: [] }, { id: "picture", output_modalities: ["image"] }]) });
    expect(sparse.connections[0]).toMatchObject({ currentModelCount: 1, rawModelCount: 2, hiddenModelCount: 1,
      excludedTextModelCount: 0, addedModelIds: [], missingModelIds: [] });
  });

  it("counts hidden unknown separately from text and never reports its disappearance or rewrites raw history", async () => {
    const hidden = { id: "opaque-record", name: "Opaque", operations: [], metadata: { priceLabel: "old quote", ordered: { z: 1, a: 2 } } };
    const media = { id: "opaque-visual", name: "Visual", operations: [], outputKinds: ["video"], metadata: { outputKindsSource: "inferred", canvasRunnable: false } };
    const stored = { ...connection, config: { ...connection.config, modelCatalogModels: [hidden, { ...hidden, id: "hidden-omitted" }, media],
      scannedModelIds: [hidden.id, "hidden-omitted", media.id] } } as ProviderConnectionRecord;
    const repository = repositoryFor([stored]), snapshot = JSON.stringify(repository.exportSnapshot());
    const report = await checkSupplierReadOnly(supplier.id, { repository,
      readers: readersFor([], undefined, [{ id: hidden.id, output_modalities: [] }, { id: media.id, output_modalities: ["video"] }]) });
    expect(report.connections[0]).toMatchObject({ currentModelCount: 1, rawModelCount: 2, hiddenModelCount: 1, excludedTextModelCount: 0,
      addedModelIds: [], missingModelIds: [], firstDiscoveredModelIds: [] });
    expect(report.sources.find(row => row.entryId === "key-models")?.modelCount).toBe(2);
    expect(JSON.stringify(repository.exportSnapshot())).toBe(snapshot);
    expect(new MemoryRepository(repository.exportSnapshot()).exportSnapshot()).toEqual(repository.exportSnapshot());
  });

  it("does not list text-only plaza group renames or prices as current media differences", async () => {
    const saved: SupplierRecord = { ...supplier, kind: "sub2api", scanStatus: "live", scannedAt: before, scanComplete: true, catalog: { groups: [{
      id: "text-group", supplierGroupId: "7", label: "旧组名", source: "catalog", models: [{ id: "vision-reader", capability: "chat", name: "Reader",
        outputKinds: ["text"], metadata: { outputKindsSource: "declared" }, priceLabel: "旧文本价格" }],
    }] } };
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([connection], saved), readers: readersFor([], spec =>
      spec.entryId === "supplier:plaza:anonymous" ? Response.json({ data: { groups: [{ id: 7, name: "新组名", models: [{
        name: "vision-reader", capability: "chat", output_modalities: ["text"], pricing: { billing_mode: "per_request", per_request_price: 2 },
      }] }] } }) : new Response(null, { status: 503 })) });
    expect(report.catalogChanges).toEqual([]);
  });
  it("compares media-signal unknown plaza prices but suppresses hidden unknown price and group changes without saving either", async () => {
    const hidden = { id: "opaque-record", name: "Opaque", capability: "other" as const, priceLabel: "old hidden quote" };
    const visible = { id: "opaque-visual", name: "Visual", capability: "video" as const, priceLabel: "old visible quote" };
    const saved: SupplierRecord = { ...supplier, kind: "sub2api", scanStatus: "live", scannedAt: before, scanComplete: true, catalog: { groups: [
      { id: "mixed", supplierGroupId: "7", label: "Mixed", source: "catalog", models: [hidden, visible] },
      { id: "hidden", supplierGroupId: "8", label: "Old hidden group", source: "catalog", models: [hidden] },
    ] } };
    const repository = repositoryFor([connection], saved), snapshot = JSON.stringify(repository.exportSnapshot());
    const report = await checkSupplierReadOnly(supplier.id, { repository, readers: readersFor([], spec =>
      spec.entryId === "supplier:plaza:anonymous" ? Response.json({ data: { groups: [
        { id: 7, name: "Mixed", models: [
          { name: hidden.id, capability: "other", pricing: { billing_mode: "per_request", per_request_price: 9 } },
          { name: visible.id, capability: "video", pricing: { billing_mode: "per_request", per_request_price: 2 } },
        ] },
        { id: 8, name: "New hidden group", models: [{ name: hidden.id, capability: "other" }] },
        { id: 9, name: "New invisible group", models: [{ name: "new-opaque", capability: "other" }] },
      ] } }) : new Response(null, { status: 503 })) });
    expect(report.catalogChanges.filter(change => change.kind === "price")).toEqual([
      expect.objectContaining({ modelId: visible.id, before: "old visible quote", after: "2/请求（币种未注明）" }),
    ]);
    expect(report.catalogChanges.some(change => change.modelId === hidden.id || ["site-id:8", "site-id:9"].includes(change.groupIdentity))).toBe(false);
    expect(JSON.stringify(repository.exportSnapshot())).toBe(snapshot);
    expect((await new MemoryRepository(repository.exportSnapshot()).getSupplier(saved.id))?.catalog).toEqual(saved.catalog);
  });
  it("compares exact Key membership without saving application data, observations or caches", async () => {
    const repository = repositoryFor(), snapshot = repository.exportSnapshot();
    const saves = [vi.spyOn(repository, "saveConnection"), vi.spyOn(repository, "saveSupplier"),
      vi.spyOn(repository, "setApplicationSetting"), vi.spyOn(repository, "commitCatalogObservation")];
    const report = await checkSupplierReadOnly(supplier.id, { repository, readers: readersFor(["new"]), now: () => checkedAt });
    expect(report).toMatchObject({ supplierId: supplier.id, readOnly: true, status: "partial", connections: [{
      connectionId: "key-a", groupIdentity: "site-id:7", hasBaseline: true, membershipComplete: true,
      currentModelCount: 1, addedModelIds: ["new"], missingModelIds: ["old"], firstDiscoveredModelIds: [],
    }] });
    expect(report.sources.some(source => source.status === "failed")).toBe(true);
    expect(report.limitations.join(" ")).toContain("不代表已完整阅读");
    expect(JSON.stringify(report)).not.toMatch(/fixture-secret-must-not-leak|opaque-secret|credentialEpoch|encryptedSecret/);
    expect(repository.exportSnapshot()).toEqual(snapshot);
    for (const save of saves) expect(save).not.toHaveBeenCalled();
  });

  it("separates first discovery from additions when no complete saved baseline exists", async () => {
    const row = structuredClone(connection); delete row.config.modelScanComplete;
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([row]), readers: readersFor(["new"]) });
    expect(report.connections[0]).toMatchObject({ hasBaseline: false, addedModelIds: [], missingModelIds: [], firstDiscoveredModelIds: ["new"] });
  });

  it("does not turn a successful empty directory into mass deletions", async () => {
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor(), readers: readersFor([]) });
    expect(report.connections[0]).toMatchObject({ membershipComplete: true, currentModelCount: 0, missingModelIds: [] });
  });

  it("keeps partial and failed Key reads from proving removals", async () => {
    const readers = vi.fn(async () => ({ apiKey: "fixture", fetchFor: (spec: CatalogReadItemSpec) => async () => spec.entryId === "key-models"
      ? Response.json({ data: [{ id: "new" }], has_more: true }) : new Response(null, { status: 503 }) }));
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor(), readers });
    expect(report.connections[0]).toMatchObject({ membershipComplete: false, missingModelIds: [] });
  });

  it("never borrows same-domain Keys from another account, stale source, archive or unbound legacy connection", async () => {
    const other = { ...connection, id: "other", config: { ...connection.config, supplierId: "account-b" } };
    const stale = { ...connection, id: "stale", config: { ...connection.config, supplierSourceId: "source-old" } };
    const archived = { ...connection, id: "archived", config: { ...connection.config, supplierArchived: true } };
    const unbound = { ...connection, id: "unbound", config: { baseUrl: supplier.apiUrl } };
    const oldAddress = { ...connection, id: "legacy-old-address", config: { supplierId: supplier.id, baseUrl: "https://previous.invalid/v1" } };
    const readers = readersFor(["new"]);
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([connection, other, stale, archived, unbound, oldAddress]), readers });
    expect(report.connections.map(row => row.connectionId)).toEqual(["key-a"]);
    expect(readers).toHaveBeenCalledTimes(1);
  });

  it("rejects late results if a personal account, Key or saved baseline changed during the check", async () => {
    const repository = repositoryFor(), original = repository.getSupplier.bind(repository);
    let calls = 0;
    vi.spyOn(repository, "getSupplier").mockImplementation(async id => {
      const value = await original(id); return ++calls === 1 ? value : { ...value!, name: "changed while reading" };
    });
    await expect(checkSupplierReadOnly(supplier.id, { repository, readers: readersFor(["new"]) })).rejects.toMatchObject({ status: 409 });
  });

  it("reads a directory-only account without creating any Key or connection", async () => {
    const repository = repositoryFor([]), snapshot = repository.exportSnapshot();
    const report = await checkSupplierReadOnly(supplier.id, { repository, readers: async () => ({ apiKey: "", fetchFor: spec =>
      spec.authScope.kind === "connection-key" ? undefined : async () => Response.json({ success: true, data: [] }) }) });
    expect(report.connections).toEqual([]);
    expect(report.limitations.join(" ")).toContain("不按同域名借用");
    expect(repository.exportSnapshot()).toEqual(snapshot);
  });

  it("compares an official group rename and price only against its stable identity", async () => {
    const saved: SupplierRecord = { ...supplier, kind: "sub2api", scanStatus: "live", scannedAt: before, scanComplete: true, catalog: { groups: [{
      id: "old-name", supplierGroupId: "7", label: "旧名称", source: "catalog", models: [{ id: "image", capability: "image", name: "image", priceLabel: "旧价格" }],
    }] } };
    const readers = readersFor(["image"], spec => spec.entryId === "supplier:plaza:anonymous" ? Response.json({ data: { groups: [
      { id: 7, name: "新名称", models: [{ name: "image", capability: "image", pricing: { billing_mode: "per_request", per_request_price: 2 } }] },
    ] } }) : new Response(null, { status: 503 }));
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([connection], saved), readers });
    expect(report.catalogChanges).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "group-renamed", groupIdentity: "site-id:7", before: "旧名称", after: "新名称" }),
      expect.objectContaining({ kind: "price", modelId: "image", before: "旧价格", after: "2/请求（币种未注明）" }),
    ]));
    const ambiguous = { ...saved, catalog: { groups: [...saved.catalog.groups, { ...saved.catalog.groups[0]!, id: "duplicate" }] } };
    const unknown = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([connection], ambiguous), readers });
    expect(unknown.catalogChanges.some(change => ["group-renamed", "price"].includes(change.kind))).toBe(false);
    const incomplete = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor([connection], { ...saved, scanComplete: false }), readers });
    expect(incomplete.catalogChanges.some(change => ["group-added", "model-added", "group-renamed", "price"].includes(change.kind))).toBe(false);
    expect(incomplete.catalogChanges.some(change => change.kind === "model-discovered")).toBe(true);
  });

  it("scrubs credentials even if a provider reflects the exact Key as a model ID", async () => {
    const report = await checkSupplierReadOnly(supplier.id, { repository: repositoryFor(), readers: readersFor(["fixture-secret-must-not-leak"]) });
    expect(JSON.stringify(report)).not.toContain("fixture-secret-must-not-leak");
  });
});
