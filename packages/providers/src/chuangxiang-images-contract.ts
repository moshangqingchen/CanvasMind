import type { NormalizedRequest, ProviderConnectionResolver, ProviderTask, ValidationResult } from "./contracts.js";
import { GenericRestAdapter, type GenericRestAdapterOptions, type RestConnectorConfig } from "./rest.js";

import { CHUANGXIANG_SERIES_MODEL, CHUANGXIANG_SERIES_FIELDS, isChuangxiangImageConnection, isChuangxiangImage25, chuangxiangImageQualities } from "./chuangxiang-image-contract.js";
export { isChuangxiangImageConnection, chuangxiangRequiresPublicAssets, applyChuangxiangCurrentImageCapabilities } from "./chuangxiang-image-contract.js";

const mapping = (key: string) => ({ target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` }, omitIfUndefined: true, omitValues: ["auto"] });
const submit: RestConnectorConfig["submit"] = {
  path: "/v1/images/generations", method: "POST", bodyMode: "json", idempotent: false,
  template: { n: 1, response_format: "url" }, mappings: [
    { target: "/model", source: { kind: "request", path: "$.model" } },
    { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
    mapping("size"), mapping("quality"),
    { target: "/images", source: { kind: "assets", assetKind: "image", select: "all" }, omitIfEmpty: true },
  ], response: { errorPath: "$.error.message" },
};
function seriesSubmit(edit: boolean): RestConnectorConfig["submit"] {
  const mappings = submit.mappings!.filter(field => field.target !== "/images");
  for (const key of ["series", "tier", "response_format", "background"]) mappings.push({
    target: "/" + key, source: { kind: "request", path: "$.parameters." + key }, omitIfUndefined: true,
  });
  if (edit) mappings.push(
    { target: "/images", source: { kind: "assets", assetKind: "image", excludeRoles: ["mask"], select: "all" }, omitIfEmpty: true },
    { target: "/mask", source: { kind: "assets", assetKind: "image", role: "mask", select: "first" }, omitIfUndefined: true },
    { target: "/mask", source: { kind: "request", path: "$.parameters.mask" }, omitIfUndefined: true },
  );
  return { ...submit, mappings, path: edit ? "/v1/images/edits" : "/v1/images/generations" };
}

const CONNECTOR: RestConnectorConfig = {
  auth: { type: "bearer" }, assetsRequirePublicUrls: true, allowedHosts: ["vapi.chuangxiangai.asia"], submit,
  operationOverrides: { "image.edit": { submit: { ...submit, path: "/v1/images/edits" } } },
  modelOverrides: { [CHUANGXIANG_SERIES_MODEL]: { submit: seriesSubmit(false), operationOverrides: { "image.edit": { submit: seriesSubmit(true) } } } },
  output: { path: "$.data", kind: "image", urlPath: "$.url", base64Path: "$.b64_json" },
};

export function isChuangxiangImageResult(result: unknown): boolean {
  return !!result && typeof result === "object" && "chuangxiangCurrentImages" in result && result.chuangxiangCurrentImages === true;
}

/** The public guide waits for HTTP 200; it does not declare single-image task polling. */
export class ChuangxiangImageAdapter extends GenericRestAdapter {
  constructor(private readonly resolver: ProviderConnectionResolver, options: GenericRestAdapterOptions = {}) {
    super(resolver, { ...options, config: CONNECTOR });
  }
  private normalized(request: NormalizedRequest): NormalizedRequest {
    const parameters = { ...request.parameters };
    if ((parameters.size === undefined || parameters.size === "auto") && typeof parameters.aspect_ratio === "string" && parameters.aspect_ratio !== "auto")
      parameters.size = parameters.aspect_ratio;
    return { ...request, parameters };
  }
  override async validate(request: NormalizedRequest): Promise<ValidationResult> {
    const normalized = this.normalized(request);
    const result = await super.validate(normalized);
    const issues = [...result.issues];
    const connection = await this.resolver.resolve(request.connectionId);
    if (!isChuangxiangImageConnection({ ...connection.settings, baseUrl: connection.baseUrl }, request.model))
      issues.push({ path: "model", code: "unsupported_model", message: "此创想图片合同仅适用于生图分组当前带 1k/2k/4k 档位的 GPT 型号" });
    if (request.operation !== "image.generate" && request.operation !== "image.edit")
      issues.push({ path: "operation", code: "unsupported_operation", message: "此创想接口仅处理图片生成和编辑" });
    if (request.operation === "image.generate" && request.assets?.length)
      issues.push({ path: "assets", code: "reference_operation", message: "创想带参考图片的任务请使用图片编辑" });
    const images = (request.assets ?? []).filter(asset => asset.role !== "mask");
    if (request.operation === "image.edit" && !images.length)
      issues.push({ path: "assets", code: "reference_required", message: "创想图片编辑需要参考图" });
    if (images.length > 9)
      issues.push({ path: "assets", code: "too_many_images", message: "创想图片接口最多接受 9 张参考图" });
    if (images.some(asset => asset.kind !== "image"))
      issues.push({ path: "assets", code: "invalid_image", message: "创想图片接口仅接受参考图片" });
    if (normalized.parameters?.n !== undefined && normalized.parameters.n !== 1)
      issues.push({ path: "parameters.n", code: "invalid_count", message: "创想此图片接口每次仅生成一张" });
    if (request.model === CHUANGXIANG_SERIES_MODEL) {
      const params = normalized.parameters ?? {};
      for (const [key, options] of Object.entries(CHUANGXIANG_SERIES_FIELDS)) {
        if ((key === "series" || params[key] !== undefined) && !(options as readonly unknown[]).includes(params[key]))
          issues.push({ path: "parameters." + key, code: "invalid_value", message: `请为 ${key} 选择 ${options.join(" / ")}。` });
      }
      const masks = (request.assets ?? []).filter(asset => asset.role === "mask");
      if (masks.length + Number(params.mask !== undefined) > 1 || request.operation !== "image.edit" && params.mask !== undefined)
        issues.push({ path: "parameters.mask", code: "invalid_mask", message: "图片编辑接受一张蒙版。" });
      if (masks.some(asset => asset.kind !== "image") || (request.assets ?? []).some(asset => !asset.url?.startsWith("https://")) ||
          params.mask !== undefined && (typeof params.mask !== "string" || !params.mask.startsWith("https://")))
        issues.push({ path: "assets", code: "invalid_reference", message: "参考图和蒙版需要可下载的 HTTPS 原图地址。" });
    }
    const quality = normalized.parameters?.quality;
    const image25 = isChuangxiangImage25(request.model);
    if (quality !== undefined && quality !== "auto" && !chuangxiangImageQualities(request.model).includes(String(quality)))
      issues.push({ path: "parameters.quality", code: "invalid_quality", message: image25
        ? "创想 Flare/Sunburst 质量仅接受 medium、max 或自动省略；请修改已保存的质量选值" : "创想质量支持 low、medium、high、xhigh、max 或自动省略" });
    const size = normalized.parameters?.size;
    if (size !== undefined && size !== "auto" && (typeof size !== "string" || !/^[1-9]\d*(?:x|:)[1-9]\d*$/u.test(size)))
      issues.push({ path: "parameters.size", code: "invalid_image_size", message: "创想 size 使用宽高比或 WIDTHxHEIGHT；分辨率档位由完整型号选择" });
    if (image25 && typeof size === "string" && /^[1-9]\d*x[1-9]\d*$/u.test(size)) {
      const [width, height] = size.split("x").map(Number) as [number, number];
      const pixels = width * height;
      if (width % 16 || height % 16 || width > 3840 || height > 3840 || Math.max(width, height) > 3 * Math.min(width, height) ||
          pixels < 655360 || pixels > 8294400)
        issues.push({ path: "parameters.size", code: "invalid_custom_dimensions", message: "创想 Flare/Sunburst 宽高须为16倍数且≤3840，长短边≤3:1，总像素655360–8294400；请修改请求尺寸" });
      const tier = request.model?.match(/-(1k|2k|4k)$/u)?.[1];
      if ((tier === "1k" && pixels > 2097152) || (tier === "2k" && (pixels <= 2097152 || pixels > 4194304)) ||
          (tier === "4k" && pixels <= 4194304))
        issues.push({ path: "parameters.size", code: "image_tier_mismatch", message: "创想 Flare/Sunburst 请求像素预算与当前完整型号档位不符；请修改尺寸或选择对应型号" });
    }
    if (image25 && (request.parameters?.mask || request.assets?.some(asset => asset.role === "mask")))
      issues.push({ path: "assets", code: "unsupported_mask", message: "创想 Flare/Sunburst 官方文档声明暂不接受 mask；请用参考图和文字描述编辑区域" });
    return { valid: !issues.length, issues };
  }
  override async submit(request: NormalizedRequest): Promise<ProviderTask> {
    const task = await super.submit(this.normalized(request));
    return { ...task, result: { ...(task.result as Record<string, unknown>), chuangxiangCurrentImages: true } };
  }
}
