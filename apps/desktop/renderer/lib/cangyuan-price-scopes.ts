import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import type { StructuredModelPricing } from "@super-canvas/providers";
import { catalogPriceDescriptor } from "./supplier-catalog-price-merge";
import type { CatalogPriceEntry } from "./catalog-price-observations";

export const cangyuanPricingUrl = "https://ai.cangyuansuanli.cn/api/pricing";
const genericLabel = "按条件/用量计费，详见供应商规则";

export function isCangyuanMidjourneyTariff(pricing: StructuredModelPricing | undefined): pricing is StructuredModelPricing {
  return !!pricing && pricing.sourceUrl === cangyuanPricingUrl && pricing.kind === "tiered" && pricing.currency === "CNY" &&
    pricing.billingUnit === "request" && pricing.confidence === "exact" && Number.isFinite(Date.parse(pricing.checkedAt)) &&
    !!pricing.tiers && ["turbo,fast,relax", "hd-fast-0-0,hd-fast-0-1,hd-fast-1-0,hd-fast-1-1,hd-relax,fast,relax"].includes(pricing.tiers.map(tier => tier.id).join(",")) &&
    pricing.tiers.every(tier => Number.isFinite(tier.price) && tier.price >= 0);
}

/** The saved offer can be newer than every fact in the scheduler's sidecar.
 * Its source, group, operation coverage and original sample time are required. */
export function cangyuanMidjourneyOffer(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined, identity: string) {
  if (!supplier || supplier.id !== connection.config.supplierId || !["name:IMAGE", "name:全模型-无claude/gpt"].includes(identity) ||
      !/^https:\/\/ai\.cangyuansuanli\.cn(?:\/v1)?\/?$/u.test(String(connection.config.baseUrl)) ||
      !/^https:\/\/ai\.cangyuansuanli\.cn\/?$/u.test(supplier.siteUrl)) return;
  const group = supplier.catalog.groups.find(group => group.supplierGroupId === undefined && `name:${group.id}` === identity);
  if (!group || group.source !== "catalog" || group.status !== "available" || group.details?.stale === true) return;
  const row = group.models.find(model => model.id === "midjourney");
  if (!row || row.metadata?.supplierCatalogModelStale === true || row.metadata?.priceStatus !== "published" ||
      row.metadata?.supplierPriceConflict === true || row.metadata?.customBilling === true || row.metadata?.priceSource !== "supplier-catalog") return;
  const pricing = catalogPriceDescriptor(row).pricing, proof = pricing?.evidence;
  if (!isCangyuanMidjourneyTariff(pricing) || !proof?.sourceKey || proof.status !== "published" || proof.sourceUrl !== cangyuanPricingUrl ||
      proof.checkedAt !== pricing.checkedAt || proof.dependencies?.supplierGroup !== group.id || proof.dependencies.requestCount !== 1 ||
      !proof.operations?.includes("image.generate") || !proof.operations.includes("image.edit")) return;
  return { pricing, sourceKey: proof.sourceKey, label: row.priceLabel };
}

export function legacyMidjourneyPrice(entry: CatalogPriceEntry): boolean {
  return entry.modelId === "midjourney" && entry.sourceUrl === cangyuanPricingUrl && entry.conditionKey === "tariff" &&
    !entry.pricing && entry.label === genericLabel && (!entry.operation || entry.operation === "image.generate") &&
    (entry.scopePriority ?? 0) <= 1 && !entry.conflict && !entry.unpublishedCycles && entry.status !== "explicit-unpublished" &&
    !Object.keys(entry.conditionStates ?? {}).length;
}

/** Earlier readers projected the same public catalog as generation-only before
 * reporting both operations. Keep other sources, scopes and withdrawals intact. */
export function currentCangyuanPriceScopes(entries: CatalogPriceEntry[], pricing: StructuredModelPricing | undefined): CatalogPriceEntry[] {
  if (!pricing || pricing.currency !== "CNY" || pricing.sourceUrl !== cangyuanPricingUrl ||
      !entries.every(entry => entry.sourceUrl === cangyuanPricingUrl && !entry.conflict && !entry.unpublishedCycles &&
        entry.status !== "explicit-unpublished" && !Object.keys(entry.conditionStates ?? {}).length)) return entries;
  return entries.filter(entry => {
    if (legacyMidjourneyPrice(entry) && isCangyuanMidjourneyTariff(pricing) && Date.parse(entry.checkedAt) < Date.parse(pricing.checkedAt))
      return false;
    if (!["doubao-seedream-5-5", "gpt-image-2.6-x"].includes(entry.modelId) || entry.status !== "unknown" || entry.operation !== "image.generate" ||
        entry.conditionKey !== "tariff" || entry.pricing && (entry.pricing.kind !== pricing.kind || entry.pricing.unitAmount !== pricing.unitAmount ||
          entry.pricing.currency !== pricing.currency || entry.pricing.tiers?.length) ||
        entry.label !== genericLabel && !(pricing.kind === "per-image" && entry.label === `default ¥${pricing.unitAmount}/张`)) return true;
    return !entries.some(next => !next.operation && next.sourceKey === entry.sourceKey && next.modelId === entry.modelId &&
      next.conditionKey === entry.conditionKey && next.status === "published" && Date.parse(next.checkedAt) > Date.parse(entry.checkedAt));
  });
}
