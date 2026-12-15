import type { ModelDescriptor, ModelParameterDescriptor, ValidationIssue } from "./contracts.js";
import { isSecureGrokImage, secureGrokImageModel } from "./secure-grok-image-contract.js";
import { parseSupplierGroupDetails } from "./supplier-group-details.js";

const DOCS = "https://token.secure-skill.com/docs";
const MODELS = new Set(["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]);
const IMAGE26_MODELS = new Set(["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"]);
const IMAGE26_GROUP = "gpt-image-2.5/2.6";
const IMAGE26_KEY_GROUPS = new Set(["4", "44", "62", "76"]);
export const SECURE_SKILL_IMAGE_PIXELS = [
  ["1:1", "1024x1024", "2048x2048", "2880x2880"],
  ["3:2", "1536x1024", "2048x1360", "3504x2336"],
  ["2:3", "1024x1536", "1360x2048", "2336x3504"],
  ["4:3", "1024x768", "2048x1536", "3264x2448"],
  ["3:4", "768x1024", "1536x2048", "2448x3264"],
  ["5:4", "1280x1024", "2560x2048", "3200x2560"],
  ["4:5", "1024x1280", "2048x2560", "2560x3200"],
  ["16:9", "1536x864", "2048x1152", "3840x2160"],
  ["9:16", "864x1536", "1152x2048", "2160x3840"],
  ["2:1", "2048x1024", "2688x1344", "3840x1920"],
  ["1:2", "1024x2048", "1344x2688", "1920x3840"],
  ["21:9", "2016x864", "2688x1152", "3840x1648"],
  ["9:21", "864x2016", "1152x2688", "1648x3840"],
] as const;
const TIERS = ["1K", "2K", "4K"];
const QUALITY = ["low", "medium", "high", "xhigh", "max"];
/** Current supplier table describes 1K pixels only; 2K/4K are native tiers. */
export const SECURE_SKILL_IMAGE25_PIXELS = [
  ["1:1", "1024x1024"], ["2:1", "1280x640"], ["3:1", "1440x480"], ["16:9", "1280x720"],
  ["3:2", "1536x1024"], ["4:3", "1024x768"], ["5:4", "1040x832"], ["4:5", "832x1040"],
  ["3:4", "768x1024"], ["2:3", "1024x1536"], ["9:16", "720x1280"], ["1:2", "640x1280"],
  ["1:3", "480x1440"], ["21:9", "1344x576"],
] as const;
export function isSecureSkillGptImage(config: Readonly<Record<string, unknown>>, model: string): boolean {
  if (config.manualProtocol === true || config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage))) return false;
  const groupId = String(config.accountKeyGroupId);
  if (groupId === "76" && Array.isArray(config.scannedModelIds) && !config.scannedModelIds.includes(model)) return false;
  const image26Group = config.accountKeyGroupId == null ? (config.accountKeyGroup ?? config.modelGroup) === IMAGE26_GROUP
    : IMAGE26_KEY_GROUPS.has(groupId) && (groupId === "44" || groupId === "76" ||
      Array.isArray(config.scannedModelIds) && config.scannedModelIds.includes(model));
  if (!MODELS.has(model) && !(IMAGE26_MODELS.has(model) && image26Group)) return false;
  const selected = Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels.find(row => row && typeof row === "object" && row.id === model) : undefined;
  if (selected?.metadata?.source === "manual" || selected?.metadata?.source === "paid-test" || selected?.metadata?.protocolEvidence === "paid-test") return false;
  try { const url = new URL(String(config.baseUrl ?? "")); return url.origin === "https://token.secure-skill.com" &&
    !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname); } catch { return false; }
}
function highOnly25Group(config: Readonly<Record<string, unknown>>): boolean {
  const stableId = config.accountKeyGroupId;
  return stableId !== undefined && stableId !== null && String(stableId) !== ""
    ? String(stableId) === "62" : String(config.accountKeyGroup ?? config.modelGroup ?? "") === "gpt-image-2.5特价";
}
/** Stable group65 has its own AZ/full-parameter announcement, not the ordinary group's background restriction. */
export function isSecureSkillAzImage25Group(config: Readonly<Record<string, unknown>>): boolean {
  const stableId = config.accountKeyGroupId;
  return stableId !== undefined && stableId !== null && String(stableId) !== ""
    ? String(stableId) === "65" : String(config.accountKeyGroup ?? config.modelGroup ?? "") === "gpt-image-2.5-4.3x";
}
function preference(params: Readonly<Record<string, unknown>>, keys: string[]): unknown {
  return keys.map(key => params[key]).find(value => value !== undefined && value !== "" && value !== "auto");
}
export function secureSkillImageParameters(model: string, parameters: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  const result = { ...parameters };
  const tier = preference(parameters, ["image_size", "imageSize", "size_tier", "resolution"]);
  const ratio = preference(parameters, ["aspect_ratio", "aspectRatio", "ratio"]);
  if (tier !== undefined) result[model === "gpt-image-2" ? "image_size" : "resolution"] = tier;
  if (ratio !== undefined) result.aspect_ratio = ratio;
  if (IMAGE26_MODELS.has(model)) {
    delete result.image_size;
    if (result.aspect_ratio === "auto") delete result.aspect_ratio;
    return result;
  }
  if (model === "gpt-image-2") {
    delete result.quality;
    if (result.aspect_ratio === "auto") delete result.aspect_ratio;
  } else {
    // Preserve legacy 1K shortcuts, and retain all explicitly selected pixels.
    // The current document accepts custom WxH for both 2.5 and 2.6 stills.
    const oldSize = SECURE_SKILL_IMAGE25_PIXELS.find(row => row[1] === parameters.size);
    if (oldSize) {
      result.resolution ??= "1K";
      result.aspect_ratio ??= oldSize[0];
    }
    delete result.image_size;
  }
  return result;
}
export function secureSkillImageParameterIssues(config: Readonly<Record<string, unknown>>, model: string,
  parameters: Readonly<Record<string, unknown>> = {}): ValidationIssue[] {
  if (!isSecureSkillGptImage(config, model)) return [];
  const issues: ValidationIssue[] = [], params = secureSkillImageParameters(model, parameters);
  const fail = (key: string, message: string) => issues.push({ path: `parameters.${key}`, code: "invalid_parameter", message });
  for (const aliases of [["image_size", "imageSize", "size_tier", "resolution"], ["aspect_ratio", "aspectRatio", "ratio"]]) {
    const selected = aliases.map(key => parameters[key]).filter(value => value !== undefined && value !== "" && value !== "auto");
    if (new Set(selected).size > 1) fail(aliases[0]!, "Secure Skill 已保存的参数别名冲突；原值保留，请明确一个值。");
  }
  if (IMAGE26_MODELS.has(model)) {
    if (params.resolution !== undefined && params.resolution !== "auto" && !TIERS.includes(String(params.resolution)))
      fail("resolution", "Secure Skill 分辨率档位为 1K / 2K / 4K。");
    if (params.aspect_ratio !== undefined && params.aspect_ratio !== "auto" && !SECURE_SKILL_IMAGE25_PIXELS.some(row => row[0] === params.aspect_ratio))
      fail("aspect_ratio", "请选择当前 Secure Skill GPT Image 2.6 公布的比例，或 auto。");
    if (params.quality !== undefined && params.quality !== "auto" && !QUALITY.includes(String(params.quality)))
      fail("quality", "Secure Skill GPT Image 2.6 quality 为 low / medium / high / xhigh / max 或 auto。");
    if (params.background !== undefined && !["", "auto", "opaque", "transparent"].includes(String(params.background)))
      fail("background", "Secure Skill background 为 opaque / transparent 或 auto。");
    if (params.output_format !== undefined && !["png", "webp", "jpeg", "svg", "gif"].includes(String(params.output_format)))
      fail("output_format", "Secure Skill GPT Image 2.6 输出格式为 png / webp / jpeg / svg / gif。");
    if (params.complexity !== undefined && !["low", "medium", "high"].includes(String(params.complexity)))
      fail("complexity", "Secure Skill complexity 为 low / medium / high。");
    for (const key of ["frame_count", "frame_duration_ms"]) if (params[key] !== undefined) {
      if (params.output_format !== "gif") fail(key, "动图帧参数只适用于 output_format=gif。");
      else if (!Number.isSafeInteger(params[key]) || (key === "frame_count" ? Number(params[key]) < 2 || Number(params[key]) > 16
        : Number(params[key]) < 20 || Number(params[key]) > 2000))
        fail(key, key === "frame_count" ? "GIF 帧数为 2–16。" : "GIF 每帧时长为 20–2000 毫秒。");
    }
    if (params.output_format === "gif") for (const key of ["stream", "partial_images", "output_compression", "prompt_rewriter"])
      if (params[key] !== undefined) fail(key, "Secure Skill GIF 不接受此字段；原值保留，请修改后提交。");
    issues.push(...secureSkillExplicitPixelIssues(params, params.output_format === "gif"));
    return issues;
  }
  const image25 = model !== "gpt-image-2", tierKey = image25 ? "resolution" : "image_size";
  if (params[tierKey] !== undefined && params[tierKey] !== "auto" && !TIERS.includes(String(params[tierKey]))) fail(tierKey, `Secure Skill ${tierKey} 为 1K / 2K / 4K。`);
  if (params.aspect_ratio !== undefined && params.aspect_ratio !== "auto" && !(typeof params.aspect_ratio === "string" && /^[1-9]\d*:[1-9]\d*$/u.test(params.aspect_ratio)))
    fail("aspect_ratio", "Secure Skill aspect_ratio 须为正整数 WIDTH:HEIGHT；原值保留，请修改。");
  const size = parameters.size;
  if (size !== undefined && size !== "" && size !== "auto") {
    const parts = typeof size === "string" ? /^([1-9]\d*)x([1-9]\d*)$/u.exec(size) : null;
    if (!parts || !parts.slice(1).every(value => Number.isSafeInteger(Number(value)))) fail("size", "Secure Skill size 须为正整数 WIDTHxHEIGHT。");
    else {
      const width = Number(parts[1]), height = Number(parts[2]);
      if (Math.min(width, height) < 256 || Math.max(width, height) > 3840 || width % 16 || height % 16)
        fail("size", "Secure Skill 静图宽高须为 16 的倍数，最短边至少 256、最长边至多 3840；无额外总像素或 3:1 本地限制。");
    }
  }
  if (image25 && params.aspect_ratio !== undefined && params.aspect_ratio !== "auto" &&
      !SECURE_SKILL_IMAGE25_PIXELS.some(row => row[0] === params.aspect_ratio))
    fail("aspect_ratio", "请选择当前 Secure Skill GPT Image 2.5 公布的比例，或 auto。");
  if (image25 && params.quality !== undefined && params.quality !== "auto" && !QUALITY.includes(String(params.quality)))
    fail("quality", "Secure Skill GPT Image 2.5 quality 为 low / medium / high / xhigh / max。");
  if (image25 && highOnly25Group(config) && ["xhigh", "max"].includes(String(params.quality)))
    fail("quality", "Secure Skill 分组 62 gpt-image-2.5特价明确最高 high；原质量值保留，请修改。");
  if (params.background !== undefined && !["", "auto", "opaque", "transparent"].includes(String(params.background))) fail("background", "Secure Skill background 为 opaque / transparent 或 auto。");
  if (image25 && !isSecureSkillAzImage25Group(config) && params.background === "transparent") fail("background", "Secure Skill GPT Image 2.5 文档明确忽略 background，不提供透明底；当前生成尚未提交。");
  return issues;
}

function secureSkillExplicitPixelIssues(parameters: Readonly<Record<string, unknown>>, gif: boolean): ValidationIssue[] {
  const size = parameters.size;
  if (size === undefined || size === "" || size === "auto") return [];
  const parts = typeof size === "string" ? /^([1-9]\d*)x([1-9]\d*)$/iu.exec(size) : null;
  const width = Number(parts?.[1]), height = Number(parts?.[2]);
  const invalid = !parts || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width % 16 || height % 16 ||
    Math.min(width, height) < 256 || Math.max(width, height) > 3840 ||
    gif && (Math.max(width, height) / Math.min(width, height) > 3 || width * height < 655360 || width * height > 8294400);
  return invalid ? [{ path: "parameters.size", code: "invalid_parameter", message: gif
    ? "Secure Skill GIF 单帧须16对齐、256–3840像素、比例≤3:1、655360–8294400像素；组合总预算由供应商校验。"
    : "Secure Skill 静图宽高须16对齐、最短256、最长3840；原值保留，不自动取整。" }] : [];
}
export function applySecureSkillImageCapabilities(connection: { provider: string; config: Readonly<Record<string, unknown>> }, model: ModelDescriptor): ModelDescriptor {
  if (connection.provider === "openai" && isSecureGrokImage(connection.config, model.id) &&
      !["manual", "paid-test"].includes(String(model.metadata?.source)) && model.metadata?.protocolEvidence !== "paid-test") return secureGrokImageModel(model);
  if (!["openai", "rest"].includes(connection.provider) || !isSecureSkillGptImage(connection.config, model.id) ||
    !model.operations.includes("image.generate") || model.metadata?.source === "manual" || model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test") return model;
  if (IMAGE26_MODELS.has(model.id)) {
    const parameters: ModelParameterDescriptor[] = [
      { key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", default: "auto", allowCustomValue: true, min: 256, max: 3840, step: 16,
        options: [{ value: "auto", label: "使用独立档位与比例" }, ...SECURE_SKILL_IMAGE25_PIXELS.map(row => ({ value: row[1], label: `1K · ${row[0]} · ${row[1].replace("x", " × ")}` }))],
        description: "静图明确宽高须16对齐、最短256、最长3840；无额外总像素限制。GIF 的 size 为每帧尺寸；帧数和张数的组合总预算数值未公布，由供应商校验。" },
      { key: "resolution", label: "分辨率档位", control: "select", valueType: "string", default: "auto",
        options: ["auto", ...TIERS].map(value => ({ label: value, value })), description: "供应商原生1K、2K、4K档位；已传明确 size 时以像素为准。" },
      { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "auto",
        options: ["auto", ...SECURE_SKILL_IMAGE25_PIXELS.map(row => row[0])].map(value => ({ value, label: value })) },
      { key: "quality", label: "质量", control: "select", valueType: "string", default: "max",
        options: ["auto", ...QUALITY].map(value => ({ label: value, value })), description: "供应商2.6文档明确五档质量，最高max；auto不指定质量。" },
      { key: "output_format", label: "输出格式", control: "select", valueType: "string",
        options: ["png", "webp", "jpeg", "svg", "gif"].map(value => ({ value, label: value })) },
      { key: "complexity", label: "构图规划强度", control: "select", valueType: "string",
        options: ["low", "medium", "high"].map(value => ({ value, label: value })), description: "供应商默认high，独立于quality。" },
      { key: "frame_count", label: "GIF 帧数", control: "number", valueType: "integer", min: 2, max: 16, step: 1,
        description: "仅用于GIF，未指定默认9；帧数、尺寸、张数共用总像素预算。" },
      { key: "frame_duration_ms", label: "GIF 每帧毫秒数", control: "number", valueType: "integer", min: 20, max: 2000, step: 1,
        description: "仅用于GIF，未指定默认200毫秒。" },
    ];
    return { ...model, parameters: [...parameters, ...(model.parameters ?? []).filter(p => !parameters.some(current => current.key === p.key))],
      limits: { ...model.limits, maxInputImages: 16 }, metadata: { ...model.metadata, secureSkillImageProtocol: 2,
        imageNativeParameterContract: true, imageNativeResolutionParameter: "resolution", imageNativeResolutionOptions: true,
        imageNativeQualityOptions: true, imageSupportedResolutions: TIERS, imageTierSource: "supplier-documentation",
        imageSizeOptionsCompleteEnum: false, imageQualityOptionsCompleteEnum: true, imageOpenSizePreferences: true,
        imageContractGroupId: String(connection.config.accountKeyGroupId ?? "44"), imageApplicationQualityDefault: "max",
        imageContractCheckedAt: "2026-11-11", documentationUrl: DOCS, imageContractSource: DOCS } };
  }
  const image25 = model.id !== "gpt-image-2", highOnly = image25 && highOnly25Group(connection.config);
  const az25 = image25 && isSecureSkillAzImage25Group(connection.config);
  const detailText = [model.metadata?.supplierGroupDescription, model.metadata?.supplierChannelDescription, model.metadata?.supplierGroupResolutionLabel].filter(value => typeof value === "string").join("\n");
  const detail = parseSupplierGroupDetails({ description: detailText }, "key-groups");
  const tiers = image25 ? TIERS : detail?.supportedResolutions?.length ? detail.supportedResolutions : TIERS;
  const options = image25 ? SECURE_SKILL_IMAGE25_PIXELS.map(row => ({ value: row[1], label: `1K · ${row[0]} · ${row[1].replace("x", " × ")}` })) :
    SECURE_SKILL_IMAGE_PIXELS.flatMap(row => TIERS.flatMap((tier, index) => !tiers.includes(tier) ? [] : [{ value: row[index + 1]!, label: `${tier} · ${row[0]} · ${row[index + 1]!.replace("x", " × ")}` }]));
  const parameters: ModelParameterDescriptor[] = [
    ...(!image25 ? [{ key: "size", label: "输出尺寸（size）", control: "dimensions" as const, valueType: "string" as const, default: "auto",
      options: [{ value: "auto", label: "按独立档位与比例（未指定时供应商默认）" }, ...options], allowCustomValue: true, min: 256, max: 3840, step: 16,
      description: "明确 size 按原值发送；auto 省略 size，使用独立 image_size 与 aspect_ratio。两字段均未指定时供应商默认 2K·1:1（2048×2048）。官方十三比例×三档像素表；表外自定义宽高按原值发送。最短256、最长3840、16倍数，无额外总像素/3:1限制。" }] : []),
    ...(image25 ? [{ key: "size", label: "输出尺寸", control: "dimensions" as const, valueType: "string" as const, default: "auto", allowCustomValue: true, min: 256, max: 3840, step: 16,
      options: [{ value: "auto", label: "使用独立 resolution 与 aspect_ratio" }, ...options],
      description: "当前2.5支持明确宽高，16倍数、最短256、最长3840，无额外总像素或3:1限制；auto使用resolution与aspect_ratio，2K/4K逐比例像素未公布。" }] : []),
    { key: image25 ? "resolution" : "image_size", label: `分辨率档位（${image25 ? "resolution" : "image_size"}）`, control: "select", valueType: "string", default: tiers.at(-1) ?? "auto", options: [{ value: "auto", label: "供应商默认" }, ...tiers.map(value => ({ value, label: value }))] },
    { key: "aspect_ratio", label: "画面比例（aspect_ratio）", control: "select", valueType: "string", default: "auto", allowCustomValue: !image25,
      options: [{ value: "auto", label: "自动" }, ...(image25 ? SECURE_SKILL_IMAGE25_PIXELS : SECURE_SKILL_IMAGE_PIXELS).map(row => ({ value: row[0], label: row[0] }))] },
    ...(image25 ? [{ key: "quality", label: "质量（quality）", control: "select" as const, valueType: "string" as const, default: highOnly ? "high" : "max", options: (highOnly ? QUALITY.slice(0, 3) : QUALITY).map(value => ({ value, label: value })), description: highOnly ? "当前稳定分组62公告明确最高high；1K/2K/4K同价。" : "官方五档质量；max 是用户最高质量偏好的初选，供应商缺省 high。" }] : []),
    ...(az25 ? [{ key: "background", label: "背景（background）", control: "select" as const, valueType: "string" as const, default: "auto", options: ["auto", "opaque", "transparent"].map(value => ({ value, label: value })),
      description: "AZ 分组65公告声明全参，使用已公布 background 字段发送原选择；此分组透明原图尚未实测，不能借普通分组的忽略行为或其他分组的付费结果。" }] : []),
    ...(model.parameters ?? []).filter(parameter => !["size", "size_tier", "resolution", "image_size", "aspect_ratio", "quality", ...(image25 ? ["background"] : [])].includes(parameter.key)),
  ];
  const metadata = { ...model.metadata };
  for (const key of ["imageOutputDimensions", "imageCustomDimensionRules", "imageResolutionProfiles", "imageSupportedSizes", "imageFixedResolution", "imageSizeContract", "imageSizeCompleteEnumSource"]) delete metadata[key];
  if (az25) delete metadata.imageTransparentBackground;
  return { ...model, parameters, limits: { ...model.limits, maxInputImages: 16 }, metadata: { ...metadata, secureSkillImageProtocol: 2, imageNativeParameterContract: true, imageNativeResolutionParameter: image25 ? "resolution" : "image_size",
    imageSupportedResolutions: tiers, imageResolutionTierParameter: image25 ? "resolution" : "image_size", imageNativeQualityOptions: true, documentationUrl: DOCS, imageOutputReferenceDimensions: options,
    imageSizeOptionsCompleteEnum: false, imageOpenSizePreferences: true,
    ...(image25 ? { imageContractCheckedAt: "2026-11-11", imageContractSource: DOCS } : {}),
    ...(image25 ? { imageQualityOptionsCompleteEnum: true, imageQualityCompleteEnumSource: highOnly ? `${DOCS}#announcement-68-group-62` : `${DOCS}#gpt-image`,
      ...(!az25 ? { imageTransparentBackground: false } : { secureSkillAzImageGroupId: "65", secureSkillImageGroupAnnouncementId: "70",
        imageBackgroundSupportSource: "official-group65-full-parameter-announcement-and-common-protocol-field", imageTransparentBackgroundVerified: false }) } : {}),
  } };
}
