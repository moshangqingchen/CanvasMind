import type { ModelDescriptor, ProviderOperation, StructuredModelPricing, SupplierCatalogDiscovery } from "@super-canvas/providers";
import { imageCatalogTariff, catalogPriceLabel } from "@super-canvas/providers/catalog-pricing";
import { cangyuanSeedream55PriceLabel } from "@super-canvas/providers/cangyuan-current-models";
import { cangyuanPricingUrl, currentCangyuanPriceScopes } from "./cangyuan-price-scopes";
import type { CatalogModelPriceEvidence } from "./catalog-price-observations";
import samples from "./fixtures/image-tariffs-20261123.json";

type GroupModel = SupplierCatalogDiscovery["groups"][number]["models"][number];
type PriceSample = { checkedAt: string; groupRatios: Record<string, number>; rows: Record<string, Record<string, unknown>> };
const audited: Record<string, PriceSample> = samples;
const canonicalLabel = (label: unknown) => typeof label === "string" ? label.replace(/￥/gu, "¥").replace(/\s+/gu, "")
  .replace(/([¥$])(\d+(?:\.\d+)?)(?=\/)/gu, (_, symbol: string, amount: string) => symbol + String(Number(amount))) : "";
// Compare the full billing rule, including ordered predicates and fallback
// branches. Independent observations legitimately have different timestamps.
function tariffSignature(pricing: StructuredModelPricing): string {
  return JSON.stringify(pricing, (key, value: unknown) => {
    if (["checkedAt", "sourceUrl", "confidence", "evidence"].includes(key)) return undefined;
    if (value && typeof value === "object" && !Array.isArray(value))
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    return value;
  });
}
const sourceKeys = (metadata: ModelDescriptor["metadata"], id: string, sourceUrl: string, duplicate = false) => {
  const evidence = metadata?.catalogPriceEvidence as CatalogModelPriceEvidence | undefined;
  if (metadata?.priceSource !== "supplier-catalog" || !(metadata.priceStatus === "published" && !metadata.supplierPriceConflict ||
        duplicate && metadata.priceStatus === "conflict" && metadata.supplierPriceConflict === true) || metadata.customBilling ||
      metadata.supplierPriceAlternatives || metadata.measuredPrice || metadata.catalogLegacyMeasuredPrice ||
      Array.isArray(metadata.catalogMeasuredPrices) && metadata.catalogMeasuredPrices.length ||
      metadata.source === "manual" || metadata.source === "paid-test" || metadata.protocolEvidence === "paid-test" ||
      evidence?.schemaVersion !== 1 || evidence.status !== "published" || !Array.isArray(evidence.entries) || !evidence.entries.length) return [];
  return evidence.entries.every(entry => entry?.modelId === id && entry.sourceUrl === sourceUrl && entry.sourceKey && (entry.status === "published" || duplicate && entry.status === "unknown") && !Object.keys(entry.conditionStates ?? {}).length &&
    !entry.conflict && (!entry.operation || entry.operation.startsWith("image.")) && entry.conditionKey === "tariff" && entry.unpublishedCycles === 0 && Number.isFinite(Date.parse(entry.checkedAt)))
    ? evidence.entries : [];
};

/** Rebuild the legacy label-only projection from raw, dated official rows. A
 * label by itself supplies neither billing unit nor the model/group tariff. */
export function recoverSavedImageCatalogTariff(model: ModelDescriptor, group: string, catalogModel: GroupModel,
  site: string | undefined, staleGroup: boolean): ModelDescriptor {
  const origin = (site ?? "").replace(/(?:\/v1)?\/?$/u, ""), sample = audited[origin];
  if (!sample || model.pricing || !model.operations.some(operation => operation.startsWith("image.")) ||
      model.id !== catalogModel.id || catalogModel.capability !== "image" || model.metadata?.supplierPriceGroup && model.metadata.supplierPriceGroup !== group ||
      catalogModel.metadata?.supplierPriceGroup && catalogModel.metadata.supplierPriceGroup !== group) return model;
  const row = sample.rows[model.id], multiplier = sample.groupRatios[group], sourceUrl = origin + "/api/pricing";
  if (!row || multiplier === undefined) return model;
  const duplicate = sourceUrl === cangyuanPricingUrl && !staleGroup && catalogModel.metadata?.supplierCatalogModelStale !== true &&
    ["minimax-h3-image", "doubao-seedream-5-5", "gpt-image-2.6-x"].includes(model.id) && model.metadata?.priceStatus === "conflict";
  const original = sourceKeys(model.metadata, model.id, sourceUrl, duplicate), catalog = sourceKeys(catalogModel.metadata, model.id, sourceUrl);
  const savedPricing = catalogModel.metadata?.officialCatalogPricing as StructuredModelPricing | undefined;
  const current = duplicate ? currentCangyuanPriceScopes(original, savedPricing) : original;
  if (!current.length || !catalog.length) return model;
  const currency = origin === "https://genimage.pro" || origin === "https://platform.frimodel.com" ? "USD" : "CNY";
  const tariff = imageCatalogTariff({ ...row, model_name: model.id }, { origin, group, currency, multiplier, checkedAt: sample.checkedAt });
  const retained = staleGroup || catalogModel.metadata?.supplierCatalogModelStale === true ||
    [...original, ...catalog].some(entry => Date.parse(entry.checkedAt) > Date.parse(sample.checkedAt));
  if (!tariff) {
    const dynamic = sourceUrl === cangyuanPricingUrl && row.billing_mode === "tiered_expr" && row.billing_capability === "image" &&
      Array.isArray(row.enable_groups) && row.enable_groups.includes(group) && !row.group_pricing &&
      cangyuanSeedream55PriceLabel(model.id, row.billing_expr, multiplier);
    const valid = (entry: typeof current[number]) => entry.status === "published" && (entry.label === dynamic || entry.label === "按条件/用量计费，详见供应商规则");
    if (!dynamic || retained || !current.every(valid) || !catalog.every(valid) || !current.some(a => catalog.some(b => a.sourceKey === b.sourceKey))) return model;
    return { ...model, metadata: { ...model.metadata, priceLabel: dynamic, priceCheckedAt: sample.checkedAt, priceSourceUrl: sourceUrl,
      cangyuanConditionalPriceSource: sourceUrl, cangyuanConditionalPriceCheckedAt: sample.checkedAt, cangyuanConditionalPriceGroup: group,
      cangyuanConditionalPriceMultiplier: multiplier, cangyuanConditionalPriceExpression: row.billing_expr } };
  }
  // v0.2.152's generic reader could format n-based expressions as /请求.
  // Reproduce its full label to check the same rates and conditions, then use
  // the raw expression, rather than that old suffix, to select the billing unit.
  const labels = new Set([tariff.priceLabel, catalogPriceLabel(row, { newApi: true, multiplier, currency })].map(canonicalLabel));
  // The legacy dedicated Cangyuan image reader assigned /张 to call-based
  // rows. The current official raw unit and the unchanged numeric rate must agree.
  if (origin === "https://ai.cangyuansuanli.cn" && row.request_unit === "call" && tariff.pricing.kind === "per-request")
    labels.add(canonicalLabel(tariff.priceLabel.replace("/请求", "/张")));
  const numericMatch = duplicate && savedPricing?.sourceUrl === sourceUrl && catalogModel.metadata?.officialCatalogPriceGroupVerified === true &&
    tariffSignature(savedPricing) === tariffSignature(tariff.pricing);
  if (duplicate && savedPricing && !numericMatch) return model;
  const matches = (entry: typeof current[number]) => entry.status === "published" && (entry.label
    ? labels.has(canonicalLabel(entry.label)) : numericMatch);
  if (!current.every(matches) || !catalog.every(matches) || !duplicate && !labels.has(canonicalLabel(model.metadata?.priceLabel))) return model;
  const seen = current.find(entry => catalog.some(offer => offer.sourceKey === entry.sourceKey &&
    (!entry.operation || !offer.operation || offer.operation === entry.operation) && canonicalLabel(offer.label) === canonicalLabel(entry.label)));
  if (!seen) return model;
  const nowHistorical = [...current, ...catalog].some(entry => Date.parse(entry.checkedAt) > Date.parse(sample.checkedAt));
  if (nowHistorical && (!current.every(entry => canonicalLabel(entry.label) === canonicalLabel(tariff.priceLabel)) ||
      !catalog.every(entry => canonicalLabel(entry.label) === canonicalLabel(tariff.priceLabel)))) return model;
  if (duplicate && (retained || original.some(e => e.status !== "published" && current.includes(e)))) return model;
  const checkedAt = sample.checkedAt;
  const operations = current.every(entry => !!entry.operation)
    ? [...new Set(current.map(entry => entry.operation as ProviderOperation))] : undefined;
  const metadata = { ...model.metadata };
  if (duplicate) {
    delete metadata.supplierPriceConflict;
    if (Array.isArray(metadata.catalogUnavailablePriceOperations)) {
      const superseded = original.filter(entry => !current.includes(entry)).map(entry => entry.operation);
      if (metadata.catalogUnavailablePriceOperations.some(operation => !superseded.includes(operation))) return model;
      metadata.catalogUnavailablePriceOperations = [];
    }
  }
  return { ...model, pricing: { ...tariff.pricing, checkedAt, evidence: {
    status: retained ? "retained" : "published", sourceUrl, sourceKey: seen.sourceKey, checkedAt, ...(operations ? { operations } : {}) } },
    metadata: { ...metadata, priceLabel: tariff.priceLabel + (retained ? "（上次价格）" : ""), priceStatus: retained ? "partial" : "published",
      priceCheckedAt: checkedAt, priceSourceUrl: sourceUrl } };
}
