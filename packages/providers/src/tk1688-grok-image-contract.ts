import type { ModelDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import type { RestConnectorConfig } from "./rest.js";
import { applyUserImageSizePresets, imageSizePresetMatchesRatio, IMAGE_SIZE_RATIOS } from "./image-size-presets.js";

export const TK1688_GROK_IMAGE_DOCS = "https://tk1688.com/docs/#doc-image";
export const TK1688_GROK_IMAGE_IDS = ["grok-imagine-image-2.0", "grok-imagine-image-quality", "grok-imagine-image-2.0@s229c825", "grok-imagine-image-quality@s229c825"] as const;
export const isTk1688GrokImageModel = (id: string | undefined): boolean => (TK1688_GROK_IMAGE_IDS as readonly string[]).includes(id ?? "");
type Connection = { provider: string; config: Readonly<Record<string, unknown>> };
/** Source/owner eligibility only. Callers must separately prove exact current-Key membership. */
export function isTk1688GrokImageConnection(connection: Connection, id: string | undefined): boolean {
  const c = connection.config;
  if (!isTk1688GrokImageModel(id) || !["openai", "rest"].includes(connection.provider) || c.manualProtocol === true || c.autoProtocol === false ||
      c.supplierArchived === true || ["agent", "disabled"].includes(String(c.usage)) ||
      Array.isArray(c.manualModels) && c.manualModels.some(row => !!row && typeof row === "object" && (row as Record<string, unknown>).id === id)) return false;
  try { const u = new URL(String(c.baseUrl ?? ""));return ["https://tk1688.com", "https://api.tk1688.com", "https://ai.tk1688.com"].includes(u.origin) &&
    !u.username && !u.password && !u.search && !u.hash && /^(?:\/v1)?\/?$/u.test(u.pathname); } catch { return false; }
}

/** The public Images contract explicitly accepts market model names as-is;
 * no quality, transparent, mask or codec capability is inferred for Grok. */
export function tk1688GrokImageModel(id: string, current?: ModelDescriptor): ModelDescriptor | undefined {
  if (!isTk1688GrokImageModel(id)) return;
  if (["manual", "paid-test"].includes(String(current?.metadata?.source)) || current?.metadata?.protocolEvidence === "paid-test") return current;
  const metadata = { ...current?.metadata };
  const denied = metadata.catalogMembershipVerified === false || metadata.catalogMembership === false ||
    /401|403|权限|拒绝|停用|未开通|未返回|下架|unauthor|forbidden|disabled|unavailable|not.?returned/iu.test(String(metadata.canvasUnavailableReason ?? ""));
  for (const key of ["tk1688ContractPending", "tk1688ContractGap", "autoInterfaceStatus", "parameterControlsUnavailable",
    "tk1688ImageSizeContract", "tk1688OmitN", "fixedOutputCount", "tk1688FixedSize", "imageSizeOptionsCompleteEnum"]) delete metadata[key];
  if (!denied) delete metadata.canvasUnavailableReason;
  return applyUserImageSizePresets({ ...current, id, name: current?.name ?? id, operations: ["image.generate", "image.edit"],
    inputKinds: ["text", "image", "image[]"], outputKinds: ["image", "image[]"], limits: { ...current?.limits, maxOutputImages: 128 }, parameters: [
      { key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", allowCustomValue: true, default: "auto",
        options: [{ label: "自动（省略 size）", value: "auto" }], description: "供应商通用 Images 接口使用 WIDTHxHEIGHT；未公布此商家的像素范围或步长。档位像素是用户应用预设。" },
      { key: "aspect_ratio", label: "画面比例偏好", control: "select", valueType: "string", default: "auto", allowCustomValue: true,
        options: [{ label: "自动", value: "auto" }, ...IMAGE_SIZE_RATIOS.map(value => ({ label: value, value }))], description: "应用比例通过独立 W/H 的 size 发送，不添加供应商未声明的比例字段。" },
      { key: "n", label: "生成张数", control: "number", valueType: "integer", min: 1, max: 128, step: 1, default: 1,
        description: "官网通用 Images 文档公布 1–128，默认 1；未将工作台的四张限制冒充此商家 API 限制。" },
      { key: "response_format", label: "结果返回方式", control: "select", valueType: "string", default: "url", options: [{ label: "URL", value: "url" }, { label: "Base64", value: "b64_json" }] },
    ], metadata: { ...metadata, protocol: "openai-images", endpointTypes: ["openai-images"], canvasRunnable: !denied,
      catalogCapability: "image", operationsSource: "declared", outputKindsSource: "declared", imageNativeParameterContract: true,
      imageQualityParameterUnsupported: true, imageOutputEncodingDeclared: false, imageCustomPixels: true, supportsMask: false,
      documentationUrl: TK1688_GROK_IMAGE_DOCS, tk1688GrokImageContract: "2026-11-11", protocolEvidence: "supplier-documentation", generationVerified: false,
      imageRequestFieldNames: ["model", "prompt", "n", "size", "response_format"], referenceEditEncoding: "pure-base64-or-https-url",
    } });
}

export function tk1688GrokImageTransport(model: ModelDescriptor): RestConnectorConfig {
  const common = ["model", "prompt"].map(field => ({ target: `/${field}`, source: { kind: "request" as const, path: `$.${field}` } }));
  const parameters = ["n", "size", "response_format"].map(field => ({ target: `/${field}`, source: { kind: "request" as const, path: `$.parameters.${field}` }, omitIfUndefined: true,
    ...(field === "size" ? { omitValues: ["auto"] } : {}) }));
  const submit = { path: "/v1/images/generations", method: "POST" as const, bodyMode: "json" as const, template: { n: 1, response_format: "url" },
    mappings: [...common, ...parameters], response: { errorPath: "$.error.message" } };
  return { auth: { type: "bearer" }, models: [model], restrictModels: true, assetsRequirePublicUrls: false, submit,
    operationOverrides: { "image.edit": { submit: { ...submit, path: "/v1/images/edits", mappings: [...submit.mappings,
      { target: "/images", source: { kind: "assets", assetKind: "image", encoding: "base64-or-url", select: "all" }, omitIfEmpty: true }] } } },
    output: { path: "$.data", kind: "image", urlPath: "url", base64Path: "b64_json", requireOutput: true } };
}

export function tk1688GrokImageRequestIssues(request: NormalizedRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [], p = request.parameters ?? {};
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  const allowed = new Set(["n", "size", "response_format", "aspect_ratio", "aspectRatio", "ratio", "size_tier"]);
  for (const key of Object.keys(p)) if (!allowed.has(key)) add(`parameters.${key}`, "此词元 Grok 通用 Images 合同未声明该字段；原值保留，请移除后提交。");
  if (p.n !== undefined && (typeof p.n !== "number" || !Number.isInteger(p.n) || p.n < 1 || p.n > 128)) add("parameters.n", "生成张数须为 1–128 的整数。");
  if (p.response_format !== undefined && !["url", "b64_json"].includes(String(p.response_format))) add("parameters.response_format", "结果返回方式仅为 url 或 b64_json。");
  const size = typeof p.size === "string" ? /^(\d+)x(\d+)$/u.exec(p.size) : null;
  if (p.size !== undefined && p.size !== "auto" && (!size || !size.slice(1).every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0))) add("parameters.size", "size 必须为正整数 WIDTHxHEIGHT；没有补造商家的范围或步长。");
  const ratios = [p.aspect_ratio, p.aspectRatio, p.ratio].filter(value => value !== undefined && value !== "auto" && value !== "");
  if (new Set(ratios.map(String)).size > 1) add("parameters.aspect_ratio", "保存的比例偏好不同，请明确选择；不会静默改写。");
  for (const value of ratios) {
    const ratio = typeof value === "string" ? /^(\d+):(\d+)$/u.exec(value) : null;
    if (!ratio || !ratio.slice(1).every(n => Number.isSafeInteger(Number(n)) && Number(n) > 0)) add("parameters.aspect_ratio", "比例须为正整数 WIDTH:HEIGHT。");
    else if (!size) add("parameters.size", "所选比例请填写独立 W/H，接口只发送 size。");
    else if (!imageSizePresetMatchesRatio(p.size, value) && Math.abs(Number(size[1]) / Number(size[2]) / (Number(ratio[1]) / Number(ratio[2])) - 1) > .005) add("parameters.aspect_ratio", "比例与 W/H 不一致，请明确调整；原参数保留。");
  }
  if (p.size_tier !== undefined && p.size_tier !== "auto" && (!/^[124]k$/iu.test(String(p.size_tier)) || !size)) add("parameters.size", "应用档位需使用独立 W/H 表达；不会发送未声明的档位字段。");
  const assets = request.assets ?? [];
  if (request.operation === "image.edit" && !assets.length) add("assets", "素材准备失败，尚未提交生成：图片编辑需要参考原图。");
  if (request.operation === "image.generate" && assets.length) add("assets", "存在参考图时请选择图片编辑，不能丢弃素材提交纯文生图。");
  for (const asset of assets) {
    if (asset.kind !== "image" || asset.role && asset.role !== "reference") { add("assets", "素材准备失败，尚未提交生成：此合同仅接受普通参考图，不支持蒙版或首尾帧角色。");continue; }
    if (asset.data?.byteLength) continue;
    const data = /^data:[^;,]+;base64,([A-Za-z0-9+/]+={0,2})$/u.exec(asset.url ?? "")?.[1];
    if (data && data.length % 4 !== 1 && Buffer.from(data, "base64").toString("base64").replace(/=+$/u, "") === data.replace(/=+$/u, "")) continue;
    try { const u = new URL(asset.url ?? "");
      if (u.protocol === "https:" && !u.username && !u.password && !u.hash && !/^(?:localhost$|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|\[(?:::1\]|f[cd][\da-f]*:|fe80:))/iu.test(u.hostname) && !/\.(?:local|internal)$/iu.test(u.hostname)) continue;
    } catch { /* Original paths are never made into pretend public URLs. */ }
    add("assets", "素材准备失败，尚未提交生成：参考图缺少有效原文件字节、Base64 或公网 HTTPS 链接。");
  }
  return issues;
}
