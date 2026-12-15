import type { ModelDescriptor, ModelParameterDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import { isRemainingVideoPublicHttpsUrl } from "./remaining-video-contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";

const models = {
  "topaz-upscale-precision": ["Standard V2", "High Fidelity V2", "High Fidelity V3", "Low Resolution V2", "CGI", "Text Refine", "Faces"],
  "topaz-upscale-generative": ["Wonder 3", "Wonder", "Wonder 2", "Wonder 3.5", "Recover 3", "Standard MAX", "Redefine", "Recovery", "Recovery V2"],
  "topaz-sharpen": ["Standard", "Strong", "Lens Blur V2", "Motion Blur", "Natural", "Refocus", "Wildlife", "Portrait", "Auto Sharpen", "Super Focus V2", "Super Focus V3"],
  "topaz-denoise": ["Normal", "Strong", "Extreme", "Denoise Max"],
  "topaz-video-upscale": ["Proteus", "Artemis HQ", "Artemis MQ", "Artemis LQ", "Gaia HQ", "Gaia CG", "Nyx", "Nyx Fast", "Nyx XL", "Nyx HF"],
} as const;
type TopazId = keyof typeof models;
export const isCangyuanTopazId = (id: unknown): id is TopazId => typeof id === "string" && Object.hasOwn(models, id);
const videoId = "topaz-video-upscale";
/** Official display rows identify the chargeable MP block or source-video second.
 * A bare model_price or expression is insufficient to quote post-processing. */
export function cangyuanTopazTariff(id: unknown, display: unknown, options: {
  origin?: string | undefined; groups: unknown; group: string; ratio: unknown; checkedAt?: string | undefined;
}) {
  if (!isCangyuanTopazId(id) || !/^https:\/\/(?:ai|direct-api)\.cangyuansuanli\.cn(?:\/v1)?\/?$/u.test(options.origin ?? "") ||
      !Array.isArray(options.groups) || !options.groups.includes(options.group) ||
      ![id === videoId ? "VIDEO" : "IMAGE", "全模型-无claude/gpt"].includes(options.group) ||
      typeof options.ratio !== "number" || !Number.isFinite(options.ratio) || options.ratio < 0 ||
      !Array.isArray(display) || !display.length) return undefined;
  const rates: { label: string; text: string; amount: number }[] = [];
  for (const row of display) {
    if (typeof row?.label !== "string" || !row.label.trim() || typeof row.text !== "string") return undefined;
    const match = /^(起步\s*)?([0-9]+(?:\.[0-9]+)?)\s*元(\/秒)?$/u.exec(row.text.trim());
    if (!match || Boolean(match[3]) !== (id === videoId)) return undefined;
    const amount = Number((Number(match[2]) * options.ratio).toPrecision(12));
    if (!Number.isFinite(amount)) return undefined;
    rates.push({ label: row.label, text: (match[1] ?? "") + "¥" + amount + (match[3] ?? ""), amount });
  }
  const precision = id === "topaz-upscale-precision" && rates.length === 1 && rates[0]!.label === "每已开始的 24MP 成图" && !rates[0]!.text.startsWith("起步");
  const minimum = Math.min(...rates.map(row => row.amount));
  const priceLabel = precision ? `¥${minimum}/每 24MP 成图` : `¥${minimum}${id === videoId ? "/秒" : ""}起`;
  return { priceLabel, metadata: {
    topazTariffLabel: priceLabel, topazTariffDetails: rates.map(row => row.label + " " + row.text).join(" · "),
    topazTariffSource: new URL("/api/pricing", options.origin).href, topazTariffGroup: options.group,
    priceCheckedAt: options.checkedAt, priceSourceUrl: new URL("/api/pricing", options.origin).href, topazTariffCheckedAt: options.checkedAt, ...(precision ? { topazPricePer24OutputMp: rates[0]!.amount } : {}),
  } };
}

function select(key: string, label: string, choices: readonly string[]): ModelParameterDescriptor {
  return { key, label, control: "select", valueType: "string", default: choices[0]!, options: choices.map(value => ({ label: value, value })) };
}
function controls(id: TopazId): ModelParameterDescriptor[] {
  const parameters = [select("topaz_model", "处理算法", models[id])];
  if (id === videoId || id === "topaz-upscale-generative") parameters.push(select("upscale_factor", "放大倍数", id === videoId ? ["2", "1", "3", "4"] : ["2", "4"]));
  if (id === videoId) parameters.push(select("target_fps", "输出帧率", ["source", "24", "25", "30", "48", "50", "60"]));
  if (id === "topaz-upscale-precision") parameters.push(
    { key: "upscale_factor", label: "放大倍数", control: "number", valueType: "number", default: 2, min: 1, max: 4 },
    select("output_format", "输出格式", ["jpeg", "png"]),
    { key: "face_enhancement", label: "增强人脸", control: "toggle", valueType: "boolean", default: true },
  );
  if (id !== videoId) {
    const mp = (key: string, label: string): ModelParameterDescriptor => ({ key, label, control: "number", valueType: "number",
      ...(id === "topaz-upscale-precision" ? { min: 0.01, max: 512 } : {}), description: "留空时按原图像素和所选倍数计算。" });
    parameters.push(mp("source_megapixels", "原图百万像素"));
    if (id.startsWith("topaz-upscale-")) parameters.push(mp("output_megapixels", "成图百万像素"));
  }
  return parameters;
}

export function cangyuanTopazModel(current: ModelDescriptor & { id: TopazId }): ModelDescriptor {
  const video = current.id === videoId;
  const { pricing: _price, metadata, ...base } = current;
  const kept: Record<string, unknown> = {};
  for (const key of ["modelGroup", "marketplaceGroup", "catalogGroup", "supplierGroupId", "source", "sourceUrl", "catalogSourceUrl", "rawModelId",
    "topazTariffLabel", "topazTariffDetails", "priceCheckedAt", "priceSourceUrl", "topazTariffSource", "topazTariffGroup", "topazTariffCheckedAt", "topazPricePer24OutputMp"]) {
    if (metadata?.[key] !== undefined) kept[key] = metadata[key];
  }
  return { ...base, operations: [video ? "video.generate" : "image.edit"], inputKinds: [video ? "video" : "image"], outputKinds: [video ? "video" : "image"],
    parameters: controls(current.id), limits: { maxInputImages: video ? 0 : 1, maxInputVideos: video ? 1 : 0, maxInputAudios: 0,
      ...(video ? { requiresInputVideo: true } : { requiresInputImage: true }) },
    metadata: { ...kept, ...(typeof kept.topazTariffLabel === "string" ? { priceLabel: kept.topazTariffLabel } : {}), supplier: "cangyuan", modality: video ? "video" : "image", catalogCapability: video ? "video" : "image",
      operationsSource: "declared", remoteMediaUrlsOnly: true, parameterSource: "supplier-documented-contract", protocolEvidence: "supplier-documentation",
      parametersSource: "supplier-documentation", parameterControlsUnavailable: false, supportsFirstLastFrames: false,
      topazPostProcessing: true, promptOptional: true, generationVerified: false, videoReferenceVideoLimit: video ? 1 : 0,
      documentationUrl: `https://direct-api.cangyuansuanli.cn/docs-static/getting-started/chapters/topaz/topaz-${video ? "video" : "image"}.md`,
      priceConditionsIncomplete: true, priceConditions: video ? "原片时长、成片清晰度" : current.id.startsWith("topaz-upscale-") ? "成图百万像素" : "原图百万像素" } };
}

function mpParameters(request: NormalizedRequest): Record<string, unknown> {
  const parameters = { ...request.parameters }, asset = request.assets?.[0];
  if (!asset || asset.kind !== "image" || !isCangyuanTopazId(request.model)) return parameters;
  const measured = asset.width && asset.height ? asset.width * asset.height / 1_000_000 : undefined;
  if (parameters.source_megapixels === undefined && measured) parameters.source_megapixels = measured;
  if (request.model.startsWith("topaz-upscale-") && parameters.output_megapixels === undefined && typeof parameters.source_megapixels === "number") {
    const factor = Number(parameters.upscale_factor ?? 2);
    parameters.output_megapixels = (measured ?? parameters.source_megapixels) * factor * factor;
  }
  return parameters;
}
export const withTopazParameters = (request: NormalizedRequest): NormalizedRequest => ({ ...request, parameters: mpParameters(request) });

function agreesWithPixels(input: number, actual: number): boolean {
  // The handbook rounds 2.0736 to 2.07 and 8.2944 to 8.3 in the same request.
  // Check at the user's stated precision and allow normal floating-point arithmetic.
  const [mantissa, exponent] = String(input).toLowerCase().split("e");
  const digits = (mantissa?.split(".")[1]?.length ?? 0) - Number(exponent ?? 0);
  return Math.abs(input - actual) <= 0.5 * 10 ** -digits + Number.EPSILON * Math.max(input, actual) * 4;
}

export function cangyuanTopazIssues(request: NormalizedRequest): ValidationIssue[] {
  const id = request.model; if (!isCangyuanTopazId(id)) return [];
  const issues: ValidationIssue[] = [], video = id === videoId;
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  const assets = request.assets ?? [], asset = assets[0], kind = video ? "video" : "image";
  if (request.operation !== (video ? "video.generate" : "image.edit")) add("operation", "请选择对应的单素材后处理操作。");
  if (request.prompt.trim()) add("prompt", "此后处理型号只接收源素材，请清空提示词。");
  if (assets.length !== 1 || asset?.kind !== kind || asset.role && asset.role !== "reference") add("assets", video ? "请连接一段原视频。" : "请连接一张原图。");
  if (asset && !asset.data && !isRemainingVideoPublicHttpsUrl(asset.url)) add("assets", "请提供原文件或可读取的公网 HTTPS 原文件地址。");
  const p = mpParameters(request), fields = controls(id);
  for (const [key, value] of Object.entries(p)) {
    if (value === undefined) continue;
    const field = fields.find(f => f.key === key);
    if (!field) { add(`parameters.${key}`, "此型号没有这个参数，请移除旧值。"); continue; }
    if (field.options && !field.options.some(o => o.value === value) ||
        field.valueType === "number" && (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || field.min !== undefined && value < field.min || field.max !== undefined && value > field.max) ||
        field.valueType === "boolean" && typeof value !== "boolean") add(`parameters.${key}`, `请核对${field.label}的类型与范围。`);
  }
  if (!video && typeof p.source_megapixels !== "number") add("parameters.source_megapixels", "缺少可读原图尺寸，请提供原图或填写原图百万像素。");
  if (id.startsWith("topaz-upscale-") && typeof p.output_megapixels !== "number") add("parameters.output_megapixels", "请核对原图尺寸、成图百万像素和放大倍数。");
  const measured = asset?.kind === "image" && asset.width && asset.height ? asset.width * asset.height / 1_000_000 : undefined;
  if (measured && typeof p.source_megapixels === "number" && !agreesWithPixels(p.source_megapixels, measured))
    add("parameters.source_megapixels", "填写的原图百万像素与所选原文件尺寸不一致。");
  const source = measured ?? p.source_megapixels;
  if (id.startsWith("topaz-upscale-") && typeof p.output_megapixels === "number" && typeof source === "number" &&
      !agreesWithPixels(p.output_megapixels, source * Number(p.upscale_factor ?? 2) ** 2))
    add("parameters.output_megapixels", "填写的成图百万像素与原图和放大倍数不一致。");
  return issues;
}

export function cangyuanTopazTransport(id: TopazId): RestModelConnectorOverride {
  const video = id === videoId, route = video ? "/v1/videos" : "/v1/images/generations", kind = video ? "video" : "image";
  const response = { taskIdPath: "$.id", taskIdFallbackPaths: ["$.task_id"], statusPath: "$.status", progressPath: "$.progress", errorPath: "$.error.message" };
  return { submit: { method: "POST", path: route, bodyMode: "json", idempotent: false, response,
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } },
      { target: video ? "/video_url" : "/image_url", source: { kind: "assets", assetKind: kind, select: "first" } },
      ...controls(id).map(p => ({ target: `/${p.key}`, source: { kind: "request" as const, path: `$.parameters.${p.key}` }, omitIfUndefined: true }))] },
    poll: { method: "GET", path: `${route}/{taskId}`, bodyMode: "none", response }, pollIntervalMs: 5000,
    statusMap: { queued: "queued", in_progress: "running", completed: "succeeded", failed: "failed" },
    output: video ? { kind: "video", path: "$.metadata.url", defaultMimeType: "video/mp4" } : { kind: "image", path: "$.data", urlPath: "url" } };
}
