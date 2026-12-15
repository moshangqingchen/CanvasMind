import type { ModelDescriptor, ModelParameterDescriptor, ModelParameterOption } from "./contracts.js";

const VERSION = "2026-10-11";
const labels: Readonly<Record<string, string>> = { auto: "自动", low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高" };
const fullQualityValues = ["auto", "low", "medium", "high", "xhigh", "max"] as const;
const standardQualityValues = ["auto", "low", "medium", "high"] as const;
export const CHENTU_FORWARDED_QUALITY_DESCRIPTION = "辰途会把 quality 原样转发给 GPT Image 2；实际是否生效以目标模型为准。";

export function isChentuFullParameterImage26(id: string, group?: string): boolean {
  return (group === "image2.5全参" || group === "新渠道image2.5全参") &&
    (id === "gpt-image-2.6-sunburst" || id === "gpt-image-2.6-flare");
}

/** Application choices for the two Chentu full-parameter routes, not a supplier enumeration. */
export function chentuFullParameterImage26Quality(id: string, group?: string): ModelParameterDescriptor | undefined {
  if (!isChentuFullParameterImage26(id, group)) return undefined;
  return { key: "quality", label: "质量", control: "select", valueType: "string", default: "max",
    options: fullQualityValues.map(value => ({ value, label: `${labels[value]}（${value}）` })),
    operations: ["image.generate", "image.edit"],
    description: "应用预设，默认最高（max）。使用当前全参线路的 quality 字段提交，实际画质以供应商返回为准。" };
}

/** Values requested by the user, independently of supplier examples and paid evidence. */
export function userImageQualityValues(modelId: string): readonly string[] {
  if (["AZ-gpt-image-2.5-flare", "AZ-gpt-image-2.5-sunburst"].includes(modelId)) return fullQualityValues;
  if (/^gpt-image-2\.5(?:[-@/]|$)/iu.test(modelId)) return fullQualityValues;
  if (/^gpt-image-2(?:\.0)?(?:[-@/]|$)/iu.test(modelId)) return standardQualityValues;
  return [];
}

export function userImageQualityOptions(modelId: string): ModelParameterOption[] {
  return userImageQualityValues(modelId).map(value => ({ value, label: `${labels[value]}（${value}）` }));
}

/** The adapter has already bound these records to its exact supplier and group. */
function image26QualityValues(model: ModelDescriptor, quality?: ModelParameterDescriptor): readonly string[] | undefined {
  if (!/^gpt-image-2\.6(?:-(?:flare|sunburst)(?:-adobe)?)?$/u.test(model.id)) return;
  const metadata = model.metadata ?? {};
  if (metadata.canvasRunnable === false || metadata.imageQualityParameterUnsupported === true ||
      metadata.qualitySupport === "provider-decided" || metadata.imageQualityEnumPublished === true ||
      Array.isArray(metadata.imageUnsupportedParameters) && metadata.imageUnsupportedParameters.includes("quality")) return;
  // These two contracts already send quality and validate the standard values.
  if (metadata.jijiuImageContract === true ||
      metadata.imageMenuContract === "chentu-image26-open-request" && model.id === "gpt-image-2.6") {
    return !quality || quality.allowCustomValue || quality.description === CHENTU_FORWARDED_QUALITY_DESCRIPTION ? standardQualityValues : undefined;
  }
  if (quality?.allowCustomValue !== true) return;
  if (metadata.genimageNativeSizeOpen === true && metadata.imageQualitySource === "supplier-model-card") return standardQualityValues;
  if (metadata.cOpenImageContract === 1 || metadata.langframeCatalog === true && metadata.imageQualitySource === "open-api-string" ||
      metadata.protocol === "frimodel-images" || metadata.imageQualitySource === "exact-model-open-field" ||
      metadata.imageContractGroupId === "5" && metadata.documentationUrl === "https://api.mikoto.vip/image-api-guide.html") return fullQualityValues;
}

function hasFixedQuality(model: ModelDescriptor, parameter?: ModelParameterDescriptor): boolean {
  const metadata = model.metadata ?? {};
  if (metadata.fixedQuality !== undefined || /-(?:low|medium|high|xhigh|max)(?:@s\d+c\d+)?$/iu.test(model.id) ||
      metadata.imageQualitySource === "key-group" || metadata.imageQualityOptionsCompleteEnum === true) return true;
  const description = String(parameter?.description ?? "");
  return /(?:固定|仅支持|仅接受|仅开放|只能使用|仅能使用|必须使用|只允许).{0,24}(?:low|medium|high|xhigh|max)|(?:low|medium|high|xhigh|max).{0,16}(?:固定|唯一)/iu.test(description) ||
    metadata.imageQualitySource === "official-key-group" && parameter?.options?.length === 1;
}

/** Project user controls without marking them as supplier capability or proof. */
export function applyUserImageQualityPresets(model: ModelDescriptor, chentuGroup?: string): ModelDescriptor {
  const chentu = chentuFullParameterImage26Quality(model.id, chentuGroup);
  const quality = model.parameters?.find(parameter => parameter.key === "quality");
  const image26Values = image26QualityValues(model, quality);
  const presets = chentu?.options ?? (image26Values
    ? image26Values.map(value => ({ value, label: `${labels[value]}（${value}）` })) : userImageQualityOptions(model.id));
  if (!presets.length || !model.operations?.some(operation => operation.startsWith("image."))) return model;
  if (model.metadata?.source === "manual" || model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test") return model;
  if (hasFixedQuality(model, quality)) return model;
  if (chentu && (model.metadata?.imageQualityParameterUnsupported === true ||
      quality?.options?.length && quality.description !== chentu.description &&
      quality.description !== CHENTU_FORWARDED_QUALITY_DESCRIPTION)) return model;
  if (quality?.options?.some(option => /^(?:[124]k|web|\d+p)$/iu.test(String(option.value)))) return model;
  if (!quality && !(chentu || model.metadata?.protocol === "openai-images" || model.metadata?.imageOpenSizePreferences === true ||
      model.metadata?.pdogImageProtocol === 1 || model.metadata?.cOpenImageContract === 1)) return model;
  if (!quality && (model.metadata?.imageQualitySource === "key-group" || model.metadata?.imageQualityParameterUnsupported === true)) return model;
  const denied = new Set([
    ...(Array.isArray(model.metadata?.imageUnsupportedQualities) ? model.metadata.imageUnsupportedQualities : []),
    ...(Array.isArray(model.metadata?.imageRejectedQualities) ? model.metadata.imageRejectedQualities : []),
  ].map(String));
  const allowed = presets.filter(option => !denied.has(String(option.value)));
  if (!allowed.length) return model;
  const source = model.metadata?.imageUserQualityPresets === VERSION
    ? model.metadata.imageUserQualitySourceParameter : quality;
  // Image 2.0's requested highest is high even when an old generic schema had
  // extra values. Saved selections remain untouched; this is the menu default.
  const options = [...allowed, ...(quality?.options ?? []).filter(option =>
    !["auto", "low", "medium", "high", "xhigh", "max"].includes(String(option.value)) && !denied.has(String(option.value)))];
  const next: ModelParameterDescriptor = { ...quality, key: "quality", label: "质量", control: "select", valueType: "string",
    default: allowed.at(-1)!.value, options, ...(quality?.allowCustomValue === true ? { allowCustomValue: true } : {}),
    description: chentu?.description ?? (image26Values
      ? `应用质量预设，最高可选 ${allowed.at(-1)!.value}。使用当前线路的 quality 字段提交，实际画质以供应商返回为准。`
      : "按用户要求提供质量选项；Image 2.5 最高使用 max，Image 2.0 最高使用 high。实际画质以供应商返回为准。"),
    operations: quality?.operations ?? (image26Values ? model.operations.filter(op => op === "image.generate" || op === "image.edit") : ["image.generate", "image.edit"]),
  };
  return { ...model, parameters: quality ? model.parameters!.map(parameter => parameter === quality ? next : parameter) : [...(model.parameters ?? []), next],
    metadata: { ...model.metadata, imageUserQualityPresets: VERSION, imageUserQualityPresetSource: "user-request",
      imageApplicationQualityDefault: next.default, ...(source ? { imageUserQualitySourceParameter: source } : {}) } };
}
