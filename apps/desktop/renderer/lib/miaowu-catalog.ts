import { catalogScopedValue } from "./catalog-scope-cache";
import {
  providerFetch,
  miaowuCatalogMediaPricing,
  MIAOWU_VIDEO_CONTRACT_PENDING_REASON,
  type ModelDescriptor,
  type ModelParameterDescriptor,
  type ModelParameterOption,
  type RestConnectorConfig,
  type StructuredPriceTier,
  type MiaowuInputVideoPricing,
} from "@super-canvas/providers";
import { catalogPriceLabel } from "@super-canvas/providers/catalog-pricing";
import { remainingVideoModel, remainingVideoTransport } from "@super-canvas/providers/remaining-video-contracts";
import { modelGenerationMediaKinds } from "@super-canvas/providers/model-media";
import {
  MIAOWU_CONNECTOR,
  MIAOWU_CHAT_VIDEO_OVERRIDE,
  MIAOWU_IMAGE_OVERRIDE,
  MIAOWU_DEFAULT_MODEL,
  MIAOWU_MODELS,
  MIAOWU_BASE_URL,
} from "./miaowu-presets";
import { providerPriceUnit } from "./provider-pricing-unit";

export const MIAOWU_CATALOG_SOURCE = "https://api.miaowuai.store/api/pricing";

const CATALOG_TTL_MS = 60_000;
const CATALOG_RETRY_MS = 15_000;
const CATALOG_TIMEOUT_MS = 12_000;

const VIDEO_OPERATIONS = ["video.generate", "video.image-to-video"] as const;
/**
 * 喵呜（new-api）计价单位换算：`model_price` 是平台配额单位，人民币价格为
 * `model_price × 7`（平台美元→人民币汇率 7）。证据（2026-08-28 实测对照
 * 2026-08-17 快照）：seedance-2.0-mini 0.1142857×7=¥0.80（快照 ¥1，官方降价后
 * 一致）；seedance-2.0-pro 0.2857×7=¥2.0。
 */
const QUOTA_TO_CNY = 7;

interface PricingRecord {
  model_name?: unknown;
  description?: unknown;
  quota_type?: unknown;
  model_ratio?: unknown;
  model_price?: unknown;
  completion_ratio?: unknown;
  enable_groups?: unknown;
  supported_endpoint_types?: unknown;
  video_api?: unknown;
  image_api?: unknown;
}

interface PricingPayload {
  data?: unknown;
  group_ratio?: unknown;
  usable_group?: unknown;
  auto_groups?: unknown;
}

interface VideoApiRecord {
  modes?: unknown;
  images_max?: unknown;
  videos_max?: unknown;
  audios_max?: unknown;
  seconds_min?: unknown;
  seconds_max?: unknown;
  seconds_options?: unknown;
  size_seconds_max?: unknown;
  sizes?: unknown;
  ratios?: unknown;
  resolutions?: unknown;
  supports_first_last_frames?: unknown;
  pricing?: unknown;
}

interface ImageApiRecord {
  modes?: unknown;
  images_max?: unknown;
  sizes?: unknown;
  ratios?: unknown;
  resolutions?: unknown;
  pricing?: unknown;
}

interface ImageOutputDimensions {
  resolution: string;
  aspectRatio: string;
  width: number;
  height: number;
}

const IMAGE_MODEL_NAMES: Readonly<Record<string, string>> = {
  "gpt-image-2.5-flare": "GPT Image 2.5 Flare",
  "gpt-image-2.5-sunburs": "GPT Image 2.5 Sunburst",
  "gpt-image-2.5-sunburst": "GPT Image 2.5 Sunburst",
  "gpt-image-2": "GPT Image 2",
  "image-nano-banana-pro": "Nano Banana Pro",
  "image-nano-banana-2": "Nano Banana 2",
  "image-nano-banana": "Nano Banana",
  "seedream-5-0-pro": "Seedream 5.0 Pro",
};

function imageModelName(id: string): string {
  return IMAGE_MODEL_NAMES[id.toLowerCase()] ?? id;
}

/** A provider's 1080p image enum is not evidence of a native 1K request tier. */
function imageResolutionLabel(value: string): string {
  return /^1080p$/iu.test(value) ? "标准" : value;
}

function imageOutputDimensions(
  imageApi: ImageApiRecord,
  sizes: readonly string[],
  ratios: readonly string[],
): ImageOutputDimensions[] {
  if (!Array.isArray(imageApi.resolutions)) return [];
  const dimensions = new Map<string, ImageOutputDimensions>();
  const conflicts = new Set<string>();
  for (const row of imageApi.resolutions) {
    if (!isRecord(row) || typeof row.size !== "string" || typeof row.ratio !== "string" ||
        !sizes.includes(row.size) || !ratios.includes(row.ratio) ||
        typeof row.width !== "number" || !Number.isSafeInteger(row.width) || row.width <= 0 ||
        typeof row.height !== "number" || !Number.isSafeInteger(row.height) || row.height <= 0) continue;
    const key = JSON.stringify([row.size, row.ratio]);
    if (conflicts.has(key)) continue;
    const existing = dimensions.get(key);
    if (existing && (existing.width !== row.width || existing.height !== row.height)) {
      dimensions.delete(key);
      conflicts.add(key);
      continue;
    }
    dimensions.set(key, { resolution: row.size, aspectRatio: row.ratio, width: row.width, height: row.height });
  }
  return [...dimensions.values()];
}

export interface MiaowuMarketplaceModel {
  id: string;
  name: string;
  description: string;
  capability: "chat" | "image" | "video" | "other";
  priceLabel: string;
  billingLabel: string;
  tags: string[];
  endpointTypes: string[];
}

export interface MiaowuMarketplaceGroup {
  id: string;
  description: string;
  ratio?: number;
  canvasSupported: boolean;
  canvasModelCount: number;
  models: MiaowuMarketplaceModel[];
}

export interface MiaowuCatalogSnapshot {
  checkedAt: string;
  source: "live" | "stale" | "fallback";
  models: ModelDescriptor[];
  marketplaceModels: MiaowuMarketplaceModel[];
  marketplaceGroups: MiaowuMarketplaceGroup[];
}

interface CatalogCache {
  snapshot?: MiaowuCatalogSnapshot;
  expiresAt: number;
  pending?: Promise<MiaowuCatalogSnapshot>;
}

const globalCacheKey = "__superCanvasMiaowuCatalog";

function catalogCache(): CatalogCache {
  const isolated = catalogScopedValue<CatalogCache>(globalCacheKey, () => ({ expiresAt: 0 }));
  if (isolated) return isolated;
  const scope = globalThis as typeof globalThis & {
    [globalCacheKey]?: CatalogCache;
  };
  return (scope[globalCacheKey] ??= { expiresAt: 0 });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0,
      )
    : [];
}

function numberRecord(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) =>
      typeof item === "number" && Number.isFinite(item) ? [[key, item]] : [],
    ),
  );
}

/** 保留官网单价的小数精度，同时去除配额换算产生的浮点尾数。 */
function formatYuan(value: number): string {
  return `${Number(value.toPrecision(12))}`;
}

const RATIO_OPTIONS: readonly ModelParameterOption[] = [
  { label: "16:9 横屏", value: "16:9" },
  { label: "9:16 竖屏", value: "9:16" },
  { label: "1:1 方形", value: "1:1" },
  { label: "4:3 横屏", value: "4:3" },
  { label: "3:4 竖屏", value: "3:4" },
  { label: "21:9 超宽屏", value: "21:9" },
];

interface ParameterOverrides {
  minSeconds?: number;
  maxSeconds?: number;
  defaultSeconds?: number;
  resolutions?: readonly string[];
  defaultResolution?: string;
  ratios?: readonly string[];
  secondsOptions?: readonly number[];
  durationMaxByResolution?: Record<string, number>;
}

/**
 * 与 miaowu-presets.ts 的 parameters() 保持一致（该构建器未导出，这里保留
 * 一份最小等价实现：duration / aspect_ratio / resolution）。
 */
function parameters(
  input: ParameterOverrides = {},
): readonly ModelParameterDescriptor[] {
  const resolutions = input.resolutions ?? ["720p"];
  const ratios =
    input.ratios ?? RATIO_OPTIONS.map((option) => String(option.value));
  return [
    {
      key: "duration",
      label: "时长（秒）",
      control: input.secondsOptions?.length ? "select" : "number",
      valueType: "integer",
      default: input.secondsOptions?.[0] ?? input.defaultSeconds ?? 5,
      min: input.minSeconds ?? 1,
      max: input.maxSeconds ?? 30,
      step: 1,
      ...(input.secondsOptions?.length ? { options: input.secondsOptions.map(value => ({ label: `${value} 秒`, value })) } : {}),
      ...(input.durationMaxByResolution && Object.keys(input.durationMaxByResolution).length ? {
        constraints: Object.entries(input.durationMaxByResolution).map(([resolution, max]) => ({
          when: [{ parameter: "resolution", values: [resolution] }], max,
        })),
      } : {}),
      description:
        input.secondsOptions?.length
          ? `该型号仅支持 ${input.secondsOptions.join(" / ")} 秒，按公开离散档位发送。`
        : input.maxSeconds === undefined
          ? "喵呜文档仅规定 seconds 为正整数，未公开该模型上限；画布为防误输入暂限制 30 秒。"
          : "喵呜 OpenAI Videos API 的 seconds 字段；范围按模型广场已知限制设置。",
      operations: VIDEO_OPERATIONS,
    },
    {
      key: "aspect_ratio",
      label: "画面比例",
      control: "select",
      valueType: "string",
      default: ratios.includes("16:9") ? "16:9" : ratios[0],
      options: ratios.map(
        (value) =>
          RATIO_OPTIONS.find((option) => option.value === value) ?? {
            label: value,
            value,
          },
      ),
      description: "按 API 的 ratio 字段发送。",
      operations: VIDEO_OPERATIONS,
    },
    {
      key: "resolution",
      label: "输出分辨率",
      control: "select",
      valueType: "string",
      default: input.defaultResolution ?? "720p",
      options: resolutions.map((value) => ({ label: value, value })),
      description:
        input.resolutions === undefined
          ? "平台未公开该模型的分辨率档位；画布仅保留文档示例 720p，避免发送未经确认的 2k。"
          : "按 API 的 resolution 字段发送；档位来自模型广场已知说明。",
      operations: VIDEO_OPERATIONS,
    },
  ];
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

function videoApiRecord(record: PricingRecord): VideoApiRecord | undefined {
  return isRecord(record.video_api)
    ? (record.video_api as VideoApiRecord)
    : undefined;
}

function imageApiRecord(record: PricingRecord): ImageApiRecord | undefined {
  return isRecord(record.image_api) ? record.image_api as ImageApiRecord : undefined;
}

function videoParameterOverrides(videoApi: VideoApiRecord): ParameterOverrides {
  const minSeconds = nonNegativeInteger(videoApi.seconds_min) || undefined;
  const maxSeconds = nonNegativeInteger(videoApi.seconds_max) || undefined;
  const resolutions = [...new Set(strings(videoApi.sizes))];
  const ratios = [...new Set(strings(videoApi.ratios))];
  const secondsOptions = Array.isArray(videoApi.seconds_options) ? [...new Set(videoApi.seconds_options
    .map(value => typeof value === "number" || typeof value === "string" ? Number(value) : NaN)
    .filter(value => Number.isInteger(value) && value > 0))] : [];
  return {
    ...(minSeconds ? { minSeconds, defaultSeconds: minSeconds } : {}),
    ...(maxSeconds ? { maxSeconds } : {}),
    ...(resolutions.length > 0
      ? { resolutions, defaultResolution: resolutions[0] }
      : {}),
    ...(ratios.length > 0 ? { ratios } : {}),
    ...(secondsOptions.length ? { secondsOptions } : {}),
    durationMaxByResolution: numberRecord(videoApi.size_seconds_max),
  };
}

const GENERIC_DESCRIPTION = "喵呜模型广场的视频模型。";

interface ParsedPricing {
  group: string;
  ratio?: number;
  priceLabel: string;
  billingLabel: string;
  unit: "second" | "request" | "token";
  maximum?: number;
  tiers?: StructuredPriceTier[];
  inputVideoPricing?: MiaowuInputVideoPricing;
}

function videoRulePrices(record: PricingRecord): number[] {
  const mediaApi = imageApiRecord(record) ?? videoApiRecord(record);
  if (!mediaApi || !isRecord(mediaApi.pricing))
    return [];
  const rules = mediaApi.pricing.rules;
  if (!Array.isArray(rules)) return [];
  return rules.flatMap((rule) => {
    if (!isRecord(rule)) return [];
    const price = rule.price;
    return typeof price === "number" && Number.isFinite(price) && price >= 0
      ? [price]
      : [];
  });
}

function formattedPriceRange(values: readonly number[]): string | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...new Set(values)].sort((left, right) => left - right);
  const minimum = formatYuan(sorted[0]!);
  const maximum = formatYuan(sorted.at(-1)!);
  return minimum === maximum ? minimum : `${minimum}–${maximum}`;
}

function pricingFor(
  record: PricingRecord,
  groupRatios: Record<string, number>,
  requestedGroup?: string,
): ParsedPricing {
  const groups = strings(record.enable_groups);
  const group =
    requestedGroup ??
    (groups.includes("default") ? "default" : (groups.find(id => groupRatios[id] !== undefined) ?? groups[0] ?? "default"));
  const ratio = groupRatios[group];
  const tokenMode = record.quota_type === 0 || record.quota_type === "0";
  const unit = (imageApiRecord(record) ? "request" : providerPriceUnit(record)) ??
    (tokenMode ? (videoApiRecord(record) ? "second" : "token") : "request");
  const billingLabel = unit === "token" ? "按 Token 计费" : unit === "second" ? "按秒计费" : "按次计费";
  // Group membership does not declare its price multiplier. Never copy the
  // default tariff into an advertised group whose multiplier was omitted.
  if (ratio === undefined || !Number.isFinite(ratio) || ratio < 0) return {
    group, unit, priceLabel: "—", billingLabel,
  };
  if (unit === "token") return { group, ratio, unit, billingLabel,
    priceLabel: catalogPriceLabel(record, { newApi: true, currency: "CNY", multiplier: QUOTA_TO_CNY * ratio }) ?? "—" };
  const inputVideoPricing = miaowuCatalogMediaPricing(record, { supplierSiteUrl: MIAOWU_CATALOG_SOURCE.replace(/\/api\/pricing$/u, ""),
    currency: "CNY", multiplier: QUOTA_TO_CNY * ratio, group })?.inputVideoPricing;
  const rulePrices = videoRulePrices(record);
  const modelPrice =
    typeof record.model_price === "number" &&
    Number.isFinite(record.model_price) &&
    record.model_price > 0
      ? record.model_price
      : undefined;
  const rawPrices =
    rulePrices.length > 0 ? rulePrices : modelPrice ? [modelPrice] : [];
  const yuanPrices = rawPrices.map((price) => price * QUOTA_TO_CNY * ratio);
  const yuanRange = formattedPriceRange(yuanPrices);
  const maximum = yuanPrices.length > 0 ? Math.max(...yuanPrices) : undefined;
  const mediaApi = imageApiRecord(record) ?? videoApiRecord(record);
  const rules = mediaApi && isRecord(mediaApi.pricing) && Array.isArray(mediaApi.pricing.rules) ? mediaApi.pricing.rules : [];
  const pricedSizes = rules.flatMap(rule => isRecord(rule) && typeof rule.size === "string" &&
    typeof rule.price === "number" && Number.isFinite(rule.price) && rule.price >= 0 ? [{ size: rule.size, price: rule.price }] : []);
  const tiers: StructuredPriceTier[] | undefined = pricedSizes.length && new Set(pricedSizes.map(rule => rule.size)).size === pricedSizes.length
    ? pricedSizes.map(({size,price}) => ({ id: size, label: imageApiRecord(record) ? imageResolutionLabel(size) : size, dimension: "resolution", value: size,
      price: Number((price * QUOTA_TO_CNY * ratio).toPrecision(12)) })) : undefined;
  if (!yuanRange) {
    return {
      group,
      ratio,
      unit,
      priceLabel: "—",
      billingLabel,
    };
  }
  return {
    group,
    ratio,
    unit,
    maximum,
    ...(tiers ? { tiers } : {}),
    ...(inputVideoPricing ? { inputVideoPricing } : {}),
    priceLabel: `¥${yuanRange}/${unit === "second" ? "秒" : "次"}`,
    billingLabel,
  };
}

function descriptorFor(
  id: string,
  record: PricingRecord,
  pricing: ParsedPricing,
  checkedAt: string,
): ModelDescriptor {
  const description =
    typeof record.description === "string" && record.description.trim()
      ? record.description.trim()
      : GENERIC_DESCRIPTION;
  const videoApi = videoApiRecord(record)!;
  const parameterOverrides = videoParameterOverrides(videoApi);
  const imagesMax = nonNegativeInteger(videoApi.images_max);
  const videosMax = nonNegativeInteger(videoApi.videos_max);
  const audiosMax = nonNegativeInteger(videoApi.audios_max);
  const inputKinds = [
    "text",
    ...(imagesMax > 0 ? ["image", ...(imagesMax > 1 ? ["image[]"] : [])] : []),
    ...(videosMax > 0 ? ["video", ...(videosMax > 1 ? ["video[]"] : [])] : []),
    ...(audiosMax > 0 ? ["audio", ...(audiosMax > 1 ? ["audio[]"] : [])] : []),
  ] as ModelDescriptor["inputKinds"];
  return {
    id,
    name: `${id}（${pricing.priceLabel}）`,
    description,
    operations: VIDEO_OPERATIONS,
    inputKinds,
    outputKinds: ["video"],
    isDefault: id === MIAOWU_DEFAULT_MODEL,
    parameters: parameters(parameterOverrides),
    ...(pricing.maximum === undefined
      ? {}
      : {
          pricing: {
            kind: pricing.unit === "second" ? "per-second" : "per-request",
            currency: "CNY",
            unitAmount: pricing.maximum,
            ...(pricing.tiers ? { tiers: pricing.tiers } : {}),
            billingUnit: pricing.unit === "second" ? "second" : "request",
            sourceUrl: MIAOWU_CATALOG_SOURCE,
            checkedAt,
            confidence: "exact",
          } as const,
        }),
    metadata: {
      modality: "video",
      marketplaceGroup: pricing.group,
      ...(pricing.inputVideoPricing ? { miaowuInputVideoPricing: { ...pricing.inputVideoPricing, checkedAt } } : {}),
      pricingGroupRatio: pricing.ratio,
      priceLabel: pricing.priceLabel,
      billingLabel: pricing.billingLabel,
      pricingCheckedAt: checkedAt,
      remoteMediaUrlsOnly: true,
      // A reference image count is not evidence for a frame mode. Advertise
      // explicit first/last roles only when this model's schema declares them.
      supportsFirstLastFrames: videoApi.supports_first_last_frames === true || strings(videoApi.modes).some(mode => /first[-_]last|first[-_]and[-_]last|start[-_]end[-_]frame/iu.test(mode)),
      videoSupportedModes: strings(videoApi.modes),
      operationsSource: "declared", outputKindsSource: "declared", catalogCapability: "video",
      documentationUrl: "https://api.miaowuai.store/docs/openai-videos",
      videoContractCheckedAt: checkedAt,
      videoWireFields: ["model", "prompt", "seconds", "ratio", "resolution", ...(imagesMax ? ["image_urls"] : []), ...(videosMax ? ["video_urls"] : []), ...(audiosMax ? ["audio_urls"] : [])],
      parameterSource: "pricing.video_api",
      clampNumericParameters: true,
      ...(parameterOverrides.maxSeconds === undefined && !parameterOverrides.secondsOptions?.length ? { durationRangeUnverified: true } : {}),
      ...(Object.keys(numberRecord(videoApi.size_seconds_max)).length
        ? { durationMaxByResolution: numberRecord(videoApi.size_seconds_max) } : {}),
      ...(id === "seedance-2.0-mini"
        ? {
            durationMaxByResolution: { "720p": 12, ...numberRecord(videoApi.size_seconds_max) },
          }
        : {}),
    },
    limits: {
      maxInputImages: imagesMax,
      maxInputVideos: videosMax,
      maxInputAudios: audiosMax,
    },
  };
}

function imageDescriptorFor(id: string, record: PricingRecord, pricing: ParsedPricing, checkedAt: string): ModelDescriptor {
  const imageApi = imageApiRecord(record)!;
  const sizes = [...new Set(strings(imageApi.sizes))];
  const ratios = [...new Set(strings(imageApi.ratios))];
  const outputDimensions = imageOutputDimensions(imageApi, sizes, ratios);
  const imagesMax = nonNegativeInteger(imageApi.images_max);
  const modes = strings(imageApi.modes);
  const operations = [
    ...(!modes.length || modes.includes("text-to-image") ? ["image.generate" as const] : []),
    ...(imagesMax > 0 && (!modes.length || modes.includes("image-to-image")) ? ["image.edit" as const] : []),
  ];
  return {
    id, name: `${imageModelName(id)}（${pricing.priceLabel}）`,
    description: typeof record.description === "string" && record.description.trim()
      ? record.description.trim() : "喵呜异步图片任务；请求字段与档位以当前模型配置为准。",
    operations,
    inputKinds: ["text", ...(imagesMax > 0 ? ["image" as const, ...(imagesMax > 1 ? ["image[]" as const] : [])] : [])],
    outputKinds: ["image"],
    parameters: [
      ...(sizes.length ? [{ key: "resolution", label: "分辨率", control: "select" as const,
        valueType: "string" as const, required: true, default: sizes.at(-1),
        options: sizes.map(value => ({ label: imageResolutionLabel(value), value })),
        description: "按喵呜当前型号原生 resolution 枚举发送；不是像素 size 参数。" }] : []),
      ...(ratios.length ? [{ key: "aspect_ratio", label: "画面比例", control: "select" as const,
        valueType: "string" as const, default: ratios[0], options: ratios.map(value => ({ label: value, value })),
        description: "按喵呜当前型号原生 ratio 枚举发送。" }] : []),
    ],
    ...(pricing.maximum === undefined ? {} : { pricing: { kind: "per-request" as const, currency: "CNY", unitAmount: pricing.maximum,
      ...(pricing.tiers ? { tiers: pricing.tiers } : {}), billingUnit: "request",
      sourceUrl: MIAOWU_CATALOG_SOURCE, checkedAt, confidence: "exact" as const } }),
    metadata: {
      modality: "image", catalogCapability: "image", marketplaceGroup: pricing.group,
      pricingGroupRatio: pricing.ratio, priceLabel: pricing.priceLabel, billingLabel: pricing.billingLabel,
      pricingCheckedAt: checkedAt, remoteMediaUrlsOnly: true, parameterSource: "pricing.image_api",
      imageNativeResolutionOptions: true, imageNativeRatioOptions: true,
      imageNativeResolutionParameter: "resolution", qualitySupport: "provider-decided",
      ...(outputDimensions.length ? { imageOutputDimensions: outputDimensions } : {}),
      documentationUrl: "https://api.miaowuai.store/docs/openai-videos",
    },
    limits: { maxInputImages: imagesMax, maxInputVideos: 0, maxInputAudios: 0 },
  };
}

export function miaowuUnparameterizedVideoDescriptor(
  id: string,
  options?: {
    name?: string;
    description?: string;
    group?: string;
    checkedAt?: string;
    parameterSource?: "pricing.model-detail" | "key-model-scan";
  },
): ModelDescriptor {
  return {
    id,
    name: options?.name ?? `${id}（价格以平台为准）`,
    description:
      options?.description ?? "喵呜视频模型；模型广场暂未公开专用视频参数。",
    operations: VIDEO_OPERATIONS,
    inputKinds: ["text"],
    outputKinds: ["video"],
    parameters: [],
    metadata: {
      modality: "video",
      marketplaceGroup: options?.group ?? "default",
      remoteMediaUrlsOnly: true,
      parameterSource: options?.parameterSource ?? "key-model-scan",
      parameterControlsUnavailable: true,
      ...(options?.checkedAt ? { pricingCheckedAt: options.checkedAt } : {}),
    },
    limits: {
      maxInputImages: 0,
      maxInputVideos: 0,
      maxInputAudios: 0,
    },
  };
}

/** Inventory and a generic Chat endpoint do not declare media output or references. */
export function miaowuDirectoryDescriptor(
  id: string,
  options?: Parameters<typeof miaowuUnparameterizedVideoDescriptor>[1],
): ModelDescriptor {
  const legacy = miaowuUnparameterizedVideoDescriptor(id, options);
  const documented = remainingVideoModel("miaowu", id, legacy, { baseUrl: MIAOWU_BASE_URL, group: options?.group ?? "default" });
  if (documented) return documented;
  return { id, name: options?.name ?? id, description: options?.description ?? "",
    operations: [], inputKinds: [], outputKinds: [], parameters: [], limits: {},
    metadata: { marketplaceGroup: options?.group ?? "default", catalogCapability: "other",
      parameterSource: options?.parameterSource ?? "key-model-scan", parameterControlsUnavailable: true,
      canvasRunnable: false, miaowuDirectoryOnly: true,
      ...(options?.checkedAt ? { pricingCheckedAt: options.checkedAt } : {}) } };
}

/** 从喵呜 /api/pricing 响应构建目录快照（纯函数，便于测试）。 */
export function miaowuCatalogFromPricing(
  payload: PricingPayload,
): MiaowuCatalogSnapshot {
  const checkedAt = new Date().toISOString();
  const groupRatios = numberRecord(payload.group_ratio);
  const records = Array.isArray(payload.data) ? payload.data : [];
  const models: ModelDescriptor[] = [];
  const marketplaceModels: MiaowuMarketplaceModel[] = [];
  const groupedModels = new Map<string, MiaowuMarketplaceModel[]>();
  for (const item of records) {
    if (!isRecord(item)) continue;
    const record = item as PricingRecord;
    const id =
      typeof record.model_name === "string" ? record.model_name.trim() : "";
    if (!id) continue;
    const pricing = pricingFor(record, groupRatios);
    const videoApi = videoApiRecord(record);
    const imageApi = imageApiRecord(record);
    const displayName = imageApi ? imageModelName(id) : id;
    const description =
      typeof record.description === "string" && record.description.trim()
        ? record.description.trim()
        : imageApi ? "喵呜异步图片模型。" : videoApi
          ? GENERIC_DESCRIPTION
          : "";
    const descriptor = imageApi ? imageDescriptorFor(id, record, pricing, checkedAt) : videoApi
      ? descriptorFor(id, record, pricing, checkedAt)
      : miaowuDirectoryDescriptor(id, {
          name: `${id}（${pricing.priceLabel}）`,
          description,
          group: pricing.group,
          checkedAt,
          parameterSource: "pricing.model-detail",
        });
    models.push({ ...descriptor, metadata: { ...descriptor.metadata, priceLabel: pricing.priceLabel,
      billingLabel: pricing.billingLabel, pricingGroupRatio: pricing.ratio,
      ...(pricing.ratio === undefined ? { miaowuCatalogPricingGroupRatioMissing: true } : { officialCatalogPriceGroupVerified: true }) } });
    const marketplaceModel: MiaowuMarketplaceModel = {
      id,
      name: `${displayName}（${pricing.priceLabel}）`,
      description,
      capability: imageApi ? "image" : videoApi || descriptor.outputKinds?.includes("video") ? "video" : "other",
      priceLabel: pricing.priceLabel,
      billingLabel: pricing.billingLabel,
      tags: pricing.group === "default" ? [] : [pricing.group],
      endpointTypes: strings(record.supported_endpoint_types),
    };
    marketplaceModels.push(marketplaceModel);
    const enabledGroups = strings(record.enable_groups);
    for (const group of enabledGroups.length > 0
      ? enabledGroups
      : ["default"]) {
      const groupPricing = pricingFor(record, groupRatios, group);
      const groupModel: MiaowuMarketplaceModel = {
        ...marketplaceModel,
        name: `${displayName}（${groupPricing.priceLabel}）`,
        priceLabel: groupPricing.priceLabel,
        billingLabel: groupPricing.billingLabel,
        tags: group === "default" ? [] : [group],
      };
      groupedModels.set(group, [
        ...(groupedModels.get(group) ?? []),
        groupModel,
      ]);
    }
  }
  const marketplaceGroups = [...groupedModels.entries()]
    .sort(([left], [right]) =>
      left === "default"
        ? -1
        : right === "default"
          ? 1
          : left.localeCompare(right),
    )
    .map(([id, groupModels]): MiaowuMarketplaceGroup => ({
      id,
      description:
        id === "default"
          ? "喵呜 API 默认模型分组；模型与价格来自平台实时价目。"
          : groupRatios[id] === undefined ? `喵呜 API ${id} 模型分组。` : `喵呜 API ${id} 模型分组；价格已应用该分组倍率。`,
      ...(groupRatios[id] !== undefined && groupRatios[id]! >= 0 ? { ratio: groupRatios[id] } : {}),
      canvasSupported: groupModels.some(model => model.capability === "image" || model.capability === "video"),
      canvasModelCount: groupModels.filter(model => model.capability === "image" || model.capability === "video").length,
      models: groupModels,
    }));
  return {
    checkedAt,
    source: "live",
    models,
    marketplaceModels,
    marketplaceGroups,
  };
}

interface FallbackMarketplaceRecord {
  id: string;
  price: number;
  unit: "次" | "秒";
  capability: "chat" | "video";
  description: string;
}

const FALLBACK_MARKETPLACE_RECORDS: readonly FallbackMarketplaceRecord[] = [
  {
    id: "hailuo-3",
    price: 2.5,
    unit: "次",
    capability: "video",
    description: "喵呜视频模型；模型广场暂未公开专用视频参数。",
  },
  {
    id: "happyhorse:r2v-1.5-deal",
    price: 0.9,
    unit: "次",
    capability: "video",
    description: "暂时正在维护。",
  },
  {
    id: "kling-3.0-omni",
    price: 0.1,
    unit: "秒",
    capability: "video",
    description: "喵呜模型广场的视频模型。",
  },
  {
    id: "minimax-h3",
    price: 0.12,
    unit: "秒",
    capability: "video",
    description: "官方 720p；使用垫视频时选择 720p，最高 13 秒。",
  },
  {
    id: "seedance-2.0-deal",
    price: 5,
    unit: "次",
    capability: "video",
    description: "喵呜视频模型；模型广场暂未公开专用视频参数。",
  },
  {
    id: "seedance-2.0-特惠",
    price: 0.17,
    unit: "次",
    capability: "video",
    description: "喵呜视频模型；模型广场暂未公开专用视频参数。",
  },
  {
    id: "seedance-2.0-min",
    price: 1.2,
    unit: "次",
    capability: "video",
    description: "喵呜视频模型；模型广场暂未公开专用视频参数。",
  },
  {
    id: "seedance-2.0-mini",
    price: 0.8,
    unit: "次",
    capability: "video",
    description: "933 不卡人脸；480p，可出 720p，但 720p 最高 12 秒。",
  },
  {
    id: "seedance-2.0-pro",
    price: 2,
    unit: "次",
    capability: "video",
    description: "Adobe 线路，933 卡人脸。",
  },
  {
    id: "seedance-2.0m",
    price: 5,
    unit: "次",
    capability: "video",
    description: "933 不卡人脸，但是限制字数 2000 字。",
  },
  {
    id: "wan3.0-video-480p",
    price: 0.2625,
    unit: "秒",
    capability: "video",
    description: "通义万相 3.0 480P，2–30 秒，支持首帧图。",
  },
];

function fallbackGroupModel(
  record: FallbackMarketplaceRecord,
  group: "default" | "vip",
): MiaowuMarketplaceModel {
  const priceLabel = `¥${formatYuan(record.price * (group === "vip" ? 0.8 : 1))}/${record.unit}`;
  return {
    id: record.id,
    name: `${record.id}（${priceLabel}）`,
    description: record.description,
    capability: record.capability,
    priceLabel,
    billingLabel: record.unit === "秒" ? "按秒计费" : "按次计费",
    tags: group === "default" ? [] : [group],
    endpointTypes: ["openai"],
  };
}

function fallbackSnapshot(): MiaowuCatalogSnapshot {
  const marketplaceModels = FALLBACK_MARKETPLACE_RECORDS.map((record) =>
    fallbackGroupModel(record, "default"),
  );
  const marketplaceGroups = (["default", "vip"] as const).map(
    (id): MiaowuMarketplaceGroup => {
      const models = FALLBACK_MARKETPLACE_RECORDS.map((record) =>
        fallbackGroupModel(record, id),
      );
      return {
        id,
        description: `喵呜 API ${id} 分组；当前显示内置备用目录。`,
        ratio: id === "vip" ? 0.8 : 1,
        canvasSupported: true,
        canvasModelCount: models.length,
        models,
      };
    },
  );
  return {
    checkedAt: new Date().toISOString(),
    source: "fallback",
    models: MIAOWU_MODELS.map((model) => structuredClone(model)),
    marketplaceModels,
    marketplaceGroups,
  };
}

/** Returns descriptors scoped to one live marketplace group with group pricing. */
export function miaowuModelsForGroup(
  catalog: MiaowuCatalogSnapshot,
  groupId: string | undefined,
): ModelDescriptor[] {
  const group = catalog.marketplaceGroups.find((item) => item.id === groupId);
  if (!group) return catalog.models.map((model) => structuredClone(model));
  const byId = new Map(catalog.models.map((model) => [model.id, model]));
  return group.models.flatMap((marketplaceModel) => {
    const model = byId.get(marketplaceModel.id);
    if (!model) return [];
    const baseRatio = model.metadata?.pricingGroupRatio;
    const priceRatio = typeof group.ratio === "number" && Number.isFinite(group.ratio) && group.ratio >= 0 &&
      typeof baseRatio === "number" && Number.isFinite(baseRatio) && baseRatio > 0 ? group.ratio / baseRatio :
      group.ratio === 0 && baseRatio === 0 ? 1 : undefined;
    const metadata = { ...model.metadata };
    delete metadata.miaowuInputVideoPricing;
    delete metadata.officialCatalogPriceGroupVerified;
    delete metadata.miaowuCatalogPricingGroupRatioMissing;
    const inputPrice = model.metadata?.miaowuInputVideoPricing as MiaowuInputVideoPricing | undefined;
    if (priceRatio !== undefined && inputPrice) metadata.miaowuInputVideoPricing = { ...inputPrice, group: group.id,
      ...(inputPrice.rules ? { rules: inputPrice.rules.map(rule => ({ ...rule, price: Number((rule.price * priceRatio).toPrecision(12)) })) } : {}) };
    return [
      {
        ...structuredClone(model),
        name: marketplaceModel.name,
        ...(priceRatio === undefined || model.pricing?.unitAmount === undefined
          ? { pricing: undefined }
          : {
              pricing: {
                ...model.pricing,
                unitAmount: Number((model.pricing.unitAmount * priceRatio).toPrecision(12)),
                ...(model.pricing.tiers ? { tiers: model.pricing.tiers.map(tier => ({
                  ...tier, price: Number((tier.price * priceRatio).toPrecision(12)),
                })) } : {}),
              },
            }),
        metadata: {
          ...metadata,
          marketplaceGroup: group.id,
          priceLabel: marketplaceModel.priceLabel,
          billingLabel: marketplaceModel.billingLabel,
          groupRatio: group.ratio,
          pricingGroupRatio: group.ratio,
          ...(priceRatio === undefined ? { miaowuCatalogPricingGroupRatioMissing: true } : { officialCatalogPriceGroupVerified: true }),
        },
      },
    ];
  });
}

export async function loadMiaowuCatalog(options?: {
  force?: boolean;
  fetch?: typeof fetch;
}): Promise<MiaowuCatalogSnapshot> {
  const cache = catalogCache();
  const now = Date.now();
  if (!options?.force && cache.snapshot && cache.expiresAt > now)
    return cache.snapshot;
  if (cache.pending) return cache.pending;

  // Use the proxy-aware transport for server-side marketplace requests while
  // preserving injected fetch implementations in tests and browser callers.
  const fetchImpl = options?.fetch ?? providerFetch;
  cache.pending = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);
    try {
      const response = await fetchImpl(MIAOWU_CATALOG_SOURCE, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error(`喵呜目录检查失败 (${response.status})`);
      const snapshot = miaowuCatalogFromPricing(
        (await response.json()) as PricingPayload,
      );
      if (snapshot.models.length === 0)
        throw new Error("喵呜模型广场未返回媒体模型");
      cache.snapshot = snapshot;
      cache.expiresAt = Date.now() + CATALOG_TTL_MS;
      return snapshot;
    } catch {
      if (cache.snapshot) {
        cache.snapshot = { ...cache.snapshot, source: "stale" };
        cache.expiresAt = Date.now() + CATALOG_RETRY_MS;
        return cache.snapshot;
      }
      cache.snapshot = fallbackSnapshot();
      cache.expiresAt = Date.now() + CATALOG_RETRY_MS;
      return cache.snapshot;
    } finally {
      clearTimeout(timeout);
      cache.pending = undefined;
    }
  })();
  return cache.pending;
}

/** 使用实时模型列表替换预置连接器里的模型清单。 */
export function miaowuConnectorForModels(
  models: readonly ModelDescriptor[],
): RestConnectorConfig {
  const connector = structuredClone(MIAOWU_CONNECTOR);
  const connectedModels: ModelDescriptor[] = models.map(model => {
    const copy = structuredClone(model);
    if (["dream.video_schema", "pricing.video_api"].includes(String(model.metadata?.parameterSource))) return copy;
    if ((model.metadata?.marketplaceGroup ?? "default") !== "default" || modelGenerationMediaKinds(model).join("+") !== "video" ||
        model.metadata?.autoInterfaceStatus === "incomplete" || model.metadata?.canvasRunnable === false &&
        ![MIAOWU_VIDEO_CONTRACT_PENDING_REASON, "当前分组列出此型号，但尚未提供其参数与调用合同"].includes(String(model.metadata.canvasUnavailableReason))) return copy;
    const declared = remainingVideoModel("miaowu", model.id, copy, { baseUrl: MIAOWU_BASE_URL, group: String(copy.metadata?.marketplaceGroup ?? "default") });
    if (!declared) return copy;
    const operations = model.metadata?.operationsSource === "declared"
      ? declared.operations.filter(operation => model.operations.includes(operation)) : declared.operations;
    if (!operations.length) return copy;
    const metadata: Record<string, unknown> = { ...declared.metadata, canvasRunnable: true };
    delete metadata.canvasUnavailableReason;
    delete metadata.miaowuVideoContractPending;
    return { ...declared, operations, metadata };
  });
  const modelOverrides = Object.fromEntries(
    connectedModels.flatMap((model) =>
      model.metadata?.canvasRunnable === false
        ? []
        : model.outputKinds?.includes("image")
        ? [[model.id, structuredClone(MIAOWU_IMAGE_OVERRIDE)]]
        : ["dream.video_schema", "pricing.video_api"].includes(String(model.metadata?.parameterSource))
        ? []
        : (model.metadata?.marketplaceGroup ?? "default") === "default" && modelGenerationMediaKinds(model).join("+") === "video" &&
          remainingVideoTransport("miaowu", model.id, { model, baseUrl: MIAOWU_BASE_URL, group: String(model.metadata?.marketplaceGroup ?? "default") })
        ? [[model.id, remainingVideoTransport("miaowu", model.id, { model, baseUrl: MIAOWU_BASE_URL, group: String(model.metadata?.marketplaceGroup ?? "default") })!]]
        : model.metadata?.parameterControlsUnavailable === true
        ? [[model.id, structuredClone(MIAOWU_CHAT_VIDEO_OVERRIDE)]]
        : [],
    ),
  );
  return {
    ...connector,
    models: connectedModels,
    modelOverrides,
  };
}

/** 已保存的默认模型仍然在线则保留，否则回退到预置默认或第一个在线模型。 */
export function miaowuDefaultModel(
  models: readonly ModelDescriptor[],
  configured?: string,
): string {
  if (configured && models.some((model) => model.id === configured))
    return configured;
  if (models.some((model) => model.id === MIAOWU_DEFAULT_MODEL))
    return MIAOWU_DEFAULT_MODEL;
  return (
    models.find((model) => model.isDefault)?.id ??
    models[0]?.id ??
    MIAOWU_DEFAULT_MODEL
  );
}
