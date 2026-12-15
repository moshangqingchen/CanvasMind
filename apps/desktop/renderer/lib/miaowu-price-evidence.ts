const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** An old ratio=1 alone is not evidence: earlier builds defaulted missing ratios. */
export function miaowuPriceHasGroupEvidence(value: unknown, group: string | undefined): boolean {
  const model = object(value), metadata = object(model.metadata);
  const ownGroup = metadata.marketplaceGroup ?? metadata.supplierPriceGroup ?? metadata.catalogGroup;
  if (!group || ownGroup !== group) return false;
  if (["manual", "generated-result"].includes(String(metadata.priceSource))) return true;
  if (metadata.officialCatalogPriceGroupVerified === true) return true;
  const pricing = object(model.pricing ?? metadata.miaowuCatalogPricing);
  return /^dream\.(?:image|video)_schema\.pricing_display$/u.test(String(metadata.pricingSource)) &&
    pricing.sourceUrl === `https://api.miaowuai.store/v1/dream/model_schema?model=${encodeURIComponent(String(model.id ?? ""))}`;
}
