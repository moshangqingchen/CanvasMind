import type { ModelDescriptor, ModelParameterDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import { novemberVideoContracts } from "./cangyuan-video-contracts-november.js";
import { decemberVideoContracts } from "./cangyuan-video-contracts-december.js";
import { CANGYUAN_CURRENT_VIDEO_CONTRACTS } from "./cangyuan-video-contract-data.js";
import type { RestModelConnectorOverride, RestRequestMapping } from "./rest.js";
import { cangyuanResultRetention } from "./cangyuan-result-retention.js";

export const isCangyuanVideoModel = (id: string | undefined): boolean => !!CANGYUAN_CURRENT_VIDEO_CONTRACTS[id ?? ""];
export function isCangyuanVideoRequest(model: string | undefined, baseUrl?: string): boolean {
  if (!isCangyuanVideoModel(model)) return false;
  try { return new URL(baseUrl ?? "").origin === "https://ai.cangyuansuanli.cn"; } catch { return false; }
}

/** Exact native catalog IDs whose current official contracts were rechecked. */
export function isCangyuanNativeSeedanceRequest(model: string | undefined, baseUrl?: string): boolean {
  return ["doubao-seedance-2-0-260128", "doubao-seedance-2-0-fast-260128", "doubao-seedance-2-5-260628", "doubao-seedance-2-0-mini-260615"].includes(model ?? "") &&
    isCangyuanVideoRequest(model, baseUrl);
}

const labels: Record<string, string> = { duration: "视频时长", aspect_ratio: "画面比例", resolution: "输出分辨率", generate_audio: "生成声音", seed: "随机种子", face_mode: "人脸代审核", camera_movement: "镜头运动",
  prompt_extend: "改写提示词", watermark: "添加水印", file_url: "参考文件 HTTPS 地址", link_url: "参考网页 HTTPS 地址",
  mode: "生成模式", video: "源视频 HTTPS 地址", script: "剧本", script_url: "剧本 HTTPS 地址", storyboard: "分镜表", character_bible: "人设说明", negative_prompt: "负面提示", style: "画风", style_preset: "画风预设", custom_style: "自定义画风", skill_preset: "运镜预设", custom_skill: "自定义运镜", mute_voice: "人物静音" };
const sd10ReferenceModels = new Set(["sd10-seedance-2.0", "sd10-seedance-2.5"]);
const sd18 = "sd18-seedance-2.5";
/** Per-model field contracts supplement a live inventory; they never add model IDs or grant access. */
export function cangyuanVideoModel(model: ModelDescriptor): ModelDescriptor {
  const c = CANGYUAN_CURRENT_VIDEO_CONTRACTS[model.id];
  if (!c) return model;
  const parameters: ModelParameterDescriptor[] = c.parameters.flatMap(p => {
    const toggle = p.valueType === "boolean" || p.valueType !== "string" && (p.key === "generate_audio" || p.key === "face_mode");
    const numeric = p.valueType === "integer" || p.valueType === "number" || p.key === "duration" || p.key === "seed" && p.valueType !== "string";
    const choices = p.values ?? p.suggestions;
    return [{ key: p.key, label: labels[p.key] ?? p.key, control: toggle ? "toggle" : numeric && !p.values?.length ? "number" : choices?.length ? "select" : "text",
      valueType: toggle ? "boolean" : numeric ? p.valueType === "number" ? "number" : "integer" : "string", description: p.description,
      ...(p.required ? { required: true } : {}), ...(!p.values?.length ? { allowCustomValue: true } : {}),
      ...(p.suggestedDefault !== undefined && typeof p.suggestedDefault === "number" &&
        (p.min !== undefined && p.suggestedDefault < p.min || p.max !== undefined && p.suggestedDefault > p.max || p.values?.length && !p.values.includes(p.suggestedDefault))
        ? {} : p.default !== undefined ? { default: p.default } : decemberVideoContracts[model.id] && !p.required ? {} : p.values?.length ? { default: p.values[0]! } : p.min !== undefined ? { default: p.min } : {}),
      ...(choices?.length ? { options: [...(p.key === "mode" && p.default === "" ? [{ label: "自动生成", value: "" }] : []), ...choices.map(value => ({ label: p.key === "duration" ? `${value} 秒` : value === "fixed" ? "固定镜头" : value === "auto" && p.key === "camera_movement" ? "自动运镜" : value === "edit" ? "编辑" : value === "extend" ? "续写" : String(value), value }))] } : {}),
      ...(p.key === "aspect_ratio" && c.aspectRatioByResolution ? { constraints: Object.entries(c.aspectRatioByResolution).map(([resolution, ratios]) => ({
        when: [{ parameter: "resolution", values: [resolution] }], options: ratios.map(value => ({ label: value, value })), allowCustomValue: false,
      })) } : {}),
      ...(model.id === sd18 && p.key === "video" ? { visibleWhen: [{ parameter: "mode", values: ["edit", "extend"] }] } : {}),
      ...(model.id === "sd10-seedance-2.5" && p.key === "duration" ? { constraints: [{ when: [{ parameter: "resolution", values: ["720p"] }], max: 12 }] } : {}),
      ...(numeric ? { step: 1, ...(p.min === undefined ? p.key === "seed" ? /非负/u.test(p.description) ? { min: 0 } : {} : { min: 1 } : { min: p.min }), ...(p.max === undefined ? {} : { max: p.max }) } : {}),
    }];
  });
  const images = c.references.images ?? model.limits?.maxInputImages, videos = c.references.videos ?? model.limits?.maxInputVideos, audios = c.references.audios ?? model.limits?.maxInputAudios;
  const imageInput = images === undefined ? c.fields.includes("reference_image_urls") || c.frames : images > 0 || c.frames;
  const operations: ModelDescriptor["operations"] = c.requiresReferenceImage ? ["video.image-to-video"]
    : imageInput ? ["video.generate", "video.image-to-video"] : ["video.generate"];
  const metadata = { ...model.metadata };
  for (const key of ["videoFixedResolution", "videoContractWarnings", "videoFrameInputDescription", "allowFrameAudioMix"])
    delete metadata[key];
  return { ...model, parameters, operations, outputKinds: ["video"],
    inputKinds: ["text", ...(imageInput ? ["image" as const, "image[]" as const] : []), ...((videos === undefined ? c.fields.includes("reference_videos") : videos > 0) ? ["video" as const, "video[]" as const] : []), ...((audios === undefined ? c.fields.includes("reference_audios") : audios > 0) ? ["audio" as const, "audio[]" as const] : [])],
    limits: { ...model.limits, ...(images === undefined ? {} : { maxInputImages: c.frames && !c.allowFrameMediaMix ? Math.max(images, c.supportsLastFrame === false ? 1 : 2) : images + (c.frames ? c.supportsLastFrame === false ? 1 : 2 : 0) }), ...(videos === undefined ? {} : { maxInputVideos: videos }), ...(audios === undefined ? {} : { maxInputAudios: audios }),
      ...(c.maxInputAssets ? { maxInputAssets: c.maxInputAssets } : {}), ...(c.maxPromptCharacters ? { maxPromptCharacters: c.maxPromptCharacters } : {}),
      ...(c.maxTotalInputVideoDurationSeconds ? { maxTotalInputVideoDurationSeconds: c.maxTotalInputVideoDurationSeconds } : {}),
      ...(c.maxInputVideoDurationSeconds ? { maxInputVideoDurationSeconds: c.maxInputVideoDurationSeconds } : {}),
      ...(c.maxInputAudioDurationSeconds ? { maxInputAudioDurationSeconds: c.maxInputAudioDurationSeconds } : {}),
      ...(model.id.startsWith("omni-v2v") ? { requiresInputVideo: true } : {}),
      ...(c.requiresReferenceImage ? { requiresInputImage: true } : {}) },
    metadata: { ...metadata, modality: "video", operationsSource: "declared", outputKindsSource: "declared", catalogCapability: "video", documentationUrl: c.sourceUrl ?? `https://ai.cangyuansuanli.cn/docs-static/models/${model.id}.json`,
      cangyuanVideoContractCheckedAt: c.checkedAt ?? "2026-10-07", videoContractFields: [...c.fields], payloadBuilder: "seedance-flat", remoteMediaUrlsOnly: true,
      resultRetention: cangyuanResultRetention("https://ai.cangyuansuanli.cn", "video"),
      videoContractDocumentSha256: c.sourceSha256, videoContractSourceLastReviewed: c.sourceLastReviewed,
      ...(c.sourceStatus ? { videoContractSourceStatus: c.sourceStatus } : {}),
      ...(c.nativePolicy ? { nativePolicy: c.nativePolicy } : {}),
      ...(c.durationByReferenceImages ? { durationByReferenceImages: c.durationByReferenceImages } : {}),
      ...(c.requiresVisualWithAudio ? { requiresVisualWithAudio: true } : {}),
      ...(c.facePolicy ? { facePolicy: c.facePolicy } : {}), ...(c.fixedResolution ? { videoFixedResolution: c.fixedResolution } : {}),
      ...(c.warnings?.length || c.frameDescription ? { videoContractWarnings: [...(c.warnings ?? []), ...(c.frameDescription ? [c.frameDescription] : [])] } : {}),
      supportsFirstLastFrames: c.frames, videoSupportsFirstLastFrames: c.frames, supportsLastFrame: c.supportsLastFrame ?? c.frames,
      videoSupportsLastFrame: c.supportsLastFrame ?? c.frames, framePairRequired: c.framePairRequired, allowFrameMediaMix: c.allowFrameMediaMix,
      ...(c.frameDescription ? { videoFrameInputDescription: c.frameDescription } : {}), ...(c.allowFrameAudioMix !== undefined ? { allowFrameAudioMix: c.allowFrameAudioMix } : {}),
      videoReferenceImageLimit: images, videoReferenceVideoLimit: videos, videoReferenceAudioLimit: audios,
      requiresImageWithAudio: c.requiresImageWithAudio ?? false, referenceVideoObjects: c.videoObjects ?? false,
      referenceMimeTypes: c.inputMimeTypes, maxInputBytes: c.maxInputBytes, maxInputDimensions: c.maxInputDimensions,
      referenceNeedsDuration: !!(c.videoObjects || c.referenceWithinOutputDuration || c.maxTotalInputVideoDurationSeconds || c.maxOutputAndInputVideoDurationSeconds || c.maxTotalInputAudioDurationSeconds || c.maxInputVideoDurationSeconds || c.maxInputAudioDurationSeconds || c.minOutputVideoExtensionSeconds),
      minInputVideoDurationSeconds: c.minInputVideoDurationSeconds, minTotalInputVideoDurationSeconds: c.minTotalInputVideoDurationSeconds,
      maxOutputAndInputVideoDurationSeconds: c.maxOutputAndInputVideoDurationSeconds,
      durationMaxWithReferenceVideo: c.durationMaxWithReferenceVideo,
      maxTotalInputAudioDurationSeconds: c.maxTotalInputAudioDurationSeconds,
      ...(model.id.startsWith("doubao-seedance-") ? { billingIncludesInputDuration: true, priceContractWarning: "按视频 token 用量计费，有参考视频与无参考视频费率不同；实际 token 未返回前无法按所选秒数推算总额。" } : {}),
      ...(c.approximateDurationSeconds ? { approximateVideoDurationSeconds: c.approximateDurationSeconds } : {}), videoPollingTimeoutMs: 1_800_000 },
  };
}

/** Current contracts also repair stale saved transports during submission. */
export function cangyuanVideoTransport(id: string): RestModelConnectorOverride | undefined {
  const c = CANGYUAN_CURRENT_VIDEO_CONTRACTS[id]; if (!c) return undefined;
  const mappings: RestRequestMapping[] = [
    { target: "/model", source: { kind: "request", path: "$.model" } },
    { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
    ...c.fields.map(field => ({ target: `/${field}`, source: { kind: "request" as const, path: `$.parameters.${field}` }, omitIfUndefined: true, omitIfEmpty: true })),
  ];
  return { pollIntervalMs: 5_000,
    submit: { path: "/v1/videos", method: "POST", bodyMode: "json", headers: { Connection: "close" }, mappings,
      response: { taskIdPath: "$.id", taskIdFallbackPaths: ["$.task_id", "$.request_id"], statusPath: "$.status", errorPath: "$.error.message", progressPath: "$.progress" } },
    poll: { path: "/v1/videos/{taskId}", method: "GET", bodyMode: "none", headers: { Connection: "close" }, response: { statusPath: "$.status", errorPath: "$.error.message", progressPath: "$.progress" } },
    output: { path: "$.video_url", fallbackPaths: ["$.data[*]", "$.metadata.video_url", "$.metadata.url", "$.url"], kind: "video", urlPath: "url", urlFallbackPaths: ["video_url"], defaultMimeType: "video/mp4" },
  };
}

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
// These newly published contracts expressly expose reference images and no
// first/last-frame mode. Keep stored frame roles intact for validation instead
// of applying the older Grok reference-image compatibility mapping.
const recheckedReferenceOnly = ["sd8-seedance-2.5-s", "seedance-2.0", "sd16-seedance-2.0", "sd17-seedance-2.0", "grok-imagine-video"];
const referenceImageContracts = new Set([...recheckedReferenceOnly, ...Object.keys(novemberVideoContracts), "sd17-seedance-2.5-5", "sd17-seedance-2.5-6", "sd17-seedance-2.5-7", "sd17-seedance-2.5-8", ...sd10ReferenceModels, "seedance-2.5-s", "gf1-gemini-omni-flash", "sd16-seedance-2.5-4", "sd8-seedance-2.5", "sd8-seedance-2.0-mini", "mm4-minimax-h3", "sd8-seedance-2.5-n", "sd15-seedance-2.5-2", "sd16-seedance-2.5-2", "sd16-seedance-2.5-3", "sd17-seedance-2.5-3", "sd17-seedance-2.0-4", "sd17-seedance-2.5-4", "sd7-seedance-2.0-720p", "sd7-seedance-2.0-1080p", "kling-o3"]);
/** Also repairs the formerly saved audio alias without emitting undocumented fields. */
export function normalizeCangyuanVideoParameters(request: NormalizedRequest): Record<string, unknown> {
  const c = CANGYUAN_CURRENT_VIDEO_CONTRACTS[request.model ?? ""], p = { ...request.parameters };
  if (!c) return p;
  if (request.model === "wan3.0-video") {
    if (typeof p.resolution === "string" && /^(480|720|1080)p$/u.test(p.resolution)) p.resolution = p.resolution.toUpperCase();
    if (p.file_url === "") delete p.file_url;
    if (p.link_url === "") delete p.link_url;
    if ((p.file_url !== undefined || p.link_url !== undefined) && p.prompt_extend === undefined) p.prompt_extend = true;
  }
  if (p.duration === undefined && p.seconds !== undefined) p.duration = p.seconds;
  delete p.seconds;
  if (c.fields.includes("generate_audio") && p.generate_audio === undefined && p.audio !== undefined) p.generate_audio = p.audio;
  if (c.fields.includes("generate_audio") || !["sd16-seedance-2.0", "seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini"].includes(request.model ?? ""))
    delete p.audio;
  if (request.model === sd18 && p.mode === "") delete p.mode;
  const sourceVideo = request.model === sd18 && (p.mode === "edit" || p.mode === "extend") && !p.video
    ? request.assets?.find(asset => asset.kind === "video" && (!asset.role || asset.role === "reference")) : undefined;
  if (sourceVideo?.url) p.video = sourceVideo.url;
  const legacyFirstFrameReference = !decemberVideoContracts[request.model ?? ""] && !referenceImageContracts.has(request.model ?? "") && !c.frames && c.fields.includes("reference_image_urls");
  for (const [kind, field] of [["image", "reference_image_urls"], ["video", "reference_videos"], ["audio", "reference_audios"]] as const) {
    const explicit = list(p[field]);
    const supplied = new Set(explicit.map(value => typeof value === "object" && value !== null ? (value as Record<string, unknown>).url : value));
    const values = [...explicit, ...(request.assets ?? []).filter(a => a !== sourceVideo && a.kind === kind && (!a.role || a.role === "reference" || kind === "image" && a.role === "firstFrame" && legacyFirstFrameReference) && !supplied.has(a.url)).map(a => kind === "video" && c.videoObjects ? { url: a.url, duration: a.durationSeconds } : a.url)];
    if (values.length) p[field] = [...new Set(values)];
  }
  for (const [role, field] of [["firstFrame", "first_image_url"], ["lastFrame", "last_image_url"]] as const) {
    const asset = request.assets?.find(a => a.role === role); if (asset && p[field] === undefined && !(role === "firstFrame" && legacyFirstFrameReference)) p[field] = asset.url;
  }
  if (request.model === "mm5-minimax-h3" && p.first_image_url !== undefined) delete p.aspect_ratio;
  delete p.n;
  return p;
}

export function validateCangyuanVideoRequest(request: NormalizedRequest): ValidationIssue[] {
  const c = CANGYUAN_CURRENT_VIDEO_CONTRACTS[request.model ?? ""];
  if (!c) return [];
  const p = normalizeCangyuanVideoParameters(request), issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  for (const asset of request.assets ?? []) {
    if (asset.role && !["reference", "firstFrame", "lastFrame"].includes(asset.role) ||
      (asset.role === "firstFrame" || asset.role === "lastFrame") && asset.kind !== "image") add("assets", "视频素材角色必须与原文件类型匹配；蒙版或未知角色不能转成参考素材。");
  }
  for (const [role, field] of [["firstFrame", "first_image_url"], ["lastFrame", "last_image_url"]] as const) {
    const selected = request.assets?.filter(asset => asset.role === role) ?? [];
    if (selected.length > 1) add("assets", "每个首尾帧角色只能指定一张原图，不能丢弃多余素材。");
    if (selected.length && request.parameters?.[field] !== undefined && request.parameters[field] !== selected[0]!.url)
      add(`parameters.${field}`, "已保存的首尾帧链接与所选原图不一致，请明确选择；原值保留。");
  }
  if (!request.operation.startsWith("video.")) add("operation", "此沧元型号只支持视频生成。");
  if (request.parameters?.n !== undefined && request.parameters.n !== 1) add("parameters.n", "沧元视频每次只能创建一个任务。");
  for (const key of Object.keys(p)) if (!c.fields.includes(key)) add(`parameters.${key}`, `该型号官方合同未声明参数 ${key}。`);
  for (const d of c.parameters) {
    const value = p[d.key]; if (value === undefined) { if (d.required) add(`parameters.${d.key}`, "请填写该型号的必填参数。"); continue; }
    if (d.values?.length && !d.values.includes(value as string | number)) add(`parameters.${d.key}`, `请选择该型号支持的 ${d.values.join(" / ")}。`);
    if ((d.key === "duration" || d.key === "seed" && d.valueType !== "string") && (typeof value !== "number" || !Number.isInteger(value) || (d.min !== undefined && value < d.min) || (d.key === "duration" && value < 1) || (d.key === "seed" && /非负/u.test(d.description) && value < 0) || (d.max !== undefined && value > d.max))) add(`parameters.${d.key}`, "请输入该型号合法范围内的整数。");
    if (d.valueType !== "string" && ["generate_audio", "face_mode"].includes(d.key) && typeof value !== "boolean") add(`parameters.${d.key}`, "此开关必须为布尔值。");
    if (d.valueType === "string" && typeof value !== "string") add(`parameters.${d.key}`, "此参数必须为字符串。");
    if (d.valueType === "boolean" && !["generate_audio", "face_mode"].includes(d.key) && typeof value !== "boolean") add(`parameters.${d.key}`, "此开关必须为布尔值。");
  }
  const allowedRatios = typeof p.resolution === "string" ? c.aspectRatioByResolution?.[p.resolution] : undefined;
  if (allowedRatios && typeof p.aspect_ratio === "string" && !allowedRatios.includes(p.aspect_ratio)) add("parameters.aspect_ratio", `此分辨率支持的画面比例为 ${allowedRatios.join(" / ")}。`);
  if (typeof p.aspect_ratio === "string" && c.forbiddenAspectRatios?.includes(p.aspect_ratio)) add("parameters.aspect_ratio", "此型号不支持该画面比例。");
  if (typeof p.resolution === "string" && c.forbiddenResolutionValues?.includes(p.resolution.trim().toLowerCase())) add("parameters.resolution", "该型号明确禁止此分辨率。");
  if (c.requiresReferenceImage && !list(p.reference_image_urls).length) add("assets", "此型号需要提供参考图。");
  if (c.durationByReferenceImages && typeof p.duration === "number") {
    const references = list(p.reference_image_urls).length > 0;
    const allowed = references ? c.durationByReferenceImages.with : c.durationByReferenceImages.without;
    if (!allowed.includes(p.duration)) add("parameters.duration", `${references ? "使用参考图时" : "未使用参考图时"}请选择 ${allowed.join(" / ")} 秒。`);
  }
  if (c.requiresReferenceMedia && !list(p.reference_image_urls).length && !list(p.reference_videos).length && !list(p.reference_audios).length && p.first_image_url === undefined) add("assets", "此型号需要提供参考素材。");
  if (c.durationMaxWithReferenceVideo !== undefined && list(p.reference_videos).length && typeof p.duration === "number" && p.duration > c.durationMaxWithReferenceVideo)
    add("parameters.duration", `此型号带参考视频时，出片时长最多 ${c.durationMaxWithReferenceVideo} 秒。`);
  if (request.model === "niulai-pro" && p.duration === undefined) add("parameters.duration", "牛来 Pro 必须填写 4–15 秒的时长。");
  const assetUrl = (value: unknown) => {
    if (typeof value !== "string") return false;
    if (request.model?.startsWith("doubao-seedance-") && /^asset:\/\/[^\s/?#]+$/u.test(value)) return p.face_mode !== true;
    try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !/^(?:localhost$|127\.|0\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[(?:::1\]|f[cd][\da-f]*:|fe80:))/iu.test(url.hostname) && !url.hostname.endsWith(".local") && !/^\/v1\/files(?:\/|$)/u.test(url.pathname); } catch { return false; }
  };
  if (request.model === sd18) {
    if (p.mode !== undefined && !assetUrl(p.video)) add("parameters.video", "编辑或续写需要一条公网 HTTPS 源视频或一个本地源视频文件。");
    if (p.mode === undefined && p.video !== undefined) add("parameters.mode", "指定源视频时请选择编辑或续写。");
  }
  if (request.model === "mu1-muse-director" && p.script_url !== undefined && !assetUrl(p.script_url)) add("parameters.script_url", "远程剧本需要公网 HTTPS 地址。");
  if (request.model === "wan3.0-video" && (p.file_url !== undefined || p.link_url !== undefined)) {
    for (const field of ["file_url", "link_url"]) if (p[field] !== undefined && !assetUrl(p[field])) add(`parameters.${field}`, "请输入公网可读的 HTTPS 地址。");
    if (p.file_url !== undefined && p.link_url !== undefined) add("parameters.link_url", "参考文件和网页只能选择一项。");
    if (p.first_image_url !== undefined || p.last_image_url !== undefined) add("assets", "文件或网页参考与首尾帧互斥。");
    if (p.prompt_extend !== true) add("parameters.prompt_extend", "使用文件或网页参考时须开启提示词改写。");
  }
  if (request.model === "sd10-seedance-2.5" && p.resolution === "720p" && typeof p.duration === "number" && p.duration > 12)
    add("parameters.duration", "720p 支持 4–12 秒，请修改时长或分辨率，原设置已保留。");
  if (sd10ReferenceModels.has(request.model ?? "") && (list(p.reference_videos).length || list(p.reference_audios).length) && !list(p.reference_image_urls).length)
    add("assets", "参考视频或音频须搭配至少一张参考图。");
  if ((request.model === "mm5-minimax-h3" || c.requiresVisualWithAudio) && list(p.reference_audios).length && !list(p.reference_videos).length && !list(p.reference_image_urls).length)
    add("assets", "参考音频须搭配参考图或参考视频。");
  let count = 0;
  for (const [field, limit] of [["reference_image_urls", c.references.images], ["reference_videos", c.references.videos], ["reference_audios", c.references.audios]] as const) {
    const values = list(p[field]); count += values.length;
    if (p[field] !== undefined && !Array.isArray(p[field])) add(`parameters.${field}`, "参考素材必须为数组。");
    if (limit !== null && values.length > limit) add(`parameters.${field}`, `该型号此类参考素材上限为 ${limit}。`);
    for (const value of values) {
      if (field === "reference_videos" && c.videoObjects) {
        const v = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
        if (!assetUrl(v.url) || typeof v.duration !== "number" || !Number.isFinite(v.duration) || v.duration <= 0) add(`parameters.${field}`, "MM3 每段参考视频须提供 {url, duration}，时长须为实际正数秒。");
      } else if (!assetUrl(value)) add(`parameters.${field}`, "参考素材需要公网 HTTPS URL；仅官转型号可按文档使用 asset://。");
    }
  }
  if (c.maxInputAssets && count > c.maxInputAssets) add("assets", `此型号参考素材合计最多 ${c.maxInputAssets} 个。`);
  for (const [kind, field, minimum, maximum, totalMinimum, totalMaximum] of [
    ["video", "reference_videos", c.minInputVideoDurationSeconds, c.maxInputVideoDurationSeconds, c.minTotalInputVideoDurationSeconds, c.maxTotalInputVideoDurationSeconds],
    ["audio", "reference_audios", c.minInputAudioDurationSeconds, c.maxInputAudioDurationSeconds, undefined, c.maxTotalInputAudioDurationSeconds],
  ] as const) {
    const values = list(p[field]);
    if (!values.length || !(minimum || maximum || totalMinimum || totalMaximum || kind === "video" && (c.videoObjects || c.referenceWithinOutputDuration || c.maxOutputAndInputVideoDurationSeconds || c.minOutputVideoExtensionSeconds))) continue;
    let total = 0, complete = true;
    for (const value of values) {
      const object = typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined;
      const url = object?.url ?? value, asset = request.assets?.find(a => a.kind === kind && a.url === url);
      const seconds = asset?.durationSeconds ?? (kind === "video" && c.videoObjects ? object?.duration : undefined);
      if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) { complete = false; add(`parameters.${field}`, "此型号需核对参考素材真实时长；请提供可识别时长的素材，不能估算。"); continue; }
      if (object?.duration !== undefined && typeof object.duration === "number" && Math.abs(object.duration - seconds) > 0.05) add(`parameters.${field}`, "参考视频声明的 duration 与实际素材时长不一致。");
      if (kind === "video" && c.referenceWithinOutputDuration && typeof p.duration === "number" && seconds > p.duration)
        add(`parameters.${field}`, "单段参考视频的时长不能超过成片时长。");
      total += seconds;
      if (minimum !== undefined && seconds < minimum || maximum !== undefined && seconds > maximum) add(`parameters.${field}`, `此型号单条${kind === "video" ? "视频" : "音频"}时长须在${minimum ?? 0}–${maximum ?? "不限"}秒内。`);
    }
    if (!complete) continue;
    // Summing measured decimal seconds can exceed the same decimal limit by rounding alone.
    const roundingAllowance = Number.EPSILON * Math.max(1, total, totalMaximum ?? 0) * values.length;
    if (totalMinimum !== undefined && total < totalMinimum || totalMaximum !== undefined && total - totalMaximum > roundingAllowance) add(`parameters.${field}`, `此型号参考${kind === "video" ? "视频" : "音频"}合计时长须在${totalMinimum ?? 0}–${totalMaximum ?? "不限"}秒内。`);
    if (kind === "video" && c.maxOutputAndInputVideoDurationSeconds) {
      const output = p.duration ?? c.parameters.find(d => d.key === "duration")?.default;
      if (typeof output !== "number" || !Number.isFinite(output)) add("parameters.duration", "此型号需将出片与参考视频合计时长核对，请填写出片时长。");
      else if (total + output > c.maxOutputAndInputVideoDurationSeconds) add(`parameters.${field}`, `出片与参考视频合计不得超过 ${c.maxOutputAndInputVideoDurationSeconds} 秒。`);
    }
    if (kind === "video" && c.minOutputVideoExtensionSeconds !== undefined) {
      const output = p.duration;
      if (typeof output !== "number" || !Number.isFinite(output)) add("parameters.duration", "续写视频时需明确选择成片总时长，以核对原视频时长。");
      else if (output - total < c.minOutputVideoExtensionSeconds) add("parameters.duration", `成片总时长须比原视频至少长 ${c.minOutputVideoExtensionSeconds} 秒。`);
    }
  }
  const first = p.first_image_url !== undefined, last = p.last_image_url !== undefined;
  if (!c.frames && (first || last)) add("assets", "此型号不支持首尾帧。");
  if ((last && !first) || c.framePairRequired && first !== last) add("assets", c.framePairRequired ? "该型号首尾帧必须成对提供。" : "尾帧必须搭配首帧。");
  if ((first || last) && count && !c.allowFrameMediaMix) add("assets", "此型号首尾帧与参考素材互斥。");
  if ((first || last) && list(p.reference_audios).length && c.allowFrameAudioMix === false) add("assets", "此型号使用首尾帧时不支持参考音频。");
  for (const field of ["first_image_url", "last_image_url"] as const) if (p[field] !== undefined && !assetUrl(p[field])) add(`parameters.${field}`, "首尾帧必须使用该型号接受的公网素材链接。");
  if (c.requiresImageWithAudio && list(p.reference_audios).length && !list(p.reference_image_urls).length) add("assets", "此型号的参考音频必须搭配至少一张参考图。");
  if (request.model?.startsWith("omni-v2v") && !list(p.reference_videos).length) add("assets", "Omni v2v 必须提供参考视频。");
  if (c.maxInputDimensions?.video) for (const url of list(p.reference_videos)) {
    const asset = request.assets?.find(a => a.kind === "video" && a.url === url), limit = c.maxInputDimensions.video;
    const width = asset?.width, height = asset?.height;
    if (typeof width !== "number" || typeof height !== "number" || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0)
      add("parameters.reference_videos", "此型号需核对参考视频真实像素尺寸；请提供可识别尺寸的本地素材，不能估算。");
    else if (width > limit.width || height > limit.height)
      add("parameters.reference_videos", `此型号参考视频不得超过 ${limit.width}×${limit.height} 像素。`);
  }
  if (request.model?.startsWith("sd12-") && list(p.reference_audios).length && (!(list(p.reference_image_urls).length || list(p.reference_videos).length) || first)) add("assets", "SD12 音频须搭配参考图或视频，且不能与首帧混用。");
  if (request.model?.startsWith("minimax-h3-") && list(p.reference_audios).length && !list(p.reference_videos).length) add("assets", "该 MiniMax 型号参考音频必须搭配参考视频。");
  if (c.maxPromptCharacters && request.prompt.length > c.maxPromptCharacters) add("prompt", `该型号提示词最多 ${c.maxPromptCharacters} 个字符。`);
  for (const asset of request.assets ?? []) {
    const accepted = c.inputMimeTypes?.[asset.kind], bytes = c.maxInputBytes?.[asset.kind];
    if (accepted?.length && !accepted.includes(asset.mimeType)) add("assets", `该型号${asset.kind}参考素材仅接受 ${accepted.join(" / ")} 格式。`);
    if (bytes && asset.data && asset.data.byteLength > bytes) add("assets", `该型号单个${asset.kind}参考素材不得超过 ${bytes} 字节。`);
    if (asset.role === "mask" || asset.role && asset.role !== "reference" && asset.kind !== "image") add("assets", "视频参考素材需要该型号支持的素材角色；首尾帧必须为图片，蒙版不可用。");
  }
  for (const role of ["firstFrame", "lastFrame"] as const) if ((request.assets ?? []).filter(a => a.role === role).length > 1) add("assets", "首帧和尾帧分别只能提供一张图片。");
  return issues;
}
