import type { ModelDescriptor, ModelParameterDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";
import { CHUANGXIANG_CURRENT_VIDEO_IDS, chuangxiangVideoCapability, chuangxiangVideoCapabilitySource } from "./chuangxiang-video-capabilities.js";
import { CHUANGXIANG_WAN_VIDEO_IDS, chuangxiangWanVideoModel, isChuangxiangWanVideoModel, normalizeChuangxiangWanVideoParameters, validateChuangxiangWanVideoRequest } from "./chuangxiang-wan-video-contract.js";
export { chuangxiangWanBillingSeconds, isChuangxiangWanVideoModel } from "./chuangxiang-wan-video-contract.js";

export const CHUANGXIANG_VIDEO_DOCS = "https://vapi.chuangxiangai.asia/docs/video";
export const CHUANGXIANG_VIDEO_POLL_INTERVAL_MS = 10_000;
export const CHUANGXIANG_VIDEO_TIMEOUT_MS = 30 * 60_000;
const videoEditFields = ["mode", "video"] as const;
const museFields = [
  { key: "camera_movement", label: "镜头运动", control: "text", valueType: "string" },
  { key: "negative_prompt", label: "负面提示词", control: "text", valueType: "string" },
  { key: "seed", label: "种子", control: "number", valueType: "integer", step: 1 },
  { key: "style", label: "风格", control: "text", valueType: "string" },
] as const;

/** Current official endpoint. A task timeout must be resumed, never resubmitted. */
export function chuangxiangVideoTransport(): RestModelConnectorOverride {
  const response = { taskIdPath: "$.request_id", taskIdFallbackPaths: ["$.id", "$.task_id"], statusPath: "$.status", errorPath: "$.error.message", errorFallbackPaths: ["$.error"], progressPath: "$.progress" };
  return {
    submit: { path: "/v1/videos/generations", method: "POST", bodyMode: "json", idempotent: false,
      mappings: [
        { target: "/model", source: { kind: "request", path: "$.model" } },
        { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
        ...["duration", "resolution", "aspect_ratio", "n", "generate_audio", "reference_image_urls", "reference_videos", "reference_audios", "first_image_url", "last_image_url",
          ...videoEditFields, ...museFields.map(field => field.key),
          "image_url", "image_urls", "images", "video_reference", "video_references", "video_url", "video_urls", "audio_url", "audio_urls", "audio_reference", "audio_references"].map(key => ({ target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` }, omitIfUndefined: true, omitIfEmpty: true })),
      ], response },
    poll: { path: "/v1/videos/generations/{taskId}", method: "GET", bodyMode: "none", response },
    pollIntervalMs: CHUANGXIANG_VIDEO_POLL_INTERVAL_MS,
    statusMap: { queued: "queued", pending: "queued", in_progress: "running", processing: "running", running: "running", completed: "succeeded", done: "succeeded", succeeded: "succeeded", success: "succeeded", failed: "failed", error: "failed", canceled: "cancelled", cancelled: "cancelled", expired: "failed" },
    output: { path: "$.data", fallbackPaths: ["$.video_url", "$.metadata.url", "$.url"], kind: "video", urlPath: "url", urlFallbackPaths: ["video_url"], defaultMimeType: "video/mp4", contentFallback: { path: "/v1/videos/{taskId}/content" } },
  };
}
const exactModels = new Set([
  ...CHUANGXIANG_CURRENT_VIDEO_IDS,
  ...CHUANGXIANG_WAN_VIDEO_IDS,
  "grok-imagine-video", "grok-imagine-video-1.5", "gv3-grok-video-1.5", "kling-3.0", "kling-3.0-pro", "kl1-kling-3.0", "kl2-kling-3.0",
  "wan4-wan3.0", "wan5-wan3.0", "ve1-veo-3.1-fast", "happyhorse-1.1", "mm2-minimax-h3", "mm2-minimax-h3-max", "mm3-minimax-h3-2k", "niulai-pro",
  "sd7-seedance-2.0-720p", "sd7-seedance-2.0-1080p", "sd8-seedance-2.5", "sd8-seedance-2.5-s", "sd15-seedance-2.0", "sd15-seedance-2.5",
  "omni-fast", "omni-fast-no-water", "omni-v2v", "omni-v2v-no-water",
  ...["sd10", "sd11", "sd12", "sd13", "sd14"].flatMap(prefix => prefix === "sd14" ? [`${prefix}-seedance-2.0`]
    : [`${prefix}-seedance-2.0`, `${prefix}-seedance-2.0-fast`, `${prefix}-seedance-2.0-mini`, ...(prefix === "sd12" ? [] : [`${prefix}-seedance-2.5`])]),
]);
export const isChuangxiangVideoModel = (id: string | undefined) => exactModels.has(id ?? "");

/** Public documentation describes capability, never the current Key's entitlement. */
export function isChuangxiangVideoConnection(config: Readonly<Record<string, unknown>> | undefined, model?: string): boolean {
  if (!isChuangxiangVideoModel(model ?? (typeof config?.defaultModel === "string" ? config.defaultModel : undefined)) ||
    (config?.accountKeyGroupId != null ? String(config.accountKeyGroupId) !== "27" : String(config?.accountKeyGroup ?? config?.modelGroup ?? "") !== "视频") || config?.usage === "agent" || config?.usage === "disabled" || config?.supplierArchived === true) return false;
  try {
    const url = new URL(String(config?.baseUrl ?? ""));
    return url.origin === "https://vapi.chuangxiangai.asia" && !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname);
  } catch { return false; }
}

function secondsOptions(id: string): number[] | undefined {
  const published = chuangxiangVideoCapability(id);
  if (published?.durationOptions) return [...published.durationOptions];
  if (published && published.minDuration === published.maxDuration) return [published.minDuration];
  if (published?.defaultDuration !== undefined) return undefined;
  if (id === "sd8-seedance-2.5" || id === "sd8-seedance-2.5-s") return [30];
  if (id === "sd10-seedance-2.5") return [30];
  if (id === "sd10-seedance-2.0-mini") return [5, 10];
  if (id === "sd10-seedance-2.0" || id === "sd10-seedance-2.0-fast") return [5, 10, 15];
  if (id === "ve1-veo-3.1-fast") return [4, 6, 8];
  return undefined;
}

function references(id: string): { images: number; videos: number; audios: number; frames: boolean } | undefined {
  const published = chuangxiangVideoCapability(id);
  if (published) return published;
  if (id === "gv3-grok-video-1.5") return { images: 7, videos: 0, audios: 0, frames: false };
  if (id === "mm3-minimax-h3-2k") return { images: 9, videos: 3, audios: 3, frames: false };
  if (id === "niulai-pro") return { images: 9, videos: 3, audios: 3, frames: true };
  if (id.startsWith("sd7-")) return { images: 5, videos: 3, audios: 3, frames: false };
  if (id === "sd8-seedance-2.5") return { images: 9, videos: 0, audios: 0, frames: false };
  if (id === "sd8-seedance-2.5-s") return { images: 30, videos: 10, audios: 10, frames: false };
  if (id.startsWith("sd15-")) return id.endsWith("2.5") ? { images: 30, videos: 0, audios: 10, frames: false } : { images: 9, videos: 3, audios: 3, frames: false };
  if (id.startsWith("omni-")) return { images: 5, videos: id.startsWith("omni-v2v") ? 2 : 0, audios: 0, frames: id.startsWith("omni-fast") };
  if (id.startsWith("mm2-")) return { images: 9, videos: 3, audios: 3, frames: true };
  if (id === "grok-imagine-video") return { images: 1, videos: 0, audios: 0, frames: false };
  if (id === "grok-imagine-video-1.5") return { images: 7, videos: 0, audios: 0, frames: false };
  if (id === "kling-3.0" || id === "kling-3.0-pro") return { images: id.endsWith("pro") ? 4 : 1, videos: 0, audios: 0, frames: false };
  if (id === "happyhorse-1.1") return { images: 9, videos: 0, audios: 0, frames: false };
  if (id.startsWith("sd10-")) return { images: id.endsWith("2.5") ? 30 : 9, videos: 0, audios: 0, frames: false };
  if (/^sd(?:11|12|14)-/u.test(id)) return id === "sd11-seedance-2.5" ? { images: 30, videos: 10, audios: 10, frames: true } : { images: 9, videos: 3, audios: 3, frames: true };
  if (id.startsWith("sd13-")) return { images: id.endsWith("2.5") ? 30 : 9, videos: id.endsWith("2.5") ? 10 : 3, audios: 0, frames: false };
  if (/^(?:kl1-|kl2-|ve1-)/u.test(id)) return { images: 0, videos: 0, audios: 0, frames: true };
  if (id === "wan4-wan3.0") return { images: 10, videos: 5, audios: 5, frames: true };
  if (id === "wan5-wan3.0") return { images: 0, videos: 0, audios: 0, frames: false };
  return undefined;
}

export function chuangxiangVideoModel(id: string, current?: ModelDescriptor): ModelDescriptor {
  const model = current ?? { id, name: id, operations: ["video.generate", "video.image-to-video"] };
  if (isChuangxiangWanVideoModel(id)) return chuangxiangWanVideoModel(id, model);
  if (!isChuangxiangVideoModel(id)) return model;
  const refs = references(id), durations = secondsOptions(id), published = chuangxiangVideoCapability(id);
  const source = chuangxiangVideoCapabilitySource(id);
  const resolutions = published ? [...published.resolutions] : id === "sd8-seedance-2.5" ? undefined : Array.isArray(model.metadata?.videoSupportedResolutions) ? model.metadata.videoSupportedResolutions.filter((v): v is string => typeof v === "string")
    : model.pricing?.tiers?.filter(tier => tier.dimension === "resolution" && typeof tier.value === "string").map(tier => String(tier.value));
  const existing = (model.parameters ?? []).filter(p => ["duration", "seconds", "resolution", "aspect_ratio"].includes(p.key) && ![...(durations || published ? ["duration", "seconds"] : []), ...(resolutions?.length ? ["resolution"] : [])].includes(p.key));
  const parameters: ModelParameterDescriptor[] = [...existing,
    ...(durations ? [{ key: "duration", label: "视频时长", control: "select" as const, valueType: "integer" as const,
      default: published?.defaultDuration ?? durations[0]!, required: published?.defaultDuration === undefined, options: durations.map(value => ({ label: `${value} 秒`, value })),
      description: "创想当前文档列出的离散秒数；不支持自动时长 -1。" }] : []),
    ...(!durations && !existing.some(p => ["duration", "seconds"].includes(p.key)) ? [{ key: "duration", label: "视频时长", control: "number" as const, valueType: "integer" as const, min: published?.minDuration ?? 1, ...(published ? { max: published.maxDuration, default: published.defaultDuration ?? published.minDuration } : {}), step: 1,
      description: published ? `供应商完整型号范围：${published.minDuration}–${published.maxDuration} 秒。${published.defaultDuration === undefined ? "应用初选下限。" : `省略默认 ${published.defaultDuration} 秒。`}旧超范围值保留，需修改后提交。` : "正整数秒。该型号范围须以视频分组 Key 查询的模型能力为准；当前公开文档未列具体上下限。" }] : []),
    ...(!existing.some(p => p.key === "aspect_ratio") ? [{ key: "aspect_ratio", label: "画面比例", control: "text" as const, valueType: "string" as const, placeholder: "如 16:9",
      description: "可留空。支持的比例范围以该型号实际能力为准，公开文档未提供逐型号完整枚举。" }] : []),
    ...(resolutions?.length ? [{ key: "resolution", label: "输出分辨率", control: "select" as const, valueType: "string" as const,
      default: published?.defaultResolution ?? resolutions[0]!, required: published?.defaultResolution === undefined, options: resolutions.map(value => ({ label: value, value })), description: published?.defaultResolution ? `供应商默认 ${published.defaultResolution}。` : "供应商完整型号的分辨率枚举；应用初选第一项。" }] : []),
    { key: "n", label: "生成数量", control: "number", valueType: "integer", min: 1, max: 1, default: 1 },
    ...(chuangxiangVideoSupportsAudio(id) ? [{ key: "generate_audio", label: "生成声音", control: "select" as const, valueType: "boolean" as const,
      options: [{ value: true, label: "生成" }, { value: false, label: "不生成" }], description: "省略时使用供应商默认行为。" }] : []),
    ...(published?.supportsMuseControls ? museFields : []),
    ...(published?.supportsVideoEditing ? [
      { key: "mode", label: "视频模式", control: "select" as const, valueType: "string" as const,
        options: [{ value: "", label: "生成" }, { value: "edit", label: "编辑" }, { value: "extend", label: "续写" }],
        description: "编辑或续写需指定原视频。未填写原视频链接时使用一段画布参考视频。" },
      { key: "video", label: "编辑或续写原视频链接", control: "text" as const, valueType: "string" as const,
        description: "公网 HTTPS 原视频链接。已附一段参考视频时可留空。" },
    ] : []),
  ];
  return { ...model, parameters, operations: refs ? refs.images > 0 || refs.frames ? ["video.generate", "video.image-to-video"] : ["video.generate"] : model.operations, outputKinds: ["video"],
    ...(refs ? { inputKinds: ["text", ...(refs.images > 0 || refs.frames ? ["image" as const, "image[]" as const] : []), ...(refs.videos ? ["video" as const, "video[]" as const] : []), ...(refs.audios ? ["audio" as const, "audio[]" as const] : [])],
      limits: { ...model.limits, maxInputImages: refs.images + (refs.frames ? published?.supportsLastFrame === false ? 1 : 2 : 0), maxInputVideos: refs.videos, maxInputAudios: refs.audios,
        ...(published?.maxAssets === undefined ? {} : { maxInputAssets: published.maxAssets }),
        ...(id === "mm3-minimax-h3-2k" ? { maxInputAssets: 10, maxTotalInputVideoDurationSeconds: 15 } : {}) } } : {}),
    metadata: { ...model.metadata, documentationUrl: CHUANGXIANG_VIDEO_DOCS, remoteMediaUrlsOnly: true, operationsSource: "declared", outputKindsSource: "declared", catalogCapability: "video",
      chuangxiangVideoContractCheckedAt: published ? source.docsSampledAt : "2026-10-07", videoPollingTimeoutMs: CHUANGXIANG_VIDEO_TIMEOUT_MS,
      ...(published ? { videoSupportedResolutions: [...published.resolutions], videoMinDuration: published.minDuration, videoMaxDuration: published.maxDuration,
        ...(published.defaultDuration === undefined ? {} : { videoSupplierDefaultDuration: published.defaultDuration }),
        videoCapabilitySource: source, videoResolutionParameterUnsupported: published.resolutions.length === 0,
        videoServerTimeoutPolicy: { defaultMinutes: 10, priceGreaterThanCny10Minutes: 15, exactlyCny10Minutes: 10,
          sourceUrl: source.docsUrl, note: "服务端任务期限；本地轮询等待上限独立，网络超时只恢复原任务。" } } : {}),
      ...(id === "sd8-seedance-2.5-s" ? { videoSupportedResolutions: ["720p"], videoMinDuration: 30, videoMaxDuration: 30,
        videoResolutionParameterUnsupported: false } : {}),
      ...(refs ? { videoReferenceImageLimit: refs.images, videoReferenceVideoLimit: refs.videos, videoReferenceAudioLimit: refs.audios, videoSupportsFirstLastFrames: refs.frames,
        supportsFirstLastFrames: refs.frames, supportsLastFrame: published?.supportsLastFrame ?? refs.frames, videoSupportsLastFrame: published?.supportsLastFrame ?? refs.frames,
        allowFrameMediaMix: published?.allowFrameMediaMix ?? (refs.frames && !id.startsWith("sd14-") && !id.startsWith("omni-fast") && id !== "niulai-pro"),
        // SD12 permits audio with a reference image OR video. Its exact
        // conditional rule lives in validateChuangxiangVideoRequest.
        requiresImageWithAudio: id === "niulai-pro", framePairRequired: published?.framePairRequired ?? (id.startsWith("omni-fast") || id.startsWith("sd16-")),
        ...(published?.maxAssets === undefined ? {} : { videoReferenceTotalLimit: published.maxAssets }),
        ...(published?.requiresVideo ? { requiresReferenceVideo: true } : {}),
        ...(id === "mm3-minimax-h3-2k" ? { referenceVideoObjects: true, maxTotalInputVideoDurationSeconds: 15, maxInputAssets: 10 } : {}),
        } : {}) },
  };
}

export function applyChuangxiangCurrentVideoCapabilities(connection: { provider: string; config: Readonly<Record<string, unknown>> }, model: ModelDescriptor): ModelDescriptor {
  const config = connection.config;
  const unavailable = ["empty", "unauthorized"].includes(String(config.modelScanStatus)) ||
    Array.isArray(config.scannedModelIds) && !config.scannedModelIds.includes(model.id);
  return !unavailable && ["rest", "openai"].includes(connection.provider) && isChuangxiangVideoConnection(config, model.id) && model.metadata?.canvasRunnable !== false ? chuangxiangVideoModel(model.id, model) : model;
}

const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
function chuangxiangVideoSupportsAudio(id: string): boolean {
  const published = chuangxiangVideoCapability(id);
  if (published?.supportsAudioGeneration !== undefined) return published.supportsAudioGeneration;
  return ["kling-3.0", "kling-3.0-pro", "sd13-seedance-2.0", "sd13-seedance-2.0-fast", "sd13-seedance-2.0-mini", "sd13-seedance-2.5",
    "sd16-seedance-2.0", "sd16-seedance-2.0-fast", "sd16-seedance-2.0-mini"].includes(id);
}
const publicHttps = (value: unknown): boolean => {
  if (typeof value !== "string") return false;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password &&
    !/^(?:localhost$|127\.|0\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[(?:::1\]|f[cd][\da-f]*:|fe80:))/iu.test(url.hostname) && !url.hostname.endsWith(".local") && !/^\/v1\/files(?:\/|$)/u.test(url.pathname); } catch { return false; }
};

/** Normalize canvas assets into the documented wire fields; no network or generation. */
export function normalizeChuangxiangVideoParameters(request: NormalizedRequest): Record<string, unknown> {
  if (isChuangxiangWanVideoModel(request.model)) return normalizeChuangxiangWanVideoParameters(request);
  const p = { ...request.parameters };
  if (p.duration === undefined && p.seconds !== undefined) p.duration = p.seconds;
  delete p.seconds;
  p.n ??= 1;
  const videoEditing = chuangxiangVideoCapability(request.model ?? "")?.supportsVideoEditing;
  if (videoEditing && p.mode === "") delete p.mode;
  if (videoEditing && p.video === "") delete p.video;
  const attachedVideos = (request.assets ?? []).filter(asset => asset.kind === "video" && (!asset.role || asset.role === "reference"));
  const editSource = videoEditing && (p.mode === "edit" || p.mode === "extend") && p.video === undefined && attachedVideos.length === 1
    ? attachedVideos[0] : undefined;
  if (editSource) p.video = editSource.url;
  const fields = { image: "reference_image_urls", video: "reference_videos", audio: "reference_audios" } as const;
  for (const kind of ["image", "video", "audio"] as const) {
    const explicit = array(p[fields[kind]]);
    const supplied = new Set(explicit.map(value => typeof value === "object" && value !== null ? (value as Record<string, unknown>).url : value));
    const urls = [...explicit, ...(request.assets ?? []).filter(a => a.kind === kind && (!a.role || a.role === "reference") &&
      !(videoEditing && kind === "video" && p.mode !== undefined && a.url === p.video) && !supplied.has(a.url)).map(a => kind === "video" && request.model === "mm3-minimax-h3-2k" ? { url: a.url, duration: (a as typeof a & { durationSeconds?: number }).durationSeconds } : a.url)];
    if (urls.length) p[fields[kind]] = [...new Set(urls)];
  }
  for (const [role, field] of [["firstFrame", "first_image_url"], ["lastFrame", "last_image_url"]] as const) {
    const asset = request.assets?.find(a => a.role === role);
    if (asset && p[field] === undefined) p[field] = asset.url;
  }
  return p;
}

export function validateChuangxiangVideoRequest(request: NormalizedRequest): ValidationIssue[] {
  if (!isChuangxiangVideoModel(request.model)) return [];
  if (isChuangxiangWanVideoModel(request.model)) return validateChuangxiangWanVideoRequest(request);
  const p = normalizeChuangxiangVideoParameters(request), id = request.model!, refs = references(id), issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  if (!request.operation.startsWith("video.")) add("operation", "此创想型号只支持视频生成。");
  if (p.n !== 1) add("parameters.n", "创想视频每次请求只能生成一个任务（n=1）。");
  if (request.parameters?.seconds !== undefined && request.parameters.duration !== undefined && request.parameters.seconds !== request.parameters.duration) add("parameters.duration", "duration 与 seconds 必须一致，避免发送歧义时长。");
  const durations = secondsOptions(id);
  const published = chuangxiangVideoCapability(id);
  if (p.duration !== undefined && (typeof p.duration !== "number" || !Number.isInteger(p.duration) || p.duration < 1 || (durations && !durations.includes(p.duration)))) add("parameters.duration", durations ? `该型号只支持 ${durations.join(" / ")} 秒。` : "视频时长必须是正整数秒，不支持 -1。");
  if (durations && p.duration === undefined && published?.defaultDuration === undefined) add("parameters.duration", `请选择 ${durations.join(" / ")} 秒。`);
  if (published && typeof p.duration === "number" && (p.duration < published.minDuration || p.duration > published.maxDuration))
    add("parameters.duration", `该完整型号时长范围为 ${published.minDuration}–${published.maxDuration} 秒；请修改原值后提交。`);
  if (published && p.resolution !== undefined && !published.resolutions.includes(String(p.resolution)))
    add("parameters.resolution", published.resolutions.length ? `该完整型号只支持 ${published.resolutions.join(" / ")}。` : "该型号未提供分辨率输入，请移除旧值后提交。");
  const allowedFields = ["duration", "resolution", "aspect_ratio", "n", "reference_image_urls", "reference_videos", "reference_audios",
    "first_image_url", "last_image_url", ...(chuangxiangVideoSupportsAudio(id) ? ["generate_audio"] : []),
    ...(published?.supportsVideoEditing ? videoEditFields : []), ...(published?.supportsMuseControls ? museFields.map(field => field.key) : [])];
  for (const key of Object.keys(p)) if (!allowedFields.includes(key)) add(`parameters.${key}`, `创想公开视频合同未声明参数 ${key}。`);
  if (published?.supportsVideoEditing) {
    if (p.mode !== undefined && p.mode !== "edit" && p.mode !== "extend") add("parameters.mode", "视频模式须选择生成、编辑或续写。");
    if (p.mode !== undefined ? !publicHttps(p.video) : p.video !== undefined) add("parameters.video", "编辑和续写须同时填写模式与公网 HTTPS 原视频。");
  }
  if (published?.supportsMuseControls) for (const field of museFields) {
    const value = p[field.key];
    if (value !== undefined && (field.valueType === "integer" ? typeof value !== "number" || !Number.isSafeInteger(value) : typeof value !== "string"))
      add(`parameters.${field.key}`, `${field.label}须为${field.valueType === "integer" ? "整数" : "文本"}。`);
  }
  if (p.generate_audio !== undefined && typeof p.generate_audio !== "boolean") add("parameters.generate_audio", "生成声音须为布尔值。");
  if (id === "sd8-seedance-2.5-s" && p.resolution !== undefined && p.resolution !== "720p") add("parameters.resolution", "SD8 2.5 S 只支持 720p。");
  const counts: Record<string, number> = {};
  for (const [field, limit] of [["reference_image_urls", refs?.images], ["reference_videos", refs?.videos], ["reference_audios", refs?.audios]] as const) {
    const urls = array(p[field]); counts[field] = urls.length;
    if (p[field] !== undefined && !Array.isArray(p[field])) add(`parameters.${field}`, "参考素材必须是 HTTPS URL 数组。");
    if (limit !== undefined && urls.length > limit) add(`parameters.${field}`, limit === 0 ? "该型号不支持此类参考素材。" : `该型号最多接受 ${limit} 个此类参考素材。`);
    if (field === "reference_videos" && id === "mm3-minimax-h3-2k") {
      let totalSeconds = 0;
      for (const item of urls) {
        const video = typeof item === "object" && item !== null ? item as Record<string, unknown> : {};
        if (!publicHttps(video.url) || typeof video.duration !== "number" || !Number.isFinite(video.duration) || video.duration <= 0) add(`parameters.${field}`, "MM3 每段参考视频必须是 {url, duration}，duration 为实际正数秒。");
        else totalSeconds += video.duration;
      }
      if (totalSeconds > 15) add(`parameters.${field}`, "MM3 参考视频总时长不能超过 15 秒。");
    } else if (urls.some(url => !publicHttps(url))) add(`parameters.${field}`, "参考素材必须是公网 HTTPS 链接，不能使用本地路径、内嵌数据或 /v1/files。");
  }
  const first = p.first_image_url !== undefined, last = p.last_image_url !== undefined;
  for (const role of ["firstFrame", "lastFrame"] as const) if ((request.assets ?? []).filter(asset => asset.role === role).length > 1) add("assets", "首帧和尾帧分别只能提供一张图片。");
  for (const field of ["first_image_url", "last_image_url"] as const) if (p[field] !== undefined && !publicHttps(p[field])) add(`parameters.${field}`, "首尾帧必须使用公网 HTTPS 图片链接。");
  if (refs?.frames === false && (first || last)) add("assets", "该型号不支持首尾帧。");
  if (published?.supportsLastFrame === false && last) add("assets", "该型号不支持尾帧。");
  if (last && !first) add("assets", "尾帧必须搭配首帧。");
  const referenceCount = Object.values(counts).reduce((sum, n) => sum + n, 0);
  if (id === "grok-imagine-video-1.5" && p.resolution === "1080p" && (counts.reference_image_urls ?? 0) > 1) add("assets", "此型号1080p仅接受一张参考图；请明确调整素材，程序不会静默丢图。");
  if ((published?.allowFrameMediaMix === false || id.startsWith("sd14-") || id.startsWith("omni-fast") || id === "niulai-pro") && (first || last) && referenceCount) add("assets", "该型号首尾帧不能与参考素材数组混用。");
  if (published?.maxAssets !== undefined && referenceCount > published.maxAssets) add("assets", `该型号参考素材合计最多 ${published.maxAssets} 个。`);
  if (id === "mm3-minimax-h3-2k" && referenceCount > 10) add("assets", "MM3 所有参考素材合计不能超过 10 个。");
  if (id === "niulai-pro" && counts.reference_audios && !counts.reference_image_urls) add("assets", "牛来 Pro 参考音频必须搭配至少一张参考图。");
  if (published?.audioRequiresVisualReference && counts.reference_audios && !(counts.reference_image_urls || counts.reference_videos)) add("assets", "该型号的参考音频必须搭配参考图或视频。");
  if ((published?.framePairRequired ?? (id.startsWith("omni-fast") || id.startsWith("sd16-"))) && first !== last) add("assets", "该型号的首尾帧必须成对提供。");
  if (published?.requiresVideo && !counts.reference_videos) add("assets", "该型号必须提供至少一个参考视频。");
  if (id.startsWith("sd12-") && counts.reference_audios && (!(counts.reference_image_urls || counts.reference_videos) || first)) add("assets", "SD12 音频须搭配参考图或视频，且不能与首帧混用。");
  for (const asset of request.assets ?? []) if (!publicHttps(asset.url) || asset.kind === "image" && asset.role === "mask" || asset.role && asset.role !== "reference" && asset.kind !== "image") add("assets", "创想视频素材需要兼容角色及公网 HTTPS 链接。");
  return issues;
}
