import type { ModelDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";

export const SECURE_KLING_MODEL_ID = "kling-video-v4";
export const SECURE_KLING_DOCS = "https://token.secure-skill.com/docs";
type KlingContext = { officialGroupId?: string | number | undefined };
const minimumDuration = (context?: KlingContext) => String(context?.officialGroupId) === "67" ? 4 : 3;
const resolutionOptions = (context?: KlingContext) => String(context?.officialGroupId) === "77" ? ["720p", "1080p", "4k"] : ["720p", "1080p"];
export function isSecureKlingScope(id: string, context: { baseUrl?: unknown; manualProtocol?: unknown; group?: string | undefined; officialGroupId?: string | number | undefined; currentKeyModelIds?: readonly string[] | undefined }): boolean {
  if (id !== SECURE_KLING_MODEL_ID || !["61", "67", "68", "77"].includes(String(context.officialGroupId)) || context.manualProtocol === true) return false;
  if (String(context.officialGroupId) === "77" && context.currentKeyModelIds && !context.currentKeyModelIds.includes(id)) return false;
  try { const url = new URL(String(context.baseUrl)); return url.origin === "https://token.secure-skill.com" && !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname); } catch { return false; }
}
export function secureKlingVideoModel(current?: ModelDescriptor, context?: KlingContext): ModelDescriptor {
  const min = minimumDuration(context);
  const resolutions = resolutionOptions(context);
  const metadata = { ...current?.metadata };
  for (const key of ["durationRangeUnverified", "resolutionRangeUnverified", "parameterControlsUnavailable", "videoDurationValues", "videoParameterConfirmedDefaults", "videoMaxDuration", "videoReferenceImageLimit", "videoReferenceVideoLimit", "videoReferenceAudioLimit", "videoDurationSourceConflict"]) delete metadata[key];
  return { ...current, id: SECURE_KLING_MODEL_ID, name: current?.name ?? SECURE_KLING_MODEL_ID,
    operations: ["video.generate", "video.image-to-video"], inputKinds: ["text", "image", "image[]", "video", "video[]"], outputKinds: ["video"],
    limits: { maxInputImages: 10, maxInputVideos: 5, maxInputAudios: 0, maxInputAssets: 15, maxInputVideoDurationSeconds: 30, maxTotalInputVideoDurationSeconds: 30 }, parameters: [
      { key: "duration", label: "视频时长", control: "number", valueType: "integer", min, max: 30, step: 1, default: 10,
        description: min === 4 ? "分组67说明4–30秒，通用文档3–30秒；采用该组较窄范围。省略按10秒提交和计费，旧值保留并校验。" : "3–30整数秒；省略按10秒提交和计费，旧值保留并校验。" },
      { key: "resolution", label: "输出分辨率", control: "select", valueType: "string", default: "720p", options: resolutions.map(value => ({ label: value === "4k" ? "4K" : value, value })) },
      { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "",
        options: [{ label: "供应商默认（按素材模式）", value: "" }, ...["16:9", "9:16", "1:1", "21:9", "auto"].map(value => ({ label: value, value }))],
        description: "auto仅带参考视频时可用。文生或带参考视频省略按16:9；仅1或2张图省略跟随首帧，3张及以上图片省略按自适应。" },
      { key: "size", label: "输出像素尺寸", control: "text", valueType: "string", allowCustomValue: true,
        description: "仅未填写比例时用于识别画幅；未填写分辨率时也用于识别档位，例如1280x720。" },
      { key: "enable_audio", label: "生成声音", control: "select", valueType: "boolean", options: [{ label: "关闭", value: false }], description: "当前接口仅接受false；true会被拒绝。未选择时不发送，保留已有值供修改。" },
      { key: "keep_original_sound", label: "保留参考视频原声", control: "select", valueType: "boolean", options: [{ label: "关闭", value: false }], description: "当前接口仅接受false；true会被拒绝。未选择时不发送，保留已有值供修改。" },
    ], metadata: { ...metadata, supplier: "secure", modality: "video", catalogCapability: "video", protocol: "openai-videos",
      operationsSource: "declared", outputKindsSource: "declared", parameterSource: "supplier-documented-contract", protocolEvidence: "supplier-documentation",
      documentationUrl: SECURE_KLING_DOCS, videoContractCheckedAt: "2026-10-31T11:22:35.694Z", generationVerified: false,
      endpointPath: "/v1/videos", endpointMethod: "POST", parameterControlsUnavailable: false, remoteMediaUrlsOnly: true,
      videoMinDuration: min, videoMaxDuration: 30, videoReferenceImageLimit: 10, videoReferenceVideoLimit: 5, videoReferenceAudioLimit: 0,
      videoReferenceVideoMinDurationSeconds: 3, videoReferenceVideoMaxDurationSeconds: 30, videoReferenceVideoTotalDurationSeconds: 30,
      videoReferenceVideoMinDimension: 700, videoReferenceVideoMaxDimension: 4553, videoReferenceVideoMaxPixels: 8294400,
      videoReferenceTotalLimit: 15, videoSupportedResolutions: resolutions, videoResolutionAllowsCustom: false,
      ...(String(context?.officialGroupId) === "77" ? { videoResolutionSource: "https://token.secure-skill.com/api/v1/model-plaza", videoContractCheckedAt: "2026-12-09T00:17:00Z" } : {}),
      ...(min === 4 ? { videoDurationSourceConflict: "分组67说明4–30秒；通用Kling文档3–30秒，采用同组较窄范围。" } : {}),
      supportsFirstLastFrames: false, videoSupportsFirstLastFrames: false, allowFrameMediaMix: false,
      billingUnit: "second", videoContractNote: "按当前分组、清晰度和参考视频条件计费。参考视频每段及合计3–30秒，宽高700–4553像素且总像素≤8294400。查询与下载使用创建任务的同一把Key；结果保留上游原始URL，平台不转存。" } };
}
const list = (v: unknown): unknown[] => v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
const duration = (v: unknown): unknown => typeof v === "string" && /^[1-9]\d*s?$/iu.test(v.trim()) ? Number(v.trim().replace(/s$/iu, "")) : v;
export function normalizeSecureKlingVideoParameters(request: NormalizedRequest): Record<string, unknown> {
  const source = request.parameters ?? {}, p: Record<string, unknown> = {};
  const seconds = source.duration ?? source.seconds ?? source.video_length;
  p.duration = seconds === undefined ? 10 : duration(seconds);
  const ratio = source.ratio ?? source.aspect_ratio ?? source.aspectRatio;
  if (ratio !== undefined && ratio !== "") p.ratio = ratio;
  if (source.size !== undefined && source.size !== "") p.size = source.size;
  if (typeof source.resolution === "string" && source.resolution.trim()) p.resolution = source.resolution.toLowerCase();
  const media = [...list(source.media)];
  for (const kind of ["image", "video", "audio"] as const) {
    for (const url of [...list(source[`${kind}_url`]), ...list(source[`${kind}_urls`]), ...list(source[`${kind}s`])]) media.push({ type: `reference_${kind}`, url });
  }
  for (const asset of request.assets ?? []) media.push({ type: `reference_${asset.kind}`, url: asset.url });
  if (media.length) p.media = media;
  if (source.stream !== undefined) p.stream = source.stream;
  for (const key of ["enable_audio", "keep_original_sound"]) if (source[key] !== undefined) p[key] = source[key];
  return p;
}
function publicUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try { const u = new URL(value); return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password &&
    !/^(?:localhost$|127\.|0\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[(?:::1\]|f[cd][\da-f]*:|fe80:))/iu.test(u.hostname) && !/\.(?:local|localhost)$/iu.test(u.hostname); } catch { return false; }
}
export function secureKlingVideoRequestIssues(request: NormalizedRequest, context?: KlingContext): ValidationIssue[] {
  const p = normalizeSecureKlingVideoParameters(request), source = request.parameters ?? {}, issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter" as const, message });
  const min = minimumDuration(context);
  if (typeof p.duration !== "number" || !Number.isSafeInteger(p.duration) || p.duration < min || p.duration > 30) add("parameters.duration", `Kling当前分组时长为${min}–30整数秒；省略默认10秒，旧值保留，请修改。`);
  const ratios = ["ratio", "aspect_ratio", "aspectRatio"].map(k => source[k]).filter(v => v !== undefined);
  if (new Set(ratios.filter(v => v !== "")).size > 1 || p.ratio !== undefined && typeof p.ratio !== "string") add("parameters.aspect_ratio", "比例必须为字符串，别名不能冲突。");
  const resolutions = resolutionOptions(context);
  if (source.resolution !== undefined && (typeof source.resolution !== "string" || !resolutions.includes(source.resolution.toLowerCase()))) add("parameters.resolution", `Kling当前分组分辨率支持 ${resolutions.join(" / ")}。`);
  if (p.size !== undefined && typeof p.size !== "string") add("parameters.size", "size必须为字符串。");
  if (source.resolution === undefined && typeof p.size === "string") {
    const size = /^\s*(\d+)x(\d+)\s*$/iu.exec(p.size);
    if (size && [480, 2160].includes(Math.min(Number(size[1]), Number(size[2])))) add("parameters.size", `Kling不能仅用size推断480p或4k；请选择当前分组的分辨率 ${resolutions.join(" / ")}。`);
  }
  if (source.stream !== undefined && source.stream !== false) add("parameters.stream", "Kling使用异步任务，不支持stream=true。");
  const allowed = new Set(["duration", "seconds", "video_length", "aspect_ratio", "ratio", "aspectRatio", "resolution", "size", "media", "stream", "enable_audio", "keep_original_sound", ...["image", "video", "audio"].flatMap(k => [`${k}_url`, `${k}_urls`, `${k}s`])]);
  for (const key of Object.keys(source)) if (!allowed.has(key) && source[key] !== undefined && source[key] !== "") add(`parameters.${key}`, "当前Kling合同没有声明此参数；保留原值，请移除后提交。");
  const counts = { image: 0, video: 0, audio: 0 };
  for (const item of list(p.media)) {
    const row = item && typeof item === "object" && !Array.isArray(item) ? item as Record<string, unknown> : {};
    if (!publicUrl(row.url) || row.type !== undefined && row.type !== "" && !["reference_image", "reference_video", "reference_audio"].includes(String(row.type))) add("assets", "Kling参考素材须为公网HTTP(S)地址与参考素材角色。");
    if (row.type === "reference_video") counts.video++;
    else if (row.type === "reference_audio") counts.audio++;
    else counts.image++;
  }
  for (const [kind, maximum] of [["image", 10], ["video", 5], ["audio", 0]] as const) if (counts[kind] > maximum) add("assets", kind === "audio" ? "Kling当前接口不支持参考音频。" : `Kling最多${maximum}个${kind}参考素材。`);
  if (counts.image + counts.video + counts.audio > 15) add("assets", "Kling参考素材合计最多15个。");
  const videos = request.assets?.filter(asset => asset.kind === "video") ?? [];
  for (const video of videos) {
    if (!Number.isFinite(video.durationSeconds) || video.durationSeconds! < 3 || video.durationSeconds! > 30) add("assets", "Kling每段参考视频须有可读取的3–30秒实际时长。");
    if (!Number.isSafeInteger(video.width) || !Number.isSafeInteger(video.height) || video.width! < 700 || video.height! < 700 || video.width! > 4553 || video.height! > 4553 || video.width! * video.height! > 8294400)
      add("assets", "Kling参考视频须有可读取的实际宽高：各边700–4553像素且总像素不超过8294400。");
  }
  if (videos.reduce((sum, video) => sum + (video.durationSeconds ?? 0), 0) > 30) add("assets", "Kling参考视频实际时长合计最多30秒。");
  // Raw URL aliases carry no local probe facts; their original URLs are passed
  // unchanged so the documented supplier-side media probe can validate them.
  const mixed = counts.video > 0;
  if (p.ratio !== undefined && (!["16:9", "9:16", "1:1", "21:9", ...(mixed ? ["auto"] : [])].includes(String(p.ratio)))) add("parameters.aspect_ratio", "Kling比例为16:9、9:16、1:1、21:9，auto仅混合参考可用。");
  for (const key of ["enable_audio", "keep_original_sound"]) if (p[key] !== undefined && p[key] !== false) add(`parameters.${key}`, "Kling当前接口声音开关仅接受JSON布尔值false，不支持true。");
  if (request.assets?.some(a => a.role && a.role !== "reference")) add("assets", "Kling当前专属合同只声明普通参考素材，不能将首尾帧角色静默改为参考图。");
  return issues;
}
export function secureKlingVideoTransport(): RestModelConnectorOverride {
  const response = { taskIdPath: "$.id", taskIdFallbackPaths: ["$.task_id"], statusPath: "$.status", progressPath: "$.progress", errorPath: "$.error.message" };
  return { submit: { path: "/v1/videos", method: "POST", bodyMode: "json", idempotent: false,
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      ...["duration", "ratio", "resolution", "size", "media", "stream", "enable_audio", "keep_original_sound"].map(key => ({ target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` }, omitIfEmpty: true, omitIfUndefined: true }))], response },
    poll: { path: "/v1/videos/{taskId}", method: "GET", bodyMode: "none", response }, pollIntervalMs: 4000,
    statusMap: { queued: "queued", accepted: "queued", in_progress: "running", processing: "running", running: "running", completed: "succeeded", failed: "failed" },
    output: { path: "$.video_url", fallbackPaths: ["$.url", "$.output[0].url"], kind: "video", defaultMimeType: "video/mp4", contentFallback: { path: "/v1/videos/{taskId}/content" } } };
}
