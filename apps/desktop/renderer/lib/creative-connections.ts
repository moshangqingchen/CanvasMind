import { currentModelCatalog } from "@super-canvas/providers/model-product-scope";
import { modelGenerationMediaKinds } from "@super-canvas/providers/model-media";
import { fetchConnections, type ProviderConnectionView } from "./client-api";
import { fetchSuppliers, supplierOwnsConnection, type SupplierRecord } from "./client-suppliers";
import { cliConnectionReady, cliSettings, cliStatusLabel } from "./cli-connections";
import { modelInventoryLastSuccessAt, modelInventoryScanStatus } from "./model-inventory-status";
import { modelInventoryStatusLabel } from "./model-inventory-status-label";
import { modelDescriptorsFromConnectionConfig } from "./model-parameters";
import { classifyModelProductScope, connectionModelScopeIdentity } from "./model-product-scope";
import { providerConnectionGroup, providerConnectionGroupDisplayLabel, providerConnectionSupplierKey,
  providerConnectionSupplierLabel, providerConnectionUsage } from "./provider-connection-options";
import { manualCatalogViews } from "./supplier-model-browser";

export type ConnectionKind = "supplier" | "personal";
export type ModelMedia = "image" | "video";
export type ConnectionFilters = { query: string; source: ConnectionKind | "all"; media: ModelMedia | "all" };
export interface SavedConnectionModel {
  id: string;
  name: string;
  kinds: ModelMedia[];
  manual: boolean;
  isDefault: boolean;
  search: string;
}
export interface SavedConnectionGroup {
  connectionId: string;
  groupId?: string;
  label: string;
  alias?: string;
  status: string;
  configured: boolean;
  checkedAt?: string;
  models: SavedConnectionModel[];
}
export interface SavedConnectionSource {
  id: string;
  name: string;
  kind: ConnectionKind;
  groups: SavedConnectionGroup[];
}

const normalize = (value: string) => value.normalize("NFKC").toLowerCase();
// Project only display fields. A URL, login command or pasted credential must
// never become a searchable alias, tooltip, or clipboard value.
function displayText(value: unknown, fallback = "") {
  if (typeof value !== "string" || !value.trim() ||
      /https?:\/\/|(?:^|[\s=:])(?:bearer\s+|sk[-_][\w.-]{8,}|eyJ[\w-]+\.[\w.-]+)|(?:token|secret|password|api[-_ ]?key)\s*[:=]|langframe-key:/iu.test(value)) return fallback;
  return value.trim();
}

function savedModels(connection: ProviderConnectionView): SavedConnectionModel[] {
  const { config } = connection;
  const identity = connectionModelScopeIdentity(connection, "");
  const rows = new Map<string, SavedConnectionModel>();
  function add(id: string, name: unknown, kinds: readonly string[], manual: boolean) {
    if (!displayText(id)) return;
    const media = kinds.filter((kind): kind is ModelMedia => kind === "image" || kind === "video");
    if (!media.length) return;
    const existing = rows.get(id);
    if (existing) {
      if (existing.manual === manual) existing.kinds = [...new Set([...existing.kinds, ...media])];
      return;
    }
    const label = displayText(name);
    rows.set(id, { id, name: label === id ? "" : label, kinds: [...new Set(media)], manual,
      isDefault: config.defaultModel === id, search: normalize(id + " " + label) });
  }
  // The current scope can supersede a historical text record with the same ID.
  // Never merge a supplier's public directory into the saved Key inventory.
  if (!["empty", "unauthorized"].includes(String(config.modelScanStatus))) {
    const models = Array.isArray(config.modelCatalogModels)
      ? currentModelCatalog(config) : modelDescriptorsFromConnectionConfig(config);
    for (const model of models) {
      if (model.metadata?.publicCatalogOnly === true) continue;
      const scope = classifyModelProductScope(model, { ...identity, modelId: model.id });
      if (scope.kind === "text-only" || scope.kind === "audio-music") continue;
      const kinds = scope.mediaKinds.length ? scope.mediaKinds :
        modelGenerationMediaKinds({ ...model, operations: Array.isArray(model.operations) ? model.operations : [] });
      add(model.id, model.name, kinds, false);
    }
    // Older saves contain only scanned IDs. A full (even empty) catalog takes
    // precedence, so an old ID cannot restore a now-hidden text-only record.
    if (!models.length && !Array.isArray(config.modelCatalogModels) && Array.isArray(config.scannedModelIds)) {
      for (const id of config.scannedModelIds) {
        if (typeof id === "string") add(id, "", modelGenerationMediaKinds({ id, operations: [] }), false);
      }
    }
  }
  for (const model of manualCatalogViews(connection)) {
    const scope = classifyModelProductScope(model, { ...identity, modelId: model.id });
    add(model.id, model.name, scope.mediaKinds.length ? scope.mediaKinds : [model.capability], true);
  }
  return [...rows.values()];
}

function connectionStatus(connection: ProviderConnectionView) {
  const { config } = connection;
  if (providerConnectionUsage(connection) === "disabled") return { status: "已停用", configured: false };
  if (connection.provider === "cli") return { status: cliStatusLabel(connection), configured: cliConnectionReady(connection) };
  const scan = modelInventoryScanStatus(config);
  if (scan === "unauthorized") return { status: modelInventoryStatusLabel(scan, config), configured: false };
  const connector = config.connector as { auth?: { type?: string } } | undefined;
  if (connector?.auth?.type === "none") return { status: "无需 Key", configured: true };
  if (!connection.apiKeySet) return { status: "待配置 Key", configured: false };
  if (connection.apiKeyUsable === false) return { status: "Key 待检查", configured: false };
  if (scan === "stale") return { status: "上次读取异常", configured: false };
  if (scan === "empty") return { status: "目录为空", configured: true };
  return { status: "Key 已保存", configured: true };
}

/** This projection contains no connection config, supplier URLs or credentials. */
export async function savedConnectionSources(suppliers: readonly SupplierRecord[], connections: readonly ProviderConnectionView[],
  signal?: AbortSignal) {
  const records = new Map(suppliers.map(supplier => [supplier.id, supplier]));
  const savedKeys = new Set(suppliers.map(supplier => supplier.supplierKey));
  const sources = new Map<string, SavedConnectionSource>();
  for (const supplier of suppliers) {
    if (supplier.state?.visibility === "deleted" || supplier.state?.visibility === "hidden") continue;
    sources.set(supplier.id, { id: supplier.id, name: displayText(supplier.name, "供应商"), kind: "supplier", groups: [] });
  }
  const personal: SavedConnectionSource[] = [];
  let deadline = performance.now() + 8;
  for (const connection of connections) {
    // Large local inventories can contain hundreds of groups. Allow a paint
    // or a navigation between slices without publishing a partial result.
    if (performance.now() >= deadline) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      deadline = performance.now() + 8;
    }
    signal?.throwIfAborted();
    const { config, id } = connection;
    if (config.supplierArchived === true || config.usage === "agent" || connection.provider === "fake") continue;
    const group = () => ({ connectionId: id, ...connectionStatus(connection),
      checkedAt: modelInventoryLastSuccessAt(config), models: savedModels(connection) });
    if (connection.provider === "cli") {
      personal.push({ id, name: displayText(connection.name, "个人 AI 网站"), kind: "personal",
        groups: [{ ...group(), label: displayText(cliSettings(connection).siteName, "个人 AI 网站") }] });
      continue;
    }
    const savedId = typeof config.supplierId === "string" ? config.supplierId : "";
    const key = providerConnectionSupplierKey(connection);
    const supplierId = savedId || "template:" + key;
    const record = records.get(supplierId);
    if (savedId && (!record || !sources.has(supplierId) || !supplierOwnsConnection(record, connection))) continue;
    // The settings UI only has a template when this brand has no saved account.
    // An unowned legacy Key cannot safely open the first same-brand account.
    if (!savedId && savedKeys.has(key)) continue;
    if (!savedId && !sources.has(supplierId)) {
      sources.set(supplierId, { id: supplierId, name: displayText(providerConnectionSupplierLabel(connection), "供应商"),
        kind: "supplier", groups: [] });
    }
    const source = sources.get(supplierId);
    if (!source) continue;
    const number = String(config.accountKeyGroupId ?? "");
    const label = displayText(providerConnectionGroupDisplayLabel(connection), "默认分组");
    const name = displayText(connection.name);
    const alias = name && name !== source.name && name !== label && name !== source.name + " · " + label ? name : undefined;
    source.groups.push({ ...group(), alias, label: /^\d+$/u.test(number) && number !== label ? label + " · " + number : label,
      groupId: providerConnectionUsage(connection) === "canvas" ? providerConnectionGroup(connection) : undefined });
  }
  return [...sources.values(), ...personal];
}

/** Local collection reads only. Do not use a model list, scan or test route. */
export async function readSavedConnections(signal: AbortSignal) {
  signal.throwIfAborted();
  const [suppliers, connections] = await Promise.allSettled([fetchSuppliers(), fetchConnections()]);
  signal.throwIfAborted();
  if (connections.status === "rejected") throw new Error("无法读取本机连接");
  const records = suppliers.status === "fulfilled" && Array.isArray(suppliers.value) ? suppliers.value : null;
  const sources = await savedConnectionSources(records ?? [], records ? connections.value :
    connections.value.filter(connection => connection.provider === "cli"), signal);
  return { sources, error: records ? undefined : "供应商记录暂时无法读取，当前仅显示个人 AI 网站。" };
}

export function filterConnectionSources(sources: readonly SavedConnectionSource[], filter: ConnectionFilters) {
  const words = normalize(filter.query).split(/\s+/u).filter(Boolean);
  const results: SavedConnectionSource[] = [];
  for (const source of sources) {
    if (filter.source !== "all" && source.kind !== filter.source) continue;
    const name = normalize(source.name);
    const remaining = words.filter(word => !name.includes(word));
    if (!remaining.length && filter.media === "all") {
      results.push(source);
      continue;
    }
    const groups: SavedConnectionGroup[] = [];
    for (const group of source.groups) {
      const label = normalize(group.label + " " + (group.alias ?? ""));
      const modelWords = remaining.filter(word => !label.includes(word));
      if (!modelWords.length && filter.media === "all") { groups.push(group); continue; }
      const models = group.models.filter(model => (filter.media === "all" || model.kinds.includes(filter.media)) &&
        modelWords.every(word => model.search.includes(word)));
      if (models.length) groups.push({ ...group, models });
    }
    if (groups.length) results.push({ ...source, groups });
  }
  return results;
}
