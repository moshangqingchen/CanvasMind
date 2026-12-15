import type { ModelDescriptor } from "@super-canvas/providers";
import { modelGenerationMediaKinds } from "@super-canvas/providers/model-media";
import type { ProviderConnectionView } from "./client-api";
import { modelCanvasUnavailableReason } from "./graph-ui";
import { cleanModelDisplayName } from "./model-display";
import { pickerConnectionLabel } from "./model-picker";
import {
  providerConnectionGroup, providerConnectionGroupDisplayLabel, providerConnectionSupplierKey, providerConnectionSupplierLabel,
  providerConnectionUsage, providerSupplierLabel,
} from "./provider-connection-options";
import { tk1688RouteLabel } from "./tk1688-model-display";

export interface CanvasModelSearchCandidate {
  key: string;
  connectionId: string;
  model: ModelDescriptor;
  nodeType: "image-generation" | "video-generation";
  supplierKey: string;
  supplierLabel: string;
  groupKey: string;
  groupLabel: string;
  connectionLabel?: string;
  searchText: string;
  normalizedId: string;
  versions: readonly string[];
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase();
}

/** Ignore spaces and separators in model spellings such as GPT Image 2 and gpt-image-2. */
function compactModelName(value: string): string {
  return value.replace(/[\s._/-]+/gu, "");
}

/** Keep separated version components from model identities. Prices and release dates are separate facts. */
function modelVersions(text: string): string[] {
  const identity = text
    .replace(/(?<!\d)(?:19|20)\d{2}([._/-])\d{1,2}\1\d{1,2}(?!\d)/gu, " ")
    .replace(/(?<!\d)\d{1,2}([._/-])\d{1,2}\1(?:19|20)\d{2}(?!\d)/gu, " ")
    .replace(/(?:[$¥€£]|\b(?:usd|cny|rmb)|(?:单价|价格|报价)\s*[:：]?)\s*\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s*(?:美元|元|人民币|usd\b|cny\b|rmb\b|\/\s*(?:次|张|秒|请求))/gu, " ");
  return (identity.match(/\d+(?:[._-]\d+)+/gu) ?? []).map(version => version.replace(/[_-]/gu, "."));
}

function searchSupplierLabel(connection: ProviderConnectionView, connections: readonly ProviderConnectionView[]): string {
  const { supplierId, supplierName, supplierSourceId, baseUrl } = connection.config;
  if (connection.provider === "cli" || typeof supplierName === "string" && supplierName.trim()) {
    return providerConnectionSupplierLabel(connection);
  }
  const source = supplierSourceId || baseUrl;
  const sameSource = supplierId || source ? connections.filter(peer => peer !== connection &&
    peer.config.supplierId === supplierId && (peer.config.supplierSourceId || peer.config.baseUrl) === source) : [];
  return providerSupplierLabel(providerConnectionSupplierKey(connection), [connection, ...sameSource]);
}

export function buildCanvasModelSearchCandidates(
  connections: readonly ProviderConnectionView[],
  isConfigured: (connection: ProviderConnectionView) => boolean,
  modelsForConnection: (connection: ProviderConnectionView) => readonly ModelDescriptor[],
): CanvasModelSearchCandidate[] {
  const routes = connections.filter(connection => connection.config.supplierArchived !== true && providerConnectionUsage(connection) === "canvas" && isConfigured(connection) &&
    !["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)))
    .map(connection => {
      const groupId = connection.config.accountKeyGroupId;
      return { connection, id: connection.id, name: connection.name, supplier: providerConnectionSupplierKey(connection),
        supplierLabel: searchSupplierLabel(connection, connections), group: providerConnectionGroup(connection),
        groupLabel: providerConnectionGroupDisplayLabel(connection),
        groupId: typeof groupId === "string" || typeof groupId === "number" ? String(groupId).trim() : "" };
    });
  const candidates: CanvasModelSearchCandidate[] = [];
  const seen = new Set<string>();
  for (const route of routes) {
    const peers = routes.filter(peer => peer.supplierLabel === route.supplierLabel && peer.groupLabel === route.groupLabel);
    const suffix = route.groupId && peers.some(peer => peer.groupId !== route.groupId) ? ` [分组ID ${route.groupId}]` : "";
    const groupLabel = route.groupLabel.endsWith(suffix) ? route.groupLabel : route.groupLabel + suffix;
    const sameGroup = peers.filter(peer => peer.groupId === route.groupId);
    const supplierKey = JSON.stringify([route.supplier, route.connection.config.supplierId ?? ""]);
    const groupKey = JSON.stringify([route.group, route.groupId]);
    const connectionLabel = sameGroup.length > 1 ? pickerConnectionLabel(route, sameGroup) : undefined;
    const routeText = normalize([route.supplier, route.supplierLabel, route.group, route.groupId, groupLabel, connectionLabel ?? route.name].join(" "));
    for (const model of modelsForConnection(route.connection)) {
      if (!model.id || !model.operations.length || model.metadata?.publicCatalogOnly === true ||
          model.metadata?.catalogMembershipVerified === false || modelCanvasUnavailableReason(model)) continue;
      const normalizedId = normalize(model.id);
      const name = normalize(cleanModelDisplayName(model.name, model.metadata?.priceLabel));
      const modelText = [normalizedId, name, compactModelName(normalizedId), compactModelName(name), tk1688RouteLabel(model)].join(" ");
      const versions = modelVersions(`${normalizedId} ${name}`);
      for (const kind of modelGenerationMediaKinds(model)) {
        if (kind !== "image" && kind !== "video") continue;
        const nodeType = `${kind}-generation` as const;
        const key = JSON.stringify([route.id, model.id, nodeType]);
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({
          key, connectionId: route.id, model, nodeType, normalizedId, versions,
          supplierKey, supplierLabel: route.supplierLabel, groupKey, groupLabel, connectionLabel,
          searchText: `${modelText} ${routeText} ${kind === "image" ? "图像 图片 image" : "视频 video"}`,
        });
      }
    }
  }
  return candidates;
}

export function searchCanvasModels(candidates: readonly CanvasModelSearchCandidate[], query: string): readonly CanvasModelSearchCandidate[] {
  const normalized = normalize(query).trim();
  if (!normalized) return candidates;
  const words = normalized.split(/\s+/u).map(word => [word, compactModelName(word)].filter(Boolean));
  const versions = modelVersions(normalized);
  const matches = candidates.filter(candidate => words.every(spellings => spellings.some(word => candidate.searchText.includes(word))) &&
    versions.every(queryVersion => candidate.versions.some(version => version === queryVersion || version.startsWith(queryVersion + "."))));
  return matches.sort((a, b) => Number(b.normalizedId === normalized) - Number(a.normalizedId === normalized));
}
