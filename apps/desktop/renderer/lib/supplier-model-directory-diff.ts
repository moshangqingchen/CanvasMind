import type { ModelDescriptor } from "@super-canvas/providers";
import { remainingVideoModel } from "@super-canvas/providers/remaining-video-contracts";
import { modelSupportsGenerationMedia } from "@super-canvas/providers/model-media";
import type { ProviderConnectionView } from "./client-api";
import { supplierOwnsConnection, type SupplierCatalogModel, type SupplierRecord } from "./client-suppliers";
import { providerConnectionGroup } from "./provider-connection-options";
import type { GenerationNodeType } from "./graph-ui";
import { displayPriceLabel } from "./model-display";
import { catalogModelVisible, connectionModelScopeIdentity } from "./model-product-scope";

export const CATALOG_ONLY_MODEL_REASON = "官网已列出 · 当前 Key 未返回";
export const CATALOG_UNCONFIRMED_MODEL_REASON = "官网已列出 · Key 目录待确认";

export interface SupplierModelDirectoryDiff {
  catalogCount: number;
  keyCount: number;
  sharedCount: number;
  catalogOnlyIds: string[];
  keyOnlyIds: string[];
}
export function supplierModelDirectoryDiff(keyModels: readonly { id: string }[], catalogModels: readonly { id: string }[]): SupplierModelDirectoryDiff {
  const key = new Set(keyModels.map(model => model.id));
  const catalog = new Set(catalogModels.map(model => model.id));
  return { catalogCount: catalog.size, keyCount: key.size,
    sharedCount: [...catalog].filter(id => key.has(id)).length,
    catalogOnlyIds: [...catalog].filter(id => !key.has(id)), keyOnlyIds: [...key].filter(id => !catalog.has(id)) };
}

export interface CatalogPickerDirectory extends SupplierModelDirectoryDiff {
  models: ModelDescriptor[];
  keyConfirmed: boolean;
  catalogStale: boolean;
}

export function supplierCatalogDisplayPrice(model: SupplierCatalogModel): string {
  const old = model.metadata?.supplierCatalogModelStale === true;
  const label = displayPriceLabel(model.priceLabel, old ? "partial" : model.metadata?.priceStatus);
  return old && typeof model.priceLabel === "string" && model.priceLabel.trim() && model.priceLabel.trim() !== "价格未公布"
    ? `${label.replace(/（上次价格）$/u, "")}（上次价格）` : label;
}

function displayDescriptor(model: SupplierCatalogModel, keyConfirmed: boolean, group: string): ModelDescriptor {
  const metadata = model.metadata ?? {};
  const previousPrice = metadata.supplierCatalogModelStale === true;
  const pricing = metadata.supplierPriceConflict === true || metadata.sub2apiPlazaPricingIncomplete === true || metadata.weaiLegacyPricingIncomplete === true || metadata.miaowuCatalogPricingIncomplete === true || metadata.chuangxiangCatalogPricingIncomplete === true || metadata.jiasuCatalogPricingIncomplete === true || metadata.jijiuCatalogPricingIncomplete === true ? undefined : (metadata.secureSkillCatalogPricing ?? metadata.chuangxiangCatalogPricing ?? metadata.tk1688Pricing ??
    metadata.weaiLegacyPricing ?? metadata.sub2apiPlazaPricing ?? metadata.miaowuCatalogPricing ?? metadata.hangCatalogPricing ?? metadata.officialCatalogPricing) as ModelDescriptor["pricing"];
  const descriptor: ModelDescriptor = { id: model.id, name: model.name || model.id, operations: [],
    parameters: Array.isArray(model.parameters) ? model.parameters : [],
    inputKinds: model.inputKinds, outputKinds: model.outputKinds, limits: model.limits,
    pricing,
    metadata: { ...metadata, catalogCapability: model.capability,
      ...((model.priceLabel || previousPrice) ? { priceLabel: supplierCatalogDisplayPrice(model) } : {}),
      ...(previousPrice ? { priceStatus: "partial", priceCheckedAt: pricing?.checkedAt || metadata.supplierCatalogPriceCheckedAt } : {}),
      canvasRunnable: false, canvasUnavailableReason: keyConfirmed ? CATALOG_ONLY_MODEL_REASON : CATALOG_UNCONFIRMED_MODEL_REASON,
      publicCatalogOnly: true, parameterControlsUnavailable: true, imageCapabilitiesVerifiedAt: undefined } };
  // The public record has this supplier's exact parameter schema. Use its
  // existing contract parser for display while preserving the Key boundary.
  const declared = model.capability === "video" && (metadata.jiasuCatalogRecord || metadata.jiasuApiParameters)
    ? remainingVideoModel("jiasu", model.id, descriptor, { group })
    : model.capability === "video" && model.id === "muse-video" && metadata.supplierPricePlatform === "muse" &&
        metadata.catalogGenerationDeclarationSource === "official-price-page"
      ? remainingVideoModel("secure", model.id, descriptor, { group }) : undefined;
  return declared ? { ...descriptor, parameters: declared.parameters, limits: declared.limits,
    inputKinds: declared.inputKinds, metadata: { ...declared.metadata, ...descriptor.metadata } } : descriptor;
}

/** A display sidecar only. Public rows never become runtime options or Key permissions. */
export function catalogPickerDirectory(connection: ProviderConnectionView | undefined, suppliers: readonly SupplierRecord[],
  keyModels: readonly ModelDescriptor[], nodeType: GenerationNodeType | null, keyConfirmed: boolean,
  catalogReadFailed = false): CatalogPickerDirectory | undefined {
  if (!connection || !nodeType || connection.provider === "fake" || connection.provider === "cli") return undefined;
  const supplier = suppliers.find(item => item.state?.visibility !== "deleted" && supplierOwnsConnection(item, connection));
  if (!supplier) return undefined;
  const officialGroupId = String(connection.config.accountKeyGroupId ?? "");
  const accountGroup = typeof connection.config.accountKeyGroup === "string" ? connection.config.accountKeyGroup.trim() : "";
  const groups = /^\d+$/u.test(officialGroupId)
    ? supplier.catalog.groups.filter(item => item.supplierGroupId === officialGroupId)
    : supplier.catalog.groups.filter(item => item.id === (accountGroup || providerConnectionGroup(connection)));
  const currentGroups = groups.filter(item => item.status !== "missing" && item.details?.stale !== true);
  // Names can be reused or changed. A known Key binding is authoritative,
  // and ambiguous group identities cannot supply another group's price.
  const group = currentGroups.length === 1 ? currentGroups[0] : groups.length === 1 ? groups[0] : undefined;
  if (!group || group.source === "manual" || group.status === "missing") return undefined;
  const kind = nodeType === "image-generation" ? "image" : nodeType === "video-generation" ? "video" : "music";
  const catalog = group.models.filter(model => catalogModelVisible(model, { modelId: model.id, supplierId: supplier.id,
    sourceId: supplier.state?.sourceId, sourceUrl: supplier.apiUrl, groupId: group.supplierGroupId ?? group.id }, { audioVisible: true }))
    .map(model => displayDescriptor(model, keyConfirmed, group.id)).filter(model => modelSupportsGenerationMedia(model, kind));
  const key = keyModels.filter(model => catalogModelVisible(model, connectionModelScopeIdentity(connection, model.id), { audioVisible: true }) &&
    modelSupportsGenerationMedia(model, kind));
  const diff = supplierModelDirectoryDiff(key, catalog);
  const missing = new Set(diff.catalogOnlyIds);
  return { ...diff, models: catalog.filter(model => missing.has(model.id)), keyConfirmed,
    catalogStale: catalogReadFailed || !["live", "empty"].includes(supplier.scanStatus) || supplier.scanComplete === false ||
      group.details?.stale === true };
}
