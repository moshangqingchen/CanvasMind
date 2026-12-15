import type { ModelDescriptor, ModelParameterDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";

type Connection = { provider: string; config: Readonly<Record<string, unknown>> };
export const WEAI_CURRENT_IMAGE_DOCUMENTATION = "https://docs.we-ai.cc/guides/image-generation.html";
export const WEAI_CURRENT_SIZE_RULES = { alignment: 16, maximumEdge: 3840, maximumAspectRatio: 3, minimumPixels: 655360, maximumPixels: 8294400 } as const;
const hosts = new Set(["asian-acc.we-token.cc", "us-la.we-token.cc", "sub2api.we-token.cc"]);
const names: Record<string, string> = { "4": "生图-openai-codex-按次", "6": "生图-openai-codex-token计费", "23": "生图-openai-adobe-按次", "24": "生图-openai-adobe-token计费", "35": "生图-openai-adobe-image2.5专属" };
const image25 = ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"];
const image26 = ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
const newGroup35Name = "生图-openai-adobe-image-2.5-2.6-专属";
const renamedGroupNames: Record<string, string> = { "23": "生图-openai-adb-按次", "24": "生图-openai-adb-token计费", "35": "生图-openai-adb-image-2.5-2.6-专属" };
const standardQualities = ["low", "medium", "high"];
const expandedQualities = [...standardQualities, "xhigh", "max"];
const image26GifFields = ["frame_count", "frame_duration_ms"];
const operations = ["image.generate", "image.edit"] as const;
export interface WeAICurrentImageScope { groupId: string; kind: "codex" | "adobe"; quality?: string; image25: boolean; image26?: true }

/** A public document never grants membership. Stable IDs take precedence over display names. */
export function weAICurrentImageScope(connection: Connection, model: string): WeAICurrentImageScope | undefined {
  const c = connection.config;
  if (!["openai", "weai"].includes(connection.provider) || c.manualProtocol === true || c.supplierArchived === true || ["agent", "disabled"].includes(String(c.usage))) return;
  try { const u = new URL(String(c.baseUrl ?? "")); if (u.protocol !== "https:" || !hosts.has(u.hostname) || u.port || u.username || u.password || u.search || u.hash || !/^(?:\/v1)?\/?$/u.test(u.pathname)) return; } catch { return; }
  const name = c.accountKeyGroup ?? c.modelGroup;
  const groupId = c.accountKeyGroupId == null ? name === newGroup35Name ? "35" : Object.entries({ ...names, ...renamedGroupNames }).find(([, label]) => label === name)?.[0]
    ?? Object.entries(names).find(([, label]) => label === name)?.[0] : String(c.accountKeyGroupId);
  if (!groupId || !Object.hasOwn(names, groupId)) return;
  const is25 = image25.includes(model);
  if (image26.includes(model)) {
    if (["4", "6"].includes(groupId)) return { groupId, kind: "codex", image25: false, image26: true };
    if (["24", "35"].includes(groupId)) return { groupId, kind: "adobe", image25: false, image26: true };
    return;
  }
  if (["4", "6"].includes(groupId) && (model === "gpt-image-2" || is25)) return { groupId, kind: "codex", image25: is25 };
  const quality = /^gpt-image-2-(low|medium|high)$/u.exec(model)?.[1];
  if (groupId === "23" && quality) return { groupId, kind: "adobe", quality, image25: false };
  if (groupId === "24" && model === "gpt-image-2" || groupId === "35" && is25) return { groupId, kind: "adobe", image25: is25 };
}

const field = (key: string, label: string, values: string[], defaultValue?: string): ModelParameterDescriptor => ({ key, label, control: "select", valueType: "string", operations,
  options: values.map(value => ({ value, label: value })), ...(defaultValue === undefined ? {} : { default: defaultValue }) });

/** Install only the current exact-group contract; preserve pricing and permission evidence. */
export function applyWeAIDocumentedImageContract(connection: Connection, model: ModelDescriptor): ModelDescriptor {
  const scope = weAICurrentImageScope(connection, model.id);
  if (!scope || model.metadata?.source === "manual" || model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test" || !model.operations.some(op => op.startsWith("image."))) return model;
  const metadata: Record<string, unknown> = { ...model.metadata, imageNativeParameterContract: true, imageContractGroupId: scope.groupId,
    imageContractCheckedAt: scope.image26 ? "2026-11-07T02:00:41Z" : "2026-10-28T06:17:12.899Z", documentationUrl: WEAI_CURRENT_IMAGE_DOCUMENTATION,
    imageContractDocumentSha256: scope.image26 ? "a962200c834509878692ebcba66f392b0f1fb225460bf9eebbd7218f61ffbf87" : "c07d97f2c2225d43d064cb145327ce427f11fa87be2905d8d8d5cab9eaeb5d8d",
    weaiCurrentImageContract: scope.image26 ? "2026-11-06" : "2026-10-28", imageGenerationVerified: false };
  for (const key of ["imageUserSizePresets", "imageUserSizeSourceOptions", "imageUserQualityPresets", "imageUserQualitySourceParameter", "imageUserQualitySourceOptions"]) delete metadata[key];
  if (scope.kind === "codex") {
    Object.assign(metadata, { imageSizePresetsForbidden: true, imageOpenSizePreferences: false, imageSizeOptionsCompleteEnum: true,
      imageQualityParameterUnsupported: true, imageSupportedResolutions: [], imageRequestResolutions: [], imageUnsupportedParameters: ["size", "quality"],
      imageSizeContract: "weai-codex-automatic-only", imageQualitySource: "key-group", imageSupplierQualityDefault: "auto", fixedOutputCount: 1,
      imageParameterContractNote: "CODEX 当前官方分组不接受 size 与 quality，尺寸和质量由模型自动决定；旧值保留并在提交前提示修改。" });
    for (const key of ["imageCustomDimensionRules", "imageOutputDimensions", "imageNativeResolutionParameter", "imageNativeResolutionOptions", "imageNativeQualityOptions", "imageApplicationQualityDefault"]) delete metadata[key];
    return { ...model, parameters: [{ key: "n", label: "生成张数", control: "number", valueType: "integer", default: 1, min: 1, max: 1, operations }],
      limits: { ...model.limits, maxInputImages: 16, maxOutputImages: 1 }, metadata };
  }
  const qualities = ["auto", ...(scope.image25 ? expandedQualities : standardQualities)];
  const parameters: ModelParameterDescriptor[] = [
    { key: "aspect_ratio", label: "画面比例偏好", control: "text", valueType: "string", default: "auto", operations, description: "应用比例偏好，请求通过 size 宽高发送。" },
    { key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", allowCustomValue: true, min: 16, max: 3840, step: 16, default: "auto", operations,
      options: [{ value: "auto", label: "自动" }, { value: "1024x1024", label: "1K · 1:1 · 1024 × 1024" }, { value: "2048x2048", label: "2K · 1:1 · 2048 × 2048" }, { value: "2880x2880", label: "4K · 1:1 · 2880 × 2880" }, { value: "3840x2160", label: "4K · 16:9 · 3840 × 2160" }],
      description: "16px 对齐、最长边3840、比例≤3:1、总像素655360–8294400。档位按长边≤1024/≤2048/其他划分；auto按2K计。" },
    ...(!scope.quality ? [field("quality", "质量", qualities, scope.image25 ? "max" : "high")] : []),
    { key: "n", label: "生成张数", control: "number", valueType: "integer", min: 1, max: 10, default: 1, operations },
    field("background", "背景", ["auto", "transparent", "opaque"], "auto"),
    field("output_format", "输出格式", scope.image26 ? ["png", "jpeg", "webp", "gif"] : ["png", "jpeg", "webp"], "png"),
    ...(scope.image26 ? [
      field("complexity", "构图规划强度", standardQualities),
      { key: "frame_count", label: "GIF 帧数", control: "number" as const, valueType: "integer" as const, min: 2, max: 16, step: 1, operations,
        description: "仅用于 GIF。供应商默认 9，已公布的稳定组合为 896 × 896、最多 8 帧。" },
      { key: "frame_duration_ms", label: "GIF 每帧毫秒数", control: "number" as const, valueType: "integer" as const, min: 20, step: 1, operations,
        description: "仅用于 GIF。供应商默认 200 毫秒。" },
    ] : []),
    field("response_format", "返回方式", ["b64_json", "url"], "b64_json"),
  ];
  Object.assign(metadata, { imageSizePresetsForbidden: false, imageOpenSizePreferences: true, imageSizeOptionsCompleteEnum: false,
    imageSupportedResolutions: ["1K", "2K", "4K"], imageCustomDimensionRules: WEAI_CURRENT_SIZE_RULES,
    imageQualityParameterUnsupported: false, imageNativeQualityOptions: true, imageQualityOptionsCompleteEnum: true,
    imageSupplierQualityDefault: scope.quality ?? "low", imageApplicationQualityDefault: scope.quality ?? (scope.image25 ? "max" : "high"),
    imageQualitySource: "official-key-group", imageQualityEnumPublished: true, imageSizeContract: "weai-adobe-20261028",
    weaiMaskFieldIgnored: true, imageParameterContractNote: "ADOBE 的 mask 字段会被上游忽略；旧蒙版保留，提交前需用户明确处理。", imageOutputFormatTransparentJpegFallback: "png" });
  if (scope.image26) delete metadata.imageOutputFormatTransparentJpegFallback;
  if (scope.quality) metadata.fixedQuality = scope.quality; else delete metadata.fixedQuality;
  return { ...model, parameters, limits: { ...model.limits, maxInputImages: 16, maxOutputImages: 10, supportedMimeTypes: ["image/png", "image/jpeg", "image/webp", "image/gif"] }, metadata };
}

/** Reject stale explicit selections instead of silently omitting or downgrading them. */
export function weAIDocumentedImageIssues(connection: Connection, request: NormalizedRequest): ValidationIssue[] {
  const s = weAICurrentImageScope(connection, request.model ?? ""); if (!s || !request.operation.startsWith("image.")) return [];
  const p = request.parameters ?? {}, issues: ValidationIssue[] = [];
  const add = (key: string, message: string) => issues.push({ path: `parameters.${key}`, code: "invalid_parameter", message });
  if (s.kind === "codex") {
    for (const key of ["size", "quality", "size_tier", "resolution", "image_size", "imageSize", "width", "height", "aspect_ratio", "aspectRatio", "ratio"]) if (p[key] !== undefined && p[key] !== "auto" && p[key] !== "") add(key, "当前 We-AI CODEX 分组由模型自动决定尺寸和质量；已保存原值保留，请改选自动后提交。");
    if (p.n !== undefined && p.n !== 1) add("n", "当前 We-AI CODEX 分组每次只生成1张图片。");
    return issues;
  }
  for (const key of ["width", "height", "imageSize"]) if (p[key] !== undefined) add(key, "当前 We-AI ADOBE 协议只接受 size 宽x高；此旧独立字段已保留，请用尺寸控件明确填写 size 后移除该旧字段。");
  if (p.n !== undefined && (typeof p.n !== "number" || !Number.isInteger(p.n) || p.n < 1 || p.n > 10)) add("n", "We-AI ADOBE 每次生成1–10张。");
  if (!s.quality && p.quality !== undefined && !["auto", ...(s.image25 ? expandedQualities : standardQualities)].includes(String(p.quality))) add("quality", "请选择当前完整型号公布的质量档位；原值保留。");
  if (s.quality && p.quality !== undefined && p.quality !== s.quality) add("quality", "此按次型号由完整ID后缀固定质量；不能静默忽略已选质量。");
  if (p.size !== undefined && p.size !== "auto") {
    const m = typeof p.size === "string" ? /^(\d+)[xX](\d+)$/u.exec(p.size) : null, w = Number(m?.[1]), h = Number(m?.[2]);
    if (!m || !Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w <= 0 || h <= 0 || w % 16 || h % 16 || Math.max(w, h) > 3840 || Math.max(w, h) / Math.min(w, h) > 3 || w * h < 655360 || w * h > 8294400) add("size", "We-AI ADOBE 尺寸须16px对齐、最长边≤3840、比例≤3:1、655360–8294400像素。");
  }
  for (const [key, values] of [["background", ["auto", "transparent", "opaque"]], ["output_format", s.image26 ? ["png", "jpeg", "webp", "gif"] : ["png", "jpeg", "webp"]], ["response_format", ["b64_json", "url"]]] as const) if (p[key] !== undefined && !values.includes(p[key] as never)) add(key, "请选择当前供应商公布的参数值。");
  if (s.image26) {
    if (p.complexity !== undefined && !standardQualities.includes(String(p.complexity))) add("complexity", "请选择 low、medium 或 high。");
    for (const key of image26GifFields) {
      if (p[key] === undefined) continue;
      if (p.output_format !== "gif") add(key, "此参数仅适用于 GIF 输出。");
      else if (!Number.isSafeInteger(p[key]) || (key === "frame_count" ? Number(p[key]) < 2 || Number(p[key]) > 16 : Number(p[key]) < 20))
        add(key, key === "frame_count" ? "GIF 帧数须为 2–16 的整数。" : "GIF 每帧时长须为至少 20 的整数毫秒。");
    }
    if (p.output_format === "gif" && typeof p.size === "string" && /^(?:512x512|1024x1024)$/iu.test(p.size)) add("size", "供应商公布此 GIF 单帧尺寸会被拒绝。");
    if (p.background === "transparent" && p.output_format !== undefined && !["png", "webp"].includes(String(p.output_format))) add("output_format", "2.6 的透明输出请选择 PNG 或 WebP。");
  }
  if (p.mask !== undefined || p.mask_url !== undefined || request.assets?.some(a => a.role === "mask")) issues.push({ path: "assets", code: "unsupported_mask", message: "当前 We-AI ADOBE 的 mask 字段会被上游忽略；原蒙版保留，请明确处理后提交，尚未生成。" });
  return issues;
}

/** Only equivalent auto choices are omitted; explicit unsupported values survive to validation. */
export function weAIDocumentedImageWireParameters(connection: Connection, model: string, input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const scope = weAICurrentImageScope(connection, model), p = { ...input };
  if (scope?.kind === "codex") for (const key of ["size", "quality"]) if (p[key] === "auto" || p[key] === "") delete p[key];
  return p;
}
