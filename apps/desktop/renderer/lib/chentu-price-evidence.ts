import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";
import { isChentuFullParameterImage26PriceGroup } from "@super-canvas/providers/catalog-pricing";
import type { CatalogModelPriceEvidence } from "./catalog-price-observations";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

const sourceUrl = "https://tu.988236.xyz/api/pricing";

function publishedTariff(metadata: ModelDescriptor["metadata"], group: string, modelId: string) {
  const evidence = metadata?.catalogPriceEvidence as CatalogModelPriceEvidence | undefined;
  if (metadata?.supplierPriceGroup !== group || metadata.officialCatalogPriceGroupVerified !== true ||
      metadata.priceSource !== "supplier-catalog" || metadata.priceStatus !== "published" || metadata.supplierPriceConflict ||
      metadata.customBilling || metadata.source === "manual" || metadata.source === "paid-test" || metadata.protocolEvidence === "paid-test" ||
      evidence?.schemaVersion !== 1 || evidence.status !== "published" || !Array.isArray(evidence.entries) || evidence.entries.length !== 1) return;
  const entry = evidence.entries[0];
  if (entry?.status !== "published" || entry.modelId !== modelId || entry.sourceUrl !== sourceUrl || !entry.sourceKey ||
      entry.conditionKey !== "tariff" || entry.operation || entry.conflict || entry.unpublishedCycles !== 0 ||
      entry.label !== metadata.priceLabel || entry.checkedAt !== metadata.priceCheckedAt || !Number.isFinite(Date.parse(entry.checkedAt))) return;
  return entry;
}

/** Restore the missing structure in pre-update published rows only when the
 * Key and the group still carry the same receipt and its prior numeric tariff. */
export function recoverChentuPublishedRequestPrice(model: ModelDescriptor, group: string,
  catalogModel: SupplierCatalogDiscovery["groups"][number]["models"][number]): ModelDescriptor {
  if (!isChentuFullParameterImage26PriceGroup(model.id, group) || model.pricing ||
      catalogModel.id !== model.id || catalogModel.metadata?.supplierCatalogModelStale === true ||
      catalogModel.metadata?.chentuCatalogPricingGroupRatioMissing === true || model.metadata?.chentuCatalogPricingGroupRatioMissing === true) return model;
  const current = publishedTariff(model.metadata, group, model.id), catalog = publishedTariff(catalogModel.metadata, group, model.id);
  if (!current || !catalog || catalog.sourceKey !== current.sourceKey || catalog.checkedAt !== current.checkedAt ||
      catalog.label !== current.label || !Array.isArray(catalog.history)) return model;
  // A catalog updated before the Key projection may already hold the numeric
  // tariff. Older snapshots only retained that structure in this price history.
  const structured = (catalogModel as { pricing?: ModelDescriptor["pricing"] }).pricing ??
    catalogModel.metadata?.officialCatalogPricing as ModelDescriptor["pricing"];
  const previous = structured ?? catalog.history.at(-1)?.pricing;
  if (structured && (structured.checkedAt !== catalog.checkedAt || structured.evidence?.status === "retained")) return model;
  if (previous?.kind !== "per-request" || previous.currency !== "CNY" || previous.sourceUrl !== sourceUrl || previous.confidence !== "exact" ||
      previous.billingUnit && previous.billingUnit !== "request" || previous.tiers?.length || previous.timeMultipliers?.length || previous.validUntil ||
      previous.inputPerMillion !== undefined || previous.outputPerMillion !== undefined || previous.imageOutputPerMillion !== undefined ||
      previous.evidence?.operations?.length || previous.evidence?.frameworkKey || Object.keys(previous.evidence?.dependencies ?? {}).length ||
      previous.evidence?.sourceKey && !["legacy", current.sourceKey].includes(previous.evidence.sourceKey) ||
      !Number.isFinite(Date.parse(previous.checkedAt)) || Date.parse(previous.checkedAt) > Date.parse(current.checkedAt) ||
      typeof previous.unitAmount !== "number" || !Number.isFinite(previous.unitAmount) || previous.unitAmount < 0) return model;
  const unitAmount = Number(previous.unitAmount.toPrecision(10));
  if (current.label !== `¥${unitAmount}/请求`) return model;
  return { ...model, pricing: { kind: "per-request", currency: "CNY", unitAmount, confidence: "exact", sourceUrl, checkedAt: current.checkedAt,
    evidence: { status: "published", sourceUrl, sourceKey: current.sourceKey, checkedAt: current.checkedAt } } };
}

/** Old automatic groupRatio=1 values also came from an implicit fallback. */
export function chentuPriceHasGroupEvidence(value: unknown, group: string | undefined): boolean {
  const model = object(value), metadata = object(model.metadata);
  if (!group || (metadata.supplierPriceGroup ?? metadata.modelGroup ?? metadata.catalogGroup) !== group) return false;
  if (["manual", "generated-result"].includes(String(metadata.priceSource))) return true;
  const pricing = object(model.pricing ?? metadata.officialCatalogPricing);
  return metadata.officialCatalogPriceGroupVerified === true && pricing.sourceUrl === "https://tu.988236.xyz/api/pricing";
}
