import type { ModelDescriptor } from "@super-canvas/providers";
import { modelGenerationMediaKinds } from "@super-canvas/providers/model-media";
import { currentModelCatalog } from "@super-canvas/providers/model-product-scope";
import type { ProviderConnectionView } from "./client-api";
import type { SupplierCatalogGroup, SupplierCatalogModel } from "./client-suppliers";
import { providerConnectionGroup } from "./provider-connection-options";
import { inventoryModels } from "./model-availability";
import { tk1688ModelFamily, tk1688ModelSearchText, type Tk1688DisplayModel } from "./tk1688-model-display";
import { catalogModelVisible, connectionModelScopeIdentity } from "./model-product-scope";

export type ModelKind = "image" | "video" | "music" | "chat";

export interface SupplierGroupRow extends SupplierCatalogGroup {
  rowId: string;
  connections: ProviderConnectionView[];
  savedOnly?: boolean;
}
const bindingName = (connection: ProviderConnectionView) =>
  typeof connection.config.accountKeyGroup === "string" && connection.config.accountKeyGroup.trim() || providerConnectionGroup(connection);
function matchesBinding(group: SupplierCatalogGroup, connection: ProviderConnectionView): boolean {
  const stableId = String(connection.config.accountKeyGroupId ?? "");
  return stableId ? group.supplierGroupId === stableId : group.id === bindingName(connection);
}

/** Resolve a saved connection once. A reused group name cannot inherit a different group's Key. */
export function supplierGroupRows(groups: readonly SupplierCatalogGroup[], connections: readonly ProviderConnectionView[]) {
  // Preserve an open editor and its unsaved input across an official rename.
  const stableIds = new Map<string, number>();
  for (const group of groups) {
    const id = group.supplierGroupId;
    if (id && group.status !== "missing") stableIds.set(id, (stableIds.get(id) ?? 0) + 1);
  }
  const rows: SupplierGroupRow[] = groups.map(group => ({
    ...group, source: group.source ?? "catalog", connections: [],
    rowId: group.supplierGroupId && stableIds.get(group.supplierGroupId) === 1 && group.status !== "missing"
      ? JSON.stringify(["official", group.supplierGroupId])
      : JSON.stringify([group.supplierGroupId ?? null, group.id, group.status === "missing"]),
  }));
  const unmatched = new Map<string, SupplierGroupRow>();
  for (const connection of connections) {
    const matches = rows.filter(group => matchesBinding(group, connection));
    const active = matches.filter(group => group.status !== "missing" && !group.details?.stale);
    let row = active.length === 1 ? active[0] : matches.length === 1 ? matches[0] : undefined;
    if (!row) {
      const id = bindingName(connection), supplierGroupId = String(connection.config.accountKeyGroupId ?? "") || undefined;
      const rowId = JSON.stringify(["saved", supplierGroupId ?? null, id]);
      row = unmatched.get(rowId);
      if (!row) {
        row = { id, rowId, label: id, supplierGroupId, models: [], connections: [], source: "manual", savedOnly: true };
        unmatched.set(rowId, row);
      }
    }
    row.connections.push(connection);
  }
  return [...rows, ...unmatched.values()];
}

/** A partial or empty response can retain IDs without a descriptor. These are history only. */
export function retainedKeyModels(models: readonly ModelDescriptor[], pendingBaseline: unknown) {
  const seen = new Set(models.map(model => model.id));
  return [
    ...models.filter(model => model.metadata?.catalogMembershipVerified === false),
    ...inventoryModels(pendingBaseline).filter(model => !seen.has(model.id)).map(model => ({ ...model, operations: [] })),
  ];
}

export function descriptorKinds(model: Pick<ModelDescriptor, "operations" | "metadata"> & Partial<Pick<ModelDescriptor, "id" | "outputKinds">>): ModelKind[] {
  return modelGenerationMediaKinds(model);
}

/** A historical chat label is not an output conclusion for a reviewable row. */
export function supplierModelDisplayKinds(model: Pick<SupplierCatalogModel, "capability"> & {
  kinds?: readonly ModelKind[]; scopeReview?: boolean;
}): ModelKind[] {
  return (model.kinds ?? (model.capability === "other" ? [] : [model.capability]))
    .filter(kind => !(model.scopeReview && kind === "chat"));
}

export function matchesModelText(model: Tk1688DisplayModel, query: string): boolean {
  const terms = query.normalize("NFKC").trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const text = tk1688ModelFamily(model) ? tk1688ModelSearchText(model)
    : `${model.id} ${model.name ?? ""}`.normalize("NFKC").toLocaleLowerCase();
  return terms.every(term => text.includes(term));
}

export function groupNameMatches(group: Pick<SupplierCatalogGroup, "id" | "label">, query: string): boolean {
  return matchesModelText({ id: group.id, name: group.label }, query);
}

/** A view only. Callers must retain config.manualModels when saving edits. */
export function manualCatalogViews(connection: ProviderConnectionView | undefined): SupplierCatalogModel[] {
  const saved = connection?.config.manualModels;
  if (!Array.isArray(saved)) return [];
  return saved.flatMap(value => {
    if (!value || typeof value !== "object" || typeof value.id !== "string") return [];
    if (!catalogModelVisible(value, connectionModelScopeIdentity(connection ?? {}, value.id), { audioVisible: false })) return [];
    return [{ ...value, capability: ["image", "video", "music", "chat", "other"].includes(String(value.capability))
      ? value.capability : "other" } as SupplierCatalogModel];
  });
}

/** Search the public directory and every saved connection in this exact group. */
export function supplierGroupMatchesQuery(group: SupplierCatalogGroup, connections: readonly ProviderConnectionView[], query: string): boolean {
  if (groupNameMatches(group, query) || group.models.some(model => catalogModelVisible(model,
    { modelId: model.id, groupId: group.id }, { audioVisible: true }) && matchesModelText(model, query))) return true;
  return connections.some(connection => {
    if (!matchesBinding(group, connection)) return false;
    // Classify complete rows first. A bare scanned ID cannot reintroduce a
    // confirmed text row that the current directory view has excluded.
    const facts = new Map<string, { id: string; metadata?: Record<string, unknown> }>();
    for (const model of inventoryModels(connection.config.modelScanPendingBaseline)) facts.set(model.id, model);
    for (const model of group.models) facts.set(model.id, model);
    for (const field of ["modelRemovedModels", "manualModels"]) {
      const values = connection.config[field];
      if (!Array.isArray(values)) continue;
      for (const value of values) if (value && typeof value === "object" && typeof value.id === "string") facts.set(value.id, value);
    }
    for (const model of currentModelCatalog(connection.config)) facts.set(model.id, model);
    for (const id of Array.isArray(connection.config.scannedModelIds) ? connection.config.scannedModelIds : [])
      if (typeof id === "string" && !facts.has(id)) facts.set(id, { id });
    return [...facts.values()].some(model => catalogModelVisible(model,
      connectionModelScopeIdentity(connection, model.id, group.id), { audioVisible: true }) && matchesModelText(model, query));
  });
}
