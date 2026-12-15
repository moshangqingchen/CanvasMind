import { classifyModelProductScope, type ModelProductScopeIdentity } from "@super-canvas/providers/model-product-scope";
import { catalogModelVisible } from "./model-product-scope";

/** Comparison-only scope. Nothing returned here may replace a stored catalog.
 * Full descriptors must follow ID-only rows, so a bare membership ID cannot
 * reintroduce a model that the same identity explicitly declares text-only. */
export function catalogScopeComparison<T extends { id: string }>(
  before: readonly T[], after: readonly T[],
  beforeIdentity: (id: string) => ModelProductScopeIdentity,
  afterIdentity: (id: string) => ModelProductScopeIdentity = beforeIdentity,
) {
  const old = new Map(before.map(model => [model.id, model]));
  const next = new Map(after.map(model => [model.id, model]));
  const excludedIds = new Set<string>();
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const previous = old.get(id), current = next.get(id);
    const priorScope = previous && classifyModelProductScope(previous, beforeIdentity(id));
    const nextScope = current && classifyModelProductScope(current, afterIdentity(id));
    // A hidden row disappearing (or losing its display signal) is not a
    // supplier removal. Apply the same scope to BOTH comparison sides.
    if (current && !catalogModelVisible(current, afterIdentity(id), { audioVisible: true }) ||
        !current && previous && !catalogModelVisible(previous, beforeIdentity(id), { audioVisible: true })) {
      excludedIds.add(id);
      continue;
    }
    // New explicit text is a scope change, never a supplier deletion. Old text
    // also cannot become newly discovered solely because the next list has IDs.
    // A new media/audio/conflict fact remains authoritative and is not hidden
    // by an old text classification from the same model's earlier catalog.
    if (nextScope?.kind === "text-only" || priorScope?.kind === "text-only" &&
        (!current || nextScope?.kind === "unknown" && JSON.stringify(beforeIdentity(id)) === JSON.stringify(afterIdentity(id))))
      excludedIds.add(id);
  }
  return {
    before: new Map([...old].filter(([id]) => !excludedIds.has(id))),
    after: new Map([...next].filter(([id]) => !excludedIds.has(id))),
    excludedIds,
  };
}

/** Empty groups have unknown scope, not proof of a text-only catalog. */
export function catalogGroupHasScope<T extends { id: string }>(models: readonly T[], identity: (id: string) => ModelProductScopeIdentity): boolean {
  return models.length === 0 || models.some(model => catalogModelVisible(model, identity(model.id), { audioVisible: true }));
}
