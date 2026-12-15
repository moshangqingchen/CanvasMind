import type {
  FetchImplementation,
  ModelDescriptor,
  ModelParameterDescriptor,
  ModelParameterOption,
  NormalizedRequest,
  ProviderAdapter,
  ProviderAssetInput,
  ProviderConnectionResolver,
  ProviderTask,
  RemoteArtifact,
  ResolvedProviderConnection,
  ValidationIssue,
  ValidationResult,
} from "./contracts.js";
import { chentuAzImageDescriptor, isChentuAzImageModel, CHENTU_AZ_IMAGE_SIZES } from "./chentu-az.js";
import { isChentuSeedreamOffer } from "./chentu-seedream.js";
import { monsterImageEvidence } from "./monster-image-capabilities.js";
import { cOpenImageRoute, cOpenImageParameters, cOpenImageParameterIssues, applyCOpenImageCapabilities } from "./c-open-image-contract.js";
import type { ProviderRequestEvidence } from "./provider-request-evidence.js";
import { secureSkillImageParameterIssues } from "./secure-skill-image-contract.js";
import { applyHangImageCapabilities, hangImageBaseUrl, hangGptImageBaseUrl } from "./hang-image-contract.js";
import { chuangxiangImageEvidence } from "./chuangxiang-image-capabilities.js";
import { isSecureSkillImageConnection, isSecureSkillImageResult, isSecureSkillSeedreamConnection, SecureSkillImageAdapter } from "./secure-skill-image.js";
import { isSecureSkillSeedreamResult, SecureSkillSeedreamAdapter } from "./secure-skill-seedream.js";
import { applyPdogImageCapabilities, isPdogImageConnection, isPdogImageResult, pdogImageOrigin, PdogImageAdapter } from "./pdog-image.js";
import { applyJiasuImageCapabilities, isJiasuImageConnection, isJiasuImageResult, JiasuImageAdapter } from "./jiasu-images.js";
import { applyJijiuImageCapabilities, isJijiuOpenAIImage, isJijiuMultipartImageEdit, jijiuOpenAIImageParameters, jijiuOpenAIImageRequestIssues, jijiuImageOrigin } from "./jijiu-image-contract.js";
import { applyChuangxiangCurrentImageCapabilities, isChuangxiangImageConnection, isChuangxiangImageResult, ChuangxiangImageAdapter } from "./chuangxiang-images-contract.js";
import { applyChuangxiangMidjourneyCapabilities, isChuangxiangMidjourneyConnection, isChuangxiangMidjourneyResult, ChuangxiangMidjourneyAdapter } from "./chuangxiang-midjourney.js";
import { friModelMidjourneyModel, isFriModelMidjourneyScope, isFriModelMidjourneyResult, FriModelMidjourneyAdapter } from "./frimodel-midjourney.js";
import { isFriModelGeminiAlias } from "./frimodel-gemini.js";
import { applySupplierImageConstraints, isMikotoDocumentedImageSize, supplierImageParameterIssues, supplierImageSizeNominalRatio } from "./supplier-image-constraints.js";
import { isMikotoGptImage, isMikotoImage26Scope, mikotoImage26Parameters, mikotoUrlImageReferences } from "./mikoto-image-contract.js";
import { weAICurrentImageScope, weAIDocumentedImageIssues, weAIDocumentedImageWireParameters } from "./weai-current-image-contract.js";
import { isGenimageImageConnection, genimageImageIssues, genimageImageParameters, genimageImageRatioIssues } from "./genimage-image-capabilities.js";
import { applyVerifiedImageEditingCapabilities, getImageEditingCapabilities, imageEditingConnection, imageEditingRequestIssues,
  imageReferenceAssets, normalizeImageEditingParameters } from "./image-editing-capabilities.js";
import { verifiedTransparentImageEvidence, verifiedTransparentImageJsonEndpoint, verifiedTransparentImageMultipartEditEndpoint } from "./transparent-image-evidence.js";
import { configuredTk1688ImageModel, isTk1688ApiUrl, tk1688ImageParameters, tk1688ImageParameterIssues, tk1688ImagePolicyModelId } from "./tk1688-model-policy.js";
import { BananaImageAdapter, bananaNativeOutputs, bananaImageRoute, applyBananaImageCapabilities, weAiBananaModelUnavailable, GEMINI_NANO_BANANA_21_MODEL } from "./banana-image.js";
import { modelSupportsGenerationMedia } from "./model-media.js";
import { applyUserImageSizePresets } from "./image-size-presets.js";
import { resolveImageModelContract } from "./image-model-contract.js";
import { evaluateImageParameters } from "./image-parameter-contract.js";
import { CHENTU_FORWARDED_QUALITY_DESCRIPTION, chentuFullParameterImage26Quality, userImageQualityValues } from "./user-image-quality-presets.js";
import { referenceImageHostingEnabled, uploadTemporaryReferenceImages } from "./reference-image-hosting.js";
import { assertValidResult, withCanonicalModelFields } from "./contracts.js";
import {
  assetToBlob,
  assertSafeProviderEndpoint,
  ProviderHttpError,
  fetchProviderJson,
  joinUrl,
  mergeHeaders,
  providerFetch,
  requireApiKey,
} from "./http.js";
import {
  WEAI_ADOBE_PER_REQUEST_PRICES,
  WEAI_CODEX_PER_REQUEST_MODEL_GROUP,
  WEAI_CODEX_PER_REQUEST_MODELS,
  weAIModelDescriptors,
  weAIImageDimensionParameters,
  imageSizePreferenceIssues,
  canonicalWeAIModelGroup,
} from "./weai-models.js";

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-image-2";
async function appendImageMask(form: FormData, assets: readonly ProviderAssetInput[] | undefined, fetchImpl: FetchImplementation): Promise<void> {
  const mask = assets?.find(asset => asset.role === "mask");
  if (mask) form.append("mask", await assetToBlob(mask, fetchImpl), "mask.png");
}
const WEAI_DEFAULT_BASE_URL = "https://asian-acc.we-token.cc/v1";

function isWeAITokenEndpoint(
  input: Parameters<FetchImplementation>[0],
): boolean {
  try {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return (
      url.hostname === "we-token.cc" ||
      url.hostname.endsWith(".we-token.cc") ||
      url.hostname === "we-ai.cc" ||
      url.hostname.endsWith(".we-ai.cc")
    );
  } catch {
    return false;
  }
}

/**
 * We-AI needs the same long-lived, direct-network transport for its website
 * metadata endpoints as it does for image requests. Keep this exported so the
 * web app can refresh the official pricing catalogue without falling back to
 * the machine-wide proxy path.
 */
export const weAIFetch: FetchImplementation = providerFetch;
const IMAGE_JSON_ENVELOPE_BYTES = 2 * 1024 * 1024;
const IMAGE_JSON_BYTES_PER_BASE64_OUTPUT = 48 * 1024 * 1024;
const IMAGE_URL_JSON_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const WEAI_ADOBE_TOKEN_GROUP = "生图-openai-adobe-token计费";
const WEAI_GEMINI_GROUP = "gemini香蕉";
const WEAI_AZURE_GROUP = "AZURE-openai";
const WEAI_ADOBE_PER_REQUEST_GROUP = "生图-openai-adobe-按次";
const WEAI_CODEX_TOKEN_GROUP = "生图-openai-codex-token计费";
const WEAI_ADOBE_PER_REQUEST_URL_GROUP = "生图-openai-adobe-按次-返回url";
const WEAI_GEMINI_DEFAULT_MODEL = "gemini-3.1-flash-image";
const MIKOTO_GEMINI_GROUP = "Gemini 原生图片";
const MIKOTO_GEMINI_DEFAULT_MODEL = "gemini-3.1-flash-image-preview";
const WEAI_GEMINI_DEFAULT_IMAGE_SIZE = "4K";
const MIKOTO_GEMINI_DEFAULT_IMAGE_SIZE = "4K";
const WEAI_GEMINI_MAX_INPUT_IMAGES = 14;
const WEAI_GEMINI_MAX_INPUT_IMAGE_BYTES = 20 * 1024 * 1024;

function imageJsonMaxResponseBytes(
  parameters: Readonly<Record<string, unknown>> | undefined,
  returnsUrl: boolean,
  supplierKey?: string,
): number {
  // These gateways are documented as URL-capable, but some model groups
  // still return a Base64 payload even when response_format=url is requested.
  // Use the normal Base64 budget for that supplier instead of the smaller URL
  // envelope limit, so successful 4K results are not rejected locally.
  if (returnsUrl && supplierKey !== "chentu" && supplierKey !== "weai")
    return IMAGE_URL_JSON_MAX_RESPONSE_BYTES;
  const requested = parameters?.["n"];
  const count =
    typeof requested === "number" &&
    Number.isSafeInteger(requested) &&
    requested >= 1 &&
    requested <= 10
      ? requested
      : 1;
  return IMAGE_JSON_ENVELOPE_BYTES + IMAGE_JSON_BYTES_PER_BASE64_OUTPUT * count;
}

export type WeAIGeminiProtocol =
  "gemini-generate-content" | "gemini-openai-compatible";

const WEAI_GEMINI_IMAGE_MODELS = new Set([
  "gemini-3.1-flash-image",
  "gemini-3-pro-image",
]);
const MIKOTO_GEMINI_IMAGE_MODELS = new Set([
  "gemini-3.1-flash-image-preview",
  "gemini-3-pro-image-preview",
  "gemini-2.5-flash-image",
]);
const MIKOTO_GEMINI_GROUPS = new Set([
  MIKOTO_GEMINI_GROUP,
  "gemini-3.1-flash-image-preview",
  "gemini-3-pro-image-preview",
  "香蕉2 1k2k",
  "香蕉pro 1k2k",
  "香蕉2",
  "香蕉pro",
  "gemini-2.5-flash-image",
  "香蕉2.5flash无4k",
]);
const MIKOTO_GEMINI_GROUP_MODELS: Readonly<Record<string, readonly string[]>> = {
  [MIKOTO_GEMINI_GROUP]: [
    "gemini-3.1-flash-image-preview",
    "gemini-3-pro-image-preview",
  ],
  "gemini-3.1-flash-image-preview": ["gemini-3.1-flash-image-preview"],
  "gemini-3-pro-image-preview": ["gemini-3-pro-image-preview"],
  "香蕉2 1k2k": ["gemini-3.1-flash-image-preview"],
  "香蕉pro 1k2k": ["gemini-3-pro-image-preview"],
  香蕉2: ["gemini-3.1-flash-image-preview"],
  香蕉pro: ["gemini-3-pro-image-preview"],
  "gemini-2.5-flash-image": ["gemini-2.5-flash-image"],
  "香蕉2.5flash无4k": ["gemini-2.5-flash-image"],
};
const MIKOTO_GEMINI_GROUP_SIZES: Readonly<
  Record<string, readonly string[]>
> = {
  [MIKOTO_GEMINI_GROUP]: ["1K", "2K", "4K"],
  "gemini-3.1-flash-image-preview": ["1K", "2K", "4K"],
  "gemini-3-pro-image-preview": ["1K", "2K", "4K"],
  香蕉2: ["1K", "2K"],
  香蕉pro: ["1K", "2K"],
  "香蕉2 1k2k": ["1K", "2K"],
  "香蕉pro 1k2k": ["1K", "2K"],
  "gemini-2.5-flash-image": ["1K", "2K", "4K"],
  "香蕉2.5flash无4k": ["1K", "2K"],
};
const ALL_GEMINI_IMAGE_MODELS = new Set([
  ...WEAI_GEMINI_IMAGE_MODELS,
  ...MIKOTO_GEMINI_IMAGE_MODELS,
]);

const WEAI_GEMINI_MODEL_ALIASES: Readonly<Record<string, string>> = {
  "gemini-3-pro-image-preview": "gemini-3-pro-image",
  "gemini-3.0-pro-image": "gemini-3-pro-image",
  "gemini-3.0-pro-image-preview": "gemini-3-pro-image",
  "gemini-3.1-flash-image-preview": "gemini-3.1-flash-image",
};

const WEAI_GROUP_MODELS: Readonly<Record<string, readonly string[]>> = {
  [WEAI_CODEX_PER_REQUEST_MODEL_GROUP]: WEAI_CODEX_PER_REQUEST_MODELS,
  // These exact older IDs are still returned by the current group Key.
  // Model membership is separate from the newer Adobe guide's parameter scope.
  [WEAI_ADOBE_TOKEN_GROUP]: ["gpt-image-1", "gpt-image-1.5", "gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"],
  [WEAI_GEMINI_GROUP]: [...WEAI_GEMINI_IMAGE_MODELS],
  [WEAI_AZURE_GROUP]: ["gpt-image-1", "gpt-image-1.5", "gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"],
  [WEAI_ADOBE_PER_REQUEST_GROUP]: [
    "gpt-image-2",
    "gpt-image-2-low",
    "gpt-image-2-medium",
    "gpt-image-2-high",
  ],
  // Same official group and existing Key returned real PNGs and scoped bills
  // for these complete IDs on 2026-10-09. Other groups remain independent.
  [WEAI_CODEX_TOKEN_GROUP]: ["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"],
  [WEAI_ADOBE_PER_REQUEST_URL_GROUP]: ["gpt-image-2"],
  [MIKOTO_GEMINI_GROUP]: [
    "gemini-3.1-flash-image-preview",
    "gemini-3-pro-image-preview",
  ],
};

function isGeminiImageModel(model: string): boolean {
  return ALL_GEMINI_IMAGE_MODELS.has(model);
}

function isMikotoGeminiGroup(group: string | undefined): boolean {
  return group !== undefined && MIKOTO_GEMINI_GROUPS.has(group);
}

function mikotoGeminiAllowedSizes(group: string | undefined): ReadonlySet<string> {
  return new Set(
    MIKOTO_GEMINI_GROUP_SIZES[group ?? MIKOTO_GEMINI_GROUP] ?? [
      "1K",
      "2K",
      "4K",
    ],
  );
}

function mikotoGeminiDefaultModel(group: string | undefined): string {
  return MIKOTO_GEMINI_GROUP_MODELS[group ?? MIKOTO_GEMINI_GROUP]?.[0] ??
    MIKOTO_GEMINI_DEFAULT_MODEL;
}

function canonicalWeAIGeminiModel(model: string): string {
  return WEAI_GEMINI_MODEL_ALIASES[model.trim()] ?? model.trim();
}

/**
 * New API gateways frequently label image routes by family rather than with
 * the literal word "image" (for example Nano Banana, FLUX, or Seedream).
 * FriModel is still queried live with the exact saved key; this only decides
 * which returned IDs are appropriate for an image node.
 */
function isFriModelImageCandidate(model: string): boolean {
  return /(?:image|banana|flux|seedream|imagen|dall-e|doubao|hunyuan|qwen[-_]?image|z[-_]?image|stable[-_]?diffusion|sdxl|wanx)/iu.test(
    model,
  );
}

/**
 * FriModel's current Images edit specification accepts the image model from
 * the current Key's group list (https://ai-doc.apifox.cn/473749172e0.md).
 * Include the exact official Image 2.5 IDs without borrowing Adobe quality
 * rules or treating arbitrary image-looking IDs as an Images edit contract.
 */
function friModelSupportsImageEdit(model: string): boolean {
  return /^gpt-image-2(?:-|$)/iu.test(model.trim()) || /^gpt-image-2\.5-(?:(?:flare|sunburst)(?:-adobe)?|4k)$/iu.test(model.trim()) || isFriModelAdobeImage26(model);
}

/** Current same-Key Adobe inventory; generic Images docs accept its exact IDs. */
function isFriModelAdobeImage26(model: string): boolean {
  return ["gpt-image-2.6-flare-adobe", "gpt-image-2.6-sunburst-adobe"].includes(model.trim());
}

function isFriModelImage25(model: string): boolean {
  return /^gpt-image-2\.5(?:-(?:(?:flare|sunburst)(?:-adobe)?|4k))?$/iu.test(model.trim());
}

function isChentuImageCandidate(model: string): boolean {
  return /(?:image|dall-e|banana|flux|seedream|imagen|doubao|hunyuan|qwen[-_]?image|z[-_]?image|stable[-_]?diffusion|sdxl|wanx)/iu.test(
    model,
  );
}

function usesKeyedLiveImageInventory(supplierKey: string | undefined): boolean {
  return supplierKey === "frimodel" || supplierKey === "chentu";
}

const WEAI_GEMINI_ASPECT_RATIOS = new Set([
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
  "1:8",
  "8:1",
  "1:4",
  "4:1",
]);

const MIKOTO_GEMINI_ASPECT_RATIOS = new Set([
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
]);

const WEAI_GEMINI_NATIVE_IMAGE_SIZES = new Set(["512", "1K", "2K", "4K"]);
const WEAI_GEMINI_COMPAT_IMAGE_SIZES = new Set(["1K", "2K", "4K"]);

type ImageProviderProfile = "openai" | "weai";

interface OpenAIModelList {
  data?: Array<{ id?: unknown }>;
}

interface GeminiModelList {
  models?: Array<{ name?: unknown }>;
  data?: Array<{ id?: unknown }>;
}

interface OpenAIImageData {
  b64_json?: unknown;
  url?: unknown;
  mime_type?: unknown;
  output_format?: unknown;
  revised_prompt?: unknown;
}

interface OpenAIImageResponse {
  created?: unknown;
  data?: OpenAIImageData[];
  output_format?: unknown;
}

interface FriModelChatChoice {
  message?: {
    content?: unknown;
    images?: unknown;
    image_url?: unknown;
  };
  text?: unknown;
}

interface FriModelChatResponse {
  created?: unknown;
  choices?: FriModelChatChoice[];
  data?: OpenAIImageData[];
}

interface GeminiInlineData {
  data?: unknown;
  mimeType?: unknown;
  mime_type?: unknown;
}

interface GeminiPart {
  inlineData?: unknown;
  inline_data?: unknown;
  text?: unknown;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
}

interface OpenAIImageTaskResult {
  upstreamRequestEvidence?: ProviderRequestEvidence;
  response:
    OpenAIImageResponse | GeminiGenerateContentResponse | FriModelChatResponse;
  outputFormat: string;
  protocol?:
    | "openai-images"
    | "frimodel-images"
    | "frimodel-chat-completions"
    | WeAIGeminiProtocol;
}

interface ImageFormatDescriptor {
  format: "png" | "jpeg" | "webp" | "gif";
  mimeType: `image/${ImageFormatDescriptor["format"]}`;
  extension: ImageFormatDescriptor["format"];
}

const IMAGE_FORMATS: Readonly<
  Record<ImageFormatDescriptor["format"], ImageFormatDescriptor>
> = {
  png: { format: "png", mimeType: "image/png", extension: "png" },
  jpeg: { format: "jpeg", mimeType: "image/jpeg", extension: "jpeg" },
  webp: { format: "webp", mimeType: "image/webp", extension: "webp" },
  gif: { format: "gif", mimeType: "image/gif", extension: "gif" },
};

const WEAI_ADOBE_IMAGE_FIELDS = ["n", "size", "quality", "background", "output_format", "response_format"] as const;
const WEAI_ADOBE_IMAGE_26_FIELDS = ["complexity", "frame_count", "frame_duration_ms"] as const;

const SUPPORTED_INPUT_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const MAX_EDIT_IMAGE_BYTES = 50 * 1024 * 1024;

const IMAGE_PARAMETER_DESCRIPTORS: readonly ModelParameterDescriptor[] = [
  {
    key: "aspect_ratio",
    label: "画面比例",
    control: "select",
    valueType: "string",
    default: "auto",
    options: [
      { label: "自动（提示词优先，其次参考图）", value: "auto" },
      { label: "方形 1:1", value: "1:1" },
      { label: "横向 16:9", value: "16:9" },
      { label: "竖向 9:16", value: "9:16" },
      { label: "横向 4:3", value: "4:3" },
      { label: "竖向 3:4", value: "3:4" },
      { label: "横向 3:2", value: "3:2" },
      { label: "竖向 2:3", value: "2:3" },
    ],
    description:
      "自动模式优先读取提示词中的比例；提示词没有明确比例时跟随第一张参考图",
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "size",
    label: "精确尺寸",
    control: "text",
    valueType: "string",
    placeholder: "例如 1024x1024（可选）",
    options: [
      { label: "方形 1024 x 1024", value: "1024x1024" },
      { label: "横向 1536 x 1024", value: "1536x1024" },
      { label: "竖向 1024 x 1536", value: "1024x1536" },
    ],
    description: "填写精确尺寸后，不再发送画面比例",
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "quality",
    label: "质量",
    control: "select",
    valueType: "string",
    default: "high",
    options: [
      { label: "自动", value: "auto" },
      { label: "低", value: "low" },
      { label: "中", value: "medium" },
      { label: "高", value: "high" },
    ],
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "n",
    label: "数量",
    control: "number",
    valueType: "integer",
    default: 1,
    min: 1,
    max: 10,
    step: 1,
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "output_format",
    label: "格式",
    control: "select",
    valueType: "string",
    default: "png",
    options: [
      { label: "PNG", value: "png" },
      { label: "JPEG", value: "jpeg" },
      { label: "WebP", value: "webp" },
    ],
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "output_compression",
    label: "压缩率",
    control: "number",
    valueType: "integer",
    min: 0,
    max: 100,
    step: 1,
    placeholder: "100",
    description: "仅 JPEG 与 WebP 使用",
    operations: ["image.generate", "image.edit"],
  },
];

/**
 * FriModel's GPT Image guide documents the common 1K/2K/4K sizes below.
 * The four very narrow 1K entries in the published table fall below the
 * documented 655,360-pixel minimum, so they are intentionally omitted from
 * the selectable presets. The request path sends only documented FriModel
 * Images fields, including background and output_format.
 */
const FRIMODEL_GPT_IMAGE_SIZE_OPTIONS: readonly ModelParameterOption[] = [
  { label: "自动（提示词优先，其次参考图）", value: "auto" },
  { label: "1K · 1:1 · 1024 × 1024", value: "1024x1024" },
  { label: "1K · 2:3 · 1024 × 1536", value: "1024x1536" },
  { label: "1K · 3:2 · 1536 × 1024", value: "1536x1024" },
  { label: "1K · 3:4 · 768 × 1024", value: "768x1024" },
  { label: "1K · 4:3 · 1024 × 768", value: "1024x768" },
  { label: "1K · 4:5 · 768 × 960", value: "768x960" },
  { label: "1K · 5:4 · 960 × 768", value: "960x768" },
  { label: "1K · 9:16 · 1088 × 1920", value: "1088x1920" },
  { label: "1K · 16:9 · 1920 × 1088", value: "1920x1088" },
  { label: "1K · 21:9 · 1920 × 816", value: "1920x816" },
  { label: "1K · 9:21 · 816 × 1920", value: "816x1920" },
  { label: "2K · 1:1 · 2048 × 2048", value: "2048x2048" },
  { label: "2K · 2:3 · 2048 × 3072", value: "2048x3072" },
  { label: "2K · 3:2 · 3072 × 2048", value: "3072x2048" },
  { label: "2K · 3:4 · 2048 × 2736", value: "2048x2736" },
  { label: "2K · 4:3 · 2736 × 2048", value: "2736x2048" },
  { label: "2K · 4:5 · 1600 × 2000", value: "1600x2000" },
  { label: "2K · 5:4 · 2000 × 1600", value: "2000x1600" },
  { label: "2K · 9:16 · 1440 × 2560", value: "1440x2560" },
  { label: "2K · 16:9 · 2560 × 1440", value: "2560x1440" },
  { label: "2K · 21:9 · 2560 × 1104", value: "2560x1104" },
  { label: "2K · 9:21 · 1104 × 2560", value: "1104x2560" },
  { label: "2K · 1:2 · 1024 × 2048", value: "1024x2048" },
  { label: "2K · 2:1 · 2048 × 1024", value: "2048x1024" },
  { label: "2K · 1:3 · 672 × 2016", value: "672x2016" },
  { label: "2K · 3:1 · 2016 × 672", value: "2016x672" },
  { label: "4K · 1:1 · 2880 × 2880", value: "2880x2880" },
  { label: "4K · 2:3 · 2352 × 3520", value: "2352x3520" },
  { label: "4K · 3:2 · 3520 × 2352", value: "3520x2352" },
  { label: "4K · 3:4 · 2480 × 3312", value: "2480x3312" },
  { label: "4K · 4:3 · 3312 × 2480", value: "3312x2480" },
  { label: "4K · 4:5 · 2560 × 3200", value: "2560x3200" },
  { label: "4K · 5:4 · 3200 × 2560", value: "3200x2560" },
  { label: "4K · 9:16 · 2160 × 3840", value: "2160x3840" },
  { label: "4K · 16:9 · 3840 × 2160", value: "3840x2160" },
  { label: "4K · 21:9 · 3840 × 1648", value: "3840x1648" },
  { label: "4K · 9:21 · 1648 × 3840", value: "1648x3840" },
  { label: "4K · 1:2 · 1920 × 3840", value: "1920x3840" },
  { label: "4K · 2:1 · 3840 × 1920", value: "3840x1920" },
  { label: "4K · 1:3 · 1280 × 3840", value: "1280x3840" },
  { label: "4K · 3:1 · 3840 × 1280", value: "3840x1280" },
];

function friModelImageParameterDescriptors(
  modelId: string,
): readonly ModelParameterDescriptor[] {
  const fixedQuality = /^gpt-image-2-(low|medium|high)$/iu.exec(modelId.trim())?.[1]?.toLowerCase();
  const ownsPixelTable = /^gpt-image-2(?:-(?:low|medium|high))?$/iu.test(modelId.trim());
  const openImage25Quality = isFriModelAdobeImage26(modelId) || isFriModelImage25(modelId) && !/^gpt-image-2\.5-(?:flare|sunburst)-adobe$/iu.test(modelId.trim());
  return [
    {
      key: "size",
      label: "输出分辨率（size）",
      control: "dimensions",
      valueType: "string",
      default: "auto",
      ...(ownsPixelTable ? { min: 16, max: 3840, step: 16 } : {}),
      allowCustomValue: true,
      options: ownsPixelTable ? FRIMODEL_GPT_IMAGE_SIZE_OPTIONS : [{ label: "自动（省略 size）", value: "auto" }],
      description:
        ownsPixelTable ? "FriModel 官方文档支持 1K、2K、4K 常见尺寸；最长边不超过 3840px，两边需为 16 的倍数。" : "此完整型号 size 为开放字符串；没有对应逐比例像素表，不套用 GPT2 的范围或步长。",
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "quality",
      label: "质量（quality）",
      control: openImage25Quality ? "text" : "select",
      valueType: "string",
      default: isFriModelAdobeImage26(modelId) ? "auto" : isFriModelImage25(modelId) ? "max" : fixedQuality ?? "high",
      ...(openImage25Quality ? { allowCustomValue: true } : {}),
      options: openImage25Quality ? [{ label: "自动（auto）", value: "auto" }, ...(isFriModelAdobeImage26(modelId) ? [] : [{ label: "最高偏好（max）", value: "max" }])] : fixedQuality
        ? [
            {
              label: `${fixedQuality === "low" ? "低" : fixedQuality === "medium" ? "中" : "高"}（${fixedQuality}，模型固定）`,
              value: fixedQuality,
            },
          ]
        : [
            { label: "自动（auto）", value: "auto" },
            { label: "低（low）", value: "low" },
            { label: "中（medium）", value: "medium" },
            { label: "高（high）", value: "high" },
            ...(isFriModelImage25(modelId) ? [
              { label: "超高（xhigh）", value: "xhigh" },
              { label: "最高（max）", value: "max" },
            ] : []),
          ],
      description: fixedQuality
        ? `gpt-image-2-${fixedQuality} 是 FriModel 模型广场的固定${fixedQuality.toUpperCase()}质量模型。`
        : isFriModelAdobeImage26(modelId) ? "此完整 Adobe 2.6 型号质量为开放字符串；未公布枚举或最高质量，不借用 Image 2.5 质量表，用户输入按原值发送。" : openImage25Quality ? "当前完整型号未公布完整质量枚举；max 为应用最高质量偏好，开放字符串按原值发送。" : "FriModel 图片接口指南支持 auto、low、medium、high；默认使用 high。",
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "background",
      label: "背景模式（background）",
      control: "select",
      valueType: "string",
      default: "auto",
      options: [
        { label: "自动（auto）", value: "auto" },
        { label: "不透明（opaque）", value: "opaque" },
        { label: "透明（transparent）", value: "transparent" },
      ],
      description: "FriModel 图片生成文档支持 auto、opaque、transparent。",
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "output_format",
      label: "输出格式（output_format）",
      control: "select",
      valueType: "string",
      default: "png",
      options: [
        { label: "PNG", value: "png" },
        { label: "JPEG", value: "jpeg" },
        { label: "WebP", value: "webp" },
      ],
      description: "FriModel 图片生成文档支持 png、jpeg、webp；响应通过 b64_json 返回。",
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "n",
      label: "数量（n）",
      control: "number",
      valueType: "integer",
      default: 1,
      min: 1,
      step: 1,
      description: "FriModel Images 指南声明可选整数 n，建议先使用 1；官网未公布数量上限。1 是应用默认值，显式数量按原值发送。",
      operations: ["image.generate", "image.edit"],
    },
  ];
}

function friModelPriceLabel(modelId: string, group?: string): string | undefined {
  const id = modelId.trim().toLowerCase();
  if (id === "gpt-image-2-adobe") return "$0.05/图片";
  if (id === "gpt-image-2-high") return "$0.09/请求";
  if (id.includes("gemini") && id.includes("image"))
    return "$0.1/请求";
  if (id === "gpt-image-2-w" || id === "gpt-image-2-wc")
    return "$0.025/请求";
  if (id === "gpt-image-2")
    return group === "gpt_image_adobe" ? "$0.05/图片" : "$0.025/请求";
  return undefined;
}

const CHENTU_GPT_1K_SIZES = [
  "auto",
  "720x1280",
  "1280x720",
  "1024x1024",
  "1024x768",
  "768x1024",
  "1680x720",
  "1824x1024",
  "1024x1824",
  "1344x1024",
  "1024x1344",
  "1536x1024",
  "1024x1536",
  "1792x768",
  "768x1792",
  "1792x1024",
  "1024x1792",
] as const;
const CHENTU_GPT_2K_SIZES = [
  "2048x2048",
  "2048x1360",
  "1360x2048",
  "2048x1152",
  "1152x2048",
  "2048x1536",
  "1536x2048",
  "2048x896",
  "896x2048",
] as const;
const CHENTU_GPT_4K_SIZES = [
  "2880x2880",
  "3520x2336",
  "2336x3520",
  "3840x2160",
  "2160x3840",
  "3312x2480",
  "2480x3312",
  "3840x1648",
  "1648x3840",
] as const;
const CHENTU_GPT_FREE_SIZES = [
  "auto",
  ...CHENTU_GPT_1K_SIZES.slice(1),
  ...CHENTU_GPT_2K_SIZES,
  ...CHENTU_GPT_4K_SIZES,
] as const;
const CHENTU_GEMINI_1K_SIZES = [
  "1024x1024",
  "848x1264",
  "1264x848",
  "896x1200",
  "1200x896",
  "928x1152",
  "1152x928",
  "768x1376",
  "1376x768",
  "1584x672",
] as const;
const CHENTU_GEMINI_2K_SIZES = [
  "2048x2048",
  "1696x2528",
  "2528x1696",
  "1792x2400",
  "2400x1792",
  "1856x2304",
  "2304x1856",
  "1536x2752",
  "2752x1536",
  "3168x1344",
] as const;
const CHENTU_GEMINI_4K_SIZES = [
  "4096x4096",
  "3392x5056",
  "5056x3392",
  "3584x4800",
  "4800x3584",
  "3712x4608",
  "4608x3712",
  "3072x5504",
  "5504x3072",
  "6336x2688",
] as const;

const CHENTU_GPT_1K_RATIOS = [
  "自动",
  "9:16",
  "16:9",
  "1:1",
  "4:3",
  "3:4",
  "21:9",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
  "9:21",
  "7:4",
  "4:7",
] as const;
const CHENTU_GPT_HIGH_RES_RATIOS = [
  "1:1",
  "3:2",
  "2:3",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "21:9",
  "9:21",
] as const;
const CHENTU_GPT_FREE_RATIOS = [
  "自动",
  ...CHENTU_GPT_1K_RATIOS.slice(1),
  ...CHENTU_GPT_HIGH_RES_RATIOS,
  ...CHENTU_GPT_HIGH_RES_RATIOS,
] as const;

type ChentuResolutionTier = "1K" | "2K" | "4K";

function isChentuFlexibleSizeModel(model: string): boolean {
  return /自由传参/iu.test(model);
}

function chentuModelResolutionTier(
  model: string,
): ChentuResolutionTier | undefined {
  if (/^gpt-image-2(?:-1k)?$/u.test(model)) return "1K";
  if (/^gpt-image-2-2k$/u.test(model)) return "2K";
  if (/^gpt-image-2-4k$/u.test(model)) return "4K";
  if (/^gemini-.*-image-1k$/u.test(model)) return "1K";
  if (/^gemini-.*-image-2k$/u.test(model)) return "2K";
  if (/^gemini-.*-image-4k$/u.test(model)) return "4K";
  return undefined;
}
const CHENTU_GEMINI_RATIOS = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
] as const;

function chentuAllowedSizes(model: string): readonly string[] {
  if (/^gpt-image-2(?:-1k)?$/u.test(model)) return CHENTU_GPT_1K_SIZES;
  if (model === "gpt-image-2-2k") return CHENTU_GPT_2K_SIZES;
  if (model === "gpt-image-2-4k") return CHENTU_GPT_4K_SIZES;
  if (/^gemini-.*-image-1k$/u.test(model)) return CHENTU_GEMINI_1K_SIZES;
  if (/^gemini-.*-image-2k$/u.test(model)) return CHENTU_GEMINI_2K_SIZES;
  if (/^gemini-.*-image-4k$/u.test(model)) return CHENTU_GEMINI_4K_SIZES;
  return [];
}

function chentuSizeRatios(model: string): readonly string[] {
  if (/^gpt-image-2(?:-1k)?$/u.test(model)) return CHENTU_GPT_1K_RATIOS;
  if (/^gpt-image-2-(?:2k|4k)$/u.test(model)) return CHENTU_GPT_HIGH_RES_RATIOS;
  if (/^gemini-.*-image-(?:1k|2k|4k)$/u.test(model))
    return CHENTU_GEMINI_RATIOS;
  return [];
}

function chentuSizeOptions(model: string) {
  const flexible = isChentuFlexibleSizeModel(model);
  const sizes = flexible ? CHENTU_GPT_FREE_SIZES : chentuAllowedSizes(model);
  const ratios = flexible ? CHENTU_GPT_FREE_RATIOS : chentuSizeRatios(model);
  return sizes.map((value, index) => {
    const ratio = ratios[index];
    const tier = flexible
      ? index === 0
        ? undefined
        : index < CHENTU_GPT_1K_SIZES.length
          ? "1K"
          : index < CHENTU_GPT_1K_SIZES.length + CHENTU_GPT_2K_SIZES.length
            ? "2K"
            : "4K"
      : chentuModelResolutionTier(model);
    return {
      label:
        value === "auto"
          ? "自动（提示词优先，其次参考图）"
          : ratio
            ? `${tier ? `${tier} · ` : ""}${ratio} · ${value.replace("x", " × ")}`
            : value.replace("x", " × "),
      value,
    };
  });
}

function chentuModelPrice(model: string, group?: string): string {
  if (isChentuOfficialModelGroup(group)) return "￥ 0.18 / 请求";
  if (model === "gpt-image-2") return "￥ 0.015 / 请求";
  if (model === "gpt-image-2-1k" || model === "gpt-image-2-2k")
    return "￥ 0.022 / 请求";
  if (model === "gpt-image-2-4k" || model === "gpt-image-2自由传参")
    return "￥ 0.05 / 请求";
  if (/^gemini-3\.1-flash-image-(?:1k|2k|4k)$/u.test(model))
    return "￥ 0.06 / 请求";
  if (/^gemini-3-pro-image-(?:1k|2k|4k)$/u.test(model)) return "￥ 0.09 / 请求";
  return "以辰途模型广场为准";
}

function isChentuGptImageModel(model: string): boolean {
  return isChentuAzImageModel(model) || /^gpt-image-\d+(?:\.\d+)*(?:-|$)/iu.test(model) || model === "gpt-image-2自由传参";
}

function chentuModelDisplayName(model: string): string {
  if (model === "gpt-image-2自由传参") return "GPT Image 2 · 自由传参";
  return model
    .replace(/^gemini-3\.1-flash-image-/u, "Gemini 3.1 Flash Image · ")
    .replace(/^gemini-3-pro-image-/u, "Gemini 3 Pro Image · ")
    .replace(/^gpt-image-2-/u, "GPT Image 2 · ")
    .replace(/^gpt-image-2$/u, "GPT Image 2");
}

function chentuOfficialQuality(_model: string): "standard" {
  // Keep the documented default separate from the user's requested high/max.
  return "standard";
}

function chentuModelDescriptor(
  id: string,
  isDefault: boolean,
  group?: string,
): ModelDescriptor {
  const az = chentuAzImageDescriptor(id, group);
  if (az) return { ...az, isDefault, name: `${id}（按量计费，以渠道账单为准）` };
  const sizes = chentuAllowedSizes(id);
  const sizeOptions = chentuSizeOptions(id);
  const supportsQuality = isChentuGptImageModel(id);
  const supportsCustomSize = isChentuFlexibleSizeModel(id);
  const officialGroup = isChentuOfficialModelGroup(group);
  const price = chentuModelPrice(id, group);
  const outputFormat = IMAGE_PARAMETER_DESCRIPTORS.find(
    (parameter) => parameter.key === "output_format",
  );
  const quality = IMAGE_PARAMETER_DESCRIPTORS.find(
    (parameter) => parameter.key === "quality",
  );
  const officialQuality = chentuOfficialQuality(id);
  const sizeParameter: ModelParameterDescriptor = supportsCustomSize
    ? {
        key: "size",
        label: "输出分辨率（size）",
        control: "dimensions",
        valueType: "string",
        default: "auto",
        min: 16,
        max: 8192,
        step: 16,
        options: sizeOptions,
        description:
          "自动模式优先读取提示词中的比例，其次参考图；选择 1K、2K 或 4K 后显示对应常用尺寸，也可填写自定义像素尺寸。",
        operations: ["image.generate", "image.edit"],
      }
    : sizes.length > 0 && sizes[0] !== undefined
      ? {
          key: "size",
          label: "精确尺寸（辰途文档）",
          control: "select",
          valueType: "string",
          default: sizes[0],
          options: sizeOptions,
          description:
            "尺寸必须来自该模型的辰途 API 文档；不要按倍率自行换算。",
          operations: ["image.generate", "image.edit"],
        }
      : {
          key: "size",
          label: "自定义尺寸",
          control: "text",
          valueType: "string",
          placeholder: "例如 3360x4480",
          description:
            "可直接填写像素尺寸；提交前请先用实际请求验证该渠道是否接受目标比例。",
          operations: ["image.generate", "image.edit"],
        };
  return {
    id,
    name: `${chentuModelDisplayName(id)}（${price}）`,
    description: supportsCustomSize
      ? `辰途 API 自由传参图片模型；价格 ${price}，可直接填写供应商支持的自定义尺寸。`
      : `辰途 API 图片模型；价格 ${price}。模型权限通过当前 API Key 的 /v1/models 实时扫描，尺寸仅开放官方文档列出的精确值。`,
    operations: ["image.generate", "image.edit"],
    parameters: [
      sizeParameter,
      {
        key: "n",
        label: "生成张数",
        control: "number",
        valueType: "integer",
        default: 1,
        min: 1,
        max: officialGroup ? 10 : 1,
        step: 1,
        description: officialGroup
          ? "image2 官 key 官方文档支持每次生成 1–10 张。"
          : "同步画布任务一次生成 1 张；批量或高分辨率任务请拆分或使用供应商异步接口。",
        operations: ["image.generate", "image.edit"],
      },
      {
        key: "response_format",
        label: "返回方式",
        control: "select",
        valueType: "string",
        default: "url",
        options: [{ label: "URL（推荐，辰途链接有效 2 小时）", value: "url" }],
        operations: ["image.generate", "image.edit"],
      },
      ...(supportsQuality && quality
        ? [
            chentuFullParameterImage26Quality(id, group) ?? {
              ...quality,
              ...(officialGroup
                ? {
                    default: officialQuality,
                    options: [
                      {
                        label:
                          officialQuality === "standard"
                            ? "标准（standard）"
                            : `${officialQuality === "high" ? "高" : officialQuality === "medium" ? "中" : "低"}（${officialQuality}，模型档位固定）`,
                        value: officialQuality,
                      },
                    ],
                    description: "image2 官 key 文档默认 standard；旧 standard 与自动值省略字段，显式质量按用户选择发送。",
                    operations: ["image.generate"],
                  }
                : {
                    description: CHENTU_FORWARDED_QUALITY_DESCRIPTION,
                  }),
            } as ModelParameterDescriptor,
          ]
        : []),
      ...(officialGroup && supportsQuality
        ? [
            {
              key: "style",
              label: "画风（style）",
              control: "select",
              valueType: "string",
              default: "vivid",
              options: [{ label: "鲜明（vivid）", value: "vivid" }],
              description: "image2 官 key 官方文档支持 vivid 画风。",
              operations: ["image.generate"],
            } as ModelParameterDescriptor,
          ]
        : []),
      ...(!officialGroup && outputFormat ? [outputFormat] : []),
    ],
    limits: {
      maxInputImages: 10,
      supportedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
    },
    metadata: { supplier: "chentu", liveInventory: true },
    isDefault,
  };
}

const WEAI_IMAGE_PARAMETER_DESCRIPTORS: readonly ModelParameterDescriptor[] = [
            {
    key: "aspect_ratio",
    label: "画面比例",
    control: "select",
    valueType: "string",
    default: "auto",
    options: [
      { label: "自动（优先提示词，其次参考图）", value: "auto" },
      { label: "方形 1:1", value: "1:1" },
      { label: "横向 16:9", value: "16:9" },
      { label: "竖向 9:16", value: "9:16" },
      { label: "横向 4:3", value: "4:3" },
      { label: "竖向 3:4", value: "3:4" },
      { label: "横向 3:2", value: "3:2" },
      { label: "竖向 2:3", value: "2:3" },
    ],
    description: "自动模式优先读取提示词中的比例；未指定时跟随第一张参考图",
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "size",
    label: "输出分辨率（size）",
    control: "dimensions",
    valueType: "string",
    default: "auto",
    min: 16,
    max: 3840,
    step: 16,
    options: [
      { label: "自动（提示词优先，其次参考图）", value: "auto" },
      { label: "1K 方图 · 1024 × 1024", value: "1024x1024" },
      {
        label: "常用横图 · 1536 × 1024（非 1K 档）",
        value: "1536x1024",
      },
      {
        label: "常用竖图 · 1024 × 1536（非 1K 档）",
        value: "1024x1536",
      },
      { label: "2K 方图 · 2048 × 2048", value: "2048x2048" },
      { label: "2K 横图 16:9 · 2048 × 1152", value: "2048x1152" },
      { label: "4K 方图 1:1 · 2160 × 2160", value: "2160x2160" },
      { label: "4K 横图 16:9 · 3840 × 2160", value: "3840x2160" },
      { label: "4K 竖图 9:16 · 2160 × 3840", value: "2160x3840" },
      { label: "4K 横图 4:3 · 2880 × 2160", value: "2880x2160" },
      { label: "4K 竖图 3:4 · 2160 × 2880", value: "2160x2880" },
      { label: "4K 横图 3:2 · 3264 × 2176", value: "3264x2176" },
      { label: "4K 竖图 2:3 · 2176 × 3264", value: "2176x3264" },
      { label: "4K 超宽 21:9 · 3840 × 1648", value: "3840x1648" },
    ],
    description:
      "自动模式由模型优先按提示词决定尺寸，其次参考图；手动选择时作为 Images API 的 size 参数发送",
    operations: ["image.generate", "image.edit"],
  },
  {
    key: "n",
    label: "生成张数",
    control: "number",
    valueType: "integer",
    default: 1,
    min: 1,
    max: 1,
    step: 1,
    description: "当前 CODEX 分组单次仅支持 1 张；批量任务请在画布中拆分",
    operations: ["image.generate", "image.edit"],
  },
];

const WEAI_GEMINI_NATIVE_PARAMETER_DESCRIPTORS: readonly ModelParameterDescriptor[] =
  [
    {
      key: "aspect_ratio",
      label: "画面比例",
      control: "select",
      valueType: "string",
      default: "auto",
      options: [
        { label: "自动", value: "auto" },
        ...[...WEAI_GEMINI_ASPECT_RATIOS].map((value) => ({
          label: value,
          value,
        })),
      ],
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "image_size",
      label: "输出分辨率",
      control: "select",
      valueType: "string",
      default: WEAI_GEMINI_DEFAULT_IMAGE_SIZE,
      options: [
        {
          label: "自动（提示词优先，其次参考图）",
          value: "auto",
        },
        ...[...WEAI_GEMINI_NATIVE_IMAGE_SIZES].map((value) => ({
          label: value === "512" ? "512 px" : value,
          value,
        })),
      ],
      description:
        "自动时不发送固定 imageSize，由模型优先按提示词决定，其次参考图",
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "n",
      label: "生成张数",
      control: "number",
      valueType: "integer",
      default: 1,
      min: 1,
      max: 1,
      step: 1,
      description: "We-AI Gemini 单次固定生成 1 张",
      operations: ["image.generate", "image.edit"],
    },
  ];

const WEAI_GEMINI_COMPAT_PARAMETER_DESCRIPTORS: readonly ModelParameterDescriptor[] =
  [
    WEAI_GEMINI_NATIVE_PARAMETER_DESCRIPTORS[0]!,
    {
      key: "size",
      label: "输出分辨率",
      control: "select",
      valueType: "string",
      default: WEAI_GEMINI_DEFAULT_IMAGE_SIZE,
      options: [
        {
          label: "自动（提示词优先，其次参考图）",
          value: "auto",
        },
        ...[...WEAI_GEMINI_COMPAT_IMAGE_SIZES].map((value) => ({
          label: value,
          value,
        })),
      ],
      description: "自动时不发送固定 size；手动档位支持 1K、2K、4K",
      operations: ["image.generate", "image.edit"],
    },
    WEAI_GEMINI_NATIVE_PARAMETER_DESCRIPTORS[2]!,
  ];

const MIKOTO_GEMINI_PARAMETER_DESCRIPTORS: readonly ModelParameterDescriptor[] =
  [
    {
      key: "aspect_ratio",
      label: "画面比例",
      control: "select",
      valueType: "string",
      default: "auto",
      options: [
        { label: "自动", value: "auto" },
        ...[...MIKOTO_GEMINI_ASPECT_RATIOS].map((value) => ({
          label: value,
          value,
        })),
      ],
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "image_size",
      label: "输出分辨率",
      control: "select",
      valueType: "string",
      default: MIKOTO_GEMINI_DEFAULT_IMAGE_SIZE,
      options: [...WEAI_GEMINI_COMPAT_IMAGE_SIZES].map((value) => ({
        label: value,
        value,
      })),
      description: "MikotoPro 官方文档只支持 1K、2K、4K 档位",
      operations: ["image.generate", "image.edit"],
    },
    {
      key: "n",
      label: "生成张数",
      control: "number",
      valueType: "integer",
      default: 1,
      min: 1,
      max: 1,
      step: 1,
      description: "MikotoPro Gemini 单次固定生成 1 张",
      operations: ["image.generate", "image.edit"],
    },
  ];

const WEAI_OPTIONAL_QUALITY_DESCRIPTOR: ModelParameterDescriptor = {
  key: "quality",
  label: "质量（quality，可选）",
  control: "select",
  valueType: "string",
  default: "high",
  options: [
    { label: "自动", value: "auto" },
    { label: "低", value: "low" },
    { label: "中", value: "medium" },
    { label: "高", value: "high" },
  ],
  description: "不设置时不发送 quality，由 We-AI 渠道采用服务端默认值",
  operations: ["image.generate", "image.edit"],
};

const WEAI_RESPONSE_FORMAT_DESCRIPTOR: ModelParameterDescriptor = {
  key: "response_format",
  label: "返回方式",
  control: "select",
  valueType: "string",
  default: "url",
  options: [{ label: "URL（供应商要求，避免大图断线）", value: "url" }],
  description:
    "We-AI 供应商要求 Adobe 按次请求固定发送 response_format: url，避免大体积 Base64 回传时连接中断。",
  operations: ["image.generate", "image.edit"],
};

/** Marketplace Image2.5 groups use the Adobe URL response contract. */
function isWeAIAdobeUrlOutputGroup(
  group?: string,
  model?: string,
): boolean {
  if (
    group === WEAI_ADOBE_PER_REQUEST_GROUP && model !== "gpt-image-2" ||
    group === WEAI_ADOBE_PER_REQUEST_URL_GROUP
  )
    return true;
  const isImage25Group = isWeAIImage25Group(group);
  const isImage25Model =
    typeof model === "string" &&
    /^gpt-image-2\.5-(?:flare|sunburst)$/iu.test(model.trim());
  return isImage25Group && (model === undefined || isImage25Model);
}

function isWeAIImage25Group(group?: string): boolean {
  return (
    typeof group === "string" &&
    /^生图-openai-adobe-.*(?:image\s*2\.5|2\.5)/iu.test(group)
  );
}

const WEAI_MODEL_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  "gpt-image-1": "GPT Image 1",
  "gpt-image-1.5": "GPT Image 1.5",
  "gpt-image-2": "GPT Image 2",
  "gpt-image-2-low": "GPT Image 2 LOW",
  "gpt-image-2-medium": "GPT Image 2 MEDIUM",
  "gpt-image-2-high": "GPT Image 2 HIGH",
  "gemini-3-pro-image": "Gemini 3 Pro Image",
  "gemini-3-pro-image-preview": "Gemini 3 Pro Image Preview（Pro 别名）",
  "gemini-3.1-flash-image": "Gemini 3.1 Flash Image",
};

function weAIModelDisplayName(id: string, group?: string): string {
  if (group === WEAI_CODEX_PER_REQUEST_MODEL_GROUP) return id;
  const base = WEAI_MODEL_DISPLAY_NAMES[id] ?? id;
  const supportsKResolutionTiers = /^gpt-image-2(?:-|$)/u.test(id);
  const resolutionSuffix = supportsKResolutionTiers ? " · 1K/2K/4K" : "";
  if (group === WEAI_ADOBE_PER_REQUEST_GROUP) {
    const quality = /^gpt-image-2-(low|medium|high)$/u.exec(id)?.[1];
    const price = quality ? WEAI_ADOBE_PER_REQUEST_PRICES[id] : undefined;
    if (price) return `${base}（${price}/次${resolutionSuffix}）`;
  }
  if (group === WEAI_ADOBE_PER_REQUEST_URL_GROUP && id === "gpt-image-2")
    return `${base}（LOW $0.04/次 · MEDIUM $0.07/次 · HIGH $0.15/次${resolutionSuffix} · 返回 URL）`;
  if (group === WEAI_GEMINI_GROUP) {
    const pro = id.includes("pro-image");
    return pro
      ? `${base}（1K $0.06/张 · 2K $0.08/张 · 4K $0.10/张）`
      : `${base}（1K $0.04/张 · 2K $0.06/张 · 4K $0.08/张）`;
  }
  if (isMikotoGeminiGroup(group)) {
    const price =
      group === "gemini-2.5-flash-image" || group === "香蕉2.5flash无4k"
        ? "$0.035"
        : id.includes("pro-image")
          ? "$0.12"
          : "$0.08";
    const sizeLabel = (
      (group ? MIKOTO_GEMINI_GROUP_SIZES[group] : undefined) ?? [
        "1K",
        "2K",
        "4K",
      ]
    ).join("/");
    return `${base}（${sizeLabel} · ${price}/张）`;
  }
  if (group === WEAI_ADOBE_TOKEN_GROUP)
    return `${base}（1× Token${resolutionSuffix}）`;
  if (group === WEAI_AZURE_GROUP)
    return `${base}（3× Token${resolutionSuffix}）`;
  if (group === WEAI_CODEX_TOKEN_GROUP)
    return `${base}（0.7× Token${resolutionSuffix}）`;
  if (isGeminiImageModel(id)) return `${base}（Gemini 原生）`;
  return `${base}（We-AI${resolutionSuffix}）`;
}

function weAIMaxOutputCount(model: string, group?: string): number {
  if (group === WEAI_GEMINI_GROUP || isMikotoGeminiGroup(group) || group === WEAI_CODEX_TOKEN_GROUP || group === WEAI_CODEX_PER_REQUEST_MODEL_GROUP)
    return 1;
  if (
    group === WEAI_ADOBE_TOKEN_GROUP ||
    group === WEAI_ADOBE_PER_REQUEST_GROUP ||
    group === WEAI_ADOBE_PER_REQUEST_URL_GROUP ||
    group === WEAI_AZURE_GROUP
  )
    return 10;
  return /^gpt-image-2-(?:low|medium|high)$/u.test(model) ? 10 : 1;
}

function weAIParametersForModel(
  model: string,
  group?: string,
  geminiProtocol: WeAIGeminiProtocol = "gemini-generate-content",
): readonly ModelParameterDescriptor[] {
  if (isMikotoGeminiGroup(group)) {
    const sizes = mikotoGeminiAllowedSizes(group);
    const defaultSize = [...sizes].at(-1);
    return MIKOTO_GEMINI_PARAMETER_DESCRIPTORS.map((parameter) =>
      parameter.key === "image_size"
        ? {
            ...parameter,
            options: [...sizes].map((value) => ({ label: value, value })),
            ...(defaultSize === undefined ? {} : { default: defaultSize }),
          }
        : parameter,
    );
  }
  if (isGeminiImageModel(model))
    return geminiProtocol === "gemini-openai-compatible"
      ? WEAI_GEMINI_COMPAT_PARAMETER_DESCRIPTORS
      : WEAI_GEMINI_NATIVE_PARAMETER_DESCRIPTORS;
  const max = weAIMaxOutputCount(model, group);
  const descriptors = [...weAIImageDimensionParameters(model), ...WEAI_IMAGE_PARAMETER_DESCRIPTORS.filter(parameter => !["size", "aspect_ratio"].includes(parameter.key))].map((descriptor) => {
    if (descriptor.key === "n")
      return {
        ...descriptor,
        max,
        description:
          max === 1
            ? "当前分组单次仅支持 1 张；批量任务请在画布中拆分"
            : "当前分组单次最多生成 10 张",
      };
    return descriptor;
  });
  const supportsComplexOutputParameters =
    group === WEAI_ADOBE_TOKEN_GROUP ||
    group === WEAI_AZURE_GROUP ||
    group === WEAI_ADOBE_PER_REQUEST_URL_GROUP;
  const codexQuality = [WEAI_CODEX_TOKEN_GROUP, WEAI_CODEX_PER_REQUEST_MODEL_GROUP].includes(group ?? "") && /^gpt-image-2(?:\.5-(?:flare|sunburst))?$/u.test(model);
  const supportsOptionalQuality = supportsComplexOutputParameters || codexQuality;
  const supportsUrlResponse = isWeAIAdobeUrlOutputGroup(group, model);
  // Adobe per-request supports response_format: url, but We-AI only documents
  // the standard output_format/output_compression extensions for the other
  // compatible image routes.
  const extensions: ModelParameterDescriptor[] = [
    ...(supportsOptionalQuality ? [codexQuality && model.includes("2.5")
      ? { key: "quality", label: "请求质量", control: "text" as const, valueType: "string" as const, default: "max", allowCustomValue: true,
        options: [{ value: "auto", label: "自动" }, { value: "max", label: "max（应用最高质量偏好）" }], operations: ["image.generate", "image.edit"] as const,
        description: "当前 CODEX Key 返回此完整型号；quality 保留原输入，未借用 GPT2 四档枚举或供应商默认值。" }
      : WEAI_OPTIONAL_QUALITY_DESCRIPTOR] : []),
    ...(supportsComplexOutputParameters
      ? IMAGE_PARAMETER_DESCRIPTORS.filter((descriptor) =>
          ["output_format", "output_compression"].includes(descriptor.key),
        )
      : []),
    ...(supportsUrlResponse ? [WEAI_RESPONSE_FORMAT_DESCRIPTOR] : []),
  ];
  return descriptors.flatMap((descriptor) =>
    descriptor.key === "n" ? [...extensions, descriptor] : [descriptor],
  );
}

function weAIModelDescriptor(
  id: string,
  isDefault: boolean,
  group?: string,
  geminiProtocol: WeAIGeminiProtocol = "gemini-generate-content",
): ModelDescriptor {
  if (group === WEAI_CODEX_PER_REQUEST_MODEL_GROUP) return weAIModelDescriptors(id, isDefault, group, geminiProtocol)[0]!;
  const isGemini = isGeminiImageModel(id);
  const quality = /^gpt-image-2-(low|medium|high)$/u.exec(id)?.[1];
  const supportsKResolutionTiers = /^gpt-image-2(?:-|$)/u.test(id);
  const maxOutputCount = weAIMaxOutputCount(id, group);
  const descriptor: ModelDescriptor = {
    id,
    name: weAIModelDisplayName(id, group),
    description: isGemini
      ? isMikotoGeminiGroup(group)
        ? `MikotoPro Gemini 原生 generateContent 生图模型；当前分组支持 ${(
            (group ? MIKOTO_GEMINI_GROUP_SIZES[group] : undefined) ?? [
              "1K",
              "2K",
              "4K",
            ]
          ).join("、")} 和官方文档画面比例`
        : geminiProtocol === "gemini-openai-compatible"
          ? "We-AI Gemini OpenAI 兼容 Images API 生图模型；价格按 1K、2K、4K 档位计算"
          : "We-AI Gemini 原生 generateContent 生图模型；价格按 1K、2K、4K 档位计算"
      : quality
        ? `We-AI Adobe 按次模型；${quality.toUpperCase()} 画质固定，支持 1K、2K、4K 输出`
        : group === WEAI_ADOBE_PER_REQUEST_URL_GROUP
          ? "We-AI Adobe 独立按次 URL 线路；通过 quality 选择 LOW、MEDIUM、HIGH，支持 1K、2K、4K 输出"
          : supportsKResolutionTiers
            ? "We-AI 图片模型；支持文档列出的 1K、2K、4K 常用尺寸与自定义精确尺寸"
            : "We-AI 图片模型；使用 OpenAI 官方标准输出尺寸",
    operations: ["image.generate", "image.edit"],
    parameters: weAIParametersForModel(id, group, geminiProtocol),
    isDefault,
    limits: {
      ...(isGemini
        ? isMikotoGeminiGroup(group)
          ? {}
          : { maxInputImages: WEAI_GEMINI_MAX_INPUT_IMAGES }
        : { maxInputImages: 16 }),
      supportedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
    },
    metadata: {
      ...(!isMikotoGeminiGroup(group) ? { imageNativeParameterContract: true, imageOpenSizePreferences: !isGemini,
        imageSupportedResolutions: isGemini || /^gpt-image-2(?:-(?:low|medium|high))?$/u.test(id) ? ["1K", "2K", "4K"] : [],
        documentationUrl: "https://docs.we-ai.cc/guides/image-generation.html" } : {}),
      ...(maxOutputCount === 1 ? { fixedOutputCount: 1 } : {}),
      ...(quality ? { fixedQuality: quality } : {}),
      ...(isGemini
        ? {
            protocol: geminiProtocol,
            ...(WEAI_GEMINI_MODEL_ALIASES[id]
              ? { aliasFor: WEAI_GEMINI_MODEL_ALIASES[id] }
              : {}),
          }
        : {}),
      ...(group ? { modelGroup: group } : {}),
    },
  };
  return descriptor;
}

function friModelModelDescriptor(
  id: string,
  isDefault: boolean,
  group?: string,
): ModelDescriptor {
  const priceLabel = friModelPriceLabel(id, group);
  const supportsImageEdit = friModelSupportsImageEdit(id);
  return {
    id,
    name: `${id}（FriModel）`,
    description:
      supportsImageEdit
        ? "FriModel 官方文档中的 OpenAI Images 图片模型；支持 /v1/images/generations 与 /v1/images/edits，返回 data[0].b64_json。"
        : "FriModel OpenAI Images 图片模型；当前仅确认 /v1/images/generations 生图协议。",
    operations: supportsImageEdit
      ? ["image.generate", "image.edit"]
      : ["image.generate"],
    inputKinds: supportsImageEdit ? ["text", "image"] : ["text"],
    outputKinds: ["image"],
    parameters: friModelImageParameterDescriptors(id),
    isDefault,
    limits: {
      ...(supportsImageEdit ? { maxInputImages: 10 } : {}),
      supportedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
    },
    metadata: {
      protocol: "frimodel-images",
      liveInventory: true,
      supportsImageEdit,
      ...(supportsImageEdit
        ? { referenceEditEndpoint: "/v1/images/edits" }
        : {}),
      imageCountFieldSource: "https://ai-doc.apifox.cn/9077234m0.md",
      imageCountDefaultSource: "application-preference",
      ...(priceLabel ? { priceLabel } : {}),
      ...(group ? { modelGroup: group } : {}),
    },
  };
}

function gptImage2SizeIssue(value: string): string | undefined {
  if (value === "auto") return undefined;
  const match = /^(\d+)x(\d+)$/u.exec(value);
  if (!match) return "must be auto or WIDTHxHEIGHT";
  const width = Number(match[1]);
  const height = Number(match[2]);
  const shortEdge = Math.min(width, height);
  const longEdge = Math.max(width, height);
  const pixels = width * height;
  if (width % 16 !== 0 || height % 16 !== 0)
    return "edges must be multiples of 16 pixels";
  if (longEdge > 3840) return "maximum edge length is 3840 pixels";
  if (longEdge / shortEdge > 3) return "edge ratio cannot exceed 3:1";
  if (pixels < 655_360 || pixels > 8_294_400)
    return "total pixels must be between 655360 and 8294400";
  return undefined;
}

const IMAGE_MODELS: readonly ModelDescriptor[] = [
  {
    id: DEFAULT_MODEL,
    name: "GPT Image 2",
    operations: ["image.generate", "image.edit"],
    parameters: IMAGE_PARAMETER_DESCRIPTORS,
    isDefault: true,
    limits: {
      maxInputImages: 16,
      supportedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
    },
  },
  {
    id: "gpt-image-1.5",
    name: "GPT Image 1.5",
    operations: ["image.generate", "image.edit"],
    parameters: IMAGE_PARAMETER_DESCRIPTORS,
  },
  {
    id: "gpt-image-1",
    name: "GPT Image 1",
    operations: ["image.generate", "image.edit"],
    parameters: IMAGE_PARAMETER_DESCRIPTORS,
  },
];

function aspectRatioValue(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/iu.exec(
    value.trim(),
  );
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? width / height : undefined;
}

function chentuResolutionTier(
  value: unknown,
): ChentuResolutionTier | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  return normalized === "1K" || normalized === "2K" || normalized === "4K"
    ? normalized
    : undefined;
}

function chentuResolutionCandidates(tier: ChentuResolutionTier) {
  const sizes =
    tier === "1K"
      ? CHENTU_GPT_1K_SIZES.slice(1)
      : tier === "2K"
        ? CHENTU_GPT_2K_SIZES
        : CHENTU_GPT_4K_SIZES;
  const ratios =
    tier === "1K" ? CHENTU_GPT_1K_RATIOS.slice(1) : CHENTU_GPT_HIGH_RES_RATIOS;
  return sizes.flatMap((size, index) => {
    const ratio = aspectRatioValue(ratios[index]);
    return ratio === undefined ? [] : [{ ratio, size }];
  });
}

function chentuSizeForResolutionTier(
  tierValue: unknown,
  aspectRatio?: unknown,
): string | undefined {
  const tier = chentuResolutionTier(tierValue);
  if (!tier) return undefined;
  const candidates = chentuResolutionCandidates(tier);
  if (candidates.length === 0) return undefined;
  const requested = aspectRatioValue(aspectRatio);
  if (!requested)
    return (
      candidates.find((candidate) => candidate.ratio === 1)?.size ??
      candidates[0]?.size
    );
  return candidates.reduce((best, candidate) => {
    const bestDistance = Math.abs(Math.log(best.ratio / requested));
    const candidateDistance = Math.abs(Math.log(candidate.ratio / requested));
    return candidateDistance < bestDistance ? candidate : best;
  }).size;
}

function sizeFromAspectRatio(
  value: unknown,
  model: string,
): string | undefined {
  if (value === "auto") return "auto";
  const ratio = aspectRatioValue(value);
  if (!ratio) return undefined;

  if (!/^gpt-image-2(?:-|$)/u.test(model)) {
    if (ratio > 1.1) return "1536x1024";
    if (ratio < 0.9) return "1024x1536";
    return "1024x1024";
  }

  // GPT Image 2 accepts flexible dimensions. Keep the result near one
  // megapixel, align both edges to 16 px, and honor its 3:1 ratio limit.
  const boundedRatio = Math.min(3, Math.max(1 / 3, ratio));
  const targetPixels = 1024 * 1024;
  const width = Math.max(
    16,
    Math.round(Math.sqrt(targetPixels * boundedRatio) / 16) * 16,
  );
  const height = Math.max(
    16,
    Math.round(Math.sqrt(targetPixels / boundedRatio) / 16) * 16,
  );
  return `${width}x${height}`;
}

const OPENAI_IMAGE_PARAMETER_KEYS = [
  "background",
  "moderation",
  "n",
  "output_compression",
  "output_format",
  "quality",
  "size",
  "user",
] as const;

type OpenAIImageParameterKey = (typeof OPENAI_IMAGE_PARAMETER_KEYS)[number];
type WeAIImageParameterKey = OpenAIImageParameterKey | "response_format" | "style";
const TK1688_IMAGE_PARAMETER_KEYS = [...OPENAI_IMAGE_PARAMETER_KEYS, "response_format"] as const;
const FRIMODEL_IMAGE_PARAMETER_KEYS = [
  "n",
  "size",
  "quality",
  "background",
  "output_format",
] as const;
type FriModelImageParameterKey = (typeof FRIMODEL_IMAGE_PARAMETER_KEYS)[number];
const CHENTU_IMAGE_PARAMETER_KEYS: readonly WeAIImageParameterKey[] = [
  ...OPENAI_IMAGE_PARAMETER_KEYS,
  "response_format",
];
const CHENTU_OFFICIAL_IMAGE_PARAMETER_KEYS: readonly WeAIImageParameterKey[] = [
  "n",
  "size",
  "response_format",
  "quality",
  "style",
];

function isChentuOfficialModelGroup(group: string | undefined): boolean {
  return group === "image2官key" || group === "image2官key生图";
}

function chentuImageParameterKeys(
  model: string,
  group?: string,
): readonly WeAIImageParameterKey[] {
  if (isChentuAzImageModel(model) && chentuAzImageDescriptor(model, group)) return ["size", "quality", "n"];
  const keys = isChentuOfficialModelGroup(group)
    ? CHENTU_OFFICIAL_IMAGE_PARAMETER_KEYS
    : CHENTU_IMAGE_PARAMETER_KEYS;
  return isChentuGptImageModel(model)
    ? keys
    : keys.filter((key) => key !== "quality");
}

function weAIImageParameterKeys(
  group?: string,
  model?: string,
): readonly WeAIImageParameterKey[] {
  if (group === WEAI_CODEX_TOKEN_GROUP || group === WEAI_CODEX_PER_REQUEST_MODEL_GROUP) return ["n", "size", ...(/^gpt-image-2(?:\.5-(?:flare|sunburst))?$/u.test(model ?? "") ? ["quality" as const] : [])];
  if (isWeAIImage25Group(group)) return ["n", "size", "quality", "response_format"];
  if (group === WEAI_ADOBE_PER_REQUEST_GROUP)
    return ["n", "size", "response_format"];
  if (group === WEAI_ADOBE_PER_REQUEST_URL_GROUP)
    return ["n", "quality", "size"];
  if (group === WEAI_ADOBE_TOKEN_GROUP || group === WEAI_AZURE_GROUP)
    return OPENAI_IMAGE_PARAMETER_KEYS;
  return ["n", "size"];
}

function friModelImageParameters(
  parameters: Readonly<Record<string, unknown>> | undefined,
  model?: string,
): Record<string, unknown> {
  const result = Object.fromEntries(
    FRIMODEL_IMAGE_PARAMETER_KEYS.flatMap((key) => {
      const value = parameters?.[key];
      return value === undefined || key === "size"
        ? []
        : [[key, value]];
    }),
  );
  const rawSize = parameters?.["size"];
  const sizeTier =
    typeof parameters?.["size_tier"] === "string"
      ? parameters["size_tier"].trim().toUpperCase()
      : "";
  const normalizedModel = model?.trim().toLowerCase() ?? "";
  const isGptImage2 = /^gpt-image-2(?:-(?:low|medium|high))?$/u.test(normalizedModel);
  if (typeof rawSize === "string" && rawSize.trim().toLowerCase() !== "auto") {
    result.size = rawSize.trim();
  } else if (isGptImage2 && ["1K", "2K", "4K"].includes(sizeTier)) {
    const ratio = parameters?.aspect_ratio ?? parameters?.aspectRatio ?? parameters?.ratio;
    const selectedRatio = typeof ratio === "string" && ratio !== "auto" ? ratio.trim() : "1:1";
    const tierSize = FRIMODEL_GPT_IMAGE_SIZE_OPTIONS.find((option) =>
      String(option.label).split(" · ")[0] === sizeTier && String(option.label).split(" · ")[1] === selectedRatio,
    )?.value;
    if (tierSize && tierSize !== "auto") result.size = tierSize;
  }
  // FriModel follows the OpenAI Images API documented in its guide. It
  // returns Base64 in data[0].b64_json, so response_format is intentionally
  // omitted even when older canvas snapshots still contain that field.
  if (typeof result.quality === "string" && !isFriModelAdobeImage26(model ?? "")) {
    const quality = result.quality.trim().toLowerCase();
    // Older canvas snapshots used the non-documentary `hd` label. Keep those
    // snapshots runnable while sending the documented `high` value upstream.
    result.quality =
      quality === "hd"
        ? "high"
        : quality === "standard"
          ? "auto"
          : quality;
  }
  const fixedQuality = /^gpt-image-2-(low|medium|high)$/iu.exec(
    model?.trim() ?? "",
  )?.[1]?.toLowerCase();
  if (fixedQuality) result.quality = fixedQuality;
  return result;
}

function imageParameters(
  parameters: Readonly<Record<string, unknown>> | undefined,
  model: string,
  profile: ImageProviderProfile,
  group?: string,
  supplierKey?: string,
  baseUrl?: string,
  tk1688Model?: ModelDescriptor,
) {
  if (supplierKey === "chentu" && chentuAzImageDescriptor(model, group)) {
    // AZ rejects response_format/style and requires low on this 1K route.
    return { size: parameters?.size ?? "1024x1024", quality: parameters?.quality ?? "low", n: 1 };
  }
  if (supplierKey === "frimodel")
    return friModelImageParameters(parameters, model);
  if (supplierKey === "chentu" && model === "gpt-image-2自由传参" &&
      ["低价Adobe生图", "兜底原生生图", "image2.5全参"].includes(group ?? "") && /^https:\/\/tu\.988236\.xyz(?:\/v1)?\/?$/u.test(baseUrl ?? ""))
    return Object.fromEntries(OPENAI_IMAGE_PARAMETER_KEYS.flatMap(key => parameters?.[key] === undefined || key === "size" && parameters[key] === "auto" ? [] : [[key, parameters[key]]]));
  const sourceParameters = parameters ?? {};
  const permitted =
    profile === "weai"
      ? weAIImageParameterKeys(group, model)
      : supplierKey === "chentu"
        ? chentuImageParameterKeys(model, group)
        : isTk1688ApiUrl(baseUrl) ? TK1688_IMAGE_PARAMETER_KEYS : OPENAI_IMAGE_PARAMETER_KEYS;
  const selectedChentuTier =
    supplierKey === "chentu" && isChentuFlexibleSizeModel(model)
      ? chentuResolutionTier(sourceParameters["size_tier"])
      : undefined;
  const rawSize = sourceParameters["size"];
  const chentuPromptAutomatic =
    supplierKey === "chentu" &&
    isChentuFlexibleSizeModel(model) &&
    selectedChentuTier === undefined &&
    (rawSize === undefined ||
      (typeof rawSize === "string" && rawSize.trim().toLowerCase() === "auto"));
  const outputFormat =
    imageFormat(sourceParameters["output_format"])?.format ?? "png";
  const result = Object.fromEntries(
    permitted.flatMap((key) => {
      if (
        supplierKey === "chentu" &&
        key === "quality" &&
        typeof sourceParameters[key] === "string" &&
        /^(?:1k|2k|4k)$/iu.test(sourceParameters[key].trim())
      )
        return [];
      if (
        (key === "size" && chentuPromptAutomatic) ||
      sourceParameters[key] === undefined ||
        (key === "response_format" && sourceParameters[key] === "auto") ||
        (key === "output_compression" &&
          outputFormat !== "jpeg" &&
          outputFormat !== "webp")
      )
        return [];
      return [[key, sourceParameters[key]]];
    }),
  );
  if (isChentuOfficialModelGroup(group)) {
    // Preserve the old automatic/default request while forwarding an explicit
    // quality selection through the group's existing Images field.
    if (result.quality === "standard" || result.quality === "auto") delete result.quality;
    if (result.style === undefined) result.style = "vivid";
    if (result.n === undefined) result.n = 1;
  }
  if (
    selectedChentuTier &&
    (result.size === undefined ||
      (typeof result.size === "string" &&
        result.size.trim().toLowerCase() === "auto"))
  ) {
    const tierSize = chentuSizeForResolutionTier(
      selectedChentuTier,
      sourceParameters["aspect_ratio"],
    );
    if (tierSize) result.size = tierSize;
  } else if (profile !== "weai" && supplierKey !== "cyberafei" && !/^gpt-image-2\.5(?:-|$)/u.test(model) && !chentuPromptAutomatic && result.size === undefined) {
    const inferredSize = sizeFromAspectRatio(sourceParameters["aspect_ratio"], tk1688ImagePolicyModelId(model, baseUrl));
    if (inferredSize) result.size = inferredSize;
  }
  // We-AI's Adobe per-request route can close the connection while returning
  // large Base64 payloads. The supplier requires this group to request URL
  // output. Treat the legacy `auto` value and missing values as URL too so
  // saved canvases are migrated at execution time without another paid retry.
  if (profile === "weai" && isWeAIAdobeUrlOutputGroup(group, model))
    result.response_format = "url";
  if (supplierKey === "chentu" && result.response_format === undefined)
    result.response_format = "url";
  return isTk1688ApiUrl(baseUrl) ? tk1688ImageParameters(sourceParameters, result, tk1688Model) : result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringSetting(
  settings: Readonly<Record<string, unknown>> | undefined,
  key: string,
): string | undefined {
  const value = settings?.[key];
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function configuredDefaultModel(
  connection: ResolvedProviderConnection,
  fallback: string,
): string {
  const direct = stringSetting(connection.settings, "defaultModel");
  const nestedConfig = connection.settings?.["config"];
  const nested = isRecord(nestedConfig)
    ? stringSetting(nestedConfig, "defaultModel")
    : undefined;
  return direct ?? nested ?? fallback;
}

function configuredModelGroup(
  connection: ResolvedProviderConnection,
): string | undefined {
  const direct = stringSetting(connection.settings, "modelGroup");
  const nestedConfig = connection.settings?.["config"];
  const nested = isRecord(nestedConfig)
    ? stringSetting(nestedConfig, "modelGroup")
    : undefined;
  const group = direct ?? nested;
  return isWeAITokenEndpoint(connection.baseUrl ?? "")
    ? canonicalWeAIModelGroup(group, connection.settings?.accountKeyGroupId ?? (isRecord(nestedConfig) ? nestedConfig.accountKeyGroupId : undefined))
    : group;
}

function configuredSupplierKey(
  connection: ResolvedProviderConnection,
): string | undefined {
  const direct = stringSetting(connection.settings, "supplierKey");
  const nestedConfig = connection.settings?.["config"];
  const nested = isRecord(nestedConfig)
    ? stringSetting(nestedConfig, "supplierKey")
    : undefined;
  return direct ?? nested;
}

function configuredWeAIGroupMismatch(connection: ResolvedProviderConnection): boolean {
  if (!isWeAITokenEndpoint(connection.baseUrl ?? "")) return false;
  const config = imageEditingConnection(connection).config;
  if (config.accountKeyGroupId == null) return false;
  const raw = config.accountKeyGroup ?? config.modelGroup;
  const named = canonicalWeAIModelGroup(typeof raw === "string" ? raw : undefined);
  return !!named && !!WEAI_GROUP_MODELS[named] && named !== configuredModelGroup(connection);
}

function configuredGeminiProtocol(
  connection: ResolvedProviderConnection,
): WeAIGeminiProtocol {
  const direct = stringSetting(connection.settings, "protocol");
  const nestedConfig = connection.settings?.["config"];
  const nested = isRecord(nestedConfig)
    ? stringSetting(nestedConfig, "protocol")
    : undefined;
  const protocol = direct ?? nested;
  return protocol === "gemini-openai-compatible"
    ? protocol
    : "gemini-generate-content";
}

function allowedWeAIModels(
  connection: ResolvedProviderConnection,
): readonly string[] | undefined {
  const group = configuredModelGroup(connection);
  if (group && isMikotoGeminiGroup(group))
    return [
      ...MIKOTO_GEMINI_GROUP_MODELS[group]!,
      ...scannedMikotoGeminiModels(connection),
    ];
  return group ? WEAI_GROUP_MODELS[group] : undefined;
}

function scannedMikotoGeminiModels(
  connection: ResolvedProviderConnection,
): string[] {
  if (configuredSupplierKey(connection) !== "mikoto") return [];
  const nested = connection.settings?.["config"];
  const settings = isRecord(nested) ? nested : connection.settings;
  const models =
    connection.settings?.["modelCatalogModels"] ?? settings?.["modelCatalogModels"];
  const ids =
    connection.settings?.["scannedModelIds"] ?? settings?.["scannedModelIds"];
  if (!Array.isArray(models) || !Array.isArray(ids)) return [];
  return models.flatMap((model) => {
    if (
      !isRecord(model) ||
      typeof model.id !== "string" ||
      !ids.includes(model.id)
    ) return [];
    const metadata = model.metadata;
    return /^gemini-.*image/iu.test(model.id) &&
      isRecord(metadata) &&
      metadata.canvasRunnable === true &&
      metadata.protocol === "gemini-generate-content"
      ? [model.id] : [];
  });
}

function unavailableWeAIModels(
  connection: ResolvedProviderConnection,
): ReadonlySet<string> {
  const nestedConfig = connection.settings?.["config"];
  const configured =
    connection.settings?.["unavailableModels"] ??
    (isRecord(nestedConfig) ? nestedConfig["unavailableModels"] : undefined);
  if (!Array.isArray(configured)) return new Set();
  return new Set(
    configured.flatMap((value) => {
      if (typeof value === "string" && value.trim()) return [value.trim()];
      if (!isRecord(value)) return [];
      const id = value["id"];
      return typeof id === "string" && id.trim() ? [id.trim()] : [];
    }),
  );
}

function configuredImageModel(
  connection: ResolvedProviderConnection,
  fallback: string,
  profile: ImageProviderProfile,
): string {
  const profileFallback =
    profile === "weai" && configuredModelGroup(connection) === WEAI_GEMINI_GROUP
      ? WEAI_GEMINI_DEFAULT_MODEL
      : configuredSupplierKey(connection) === "mikoto" &&
          isMikotoGeminiGroup(configuredModelGroup(connection))
        ? mikotoGeminiDefaultModel(configuredModelGroup(connection))
        : fallback;
  return configuredDefaultModel(connection, profileFallback);
}

function isWeAIGeminiConnection(
  connection: ResolvedProviderConnection,
): boolean {
  return (
    configuredModelGroup(connection) === WEAI_GEMINI_GROUP ||
    (configuredSupplierKey(connection) === "mikoto" &&
      isMikotoGeminiGroup(configuredModelGroup(connection)))
  );
}

function configuredRequestTimeout(
  connection: ResolvedProviderConnection,
  fallback: number,
  setting: "requestTimeoutMs" | "imageSubmitTimeoutMs" = "requestTimeoutMs",
): number {
  const direct = connection.settings?.[setting];
  const value =
    typeof direct === "number"
      ? direct
      : typeof direct === "string"
        ? Number(direct)
        : Number.NaN;
  return Number.isSafeInteger(value) &&
    (value === 0 || value >= 1_000) &&
    value <= 30 * 60 * 1_000
    ? value
    : fallback;
}

function configuredBaseUrl(
  connection: ResolvedProviderConnection,
  fallback: string,
  profile: ImageProviderProfile,
): string {
  const value = connection.baseUrl?.trim() || fallback;
  const pdogOrigin = profile === "openai" ? pdogImageOrigin(value) : undefined;
  if (pdogOrigin) return `${pdogOrigin}/v1`;
  if (profile === "openai" && isChuangxiangImageConnection({ ...connection.settings, baseUrl: value }, configuredImageModel(connection, DEFAULT_MODEL, profile)))
    return `${new URL(value).origin}/v1`;
  try {
    const parsed = new URL(value);
    // These suppliers publish the site origin as their API base, but their
    // OpenAI-compatible endpoints live under /v1. Only normalize official roots.
    if (
      profile === "openai" &&
      ["https://api.eaheng.com", "https://pool.chaozhiyuanai.com"].includes(parsed.origin) &&
      parsed.pathname === "/" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
    )
      return `${parsed.origin}/v1`;
    // Newly imported Mikoto image groups store the site root, while its
    // documented OpenAI Images endpoint is under /v1. Preserve custom paths.
    if (profile !== "weai" && !(configuredSupplierKey(connection) === "mikoto" && parsed.hostname === "api.mikoto.vip")) return value;
    if (parsed.pathname === "" || parsed.pathname === "/") {
      parsed.pathname = "/v1";
      return parsed.href.replace(/\/$/u, "");
    }
  } catch {
    // fetchProviderJson will surface a safe invalid-URL error.
  }
  return value;
}

/**
 * We-AI exposes Gemini through Google's generateContent route. Existing
 * connections often store the OpenAI-compatible `/v1` base URL, so strip only
 * that terminal version segment before adding `/v1beta`.
 */
function configuredGeminiBaseUrl(
  connection: ResolvedProviderConnection,
  fallback: string,
): string {
  const value = configuredBaseUrl(connection, fallback, "weai");
  try {
    const parsed = new URL(value);
    const pathname = parsed.pathname.replace(/\/+$/u, "");
    const prefix = pathname.replace(/\/v1(?:beta)?$/iu, "");
    parsed.pathname = `${prefix}/v1beta` || "/v1beta";
    parsed.search = "";
    parsed.hash = "";
    return parsed.href.replace(/\/+$/u, "");
  } catch {
    return (
      value.replace(/\/v1(?:beta)?\/?$/iu, "").replace(/\/+$/u, "") + "/v1beta"
    );
  }
}

function configuredGeminiOpenAIBaseUrl(
  connection: ResolvedProviderConnection,
  fallback: string,
): string {
  const value = configuredBaseUrl(connection, fallback, "weai");
  try {
    const parsed = new URL(value);
    const pathname = parsed.pathname.replace(/\/+$/u, "");
    const prefix = pathname.replace(/\/v1(?:beta)?$/iu, "");
    parsed.pathname = `${prefix}/v1` || "/v1";
    parsed.search = "";
    parsed.hash = "";
    return parsed.href.replace(/\/+$/u, "");
  } catch {
    return (
      value.replace(/\/v1(?:beta)?\/?$/iu, "").replace(/\/+$/u, "") + "/v1"
    );
  }
}

function geminiModelsUrl(
  connection: ResolvedProviderConnection,
  fallback: string,
): string {
  return `${configuredGeminiBaseUrl(connection, fallback)}/models`;
}

function geminiGenerateContentUrl(
  connection: ResolvedProviderConnection,
  fallback: string,
  model: string,
): string {
  return `${geminiModelsUrl(connection, fallback)}/${encodeURIComponent(model)}:generateContent`;
}

function geminiOpenAIUrl(
  connection: ResolvedProviderConnection,
  fallback: string,
  path: string,
): string {
  return joinUrl(configuredGeminiOpenAIBaseUrl(connection, fallback), path);
}

function normalizeGeminiImageSize(
  value: unknown,
  allow512: boolean,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  const allowed = allow512
    ? WEAI_GEMINI_NATIVE_IMAGE_SIZES
    : WEAI_GEMINI_COMPAT_IMAGE_SIZES;
  return allowed.has(normalized) ? normalized : undefined;
}

function geminiImageSize(
  parameters: Readonly<Record<string, unknown>> | undefined,
  allow512 = true,
  fallback?: string,
): string | undefined {
  const value = parameters?.["image_size"] ?? parameters?.["imageSize"];
  const normalized = normalizeGeminiImageSize(value, allow512);
  if (normalized) return normalized;
  if (typeof value === "string" && value.trim().toLowerCase() === "auto")
    return undefined;
  const legacySize = parameters?.["size"];
  if (
    typeof legacySize === "string" &&
    legacySize.trim().toLowerCase() === "auto"
  )
    return undefined;
  const normalizedLegacy = normalizeGeminiImageSize(legacySize, allow512);
  if (normalizedLegacy) return normalizedLegacy;
  return fallback;
}

function geminiAspectRatio(
  parameters: Readonly<Record<string, unknown>> | undefined,
): string | undefined {
  const value = parameters?.["aspect_ratio"] ?? parameters?.["aspectRatio"];
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized !== "" && normalized.toLowerCase() !== "auto"
    ? normalized
    : undefined;
}

function geminiGenerationConfig(
  parameters: Readonly<Record<string, unknown>> | undefined,
  options: {
    readonly allow512?: boolean;
    readonly defaultImageSize?: string;
    readonly includeText?: boolean;
  } = {},
): Record<string, unknown> {
  const imageConfig: Record<string, string> = {};
  const imageSize = geminiImageSize(
    parameters,
    options.allow512 ?? true,
    options.defaultImageSize,
  );
  if (imageSize) imageConfig.imageSize = imageSize;
  const aspect = geminiAspectRatio(parameters);
  if (aspect) imageConfig.aspectRatio = aspect;
  return {
    responseModalities: options.includeText ? ["TEXT", "IMAGE"] : ["IMAGE"],
    ...(Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
  };
}

function geminiOpenAIParameters(
  parameters: Readonly<Record<string, unknown>> | undefined,
  fallback = WEAI_GEMINI_DEFAULT_IMAGE_SIZE,
): Record<string, string> {
  const aspectRatio = geminiAspectRatio(parameters);
  const imageSize = geminiImageSize(parameters, false, fallback);
  return {
    ...(imageSize ? { size: imageSize } : {}),
    ...(aspectRatio ? { aspectRatio } : {}),
    response_format: "url",
  };
}

function allowLoopbackGateway(connection: ResolvedProviderConnection): boolean {
  return connection.settings?.["allowLocalhost"] === true;
}

function imageFormat(value: unknown): ImageFormatDescriptor | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^image\//u, "")
    .replace(/^\./u, "");
  if (normalized === "jpg") return IMAGE_FORMATS.jpeg;
  if (normalized === "png" || normalized === "jpeg" || normalized === "webp" || normalized === "gif") {
    return IMAGE_FORMATS[normalized];
  }
  return undefined;
}

function imageFormatFromBytes(
  data: Uint8Array,
): ImageFormatDescriptor | undefined {
  if (
    data.byteLength >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return IMAGE_FORMATS.png;
  }
  if (
    data.byteLength >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  ) {
    return IMAGE_FORMATS.jpeg;
  }
  if (
    data.byteLength >= 12 &&
    Buffer.from(data.subarray(0, 4)).toString("ascii") === "RIFF" &&
    Buffer.from(data.subarray(8, 12)).toString("ascii") === "WEBP"
  ) {
    return IMAGE_FORMATS.webp;
  }
  if (data.byteLength >= 6 && /^(?:GIF87a|GIF89a)$/u.test(Buffer.from(data.subarray(0, 6)).toString("ascii"))) {
    return IMAGE_FORMATS.gif;
  }
  return undefined;
}

function imageFormatFromUrl(value: string): ImageFormatDescriptor | undefined {
  const dataMime = /^data:([^;,]+)/iu.exec(value)?.[1];
  if (dataMime) return imageFormat(dataMime);
  try {
    const pathname = new URL(value).pathname;
    return imageFormat(/\.([^.\/]+)$/u.exec(pathname)?.[1]);
  } catch {
    return undefined;
  }
}

function decodeImageBase64(value: string): {
  data: Uint8Array;
  format?: ImageFormatDescriptor;
} | undefined {
  const dataUrl = /^data:([^;,]+);base64,(.*)$/isu.exec(value.trim());
  const encoded = (dataUrl?.[2] ?? value).replace(/\s+/gu, "");
  // Buffer.from silently accepts empty strings and malformed Base64. Treat
  // those fields as missing so a valid URL can still supply the image.
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded))
    return undefined;
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  if ((encoded.length - padding) % 4 === 1 ||
      (padding > 0 && encoded.length % 4 !== 0)) return undefined;
  const data = new Uint8Array(Buffer.from(encoded, "base64"));
  if (data.byteLength === 0) return undefined;
  const format = dataUrl ? imageFormat(dataUrl[1]) : undefined;
  return { data, ...(format ? { format } : {}) };
}

function filenameFor(
  index: number,
  original: string | undefined,
  mimeType: string,
): string {
  if (original && original.trim().length > 0) return original;
  const extension = imageFormat(mimeType)?.extension ?? "png";
  return `reference-${index + 1}.${extension}`;
}

function hasAssetContent(asset: {
  readonly url?: string;
  readonly data?: Uint8Array;
}): boolean {
  return (
    (typeof asset.url === "string" && asset.url.trim().length > 0) ||
    (asset.data !== undefined && asset.data.byteLength > 0)
  );
}

async function geminiInlineImageParts(
  assets: readonly ProviderAssetInput[],
  fetchImpl: FetchImplementation,
  maxBytes?: number,
): Promise<Array<{ inlineData: { mimeType: string; data: string } }>> {
  const parts: Array<{
    inlineData: { mimeType: string; data: string };
  }> = [];
  for (const asset of assets) {
    const blob = await assetToBlob(asset, fetchImpl);
    if (maxBytes !== undefined && blob.size > maxBytes) {
      throw new Error(
        `We-AI Gemini reference images must not exceed ${maxBytes} bytes`,
      );
    }
    const mimeType =
      blob.type.split(";", 1)[0]?.trim().toLowerCase() ||
      asset.mimeType.split(";", 1)[0]?.trim().toLowerCase() ||
      "image/png";
    const bytes = new Uint8Array(await blob.arrayBuffer());
    parts.push({
      inlineData: {
        mimeType,
        data: Buffer.from(bytes).toString("base64"),
      },
    });
  }
  return parts;
}

function geminiInlineDataPart(part: unknown): GeminiInlineData | undefined {
  if (!isRecord(part)) return undefined;
  const inline = part.inlineData ?? part.inline_data;
  return isRecord(inline) ? (inline as GeminiInlineData) : undefined;
}

function extractGeminiOutputs(
  response: GeminiGenerateContentResponse,
  profile: ImageProviderProfile,
): RemoteArtifact[] {
  const outputs: RemoteArtifact[] = [];
  for (const candidate of response.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      const inline = geminiInlineDataPart(part);
      if (!inline || typeof inline.data !== "string") continue;
      const rawMime =
        (typeof inline.mimeType === "string" && inline.mimeType) ||
        (typeof inline.mime_type === "string" && inline.mime_type) ||
        undefined;
      if (rawMime && !rawMime.toLowerCase().startsWith("image/")) continue;
      const decoded = decodeImageBase64(inline.data);
      if (!decoded) continue;
      const format =
        imageFormatFromBytes(decoded.data) ??
        decoded.format ??
        imageFormat(rawMime) ??
        IMAGE_FORMATS.png;
      const index = outputs.length + 1;
      outputs.push({
        kind: "image",
        data: decoded.data,
        mimeType: format.mimeType,
        filename: `${profile}-${index}.${format.extension}`,
      });
    }
  }
  if (outputs.length > 0) return outputs;

  const seenUrls = new Set<string>();
  const markdownImagePattern = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/giu;
  for (const candidate of response.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      if (typeof part.text !== "string") continue;
      for (const match of part.text.matchAll(markdownImagePattern)) {
        const url = match[1];
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        outputs.push({ kind: "image", url });
      }
    }
  }
  return outputs;
}

function looksLikeBase64Image(value: string): boolean {
  const compact = value.replace(/\s+/gu, "");
  return (
    compact.length >= 128 &&
    compact.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/u.test(compact)
  );
}

function friModelImageValue(
  value: string,
  profile: ImageProviderProfile,
  index: number,
  mimeType?: unknown,
  outputFormat?: unknown,
): RemoteArtifact | undefined {
  const normalized = value.trim();
  if (normalized.length === 0) return undefined;

  const markdownImagePattern = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/giu;
  const markdown = markdownImagePattern.exec(normalized)?.[1];
  if (markdown) {
    return friModelImageValue(markdown, profile, index, mimeType, outputFormat);
  }

  const dataUrl = /^data:([^;,]+);base64,(.*)$/isu.exec(normalized);
  if (dataUrl || looksLikeBase64Image(normalized)) {
    const decoded = decodeImageBase64(normalized);
    if (!decoded) return undefined;
    const format =
      imageFormatFromBytes(decoded.data) ??
      decoded.format ??
      imageFormat(mimeType) ??
      imageFormat(outputFormat) ??
      IMAGE_FORMATS.png;
    return {
      kind: "image",
      data: decoded.data,
      mimeType: format.mimeType,
      filename: `${profile}-${index}.${format.extension}`,
    };
  }

  if (/^https?:\/\//iu.test(normalized)) {
    const format = imageFormatFromUrl(normalized) ?? imageFormat(mimeType);
    return {
      kind: "image",
      url: normalized,
      ...(format
        ? {
            mimeType: format.mimeType,
            filename: `${profile}-${index}.${format.extension}`,
          }
        : {}),
    };
  }
  return undefined;
}

function friModelBase64Artifact(
  value: string,
  profile: ImageProviderProfile,
  index: number,
  mimeType?: unknown,
  outputFormat?: unknown,
): RemoteArtifact | undefined {
  const decoded = decodeImageBase64(value);
  if (!decoded) return undefined;
  const format =
    imageFormatFromBytes(decoded.data) ??
    decoded.format ??
    imageFormat(mimeType) ??
    imageFormat(outputFormat) ??
    IMAGE_FORMATS.png;
  return {
    kind: "image",
    data: decoded.data,
    mimeType: format.mimeType,
    filename: `${profile}-${index}.${format.extension}`,
  };
}

function collectFriModelImageValues(
  value: unknown,
  profile: ImageProviderProfile,
  outputFormat: unknown,
  outputs: RemoteArtifact[],
  seen: Set<string>,
  seenObjects: Set<object>,
): void {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        collectFriModelImageValues(
          parsed,
          profile,
          outputFormat,
          outputs,
          seen,
          seenObjects,
        );
        if (outputs.length > 0) return;
      } catch {
        // Treat non-JSON text as a normal response body below.
      }
    }
    const markdownPattern = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/giu;
    const candidates = [...value.matchAll(markdownPattern)].map(
      (match) => match[1],
    );
    if (candidates.length === 0 && /https?:\/\//iu.test(value)) {
      for (const match of value.matchAll(/https?:\/\/[^\s<>"')]+/giu)) {
        if (match[0]) candidates.push(match[0]);
      }
    }
    if (candidates.length === 0) candidates.push(value);
    for (const candidate of candidates) {
      if (!candidate) continue;
      const artifact = friModelImageValue(
        candidate,
        profile,
        outputs.length + 1,
        undefined,
        outputFormat,
      );
      if (!artifact) continue;
      const identity =
        artifact.url ??
        (artifact.data
          ? `data:${artifact.mimeType ?? "image/png"}:${Buffer.from(artifact.data).toString("base64")}`
          : "");
      if (identity.length === 0 || seen.has(identity)) continue;
      seen.add(identity);
      outputs.push(artifact);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value)
      collectFriModelImageValues(
        item,
        profile,
        outputFormat,
        outputs,
        seen,
        seenObjects,
      );
    return;
  }
  if (!isRecord(value)) return;
  if (seenObjects.has(value)) return;
  seenObjects.add(value);

  const mimeType = value.mime_type ?? value.mimeType;
  const directImageUrl = value.image_url ?? value.imageUrl;
  if (typeof directImageUrl === "string")
    collectFriModelImageValues(
      directImageUrl,
      profile,
      outputFormat,
      outputs,
      seen,
      seenObjects,
    );
  else if (isRecord(directImageUrl))
    collectFriModelImageValues(
      { ...directImageUrl, mimeType },
      profile,
      outputFormat,
      outputs,
      seen,
      seenObjects,
    );

  for (const key of [
    "content",
    "text",
    "images",
    "image",
    "url",
    "b64_json",
    "data",
    "output",
    "result",
  ]) {
    const nested = value[key];
    if (nested === undefined) continue;
    if (typeof nested === "string") {
      if (key !== "b64_json") {
        collectFriModelImageValues(
          nested,
          profile,
          outputFormat,
          outputs,
          seen,
          seenObjects,
        );
        continue;
      }
      const artifact = friModelBase64Artifact(
        nested,
        profile,
        outputs.length + 1,
        mimeType,
        outputFormat,
      );
      if (artifact) {
        const identity =
          artifact.url ??
          (artifact.data
            ? `data:${artifact.mimeType ?? "image/png"}:${Buffer.from(artifact.data).toString("base64")}`
            : "");
        if (identity.length > 0 && !seen.has(identity)) {
          seen.add(identity);
          outputs.push(artifact);
        }
      }
    } else {
      collectFriModelImageValues(
        nested,
        profile,
        outputFormat,
        outputs,
        seen,
        seenObjects,
      );
    }
  }
}

function extractFriModelOutputs(
  response: FriModelChatResponse,
  profile: ImageProviderProfile,
  outputFormat?: unknown,
): RemoteArtifact[] {
  const outputs: RemoteArtifact[] = [];
  const seen = new Set<string>();
  const seenObjects = new Set<object>();
  for (const choice of response.choices ?? []) {
    collectFriModelImageValues(
      choice.message,
      profile,
      outputFormat,
      outputs,
      seen,
      seenObjects,
    );
    collectFriModelImageValues(
      choice.text,
      profile,
      outputFormat,
      outputs,
      seen,
      seenObjects,
    );
  }
  if (outputs.length > 0) return outputs;

  for (const [index, item] of (response.data ?? []).entries()) {
    const artifact =
      typeof item.b64_json === "string"
        ? friModelBase64Artifact(
            item.b64_json,
            profile,
            index + 1,
            item.mime_type,
            item.output_format ?? outputFormat,
          )
        : typeof item.url === "string"
          ? friModelImageValue(
              item.url,
              profile,
              index + 1,
              item.mime_type,
              item.output_format ?? outputFormat,
            )
          : undefined;
    if (artifact) outputs.push(artifact);
  }
  return outputs;
}

export interface OpenAIImageAdapterOptions {
  fetch?: FetchImplementation;
  defaultModel?: string;
  requestTimeoutMs?: number;
  profile?: ImageProviderProfile;
}

export class OpenAIImageAdapter implements ProviderAdapter {
  private readonly fetchImpl: FetchImplementation;
  private readonly defaultModel: string;
  private readonly requestTimeoutMs: number;
  private readonly submitTimeoutMs: number;
  private readonly profile: ImageProviderProfile;
  private readonly defaultBaseUrl: string;
  private readonly secureSkill: SecureSkillImageAdapter;
  private readonly secureSeedream: SecureSkillSeedreamAdapter;
  private readonly pdog: PdogImageAdapter;
  private readonly jiasu: JiasuImageAdapter;
  private readonly chuangxiang: ChuangxiangImageAdapter;
  private readonly chuangxiangMidjourney: ChuangxiangMidjourneyAdapter;
  private readonly friMidjourney: FriModelMidjourneyAdapter;

  public constructor(
    private readonly connections: ProviderConnectionResolver,
    options: OpenAIImageAdapterOptions = {},
  ) {
    this.profile = options.profile ?? "openai";
    this.fetchImpl =
      options.fetch ?? (this.profile === "weai" ? weAIFetch : providerFetch);
    this.defaultModel = options.defaultModel ?? DEFAULT_MODEL;
    this.defaultBaseUrl =
      this.profile === "weai" ? WEAI_DEFAULT_BASE_URL : DEFAULT_BASE_URL;
    this.requestTimeoutMs =
      options.requestTimeoutMs ??
      120_000;
    this.submitTimeoutMs = options.requestTimeoutMs ?? 0;
    this.secureSkill = new SecureSkillImageAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
    this.secureSeedream = new SecureSkillSeedreamAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
    this.pdog = new PdogImageAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
    this.jiasu = new JiasuImageAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
    this.chuangxiang = new ChuangxiangImageAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
    this.chuangxiangMidjourney = new ChuangxiangMidjourneyAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
    this.friMidjourney = new FriModelMidjourneyAdapter(connections, { fetch: this.fetchImpl,
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }) });
  }

  /** Exact documented aliases must reach their own native image protocol. */
  private documentedBananaAdapter(connection: ResolvedProviderConnection, model: string): BananaImageAdapter | undefined {
    const source = imageEditingConnection(connection);
    const route = bananaImageRoute(source, model);
    if (!route) return;
    if (!route.weaiGroup && (this.profile !== "openai" || !route.pdog && !route.chentu && !route.synora && !route.tk1688 && !route.monster && !route.genimage && route.kind !== "chuangxiang" && !jijiuImageOrigin(connection.baseUrl) && model !== GEMINI_NANO_BANANA_21_MODEL)) return;
    const descriptor = applyBananaImageCapabilities(source, { id: model, name: model,
      operations: ["image.generate", "image.edit"], metadata: { liveInventory: true } });
    return new BananaImageAdapter(this.connections, route, descriptor, { fetch: this.fetchImpl,
      requestTimeoutMs: configuredRequestTimeout(connection, this.submitTimeoutMs, "imageSubmitTimeoutMs") });
  }

  private withUserImageSize(request: NormalizedRequest, connection: ResolvedProviderConnection): NormalizedRequest {
    if (!request.operation.startsWith("image.") || connection.settings?.manualProtocol === true) return request;
    const id = request.model ?? configuredImageModel(connection, this.defaultModel, this.profile);
    const catalog = connection.settings?.modelCatalogModels;
    const saved = Array.isArray(catalog) ? (catalog as ModelDescriptor[]).find(model => model?.id === id) : undefined;
    const base = saved ?? (this.profile === "weai" || isWeAITokenEndpoint(connection.baseUrl ?? "")
      ? weAIModelDescriptor(id, false, configuredModelGroup(connection), configuredGeminiProtocol(connection)) : undefined);
    if (!base || !Array.isArray(base.operations)) return request;
    const source = imageEditingConnection(connection);
    const model = resolveImageModelContract(source, base);
    return { ...request, parameters: evaluateImageParameters(model, request.parameters, { operation: request.operation }).requestParameters };
  }

  public async testConnection(connectionId: string): Promise<void> {
    const connection = await this.connections.resolve(connectionId);
    const apiKey = requireApiKey(connection);
    const useGemini =
      this.profile === "weai" && isWeAIGeminiConnection(connection);
    const supplierKey = configuredSupplierKey(connection);
    const geminiProtocol = useGemini
      ? configuredGeminiProtocol(connection)
      : undefined;
    const headers = mergeHeaders(
      connection.headers,
      useGemini && supplierKey === "mikoto"
        ? { "x-goog-api-key": apiKey }
        : { Authorization: `Bearer ${apiKey}` },
    );
    await fetchProviderJson<OpenAIModelList | GeminiModelList>(
      this.fetchImpl,
      useGemini
        ? geminiProtocol === "gemini-openai-compatible"
          ? geminiOpenAIUrl(connection, this.defaultBaseUrl, "/models")
          : geminiModelsUrl(connection, this.defaultBaseUrl)
        : joinUrl(
            configuredBaseUrl(connection, this.defaultBaseUrl, this.profile),
            "/models",
          ),
      { method: "GET", headers },
      {
        phase: "connect",
        timeoutMs:
          this.profile === "weai"
            ? Math.min(
                configuredRequestTimeout(connection, this.requestTimeoutMs),
                30_000,
              )
            : configuredRequestTimeout(connection, this.requestTimeoutMs),
        allowLoopback: allowLoopbackGateway(connection),
      },
    );
  }

  public async listModels(connectionId: string): Promise<ModelDescriptor[]> {
    const connection = await this.connections.resolve(connectionId);
    const apiKey = requireApiKey(connection);
    const configuredDefault = configuredImageModel(
      connection,
      this.defaultModel,
      this.profile,
    );
    const useGemini =
      this.profile === "weai" && isWeAIGeminiConnection(connection);
    const supplierKey = configuredSupplierKey(connection);
    const defaultModel =
      useGemini && supplierKey !== "mikoto"
        ? canonicalWeAIGeminiModel(configuredDefault)
        : configuredDefault;
    const geminiProtocol = useGemini
      ? configuredGeminiProtocol(connection)
      : undefined;
    if (
      useGemini &&
      supplierKey === "mikoto" &&
      isMikotoGeminiGroup(configuredModelGroup(connection))
    ) {
      const modelGroup = configuredModelGroup(connection);
      return (allowedWeAIModels(connection) ?? []).map((id) =>
        withCanonicalModelFields(
          weAIModelDescriptor(
            id,
            id === defaultModel,
            modelGroup,
            "gemini-generate-content",
          ),
          "weai",
        ),
      );
    }
    const headers = mergeHeaders(
      connection.headers,
      useGemini && configuredSupplierKey(connection) === "mikoto"
        ? { "x-goog-api-key": apiKey }
        : { Authorization: `Bearer ${apiKey}` },
    );
    const response = await fetchProviderJson<OpenAIModelList | GeminiModelList>(
      this.fetchImpl,
      useGemini
        ? geminiProtocol === "gemini-openai-compatible"
          ? geminiOpenAIUrl(connection, this.defaultBaseUrl, "/models")
          : geminiModelsUrl(connection, this.defaultBaseUrl)
        : joinUrl(
            configuredBaseUrl(connection, this.defaultBaseUrl, this.profile),
            "/models",
          ),
      { method: "GET", headers },
      {
        phase: "connect",
        timeoutMs:
          this.profile === "weai"
            ? Math.min(
                configuredRequestTimeout(connection, this.requestTimeoutMs),
                30_000,
              )
            : configuredRequestTimeout(connection, this.requestTimeoutMs),
        allowLoopback: allowLoopbackGateway(connection),
      },
    );
    const geminiResponse = response as GeminiModelList;
    const remoteIds = useGemini
      ? [
          ...(geminiResponse.models ?? []).map((model) => model.name),
          ...(geminiResponse.data ?? []).map((model) => model.id),
        ]
          .filter((name): name is string => typeof name === "string")
          .map((name) => name.replace(/^models\//u, ""))
      : ((response as OpenAIModelList).data ?? [])
          .map((model) => model.id)
          .filter((id): id is string => typeof id === "string");
    const availableIds = new Set(
      remoteIds
        .map((id) =>
          useGemini && supplierKey !== "mikoto"
            ? canonicalWeAIGeminiModel(id)
            : id,
        )
        .filter((id) =>
          this.profile === "openai" && supplierKey === "frimodel"
            ? isFriModelImageCandidate(id)
            : this.profile === "openai" && supplierKey === "chentu"
              ? isChentuImageCandidate(id)
              : id.includes("image") || this.profile === "openai" && isChuangxiangMidjourneyConnection(imageEditingConnection(connection).config, id) ||
                id === GEMINI_NANO_BANANA_21_MODEL && !!bananaImageRoute(imageEditingConnection(connection), id),
        ),
    );
    const allowed =
      this.profile === "weai" ? allowedWeAIModels(connection) : undefined;
    const unavailable =
      this.profile === "weai"
        ? unavailableWeAIModels(connection)
        : new Set<string>();
    const modelGroup =
      this.profile === "weai" || supplierKey === "chentu" || supplierKey === "frimodel"
        ? configuredModelGroup(connection)
        : undefined;
    const ids = new Set(
      [...availableIds].filter(
        (id) => (!allowed || allowed.includes(id)) && !unavailable.has(id) && !weAiBananaModelUnavailable(imageEditingConnection(connection), id),
      ),
    );
    // Other OpenAI-compatible services have historically needed the entered
    // default preserved even when /models is incomplete. Keyed marketplace
    // suppliers keep their live inventory authoritative: do not expose a
    // stale default once their /models response is available.
    if (
      this.profile !== "weai" &&
      !pdogImageOrigin(connection.baseUrl) &&
      !(usesKeyedLiveImageInventory(supplierKey) && remoteIds.length > 0)
    )
      ids.add(defaultModel);
    const orderedIds =
      modelGroup === WEAI_ADOBE_PER_REQUEST_GROUP
        ? (WEAI_GROUP_MODELS[WEAI_ADOBE_PER_REQUEST_GROUP] ?? []).filter((id) =>
            ids.has(id),
          )
        : [...ids].sort();
    const effectiveDefaultModel = orderedIds.includes(defaultModel)
      ? defaultModel
      : orderedIds[0];
    const listed = orderedIds.flatMap((id) => {
      if (this.profile === "weai")
        return weAIModelDescriptors(
          id,
          id === effectiveDefaultModel,
          modelGroup,
          geminiProtocol,
        ).map((model) => withCanonicalModelFields(model, "weai"));
      if (supplierKey === "frimodel")
        return [
          withCanonicalModelFields(
            friModelModelDescriptor(
              id,
              id === effectiveDefaultModel,
              modelGroup,
            ),
            "openai",
          ),
        ];
      if (supplierKey === "chentu")
        return [
          withCanonicalModelFields(
            chentuModelDescriptor(
              id,
              id === effectiveDefaultModel,
              modelGroup,
            ),
            "openai",
          ),
        ];
      const known = IMAGE_MODELS.find((model) => model.id === id);
      if (known)
        return [
          withCanonicalModelFields(
            applyPdogImageCapabilities({ provider: connection.provider, config: { ...connection.settings, baseUrl: connection.baseUrl } },
              { ...known, isDefault: id === effectiveDefaultModel }),
            "openai",
          ),
        ];
      return [
        withCanonicalModelFields(
          applyPdogImageCapabilities({ provider: connection.provider, config: { ...connection.settings, baseUrl: connection.baseUrl } }, {
            id,
            name: id,
            operations: ["image.generate", "image.edit"],
            parameters: IMAGE_PARAMETER_DESCRIPTORS,
            isDefault: id === effectiveDefaultModel,
          }),
          "openai",
        ),
      ];
    });
    return listed.map(model => {
      const configured = imageEditingConnection(connection);
      const fri = friModelMidjourneyModel({ ...configured, config: { ...configured.config, scannedModelIds: remoteIds, modelScanStatus: "live" } }, model);
      if (fri) return fri;
      // This authenticated catalog read supersedes the saved ID list for these descriptors.
      const source = pdogImageOrigin(connection.baseUrl) || supplierKey === "chentu" || supplierKey === "frimodel" && isFriModelGeminiAlias(model.id) ? { ...configured, config: { ...configured.config,
        scannedModelIds: remoteIds, modelScanStatus: "live" } } : configured;
      const described = applyCOpenImageCapabilities(source, applyChuangxiangMidjourneyCapabilities({ ...source, config: { ...source.config,
        scannedModelIds: remoteIds, modelScanStatus: "live" } }, applyChuangxiangCurrentImageCapabilities(source, model)));
      const projected = applyUserImageSizePresets(applyJijiuImageCapabilities({ ...source, config: { ...source.config, scannedModelIds: remoteIds, modelScanStatus: "live" } },
        applyHangImageCapabilities(source, applySupplierImageConstraints(source, applyJiasuImageCapabilities({ ...source, config: { ...source.config,
        scannedModelIds: remoteIds, modelScanStatus: "live" } }, applyBananaImageCapabilities(source, described))))));
      return applyVerifiedImageEditingCapabilities(source, projected);
    });
  }

  public async validate(request: NormalizedRequest): Promise<ValidationResult> {
    const providedRequest = request;
    const issues: ValidationIssue[] = [];
    let resolvedConnection: ResolvedProviderConnection | undefined;
    try {
      const connection = await this.connections.resolve(request.connectionId);
      resolvedConnection = connection;
      request = this.withUserImageSize(request, connection);
      if (!connection.apiKey) {
        issues.push({
          path: "connection.apiKey",
          code: "missing_credential",
          message:
            this.profile === "weai"
              ? "A We-AI API key is required"
              : "An OpenAI API key is required",
        });
      }
    } catch (error) {
      issues.push({
        path: "connectionId",
        code: "unknown_connection",
        message:
          error instanceof Error
            ? error.message
            : "Unknown provider connection",
      });
    }
    if (
      request.operation !== "image.generate" &&
      request.operation !== "image.edit"
    ) {
      issues.push({
        path: "operation",
        code: "unsupported_operation",
        message:
          "OpenAI image adapter only supports image generation and editing",
      });
    }
    if (request.prompt.trim().length === 0) {
      issues.push({
        path: "prompt",
        code: "required",
        message: "An image prompt is required",
      });
    }
    const requestedModel =
      request.model ??
      (resolvedConnection
        ? configuredImageModel(
            resolvedConnection,
            this.defaultModel,
            this.profile,
          )
        : this.defaultModel);
    if (this.profile === "openai" && resolvedConnection && isFriModelMidjourneyScope({ ...resolvedConnection.settings, baseUrl: resolvedConnection.baseUrl }, requestedModel))
      return this.friMidjourney.validate({ ...request, model: requestedModel });
    if (resolvedConnection) issues.push(...imageEditingRequestIssues(imageEditingConnection(resolvedConnection), { ...request, model: requestedModel }));
    if (resolvedConnection) issues.push(...supplierImageParameterIssues(imageEditingConnection(resolvedConnection), { ...request, model: requestedModel }));
    if (this.profile === "openai" && resolvedConnection && isSecureSkillImageConnection(imageEditingConnection(resolvedConnection).config, requestedModel)) {
      issues.push(...secureSkillImageParameterIssues(imageEditingConnection(resolvedConnection).config, requestedModel, request.parameters));
      const result = await this.secureSkill.validate({ ...request, model: requestedModel });
      return { valid: !issues.length && result.valid, issues: [...issues, ...result.issues] };
    }
    if (resolvedConnection && isJijiuOpenAIImage(imageEditingConnection(resolvedConnection).config, requestedModel)) {
      issues.push(...jijiuOpenAIImageRequestIssues(imageEditingConnection(resolvedConnection), { ...request, model: requestedModel }));
      return { valid: issues.length === 0, issues };
    }
    const weAIConnection = resolvedConnection && imageEditingConnection({ ...resolvedConnection,
      baseUrl: configuredBaseUrl(resolvedConnection, this.defaultBaseUrl, this.profile) });
    const currentWeAI = weAIConnection && weAICurrentImageScope(weAIConnection, requestedModel);
    if (currentWeAI && resolvedConnection) {
      issues.push(...weAIDocumentedImageIssues(weAIConnection!, { ...providedRequest, model: requestedModel }));
      // The new CODEX document explicitly retires size/quality. It does not
      // withdraw the original exact-group transparency proof's other fields.
      const measured = currentWeAI.kind === "codex" && currentWeAI.groupId === "6"
        ? verifiedTransparentImageEvidence(weAIConnection!, requestedModel, providedRequest.parameters,
          request.operation === "image.edit" ? "image.edit" : "image.generate") : undefined;
      const measuredFields = ["background", "output_format", "response_format"].filter(key =>
        measured?.request[key] !== undefined && measured.request[key] === providedRequest.parameters?.[key]);
      const config = weAIConnection!.config;
      if (configuredWeAIGroupMismatch(resolvedConnection))
        issues.push({ path: "connectionId", code: "model_group_mismatch", message: "We-AI分组名称与稳定编号不一致，请核对原连接。" });
      const ids = config.scannedModelIds;
      const allowed = allowedWeAIModels(resolvedConnection);
      if (Array.isArray(ids) && !ids.includes(requestedModel) || allowed && !allowed.includes(requestedModel) || unavailableWeAIModels(resolvedConnection).has(requestedModel))
        issues.push({ path: "model", code: "model_group_mismatch", message: "当前Key目录没有该完整型号的可用权限。" });
      const parameterKeys = new Set(currentWeAI.kind === "codex"
        ? ["n", "size", "quality", "size_tier", "aspect_ratio", "aspectRatio", "ratio", "resolution", "image_size", ...measuredFields]
        : [...WEAI_ADOBE_IMAGE_FIELDS, "size_tier", "aspect_ratio", "aspectRatio", "ratio", "resolution", "image_size", "mask", "mask_url",
          ...(currentWeAI.image26 ? WEAI_ADOBE_IMAGE_26_FIELDS : [])]);
      for (const [key, value] of Object.entries(providedRequest.parameters ?? {})) if (value !== undefined && !parameterKeys.has(key))
        issues.push({ path: `parameters.${key}`, code: "parameter_not_documented", message: "当前We-AI精确分组合同未声明此参数；原值保留，尚未生成。" });
      const assets = imageReferenceAssets(request.assets), images = assets.filter(a => a.kind === "image");
      if (request.operation === "image.generate" && assets.length) issues.push({ path: "assets", code: "assets_not_supported", message: "参考素材请使用图片编辑操作。" });
      if (request.operation === "image.edit" && !images.length) issues.push({ path: "assets", code: "reference_required", message: "图片编辑需要原始参考图。" });
      if (images.length > 16) issues.push({ path: "assets", code: "too_many_images", message: "当前We-AI图片接口最多16张参考图。" });
      const mimeTypes = currentWeAI.kind === "adobe" ? new Set([...SUPPORTED_INPUT_MIME_TYPES, "image/gif"]) : SUPPORTED_INPUT_MIME_TYPES;
      for (const [index, asset] of assets.entries()) {
        if (asset.kind !== "image") issues.push({ path: `assets[${index}].kind`, code: "unsupported_asset_kind", message: "当前图片接口只接受图片素材。" });
        if (!mimeTypes.has(asset.mimeType.split(";", 1)[0]!.trim().toLowerCase())) issues.push({ path: `assets[${index}].mimeType`, code: "unsupported_mime_type", message: "参考图格式不在当前合同范围内。" });
        if (!hasAssetContent(asset)) issues.push({ path: `assets[${index}]`, code: "unresolved_asset", message: "参考图片尚未准备完成。" });
      }
      return { valid: issues.length === 0, issues };
    }
    if (resolvedConnection) {
      const config = imageEditingConnection(resolvedConnection).config;
      if ((pdogImageOrigin(resolvedConnection.baseUrl) || config.supplierKey === "chentu") &&
          (config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage))))
        return { valid: false, issues: [...issues, { path: "connection", code: "connection_disabled", message: "当前供应商连接已归档或未启用图片用途" }] };
      const native = this.documentedBananaAdapter(resolvedConnection, requestedModel);
      if (native) {
        const result = await native.validate({ ...request, model: requestedModel });
        const ids = resolvedConnection.settings?.scannedModelIds;
        const models = resolvedConnection.settings?.modelCatalogModels;
        const current = Array.isArray(models) ? models.find(model => isRecord(model) && model.id === requestedModel) : undefined;
        const currentBlocked = isRecord(current) && isRecord(current.metadata) && current.metadata.canvasRunnable === false &&
          (!Array.isArray(current.operations) || applyBananaImageCapabilities(imageEditingConnection(resolvedConnection), current as unknown as ModelDescriptor).metadata?.canvasRunnable === false);
        if ((Array.isArray(ids) && !ids.includes(requestedModel)) ||
            currentBlocked || isRecord(current) && !modelSupportsGenerationMedia(current as unknown as ModelDescriptor, "image"))
          issues.push({ path: "model", code: "model_group_mismatch", message: "当前分组没有此 Gemini 型号的可用权限" });
        return { valid: !issues.length && result.valid, issues: [...issues, ...result.issues] };
      }
    }
    if (this.profile === "openai" && resolvedConnection && isJiasuImageConnection({ ...resolvedConnection.settings, baseUrl: resolvedConnection.baseUrl }, requestedModel))
      return this.jiasu.validate({ ...request, model: requestedModel });
    if (this.profile === "openai" && resolvedConnection && isPdogImageConnection({ ...resolvedConnection.settings, baseUrl: resolvedConnection.baseUrl }, requestedModel))
      return this.pdog.validate({ ...request, model: requestedModel });
    if (this.profile === "openai" && resolvedConnection && isChuangxiangImageConnection({ ...resolvedConnection.settings, baseUrl: resolvedConnection.baseUrl }, requestedModel))
      return this.chuangxiang.validate({ ...request, model: requestedModel });
    if (this.profile === "openai" && resolvedConnection && isChuangxiangMidjourneyConnection({ ...resolvedConnection.settings, baseUrl: resolvedConnection.baseUrl }, requestedModel))
      return this.chuangxiangMidjourney.validate({ ...request, model: requestedModel });
    if (this.profile === "openai" && resolvedConnection && isSecureSkillSeedreamConnection({ ...resolvedConnection.settings, baseUrl: resolvedConnection.baseUrl }, requestedModel))
      return this.secureSeedream.validate({ ...request, model: requestedModel });
    const resolvedModelGroup =
      this.profile === "weai" && resolvedConnection
        ? configuredModelGroup(resolvedConnection)
        : undefined;
    const useGemini =
      this.profile === "weai" &&
      resolvedConnection !== undefined &&
      isWeAIGeminiConnection(resolvedConnection);
    const resolvedSupplierKey = resolvedConnection
      ? configuredSupplierKey(resolvedConnection)
      : undefined;
    const isChentuOfficial =
      resolvedSupplierKey === "chentu" &&
      isChentuOfficialModelGroup(
        resolvedConnection ? configuredModelGroup(resolvedConnection) : undefined,
      );
    const isFriModel =
      this.profile === "openai" && resolvedSupplierKey === "frimodel";
    if (isFriModel && resolvedConnection) {
      const config = imageEditingConnection(resolvedConnection).config, ids = config.scannedModelIds;
      const catalog = config.modelCatalogModels;
      const current = Array.isArray(catalog) ? catalog.find(value => isRecord(value) && value.id === requestedModel) : undefined;
      const metadata = isRecord(current) && isRecord(current.metadata) ? current.metadata : {};
      if (config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage)) ||
          ["empty", "unauthorized"].includes(String(config.modelScanStatus)) || Array.isArray(ids) && !ids.includes(requestedModel) ||
          metadata.catalogMembershipVerified === false || metadata.catalogMembership === false ||
          /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthor|forbidden|not.?returned|disabled/iu.test(String(metadata.canvasUnavailableReason ?? "")))
        issues.push({ path: "model", code: "model_group_mismatch", message: "当前FriModel Key或分组没有此完整图片型号的可用权限。" });
      if (isFriModelAdobeImage26(requestedModel)) {
        const group = config.accountKeyGroup ?? config.modelGroup;
        if (!/^https:\/\/api\.frimodel\.com(?:\/v1)?\/?$/u.test(resolvedConnection.baseUrl ?? "") || !["gpt_image_adobe", "gpt_image_adobe2"].includes(String(group)) ||
            config.accountKeyGroup !== undefined && config.modelGroup !== undefined && config.accountKeyGroup !== config.modelGroup ||
            !Array.isArray(ids) || !ids.includes(requestedModel))
          issues.push({ path: "model", code: "model_group_mismatch", message: "FriModel Adobe 2.6须使用官方API、当前Adobe分组及同Key完整型号目录。" });
      }
    }
    const resolvedModel =
      useGemini && resolvedSupplierKey !== "mikoto"
        ? canonicalWeAIGeminiModel(requestedModel)
        : requestedModel;
    const tk1688 = isTk1688ApiUrl(resolvedConnection?.baseUrl);
    const isGenimage = this.profile === "openai" && resolvedConnection !== undefined &&
      isGenimageImageConnection(imageEditingConnection(resolvedConnection).config, resolvedModel);
    const cOpenImage = this.profile === "openai" && resolvedConnection ? cOpenImageRoute(imageEditingConnection(resolvedConnection).config, resolvedModel) : undefined;
    if (cOpenImage && resolvedConnection) issues.push(...cOpenImageParameterIssues(imageEditingConnection(resolvedConnection).config, resolvedModel, request.parameters, request.operation));
    const tk1688Model = resolvedConnection ? configuredTk1688ImageModel(resolvedConnection, resolvedModel) : undefined;
    if (tk1688) issues.push(...tk1688ImageParameterIssues(tk1688Model, request.parameters ?? {}, resolvedModel));
    const monster = this.profile === "openai" && resolvedConnection
      ? monsterImageEvidence({
          ...(isRecord(resolvedConnection.settings?.config) ? resolvedConnection.settings.config : {}),
          ...resolvedConnection.settings,
          baseUrl: resolvedConnection.baseUrl,
        }, resolvedModel)
      : undefined;
    const chuangxiang = this.profile === "openai" && resolvedConnection
      ? chuangxiangImageEvidence({
          ...(isRecord(resolvedConnection.settings?.config) ? resolvedConnection.settings.config : {}),
          ...resolvedConnection.settings,
          baseUrl: resolvedConnection.baseUrl,
        }, resolvedModel)
      : undefined;
    const verifiedImage = monster ?? chuangxiang;
    const mikotoModelGroup = resolvedSupplierKey === "mikoto" && resolvedConnection
      ? configuredModelGroup(resolvedConnection) : undefined;
    if (resolvedSupplierKey === "mikoto" && (resolvedModel === "gpt-image-2" ||
      mikotoModelGroup === "生图（2k4k 中质量）" && ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"].includes(resolvedModel)) &&
      ["生图（2k4k 高质量）", "生图（2k4k 中质量）"].includes(mikotoModelGroup ?? "")) {
      const declaredQuality = mikotoModelGroup === "生图（2k4k 中质量）" ? "medium" : "high";
      const quality = request.parameters?.quality;
      if (quality !== undefined && quality !== declaredQuality)
        issues.push({ path: "parameters.quality", code: "invalid_quality", message: `MikotoPro 当前分组仅开放 ${declaredQuality} 质量，请使用对应档位` });
    }
    if (verifiedImage) {
      const quality = request.parameters?.quality;
      const allowedQualities = [...new Set([...verifiedImage.qualities, ...userImageQualityValues(resolvedModel ?? "")])];
      if (allowedQualities.length && quality !== undefined && (typeof quality !== "string" || !allowedQualities.includes(quality)))
        issues.push({ path: "parameters.quality", code: "invalid_quality", message: `请选择${monster ? "怪兽 AI" : "创想 AI"}当前分组、型号可用的质量参数` });
      const size = request.parameters?.size;
      // Historical app tier classification never publishes a custom pixel bound.
      // Retain only B3's specific recorded 4K rejection, not a guessed area/edge cap.
      if (monster && /不支持\s*4K/iu.test(monster.note) &&
          (size === "3840x2160" || request.parameters?.size_tier === "4K"))
        issues.push({ path: "parameters.size", code: "invalid_image_size", message: "怪兽当前 B3 分组记录了 4K 档位限制；旧选择已保留，请修改。" });
      issues.push(...genimageImageRatioIssues(request.parameters).map(issue => ({ ...issue,
        message: issue.message.replaceAll("基因形象", monster ? "怪兽当前型号" : "创想当前型号") })));
      if (request.parameters?.size_tier !== undefined && request.parameters.size_tier !== "auto" &&
          !(typeof size === "string" && /^[1-9]\d*x[1-9]\d*$/u.test(size)))
        issues.push({ path: "parameters.size", code: "resolution_requires_explicit_size", message: "此完整型号没有该档位逐比例像素映射；档位原值已保留，请输入明确 W/H，程序不会猜尺寸。" });
    }
    const azModel = resolvedSupplierKey === "chentu"
      ? chentuAzImageDescriptor(resolvedModel, resolvedConnection ? configuredModelGroup(resolvedConnection) : undefined)
      : undefined;
    if (azModel) {
      const size = request.parameters?.size;
      if (size !== undefined && !(CHENTU_AZ_IMAGE_SIZES as readonly unknown[]).includes(size))
        issues.push({ path: "parameters.size", code: "invalid_image_size", message: "请选择辰途 AZ 已实测通过的 1K 尺寸" });
      const quality = request.parameters?.quality;
      if (quality !== undefined && quality !== "low")
        issues.push({ path: "parameters.quality", code: "invalid_quality", message: "辰途 AZ 当前 1K 渠道仅验证 low；medium/high 对应的 2K/4K 会被拒绝" });
      if (request.parameters?.n !== undefined && Number(request.parameters.n) !== 1)
        issues.push({ path: "parameters.n", code: "invalid_count", message: "辰途 AZ 当前每次仅支持 1 张" });
      if ((request.assets ?? []).filter(asset => asset.kind === "image").length > 1)
        issues.push({ path: "assets", code: "too_many_images", message: "辰途 AZ 当前仅验证单张参考图编辑" });
    }
    if (
      resolvedSupplierKey === "frimodel" &&
      request.operation === "image.edit" &&
      !friModelSupportsImageEdit(resolvedModel) &&
      !(resolvedConnection && verifiedTransparentImageEvidence(imageEditingConnection(resolvedConnection), resolvedModel, request.parameters, "image.edit"))
    ) {
      issues.push({
        path: "operation",
        code: "unsupported_operation",
        message:
          "FriModel 当前仅确认 GPT Image 2 模型支持 /v1/images/edits 图片编辑",
      });
    }
    const geminiProtocol =
      useGemini && resolvedConnection
        ? configuredGeminiProtocol(resolvedConnection)
        : undefined;
    const supportedGeminiModels =
      resolvedSupplierKey === "mikoto"
        ? MIKOTO_GEMINI_IMAGE_MODELS
        : WEAI_GEMINI_IMAGE_MODELS;
    if (
      useGemini &&
      !supportedGeminiModels.has(resolvedModel) &&
      !(resolvedConnection &&
        scannedMikotoGeminiModels(resolvedConnection).includes(resolvedModel))
    ) {
      issues.push({
        path: "model",
        code: "unsupported_model",
        message: `We-AI Gemini does not support image model ${resolvedModel}`,
      });
    }
    // FriModel uses the same Images API generation and multipart edit routes.
    if (this.profile === "weai" && resolvedConnection) {
      if (resolvedModelGroup === WEAI_CODEX_PER_REQUEST_MODEL_GROUP) {
        if (configuredWeAIGroupMismatch(resolvedConnection))
          issues.push({ path: "connectionId", code: "model_group_mismatch", message: "We-AI CODEX 按次线路须使用稳定分组 4 的连接；保留原连接配置，请核对实际 Key 分组。" });
        for (const key of ["response_format", "output_format", "output_compression", "background", "style", "moderation"])
          if (request.parameters?.[key] !== undefined)
            issues.push({ path: `parameters.${key}`, code: "parameter_not_documented", message: `We-AI 分组 4 的当前 CODEX 专属协议未声明 ${key} 字段；原值保留，尚未提交生成。` });
      }
      const allowed = allowedWeAIModels(resolvedConnection);
      if (allowed && !allowed.includes(resolvedModel)) {
        issues.push({
          path: "model",
          code: "model_group_mismatch",
          message: `We-AI ${resolvedModelGroup} 分组不支持模型 ${resolvedModel}`,
        });
      }
      if (unavailableWeAIModels(resolvedConnection).has(resolvedModel)) {
        issues.push({
          path: "model",
          code: "model_unavailable",
          message: `We-AI ${resolvedModel} was rejected as an unknown model by the upstream route`,
        });
      }
    }
    const permittedParameters: ReadonlySet<string> =
      this.profile === "weai"
        ? new Set<WeAIImageParameterKey>(
            weAIImageParameterKeys(resolvedModelGroup, resolvedModel),
          )
        : isFriModel
          ? new Set<FriModelImageParameterKey>(FRIMODEL_IMAGE_PARAMETER_KEYS)
          : new Set<WeAIImageParameterKey>(
              resolvedSupplierKey === "chentu"
                ? chentuImageParameterKeys(
                    resolvedModel,
                    resolvedConnection
                      ? configuredModelGroup(resolvedConnection)
                      : undefined,
                  )
                : tk1688 || isGenimage ? TK1688_IMAGE_PARAMETER_KEYS : OPENAI_IMAGE_PARAMETER_KEYS,
            );
    const assets = imageReferenceAssets(request.assets);
    const images = assets.filter((asset) => asset.kind === "image");
    if (request.operation === "image.generate" && assets.length > 0) {
      issues.push({
        path: "assets",
        code: "assets_not_supported",
        message:
          "Image generation does not accept reference assets; use image editing instead",
      });
    }
    if (request.operation === "image.edit" && images.length === 0) {
      issues.push({
        path: "assets",
        code: "reference_required",
        message: "Image editing requires at least one reference image",
      });
    }
    const mikoto26 = Boolean(resolvedConnection && isMikotoImage26Scope(imageEditingConnection(resolvedConnection), resolvedModel));
    const maxInputImages = mikoto26 ? undefined : tk1688Model?.limits?.maxInputImages ?? (useGemini
      ? resolvedSupplierKey === "mikoto"
        ? undefined
        : WEAI_GEMINI_MAX_INPUT_IMAGES
      : resolvedSupplierKey === "chentu"
        ? 10
        : isFriModel
          ? 10
          : 16);
    if (maxInputImages !== undefined && images.length > maxInputImages) {
      issues.push({
        path: "assets",
        code: "too_many_images",
        message: tk1688Model ? `词元当前型号最多接受 ${maxInputImages} 张参考图` : useGemini
          ? `We-AI Gemini image editing accepts at most ${WEAI_GEMINI_MAX_INPUT_IMAGES} reference images`
          : resolvedSupplierKey === "chentu"
            ? "辰途 API 图片编辑最多接受 10 张参考图"
            : isFriModel
              ? "FriModel 图片编辑最多接受 10 张参考图"
              : "OpenAI image editing accepts at most 16 reference images",
      });
    }
    for (const [index, asset] of assets.entries()) {
      if (asset.kind !== "image") {
        issues.push({
          path: `assets[${index}].kind`,
          code: "unsupported_asset_kind",
          message: "OpenAI image requests only accept image assets",
        });
        continue;
      }
      const mimeType =
        asset.mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
      if (!SUPPORTED_INPUT_MIME_TYPES.has(mimeType)) {
        issues.push({
          path: `assets[${index}].mimeType`,
          code: "unsupported_mime_type",
          message: `Unsupported OpenAI reference image MIME type: ${asset.mimeType}`,
        });
      }
      if (!hasAssetContent(asset)) {
        issues.push({
          path: `assets[${index}]`,
          code: "unresolved_asset",
          message: `Reference image ${asset.id} has no usable content`,
        });
      }
      const maxImageBytes = useGemini
        ? resolvedSupplierKey === "mikoto"
          ? undefined
          : WEAI_GEMINI_MAX_INPUT_IMAGE_BYTES
        : resolvedSupplierKey === "chentu"
          ? 10 * 1024 * 1024
          : MAX_EDIT_IMAGE_BYTES;
      if (
        maxImageBytes !== undefined &&
        asset.data &&
        asset.data.byteLength > maxImageBytes
      ) {
        issues.push({
          path: `assets[${index}].data`,
          code: "image_too_large",
          message: useGemini
            ? "We-AI Gemini reference images must not exceed 20 MB"
            : resolvedSupplierKey === "chentu"
              ? "辰途 API 单张参考图不得超过 10 MiB"
              : "OpenAI reference images must not exceed 50 MB",
        });
      }
    }
    const outputFormat = request.parameters?.["output_format"];
    if (
      permittedParameters.has("output_format") &&
      outputFormat !== undefined &&
      !["png", "jpeg", "webp"].includes(imageFormat(outputFormat)?.format ?? "")
    ) {
      issues.push({
        path: "parameters.output_format",
        code: "invalid_output_format",
        message: "OpenAI output_format must be png, jpeg, or webp",
      });
    }
    const outputCompression = request.parameters?.["output_compression"];
    if (
      permittedParameters.has("output_compression") &&
      outputCompression !== undefined &&
      (typeof outputCompression !== "number" ||
        !Number.isInteger(outputCompression) ||
        outputCompression < 0 ||
        outputCompression > 100)
    ) {
      issues.push({
        path: "parameters.output_compression",
        code: "invalid_output_compression",
        message:
          "OpenAI output_compression must be an integer between 0 and 100",
      });
    }
    const responseFormat = request.parameters?.["response_format"];
    if (
      (permittedParameters.has("response_format") || (resolvedConnection && isMikotoGptImage(imageEditingConnection(resolvedConnection), resolvedModel))) &&
      responseFormat !== undefined &&
      (typeof responseFormat !== "string" ||
        !((tk1688 || isGenimage || (resolvedConnection && isMikotoGptImage(imageEditingConnection(resolvedConnection), resolvedModel))) ? ["url", "b64_json"].includes(responseFormat) : resolvedSupplierKey === "chentu"
          ? (isChentuOfficial
              ? ["url"].includes(responseFormat)
              : ["url", "b64_json"].includes(responseFormat))
          : isFriModel
            ? ["url"].includes(responseFormat)
            : ["auto", "url"].includes(responseFormat)))
    ) {
      issues.push({
        path: "parameters.response_format",
        code: "invalid_response_format",
          message:
            isGenimage ? "基因形象 response_format 必须是 url 或 b64_json" : resolvedConnection && isMikotoGptImage(imageEditingConnection(resolvedConnection), resolvedModel) ? "Mikoto response_format 必须是 url 或 b64_json" : tk1688 ? "词元 response_format 必须是 url 或 b64_json" : resolvedSupplierKey === "chentu"
            ? isChentuOfficial
              ? "辰途 image2 官 key response_format 仅支持 url"
              : "辰途 API response_format 必须是 url 或 b64_json"
            : isFriModel
              ? "FriModel response_format 必须是 url"
              : "We-AI Adobe response_format must be auto or url",
      });
    }
    const background = request.parameters?.["background"];
    if (
      permittedParameters.has("background") &&
      background !== undefined &&
      (typeof background !== "string" ||
        !["auto", "opaque", "transparent"].includes(background))
    )
      issues.push({
        path: "parameters.background",
        code: "invalid_background",
        message: "OpenAI background must be auto, opaque, or transparent",
      });
    const count = request.parameters?.["n"];
    const tk1688MaxCount = tk1688Model?.metadata?.tk1688OmitN === true ? 1
      : tk1688Model?.limits?.maxOutputImages ?? tk1688Model?.parameters?.find(parameter => parameter.key === "n")?.max;
    const maxCount = tk1688MaxCount ?? (
      this.profile === "weai"
        ? weAIMaxOutputCount(resolvedModel, resolvedModelGroup)
        : resolvedSupplierKey === "chentu"
          ? isChentuOfficialModelGroup(
              resolvedConnection
                ? configuredModelGroup(resolvedConnection)
                : undefined,
          )
            ? 10
            : 1
          : 10);
    const chentuSeedream = this.profile === "openai" && resolvedSupplierKey === "chentu" && resolvedConnection &&
      /^https:\/\/tu\.988236\.xyz(?:\/v1)?\/?$/u.test(resolvedConnection.baseUrl ?? "") &&
      isChentuSeedreamOffer(resolvedModel, configuredModelGroup(resolvedConnection)) && request.operation === "image.generate";
    const openCount = isGenimage || resolvedSupplierKey === "frimodel" || mikoto26 || chentuSeedream;
    if (
      count !== undefined &&
      (typeof count !== "number" ||
        !(openCount ? Number.isSafeInteger(count) : Number.isInteger(count)) ||
        count < 1 ||
        (!openCount && count > maxCount))
    ) {
      issues.push({
        path: "parameters.n",
        code: "invalid_count",
        message:
          chentuSeedream ? "辰途 Seedream 的 n 必须为正整数，当前分组未公布上限。" :
          mikoto26 ? "Mikoto当前完整2.6型号n必须是正整数；未公布上限" : isGenimage ? "基因形象 n 必须是正整数；官网未公布此完整型号的数量上限" : resolvedSupplierKey === "frimodel" ? "FriModel n 必须是正整数；官网未公布此完整型号的数量上限" : tk1688MaxCount !== undefined ? `词元当前型号单次最多生成 ${maxCount} 张` : this.profile === "weai"
            ? `We-AI ${resolvedModel} n must be an integer between 1 and ${maxCount}`
            : resolvedSupplierKey === "chentu"
              ? isChentuOfficialModelGroup(
                  resolvedConnection
                    ? configuredModelGroup(resolvedConnection)
                    : undefined,
                )
                ? "辰途 image2 官 key n 必须为 1–10"
                : "辰途 API 画布同步任务 n 必须为 1"
              : "OpenAI n must be an integer between 1 and 10",
      });
    }
    for (const key of ["size", "quality", "style"] as const) {
      if (!permittedParameters.has(key)) continue;
      const value = request.parameters?.[key];
      if (
        value !== undefined &&
        (typeof value !== "string" || value.trim().length === 0)
      ) {
        issues.push({
          path: `parameters.${key}`,
          code: "invalid_parameter",
          message: `OpenAI ${key} must be a non-empty string`,
        });
      }
      if (
        isChentuOfficial &&
        key === "style" &&
        typeof value === "string" &&
        value.trim().toLowerCase() !== "vivid"
      ) {
        issues.push({
          path: "parameters.style",
          code: "invalid_style",
          message: "辰途 image2 官 key style 仅支持 vivid",
        });
      }
    }
    if (resolvedSupplierKey === "chentu") {
      const size = request.parameters?.["size"];
      const savedModels = resolvedConnection?.settings?.modelCatalogModels;
      const savedModel = Array.isArray(savedModels)
        ? savedModels.find(candidate => isRecord(candidate) && candidate.id === resolvedModel)
        : undefined;
      const savedParameters = isRecord(savedModel) && Array.isArray(savedModel.parameters) ? savedModel.parameters : [];
      const savedSize = savedParameters.find(candidate => isRecord(candidate) && candidate.key === "size" && candidate.control === "select");
      const hasLiveSizes = isRecord(savedModel) && isRecord(savedModel.metadata) && savedModel.metadata.imageSizeCapabilitiesSource === "/v1/image/model-capabilities";
      const liveSizes = hasLiveSizes && isRecord(savedSize) && Array.isArray(savedSize.options)
        ? savedSize.options.flatMap(option => isRecord(option) && typeof option.value === "string" ? [option.value] : [])
        : [];
      // Static historical presets are examples, not a supplier refusal. Only
      // the current Key's explicit capability response closes this enum.
      const allowedSizes = liveSizes.length ? liveSizes : /^gpt-image-2(?:[.-]|$)/u.test(resolvedModel) ? [] : chentuAllowedSizes(resolvedModel);
      if (
        typeof size === "string" &&
        allowedSizes.length > 0 &&
        !allowedSizes.includes(size.trim())
      )
        issues.push({
          path: "parameters.size",
          code: "invalid_image_size",
          message: `辰途 API ${resolvedModel} size 必须使用当前分组支持的精确尺寸`,
        });
    }
    const aspectRatio = request.parameters?.["aspect_ratio"];
    if (isGenimage) {
      issues.push(...genimageImageIssues(request, resolvedModel));
    } else if (useGemini) {
      const allowedAspectRatios =
        resolvedSupplierKey === "mikoto"
          ? MIKOTO_GEMINI_ASPECT_RATIOS
          : WEAI_GEMINI_ASPECT_RATIOS;
      const normalizedAspect =
        typeof aspectRatio === "string" ? aspectRatio.trim() : aspectRatio;
      if (
        aspectRatio !== undefined &&
        normalizedAspect !== "auto" &&
        (typeof normalizedAspect !== "string" ||
          !allowedAspectRatios.has(normalizedAspect))
      )
        issues.push({
          path: "parameters.aspect_ratio",
          code: "invalid_aspect_ratio",
          message: `We-AI Gemini aspect_ratio must be one of: ${[
            ...allowedAspectRatios,
          ].join(", ")}`,
        });
      const imageSizeValue =
        geminiProtocol === "gemini-openai-compatible"
          ? (request.parameters?.["size"] ??
            request.parameters?.["image_size"] ??
            request.parameters?.["imageSize"])
          : (request.parameters?.["image_size"] ??
            request.parameters?.["imageSize"] ??
            request.parameters?.["size"]);
      const allow512 =
        resolvedSupplierKey !== "mikoto" &&
        geminiProtocol !== "gemini-openai-compatible";
      const mikotoAllowedSizes =
        resolvedSupplierKey === "mikoto"
          ? mikotoGeminiAllowedSizes(resolvedModelGroup)
          : undefined;
      if (
        imageSizeValue !== undefined &&
        !(
          resolvedSupplierKey !== "mikoto" &&
          typeof imageSizeValue === "string" &&
          imageSizeValue.trim().toLowerCase() === "auto"
        ) &&
        (normalizeGeminiImageSize(imageSizeValue, allow512) === undefined ||
          (mikotoAllowedSizes &&
            typeof imageSizeValue === "string" &&
            !mikotoAllowedSizes.has(imageSizeValue.trim().toUpperCase())))
      )
        issues.push({
          path:
            geminiProtocol === "gemini-openai-compatible"
              ? "parameters.size"
              : "parameters.image_size",
          code: "invalid_image_size",
          message:
            resolvedSupplierKey === "mikoto"
              ? `MikotoPro Gemini ${resolvedModelGroup ?? "当前"} 分组 image_size 必须是 ${(mikotoAllowedSizes ? [...mikotoAllowedSizes] : ["1K", "2K", "4K"]).join(", ")}`
              : geminiProtocol === "gemini-openai-compatible"
                ? "We-AI Gemini compatible size must be auto, 1K, 2K, or 4K"
                : "We-AI Gemini image_size must be auto, 512, 1K, 2K, or 4K",
        });
    } else if (
      aspectRatio !== undefined &&
      aspectRatio !== "auto" &&
      aspectRatioValue(aspectRatio) === undefined
    )
      issues.push({
        path: "parameters.aspect_ratio",
        code: "invalid_aspect_ratio",
        message: "OpenAI aspect_ratio must be auto or WIDTH:HEIGHT",
      });
    const cyberDeclaredOpenSize = this.profile === "openai" && resolvedSupplierKey === "cyberafei" &&
      ["gpt-image-2", "gpt-image-2-2K", "gpt-image-2-4K", "gpt-image-4K"].includes(resolvedModel) &&
      /^https:\/\/api\.3365api\.cn(?:\/v1)?\/?$/u.test(resolvedConnection?.baseUrl ?? "");
    const friOwnPixelTable = isFriModel && /^gpt-image-2(?:-(?:low|medium|high))?$/u.test(resolvedModel);
    const friOpenSize = isFriModel && (/^gpt-image-2(?:-(?:ad|adobe|az|w|wc|o)|\.5(?:-(?:flare|sunburst)(?:-adobe)?)?)$/u.test(resolvedModel) || isFriModelAdobeImage26(resolvedModel));
    const chentuFreeOpenSize = resolvedSupplierKey === "chentu" && resolvedModel === "gpt-image-2自由传参" &&
      /^https:\/\/tu\.988236\.xyz(?:\/v1)?\/?$/u.test(resolvedConnection?.baseUrl ?? "") &&
      ["低价Adobe生图", "兜底原生生图", "image2.5全参"].includes(resolvedConnection ? configuredModelGroup(resolvedConnection) ?? "" : "");
    if (friOwnPixelTable) {
      const mapped = friModelImageParameters(request.parameters, resolvedModel);
      const reference = FRIMODEL_GPT_IMAGE_SIZE_OPTIONS.find(option => option.value === mapped.size);
      const nominalRatio = reference?.label.split(" · ")[1];
      const preferredTier = typeof request.parameters?.size_tier === "string" ? request.parameters.size_tier.toUpperCase() : undefined;
      if (preferredTier && ["1K", "2K", "4K"].includes(preferredTier) && reference && reference.value !== "auto" && reference.label.split(" · ")[0] !== preferredTier)
        issues.push({ path: "parameters.size_tier", code: "image_size_tier_conflict", message: "FriModel 现有 W/H 属于官方表中的另一档位；原值保留，请确认尺寸或档位。" });
      // Match the document's nominal ratio for its own rounded reference pixels.
      // This does not change the actual size string sent to the provider.
      const comparisonSize = nominalRatio?.includes(":") ? nominalRatio.replace(":", "x") : mapped.size;
      issues.push(...genimageImageRatioIssues({ ...request.parameters, ...(comparisonSize ? { size: comparisonSize } : {}) }).map(issue => ({ ...issue, message: issue.message.replaceAll("基因形象", "FriModel") })));
      if (request.parameters?.size_tier !== undefined && request.parameters.size_tier !== "auto" && !mapped.size)
        issues.push({ path: "parameters.size", code: "resolution_requires_explicit_size", message: "FriModel 此档位/比例没有合法原文表项；原值保留，请输入明确 W/H。" });
    }
    const chentuGrokNoSchema = this.profile === "openai" && resolvedSupplierKey === "chentu" &&
      /^https:\/\/tu\.988236\.xyz(?:\/v1)?\/?$/u.test(resolvedConnection?.baseUrl ?? "") &&
      configuredModelGroup(resolvedConnection!) === "grok生图" && ["grok-imagine-image", "grok-imagine-image-2.0", "grok-imagine-image-2.0福利"].includes(resolvedModel);
    if (chentuGrokNoSchema) for (const key of ["size_tier", "resolution", "size", "aspect_ratio", "aspectRatio", "ratio"]) {
      const value = request.parameters?.[key];
      if (value !== undefined && value !== null && value !== "auto" && value !== "")
        issues.push({ path: `parameters.${key}`, code: "missing_image_size_schema", message: "辰途当前 grok生图完整型号的 /v1/images/models 返回 404，档位/尺寸/比例原值保留，需要该 Key 对应字段 schema 才能映射提交。" });
    }
    if (!useGemini && (cyberDeclaredOpenSize || friOpenSize || chentuFreeOpenSize || this.profile === "weai" ||
        ["chentu", "cyberafei"].includes(resolvedSupplierKey ?? "") && /^gpt-image-2\.5(?:-(?:flare|sunburst))?$/u.test(resolvedModel))) {
      const nominalRatio = friOpenSize && resolvedConnection
        ? supplierImageSizeNominalRatio(imageEditingConnection(resolvedConnection), requestedModel, request.parameters?.size) : undefined;
      // Rounded examples retain their nominal ratio; the wire still receives
      // the exact selected W/H and does not receive this comparison value.
      issues.push(...imageSizePreferenceIssues(nominalRatio ? { ...request.parameters, size: nominalRatio.replace(":", "x") } : request.parameters));
    }
    const policyModel = tk1688ImagePolicyModelId(resolvedModel, resolvedConnection?.baseUrl);
    if (!isGenimage && /^gpt-image-2(?:-|$)/u.test(policyModel)) {
      const size = request.parameters?.["size"];
      if (typeof size === "string") {
        const reason = cOpenImage || cyberDeclaredOpenSize || friOpenSize || tk1688 || verifiedImage || resolvedConnection && isMikotoDocumentedImageSize(imageEditingConnection(resolvedConnection), requestedModel, size.trim())
          ? undefined : gptImage2SizeIssue(size.trim());
        if (reason)
          issues.push({
            path: "parameters.size",
            code: "invalid_size",
            message: `OpenAI gpt-image-2 size ${reason}`,
          });
      }
      const quality = request.parameters?.["quality"];
      if (
        !cOpenImage && !isFriModel && !verifiedImage?.qualities.length && !tk1688Model?.parameters?.find(parameter => parameter.key === "quality")?.options?.length &&
        permittedParameters.has("quality") &&
        quality !== undefined &&
        !(
          resolvedSupplierKey === "chentu" &&
          typeof quality === "string" &&
          /^(?:1k|2k|4k)$/iu.test(quality.trim())
        ) &&
        (typeof quality !== "string" ||
          !((resolvedSupplierKey === "chentu" &&
          isChentuOfficialModelGroup(
            resolvedConnection
              ? configuredModelGroup(resolvedConnection)
              : undefined,
          ))
            ? [
                chentuOfficialQuality(resolvedModel),
                "standard",
                "auto",
                "low",
                "medium",
                "high",
              ].includes(quality.trim().toLowerCase())
            : ["auto", "low", "medium", "high"].includes(quality)))
      )
        issues.push({
          path: "parameters.quality",
          code: "invalid_quality",
          message: "GPT Image 2 quality must be auto, low, medium, or high",
        });
      if (permittedParameters.has("background") && background === "transparent" &&
          !(resolvedConnection && getImageEditingCapabilities(imageEditingConnection(resolvedConnection), resolvedModel, request.parameters,
            request.operation === "image.edit" ? "image.edit" : "image.generate").transparent))
        issues.push({
          path: "parameters.background",
          code: "unsupported_background",
          message:
            "OpenAI gpt-image-2 does not support transparent backgrounds",
        });
    }
    if (isFriModel) {
      const quality = request.parameters?.["quality"];
      const openImage25Quality = isFriModelAdobeImage26(resolvedModel) || isFriModelImage25(resolvedModel) && !/^gpt-image-2\.5-(?:flare|sunburst)-adobe$/iu.test(resolvedModel);
      if (
        quality !== undefined &&
        (typeof quality !== "string" ||
          !openImage25Quality && ![
            "auto",
            "low",
            "medium",
            "high",
            // Legacy canvas values; friModelImageParameters normalizes them.
            "standard",
            "hd",
            ...(isFriModelImage25(resolvedModel) ? ["xhigh", "max"] : []),
          ].includes(quality.trim().toLowerCase()))
      )
        issues.push({
          path: "parameters.quality",
          code: "invalid_quality",
          message: isFriModelImage25(resolvedModel)
            ? "FriModel quality must be auto, low, medium, high, xhigh, or max"
            : "FriModel quality must be auto, low, medium, or high",
        });
      const style = request.parameters?.["style"];
      if (
        style !== undefined &&
        (typeof style !== "string" ||
          !["vivid", "natural"].includes(style.trim().toLowerCase()))
      )
        issues.push({
          path: "parameters.style",
          code: "invalid_style",
          message: "FriModel style must be vivid or natural",
        });
    }
    const moderation = request.parameters?.["moderation"];
    if (
      permittedParameters.has("moderation") &&
      moderation !== undefined &&
      (typeof moderation !== "string" || !["auto", "low"].includes(moderation))
    )
      issues.push({
        path: "parameters.moderation",
        code: "invalid_moderation",
        message: "OpenAI moderation must be auto or low",
      });
    if (request.model !== undefined && request.model.trim().length === 0) {
      issues.push({
        path: "model",
        code: "invalid_model",
        message: "OpenAI model must be a non-empty string",
      });
    }
    return { valid: issues.length === 0, issues };
  }

  public async submit(request: NormalizedRequest): Promise<ProviderTask> {
    let upstreamRequestEvidence: ProviderRequestEvidence | undefined;
    const captureRequestEvidence = (evidence: ProviderRequestEvidence) => { upstreamRequestEvidence = evidence; };
    assertValidResult(await this.validate(request));
    const connection = await this.connections.resolve(request.connectionId);
    request = this.withUserImageSize(request, connection);
    const apiKey = requireApiKey(connection);
    const supplierKey = configuredSupplierKey(connection);
    const selectedModel =
      request.model ??
      configuredImageModel(connection, this.defaultModel, this.profile);
    if (isJijiuOpenAIImage(imageEditingConnection(connection).config, selectedModel)) {
      const origin = jijiuImageOrigin(connection.baseUrl)!;
      const multipart = isJijiuMultipartImageEdit(selectedModel, request.operation);
      const assets = !multipart && request.assets?.length && referenceImageHostingEnabled(imageEditingConnection(connection).config)
        ? await uploadTemporaryReferenceImages(request.assets, this.fetchImpl) : request.assets;
      const headers = mergeHeaders(connection.headers, { Authorization: `Bearer ${apiKey}` });
      let body: BodyInit;
      if (multipart) {
        headers.delete("content-type");
        const form = new FormData();
        form.set("model", selectedModel);
        form.set("prompt", request.prompt);
        for (const [key, value] of Object.entries(jijiuOpenAIImageParameters(request.parameters, selectedModel))) form.set(key, String(value));
        for (const [index, image] of (assets ?? []).entries()) {
          const blob = await assetToBlob(image, this.fetchImpl);
          form.append("image", blob, filenameFor(index, image.filename, image.mimeType));
        }
        body = form;
      } else {
        for (const asset of assets ?? []) await assertSafeProviderEndpoint(asset.url!);
        headers.set("content-type", "application/json");
        body = JSON.stringify({ model: selectedModel, prompt: request.prompt, ...jijiuOpenAIImageParameters(request.parameters, selectedModel),
          ...(request.operation === "image.edit" ? { image: assets!.map(asset => asset.url!) } : {}) });
      }
      const response = await fetchProviderJson<OpenAIImageResponse>(this.fetchImpl,
        `${origin}/v1/images/${request.operation === "image.edit" ? "edits" : "generations"}`, {
          method: "POST", headers, body,
        }, { phase: "submit", onResponseEvidence: captureRequestEvidence, timeoutMs: configuredRequestTimeout(connection, this.submitTimeoutMs, "imageSubmitTimeoutMs"), maxResponseBytes: 128 * 1024 * 1024, idempotent: false });
      if (!(await this.extractOutputs({ response, protocol: "openai-images" })).length)
        throw new ProviderHttpError("极九已响应但没有返回图片；请核对原请求记录，避免重复提交。", { kind: "invalid_response", phase: "submit", retryable: false, submissionMayHaveOccurred: true, ...(upstreamRequestEvidence ? { upstreamRequestEvidence } : {}) });
      return this.completedImageTask(request, response, "openai-images", undefined, upstreamRequestEvidence);
    }
    const baseUrl = (this.profile === "openai" ? hangImageBaseUrl({ ...connection.settings, baseUrl: connection.baseUrl }, selectedModel) ??
      hangGptImageBaseUrl({ ...connection.settings, baseUrl: connection.baseUrl }, selectedModel) : undefined) ?? configuredBaseUrl(
      connection,
      this.defaultBaseUrl,
      this.profile,
    );
    const native = this.documentedBananaAdapter(connection, selectedModel);
    if (native) return native.submit({ ...request, model: selectedModel });
    if (this.profile === "openai" && isFriModelMidjourneyScope({ ...connection.settings, baseUrl }, selectedModel))
      return this.friMidjourney.submit({ ...request, model: selectedModel });
    if (this.profile === "openai" && isJiasuImageConnection({ ...connection.settings, baseUrl }, selectedModel))
      return this.jiasu.submit({ ...request, model: selectedModel });
    const transparentEvidence = request.operation === "image.generate" && request.parameters?.background === "transparent"
      ? verifiedTransparentImageEvidence(imageEditingConnection(connection), selectedModel, request.parameters) : undefined;
    const transparentEditEvidence = request.operation === "image.edit" && request.parameters?.background === "transparent"
      ? verifiedTransparentImageEvidence(imageEditingConnection(connection), selectedModel, request.parameters, "image.edit") : undefined;
    const transparentEditEndpoint = verifiedTransparentImageMultipartEditEndpoint(imageEditingConnection(connection), selectedModel,
      request.parameters ?? {}, transparentEditEvidence);
    // Pin only transparent generation to the exact measured Images path.
    const transparentEndpoint = verifiedTransparentImageJsonEndpoint(imageEditingConnection(connection), selectedModel,
      request.parameters ?? {}, transparentEvidence, "openai-images");
    if (transparentEvidence?.transport.kind === "openai-images" && !transparentEndpoint)
      throw new Error("此透明证据的图片提交路径未受支持，当前生成尚未提交");
    if (this.profile === "openai" && isPdogImageConnection({ ...connection.settings, baseUrl }, selectedModel)) {
      const adapter = connection.settings?.pdogImageMode === "sync" ? new PdogImageAdapter(this.connections, { fetch: this.fetchImpl }, "sync") : this.pdog;
      return adapter.submit({ ...request, model: selectedModel });
    }
    if (this.profile === "openai" && isChuangxiangImageConnection({ ...connection.settings, baseUrl }, selectedModel))
      return this.chuangxiang.submit({ ...request, model: selectedModel });
    if (this.profile === "openai" && isChuangxiangMidjourneyConnection({ ...connection.settings, baseUrl }, selectedModel))
      return this.chuangxiangMidjourney.submit({ ...request, model: selectedModel });
    if (this.profile === "openai" && isSecureSkillImageConnection({ ...connection.settings, baseUrl }, selectedModel)) {
      return this.secureSkill.submit({ ...request, model: selectedModel });
    }
    if (this.profile === "openai" && isSecureSkillSeedreamConnection({ ...connection.settings, baseUrl }, selectedModel))
      return this.secureSeedream.submit({ ...request, model: selectedModel });
    const useWeAITransport = isWeAITokenEndpoint(baseUrl);
    // Existing marketplace connections carry generated requestTimeoutMs values
    // for metadata reads. They must not cut off paid image generation. Only a
    // dedicated image deadline overrides the default unlimited response wait.
    const requestTimeoutMs = configuredRequestTimeout(connection, this.submitTimeoutMs, "imageSubmitTimeoutMs");
    const submitFetch = this.fetchImpl;
    const modelGroup =
      this.profile === "weai" || supplierKey === "chentu"
        ? configuredModelGroup(connection)
        : undefined;
    const useFriModel = this.profile === "openai" && supplierKey === "frimodel";
    const useGemini =
      this.profile === "weai" && isWeAIGeminiConnection(connection);
    const model =
      useGemini && supplierKey !== "mikoto"
        ? canonicalWeAIGeminiModel(selectedModel)
        : selectedModel;
    const tk1688Model = configuredTk1688ImageModel(connection, model);
    const effectiveParameters = normalizeImageEditingParameters(imageEditingConnection(connection), model, request.parameters,
      request.operation === "image.edit" ? "image.edit" : "image.generate");
    const weAIConnection = imageEditingConnection({ ...connection, baseUrl });
    const currentWeAI = weAICurrentImageScope(weAIConnection, model);
    const historicalImage = this.profile === "openai" && (monsterImageEvidence(imageEditingConnection(connection).config, model) ??
      chuangxiangImageEvidence(imageEditingConnection(connection).config, model));
    // Marketplace Image2.5 connections use the generic OpenAI profile, whose
    // parameter allowlist omits response_format. Apply the Adobe URL contract
    // after that filtering, for both JSON generation and multipart editing.
    const forceWeAIUrlOutput = !currentWeAI && useWeAITransport &&
      isWeAIAdobeUrlOutputGroup(configuredModelGroup(connection), model);
    const imageRequestParameters = {
      ...(this.profile === "openai" && isMikotoImage26Scope(imageEditingConnection(connection), model)
        ? mikotoImage26Parameters(effectiveParameters)
        : this.profile === "openai" && isGenimageImageConnection(imageEditingConnection(connection).config, model)
        ? genimageImageParameters(effectiveParameters)
        : this.profile === "openai" && cOpenImageRoute(imageEditingConnection(connection).config, model)
          ? cOpenImageParameters(imageEditingConnection(connection).config, model, effectiveParameters, request.operation)
          : imageParameters(historicalImage ? { ...effectiveParameters, aspect_ratio: undefined } : effectiveParameters,
            model, this.profile, modelGroup, supplierKey, baseUrl, tk1688Model)),
      ...(isMikotoGptImage(imageEditingConnection(connection), model) && ["url", "b64_json"].includes(String(effectiveParameters?.response_format))
        ? { response_format: effectiveParameters!.response_format } : {}),
      ...(this.profile === "openai" && hangImageBaseUrl({ ...connection.settings, baseUrl: connection.baseUrl }, model) && effectiveParameters?.n === undefined ? { n: 1 } : {}),
      ...(forceWeAIUrlOutput ? { response_format: "url" } : {}),
      // Exact live proof can extend a conservative group allowlist for transparent generation.
      // Keep normal requests on their existing parameter contract.
      ...(transparentEvidence || transparentEditEvidence ? { background: "transparent", output_format: "png" } : {}),
    };
    if (currentWeAI) {
      // Rebuild the exact declared wire fields after legacy default/allowlist
      // handling, so CODEX auto never becomes a hidden high/4K request.
      const native = weAIDocumentedImageWireParameters(weAIConnection, model, effectiveParameters ?? {});
      for (const key of Object.keys(imageRequestParameters)) delete (imageRequestParameters as Record<string, unknown>)[key];
      const measured = currentWeAI.kind === "codex" && currentWeAI.groupId === "6"
        ? verifiedTransparentImageEvidence(weAIConnection, model, request.parameters,
          request.operation === "image.edit" ? "image.edit" : "image.generate") : undefined;
      const measuredFields = ["background", "output_format", "response_format"].filter(key =>
        measured?.request[key] !== undefined && measured.request[key] === native[key]);
      const keys = currentWeAI.kind === "codex" ? ["n", ...measuredFields] : [
        ...WEAI_ADOBE_IMAGE_FIELDS, ...(currentWeAI.image26 ? WEAI_ADOBE_IMAGE_26_FIELDS : []),
      ];
      for (const key of keys) if (native[key] !== undefined) (imageRequestParameters as Record<string, unknown>)[key] = native[key];
      if (native.n === undefined) (imageRequestParameters as Record<string, unknown>).n = 1;
    }
    const geminiProtocol = useGemini
      ? configuredGeminiProtocol(connection)
      : undefined;
    const returnsUrl =
      (useGemini && geminiProtocol === "gemini-openai-compatible") ||
      forceWeAIUrlOutput ||
      !currentWeAI && isWeAIAdobeUrlOutputGroup(modelGroup, model) ||
      supplierKey === "chentu" ||
      effectiveParameters?.["response_format"] === "url";
    const maxResponseBytes = imageJsonMaxResponseBytes(
      effectiveParameters,
      returnsUrl,
      useWeAITransport ? "weai" : supplierKey,
    );
    const acceptsOutputFormat = currentWeAI ? currentWeAI.kind === "adobe" :
      (useFriModel || this.profile !== "weai") ||
      (!useGemini &&
        weAIImageParameterKeys(modelGroup, model).includes("output_format"));
    const requestedOutputFormat = acceptsOutputFormat
      ? (imageFormat(effectiveParameters?.["output_format"]) ??
        IMAGE_FORMATS.png)
      : IMAGE_FORMATS.png;
    const commonHeaders = mergeHeaders(connection.headers, {
      ...(useGemini && supplierKey === "mikoto"
        ? { "x-goog-api-key": apiKey }
        : { Authorization: `Bearer ${apiKey}` }),
      // We-AI returns generated images as large b64_json payloads. Its
      // compression path can close the connection before Undici finishes
      // reading that response; requesting the identity representation keeps
      // the long-lived image response intact.
      // New OpenAI-compatible groups must retain the same response transport.
      ...(this.profile === "weai" || useWeAITransport
        ? { "Accept-Encoding": "identity" }
        : {}),
      "Idempotency-Key": request.idempotencyKey,
    });
    let response:
      | OpenAIImageResponse
      | GeminiGenerateContentResponse
      | FriModelChatResponse;
    let protocol: OpenAIImageTaskResult["protocol"] = "openai-images";

    if (useFriModel) {
      if (request.operation === "image.generate") {
        commonHeaders.set("content-type", "application/json");
        response = await fetchProviderJson<OpenAIImageResponse>(
          this.fetchImpl,
          transparentEndpoint ?? joinUrl(baseUrl, "/images/generations"),
          {
            method: "POST",
            headers: commonHeaders,
            body: JSON.stringify({
              model,
              prompt: request.prompt,
              ...friModelImageParameters(effectiveParameters, model),
            }),
          },
          {
            phase: "submit",
            onResponseEvidence: captureRequestEvidence,
            timeoutMs: requestTimeoutMs,
            maxResponseBytes,
            idempotent: false,
            allowLoopback: allowLoopbackGateway(connection),
          },
        );
      } else {
        // FriModel follows the standard OpenAI Images edit contract: send
        // reference files as multipart `image` fields to /images/edits.
        commonHeaders.delete("content-type");
        const form = new FormData();
        form.set("model", model);
        form.set("prompt", request.prompt);
        for (const [key, value] of Object.entries(
          friModelImageParameters(effectiveParameters, model),
        )) {
          form.set(key, String(value));
        }
        const images = imageReferenceAssets(request.assets).filter(
          (asset) => asset.kind === "image",
        );
        for (const [index, image] of images.entries()) {
          const blob = await assetToBlob(image, this.fetchImpl);
          form.append(
            images.length === 1 ? "image" : "image[]",
            blob,
            filenameFor(index, image.filename, image.mimeType),
          );
        }
        await appendImageMask(form, request.assets, this.fetchImpl);
        response = await fetchProviderJson<OpenAIImageResponse>(
          this.fetchImpl,
          joinUrl(baseUrl, "/images/edits"),
          { method: "POST", headers: commonHeaders, body: form },
          {
            phase: "submit",
            onResponseEvidence: captureRequestEvidence,
            timeoutMs: requestTimeoutMs,
            maxResponseBytes,
            idempotent: false,
            allowLoopback: allowLoopbackGateway(connection),
          },
        );
      }
      protocol = "frimodel-images";
    } else if (useGemini && geminiProtocol === "gemini-generate-content") {
      commonHeaders.set("content-type", "application/json");
      const images = imageReferenceAssets(request.assets).filter(
        (asset) => asset.kind === "image",
      );
      const inlineParts = await geminiInlineImageParts(
        images,
        this.fetchImpl,
        supplierKey === "mikoto"
          ? undefined
          : WEAI_GEMINI_MAX_INPUT_IMAGE_BYTES,
      );
      response = await fetchProviderJson<GeminiGenerateContentResponse>(
        this.fetchImpl,
        geminiGenerateContentUrl(connection, this.defaultBaseUrl, model),
        {
          method: "POST",
          headers: commonHeaders,
          body: JSON.stringify({
            contents: [
              {
                ...(supplierKey === "mikoto" ? { role: "user" } : {}),
                parts: [{ text: request.prompt }, ...inlineParts],
              },
            ],
            generationConfig: geminiGenerationConfig(effectiveParameters, {
              allow512: supplierKey !== "mikoto",
              defaultImageSize:
                supplierKey === "mikoto"
                  ? [...mikotoGeminiAllowedSizes(modelGroup)].at(-1) ??
                    MIKOTO_GEMINI_DEFAULT_IMAGE_SIZE
                  : WEAI_GEMINI_DEFAULT_IMAGE_SIZE,
              includeText: supplierKey === "mikoto",
            }),
          }),
        },
        {
          phase: "submit",
          onResponseEvidence: captureRequestEvidence,
          timeoutMs: requestTimeoutMs,
          maxResponseBytes,
          idempotent: false,
          allowLoopback: allowLoopbackGateway(connection),
        },
      );
      protocol = "gemini-generate-content";
    } else if (useGemini && geminiProtocol === "gemini-openai-compatible") {
      const images = imageReferenceAssets(request.assets).filter(
        (asset) => asset.kind === "image",
      );
      const endpoint =
        request.operation === "image.edit"
          ? "/images/edits"
          : "/images/generations";
      const compatibleParameters = geminiOpenAIParameters(
        effectiveParameters,
        supplierKey === "mikoto"
          ? [...mikotoGeminiAllowedSizes(modelGroup)].at(-1) ??
            MIKOTO_GEMINI_DEFAULT_IMAGE_SIZE
          : WEAI_GEMINI_DEFAULT_IMAGE_SIZE,
      );
      const urlOnlyEdit =
        request.operation === "image.edit" &&
        images.length > 0 &&
        images.every(
          (image) =>
            image.data === undefined &&
            typeof image.url === "string" &&
            image.url.trim().length > 0,
        );

      if (request.operation === "image.generate" || urlOnlyEdit) {
        commonHeaders.set("content-type", "application/json");
        response = await fetchProviderJson<OpenAIImageResponse>(
          this.fetchImpl,
          geminiOpenAIUrl(connection, this.defaultBaseUrl, endpoint),
          {
            method: "POST",
            headers: commonHeaders,
            body: JSON.stringify({
              model,
              prompt: request.prompt,
              ...(urlOnlyEdit
                ? {
                    images: images.map((image) => ({
                      image_url: image.url!.trim(),
                    })),
                  }
                : {}),
              ...compatibleParameters,
            }),
          },
          {
            phase: "submit",
            onResponseEvidence: captureRequestEvidence,
            timeoutMs: requestTimeoutMs,
            maxResponseBytes,
            idempotent: false,
            allowLoopback: allowLoopbackGateway(connection),
          },
        );
      } else {
        commonHeaders.delete("content-type");
        const form = new FormData();
        form.set("model", model);
        form.set("prompt", request.prompt);
        for (const [key, value] of Object.entries(compatibleParameters))
          form.set(key, value);
        for (const [index, image] of images.entries()) {
          const blob = await assetToBlob(image, this.fetchImpl);
          if (blob.size > WEAI_GEMINI_MAX_INPUT_IMAGE_BYTES) {
            throw new Error(
              `We-AI Gemini reference images must not exceed ${WEAI_GEMINI_MAX_INPUT_IMAGE_BYTES} bytes`,
            );
          }
          form.append(
            images.length === 1 ? "image" : "image[]",
            blob,
            filenameFor(index, image.filename, image.mimeType),
          );
        }
        response = await fetchProviderJson<OpenAIImageResponse>(
          this.fetchImpl,
          geminiOpenAIUrl(connection, this.defaultBaseUrl, endpoint),
          { method: "POST", headers: commonHeaders, body: form },
          {
            phase: "submit",
            onResponseEvidence: captureRequestEvidence,
            timeoutMs: requestTimeoutMs,
            maxResponseBytes,
            idempotent: false,
            allowLoopback: allowLoopbackGateway(connection),
          },
        );
      }
      protocol = "gemini-openai-compatible";
    } else if (isMikotoGptImage(imageEditingConnection(connection), model) && request.operation === "image.edit" &&
        String(connection.settings?.accountKeyGroupId) !== "5" &&
        String(connection.settings?.accountKeyGroup ?? connection.settings?.modelGroup) !== "生图（1k）" &&
        !imageReferenceAssets(request.assets).some(asset => asset.data !== undefined) &&
        mikotoUrlImageReferences(imageReferenceAssets(request.assets))) {
      commonHeaders.set("content-type", "application/json");
      response = await fetchProviderJson<OpenAIImageResponse>(submitFetch, joinUrl(baseUrl, "/images/edits"), {
        method: "POST", headers: commonHeaders,
        body: JSON.stringify({ model, prompt: request.prompt,
          images: mikotoUrlImageReferences(imageReferenceAssets(request.assets)), ...imageRequestParameters }),
      }, { phase: "submit", onResponseEvidence: captureRequestEvidence, timeoutMs: requestTimeoutMs, maxResponseBytes, idempotent: false,
        allowLoopback: allowLoopbackGateway(connection) });
    } else if (supplierKey === "chentu" && request.operation === "image.edit") {
      // 辰途低价 Adobe 路由实际要求 multipart 的 `image` 字段。即使
      // 运行时同时附带了本地素材的签名 URL，也必须优先上传真实字节；
      // 该路由会忽略只提供 `image_url` 的请求并返回 "image is required"。
      // 只有调用方确实没有图片字节、仅有远程 URL 时才使用 image_url。
      commonHeaders.delete("content-type");
      const form = new FormData();
      form.set("model", model);
      form.set("prompt", request.prompt);
      for (const [key, value] of Object.entries(
        imageRequestParameters,
      )) {
        form.set(key, String(value));
      }
      const images = imageReferenceAssets(request.assets).filter(
        (asset) => asset.kind === "image",
      );
      for (const [index, image] of images.entries()) {
        const imageUrl =
          image.data === undefined &&
          typeof image.url === "string" &&
          /^https?:\/\//iu.test(image.url.trim())
            ? image.url.trim()
            : undefined;
        if (imageUrl !== undefined) {
          // The Chentu contract names this field `image_url` (not
          // `image_url[]`); repeated fields are accepted for multi-image edits.
          form.append("image_url", imageUrl);
          continue;
        }
        const blob = await assetToBlob(image, this.fetchImpl);
        form.append(
          images.length === 1 ? "image" : "image[]",
          blob,
          filenameFor(index, image.filename, image.mimeType),
        );
      }
      response = await fetchProviderJson<OpenAIImageResponse>(
        this.fetchImpl,
        transparentEditEndpoint ?? joinUrl(baseUrl, "/images/edits"),
        { method: "POST", headers: commonHeaders, body: form },
        {
          phase: "submit",
          onResponseEvidence: captureRequestEvidence,
          timeoutMs: requestTimeoutMs,
          maxResponseBytes,
          idempotent: false,
          allowLoopback: allowLoopbackGateway(connection),
        },
      );
    } else if (request.operation === "image.edit") {
      // A connection may carry a default JSON Content-Type. FormData needs
      // fetch to provide the multipart boundary instead.
      commonHeaders.delete("content-type");
      const form = new FormData();
      form.set("model", model);
      form.set("prompt", request.prompt);
      for (const [key, value] of Object.entries(
        imageRequestParameters,
      )) {
        form.set(key, String(value));
      }
      const images = imageReferenceAssets(request.assets).filter(
        (asset) => asset.kind === "image",
      );
      for (const [index, image] of images.entries()) {
        const blob = await assetToBlob(image, this.fetchImpl);
        const field = images.length === 1 ? "image" : "image[]";
        form.append(
          field,
          blob,
          filenameFor(index, image.filename, image.mimeType),
        );
      }
      await appendImageMask(form, request.assets, this.fetchImpl);
      response = await fetchProviderJson<OpenAIImageResponse>(
        submitFetch,
        transparentEditEndpoint ?? joinUrl(baseUrl, "/images/edits"),
        { method: "POST", headers: commonHeaders, body: form },
        {
          phase: "submit",
          onResponseEvidence: captureRequestEvidence,
          timeoutMs: requestTimeoutMs,
          maxResponseBytes,
          // The header lets a provider implement deduplication, but OpenAI's
          // image endpoint does not provide a documented replay guarantee.
          // Treat a lost response as ambiguous rather than auto-resubmitting.
          idempotent: false,
          allowLoopback: allowLoopbackGateway(connection),
        },
      );
    } else {
      commonHeaders.set("content-type", "application/json");
      response = await fetchProviderJson<OpenAIImageResponse>(
        submitFetch,
        transparentEndpoint ?? joinUrl(baseUrl, "/images/generations"),
        {
          method: "POST",
          headers: commonHeaders,
          body: JSON.stringify({
            model,
            prompt: request.prompt,
            ...imageRequestParameters,
          }),
        },
        {
          phase: "submit",
          onResponseEvidence: captureRequestEvidence,
          timeoutMs: requestTimeoutMs,
          maxResponseBytes,
          idempotent: false,
          allowLoopback: allowLoopbackGateway(connection),
        },
      );
    }

    return this.completedImageTask(request, response, protocol, requestedOutputFormat.format, upstreamRequestEvidence);
  }

  private completedImageTask(request: NormalizedRequest, response: unknown, protocol: OpenAIImageTaskResult["protocol"],
    outputFormat?: ImageFormatDescriptor["format"], upstreamRequestEvidence?: ProviderRequestEvidence): ProviderTask {
    const taskPrefix = this.profile === "weai" ? "weai" : "openai";
    return {
      providerTaskId: `${taskPrefix}:${request.idempotencyKey}`,
      id: `${taskPrefix}:${request.idempotencyKey}`,
      status: "succeeded",
      result: {
        response,
        ...(upstreamRequestEvidence ? { upstreamRequestEvidence } : {}),
        ...(outputFormat ? { outputFormat } : {}),
        protocol,
      },
    };
  }

  public async restoreCloudTask(request: NormalizedRequest, response: unknown): Promise<ProviderTask> {
    const connection = await this.connections.resolve(request.connectionId);
    const model = request.model ?? configuredImageModel(connection, this.defaultModel, this.profile);
    const source = imageEditingConnection(connection);
    if (this.profile === "openai" && isFriModelMidjourneyScope(source.config, model))
      return this.friMidjourney.restoreCloudTask(request, response);
    const withMarker = async (adapter: NonNullable<ReturnType<OpenAIImageAdapter["documentedBananaAdapter"]>>, marker: string) => {
      const task = await adapter.restoreCloudTask(request, response);
      return { ...task, result: { ...(task.result as Record<string, unknown>), [marker]: true } };
    };
    // All native adapters below inherit REST's response-only parser. Their
    // submit overrides (validation, image downloads/uploads) are never called.
    const banana = this.documentedBananaAdapter(connection, model);
    if (banana) return withMarker(banana, "bananaImage");
    if (this.profile === "openai" && isJiasuImageConnection(source.config, model)) {
      const task = await new JiasuImageAdapter(this.connections, { fetch: this.fetchImpl }, model).restoreCloudTask(request, response);
      return { ...task, result: { ...(task.result as Record<string, unknown>), jiasuImage: true } };
    }
    const native = this.profile === "openai" && (
      isPdogImageConnection(source.config, model) ? { adapter: connection.settings?.pdogImageMode === "sync" ? new PdogImageAdapter(this.connections, { fetch: this.fetchImpl }, "sync") : this.pdog, marker: "pdogImage" } :
      isChuangxiangImageConnection(source.config, model) ? { adapter: this.chuangxiang, marker: "chuangxiangCurrentImages" } :
      isChuangxiangMidjourneyConnection(source.config, model) ? { adapter: this.chuangxiangMidjourney, marker: "chuangxiangMidjourneyImages" } :
      isSecureSkillImageConnection(source.config, model) ? { adapter: this.secureSkill, marker: "secureSkillImage" } :
      isSecureSkillSeedreamConnection(source.config, model) ? { adapter: this.secureSeedream, marker: "secureSkillSeedream" } : undefined);
    if (native) {
      const task = await native.adapter.restoreCloudTask(request, response);
      return { ...task, result: { ...(task.result as Record<string, unknown>), [native.marker]: true } };
    }
    const protocol: OpenAIImageTaskResult["protocol"] = isRecord(response) && Array.isArray(response.candidates)
      ? "gemini-generate-content" : isRecord(response) && Array.isArray(response.choices) ? "frimodel-chat-completions" : "openai-images";
    return this.completedImageTask(request, response, protocol, imageFormat(request.parameters?.output_format)?.format);
  }

  public async poll(task: ProviderTask): Promise<ProviderTask> {
    if (isFriModelMidjourneyResult(task.result)) return this.friMidjourney.poll(task);
    if (isSecureSkillSeedreamResult(task.result)) return this.secureSeedream.poll(task);
    if (isJiasuImageResult(task.result)) return this.jiasu.poll(task);
    if (isPdogImageResult(task.result)) return this.pdog.poll(task);
    if (!isSecureSkillImageResult(task.result)) throw new Error("当前图片接口没有可查询的异步任务");
    return this.secureSkill.poll(task);
  }

  public async extractOutputs(result: unknown): Promise<RemoteArtifact[]> {
    if (isFriModelMidjourneyResult(result)) return this.friMidjourney.extractOutputs(result);
    if (isSecureSkillSeedreamResult(result)) return this.secureSeedream.extractOutputs(result);
    if (isJiasuImageResult(result)) return this.jiasu.extractOutputs(result);
    const banana = bananaNativeOutputs(result);
    if (banana) return banana;
    if (isChuangxiangImageResult(result)) return this.chuangxiang.extractOutputs(result);
    if (isChuangxiangMidjourneyResult(result)) return this.chuangxiangMidjourney.extractOutputs(result);
    if (isPdogImageResult(result)) return this.pdog.extractOutputs(result);
    if (isSecureSkillImageResult(result)) return this.secureSkill.extractOutputs(result);
    if (!result || typeof result !== "object") return [];
    const envelope =
      isRecord(result) && isRecord(result.response)
        ? (result as unknown as OpenAIImageTaskResult)
        : undefined;
    const response = envelope?.response ?? result;
    if (
      envelope?.protocol === "gemini-generate-content" ||
      (isRecord(response) && Array.isArray(response.candidates))
    ) {
      return extractGeminiOutputs(
        response as GeminiGenerateContentResponse,
        this.profile,
      );
    }
    if (
      envelope?.protocol === "frimodel-chat-completions" ||
      (isRecord(response) && Array.isArray(response.choices))
    ) {
      return extractFriModelOutputs(
        response as FriModelChatResponse,
        this.profile,
        envelope?.outputFormat,
      );
    }
    const openAIResponse = response as OpenAIImageResponse;
    if (!Array.isArray(openAIResponse.data)) return [];
    return openAIResponse.data.flatMap((item, index): RemoteArtifact[] => {
      const decoded = typeof item.b64_json === "string"
        ? decodeImageBase64(item.b64_json)
        : undefined;
      if (decoded) {
        const data = decoded.data;
        const format =
          imageFormatFromBytes(data) ??
          decoded.format ??
          imageFormat(item.mime_type) ??
          imageFormat(item.output_format) ??
          imageFormat(openAIResponse.output_format) ??
          imageFormat(envelope?.outputFormat) ??
          IMAGE_FORMATS.png;
        return [
          {
            kind: "image" as const,
            data,
            mimeType: format.mimeType,
            filename: `${this.profile}-${index + 1}.${format.extension}`,
          },
        ];
      }
      if (typeof item.url === "string" && item.url.trim()) {
        const url = item.url.trim();
        const format =
          imageFormatFromUrl(url) ??
          imageFormat(item.mime_type) ??
          imageFormat(item.output_format) ??
          imageFormat(openAIResponse.output_format) ??
          imageFormat(envelope?.outputFormat);
        return [
          {
            kind: "image" as const,
            url,
            ...(format
              ? {
                  mimeType: format.mimeType,
                  filename: `${this.profile}-${index + 1}.${format.extension}`,
                }
              : {}),
          },
        ];
      }
      return [];
    });
  }
}

export const OPENAI_DEFAULT_IMAGE_MODEL = DEFAULT_MODEL;
export const WEAI_DEFAULT_IMAGE_MODEL = DEFAULT_MODEL;
export const WEAI_GEMINI_DEFAULT_IMAGE_MODEL = WEAI_GEMINI_DEFAULT_MODEL;
export const WEAI_DEFAULT_IMAGE_BASE_URL = WEAI_DEFAULT_BASE_URL;
export const WEAI_IMAGE_REQUEST_TIMEOUT_MS = 0;

export type WeAIImageAdapterOptions = Omit<
  OpenAIImageAdapterOptions,
  "profile"
>;

export class WeAIImageAdapter extends OpenAIImageAdapter {
  public constructor(
    connections: ProviderConnectionResolver,
    options: WeAIImageAdapterOptions = {},
  ) {
    super(connections, {
      ...options,
      profile: "weai",
    });
  }
}

export const OpenAIAdapter = OpenAIImageAdapter;
