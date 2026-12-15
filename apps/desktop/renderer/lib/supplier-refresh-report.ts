import type { SupplierBillingSnapshot } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { currentModelCatalog } from "@super-canvas/providers/model-product-scope";
import type { ProviderConnectionView } from "./client-api";
import { supplierOwnsConnection, type SupplierRecord } from "./client-suppliers";
import { modelInventoryLastSuccessAt, modelInventoryScanStatus } from "./model-inventory-status";
import { inventoryModels } from "./model-availability";
import { modelPickerPriceData } from "./model-picker-data";
import { catalogModelVisible, connectionModelScopeIdentity } from "./model-product-scope";
import { catalogGroupHasScope, catalogScopeComparison } from "./catalog-scope-comparison";

export interface SupplierModelChange { id: string; name: string; before: string; after: string }
export interface SupplierDirectoryModelChange {
  id: string;
  label: string;
  supplierGroupId?: string;
  added: string[];
  missing: string[];
  firstDiscovered: string[];
}
export interface SupplierConnectionRefreshResult {
  id: string;
  name: string;
  group?: string;
  groupId?: string;
  status: "updated" | "empty" | "failed" | "unconfigured" | "unconfirmed";
  message: string;
  checkedAt?: string;
  complete?: boolean;
  lastSuccessAt?: string;
  modelCount: number;
  modelAddedIds: string[];
  modelFirstDiscoveredIds?: string[];
  modelRemovedModels: Array<{ id: string; name: string }>;
  interfaceChanges: SupplierModelChange[];
  priceChanges: SupplierModelChange[];
  modelIssues?: Array<{ id: string; name: string; message: string }>;
  priceIssues?: Array<{ id: string; name: string; message: string; failed: boolean }>;
}
export interface SupplierRefreshResult {
  id: string;
  name: string;
  status: "updated" | "partial" | "failed";
  message: string;
  checkedAt?: string;
  directory?: { status: "updated" | "failed" | "unconfirmed"; message: string; checkedAt?: string;
    groupsComparable?: boolean; modelsComparable?: boolean };
  keysComparable?: boolean;
  sourceId?: string;
  snapshotOnly?: boolean;
  connections?: SupplierConnectionRefreshResult[];
  directoryModelChanges?: SupplierDirectoryModelChange[];
  groupChanges?: {
    added: Array<{ id: string; label: string }>;
    missing: Array<{ id: string; label: string }>;
    renamed: Array<{ id: string; before: string; after: string }>;
    firstDiscovered?: Array<{ id: string; label: string }>;
  };
  keySync?: { status: "live" | "partial" | "failed"; message: string; imported: number; preserved: number; skipped: number };
  billing?: SupplierBillingSnapshot;
}

/** Count exact (group, model) and (connection, model) pairs separately. */
export function supplierModelChangeCounts(result?: SupplierRefreshResult) {
  const catalog = { added: 0, missing: 0, first: 0 };
  const keys = { added: 0, missing: 0, first: 0 };
  if (result && !result.snapshotOnly) {
    for (const change of result.directoryModelChanges ?? []) {
      catalog.added += change.added.length;
      catalog.missing += change.missing.length;
      catalog.first += change.firstDiscovered.length;
    }
    for (const connection of result.connections ?? []) {
      keys.added += connection.modelAddedIds.length;
      keys.missing += connection.modelRemovedModels.length;
      keys.first += connection.modelFirstDiscoveredIds?.length ?? 0;
    }
  }
  return { catalog, keys };
}

/** Diagnostic text is deliberately projected, never a dump of connection configuration. */
export function safeRefreshMessage(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, "")
    .replace(/\bBearer\s+[^\s,;，；]+/giu, "Bearer [已隐藏]")
    .replace(/\bsk-[A-Za-z0-9_-]+/gu, "[密钥已隐藏]")
    .replace(/https?:\/\/[^\s<>]+/giu, "[接口地址已隐藏]")
    .replace(/((?:api[_ -]?key|access[_ -]?token|password|authorization|cookie)\s*[=:]\s*)[^\s,;，；]+/giu, "$1[已隐藏]")
    .slice(0, 1000);
}
const rawModels = (connection?: ProviderConnectionView): ModelDescriptor[] =>
  currentModelCatalog(connection?.config);
const models = (connection?: ProviderConnectionView): ModelDescriptor[] => rawModels(connection).filter(model => catalogModelVisible(model,
  connectionModelScopeIdentity(connection ?? {}, model.id), { audioVisible: true }));
const normalizedAddress = (value: unknown): string => {
  try { return typeof value === "string" && value ? new URL(value).href.replace(/\/+$/u, "") : ""; }
  catch { return typeof value === "string" ? value : ""; }
};
function sameConnectionScope(before: ProviderConnectionView, after: ProviderConnectionView): boolean {
  const identity = (connection: ProviderConnectionView) => {
    const config = connection.config, stableGroup = String(config.accountKeyGroupId ?? "");
    return [connection.provider, connection.apiKeySet, connection.credentialEpoch, config.supplierId, config.supplierSourceId,
      normalizedAddress(config.baseUrl), config.accountKeyId, config.protocol, config.usage,
      config.preset, stableGroup ? `official:${stableGroup}` : `name:${String(config.accountKeyGroup ?? config.modelGroup ?? "default")}`];
  };
  return JSON.stringify(identity(before)) === JSON.stringify(identity(after));
}
/** A late response must not become a newer observation merely because its time differs. */
function newerObservation(current: unknown, previous: unknown): boolean {
  if (typeof current !== "string" || !current || current === previous) return false;
  const next = Date.parse(current), old = typeof previous === "string" ? Date.parse(previous) : NaN;
  return !Number.isFinite(next) || !Number.isFinite(old) || next > old;
}
function interfaceLabel(model: ModelDescriptor): string {
  const metadata = model.metadata;
  const parts = [metadata?.protocol, metadata?.autoInterfacePath,
    ...(Array.isArray(metadata?.endpointTypes) ? metadata.endpointTypes : []),
    ...(model.operations ?? [])].filter((value): value is string => typeof value === "string" && Boolean(value));
  return [...new Set(parts)].sort().join(" · ") || "—";
}
function interfaceFacts(model: ModelDescriptor): string {
  const fact = (values: readonly unknown[]) => [...new Set(values.filter((value): value is string =>
    typeof value === "string" && Boolean(value.trim())).map(value => safeRefreshMessage(value, "—")))].join(" / ") || "—";
  return `协议：${fact([model.metadata?.protocol])}；提交接口：${fact([model.metadata?.autoInterfacePath, model.metadata?.endpointPath])}；参数字段：${fact((model.parameters ?? []).map(parameter => parameter.key))}；操作：${fact(model.operations ?? [])}`;
}
function interfaceIdentity(model: ModelDescriptor, connection: ProviderConnectionView | undefined): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !["checkedAt", "sourceUrl", "description", "label", "name"].includes(key))
      .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
    return value;
  };
  const bindings = connection?.config.autoModelInterfaces;
  const binding = bindings && typeof bindings === "object" && !Array.isArray(bindings)
    ? (bindings as Record<string, unknown>)[model.id] : undefined;
  const rawConnector = binding && typeof binding === "object" && !Array.isArray(binding) ? (binding as Record<string, unknown>).connector : undefined;
  const connector = rawConnector && typeof rawConnector === "object" && !Array.isArray(rawConnector)
    ? Object.fromEntries(Object.entries(rawConnector).filter(([key]) => key !== "models")) : rawConnector;
  return JSON.stringify(canonical({ route: interfaceLabel(model), parameters: model.parameters,
    operations: model.operations, inputKinds: model.inputKinds, outputKinds: model.outputKinds, limits: model.limits, connector }));
}
function priceIdentity(model: ModelDescriptor): string {
  // A later evidence timestamp alone is not a price change.
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !["checkedAt", "sourceUrl", "lastSuccessAt", "validUntil", "confidence"].includes(key)).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, canonical(item)]));
    return value;
  };
  const fallback = typeof model.metadata?.priceLabel === "string"
    ? model.metadata.priceLabel.replace(/（上次价格）/gu, "") : null;
  const measured = model.metadata?.measuredPrice as Record<string, unknown> | undefined;
  const observed = model.metadata?.priceSource === "generated-result" && measured
    ? { amount: measured.amount, currency: measured.currency, unit: measured.unit, resolution: measured.resolution,
      quality: measured.quality, parameters: measured.parameters, group: model.metadata?.supplierPriceGroupId } : undefined;
  return JSON.stringify(canonical(model.pricing ?? observed ?? fallback));
}
function priceChangeLabel(model: ModelDescriptor): string {
  return modelPickerPriceData(model);
}

/** Compare this attempt's successful inventories; cumulative removed-model history is not a diff. */
export function buildSupplierRefreshResult(
  before: SupplierRecord,
  after: SupplierRecord,
  priorConnections: readonly ProviderConnectionView[],
  finalConnections: readonly ProviderConnectionView[],
  checkedAt = new Date().toISOString(),
  options: { snapshotOnly?: boolean } = {},
): SupplierRefreshResult {
  const sameSource = before.id === after.id && before.supplierKey === after.supplierKey &&
    normalizedAddress(before.siteUrl) === normalizedAddress(after.siteUrl) && normalizedAddress(before.apiUrl) === normalizedAddress(after.apiUrl) &&
    JSON.stringify(before.siteLogin ?? null) === JSON.stringify(after.siteLogin ?? null) &&
    (!before.state?.sourceId || before.state.sourceId === after.state?.sourceId);
  // scanId changes at request start, so it cannot prove a superseding scan completed.
  const directoryFresh = options.snapshotOnly || newerObservation(after.scannedAt, before.scannedAt);
  const directoryOk = sameSource && directoryFresh && ["live", "empty"].includes(after.scanStatus);
  const directoryBaseline = Boolean(before.scanLastSuccessAt ?? before.scannedAt) && before.scanComplete === true &&
    before.scanStatus === "live";
  const groupIdentity = (group: SupplierRecord["catalog"]["groups"][number]) => /^\d+$/u.test(group.supplierGroupId ?? "")
    ? `official:${group.supplierGroupId}` : `name:${group.id}`;
  const isDirectoryGroup = (group: SupplierRecord["catalog"]["groups"][number]) => group.source !== "manual" &&
    group.status !== "missing" && !group.id.startsWith("langframe-key:");
  const oldGroups = new Map(before.catalog.groups.filter(isDirectoryGroup).map(group => [groupIdentity(group), group]));
  const rawNewGroups = after.catalog.groups.filter(isDirectoryGroup);
  const excludedGroups = new Set<string>();
  const groupInScope = (group: typeof rawNewGroups[number], supplier: SupplierRecord) => catalogGroupHasScope(group.models,
    modelId => ({ modelId, supplierId: supplier.id, sourceId: supplier.state?.sourceId, sourceUrl: supplier.apiUrl,
      groupId: group.supplierGroupId ?? group.id }));
  for (const group of rawNewGroups) if (!groupInScope(group, after)) excludedGroups.add(groupIdentity(group));
  for (const [id, group] of oldGroups) if (!groupInScope(group, before) &&
      !rawNewGroups.some(next => groupIdentity(next) === id && next.models.length > 0 && groupInScope(next, after))) excludedGroups.add(id);
  for (const id of excludedGroups) oldGroups.delete(id);
  const newGroups = rawNewGroups.filter(group => !excludedGroups.has(groupIdentity(group)));
  const previousGroup = (group: typeof newGroups[number]) => oldGroups.get(groupIdentity(group)) ??
    (group.supplierGroupId && newGroups.filter(item => item.id === group.id).length === 1
      ? oldGroups.get(`name:${group.id}`) : undefined);
  const retainedIdentities = new Set(newGroups.flatMap(group => {
    const previous = previousGroup(group); return previous ? [groupIdentity(previous)] : [];
  }));
  const groupChanges: NonNullable<SupplierRefreshResult["groupChanges"]> = {
    added: [], missing: [], renamed: [],
  };
  const observedGroups = newGroups.filter(group => group.details?.stale !== true);
  const compareDirectory = directoryOk && after.scanStatus === "live" && !options.snapshotOnly;
  const groupsComparable = compareDirectory && directoryBaseline && after.scanComplete === true &&
    observedGroups.length > 0 && observedGroups.length === newGroups.length;
  let modelsComparable = groupsComparable;
  const directoryModelChanges: SupplierDirectoryModelChange[] = [];
  if (compareDirectory && !directoryBaseline) {
    groupChanges.firstDiscovered = observedGroups.map(({ id, label }) => ({ id, label }));
  } else if (compareDirectory) {
    groupChanges.added = observedGroups.filter(group => !previousGroup(group)).map(({ id, label }) => ({ id, label }));
    if (after.scanComplete === true && observedGroups.length > 0) groupChanges.missing = [...oldGroups.values()]
      .filter(group => group.details?.stale !== true && !retainedIdentities.has(groupIdentity(group))).map(({ id, label }) => ({ id, label }));
    groupChanges.renamed = observedGroups.filter(group => previousGroup(group) &&
      (previousGroup(group)!.label !== group.label || previousGroup(group)!.id !== group.id))
      .map(group => ({ id: group.id, before: previousGroup(group)!.label, after: group.label }));
  }
  // Marketplace membership and Key grants are independent. Never infer a
  // delisting from a group's absence, an empty list, or retained rows.
  if (compareDirectory) for (const group of observedGroups) {
    const previous = previousGroup(group);
    const scoped = catalogScopeComparison(previous?.models ?? [], group.models.filter(model => !model.metadata?.supplierCatalogModelStale),
      modelId => ({ modelId, supplierId: before.id, sourceId: before.state?.sourceId, sourceUrl: before.apiUrl,
        groupId: previous?.supplierGroupId ?? previous?.id ?? group.id }),
      modelId => ({ modelId, supplierId: after.id, sourceId: after.state?.sourceId, sourceUrl: after.apiUrl,
        groupId: group.supplierGroupId ?? group.id }));
    const present = new Set(scoped.after.keys());
    if (!present.size) { modelsComparable = false; continue; }
    const known = new Set(scoped.before.keys());
    const comparable = directoryBaseline && previous?.details?.stale !== true &&
      (previous ? known.size > 0 && !previous.models.some(model => model.metadata?.supplierCatalogModelStale) : oldGroups.size > 0);
    const added = comparable ? [...present].filter(id => !known.has(id)) : [];
    const firstDiscovered = comparable ? [] : [...present].filter(id => !known.has(id));
    const canCompareMissing = comparable && after.scanComplete === true &&
      !group.models.some(model => model.metadata?.supplierCatalogModelStale);
    if (!canCompareMissing) modelsComparable = false;
    const missing = canCompareMissing ? [...known].filter(id => !present.has(id)) : [];
    if (added.length || missing.length || firstDiscovered.length) directoryModelChanges.push({
      id: group.id, label: group.label, supplierGroupId: group.supplierGroupId, added, missing, firstDiscovered,
    });
  }
  const prior = new Map(priorConnections.filter(connection => supplierOwnsConnection(before, connection)).map(connection => [connection.id, connection]));
  const owned = finalConnections.filter(connection => supplierOwnsConnection(after, connection));
  const connectedGroupIdentities = new Set<string>();
  let incompleteComparisons = false;
  const connections: SupplierConnectionRefreshResult[] = owned.map(connection => {
    const old = prior.get(connection.id);
    const savedGroupId = String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? "default");
    const officialGroupId = String(connection.config.accountKeyGroupId ?? "");
    const matches = after.catalog.groups.filter(item => officialGroupId ? item.supplierGroupId === officialGroupId : item.id === savedGroupId);
    const freshMatches = matches.filter(item => item.status !== "missing" && item.details?.stale !== true);
    const selectedGroup = freshMatches.length === 1 ? freshMatches[0] : matches.length === 1 ? matches[0] : undefined;
    connectedGroupIdentities.add(officialGroupId ? `official:${officialGroupId}` : selectedGroup ? groupIdentity(selectedGroup) : `name:${savedGroupId}`);
    const groupId = selectedGroup?.id ?? savedGroupId;
    const group = selectedGroup?.label ?? savedGroupId;
    const scanStatus = modelInventoryScanStatus(connection.config);
    const fresh = sameSource && (options.snapshotOnly || newerObservation(connection.config.modelScanCheckedAt, old?.config.modelScanCheckedAt));
    const confirmed = connection.apiKeySet && fresh && ["live", "empty"].includes(scanStatus);
    const status: SupplierConnectionRefreshResult["status"] = !connection.apiKeySet ? "unconfigured" :
      !fresh ? "unconfirmed" : confirmed ? (scanStatus === "empty" ? "empty" : "updated") :
        ["unauthorized", "stale", "failed"].includes(scanStatus) ? "failed" : "unconfirmed";
    const inventory = models(connection);
    const actualModels = inventory.filter(model => model.metadata?.catalogMembershipVerified !== false);
    const pendingBaseline = inventoryModels(old?.config.modelScanPendingBaseline);
    const compared = catalogScopeComparison(pendingBaseline.length ? pendingBaseline : [...inventoryModels(old?.config.scannedModelIds &&
      Array.isArray(old.config.scannedModelIds) ? old.config.scannedModelIds.map(id => ({ id, name: id })) : []),
      ...rawModels(old)], rawModels(connection), id => connectionModelScopeIdentity(old ?? connection, id),
      id => connectionModelScopeIdentity(connection, id));
    const oldInventory = compared.before;
    const oldModels = new Map(rawModels(old).filter(model => !compared.excludedIds.has(model.id)).map(model => [model.id, model]));
    if (!pendingBaseline.length) for (const model of oldModels.values()) {
      if (model.metadata?.catalogMembershipVerified === false) oldInventory.delete(model.id);
    }
    const comparableModels = actualModels.filter(model => !compared.excludedIds.has(model.id));
    const rawIds = connection.config.scannedModelIds;
    const rawCount = Array.isArray(rawIds) ? new Set(rawIds.filter(id => typeof id === "string")).size : rawModels(connection).length;
    const currentIds = new Set(actualModels.map(model => model.id));
    const hasBaseline = Boolean(old?.apiKeySet && sameConnectionScope(old, connection) &&
      modelInventoryLastSuccessAt(old.config) && (old.config.modelScanComplete === true || pendingBaseline.length > 0));
    if (!hasBaseline || actualModels.length === 0 || actualModels.length !== inventory.length) incompleteComparisons = true;
    const changesAllowed = status === "updated" && !options.snapshotOnly && hasBaseline;
    const firstDiscovered = status === "updated" && !options.snapshotOnly && !hasBaseline ? comparableModels.map(model => model.id) : [];
    const fallback = status === "unconfigured" ? "尚未配置分组 API Key，请配置后读取模型。" :
      status === "empty" ? "本次请求成功，供应商返回模型：0。" : status === "updated" ? rawCount > 0 && actualModels.length === 0
        ? `本次 Key 原始目录返回模型：${rawCount}；当前显示范围内模型：0，原记录仍保留。`
        : `本次 Key 目录返回模型：${actualModels.length}。` :
        scanStatus === "unauthorized" ? "分组 Key 鉴权失败，请检查有效期和分组权限。" :
          status === "unconfirmed" ? "本次 Key 目录：—；保留已有模型与配置。" : "模型读取失败，保留上次成功结果；请检查网络或供应商接口。";
    const httpStatus = connection.config.modelScanHttpStatus;
    const message = safeRefreshMessage(status === "failed" ? connection.config.modelScanError : undefined, fallback) +
      (firstDiscovered.length ? ` 本次首次发现 ${firstDiscovered.length} 个模型，缺少同一身份的完整旧基线，无法确认何时新增。` : "");
    return {
      id: connection.id, name: connection.name, group, groupId, status,
      message: status === "failed" && typeof httpStatus === "number" && httpStatus >= 400 && httpStatus <= 599
        ? `${message}（HTTP ${httpStatus}）` : message,
      checkedAt: typeof connection.config.modelScanCheckedAt === "string" ? connection.config.modelScanCheckedAt : undefined,
      complete: typeof connection.config.modelScanComplete === "boolean" ? connection.config.modelScanComplete : undefined,
      lastSuccessAt: modelInventoryLastSuccessAt(connection.config), modelCount: actualModels.length,
      modelAddedIds: changesAllowed ? comparableModels.filter(model => !oldInventory.has(model.id)).map(model => model.id) : [],
      ...(firstDiscovered.length ? { modelFirstDiscoveredIds: firstDiscovered } : {}),
      modelRemovedModels: changesAllowed && connection.config.modelScanComplete === true && actualModels.length > 0 && inventory.length === actualModels.length
        ? [...oldInventory.values()].filter(model => !currentIds.has(model.id)) : [],
      interfaceChanges: changesAllowed && !pendingBaseline.length ? comparableModels.flatMap(model => {
        const old = oldModels.get(model.id);
        if (!old) return [];
        const previous = interfaceLabel(old);
        const next = interfaceLabel(model);
        const changed = interfaceIdentity(old, prior.get(connection.id)) !== interfaceIdentity(model, connection);
        return changed ? [{ id: model.id, name: model.name ?? model.id, before: previous,
          after: previous === next ? `${next}（参数、查询或结果定义已更新）` : next }] : [];
      }) : [],
      modelIssues: actualModels.flatMap(model => model.metadata?.canvasRunnable === false || model.metadata?.autoInterfaceStatus === "incomplete"
        ? [{ id: model.id, name: model.name ?? model.id, message: interfaceFacts(model) }] : []),
      priceIssues: actualModels.flatMap(model => {
        const status = String(model.metadata?.priceStatus ?? "");
        if (!["failed", "unauthorized", "partial", "unpublished"].includes(status)) return [];
        const reason = status === "unauthorized" ? "价格读取缺少站点权限" : status === "partial" ? "价格目录局部返回" : status === "failed" ? "本次价格读取失败" : "报价";
        return [{ id: model.id, name: model.name ?? model.id, failed: status !== "unpublished",
          message: `${reason}：${safeRefreshMessage(modelPickerPriceData(model), "—")}` }];
      }),
      priceChanges: changesAllowed && !pendingBaseline.length ? comparableModels.flatMap(model => {
        const old = oldModels.get(model.id);
        if (!old || priceIdentity(old) === priceIdentity(model)) return [];
        return [{ id: model.id, name: model.name ?? model.id, before: priceChangeLabel(old), after: priceChangeLabel(model) }];
      }) : [],
    };
  });
  // Directory-only groups also need an actionable row instead of disappearing from the report.
  for (const group of after.catalog.groups.filter(group => group.status !== "missing" && !excludedGroups.has(groupIdentity(group)))) {
    if (!connectedGroupIdentities.has(groupIdentity(group))) connections.push({
      id: `group:${group.id}`, name: group.label, group: group.label, groupId: group.id, status: "unconfigured",
      message: "已发现分组，尚未配置对应 API Key。", modelCount: 0, modelAddedIds: [], modelRemovedModels: [], interfaceChanges: [], priceChanges: [],
    });
  }
  const keyed = owned.filter(connection => connection.apiKeySet);
  const confirmed = connections.filter(connection => ["updated", "empty"].includes(connection.status)).length;
  const pending = connections.filter(connection => !["updated", "empty"].includes(connection.status)).length;
  const sync = after.state?.keySync;
  const syncFresh = sync && (options.snapshotOnly || sync.checkedAt !== before.state?.keySync?.checkedAt);
  const keySync = syncFresh ? { status: sync.status, imported: sync.imported, preserved: sync.preserved, skipped: sync.skipped,
    message: safeRefreshMessage(sync.error, `补充 ${sync.imported} 个 Key，保留 ${sync.preserved} 个已有 Key，跳过 ${sync.skipped} 项。`) } : undefined;
  const billing = after.state?.billing?.sourceId === after.state?.sourceId ? after.state?.billing : undefined;
  const interfacePending = connections.reduce((count, connection) => count + (connection.modelIssues?.length ?? 0), 0);
  const priceReadFailed = connections.reduce((count, connection) => count + (["updated", "empty"].includes(connection.status)
    ? connection.priceIssues?.filter(issue => issue.failed).length ?? 0 : 0), 0);
  const billingIncomplete = options.snapshotOnly && billing && (["failed", "partial"].includes(billing.status) || billing.todayStatus === "failed");
  const incomplete = !directoryOk || after.scanComplete !== true || owned.some(connection => connection.config.modelScanComplete !== true) ||
    Boolean(after.scanError) || pending > 0 || interfacePending || priceReadFailed || billingIncomplete ||
    (syncFresh && sync.status !== "live");
  const added = connections.reduce((sum, item) => sum + item.modelAddedIds.length, 0);
  const firstDiscovered = connections.reduce((sum, item) => sum + (item.modelFirstDiscoveredIds?.length ?? 0), 0);
  const removed = connections.reduce((sum, item) => sum + item.modelRemovedModels.length, 0);
  const keysComparable = !options.snapshotOnly && confirmed > 0 && !pending && !incompleteComparisons &&
    owned.every(connection => connection.config.modelScanComplete === true);
  const removalCount = removed || (keysComparable ? 0 : "—");
  return {
    id: after.id, name: after.name, checkedAt, sourceId: after.state?.sourceId, snapshotOnly: options.snapshotOnly === true,
    status: incomplete ? (confirmed || directoryOk ? "partial" : "failed") : "updated",
    message: `${directoryOk ? `分组新增 ${groupChanges.added.length}、未再返回 ${directoryBaseline && after.scanComplete === true && newGroups.length > 0 ? groupChanges.missing.length : "—"}、更名 ${groupChanges.renamed.length}${groupChanges.firstDiscovered?.length ? `、首次发现 ${groupChanges.firstDiscovered.length}（无法确认何时新增）` : ""}` : "本次目录：—；保留原分组"}；Key 目录读取 ${confirmed}/${keyed.length}；模型新增 ${added}、未再返回 ${removalCount}${firstDiscovered ? `、首次发现 ${firstDiscovered}（无法确认何时新增）` : ""}${pending ? `；无本次目录数据的连接 ${pending}` : ""}${interfacePending ? `；接口字段记录 ${interfacePending} 个模型` : ""}${priceReadFailed ? `；价格读取异常 ${priceReadFailed} 个模型` : ""}`,
    keysComparable,
    directory: { groupsComparable, modelsComparable,
      status: directoryOk ? "updated" : ["failed", "unauthorized"].includes(after.scanStatus) ? "failed" : "unconfirmed",
      message: safeRefreshMessage(after.scanError, directoryOk ? `${rawNewGroups.length > 0 && newGroups.length === 0
        ? `本次原始目录返回分组：${rawNewGroups.length}；排除明确纯文本分组后，当前范围内分组：0`
        : `本次目录返回分组：${newGroups.length}`}；完整目录：${after.scanComplete === undefined ? "—" : String(after.scanComplete)}。${after.scanComplete === true ? "" : "保留未返回的历史分组。"}` : "本次目录：—；保留上次结果。"), checkedAt: after.scannedAt },
    connections, groupChanges, directoryModelChanges, keySync, billing,
  };
}

/** Display saved status without inventing changes when no before/after baseline exists. */
export function supplierRefreshStatus(supplier: SupplierRecord, connections: readonly ProviderConnectionView[]): SupplierRefreshResult {
  const saved = buildSupplierRefreshResult(supplier, supplier, connections, connections,
    supplier.scannedAt ?? supplier.updatedAt, { snapshotOnly: true });
  return { ...saved, message: saved.directory?.status === "updated" ? "已保存的供应商目录与连接状态。" : "供应商目录尚未读取成功。" };
}
