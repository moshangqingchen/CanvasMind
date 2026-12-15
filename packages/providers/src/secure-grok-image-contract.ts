import type { ModelDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";

export const SECURE_GROK_IMAGE = "grok-imagine-image-2.0";
const ratios = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "square", "landscape", "portrait"];
const sizes = ["1024x1024", "2048x2048", "1792x1024", "1024x1792", "1536x1024", "1024x1536"];
const declarations = {
  resolution: ["1k", "2k"], aspect_ratio: ratios, size: sizes, quality: ["low", "medium", "auto"], response_format: ["url", "b64_json"],
};

export function isSecureGrokImage(config: Readonly<Record<string, unknown>>, model: string): boolean {
  if (model !== SECURE_GROK_IMAGE || config.manualProtocol === true || config.supplierArchived === true ||
      ["agent", "disabled"].includes(String(config.usage)) || ["empty", "unauthorized", "failed"].includes(String(config.modelScanStatus)) ||
      (config.accountKeyGroupId != null ? String(config.accountKeyGroupId) !== "69" : (config.accountKeyGroup ?? config.modelGroup) !== "grok图片") ||
      !Array.isArray(config.scannedModelIds) || !config.scannedModelIds.includes(model)) return false;
  const selected = Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels.find(row => row?.id === model) : undefined;
  if (["manual", "paid-test"].includes(String(selected?.metadata?.source)) || selected?.metadata?.protocolEvidence === "paid-test") return false;
  try {
    const url = new URL(String(config.baseUrl));
    return url.origin === "https://token.secure-skill.com" && !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname);
  } catch { return false; }
}

export function secureGrokImageModel(model: ModelDescriptor): ModelDescriptor {
  const labels = { resolution: "分辨率", aspect_ratio: "比例", size: "固定像素", quality: "质量", response_format: "返回方式" };
  const parameters: NonNullable<ModelDescriptor["parameters"]> = (Object.keys(declarations) as (keyof typeof declarations)[]).map(key => ({
    key, label: labels[key], control: "select", valueType: "string",
    options: declarations[key].map(value => ({ label: key === "resolution" ? value.toUpperCase() : value, value })),
  }));
  return { ...model, operations: ["image.generate", "image.edit"], inputKinds: ["text", "image", "image[]"], outputKinds: ["image"],
    limits: { ...model.limits, maxInputImages: 5 }, parameters: [...parameters, { key: "n", label: "张数", control: "number", valueType: "integer", min: 1, step: 1, default: 1 }],
    metadata: { ...model.metadata, canvasRunnable: true, catalogCapability: "image", protocol: "openai-images", operationsSource: "declared",
      inputKindsSource: "declared", outputKindsSource: "declared", imageNativeParameterContract: true, imageNativeResolutionOptions: true,
      imageSupportedResolutions: ["1K", "2K"], imageUnsupportedResolutions: ["4K"], imageNativeResolutionParameter: "resolution",
      imageResolutionTierParameter: "resolution", imageNativeQualityOptions: true, imageQualityOptionsCompleteEnum: true,
      documentationUrl: "https://token.secure-skill.com/docs", imageContractCheckedAt: "2026-11-18" } };
}

export function secureGrokImageIssues(request: NormalizedRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [], parameters = request.parameters ?? {};
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  for (const [key, value] of Object.entries(parameters)) {
    if (value === undefined || value === "" || value === "auto" && key !== "quality") continue;
    if (key === "n") {
      if (!Number.isSafeInteger(value) || Number(value) < 1) add("parameters.n", "张数须为正整数。");
      continue;
    }
    const values = Object.hasOwn(declarations, key) ? declarations[key as keyof typeof declarations] : undefined;
    if (!values || !values.includes(key === "resolution" ? String(value).toLowerCase() : String(value))) add(`parameters.${key}`, "当前 Grok 图片协议没有该字段或取值。");
  }
  const inputs = request.assets ?? [];
  if (request.operation === "image.edit" && !inputs.length || request.operation === "image.generate" && inputs.length || inputs.length > 5)
    add("assets", "文生图不接参考图，编辑需要一至五张参考图。");
  for (const asset of inputs) {
    if (asset.kind !== "image" || asset.role && asset.role !== "reference" || !["image/jpeg", "image/png", "image/webp"].includes(asset.mimeType))
      add("assets", "参考图须为原始 JPEG、PNG 或 WebP。");
    if (!asset.data?.byteLength && !asset.url?.startsWith("https://")) add("assets", "参考图需要原文件或可直接读取的 HTTPS 地址。");
  }
  return issues;
}
