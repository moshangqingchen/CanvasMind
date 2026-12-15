import type { ModelDescriptor, StructuredModelPricing, StructuredPriceTier, SupplierCatalogDiscovery } from "@super-canvas/providers";
import type { CatalogModelPriceEvidence, CatalogPriceEntry } from "./catalog-price-observations";
import samples from "./fixtures/miaowu-image-tariffs-20261123.json";
import updatedSeedream from "./fixtures/miaowu-seedream-20261202.json";

const site = "https://api.miaowuai.store", publicUrl = site + "/api/pricing";
const schemaUrl = (id: string) => site + "/v1/dream/model_schema?model=" + encodeURIComponent(id);
const currentTiers = (pricing: StructuredModelPricing) => pricing.tiers?.filter(tier => tier.evidence?.status !== "retained") ?? [];
function simpleResolutionRules(tiers: StructuredPriceTier[]) {
  return tiers.length > 0 && new Set(tiers.map(t => t.value)).size === tiers.length && tiers.every(t => t.dimension === "resolution" &&
    typeof t.value === "string" && !!t.value && !t.conditions && !t.otherwise && !t.conditionMode &&
    Number.isFinite(t.price) && t.price >= 0 && Object.keys(t).every(k => ["id", "label", "dimension", "value", "price", "evidence"].includes(k)));
}
export function matchedMiaowuImageTariff(id: string, catalog: StructuredModelPricing, schema: StructuredModelPricing, exchangeRate: unknown) {
  if (catalog.sourceUrl !== publicUrl || schema.sourceUrl !== schemaUrl(id) || ![catalog,schema].every(p => p.kind === "per-request" &&
      p.billingUnit === "request" && p.confidence === "exact" && p.evidence?.status !== "retained" && Number.isFinite(Date.parse(p.checkedAt))) ||
      schema.currency !== "CNY" || !["CNY","USD"].includes(catalog.currency)) return;
  const factor = catalog.currency === "CNY" ? 1 : exchangeRate;
  if (typeof factor !== "number" || !Number.isFinite(factor) || factor <= 0) return;
  const p = currentTiers(catalog), s = currentTiers(schema);
  if (!simpleResolutionRules(p) || !simpleResolutionRules(s) || p.length !== s.length ||
      [catalog, schema].some(quote => Object.keys(quote).some(key => !["kind", "currency", "billingUnit", "tiers", "unitAmount",
        "sourceUrl", "checkedAt", "confidence", "evidence"].includes(key)) ||
        quote.unitAmount !== undefined && quote.unitAmount !== Math.max(...currentTiers(quote).map(tier => tier.price)))) return;
  if (!s.every(row => {
    const quoted = p.find(t => t.value === row.value);
    return quoted && (row.price === 0 ? quoted.price === 0 : Math.abs(row.price - quoted.price * factor) <= row.price * 1e-10);
  })) return;
  // Public rates cover the full model. The schema independently confirms the
  // displayed currency for precisely the same resolution rules.
  const checkedAt = Date.parse(catalog.checkedAt) < Date.parse(schema.checkedAt) ? catalog.checkedAt : schema.checkedAt;
  const pricing: StructuredModelPricing = { kind: "per-request", billingUnit: "request", currency: "CNY", checkedAt, sourceUrl: publicUrl, confidence: "exact",
    tiers: s.map(t => ({ id: String(t.value), label: String(t.value), dimension: "resolution", value: t.value, price: t.price })) };
  return { pricing, priceLabel: pricing.tiers!.map(t => `${t.value} ¥${t.price}/次`).join(" · ") };
}
function clean(entry: CatalogPriceEntry, id: string) {
  return entry?.modelId === id && entry.conditionKey === "tariff" && entry.status === "published" && !entry.conflict && !entry.unpublishedCycles &&
    !Object.keys(entry.conditionStates ?? {}).length && !!entry.sourceKey && Number.isFinite(Date.parse(entry.checkedAt));
}
/** Reconcile only the independent public and same-Key schema receipts. Any
 * third source, withdrawal, differing unit/rate/condition remains a conflict. */
export function matchedMiaowuImageEntries(id: string, entries: CatalogPriceEntry[]) {
  if (entries.length !== 2 || !entries.every(e => clean(e, id))) return;
  const offer = entries.find(e => e.sourceUrl === publicUrl && !e.operation);
  const schema = entries.find(e => e.sourceUrl === schemaUrl(id) && e.operation === "image.generate");
  if (!offer?.pricing || !schema?.pricing) return;
  const matched = matchedMiaowuImageTariff(id, offer.pricing, schema.pricing, schema.billingMetadata?.miaowuSchemaUsdExchangeRate);
  if (matched) return { ...matched, sourceKey: offer.sourceKey, schemaCheckedAt: schema.pricing.checkedAt };
}

type GroupModel = SupplierCatalogDiscovery["groups"][number]["models"][number] & { pricing?: StructuredModelPricing };
type Sample = typeof samples.rows[keyof typeof samples.rows];
function publishMatchedTariff(model: ModelDescriptor, matched: NonNullable<ReturnType<typeof matchedMiaowuImageTariff>>,
  sourceKey: string, schemaCheckedAt: string): ModelDescriptor {
  const metadata: Record<string, unknown> = { ...model.metadata, priceLabel: matched.priceLabel, priceStatus: "published",
    priceCheckedAt: matched.pricing.checkedAt, priceSourceUrl: publicUrl, miaowuSchemaPriceSourceUrl: schemaUrl(model.id), miaowuSchemaPriceCheckedAt: schemaCheckedAt };
  delete metadata.supplierPriceConflict;
  return { ...model, pricing: { ...matched.pricing, evidence: { status: "published", checkedAt: matched.pricing.checkedAt, sourceUrl: publicUrl, sourceKey } }, metadata };
}
export function recoverMiaowuImageTariff(model: ModelDescriptor, group: string, catalogModel: GroupModel): ModelDescriptor {
  const md = model.metadata, id = model.id;
  const cd = catalogModel.metadata, evidence = md?.catalogPriceEvidence as CatalogModelPriceEvidence | undefined;
  const savedPublic = cd?.miaowuCatalogPricing as StructuredModelPricing | undefined;
  const expandedSeedream = id === updatedSeedream.id && savedPublic?.tiers?.some(tier => tier.value === "1080p");
  const row = expandedSeedream ? updatedSeedream : (samples.rows as Record<string, Sample>)[id];
  const catalogCheckedAt = expandedSeedream ? updatedSeedream.catalogCheckedAt : samples.catalogCheckedAt;
  if (!row || group !== row.group || catalogModel.id !== id || catalogModel.capability !== "image" || md?.marketplaceGroup !== group ||
      model.pricing || !model.operations.includes("image.generate") || md.priceSource !== "supplier-catalog" || md.priceStatus !== "conflict" ||
      md.supplierPriceConflict !== true || md.customBilling || md.supplierPriceAlternatives || md.measuredPrice || md.catalogLegacyMeasuredPrice ||
      Array.isArray(md.catalogMeasuredPrices) && md.catalogMeasuredPrices.length || ["manual", "paid-test"].includes(String(md.source)) ||
      md.protocolEvidence === "paid-test" || !cd || cd.supplierPriceConflict || cd.supplierCatalogModelStale || cd.officialCatalogPriceGroupVerified !== true ||
      evidence?.schemaVersion !== 1 || evidence.entries?.length !== 2 || !evidence.entries.every(e => clean(e, id) && !e.pricing) ||
      Array.isArray(md.catalogUnavailablePriceOperations) && md.catalogUnavailablePriceOperations.length ||
      md.imageSchemaStatus !== "live" || md.imageSchemaStale === true || md.imageSchemaSourceUrl !== schemaUrl(id) ||
      !row.display.rules.every(r => row.resolutions.includes(r.size)) || row.display.unit !== "per_call" || row.public.unit !== "per_call") return model;
  const offer = evidence.entries.find(e => e.sourceUrl === publicUrl && !e.operation);
  const schema = evidence.entries.find(e => e.sourceUrl === schemaUrl(id) && e.operation === "image.generate");
  if (!offer || !schema || !savedPublic || savedPublic.sourceUrl !== publicUrl ||
      !Array.isArray(row.resolutions) || row.resolutions.length !== row.display.rules.length) return model;
  const savedSchema = catalogModel.pricing;
  const current = savedSchema && cd.marketplaceGroup === group && cd.imageSchemaStatus === "live" && !cd.imageSchemaStale &&
    cd.imageSchemaSourceUrl === schemaUrl(id) && cd.imageSchemaCheckedAt === savedSchema.checkedAt
    ? matchedMiaowuImageTariff(id, savedPublic, savedSchema, cd.miaowuSchemaUsdExchangeRate) : undefined;
  if (savedSchema?.sourceUrl === schemaUrl(id) && !current) return model;
  // Complete saved receipts can supersede both label-only observations. If
  // one observation is newer, each stored tier must also match the later audit.
  if (current && savedSchema && Date.parse(savedPublic.checkedAt) > Date.parse(offer.checkedAt) &&
      Date.parse(savedSchema.checkedAt) > Date.parse(schema.checkedAt))
    return publishMatchedTariff(model, current, offer.sourceKey, savedSchema.checkedAt);
  if (Date.parse(offer.checkedAt) > Date.parse(catalogCheckedAt) || Date.parse(schema.checkedAt) > Date.parse(row.schemaCheckedAt)) return model;
  const make = (rules: typeof row.display.rules, currency: string, url: string, checkedAt: string): StructuredModelPricing => ({
    kind: "per-request", billingUnit: "request", currency, checkedAt, sourceUrl: url, confidence: "exact",
    tiers: rules.map(({size,price}) => ({ id: size, label: size, dimension: "resolution", value: size, price })) });
  const display = make(row.display.rules, "CNY", schemaUrl(id), row.schemaCheckedAt);
  const native = make(row.public.rules, "USD", publicUrl, catalogCheckedAt);
  const matched = matchedMiaowuImageTariff(id, native, display, row.dollarExchange * samples.groupRatio);
  if (!matched || !matchedMiaowuImageTariff(id, savedPublic, display, row.dollarExchange)) return model;
  const publicLabel = currentTiers(savedPublic).map(t => `${t.value} ${savedPublic.currency === "USD" ? "$" : "¥"}${Number(t.price.toPrecision(12))}/次`).join(" · ");
  const newerPublic = current && savedSchema && Date.parse(savedPublic.checkedAt) > Date.parse(offer.checkedAt) &&
    Date.parse(savedPublic.checkedAt) <= Date.parse(catalogCheckedAt) &&
    matchedMiaowuImageTariff(id, native, savedSchema, row.dollarExchange);
  if (!newerPublic && (savedPublic.checkedAt !== offer.checkedAt || offer.label !== publicLabel)) return model;
  const values = [...new Set(row.display.rules.map(r => r.price))].sort((a,b) => a-b);
  const schemaLabel = `¥${values.length === 1 ? values[0] : values[0] + "–" + values.at(-1)}/次`;
  if (schema.label !== schemaLabel || md.imageSchemaSourceUrl !== schema.sourceUrl) return model;
  return publishMatchedTariff(model, matched, offer.sourceKey, row.schemaCheckedAt);
}
