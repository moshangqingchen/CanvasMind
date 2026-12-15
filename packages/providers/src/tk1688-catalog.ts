import type { ModelDescriptor, ModelParameterDescriptor, StructuredModelPricing } from "./contracts.js";
import { parseProviderModelFacts } from "./model-catalog.js";
import { captureModelOutputEvidence, readModelOutputEvidence } from "./model-product-scope.js";
import { isTk1688ApiUrl } from "./tk1688-model-policy.js";
import { tokenComponentPricing, tokenComponentRate } from "./media-billing.js";
import { normalizeTk1688ImageSizeContract, tk1688DescriptionFacts } from "./tk1688-image-size-contract.js";
import { isTk1688VideoModel, tk1688VideoModel } from "./tk1688-video-contract.js";
import { isTk1688SelfopImageModel, isTk1688SelfopVideoModel, tk1688SelfopImageTier } from "./tk1688-selfop-contract.js";
import { tk1688GrokImageModel } from "./tk1688-grok-image-contract.js";
export { tk1688DescriptionFacts } from "./tk1688-image-size-contract.js";

export const TK1688_MARKETPLACE_URL = "https://tk1688.com/api/marketplace/listings";
export const TK1688_MARKET_URL = "https://tk1688.com/market";
export const TK1688_STATUS_URL = "https://tk1688.com/api/status";
type Row = Record<string, unknown>;
const record = (value: unknown): Row | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
const text = (value: unknown, maximum = 8000) => typeof value === "string" ? value.trim().slice(0, maximum) : "";
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
const money = (value: number) => String(Number(value.toPrecision(10)));
const tiers = ["1K", "2K", "4K"] as const;
const epochTime = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 && value < 8640000000000
  ? new Date(value * 1000).toISOString() : undefined;

/** Exact marketplace identities, sampled 2026-11-11. The public Images
 * document accepts image market names as-is; its video section only covers
 * self-operated Seedance and cannot supply a Grok video contract. */
const TK1688_PENDING_GROK_OFFERS: Readonly<Record<string, "image" | "video">> = {
  "grok-imagine-image-2.0": "image", "grok-imagine-image-quality": "image", "grok-imagine-video": "video",
};

// Base products listed by the image studio. A merchant's per-request unit and
// accepted input modalities alone do not establish image output.
const studioImageProducts = new Set([
  "gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst",
  "gpt-image-2.6", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst",
  "nano-banana", "gemini-3-pro-image", "gemini-3.1-flash-image", "gemini-nano-banana-2.1", "grok-imagine-image",
]);

type PricedModel = { pricing?: StructuredModelPricing; priceLabel?: string; metadata?: Record<string, unknown>; parameters?: readonly ModelParameterDescriptor[]; operations?: ModelDescriptor["operations"] };
const unavailableCnyPrice = "人民币价格暂不可用（汇率未读取）";

/** Use the marketplace's own positive FX rate. This also repairs saved USD
 * catalogs on read; original supplier prices remain evidence, never CNY input. */
export function normalizeTk1688CnyModel<T extends PricedModel>(model: T): T {
  if (model.metadata?.tk1688Catalog !== true) return model;
  model = normalizeTk1688ImageSizeContract(model);
  // The observation pipeline has already joined its exact price/FX receipts.
  // Reusing legacy metadata here would resurrect a withdrawn rate or pair a
  // new base price with an unrelated historical exchange-rate sample.
  if (record(model.metadata?.catalogPriceEvidence)?.schemaVersion === 1) return model;
  const metadata = { ...model.metadata };
  const parameters = model.parameters;
  const candidate = model.pricing ?? record(metadata.tk1688Pricing) as unknown as StructuredModelPricing | undefined;
  const fxValue = number(metadata.tk1688FxRate), fx = fxValue && fxValue > 0 ? fxValue : undefined;
  let pricing = candidate;
  if (candidate?.currency === "USD") {
    metadata.tk1688OriginalPricing ??= { ...candidate };
    const converted = (value: number | undefined) => value === undefined || !fx || !Number.isFinite(value * fx)
      ? undefined : Number((value * fx).toPrecision(10));
    const amounts = [candidate.unitAmount, candidate.inputPerMillion, candidate.outputPerMillion, candidate.imageOutputPerMillion,
      ...(candidate.tiers?.map(tier => tier.price) ?? [])];
    pricing = fx && amounts.every(value => value === undefined || converted(value) !== undefined) ? {
      ...candidate, currency: "CNY", ...(candidate.unitAmount !== undefined ? { unitAmount: converted(candidate.unitAmount)! } : {}),
      ...(candidate.inputPerMillion !== undefined ? { inputPerMillion: converted(candidate.inputPerMillion)! } : {}),
      ...(candidate.outputPerMillion !== undefined ? { outputPerMillion: converted(candidate.outputPerMillion)! } : {}),
      ...(candidate.imageOutputPerMillion !== undefined ? { imageOutputPerMillion: converted(candidate.imageOutputPerMillion)! } : {}),
      ...(candidate.tiers ? { tiers: candidate.tiers.map(tier => ({ ...tier, price: converted(tier.price)! })) } : {}),
    } : undefined;
  }
  const originalLabel = model.priceLabel ?? (typeof metadata.priceLabel === "string" ? metadata.priceLabel : undefined);
  let priceLabel = originalLabel;
  if (originalLabel?.includes("$")) {
    metadata.tk1688OriginalPriceLabel ??= originalLabel;
    priceLabel = fx ? originalLabel.replace(/（¥[^）]*）/gu, "")
      .replace(/\$(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/giu, (_, value: string) => {
        const amount = Number(value) * fx;
        return Number.isFinite(amount) ? `¥${money(amount)}` : unavailableCnyPrice;
      }) : unavailableCnyPrice;
    if (priceLabel.includes("$") || priceLabel.includes(unavailableCnyPrice)) priceLabel = unavailableCnyPrice;
  }
  if (candidate?.currency === "USD" && !pricing) priceLabel = unavailableCnyPrice;
  if (metadata.tk1688Pricing !== undefined) metadata.tk1688Pricing = pricing;
  if (priceLabel !== undefined) metadata.priceLabel = priceLabel;
  metadata.tk1688PriceDisplayCurrency = "CNY";
  if (fx) {
    metadata.tk1688FxRateSourceUrl ??= TK1688_STATUS_URL;
    metadata.tk1688FxRateCheckedAt ??= metadata.tk1688CatalogCheckedAt ?? candidate?.checkedAt;
  }
  return { ...model, ...(parameters ? { parameters } : {}), ...(model.pricing !== undefined || candidate ? { pricing } : {}),
    ...(model.priceLabel !== undefined ? { priceLabel } : {}), metadata };
}

export function isTk1688CatalogSource(siteUrl: string, apiUrl?: string): boolean {
  try {
    const site = new URL(siteUrl);
    return site.protocol === "https:" && site.host === "tk1688.com" && !site.username && !site.password &&
      (!apiUrl || isTk1688ApiUrl(apiUrl));
  } catch { return false; }
}

export function parseTk1688AccountModelIds(payload: unknown): string[] | undefined {
  const root = record(payload);
  if (!root || root.success === false || !Array.isArray(root.data)) return undefined;
  if (root.data.some(value => typeof value !== "string" || !value.trim() || value.length > 256)) return undefined;
  return [...new Set(root.data.map(value => value.trim()))];
}

function parametersFor(facts: Pick<ReturnType<typeof tk1688DescriptionFacts>, "resolutions" | "fixedSize" | "omitN" | "quality">): ModelParameterDescriptor[] {
  const result: ModelParameterDescriptor[] = facts.fixedSize ? [{
    key: "size", label: "精确尺寸", control: "select", valueType: "string", default: facts.fixedSize,
    options: [{ label: `原生 ${facts.fixedSize.replace("x", " × ")}`, value: facts.fixedSize }],
    description: "此商家在模型广场明确声明的原生尺寸。",
  }] : [{
    key: "resolution", label: "分辨率", control: "select", valueType: "string", default: "auto",
    options: [{ label: "自动（由当前渠道决定）", value: "auto" }, ...facts.resolutions.map(value => ({ label: value, value }))],
    description: facts.resolutions.length ? "仅显示当前商家说明中明确支持的档位。" : "商家未公布分辨率档位，按渠道默认值生成。",
  }, {
    key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "auto", allowCustomValue: true,
    options: [{ label: "自动", value: "auto" }, { label: "方形 1:1", value: "1:1" },
      { label: "横向 3:2", value: "3:2" }, { label: "竖向 2:3", value: "2:3" }],
    description: "词元生图中心公布的比例；自动模式使用提示词或参考图的比例。",
  }];
  const quality = facts.quality.length ? facts.quality : ["auto", "high", "medium", "low"];
  result.push({ key: "quality", label: "质量", control: "select", valueType: "string",
    default: quality.includes("auto") ? "auto" : quality[0]!, options: quality.map(value => ({ label: value, value })),
    description: facts.quality.length ? "当前商家明确声明的质量档位。" : "词元生图工作台通用控件；商家未单独声明质量档位。" });
  if (!facts.omitN) result.push({ key: "n", label: "数量", control: "number", valueType: "integer", default: 1, min: 1, max: 4, step: 1,
    description: "词元生图工作台提供 1–4 张；商家的明确限制优先。" });
  result.push({ key: "response_format", label: "返回格式", control: "select", valueType: "string", default: "url",
    options: [{ label: "图片链接", value: "url" }, { label: "Base64", value: "b64_json" }],
    description: "词元官方接口文档支持 url 和 b64_json。" });
  return result;
}

function skuModel(row: Row, checkedAt: string, status: Row | undefined): ModelDescriptor | undefined {
  const id = text(row.alias, 256), base = text(row.base_model, 256);
  const grokMedia = id === `${base}@s229c825` && row.supplier_id === 229 ? TK1688_PENDING_GROK_OFFERS[base] : undefined;
  const pendingMedia = grokMedia === "video" ? "video" : undefined;
  const selfop = row.self_operated === true && id === base && (isTk1688SelfopImageModel(id) || isTk1688SelfopVideoModel(id));
  if (!id || !base || !selfop && (!id.startsWith(`${base}@s`) || !/@s\d+c\d+$/u.test(id))) return undefined;
  const video = ["per_second", "per_request"].includes(String(row.charge_type)) && (isTk1688VideoModel(id) || pendingMedia === "video");
  const rawOutput = readModelOutputEvidence(parseProviderModelFacts(row, "supplier-catalog").metadata.modelOutputEvidence);
  const declaredOutput = rawOutput?.basis === "raw-field" ? rawOutput : undefined;
  const image = row.charge_type === "per_request" && !video && (declaredOutput?.complete
    ? declaredOutput.values.includes("image")
    : declaredOutput?.values.includes("image") || studioImageProducts.has(base) || grokMedia === "image" || isTk1688SelfopImageModel(id));
  if (row.charge_type === "per_second" && !video) return undefined;
  const videoContract = video ? tk1688VideoModel(id) : undefined;
  const description = text(row.description);
  const facts = tk1688DescriptionFacts(description);
  const selfopImageTier = selfop ? tk1688SelfopImageTier(id) : undefined;
  if (selfopImageTier) { facts.resolutions = [selfopImageTier as "1K" | "2K" | "4K"]; facts.exclusiveResolutions = true; }
  if (selfopImageTier && /^dreamina-gpt-image-2-5-/u.test(id)) facts.quality = ["auto", "low", "medium", "high", "xhigh", "max"];
  const input = number(row.input_price_usd);
  const fx = number(status?.payment_fx_rate_cny_per_usd);
  const markup = number(status?.platform_markup_percent);
  const tokenFields = [
    ["input_price_usd", "输入", "input"], ["output_price_usd", "输出", "output"],
    ["cache_read_price_usd", "缓存读取", "cache_read"], ["cache_write_price_usd", "缓存写入", "cache_write"],
  ] as const;
  // A listing can retain old cache quotes while explicitly disabling caching.
  // Keep those raw USD fields as evidence, not as currently usable price tiers.
  const applicableTokenFields = tokenFields.filter(([field]) => row.cache_unsupported !== true || !field.startsWith("cache_"));
  const tokenRates = row.charge_type !== "per_token" || applicableTokenFields.some(([field]) => row[field] !== undefined && row[field] !== null && number(row[field]) === undefined) ? undefined : tokenComponentPricing(
    applicableTokenFields.flatMap(([field, label, tokenKind]) => { const price = number(row[field]); return price === undefined ? [] : [{ id: field, label, tokenKind, price }]; }),
  { currency: "USD", checkedAt, confidence: "snapshot", sourceUrl: TK1688_MARKET_URL });
  const perSecond = video && row.charge_type === "per_second";
  const pricedByCall = row.charge_type === "per_request" || perSecond;
  const priceLabel = pricedByCall && input !== undefined ? `$${money(input)}/${perSecond ? "秒" : "次"}` : tokenRates?.priceLabel ?? "价格条件待确认";
  const pricing: StructuredModelPricing | undefined = pricedByCall && input !== undefined
    ? { kind: perSecond ? "per-second" : "per-request", currency: "USD", unitAmount: input, billingUnit: perSecond ? "second" : "request", sourceUrl: TK1688_MARKET_URL, checkedAt, confidence: "snapshot" }
    : tokenRates?.pricing;
  const declaredModalities = Array.isArray(row.modalities) ? row.modalities.filter((value): value is string => typeof value === "string") : undefined;
  const modalities = declaredModalities?.filter(value => ["text", "image", "audio", "video"].includes(value));
  const declared = parseProviderModelFacts({ ...row, ...(modalities ? { input_modalities: modalities } : {}), output_modalities: [image ? "image" : video ? "video" : "text"] }, "supplier-catalog");
  const outputEvidence = declaredOutput ? declaredOutput
    : captureModelOutputEvidence([image ? "image" : video ? "video" : "text"], "tk1688.charge_type", "local-inference");
  const model = normalizeTk1688CnyModel<ModelDescriptor>({
    id, name: selfop ? `${base} · 自营` : `${base} · 商家 ${id.split("@")[1]}`, description, operations: pendingMedia ? [] : image ? ["image.generate", "image.edit"] : videoContract?.operations ?? [],
    inputKinds: pendingMedia ? [] : videoContract?.inputKinds ?? declared.inputKinds ?? ["text", ...(image ? ["image" as const] : [])], outputKinds: [image ? "image" : video ? "video" : "text"],
    ...(!pendingMedia && image ? { parameters: parametersFor(facts) } : videoContract ? { parameters: videoContract.parameters } : {}),
    limits: { ...declared.limits, ...videoContract?.limits, ...(facts.omitN && image ? { maxOutputImages: 1 } : {}) },
    ...(pricing ? { pricing } : {}),
    metadata: { ...declared.metadata, modelOutputEvidence: outputEvidence,
      tk1688Catalog: true, tk1688Routing: selfop ? "self-operated" : "merchant", tk1688BaseModel: base,
      ...(selfop ? { tk1688SelfOperated: true, protocolEvidence: "supplier-documentation", generationVerified: false } : {}),
      tk1688SupportedResolutions: facts.resolutions, tk1688ResolutionOptionsExclusive: facts.exclusiveResolutions, tk1688UnsupportedResolutions: facts.unsupportedResolutions,
      ...(facts.referenceSize ? { tk1688ReferenceSize: facts.referenceSize } : {}), ...(facts.exclusiveResolutions ? { exclusiveResolutions: true } : {}), ...(facts.fixedSize ? { tk1688FixedSize: facts.fixedSize } : {}),
      ...(facts.omitN ? { tk1688OmitN: true, fixedOutputCount: 1 } : {}),
      tk1688QualityDeclared: facts.quality.length > 0, tk1688ListingId: row.id,
      ...(image ? { tk1688QualitySource: selfopImageTier && facts.quality.length ? "user-request" : facts.quality.length ? "merchant-description" : "official-image-station-common" } : {}),
      ...(image || video ? { tk1688CommonParameterSource: video ? "https://tk1688.com/video-station" : "https://tk1688.com/image-station/studio" } : {}),
      tk1688ChargeType: row.charge_type,
      tk1688MerchantId: row.supplier_id, tk1688Channel: row.channel_no,
      ...(epochTime(row.created_time) ? { tk1688ListingCreatedAt: epochTime(row.created_time) } : {}),
      ...(epochTime(row.last_price_change_at) ? { tk1688PriceChangedAt: epochTime(row.last_price_change_at) } : {}),
      tk1688ContextTokens: number(row.context_tokens), tk1688MaxOutputTokens: number(row.max_output_tokens),
      ...(declaredModalities ? { tk1688Modalities: declaredModalities } : {}),
      ...(typeof row.cache_unsupported === "boolean" ? { tk1688CacheUnsupported: row.cache_unsupported } : {}),
      tk1688CacheReadPriceUsd: number(row.cache_read_price_usd), tk1688CacheWritePriceUsd: number(row.cache_write_price_usd),
      ...(fx !== undefined ? { tk1688FxRate: fx } : {}), ...(markup !== undefined ? { tk1688PlatformMarkupPercent: markup } : {}),
      tk1688RetailPriceIncludesMarkup: true, tk1688CatalogCheckedAt: checkedAt, documentationUrl: TK1688_MARKET_URL,
      supplierChannelDescription: description, priceLabel, priceSource: "tk1688-marketplace", priceCheckedAt: checkedAt,
      protocol: image ? "openai-images" : video ? "openai-videos" : "chat-completions", ...(image || video ? {} : { agentProtocol: "chat-completions" }),
      canvasRunnable: image || video, endpointTypes: [image ? "openai-images" : video ? "openai-videos" : "chat-completions"],
      ...videoContract?.metadata,
      ...(pendingMedia ? { catalogCapability: pendingMedia, tk1688ContractPending: true, protocol: "unknown", endpointTypes: [],
        canvasRunnable: false, parameterControlsUnavailable: true, autoInterfaceStatus: "incomplete",
        documentationUrl: "https://tk1688.com/docs/", protocolEvidence: "directory-only",
        canvasUnavailableReason: "此词元商家完整型号已列入目录；当前详情没有提供对应生成接口合同，保留身份与报价。",
        tk1688ContractGap: "公开视频文档仅明确自营Seedance；Grok详情supported_endpoint_types为null，不能借用Seedance提交、查询或参数。" } : {}),
    },
  });
  return grokMedia === "image" ? tk1688GrokImageModel(id, model)! : model;
}

function smartModel(base: string, skus: ModelDescriptor[], checkedAt: string): ModelDescriptor {
  const first = skus[0]!, pending = first.metadata?.tk1688ContractPending === true,
    image = first.operations.some(operation => operation.startsWith("image.")) || pending && first.outputKinds?.includes("image") === true,
    video = first.outputKinds?.includes("video") === true;
  const resolutions = tiers.filter(tier => skus.every(model => (model.metadata?.tk1688SupportedResolutions as string[]).includes(tier)));
  const omitN = skus.some(model => model.metadata?.tk1688OmitN === true);
  const fixedSizes = skus.flatMap(model => typeof model.metadata?.tk1688FixedSize === "string" ? [model.metadata.tk1688FixedSize] : []);
  const fixedSize = fixedSizes.length === skus.length && new Set(fixedSizes).size === 1 ? fixedSizes[0] : undefined;
  const inputKinds = first.inputKinds?.filter(kind => skus.every(model => model.inputKinds?.includes(kind)));
  const context = skus.map(model => number(model.metadata?.tk1688ContextTokens));
  const maxOutput = skus.map(model => number(model.metadata?.tk1688MaxOutputTokens));
  const priceValues = skus.map(model => model.pricing?.unitAmount).filter((value): value is number => value !== undefined);
  const tokenInputs = skus.map(model => model.pricing && tokenComponentRate(model.pricing, "input")).filter((value): value is number => value !== undefined);
  const tokenOutputs = skus.map(model => model.pricing && tokenComponentRate(model.pricing, "output")).filter((value): value is number => value !== undefined);
  const range = (values: number[]) => values.length ? `¥${money(Math.min(...values))}${Math.max(...values) === Math.min(...values) ? "" : `–¥${money(Math.max(...values))}`}` : "未公布";
  const unavailable = skus.some(model => model.metadata?.priceLabel === unavailableCnyPrice);
  // A marketplace read can arrive before its FX read. Preserve a smart
  // video's USD rate only when every currently eligible SKU has that exact
  // rate and billing unit. The price pipeline still joins fresh same-cycle FX.
  const rawVideoPrices = skus.map(model => record(model.metadata?.tk1688OriginalPricing));
  const rawVideoPrice = rawVideoPrices[0];
  const commonRawVideoPrice: Row | undefined = video && rawVideoPrice?.kind === "per-second" && rawVideoPrice.currency === "USD" &&
    rawVideoPrice.billingUnit === "second" && number(rawVideoPrice.unitAmount) !== undefined &&
    rawVideoPrices.every(price => price?.kind === "per-second" && price.currency === "USD" && price.billingUnit === "second" &&
      price.unitAmount === rawVideoPrice.unitAmount && !price.tiers && !price.timeMultipliers)
    ? { ...rawVideoPrice, checkedAt } : undefined;
  const perCall = skus.every(model => model.metadata?.tk1688ChargeType === "per_request");
  const mixedUnits = new Set(skus.map(model => model.metadata?.tk1688ChargeType)).size > 1;
  const priceLabel = unavailable ? unavailableCnyPrice : mixedUnits ? "计费单位随商家而异" : image || video || perCall ? `${range(priceValues)}/${perCall ? "次" : "秒"}（自动路由，实际价格由商家决定）`
    : `输入 ${range(tokenInputs)}/1M · 输出 ${range(tokenOutputs)}/1M（自动路由）`;
  const metadata = { ...first.metadata };
  const outputEvidence = skus.map(model => readModelOutputEvidence(model.metadata?.modelOutputEvidence));
  const rawOutputValues = outputEvidence.flatMap(item => item?.basis === "raw-field" ? [...item.values] : []);
  // Smart routes may choose any eligible merchant. A single merchant's text
  // declaration cannot exclude the whole route; every candidate must agree.
  metadata.modelOutputEvidence = rawOutputValues.length ? {
    ...captureModelOutputEvidence([...new Set(rawOutputValues)], "tk1688.eligible-merchant-outputs", "raw-field"),
    complete: outputEvidence.every(item => item?.basis === "raw-field" && item.complete),
  } : captureModelOutputEvidence(first.outputKinds ?? [], "tk1688.charge_type", "local-inference");
  delete metadata.tk1688ListingCreatedAt;
  delete metadata.tk1688PriceChangedAt;
  for (const key of ["tk1688ListingId", "tk1688MerchantId", "tk1688Channel", "tk1688FixedSize", "tk1688ReferenceSize", "tk1688ResolutionOptionsExclusive", "tk1688UnsupportedResolutions", "exclusiveResolutions", "imageUnsupportedResolutions", "fixedOutputCount", "tk1688OmitN", "tk1688OriginalPricing", "tk1688OriginalPriceLabel", "tk1688Modalities", "tk1688CacheUnsupported", "tk1688CacheReadPriceUsd", "tk1688CacheWritePriceUsd"]) delete metadata[key];
  const model = normalizeTk1688ImageSizeContract({ id: base, name: `${base} · 自动路由`, operations: first.operations,
    description: video ? "自动选择当前有权限的商家。视频参数采用该完整型号的接口资料与标明来源的预设。" : "自动选择商家。参数使用当前可选商家明确支持的交集；商家未公布或档位冲突时使用自动。",
    ...(inputKinds ? { inputKinds } : {}), ...(first.outputKinds ? { outputKinds: first.outputKinds } : {}),
    ...(!pending && image ? { parameters: parametersFor({ resolutions, fixedSize, omitN, quality: [] }) } : video && first.parameters ? { parameters: first.parameters } : {}),
    ...(video && !unavailable && priceValues.length === skus.length && priceValues.every(value => value === priceValues[0]) ? { pricing: first.pricing } : {}),
    limits: { ...(video ? first.limits : {}), ...(omitN && image ? { maxOutputImages: 1 } : {}) },
    metadata: { ...metadata, tk1688Routing: "smart", tk1688EligibleMerchantAliases: skus.map(model => model.id),
      tk1688SupportedResolutions: resolutions, ...(fixedSize ? { tk1688FixedSize: fixedSize } : {}),
      ...(omitN ? { tk1688OmitN: true, fixedOutputCount: 1 } : {}), tk1688QualityDeclared: false,
      tk1688ContextTokens: context.every(value => value !== undefined) ? Math.min(...context as number[]) : undefined,
      tk1688MaxOutputTokens: maxOutput.every(value => value !== undefined) ? Math.min(...maxOutput as number[]) : undefined,
      priceLabel, priceCheckedAt: checkedAt, supplierChannelDescription: skus.map(model => `${model.id}：${model.description}`).join("\n").slice(0, 8000),
      ...(commonRawVideoPrice ? { tk1688OriginalPricing: commonRawVideoPrice,
        tk1688OriginalPriceLabel: `$${money(Number(commonRawVideoPrice.unitAmount))}/秒（自动路由，实际价格由商家决定）`,
        tk1688SmartPricingMerchantAliases: skus.map(model => model.id), tk1688SmartPricingRule: "equal-current-eligible-merchant-rates" } : {}),
      ...(image || video ? {} : { inputKindsSource: skus.every(model => model.metadata?.inputKindsSource === "declared") ? "declared" : "inferred",
        agentCapabilities: { imageInput: inputKinds?.includes("image") === true, audioInput: inputKinds?.includes("audio") === true, videoInput: inputKinds?.includes("video") === true } }),
    } });
  return first.metadata?.tk1688GrokImageContract === "2026-11-11" ? tk1688GrokImageModel(base, model)! : model;
}

/** Key inventory + authenticated account aliases + active marketplace entries
 * constrain merchant additions. Public catalogs alone never grant Key access. */
export function restrictTk1688MarketplaceInventory<T extends { models: ModelDescriptor[]; excludedModelIds: string[]; complete: boolean; checkedAt: string }>(
  parsed: T, options: { accountModelIds?: readonly string[]; keyModelIds?: readonly string[] } = {}): T {
  const account = options.accountModelIds ? new Set(options.accountModelIds) : undefined;
  const keys = options.keyModelIds ? new Set(options.keyModelIds) : undefined;
  const selfop = parsed.models.filter(model => model.metadata?.tk1688Routing === "self-operated" &&
    (!keys || keys.has(model.id)) && (!account || account.has(model.id) || keys?.has(model.id)));
  const skus = parsed.models.filter(model => model.metadata?.tk1688Routing === "merchant" &&
    (!keys || keys.has(model.id) || account?.has(model.id) && keys.has(String(model.metadata?.tk1688BaseModel))) &&
    (!account || account.has(model.id) || keys?.has(model.id)));
  const families = new Map<string, ModelDescriptor[]>();
  for (const model of skus) { const base = String(model.metadata?.tk1688BaseModel); families.set(base, [...families.get(base) ?? [], model]); }
  const smart = [...families].filter(([base]) => !keys || keys.has(base)).map(([base, models]) => smartModel(base, models, parsed.checkedAt));
  return { ...parsed, models: [...selfop, ...smart, ...skus] };
}

/** The current feed publishes a live virtual self-operated row together with
 * an offline legacy channel copy of the same listing. Prefer the explicit
 * self-operated identity only when every billed identity/value agrees. A
 * contradictory duplicate remains unresolved and cannot enable that SKU. */
export function tk1688MarketplaceItems(payload: unknown): unknown[] {
  const items = record(record(payload)?.data)?.items;
  if (!Array.isArray(items)) return [];
  const rows = items.map(record), groups = new Map<string, Row[]>();
  for (const row of rows) if (row && typeof row.alias === "string") groups.set(row.alias, [...groups.get(row.alias) ?? [], row]);
  const preferred = new Map<string, Row>();
  const identity = ["id", "base_model", "alias", "supplier_id", "charge_type", "input_price_usd", "output_price_usd", "cache_read_price_usd", "cache_write_price_usd"];
  for (const [id, group] of groups) {
    const own = group.filter(row => row.self_operated === true && row.alias === row.base_model && row.status === "active" && row.channel_alive !== false &&
      (isTk1688SelfopImageModel(id) || isTk1688SelfopVideoModel(id)));
    if (group.length > 1 && own.length === 1 && group.every(row => identity.every(key => row[key] === own[0]![key]))) preferred.set(id, own[0]!);
  }
  return items.filter((_item, index) => { const row = rows[index]; return !row || !preferred.has(String(row.alias)) || preferred.get(String(row.alias)) === row; });
}

export function parseTk1688Marketplace(payload: unknown, statusPayload?: unknown,
  options: { checkedAt?: string; accountModelIds?: readonly string[]; keyModelIds?: readonly string[] } = {}) {
  const checkedAt = options.checkedAt ?? new Date().toISOString();
  const root = record(payload), data = record(root?.data), items = data?.items;
  if (!root || root.success === false || !Array.isArray(items)) return { models: [] as ModelDescriptor[], excludedModelIds: [] as string[], complete: false, checkedAt };
  const statusRoot = record(statusPayload), savedStatus = statusRoot?.success === false ? undefined : record(statusRoot?.data);
  const status = { ...savedStatus, ...(number(data?.fx_rate_cny_per_usd) ? { payment_fx_rate_cny_per_usd: number(data?.fx_rate_cny_per_usd) } : {}) };
  const effectiveItems = tk1688MarketplaceItems(payload);
  const skus = effectiveItems.flatMap(value => {
    const row = record(value);
    if (!row || row.status !== "active" || row.channel_alive === false || !["per_request", "per_token", "per_second"].includes(String(row.charge_type))) return [];
    const model = skuModel(row, checkedAt, status);
    if (!model) return [];
    return [model];
  });
  const excludedModelIds = effectiveItems.flatMap(value => {
    const row = record(value);
    return row && (row.status !== "active" || row.channel_alive === false) && text(row.alias, 256) ? [text(row.alias, 256)] : [];
  });
  return restrictTk1688MarketplaceInventory({ models: skus, excludedModelIds,
    complete: number(data?.total) === undefined || Number(data?.total) === items.length, checkedAt }, options);
}
