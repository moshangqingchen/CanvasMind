import type { ModelDescriptor, ModelParameterOption, ProviderAssetInput, ValidationIssue } from "./contracts.js";
import type { ImageEditingConnection } from "./image-editing-capabilities.js";

export const MIKOTO_IMAGE_DOCS = "https://api.mikoto.vip/openai-image-4k-2k-guide.html";
export const MIKOTO_GPT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"] as const;
// These are this guide's examples, not an inferred alignment or complete size range.
const dimensions = [
  ["1:1", "2160x2160", "1440x1440"], ["16:9", "3840x2160", "2560x1440"],
  ["9:16", "2160x3840", "1152x2048"], ["4:3", "2880x2160", "1920x1440"],
  ["3:4", "2160x2880", "1440x1920"], ["3:2", "3240x2160", "2160x1440"],
  ["2:3", "2160x3240", "1440x2160"], ["21:9", "3840x1646", "2560x1097"],
] as const;
export const MIKOTO_GPT_IMAGE_SIZES: readonly ModelParameterOption[] = [
  { label: "自动", value: "auto" },
  { label: "1K · 1:1 · 1024 × 1024", value: "1024x1024" },
  ...(["2K", "4K"] as const).flatMap(tier => dimensions.map(([ratio, fourK, twoK]) => {
    const size = tier === "4K" ? fourK : twoK;
    return { label: `${tier} · ${ratio} · ${size.replace("x", " × ")}`, value: size };
  })),
];

export function isMikotoGptImage(connection: ImageEditingConnection, model: string): boolean {
  if (!["openai", "rest"].includes(connection.provider) || model !== "gpt-image-2") return false;
  try {
    const url = new URL(String(connection.config.baseUrl ?? ""));
    return url.protocol === "https:" && url.hostname === "api.mikoto.vip" && !url.port && !url.username && !url.password &&
      !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname);
  } catch { return false; }
}

const mikotoImage26Ids = ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"] as const;
export function isMikotoImage26Scope(connection: ImageEditingConnection, model: string): boolean {
  const config = connection.config;
  const rows = Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels : [];
  const current = rows.find(value => value && typeof value === "object" && value.id === model) as ModelDescriptor | undefined;
  const binding = config.autoModelInterfaces && typeof config.autoModelInterfaces === "object"
    ? (config.autoModelInterfaces as Record<string, { model?: ModelDescriptor }>)[model] : undefined;
  if ([current, binding?.model].some(value => ["manual", "paid-test"].includes(String(value?.metadata?.source)) || value?.metadata?.protocolEvidence === "paid-test")) return false;
  return (mikotoImage26Ids as readonly string[]).includes(model) && isMikotoGptImage(connection, "gpt-image-2") &&
    ["5", "39"].includes(String(config.accountKeyGroupId)) && config.manualProtocol !== true && config.autoProtocol !== false &&
    config.supplierArchived !== true && !["agent", "disabled"].includes(String(config.usage)) &&
    !["empty", "unauthorized"].includes(String(config.modelScanStatus)) &&
    Array.isArray(config.scannedModelIds) && config.scannedModelIds.includes(model) &&
    !(Array.isArray(config.manualModels) && config.manualModels.some(value => value && typeof value === "object" && value.id === model));
}

/** Exact current IDs share the supplier's Images lifecycle, but no published
 * Image2.6 quality enum, pixel range or count ceiling exists in that guide. */
export function mikotoImage26ModelDescriptor(id: string, current?: ModelDescriptor): ModelDescriptor {
  if (!(mikotoImage26Ids as readonly string[]).includes(id)) return current ?? { id, name: id, operations: [] };
  if (["manual", "paid-test"].includes(String(current?.metadata?.source)) || current?.metadata?.protocolEvidence === "paid-test") return current!;
  const metadata = { ...current?.metadata };
  for (const key of ["fixedOutputCount", "fixedQuality", "imageApplicationQualityDefault", "imageQualityOptionsCompleteEnum", "imageQualityCompleteEnumSource",
    "imageQualityParameterUnsupported", "imageFixedResolution", "imageSizeMax", "imageSizeMin", "imageSizeStep", "imagePixelBudget",
    "imageOutputDimensions", "imageResolutionProfiles", "imageUserSizePresets", "imageUserSizeSourceOptions", "imageUserSizeSourceDescription"]) delete metadata[key];
  return { ...current, id, name: current?.name ?? id, operations: ["image.generate", "image.edit"], inputKinds: ["text", "image", "image[]"], outputKinds: ["image"],
    parameters: [
      { key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", default: "auto", allowCustomValue: true,
        options: [{ value: "auto", label: "自动（省略 size）" }], description: "使用现有 Images size 发送 W/H。2.6 未公布逐比例像素、范围或步长；档位像素为用户指定应用预设。" },
      { key: "quality", label: "质量", control: "text", valueType: "string", allowCustomValue: true,
        description: "当前完整2.6型号未公布质量枚举、最高值或默认值；留空不发送，已有输入原样保留，不套用2.0或2.5质量表。" },
      { key: "n", label: "图片数量", control: "number", valueType: "integer", min: 1, step: 1, default: 1,
        description: "应用初选1张；通用异步文档沿用当前同步型号数量规则，未公布此2.6型号上限。" },
      { key: "response_format", label: "结果返回方式", control: "select", valueType: "string", default: "url",
        options: [{ value: "url", label: "URL" }, { value: "b64_json", label: "Base64" }] },
    ], limits: { ...current?.limits }, metadata: { ...metadata, protocol: "openai-images", modality: "image", catalogCapability: "image",
      imageNativeParameterContract: true, imageNativeResolutionParameter: "size", imageResolutionTierParameter: "size_tier", imageOpenSizePreferences: true,
      imageSizeOptionsCompleteEnum: false, imageParameterContract: "mikoto-image26-open-20261111", imageTierSource: "application-user-preference",
      imageQualitySource: "exact-model-open-field", imageCountFieldSource: "https://api.mikoto.vip/image-api-guide.html",
      documentationUrl: "https://api.mikoto.vip/image-api-guide.html", contractCheckedAt: "2026-11-11", generationVerified: false } };
}

export function applyMikotoImage26Contract(connection: ImageEditingConnection, model: ModelDescriptor): ModelDescriptor {
  if (!isMikotoImage26Scope(connection, model.id) || ["manual", "paid-test"].includes(String(model.metadata?.source)) || model.metadata?.protocolEvidence === "paid-test" ||
      model.metadata?.catalogMembershipVerified === false || model.metadata?.catalogMembership === false ||
      /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthor|forbidden|not.?returned|unavailable|disabled/iu.test(String(model.metadata?.canvasUnavailableReason ?? ""))) return model;
  return mikotoImage26ModelDescriptor(model.id, model);
}

export function mikotoImage26Parameters(parameters: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
  return { n: 1, response_format: "url", ...Object.fromEntries(["n", "size", "quality", "response_format"].flatMap(key =>
    parameters?.[key] === undefined || key === "size" && parameters[key] === "auto" ? [] : [[key, parameters[key]]])) };
}

export function mikotoImage26ParameterIssues(connection: ImageEditingConnection, model: string, parameters: Readonly<Record<string, unknown>> = {}): ValidationIssue[] {
  if (!isMikotoImage26Scope(connection, model) || connection.config.manualProtocol === true) return [];
  const issues: ValidationIssue[] = [], allowed = new Set(["n", "size", "quality", "response_format", "size_tier", "aspect_ratio", "aspectRatio", "ratio"]);
  for (const key of Object.keys(parameters)) if (!allowed.has(key)) issues.push({ path: `parameters.${key}`, code: "parameter_not_documented",
    message: "当前Mikoto完整2.6型号合同未声明此字段；原值保留，请明确移除后提交。" });
  if (parameters.quality !== undefined && (typeof parameters.quality !== "string" || !parameters.quality.trim()))
    issues.push({ path: "parameters.quality", code: "invalid_quality", message: "quality 为空时请移除字段；非空字符串按原值发送。" });
  if (parameters.n !== undefined && (typeof parameters.n !== "number" || !Number.isSafeInteger(parameters.n) || parameters.n < 1))
    issues.push({ path: "parameters.n", code: "invalid_count", message: "n 必须为正整数；未公布此完整型号上限。" });
  if (parameters.response_format !== undefined && !["url", "b64_json"].includes(String(parameters.response_format)))
    issues.push({ path: "parameters.response_format", code: "invalid_response_format", message: "response_format 仅为 url 或 b64_json。" });
  if (parameters.size !== undefined && parameters.size !== "auto" && (typeof parameters.size !== "string" || !/^[1-9]\d*x[1-9]\d*$/u.test(parameters.size)))
    issues.push({ path: "parameters.size", code: "invalid_image_size", message: "size 需为正整数 WIDTHxHEIGHT；不补造范围或步长。" });
  return issues;
}

export const MIKOTO_MEDIUM_IMAGE_LIMIT_SOURCE = "https://api.mikoto.vip/api/v1/announcements";
export const MIKOTO_MEDIUM_IMAGE_LIMIT_PUBLISHED_AT = "2026-10-24T00:13:58.238845+08:00";
const MEDIUM_LIMIT_NOTE = "Mikoto 中质量分组公告：长边超过 2560 的图像生成暂不可用，恢复时间另行通知；旧尺寸保留，请修改 W/H。";

export const MIKOTO_MEDIUM_IMAGE_GROUP = "生图（2k中质量）";
export const MIKOTO_MEDIUM_IMAGE_GROUP_LEGACY = "生图（2k4k 中质量）";
const MEDIUM_GROUP_NOTE = "当前官方分组16仅支持 2K、中质量；像素使用文档示例或独立 W/H，旧值保留并校验。";

/** Stable group16 remains the same key scope after its 2026-10-29 rename. */
export function isMikotoMediumImageGroup(connection: ImageEditingConnection): boolean {
  if (!isMikotoGptImage(connection, "gpt-image-2")) return false;
  const id = connection.config.accountKeyGroupId;
  if (id !== undefined && id !== null && String(id) !== "") return String(id) === "16";
  if (connection.config.customGroup === true) return false;
  return [MIKOTO_MEDIUM_IMAGE_GROUP, MIKOTO_MEDIUM_IMAGE_GROUP_LEGACY].includes(
    String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? ""));
}

/** Current group declaration is 2K / medium, independent of the older
 * temporary edge ceiling. Existing user selections are never normalized here. */
export function applyMikotoMediumImageGroupContract(connection: ImageEditingConnection, model: ModelDescriptor): ModelDescriptor {
  if (model.id !== "gpt-image-2" || !isMikotoMediumImageGroup(connection) || connection.config.manualProtocol === true ||
      model.metadata?.source === "manual" || model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test" ||
      !model.operations.some(operation => operation.startsWith("image."))) return model;
  const metadata = { ...model.metadata };
  for (const key of ["imageUserSizePresets", "imageUserSizeSourceOptions", "imageUserSizeSourceDescription"]) delete metadata[key];
  const parameters = (model.parameters ?? []).filter(field => field.key !== "quality").map(field => field.key === "size" ? {
    ...field, ...(field.options ? { options: field.options.filter(option => option.value === "auto" || !/^(?:1K|4K)\b/iu.test(option.label)) } : {}),
    description: field.description?.includes(MEDIUM_GROUP_NOTE) ? field.description
      : [MEDIUM_GROUP_NOTE, field.description].filter(Boolean).join("\n"),
  } : ["size_tier", "resolution", "image_size"].includes(field.key) ? {
    ...field, default: "2K", options: [{ value: "2K", label: "2K" }],
  } : field);
  parameters.push({ key: "quality", label: "质量", control: "select", valueType: "string", default: "medium",
    options: [{ value: "medium", label: "中" }], operations: ["image.generate", "image.edit"],
    description: "当前官方分组16仅支持中质量；已保存的其他质量需重新选择。" });
  return { ...model, parameters, metadata: { ...metadata, imageFixedResolution: "2K", imageResolutionTiers: ["2K"],
    imageResolutionTierSource: "official-key-group", imageQualityOptionsCompleteEnum: true, imageQualityCompleteEnumSource: "mikoto-key-group",
    mikotoMediumGroupContractSource: "https://api.mikoto.vip/api/v1/groups/available", mikotoMediumGroupContractCheckedAt: "2026-10-29T08:01:15.867Z" } };
}

export function mikotoMediumImageGroupIssues(connection: ImageEditingConnection, model: string,
  parameters: Readonly<Record<string, unknown>> = {}): ValidationIssue[] {
  if (model !== "gpt-image-2" || !isMikotoMediumImageGroup(connection)) return [];
  return mediumImageParameterIssues(parameters);
}

function mediumImageParameterIssues(parameters: Readonly<Record<string, unknown>>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const selected = MIKOTO_GPT_IMAGE_SIZES.find(option => option.value === parameters.size);
  if (selected && /^(?:1K|4K)\b/iu.test(selected.label))
    issues.push({ path: "parameters.size", code: "invalid_group_image_size", message: "Mikoto 当前官方分组16仅支持 2K；原尺寸保留，请重新选择。" });
  for (const key of ["size_tier", "resolution", "image_size"]) {
    const value = parameters[key];
    if (value !== undefined && value !== "auto" && String(value).toUpperCase() !== "2K")
      issues.push({ path: `parameters.${key}`, code: "invalid_group_image_size", message: "Mikoto 当前官方分组16仅支持 2K；原档位保留，请重新选择。" });
  }
  if (parameters.quality !== undefined && parameters.quality !== "medium")
    issues.push({ path: "parameters.quality", code: "invalid_quality", message: "Mikoto 当前官方分组16仅支持 medium；原质量保留，请重新选择。" });
  return issues;
}

/** Announcement 49 belongs to official group16, not every 2K/4K route. */
export function mikotoTemporaryImageSizeLimit(connection: ImageEditingConnection, model: string): number | undefined {
  const id = connection.config.accountKeyGroupId;
  const hasStableGroup = id !== undefined && id !== null && String(id) !== "";
  if (!isMikotoGptImage(connection, model) || connection.config.manualProtocol === true ||
      connection.config.customGroup === true && !hasStableGroup || connection.config.supplierArchived === true ||
      ["agent", "disabled"].includes(String(connection.config.usage))) return;
  return isMikotoMediumImageGroup(connection) ? 2560 : undefined;
}

export function mikotoTemporaryImageSizeIssues(connection: ImageEditingConnection, model: string,
  parameters: Readonly<Record<string, unknown>> = {}): ValidationIssue[] {
  const max = mikotoTemporaryImageSizeLimit(connection, model);
  if (max === undefined) return [];
  return temporaryImageSizeIssues(max, parameters);
}

function temporaryImageSizeIssues(max: number, parameters: Readonly<Record<string, unknown>>): ValidationIssue[] {
  const size = typeof parameters.size === "string" ? /^\s*([1-9]\d*)x([1-9]\d*)\s*$/iu.exec(parameters.size) : null;
  const edges = [...(size ? size.slice(1).map(Number) : []), ...[parameters.width, parameters.height]
    .filter(value => /^(?:[1-9]\d*)$/u.test(String(value))).map(Number)];
  return edges.some(edge => Number.isSafeInteger(edge) && edge > max)
    ? [{ path: "parameters.size", code: "temporary_image_size_limit", message: MEDIUM_LIMIT_NOTE }] : [];
}

/** Display and quoting use the same restrictions already attached to this exact
 * resolved group contract. They never normalize saved values or infer a limit
 * from the GPT family name, example sizes, or another supplier. */
export function mikotoDeclaredImageParameterIssues(model: Pick<ModelDescriptor, "id" | "metadata">,
  parameters: Readonly<Record<string, unknown>> = {}): ValidationIssue[] {
  const metadata = model.metadata;
  if (model.id !== "gpt-image-2" || metadata?.mikotoImageContract !== true ||
      metadata.mikotoMediumGroupContractSource !== "https://api.mikoto.vip/api/v1/groups/available" ||
      metadata.imageResolutionTierSource !== "official-key-group" || metadata.imageFixedResolution !== "2K" ||
      metadata.imageQualityCompleteEnumSource !== "mikoto-key-group" ||
      ["manual", "paid-test"].includes(String(metadata.source)) || metadata.protocolEvidence === "paid-test") return [];
  const issues = mediumImageParameterIssues(parameters);
  if (metadata.imageTemporaryMaxDimension === 2560 && metadata.imageTemporaryDimensionLimitGroupId === "16" &&
      metadata.imageTemporaryDimensionLimitSource === MIKOTO_MEDIUM_IMAGE_LIMIT_SOURCE)
    issues.push(...temporaryImageSizeIssues(2560, parameters));
  return issues;
}

/** Keep every application preset and saved value. A temporary service ceiling
 * must not become a permanent parameter.max that filters ratio presets. */
export function applyMikotoTemporaryImageSizeLimit(connection: ImageEditingConnection, model: ModelDescriptor): ModelDescriptor {
  const max = mikotoTemporaryImageSizeLimit(connection, model.id);
  if (max === undefined || model.metadata?.source === "manual" || model.metadata?.source === "paid-test" ||
      model.metadata?.protocolEvidence === "paid-test" || !model.operations.some(operation => operation.startsWith("image."))) return model;
  return { ...model, ...(model.parameters ? { parameters: model.parameters.map(field => field.key === "size"
    ? { ...field, description: field.description?.includes(MEDIUM_LIMIT_NOTE) ? field.description
      : [field.description, MEDIUM_LIMIT_NOTE].filter(Boolean).join("\n") } : field) } : {}),
    metadata: { ...model.metadata, imageTemporaryMaxDimension: max, imageTemporaryDimensionLimitSource: MIKOTO_MEDIUM_IMAGE_LIMIT_SOURCE,
      imageTemporaryDimensionLimitAnnouncementId: "49", imageTemporaryDimensionLimitPublishedAt: MIKOTO_MEDIUM_IMAGE_LIMIT_PUBLISHED_AT,
      imageTemporaryDimensionLimitGroupId: "16" } };
}

/** All reference URLs remain in their original order and are sent without a download/re-encode. */
export function mikotoUrlImageReferences(assets: readonly ProviderAssetInput[]): { image_url: string }[] | undefined {
  if (!assets.length || assets.some(asset => asset.kind !== "image" || asset.role === "mask")) return;
  const result: { image_url: string }[] = [];
  for (const asset of assets) {
    if (typeof asset.url !== "string") return;
    try {
      const url = new URL(asset.url.trim());
      if (!/^https?:$/u.test(url.protocol) || url.username || url.password) return;
      result.push({ image_url: asset.url.trim() });
    } catch { return; }
  }
  return result;
}
