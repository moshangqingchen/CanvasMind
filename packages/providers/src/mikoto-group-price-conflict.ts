import type { DiscoveredSupplierGroup } from "./supplier-catalog.js";

const site = "https://api.mikoto.vip";
const record = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const amount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
interface EvidenceContext {
  siteUrl: string;
  checkedAt: string;
  groupCheckedAt?: string;
  channelCheckedAt?: string;
  groupPayload?: unknown;
  channelPayload?: unknown;
}

/** Join two successful reads by official ID, never a channel's stale display name.
 * These raw fields disagree and do not declare a common currency/billing basis.
 * Keep the group explanation visible without turning either value into a charge.
 */
export function applyMikotoGroup16PriceEvidence(groups: DiscoveredSupplierGroup[], context: EvidenceContext): DiscoveredSupplierGroup[] {
  if (context.siteUrl !== site || !Number.isFinite(Date.parse(context.checkedAt))) return groups;
  const rawGroups = record(context.groupPayload)?.data, channels = record(context.channelPayload)?.data;
  if (!Array.isArray(rawGroups) || !Array.isArray(channels)) return groups;
  const exactGroups = rawGroups.map(record).filter(row => row && String(row.id) === "16");
  if (exactGroups.length !== 1) return groups;
  const group = exactGroups[0]!;
  const description = typeof group.description === "string" ? group.description : "";
  const declared = /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:一|每|\/)\s*张/u.exec(description);
  const groupAmount = declared ? Number(declared[1]) : undefined;
  if (!amount(groupAmount) || !/2\.0/u.test(description) || !/2k/iu.test(description) || !/中质量/u.test(description) ||
    group.image_price_2k !== groupAmount) return groups;
  const rows = channels.flatMap(value => {
    const channel = record(value);
    return Array.isArray(channel?.platforms) ? channel.platforms.flatMap(value => {
      const platform = record(value);
      const bindings = Array.isArray(platform?.groups) ? platform.groups.map(record).filter(row => row && String(row.id) === "16") : [];
      if (bindings.length !== 1 || bindings[0]!.peak_rate_enabled === true || !Array.isArray(platform?.supported_models)) return [];
      return platform.supported_models.map(record).filter(row => row?.name === "gpt-image-2").map(model => ({ channel, model }));
    }) : [];
  });
  if (rows.length !== 1) return groups;
  const { channel, model } = rows[0]!, pricing = record(model?.pricing);
  if (!pricing || pricing.billing_mode !== "image" || !amount(pricing.per_request_price) ||
    pricing.intervals !== undefined && (!Array.isArray(pricing.intervals) || pricing.intervals.length > 0)) return groups;
  const groupSourceUrl = `${site}/api/v1/groups/available`, channelSourceUrl = `${site}/api/v1/channels/available`;
  const groupCheckedAt = context.groupCheckedAt ?? context.checkedAt, channelCheckedAt = context.channelCheckedAt ?? context.checkedAt;
  if (![groupCheckedAt, channelCheckedAt].every(value => Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.parse(context.checkedAt))) return groups;
  const groupCurrency = group.currency ?? null, channelCurrency = pricing.currency ?? model?.currency ?? null;
  const consistent = pricing.per_request_price === groupAmount && typeof groupCurrency === "string" &&
    ["USD", "CNY"].includes(groupCurrency) && channelCurrency === groupCurrency;
  const currencyLabel = typeof groupCurrency === "string" ? groupCurrency : "币种未注明";
  const priceLabel = consistent ? `分组说明 ${groupAmount} ${groupCurrency}/张` :
    `分组说明 ${groupAmount}/张（${currencyLabel}）；渠道字段 ${pricing.per_request_price}（价格冲突）`;
  const evidence = {
    supplierSiteUrl: site, supplierGroupId: "16", modelId: "gpt-image-2", checkedAt: context.checkedAt,
    groupSourceUrl, channelSourceUrl, groupCheckedAt, channelCheckedAt, status: consistent ? "consistent" : "conflict",
    groupDescription: description, groupName: group.name,
    rawGroupImagePrices: { image_price_1k: group.image_price_1k, image_price_2k: group.image_price_2k, image_price_4k: group.image_price_4k },
    groupCurrency, channelName: channel?.name, channelDescription: channel?.description,
    rawChannelPricing: { ...pricing },
    interpretation: consistent ? "分组说明与渠道 per_request_price 已明确同额同币种；image_output_price 仍保留其独立字段语义，公布报价不是实扣证据。" :
      "分组说明按张；渠道 per_request_price 与 image_output_price 是不同原字段，当前资料未统一其计费口径，不作为已确认单价或实扣。",
  };
  return groups.map(current => current.supplierGroupId !== "16" || current.details?.stale === true ? current : {
    ...current, models: current.models.map(item => {
      if (item.id !== "gpt-image-2" || item.metadata?.supplierCatalogModelStale === true) return item;
      const metadata = { ...item.metadata };
      delete metadata.officialCatalogPricing;
      delete metadata.supplierPriceConflict;
      return { ...item, priceLabel, metadata: { ...metadata, priceLabel,
        ...(consistent ? { officialCatalogPriceGroupVerified: true, officialCatalogPricing: {
          kind: "per-image", currency: groupCurrency, billingUnit: "image", unitAmount: groupAmount,
          checkedAt: context.checkedAt, sourceUrl: groupSourceUrl, confidence: "exact",
        }, priceStatus: "published" } : { supplierPriceConflict: true, priceStatus: "conflict" }),
        mikotoGroupPriceEvidence: evidence,
        supplierPriceAlternatives: [
          { label: `分组说明 ${groupAmount}/张 · 2K / medium（${currencyLabel}）`, channel: "group.description",
            sourceUrl: groupSourceUrl, checkedAt: groupCheckedAt, supplierGroupId: "16", modelId: item.id,
            rawAmount: groupAmount, rawCurrency: groupCurrency, billingMode: "image",
            fieldPath: "group.description / group.image_price_2k" },
          { label: `渠道 per_request_price=${pricing.per_request_price}（${consistent ? channelCurrency : "原字段，计费口径未统一"}）`, channel: "supported_models.pricing",
            sourceUrl: channelSourceUrl, checkedAt: channelCheckedAt, supplierGroupId: "16", modelId: item.id,
            rawAmount: pricing.per_request_price, rawCurrency: channelCurrency,
            billingMode: "image", fieldPath: "supported_models[gpt-image-2].pricing.per_request_price" },
        ] } };
    }),
  });
}
