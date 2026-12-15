import { classifyModelProductScope, type ModelProductScopeFacts } from "@super-canvas/providers/model-product-scope";
import type { CatalogApplyScope, CatalogAuthScope, CatalogObservationContext, CatalogReadObservation } from "./catalog-read-contracts";

type CurrentScopes = { apply: CatalogApplyScope; key: CatalogAuthScope; account: CatalogAuthScope; anonymous: CatalogAuthScope };
const sameAuth = (left: CatalogAuthScope, right: CatalogAuthScope) => left.kind === right.kind &&
  left.principalRef === right.principalRef && left.credentialEpoch === right.credentialEpoch;

/** Keep a conflicting model's detail available for review. This only consumes
 * this cycle's exact-source/group receipts, never saved or other-Key contracts.
 * It does not merge facts, add membership or grant a runnable operation. */
export function catalogDetailReviewModelIds(observations: readonly CatalogReadObservation[], scopes: CurrentScopes,
  context: CatalogObservationContext): ReadonlySet<string> {
  const retained = new Set<string>(), current = scopes.apply;
  const accept = (model: ModelProductScopeFacts) => {
    const decision = classifyModelProductScope(model, { modelId: model.id, supplierId: current.supplierId,
      sourceId: current.supplierSourceId, groupId: current.groupIdentity });
    if (decision.kind === "media" || decision.kind === "conflict") retained.add(model.id);
  };
  for (const { receipt, facts } of observations) {
    const { spec } = receipt, scope = spec.applyScope;
    if (receipt.status !== "succeeded" || receipt.freshness !== "live" ||
        receipt.context.runId !== context.runId || receipt.context.observationCycleId !== context.observationCycleId ||
        receipt.context.identityEpoch !== context.identityEpoch || receipt.context.dispatchSeq !== context.dispatchSeq ||
        scope.supplierId !== current.supplierId || scope.supplierSourceId !== current.supplierSourceId ||
        scope.groupIdentity !== current.groupIdentity || !current.connectionIds.every(id => scope.connectionIds.includes(id))) continue;
    if (spec.role === "key-membership" && sameAuth(spec.authScope, scopes.key)) {
      facts.models.forEach(accept);
      continue;
    }
    if (!["catalog-offer", "schema"].includes(spec.role) ||
        ![scopes.anonymous, scopes.account].some(auth => sameAuth(spec.authScope, auth))) continue;
    // A bulk public source may contain several same-name groups. Its outer
    // receipt target alone does not establish a model's official group.
    for (const group of facts.supplierGroups ?? []) {
      const identity = group.supplierGroupId !== undefined ? `site-id:${String(group.supplierGroupId)}` : `name:${group.id}`;
      if (identity === current.groupIdentity) group.models.forEach(accept);
    }
    for (const model of facts.models) {
      const metadata = model.metadata ?? {};
      const identity = metadata.supplierGroupId !== undefined ? `site-id:${String(metadata.supplierGroupId)}`
        : typeof metadata.catalogGroup === "string" ? `name:${metadata.catalogGroup}` : undefined;
      if (identity === current.groupIdentity) accept(model);
    }
  }
  return retained;
}
