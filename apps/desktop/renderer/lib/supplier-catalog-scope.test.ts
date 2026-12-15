import { describe, expect, it } from "vitest";
import type { ProviderConnectionRecord, SupplierCatalogModel, SupplierRecord } from "@super-canvas/db";
import { catalogChanges } from "./supplier-catalog-policy";
import { catalogScopeComparison } from "./catalog-scope-comparison";

const text = (id = "vision-reader") => ({ id, name: id, operations: [], inputKinds: ["text", "image"], outputKinds: ["text"],
  metadata: { outputKindsSource: "declared" }, pricing: { kind: "token", currency: "CNY", unitAmount: 1 } });
const media = (id = "chat-picture") => ({ id, name: id, operations: ["image.generate"], outputKinds: ["image", "text"],
  metadata: { outputKindsSource: "declared", protocol: "chat-completions" } });
const connection = (items: unknown[]): ProviderConnectionRecord => ({ id: "key", provider: "openai", name: "精确组", encryptedSecret: null,
  config: { baseUrl: "https://fixture.invalid/v1", supplierId: "supplier", accountKeyGroupId: "7", modelCatalogModels: items as never },
  createdAt: "before", updatedAt: "after" });
const supplier = (models: SupplierCatalogModel[]): SupplierRecord => ({ id: "supplier", name: "供应商", supplierKey: "fixture",
  kind: "newapi", siteUrl: "https://fixture.invalid", apiUrl: "https://fixture.invalid/v1", scanStatus: "live", createdAt: "before", updatedAt: "after",
  catalog: { groups: [{ id: "group", supplierGroupId: "7", label: "分组", source: "catalog", models }] } });

describe("product scope comparisons retain raw catalogs", () => {
  it("compares current same-ID media overlays without rewriting the historical text descriptor", () => {
    const archived = text("changed");
    const before = connection([archived]), after = connection([archived]);
    Object.assign(before.config, { modelScanStatus: "live", scannedModelIds: [archived.id], modelScopeCurrentModels: [media(archived.id)] });
    Object.assign(after.config, { modelScanStatus: "live", scannedModelIds: [archived.id], modelScopeCurrentModels: [{ ...media(archived.id),
      name: "New image capability", pricing: { kind: "per-image", currency: "CNY", unitAmount: 2 } }] });
    const snapshots = [JSON.stringify(before), JSON.stringify(after)];
    expect(catalogChanges(before, after)).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "price", modelId: archived.id }),
      expect.objectContaining({ kind: "model-changed", modelId: archived.id }),
    ]));
    expect(catalogChanges(connection([archived]), after)).toContainEqual(expect.objectContaining({ kind: "model-changed", modelId: archived.id }));
    expect([JSON.stringify(before), JSON.stringify(after)]).toEqual(snapshots);
    expect(after.config.modelCatalogModels).toEqual([archived]);
  });
  it("excludes text and signal-free unknown changes while retaining signalled media and the existing audio diff policy", () => {
    const signal = { id: "weak-media", operations: ["image.generate"], metadata: { operationsSource: "inferred" } };
    const before = connection([text(), media(), { id: "unknown", operations: [] }, signal, { id: "audio", outputKinds: ["audio"] }]);
    const after = connection([text("new-text"), media(), { id: "new-unknown", operations: [] }, { ...signal, id: "new-weak-media" }, { id: "new-audio", outputKinds: ["audio"] }]);
    const oldBytes = JSON.stringify(before), newBytes = JSON.stringify(after);
    const changes = catalogChanges(before, after);
    expect(changes.map(change => [change.kind, change.modelId])).toEqual([
      ["model-added", "new-weak-media"], ["model-added", "new-audio"], ["model-removed", "weak-media"], ["model-removed", "audio"],
    ]);
    expect(catalogChanges(connection([text()]), connection([{ ...text(), pricing: { ...text().pricing, unitAmount: 99 } }]))).toEqual([]);
    expect(JSON.stringify(before)).toBe(oldBytes); expect(JSON.stringify(after)).toBe(newBytes);
  });

  it.each(["old-only", "new-only", "both"])("never reports a hidden unknown as a supplier add/remove/price change (%s)", side => {
    const unknown = { id: "opaque-hidden", operations: [], metadata: { outputKindsSource: "inferred", priceLabel: "old quote" },
      pricing: { kind: "per-request", currency: "CNY", unitAmount: 1 } };
    const before = connection(side === "new-only" ? [] : [unknown]);
    const after = connection(side === "old-only" ? [] : [{ ...unknown, metadata: { ...unknown.metadata, priceLabel: "new quote" },
      pricing: { ...unknown.pricing, unitAmount: 99 } }]);
    Object.assign(before.config, { scannedModelIds: [unknown.id], modelScanStatus: "live" });
    Object.assign(after.config, { scannedModelIds: side === "old-only" ? [] : [unknown.id], modelScanStatus: "live" });
    const snapshots = [JSON.stringify(before), JSON.stringify(after)];
    expect(catalogChanges(before, after)).toEqual([]);
    expect([JSON.stringify(before), JSON.stringify(after)]).toEqual(snapshots);
  });
  it("does not call changed visibility a supplier add or removal while keeping actual media removal", () => {
    const hidden = { id: "same-id", operations: [], metadata: { priceLabel: "historical quote" } };
    const signalled = { ...hidden, operations: ["image.generate"], metadata: { ...hidden.metadata, operationsSource: "inferred" } };
    const revealed = catalogChanges(connection([hidden]), connection([signalled]));
    expect(revealed).toContainEqual(expect.objectContaining({ kind: "model-changed", modelId: hidden.id }));
    expect(revealed.some(change => change.kind === "model-added" || change.kind === "model-removed")).toBe(false);
    expect(catalogChanges(connection([signalled]), connection([hidden]))).toEqual([]);
    expect(catalogChanges(connection([signalled]), connection([])))
      .toContainEqual(expect.objectContaining({ kind: "model-removed", modelId: hidden.id }));
  });

  it("uses complete facts before ID-only fallback and does not call scope classification a supplier deletion", () => {
    const identity = (modelId: string) => ({ modelId, connectionId: "key", groupId: "7" });
    const old = [{ id: "vision-reader" }, text(), { id: "changed" }];
    const next = [{ id: "vision-reader" }, text("changed")];
    const compared = catalogScopeComparison(old, next, identity);
    expect([...compared.before.keys()]).toEqual([]);
    expect([...compared.after.keys()]).toEqual([]);
    expect(old).toHaveLength(3); expect(next).toHaveLength(2);
    expect(catalogChanges(connection([{ id: "changed", operations: [] }]), connection([text("changed")]))).toEqual([]);
  });

  it("retains conflicting declarations and real new image-output facts instead of borrowing an old text verdict", () => {
    const conflicting = { ...text(), operations: ["image.generate"], metadata: { ...text().metadata, operationsSource: "declared" } };
    expect(catalogChanges(connection([]), connection([conflicting]))).toContainEqual(expect.objectContaining({ kind: "model-added", modelId: conflicting.id }));
    expect(catalogChanges(connection([text()]), connection([media(text().id)]))).toContainEqual(expect.objectContaining({ kind: "model-changed", modelId: text().id }));
  });

  it("removes text-only group changes from the report without modifying saved group rows", () => {
    const oldText: SupplierCatalogModel = { ...text(), capability: "chat", outputKinds: ["text"], inputKinds: ["text", "image"] };
    const before = supplier([oldText]);
    const after = supplier([{ ...oldText, name: "改名", priceLabel: "新价格" }]);
    const oldBytes = JSON.stringify(before), newBytes = JSON.stringify(after);
    expect(catalogChanges(connection([]), connection([]), before, after)).toEqual([]);
    expect(catalogChanges(connection([]), connection([]), before, { ...after, catalog: { groups: [] } })).toEqual([]);
    expect(JSON.stringify(before)).toBe(oldBytes); expect(JSON.stringify(after)).toBe(newBytes);
  });
  it("omits hidden-only group changes while preserving the raw catalog and media-category old positives", () => {
    const hidden: SupplierCatalogModel = { id: "opaque-hidden", name: "旧未知", capability: "other", priceLabel: "old price" };
    const before = supplier([hidden]), after = supplier([{ ...hidden, name: "新未知", priceLabel: "new price" }]);
    const snapshots = [JSON.stringify(before), JSON.stringify(after)];
    const empty = { ...before, catalog: { groups: [] } };
    expect(catalogChanges(connection([]), connection([]), before, after)).toEqual([]);
    expect(catalogChanges(connection([]), connection([]), before, empty)).toEqual([]);
    expect(catalogChanges(connection([]), connection([]), empty, after)).toEqual([]);
    const legacyMedia: SupplierCatalogModel = { ...hidden, capability: "image" };
    expect(catalogChanges(connection([]), connection([]), empty, supplier([legacyMedia])))
      .toContainEqual(expect.objectContaining({ kind: "group-added", groupId: "group" }));
    expect([JSON.stringify(before), JSON.stringify(after)]).toEqual(snapshots);
  });
});
