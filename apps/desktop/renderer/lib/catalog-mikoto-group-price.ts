import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { applyMikotoGroup16PriceEvidence, parseSupplierKeyGroups, parseSupplierPricingChannels,
  type ModelDescriptor } from "@super-canvas/providers";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { catalogConnectionScopes } from "./catalog-source-plan";
import { catalogPriceDescriptor } from "./supplier-catalog-price-merge";

const site = "https://api.mikoto.vip", groupUrl = `${site}/api/v1/groups/available`, channelUrl = `${site}/api/v1/channels/available`;
type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const pick = (value: unknown, keys: string[]) => Object.fromEntries(keys.filter(key => Object.hasOwn(object(value), key))
  .map(key => [key, structuredClone(object(value)[key])]));
export interface MikotoGroupPriceFragment { kind: "groups" | "channels"; payload: { data: Row[] } }

/** Retain only this exact public price declaration, never account/Key payloads. */
export function mikotoGroupPriceFragment(payload: unknown, sourceUrl: string): MikotoGroupPriceFragment | undefined {
  const rows = array(object(payload).data);
  if (sourceUrl === groupUrl) return { kind: "groups", payload: { data: rows.filter(value => String(object(value).id) === "16")
    .map(value => pick(value, ["id", "name", "description", "currency", "image_price_1k", "image_price_2k", "image_price_4k"])) } };
  if (sourceUrl !== channelUrl) return;
  return { kind: "channels", payload: { data: rows.flatMap(value => {
    const platforms = array(object(value).platforms).flatMap(value => {
      const platform = object(value), groups = array(platform.groups).filter(value => String(object(value).id) === "16")
        .map(value => pick(value, ["id", "name", "peak_rate_enabled"]));
      if (!groups.length) return [];
      const supported_models = array(platform.supported_models).filter(value => object(value).name === "gpt-image-2").map(value => {
        const pricing = pick(object(value).pricing, ["billing_mode", "input_price", "output_price", "image_output_price", "per_request_price", "currency"]);
        if (Object.hasOwn(object(object(value).pricing), "intervals")) pricing.intervals = Array.isArray(object(object(value).pricing).intervals)
          ? array(object(object(value).pricing).intervals).map(value => pick(value, ["tier_label", "per_request_price"])) : null;
        return { ...pick(value, ["name", "currency"]), pricing };
      });
      return [{ ...pick(platform, ["platform"]), groups, supported_models }];
    });
    return platforms.length ? [{ ...pick(value, ["name", "description"]), platforms }] : [];
  }) } };
}

function exactConnection(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined): boolean {
  return supplier?.siteUrl === site && /^https:\/\/api\.mikoto\.vip(?:\/v1)?\/?$/u.test(String(connection.config.baseUrl)) &&
    String(connection.config.accountKeyGroupId) === "16" && connection.config.supplierId === supplier.id &&
    typeof supplier.state?.sourceId === "string" && supplier.state.sourceId.trim().length > 0 &&
    connection.config.supplierSourceId === supplier.state?.sourceId;
}
function protectedPrice(model: ModelDescriptor): boolean {
  return model.metadata?.customBilling === true || !!model.metadata?.measuredPrice ||
    ["manual", "generated-result"].includes(String(model.metadata?.priceSource)) ||
    ["manual", "paid-test"].includes(String(model.metadata?.source)) || model.metadata?.protocolEvidence === "paid-test";
}
function copyPrice(model: ModelDescriptor, source: ModelDescriptor): ModelDescriptor {
  const metadata = { ...model.metadata };
  const priceField = (key: string) => /price|pricing|billing/iu.test(key);
  for (const key of Object.keys(metadata)) if (priceField(key)) delete metadata[key];
  for (const [key, value] of Object.entries(source.metadata ?? {})) if (priceField(key)) metadata[key] = structuredClone(value);
  return { ...model, pricing: structuredClone(source.pricing), metadata };
}

/** Only the newest complete pair from this cycle/account is a new observation.
 * A missing/failed half cannot lend the newer timestamp to an older quote. */
export function currentMikotoGroupPrice(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined,
  observations: readonly CatalogReadObservation[], context: { identityEpoch: string; observationCycleId: string; observedAt: string }) {
  if (!exactConnection(connection, supplier)) return;
  const scopes = catalogConnectionScopes(connection, supplier);
  const latest = (url: string) => observations.filter(row => row.receipt.spec.sourceUrl === url &&
    row.receipt.context.identityEpoch === context.identityEpoch && row.receipt.context.observationCycleId === context.observationCycleId &&
    row.receipt.spec.applyScope.supplierId === scopes.apply.supplierId && row.receipt.spec.applyScope.supplierSourceId === scopes.apply.supplierSourceId &&
    row.receipt.spec.authScope.kind === "site-account" && row.receipt.spec.authScope.principalRef === scopes.account.principalRef &&
    row.receipt.spec.authScope.credentialEpoch === scopes.account.credentialEpoch)
    .sort((a, b) => b.receipt.context.dispatchSeq - a.receipt.context.dispatchSeq)[0];
  const group = latest(groupUrl), channel = latest(channelUrl);
  if (!group || !channel || group.receipt.spec.role !== "catalog-offer" || channel.receipt.spec.role !== "price" ||
    ![group, channel].every(row => row.receipt.status === "succeeded" && row.receipt.complete && row.receipt.freshness === "live" &&
    Number.isFinite(Date.parse(row.receipt.checkedAt)) && Date.parse(row.receipt.checkedAt) <= Date.parse(context.observedAt)) ||
    group.facts.mikotoGroupPrice?.kind !== "groups" || channel.facts.mikotoGroupPrice?.kind !== "channels") return;
  const checkedAt = [group.receipt.checkedAt, channel.receipt.checkedAt].sort((a, b) => Date.parse(b) - Date.parse(a))[0]!;
  const groupPayload = group.facts.mikotoGroupPrice.payload, channelPayload = channel.facts.mikotoGroupPrice.payload;
  const groups = parseSupplierKeyGroups(groupPayload, "sub2api", { supplierSiteUrl: site });
  const channels = parseSupplierPricingChannels(channelPayload, undefined, { supplierSiteUrl: site, checkedAt, sourceUrl: channelUrl });
  if (groups?.length !== 1 || groups[0]?.supplierGroupId !== "16" || channels.length !== 1) return;
  const joined = applyMikotoGroup16PriceEvidence([{ ...groups[0], models: channels[0]!.models }], { siteUrl: site, checkedAt,
    groupPayload, channelPayload, groupCheckedAt: group.receipt.checkedAt, channelCheckedAt: channel.receipt.checkedAt });
  const price = joined[0]?.models.find(model => model.id === "gpt-image-2");
  if (!price?.metadata?.mikotoGroupPriceEvidence) return;
  return { model: catalogPriceDescriptor(price), details: groups[0].details, checkedAt };
}

export function applyCatalogMikotoGroupPrice(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined,
  models: ModelDescriptor[], observations: readonly CatalogReadObservation[],
  context: { identityEpoch: string; observationCycleId: string; observedAt: string }): ModelDescriptor[] {
  if (!exactConnection(connection, supplier)) return models;
  const current = currentMikotoGroupPrice(connection, supplier, observations, context);
  const oldModels = array(connection.config.modelCatalogModels).map(catalogPriceDescriptor);
  return models.map(model => {
    if (model.id !== "gpt-image-2") return model;
    const old = oldModels.find(value => value.id === model.id) ?? model;
    if (protectedPrice(old)) return copyPrice(model, old);
    const existing = object(old.metadata?.mikotoGroupPriceEvidence);
    if (!current || Date.parse(String(old.metadata?.priceCheckedAt ?? old.pricing?.checkedAt ?? "")) > Date.parse(current.checkedAt)) {
      return existing.supplierSiteUrl === site && existing.supplierGroupId === "16" && existing.modelId === model.id ? copyPrice(model, old) : model;
    }
    const price = current.model;
    const result = copyPrice(model, { ...price, metadata: { ...price.metadata,
      ...(old.metadata?.catalogPriceEvidence ? { catalogPriceEvidence: old.metadata.catalogPriceEvidence } : {}),
      ...(old.pricing ? { supplierPricePreviousAutomatic: { pricing: old.pricing, priceLabel: old.metadata?.priceLabel,
        checkedAt: old.metadata?.priceCheckedAt ?? old.pricing.checkedAt } } : {}),
      priceSource: "supplier-catalog", priceCheckedAt: current.checkedAt, priceLastAttemptAt: context.observedAt,
      supplierPriceGroupId: "16", supplierPriceGroup: String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? ""),
    } });
    return { ...result, metadata: { ...result.metadata, supplierGroupDescription: object(price.metadata?.mikotoGroupPriceEvidence).groupDescription } };
  });
}
