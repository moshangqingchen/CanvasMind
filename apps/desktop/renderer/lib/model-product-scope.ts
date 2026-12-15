import { classifyModelProductScope, type ModelProductScopeFacts, type ModelProductScopeIdentity } from "@super-canvas/providers/model-product-scope";
import { modelGenerationMediaKinds } from "@super-canvas/providers/model-media";
import type { ModelDescriptor } from "@super-canvas/providers";
export { classifyModelProductScope, isModelInProductScope } from "@super-canvas/providers/model-product-scope";
export type { ModelProductScopeFacts, ModelProductScopeIdentity, ModelProductScopeDecision } from "@super-canvas/providers/model-product-scope";

const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value.trim()
  : typeof value === "number" && Number.isFinite(value) ? String(value) : undefined;
function sourceUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  try { const url = new URL(value); return /^https?:$/u.test(url.protocol) ? `${url.origin}${url.pathname.replace(/\/$/u, "")}` : undefined; }
  catch { return; }
}
export function connectionModelScopeIdentity(connection: { id?: string; provider?: string; config?: Readonly<Record<string, unknown>> },
  modelId: string, groupId?: string): ModelProductScopeIdentity {
  const config = connection.config ?? {};
  return { modelId, ...(connection.id ? { connectionId: connection.id } : {}),
    ...(text(config.supplierId) ? { supplierId: text(config.supplierId) } : {}),
    ...(text(config.supplierSourceId) ? { sourceId: text(config.supplierSourceId) } : {}),
    ...(sourceUrl(config.baseUrl) ? { sourceUrl: sourceUrl(config.baseUrl) } : {}),
    ...(text(groupId ?? config.accountKeyGroupId ?? config.accountKeyGroup ?? config.modelGroup)
      ? { groupId: text(groupId ?? config.accountKeyGroupId ?? config.accountKeyGroup ?? config.modelGroup) } : {}) };
}

/** Retention/collection scope, not a display filter. Hidden uncertain facts must
 * still reach storage and raw membership. Audio follows the existing consumer. */
export function catalogModelInScope(model: ModelProductScopeFacts, identity: ModelProductScopeIdentity | undefined,
  policy: { audioVisible: boolean }): boolean {
  const decision = classifyModelProductScope(model, identity);
  return decision.retained && (decision.kind !== "audio-music" || policy.audioVisible);
}

/** Weak media signals only select a display row; they never declare capability.
 * Top-level catalog capability was also accepted by the old supplier view. */
export function hasModelMediaSignal(model: ModelProductScopeFacts, identity?: ModelProductScopeIdentity): boolean {
  return classifyModelProductScope(model, identity).mediaKinds.length > 0 || legacyMediaSignal(model);
}
function legacyMediaSignal(model: ModelProductScopeFacts): boolean {
  return model.capability === "image" || model.capability === "video" ||
    modelGenerationMediaKinds({ name: model.id, ...model, operations: [...model.operations ?? []] } as ModelDescriptor)
      .some(kind => kind === "image" || kind === "video");
}

/** Display-only scope. Never persist this filtered result or use it as a Key
 * receipt. Saved selections and history keep their original read-only identity. */
export function catalogModelVisible(model: ModelProductScopeFacts, identity: ModelProductScopeIdentity | undefined,
  policy: { audioVisible: boolean }): boolean {
  const decision = classifyModelProductScope(model, identity);
  if (decision.kind === "text-only") return false;
  if (decision.kind === "audio-music") return policy.audioVisible;
  return decision.kind === "media" || decision.mediaKinds.length > 0 || legacyMediaSignal(model);
}

/** Per-model work follows media display scope. Audio retains its existing
 * consumer policies. Shared directory reads may still provide exact facts
 * that promote a previously hidden ID into scope. */
export function catalogModelNeedsEnrichment(model: ModelProductScopeFacts, identity?: ModelProductScopeIdentity): boolean {
  return catalogModelVisible(model, identity, { audioVisible: true });
}

/** Keep the stored object when a current receipt still has a hidden ID.
 * Do not add missing IDs back or let a historical text record replace the
 * separate current-fact overlay. A new media signal always wins. */
export function preserveHiddenModelRows<T extends ModelProductScopeFacts>(
  previous: readonly T[], current: readonly T[], identityFor: (id: string) => ModelProductScopeIdentity,
): T[] {
  const saved = new Map(previous.map(model => [model.id, model]));
  return current.map(model => {
    const old = saved.get(model.id);
    if (!old || old === model) return model;
    const identity = identityFor(model.id);
    if (catalogModelNeedsEnrichment(model, identity) || catalogModelNeedsEnrichment(old, identity)) return model;
    if (classifyModelProductScope(old, identity).kind === "text-only" &&
        classifyModelProductScope(model, identity).kind !== "text-only") return model;
    return old;
  });
}

/** Retain reviewable evidence dropped by a media-only binder without undoing its
 * execution rejection. This result is storage/current facts, NOT a display list;
 * display consumers must independently apply catalogModelVisible. */
export function retainScopeReviewRows<T extends ModelProductScopeFacts>(current: readonly T[], bound: readonly T[],
  identity: Omit<ModelProductScopeIdentity, "modelId"> = {}): T[] {
  const seen = new Set(bound.map(model => model.id)), result = [...bound];
  for (const model of current) {
    const decision = classifyModelProductScope(model, { ...identity, modelId: model.id });
    if (!seen.has(model.id) && decision.needsReview) {
      result.push({ ...model, metadata: { ...model.metadata, canvasRunnable: false,
        canvasUnavailableReason: model.metadata?.canvasUnavailableReason ?? "当前目录项没有已接通的图片或视频调用协议" } });
      seen.add(model.id);
    }
  }
  return result;
}

/** Archive excluded rows unchanged, even when a current same-ID row changes kind.
 * Never use this archive as current facts, responses or Key membership: callers
 * retain those raw receipts separately. Old in-scope rows are NOT unioned back
 * after a fresh removal/permission loss. */
export function preserveExcludedModelRows<T extends ModelProductScopeFacts>(previous: readonly T[], current: readonly T[],
  identity: Omit<ModelProductScopeIdentity, "modelId"> = {}): T[] {
  const excluded = previous.filter(model => classifyModelProductScope(model, { ...identity, modelId: model.id }).kind === "text-only");
  if (!excluded.length) return [...current];
  const excludedIds = new Set(excluded.map(model => model.id));
  const active = current.filter(model => !excludedIds.has(model.id));
  const indices = new Map(active.map((model, index) => [model.id, index]));
  const slots = new Map<number, T[]>();
  let anchor = 0, lastSlot = 0;
  for (const old of previous) {
    if (excludedIds.has(old.id)) {
      const slot = Math.max(lastSlot, anchor);
      slots.set(slot, [...slots.get(slot) ?? [], old]); lastSlot = slot;
    } else if (indices.has(old.id)) anchor = indices.get(old.id)! + 1;
  }
  const result: T[] = [];
  for (let index = 0; index <= active.length; index++) {
    result.push(...slots.get(index) ?? []);
    if (index < active.length) result.push(active[index]!);
  }
  return result;
}
