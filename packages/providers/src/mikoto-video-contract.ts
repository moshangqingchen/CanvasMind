import type { ModelDescriptor, NormalizedRequest, RemoteArtifact, ValidationIssue } from "./contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";

export const MIKOTO_H3_VIDEO_IDS = ["minimax-h3", "minimax-h3-video"] as const;
export const MIKOTO_H3_VIDEO_DOCS = "https://api.mikoto.vip/minimax-h3-api-guide.html";
export const MIKOTO_H3_VIDEO_CONTRACT = {
  min: 3, max: 15, defaultDuration: 4, resolutions: ["720p", "1080p", "2k"], ratios: ["16:9", "9:16"],
  images: 9, videos: 3, audios: 3, imageField: "images", videoField: "videos", audioField: "audios",
  secondsField: "duration", ratioField: "aspect_ratio", submitPath: "/v1/videos/generations", pollPath: "/v1/tasks/{taskId}",
  docs: MIKOTO_H3_VIDEO_DOCS, checkedAt: "2026-10-28T06:35:50.161Z", directoryContract: true,
  note: "供应商H3专属HTML文档（标注更新2026-10-25）；3–15秒、720p/1080p/2k、9图3视频3音频独立上限。所有素材须为公网HTTP(S)链接，应用按既有素材通道自动准备。2k单独计价；视频保留6小时。未收费生成验证。",
} as const;

type Scope = { baseUrl?: unknown; manualProtocol?: unknown; officialGroupId?: string | number | undefined; group?: string | undefined; model?: ModelDescriptor | undefined };
export function isMikotoH3VideoScope(id: string, context: Scope): boolean {
  if (!(MIKOTO_H3_VIDEO_IDS as readonly string[]).includes(id) || context.manualProtocol === true ||
      context.model?.metadata?.source === "manual" || context.model?.metadata?.source === "paid-test" || context.model?.metadata?.protocolEvidence === "paid-test") return false;
  const stableId = context.officialGroupId;
  if (stableId !== undefined && String(stableId) !== "" ? String(stableId) !== "43" : context.group !== "minimax h3") return false;
  try { const url = new URL(String(context.baseUrl)); return url.origin === "https://api.mikoto.vip" &&
    !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname); } catch { return false; }
}

/** Current Key membership is mandatory. An empty official group never creates these model IDs or a new connection. */
export function mikotoH3VideoContract(connection: { config: Readonly<Record<string, unknown>> }, model: ModelDescriptor): ModelDescriptor | undefined {
  const config = connection.config;
  if (!isMikotoH3VideoScope(model.id, { baseUrl: config.baseUrl, manualProtocol: config.manualProtocol,
    ...(typeof config.accountKeyGroupId === "string" || typeof config.accountKeyGroupId === "number" ? { officialGroupId: config.accountKeyGroupId } : {}),
    group: String(config.accountKeyGroup ?? config.modelGroup ?? ""), model }) || config.supplierArchived === true ||
    ["agent", "disabled"].includes(String(config.usage)) || ["unauthorized", "empty"].includes(String(config.modelScanStatus)) ||
    !Array.isArray(config.scannedModelIds) || !config.scannedModelIds.includes(model.id)) return;
  return mikotoH3VideoModel(model.id, model);
}

export function mikotoH3VideoModel(id: string, current?: ModelDescriptor): ModelDescriptor | undefined {
  if (!(MIKOTO_H3_VIDEO_IDS as readonly string[]).includes(id)) return;
  const metadata = { ...current?.metadata };
  for (const key of ["durationRangeUnverified", "resolutionRangeUnverified", "parameterControlsUnavailable", "videoDerivedSizeMappings", "videoDurationValues"]) delete metadata[key];
  return { ...current, id, name: current?.name ?? id, operations: ["video.generate", "video.image-to-video"],
    inputKinds: ["text", "image", "image[]", "video", "video[]", "audio", "audio[]"], outputKinds: ["video"],
    parameters: [
      { key: "duration", label: "视频时长", control: "number", valueType: "integer", min: 3, max: 15, step: 1, default: 4,
        description: "供应商正式文档3–15整数秒，默认4秒；旧超范围值保留并提示修改。" },
      { key: "resolution", label: "输出分辨率", control: "select", valueType: "string", default: "720p", options: ["720p", "1080p", "2k"].map(value => ({ value, label: value })) },
      { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", default: "16:9", options: ["16:9", "9:16"].map(value => ({ value, label: value })) },
    ], limits: { ...current?.limits, maxInputImages: 9, maxInputVideos: 3, maxInputAudios: 3 },
    metadata: { ...metadata, supplier: "mikoto", catalogCapability: "video", modality: "video", protocol: "openai-videos",
      mikotoH3VideoContract: true, protocolEvidence: "supplier-documentation", parameterSource: "supplier-documented-contract",
      documentationUrl: MIKOTO_H3_VIDEO_DOCS, videoContractCheckedAt: MIKOTO_H3_VIDEO_CONTRACT.checkedAt,
      videoParameterDefaultSource: "supplier-documentation", videoMinDuration: 3, videoMaxDuration: 15,
      videoSupportedResolutions: ["720p", "1080p", "2k"], videoReferenceImageLimit: 9, videoReferenceVideoLimit: 3, videoReferenceAudioLimit: 3,
      videoContractNote: MIKOTO_H3_VIDEO_CONTRACT.note, parameterControlsUnavailable: false, generationVerified: false,
      resultRetention: { seconds: 21600, sourceUrl: MIKOTO_H3_VIDEO_DOCS, checkedAt: MIKOTO_H3_VIDEO_CONTRACT.checkedAt,
        startsAt: "generation-completed", certainty: "supplier-declared" },
      supportsFirstLastFrames: false, videoSupportsFirstLastFrames: false, allowFrameMediaMix: false } };
}

const list = (v: unknown): unknown[] => v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
const seconds = (v: unknown): unknown => typeof v === "string" && /^[1-9]\d*$/u.test(v) ? Number(v) : v;
export function normalizeMikotoH3VideoParameters(request: NormalizedRequest): Record<string, unknown> {
  const source = request.parameters ?? {}, p: Record<string, unknown> = {};
  if (source.duration !== undefined || source.seconds !== undefined) p.duration = seconds(source.duration ?? source.seconds);
  if (source.resolution !== undefined) p.resolution = source.resolution === "2K" ? "2k" : source.resolution;
  const ratio = source.aspect_ratio ?? source.ratio ?? source.aspectRatio;
  if (ratio !== undefined) p.aspect_ratio = ratio;
  for (const kind of ["image", "video", "audio"] as const) {
    const values = [...list(source[`${kind}s`]), ...(request.assets ?? []).filter(asset => asset.kind === kind).map(asset => asset.url).filter(Boolean)];
    if (values.length) p[`${kind}s`] = values;
  }
  return p;
}
function mediaUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try { const u = new URL(value); return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password &&
    !/^(?:localhost$|127\.|0\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\])/iu.test(u.hostname); } catch { return false; }
}
export function mikotoH3VideoRequestIssues(request: NormalizedRequest): ValidationIssue[] {
  const p = normalizeMikotoH3VideoParameters(request), source = request.parameters ?? {}, issues: ValidationIssue[] = [];
  const fail = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  if (p.duration !== undefined && (!Number.isSafeInteger(p.duration) || Number(p.duration) < 3 || Number(p.duration) > 15)) fail("parameters.duration", "Mikoto H3时长为3–15整数秒；原值保留，请修改。");
  if (source.duration !== undefined && source.seconds !== undefined && seconds(source.duration) !== seconds(source.seconds)) fail("parameters.duration", "Mikoto H3已保存的时长别名冲突。");
  if (p.resolution !== undefined && !["720p", "1080p", "2k"].includes(String(p.resolution))) fail("parameters.resolution", "Mikoto H3当前客户端档位为720p、1080p、2k。");
  if (p.aspect_ratio !== undefined && !["16:9", "9:16"].includes(String(p.aspect_ratio))) fail("parameters.aspect_ratio", "Mikoto H3当前客户端比例为16:9或9:16。");
  if (new Set([source.aspect_ratio, source.ratio, source.aspectRatio].filter(v => v !== undefined)).size > 1) fail("parameters.aspect_ratio", "Mikoto H3已保存的比例别名冲突。");
  for (const [kind, maximum] of [["image", 9], ["video", 3], ["audio", 3]] as const) {
    if (list(source[`${kind}s`]).length + (request.assets ?? []).filter(asset => asset.kind === kind).length > maximum) fail("assets", `Mikoto H3最多${maximum}个${kind}参考素材。`);
    for (const value of list(source[`${kind}s`])) if (!mediaUrl(value)) fail(`parameters.${kind}s`, `Mikoto H3 ${kind}参考素材须为公网HTTP(S)原文件链接，不接受data或本地文件路径。`);
  }
  if (request.assets?.some(asset => asset.role && asset.role !== "reference")) fail("assets", "Mikoto H3没有声明首尾帧或蒙版字段，不能静默改为普通参考素材。");
  const allowed = new Set(["duration", "seconds", "resolution", "aspect_ratio", "ratio", "aspectRatio", "images", "videos", "audios"]);
  for (const key of Object.keys(source)) if (!allowed.has(key) && source[key] !== undefined && source[key] !== "") fail(`parameters.${key}`, "Mikoto H3当前客户端合同没有声明此字段；原值保留，请移除后提交。");
  return issues;
}

export function mikotoH3VideoTransport(id: string): RestModelConnectorOverride | undefined {
  if (!(MIKOTO_H3_VIDEO_IDS as readonly string[]).includes(id)) return;
  const response = { taskIdPath: "$.data.id", taskIdFallbackPaths: ["$.data.task_id", "$.id", "$.task_id"], statusPath: "$.data.status", statusFallbackPaths: ["$.status"], errorPath: "$.data.fail_reason", errorFallbackPaths: ["$.fail_reason", "$.data.error.message", "$.error.message", "$.message"] };
  return { submit: { path: "/v1/videos/generations", method: "POST", bodyMode: "json", idempotent: false,
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      ...["duration", "aspect_ratio", "resolution", "images", "videos", "audios"].map(key => ({ target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` }, omitIfUndefined: true, omitIfEmpty: true }))], response },
    poll: { path: "/v1/tasks/{taskId}", method: "GET", bodyMode: "none", response }, pollIntervalMs: 5000,
    statusMap: { submitted: "queued", queued: "queued", pending: "queued", running: "running", processing: "running", completed: "succeeded", success: "succeeded", succeeded: "succeeded", failed: "failed", failure: "failed", error: "failed", cancelled: "cancelled", canceled: "cancelled", expired: "failed" },
    output: { path: "$.data.result.video_url", format: "mikoto-h3-videos", kind: "video", defaultMimeType: "video/mp4" } };
}

/** The supplier may put MP4s in images[].url arrays. Never archive a thumbnail
 * as video, or send the API Key when the runtime downloads the returned URL. */
export function mikotoH3VideoOutputs(remote: unknown): RemoteArtifact[] {
  const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const root = record(remote), data = record(root.data), result = record(data.result ?? root.result);
  const urls = (v: unknown): string[] => Array.isArray(v) ? v.flatMap(urls) : typeof v === "string" ? [v] : [];
  const valid = (v: string, mp4: boolean) => { try { const u = new URL(v); return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password &&
    (!mp4 || decodeURIComponent(u.pathname).toLowerCase().endsWith(".mp4")); } catch { return false; } };
  const groups: [unknown, boolean][] = [[result.video_url, false],
    [list(result.videos).flatMap(v => typeof v === "string" ? [v] : urls(record(v).url)), false],
    [list(result.images).flatMap(v => typeof v === "string" ? [v] : urls(record(v).url)), true],
    // Existing accepted task receipts keep their original response paths.
    [data.video_url ?? root.video_url ?? data.url ?? root.url, false]];
  for (const [value, mp4] of groups) {
    const found = [...new Set(urls(value).filter(url => valid(url, mp4)))];
    if (found.length) return found.map(url => ({ kind: "video", url, mimeType: "video/mp4" }));
  }
  return [];
}
