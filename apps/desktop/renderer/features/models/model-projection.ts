import { decideGenerationOperation, generationOperationLabel, type GenerationOperationDecision } from "@super-canvas/core";
import type { ModelDescriptor } from "@super-canvas/providers";
import { modelCanvasUnavailableReason } from "../../lib/graph-ui";
import { modelInventoryLastSuccessAt } from "../../lib/model-inventory-status";
import { hasModelInventoryIdentity, modelInventoryIdentity, type ModelInventoryConnection } from "./inventory-identity";
import { classifyModelProductScope, currentModelCatalog } from "@super-canvas/providers/model-product-scope";
import { catalogModelVisible } from "../../lib/model-product-scope";
export { modelInventoryIdentity, type ModelInventoryConnection } from "./inventory-identity";

export interface ModelInventoryStatus {
  scanStatus?: string;
  complete?: boolean;
  source?: string;
  checkedAt?: string;
  lastSuccessAt?: string;
  /** Response-only scope. Never invent or persist a historical credential epoch. */
  identity?: string;
}

export interface KeyModelInventory extends ModelInventoryStatus {
  identity: string;
  keyModelIds: readonly string[];
  evidence: "saved-connection-scan" | "none";
}

export interface ModelPickerContext {
  connection: ModelInventoryConnection;
  inventory?: ModelInventoryStatus;
  hasImageInput: boolean;
}

function timestamp(value: unknown): string | undefined {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
}

export function formatModelInventoryTime(value: string | undefined): string {
  if (!timestamp(value)) return "时间未记录";
  const date = new Date(value!);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * Legacy inventories are server-owned connection observations, not new receipts:
 * settings saves cannot supply scan fields; changing credentials, source, account,
 * group or protocol clears them (connection-inventory-state). A missing epoch in
 * persisted JSON is normal: maskConnection computes it only for browser responses.
 * Explicit pipeline membership=false wins over scannedModelIds, which also contains
 * retained display rows. No model name, manual declaration or public row proves Key membership.
 */
export function savedKeyModelInventory(connection: ModelInventoryConnection,
  response?: ModelInventoryStatus): KeyModelInventory {
  const config = connection.config;
  const identity = modelInventoryIdentity(connection);
  if (!hasModelInventoryIdentity(connection))
    return { identity, scanStatus: "identity_unknown", keyModelIds: [], evidence: "none" };
  const responseMatches = response?.identity === identity;
  const hardStatus = ["unauthorized", "empty", "unscanned"].includes(String(config.modelScanStatus))
    ? String(config.modelScanStatus) : undefined;
  const responseDenial = responseMatches && ["unauthorized", "empty", "identity_changed"].includes(response.scanStatus ?? "") ? response.scanStatus : undefined;
  const scanStatus = responseDenial ?? hardStatus ?? (responseMatches ? response.scanStatus : undefined) ?? String(config.modelScanStatus ?? "unscanned");
  const lastSuccessAt = timestamp(modelInventoryLastSuccessAt(config));
  const checkedAt = responseMatches ? timestamp(response.checkedAt) ?? timestamp(config.modelScanCheckedAt) : timestamp(config.modelScanCheckedAt);
  const ids = Array.isArray(config.scannedModelIds)
    ? config.scannedModelIds.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
  const saved = currentModelCatalog(config);
  const rejected = new Set(saved.flatMap(value => {
    if (!value || typeof value !== "object") return [];
    const model = value as ModelDescriptor;
    return model.metadata?.catalogMembershipVerified === false ? [model.id] : [];
  }));
  const hasEvidence = Boolean(connection.apiKeySet && connection.apiKeyUsable !== false && lastSuccessAt &&
    ["live", "partial", "failed", "stale"].includes(scanStatus) && config.supplierArchived !== true && config.usage !== "disabled");
  return {
    identity, scanStatus, checkedAt, lastSuccessAt,
    complete: responseMatches ? response.complete ?? (typeof config.modelScanComplete === "boolean" ? config.modelScanComplete : undefined)
      : typeof config.modelScanComplete === "boolean" ? config.modelScanComplete : undefined,
    source: responseMatches ? response.source ?? String(config.modelCatalogSource ?? "saved") : String(config.modelCatalogSource ?? "saved"),
    keyModelIds: hasEvidence ? [...new Set(ids)].filter(id => !rejected.has(id)) : [],
    evidence: hasEvidence ? "saved-connection-scan" : "none",
  };
}

export interface ProjectedModelRow {
  model: ModelDescriptor;
  operation: GenerationOperationDecision;
  keyMember: boolean;
  defaultVisible: boolean;
  /** Facts for the All view tooltip; never added to the model's display name. */
  reason: string | null;
  /** Default filtering never adds a new prohibition to manual/history choices. */
  disabledReason: string | null;
}

export interface ModelPickerProjection {
  available: readonly ProjectedModelRow[];
  all: readonly ProjectedModelRow[];
  selected: ModelDescriptor | undefined;
  savedModelId: string;
  retainedSelection: boolean;
  banner: string | null;
}

/** Scope/read facts are cheap enough for a closed picker; no model projection or I/O. */
export function modelInventoryBanner(connectionIdentity: string, inventory: KeyModelInventory | undefined): string | null {
  if (inventory?.identity !== connectionIdentity || inventory?.evidence !== "saved-connection-scan") {
    return inventory?.scanStatus === "unauthorized" ? "本次 Key 读取返回鉴权失败，未使用历史范围。"
      : inventory?.scanStatus === "empty" ? "当前 Key 最近一次成功读取返回 0 个型号。"
        : inventory?.scanStatus === "identity_changed" ? "连接身份已变化，未使用旧身份的型号范围。请重新读取当前连接。"
          : "尚无当前 Key 的成功读取范围，可在全部型号中查看已有目录。";
  }
  if (["failed", "stale"].includes(inventory.scanStatus ?? ""))
    return `目录读取失败，显示的是 ${formatModelInventoryTime(inventory.lastSuccessAt)} 读到的结果`;
  if (inventory.complete === false || inventory.scanStatus === "partial")
    return `本次目录读取不完整（${formatModelInventoryTime(inventory.checkedAt)}），仅显示已有 Key 成员记录。`;
  return null;
}

export function projectModelPicker(input: {
  connectionIdentity: string;
  inventory?: KeyModelInventory;
  models: readonly ModelDescriptor[];
  publicModels?: readonly ModelDescriptor[];
  nodeType: string;
  hasImageInput: boolean;
  savedModelId?: string;
}): ModelPickerProjection {
  const inventory = input.inventory;
  const sameIdentity = inventory?.identity === input.connectionIdentity;
  const denied = ["unauthorized", "empty", "unscanned"].includes(inventory?.scanStatus ?? "unscanned");
  const connectionDenial = inventory?.scanStatus === "unauthorized" ? "当前 Key 的目录读取返回鉴权失败，请检查连接。"
    : inventory?.scanStatus === "empty" ? "当前 Key 最近一次成功目录读取返回 0 个型号。"
      : inventory?.scanStatus === "identity_changed" ? "连接身份已变化，请重新读取当前连接。" : null;
  const keyIds = new Set(sameIdentity && !denied && inventory?.evidence === "saved-connection-scan" ? inventory.keyModelIds : []);
  const unique = new Map(input.models.map(model => [model.id, model]));
  for (const model of input.publicModels ?? []) if (!unique.has(model.id)) unique.set(model.id, model);
  // Keep the original saved choice in `unique`; scope filtering only affects
  // selectable rows, never rewrites a saved value or grants an operation.
  const scoped = [...unique.values()].map(model => ({ model, scope: classifyModelProductScope(model,
    { modelId: model.id, sourceId: input.connectionIdentity }) }));
  const all = scoped.filter(({ model, scope }) => catalogModelVisible(model, scope.identity, { audioVisible: true }))
    .map(({ model, scope }): ProjectedModelRow => {
    const operation = decideGenerationOperation({ nodeType: input.nodeType, hasImageInput: input.hasImageInput,
      declaredOperations: model.operations, metadata: model.metadata });
    const keyMember = keyIds.has(model.id) && model.metadata?.catalogMembershipVerified !== false;
    const unavailable = modelCanvasUnavailableReason(model);
    const operationReason = operation.declaration === "not_declared" && operation.operation
      ? `目录未声明本次所需的${generationOperationLabel(operation.operation)}。` : null;
    const reason = connectionDenial ?? unavailable ?? operationReason ?? (keyMember ? scope.needsReview
      ? "输出资料待核对；已保留原记录，提交仍按当前操作与接口规则校验。" : null : "当前 Key 没有此型号的成功读取记录");
    const publicOnly = model.metadata?.publicCatalogOnly === true && !keyMember ? "官网目录记录，当前 Key 未返回此型号。" : null;
    return { model, operation, keyMember, reason, disabledReason: connectionDenial ?? unavailable ?? operationReason ?? publicOnly,
      defaultVisible: keyMember && !unavailable && operation.declaration !== "not_declared" };
  });
  // Stable partition: unknown capability is not a negative declaration.
  const available = all.filter(row => row.defaultVisible && row.operation.declaration === "declared")
    .concat(all.filter(row => row.defaultVisible && row.operation.declaration !== "declared"));
  const savedModelId = input.savedModelId ?? "";
  let banner = modelInventoryBanner(input.connectionIdentity, inventory);
  if (!banner && available.length === 0 && all.some(row => row.keyMember))
    banner = "当前 Key 已读型号中，没有符合本次操作和现有接口条件的型号。可查看全部型号。";
  return { all, available, savedModelId, selected: unique.get(savedModelId),
    retainedSelection: Boolean(savedModelId && !available.some(row => row.model.id === savedModelId)), banner };
}
