import type { ModelDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import type { ImageEditingConnection } from "./image-editing-capabilities.js";
import { IMAGE_SIZE_RATIOS, imageSizePresetMatchesRatio, userImageSizeOptions, type ImageSizeTier } from "./image-size-presets.js";

export const JIJIU_IMAGE_DOCS = "https://newapi.jijiucanvas.com/docs/api-docs.md";
export const JIJIU_NANO_OPENAI_IMAGE = "gemini-nano-banana-2.1";
const JIJIU_HIGH_TIER_GPT_IMAGE = "gpt-image-2-2K/4K";
export const isJijiuMultipartImageEdit = (id: string, operation: string): boolean => id === JIJIU_HIGH_TIER_GPT_IMAGE && operation === "image.edit";
const JIJIU_GPT_NATIVE_TIERS = ["1K", "2K", "4K"] as const;
const GPT_TIER_KEYS = ["size", "resolution", "image_size", "imageSize", "size_tier"] as const;
const JIJIU_GPT_IMAGE_26_IDS: readonly string[] = ["gpt-image-2.6", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
export const JIJIU_GPT_IMAGE_IDS = ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-sunburst", "gpt-image-2-2K/4K", ...JIJIU_GPT_IMAGE_26_IDS] as const;
export const JIJIU_GEMINI_IMAGE_IDS = ["gemini-nano-banana-3", "gemini-3-pro-image", "gemini-3.1-flash-image", "gemini-nano-banana-2.1"] as const;
export const JIJIU_IMAGE_IDS: readonly string[] = [...JIJIU_GPT_IMAGE_IDS, ...JIJIU_GEMINI_IMAGE_IDS];
function explicitlyUnavailable(model: ModelDescriptor): boolean {
  const reason = String(model.metadata?.canvasUnavailableReason ?? "");
  return /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthorized|forbidden|not.?returned|unavailable|disabled/iu.test(reason) ||
    model.metadata?.canvasRunnable === false && !/接口|协议|合同|尚未.*(?:适配|内置)|参数.*待/iu.test(reason);
}
export function jijiuImageOrigin(value: unknown): string | undefined {
  try { const u = new URL(String(value));
    if (u.origin === "https://newapi.jijiucanvas.com" && !u.username && !u.password && !u.search && !u.hash && /^(?:\/v1)?\/?$/u.test(u.pathname)) return u.origin;
  } catch { /* Ordinary connection validation reports malformed addresses. */ }
}
export function isJijiuGptImage(config: Readonly<Record<string, unknown>>, id: string): boolean {
  return !!jijiuImageOrigin(config.baseUrl) && (JIJIU_GPT_IMAGE_IDS as readonly string[]).includes(id);
}
export function isJijiuOpenAIImage(config: Readonly<Record<string, unknown>>, id: string): boolean {
  return isJijiuGptImage(config, id) || id === JIJIU_NANO_OPENAI_IMAGE && Boolean(jijiuImageOrigin(config.baseUrl));
}
export function jijiuImageGroupAllowed(config: Readonly<Record<string, unknown>>, id: string): boolean {
  const group = String(config.accountKeyGroup ?? config.modelGroup ?? "");
  if (config.accountKeyGroup && config.modelGroup && config.accountKeyGroup !== config.modelGroup) return false;
  const groups = (JIJIU_GEMINI_IMAGE_IDS as readonly string[]).includes(id)
    ? id === JIJIU_NANO_OPENAI_IMAGE || id === "gemini-nano-banana-3" ? ["图片-香蕉Pro1K/2K/4K"] : ["default", "图片-香蕉Pro1K/2K/4K"]
    : id === "gpt-image-2-2K/4K" ? ["default", "图片-GPT-image-2-2K/4K"] : ["default", "图片-GPT-image-2/2.5-1K"];
  return groups.includes(group) && config.supplierArchived !== true && !["agent", "disabled"].includes(String(config.usage)) &&
    !["unauthorized", "empty"].includes(String(config.modelScanStatus)) &&
    (!Array.isArray(config.scannedModelIds) || config.scannedModelIds.includes(id));
}

/** Published tiers remain usable independently of an unpublished pixel matrix. */
export function applyJijiuImageCapabilities(connection: ImageEditingConnection, model: ModelDescriptor): ModelDescriptor {
  if (!["openai", "rest"].includes(connection.provider) || !jijiuImageOrigin(connection.config.baseUrl) || !JIJIU_IMAGE_IDS.includes(model.id)) return model;
  if (["manual", "paid-test"].includes(String(model.metadata?.source)) || model.metadata?.protocolEvidence === "paid-test" || explicitlyUnavailable(model)) return model;
  if (model.metadata?.operationsSource === "declared" && !model.operations.some(operation => operation.startsWith("image."))) return model;
  if (model.metadata?.outputKindsSource === "declared" && !model.outputKinds?.some(k => k === "image" || k === "image[]")) return model;
  if (!jijiuImageGroupAllowed(connection.config, model.id)) return { ...model, metadata: { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "当前极九 Key 或分组没有此完整图片型号权限" } };
  const nano = model.id === JIJIU_NANO_OPENAI_IMAGE;
  const gemini = !nano && (JIJIU_GEMINI_IMAGE_IDS as readonly string[]).includes(model.id);
  const highTierGpt = model.id === JIJIU_HIGH_TIER_GPT_IMAGE;
  const gpt26 = JIJIU_GPT_IMAGE_26_IDS.includes(model.id);
  const tiers = gemini || highTierGpt || nano ? [...JIJIU_GPT_NATIVE_TIERS] : ["1K"];
  const metadata: Record<string, unknown> = { ...model.metadata, canvasRunnable: true, autoInterfaceStatus: "connected", jijiuImageContract: true,
    protocol: gemini ? "gemini-generate-content" : "openai-images", operationsSource: "declared", outputKindsSource: "declared",
    imageNativeParameterContract: true, imageNativeResolutionOptions: true, imageNativeResolutionParameter: gemini ? "image_size" : "size",
    imageSupportedResolutions: tiers, imageRequestResolutions: gemini || highTierGpt ? tiers : [], imageResolutionMode: "native-variable-pixels",
    imagePixelBudgetPublished: false, imageOutputEncodingDeclared: false, imageNativeQualityOptions: true,
    imageParameterContractNote: gemini ? "官网声明 1K / 2K / 4K；未公布逐比例像素、自定义宽高、质量与编码规则，实际像素以原图为准。"
      : highTierGpt ? "官网声明 1K / 2K / 4K；按用户要求使用原生档位与最高质量 high。4K/high 已有一次原图样本；未公布逐比例像素和自定义宽高，实际像素以原图为准。"
      : "size 使用供应商声明的 WIDTHxHEIGHT 字符串；1024 × 1024 是官方请求示例。未公布完整像素范围，输入交由当前型号与分组处理，实际像素以原图为准。",
    supportsImageEdit: !gpt26, supportsReferenceImages: !gpt26, parameterControlsUnavailable: false,
    documentationUrl: JIJIU_IMAGE_DOCS, protocolEvidence: "supplier-documentation", parameterSource: "supplier-documentation-and-exact-model-card",
    generationVerified: false, contractCheckedAt: model.id === "gemini-nano-banana-3" ? "2026-12-12" : gpt26 ? "2026-11-06" : "2026-10-10" };
  if (gpt26) Object.assign(metadata, { imageUnsupportedResolutions: ["2K", "4K"],
    imageTierSource: "supplier-model-card", imageParameterContractNote: "官网专属型号表声明固定 1K；size 接受 WIDTHxHEIGHT，1024 × 1024 为官网示例。参考图入口未在该完整型号行声明。" });
  delete metadata.canvasUnavailableReason;
  for (const key of ["imageOutputDimensions", "imageOutputReferenceDimensions", "imageFixedResolution", "imageResolutionProfiles", "imageNativeQualityParameter", "maxInputImageBytes"])
    delete metadata[key];
  if (nano) {
    for (const key of ["bananaProtocolVersion", "bananaInputLimitSource", "referenceEditEndpoint", "supportVerification", "resolutionVerification",
      "imageSizeOptionsCompleteEnum", "imageSizePresetsForbidden", "imageUserSizeSourceOptions", "imageUserSizeSourceDescription", "imageUserSizePresets"]) delete metadata[key];
    Object.assign(metadata, { supportsImageEdit: false, supportsReferenceImages: false, supplierDeclaresReferenceImages: true,
      imageNativeQualityOptions: false, imageNativeResolutionOptions: false, imageResolutionMode: "explicit-pixels",
      imageResolutionTierParameter: "image_size", imageLegacyResolutionTierKeys: ["resolution", "image_size", "imageSize"], imageRequestResolutions: [], contractCheckedAt: "2026-11-23",
      imageParameterContractNote: "该型号通过 Images API 的 size 发送宽高。1K、2K、4K 为供应商声明档位，比例与像素组合为应用预设。供应商声明支持参考图，当前完整型号的参考图传输方式尚未确认。" });
  }
  if (highTierGpt) {
    // The user explicitly requested these published tiers despite the absent
    // pixel schema. Keep the request-profile evidence separate from paid proof.
    Object.assign(metadata, { imageNativeQualityParameter: "quality", qualitySupport: "user-requested",
      remoteMediaUrlsOnly: false, referenceEditEndpoint: "/v1/images/edits", imageReferenceBodyMode: "multipart",
      contractCheckedAt: "2026-10-18T00:27:51.352Z",
      imageQualitySource: "openai-compatible-user-request", imageTierSource: "supplier-model-card",
      imageTierRequestSource: "user-requested-native-size", imageParameterPresetSource: "jijiu-high-tier-user-request",
      imageAllTierRequestsVerified: false,
      imageNativeTierRequestSamples: [{ operation: "image.generate", group: "图片-GPT-image-2-2K/4K", parameters: { size: "4K", quality: "high", n: 1 },
        checkedAt: "2026-10-10T08:19:14.811Z", output: { width: 2880, height: 2880, format: "png", bytes: 3734557,
          sha256: "0a72660f53bc5cef0885f42885a8c9204f56fb82045ef8b4a48cd0cf6bb713a5" }, evidence: "single-request-original-file", allAspectRatiosVerified: false }] });
    for (const key of ["imageUnsupportedResolutions", "imageApproximateResolutions", "fixedQuality", "imageQualityNote", "imageTierRequestVerified", "imageQualityRequestVerified"])
      delete metadata[key];
  }
  const limits = { ...model.limits, maxOutputImages: 1 };
  delete limits.maxInputImages;
  const generationOnly = gpt26 || nano;
  const operations = generationOnly ? ["image.generate" as const] : ["image.generate" as const, "image.edit" as const];
  return { ...model, operations, capabilities: operations, inputKinds: generationOnly ? ["text"] : ["text", "image", "image[]"], outputKinds: ["image"], limits,
    parameters: gemini ? [
      { key: "image_size", label: "分辨率档位", control: "select", valueType: "string", default: "auto", options: [
        { value: "auto", label: "自动（供应商默认）" }, ...tiers.map(value => ({ value, label: value }))] },
      { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "auto", options: [{ value: "auto", label: "自动（以原图为准）" }, ...(model.id === "gemini-nano-banana-3" ? IMAGE_SIZE_RATIOS.map(value => ({ value, label: value })) : [])] },
      { key: "n", label: "生成张数", control: "number", valueType: "integer", default: 1, min: 1, max: 1 },
    ] : [
      { key: "size", label: "输出尺寸", control: highTierGpt ? "select" : "text", valueType: "string", default: "auto", ...(!highTierGpt ? { allowCustomValue: true } : {}), options: [
        { value: "auto", label: "自动 · 比例与像素由供应商决定" },
        ...(highTierGpt ? tiers.map(value => ({ value, label: value })) : nano ? [] : [{ value: "1024x1024", label: "1K · 1:1 · 1024 × 1024（官方示例）" }])], description: String(metadata.imageParameterContractNote) },
      ...(highTierGpt ? [{ key: "quality", label: "质量", control: "select" as const, valueType: "string" as const, default: "auto",
        options: [{ value: "auto", label: "自动（供应商默认）" }, { value: "high", label: "最高" }],
        description: "最高质量发送 GPT Image 2 的 high；自动不发送 quality。" }] : []),
      { key: "n", label: "生成张数", control: "number", valueType: "integer", default: 1, min: 1, max: 1 },
    ], metadata };
}

function jijiuNanoPixelSize(input: Readonly<Record<string, unknown>>): unknown {
  const rawSize = input.size;
  if (rawSize !== undefined && rawSize !== "auto" && !(JIJIU_GPT_NATIVE_TIERS as readonly unknown[]).includes(rawSize)) return rawSize;
  const tier = GPT_TIER_KEYS.map(key => input[key]).find(value => (JIJIU_GPT_NATIVE_TIERS as readonly unknown[]).includes(value)) as ImageSizeTier | undefined;
  // Older canvases saved the Gemini image_size enum. Resolve it to the same
  // application pixels as a new selection and keep all wire fields OpenAI-shaped.
  if (!tier) return;
  const ratio = [input.aspect_ratio, input.aspectRatio, input.ratio].find(value => value !== undefined && value !== "auto") ?? "1:1";
  return userImageSizeOptions([tier]).find(option => option.label.split(" · ")[1] === ratio)?.value;
}
export function jijiuOpenAIImageParameters(input: Readonly<Record<string, unknown>> = {}, model?: string): Record<string, unknown> {
  const highTier = model === JIJIU_HIGH_TIER_GPT_IMAGE;
  const size = model === JIJIU_NANO_OPENAI_IMAGE ? jijiuNanoPixelSize(input)
    : highTier ? GPT_TIER_KEYS.map(key => input[key]).find(value => value !== undefined) : input.size;
  return { n: input.n ?? 1, ...(size !== undefined && size !== "auto" ? { size } : {}),
    ...(input.quality !== undefined && input.quality !== "auto" ? { quality: input.quality } : {}) };
}
export function jijiuOpenAIImageRequestIssues(connection: ImageEditingConnection, request: NormalizedRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [], input = request.parameters ?? {}, id = request.model ?? "";
  const add = (path: string, code: string, message: string) => issues.push({ path, code, message });
  if (!isJijiuOpenAIImage(connection.config, id) || !jijiuImageGroupAllowed(connection.config, id)) add("model", "model_group_mismatch", "当前极九 Key 或分组不支持此完整图片型号");
  const saved = Array.isArray(connection.config.modelCatalogModels) ? (connection.config.modelCatalogModels as ModelDescriptor[]).find(m => m.id === id) : undefined;
  if (saved && (explicitlyUnavailable(saved) || saved.metadata?.outputKindsSource === "declared" && !saved.outputKinds?.some(k => k === "image" || k === "image[]")))
    add("model", "model_unavailable", "当前型号已记录不可用或非图片输出，请重新核对当前 Key");
  if (!["image.generate", "image.edit"].includes(request.operation)) add("operation", "unsupported_operation", "极九图片接口仅用于图片生成和编辑");
  const gpt26 = JIJIU_GPT_IMAGE_26_IDS.includes(id);
  const nano = id === JIJIU_NANO_OPENAI_IMAGE;
  if (nano && request.operation === "image.edit") add("operation", "unverified_reference_transport", "极九声明此型号支持参考图，但尚未确认参考图提交方式，请保留原素材。");
  if (gpt26 && request.operation === "image.edit") add("operation", "unsupported_operation", "极九此完整型号的专属文档仅声明图片生成");
  if (!request.prompt.trim()) add("prompt", "required", "请输入图片描述");
  if (input.n !== undefined && input.n !== 1) add("parameters.n", "invalid_count", "当前画布一次请求生成一张图片");
  const highTier = id === JIJIU_HIGH_TIER_GPT_IMAGE;
  if (highTier) {
    const sizes = GPT_TIER_KEYS.filter(key => input[key] !== undefined).map(key => input[key]);
    if (new Set(sizes).size > 1) add("parameters.size", "conflicting_resolution", "已保存的分辨率字段冲突，请明确选择档位");
    for (const key of GPT_TIER_KEYS) if (input[key] !== undefined && !["auto", ...JIJIU_GPT_NATIVE_TIERS].includes(input[key] as string))
      add(`parameters.${key}`, "invalid_resolution", "请选择此完整型号的自动、1K、2K 或 4K 档位；不把档位换算为未经公布的像素");
  } else if (nano) {
    const aliases = ["size_tier", "resolution", "image_size", "imageSize"].map(key => input[key]).filter(value => value !== undefined && value !== "auto");
    if ((JIJIU_GPT_NATIVE_TIERS as readonly unknown[]).includes(input.size)) aliases.push(input.size);
    if (new Set(aliases).size > 1 || aliases.some(value => !(JIJIU_GPT_NATIVE_TIERS as readonly unknown[]).includes(value)))
      add("parameters.size_tier", "invalid_resolution", "已保存的档位冲突或不属于此型号的 1K、2K、4K。");
    const size = jijiuNanoPixelSize(input);
    if (size !== undefined && (typeof size !== "string" || !/^[1-9]\d*x[1-9]\d*$/u.test(size) || !size.split("x").every(value => Number.isSafeInteger(Number(value)))))
      add("parameters.size", "invalid_size", "请为极九 Nano Banana 2.1 选择档位或提供明确宽高。");
    const ratios = [input.aspect_ratio, input.aspectRatio, input.ratio].filter(value => value !== undefined && value !== "auto");
    if (new Set(ratios).size > 1 || ratios.some(value => {
      if (imageSizePresetMatchesRatio(size, value)) return false;
      if (typeof size !== "string" || typeof value !== "string" || !/^[1-9]\d*:[1-9]\d*$/u.test(value)) return true;
      const [w, h] = size.split("x").map(Number), [a, b] = value.split(":").map(Number);
      return !Number.isFinite(w! * b! / (h! * a!)) || Math.abs(w! * b! / (h! * a!) - 1) > 0.005;
    })) add("parameters.aspect_ratio", "size_ratio_conflict", "请提供与所选比例对应的尺寸，或选择可映射为宽高的档位。");
    if (input.quality !== undefined && input.quality !== "auto") add("parameters.quality", "undocumented_parameter", "该完整型号未公布 quality 字段。");
  } else if (input.size !== undefined && input.size !== "auto" && (typeof input.size !== "string" || !/^\d+x\d+$/u.test(input.size) || !input.size.split("x").every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)))
    add("parameters.size", "invalid_size", "输出尺寸必须为正整数 WIDTHxHEIGHT，例如 1024x1024");
  const qualityOptions = id.startsWith("gpt-image-2.5") ? ["auto", "low", "medium", "high", "xhigh", "max"] : ["auto", "low", "medium", "high"];
  if (input.quality !== undefined && !qualityOptions.includes(input.quality as string))
    add("parameters.quality", "invalid_quality", `质量使用 ${qualityOptions.join("、")}`);
  if (!highTier && !nano && input.size_tier !== undefined && (gpt26 ? input.size_tier !== "1K" : !(JIJIU_GPT_NATIVE_TIERS as readonly string[]).includes(String(input.size_tier))))
    add("parameters.size_tier", "invalid_resolution", gpt26 ? "极九此完整型号仅支持 1K" : "尺寸预设档位使用 1K、2K 或 4K");
  for (const key of ["output_format", "output_compression", "width", "height", ...(!nano ? ["aspect_ratio", "aspectRatio", "ratio"] : []), "response_format", "background",
    ...(!highTier && !nano ? ["resolution", "image_size", "imageSize"] : [])])
    if (input[key] !== undefined && input[key] !== "auto") add(`parameters.${key}`, "undocumented_parameter", "极九当前完整型号未公布此参数组合；已保存的值不会静默替换");
  const assets = request.assets ?? [];
  if (request.operation === "image.edit" && !assets.length) add("assets", "reference_required", "图片编辑需要参考图");
  if (request.operation === "image.generate" && assets.length) add("operation", "reference_operation", "带参考图时请选择图片编辑");
  for (const asset of assets) {
    if (asset.kind !== "image" || asset.role === "mask") add("assets", "unsupported_asset", "该供应商只声明参考图片，未声明蒙版编辑");
    if (highTier && asset.data !== undefined) {
      if (!asset.data.byteLength) add("assets", "invalid_image", "参考图片原文件不能为空");
      continue;
    }
    if (highTier && asset.url?.startsWith("data:image/")) continue;
    try { const u = new URL(asset.url ?? ""); if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || /^(localhost|127\.|0\.|\[?::1)/iu.test(u.hostname)) throw Error(); }
    catch { if (!(asset.data?.length && connection.config.referenceImageHosting === "litterbox-24h")) add("assets", "public_reference_required", highTier ? "极九此型号编辑需要图片原文件或公网图片 URL" : "极九图片编辑要求公网图片 URL，请先配置素材托管"); }
  }
  return issues;
}

export const jijiuGptImageParameters = jijiuOpenAIImageParameters;
export const jijiuGptImageRequestIssues = jijiuOpenAIImageRequestIssues;

export function jijiuGeminiParameterIssues(input: Readonly<Record<string, unknown>> = {}, model?: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const key of ["quality", "output_format", "output_compression", "width", "height", "response_format", "background"])
    if (input[key] !== undefined && input[key] !== "auto") issues.push({ path: `parameters.${key}`, code: "undocumented_parameter", message: "极九此图片型号未公布该参数，不能静默忽略已保存值" });
  const tiers = ["image_size", "imageSize", "resolution", "size_tier", "size"].filter(key => input[key] !== undefined).map(key => input[key]);
  if (new Set(tiers).size > 1) issues.push({ path: "parameters.image_size", code: "conflicting_resolution", message: "已保存的分辨率字段冲突，请明确选择档位" });
  const ratios = ["aspect_ratio", "aspectRatio", "ratio"].filter(key => input[key] !== undefined).map(key => input[key]);
  if (new Set(ratios).size > 1) issues.push({ path: "parameters.aspect_ratio", code: "conflicting_aspect_ratio", message: "已保存的画面比例字段冲突，请明确选择比例" });
  if (model !== "gemini-nano-banana-3" && ratios.some(value => value !== "auto")) issues.push({ path: "parameters.aspect_ratio", code: "undocumented_aspect_ratio", message: "极九此图片型号未公布比例枚举，已有比例保留并阻止提交，不静默换成默认构图" });
  return issues;
}
