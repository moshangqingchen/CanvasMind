import type { ModelDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";
import { seedanceDurationFallback, seedanceDurationFallbackDescription, seedanceDurationFallbackMetadata } from "./seedance-duration-fallback.js";
import { isTk1688SelfopVideoModel, tk1688SelfopVideoModel, normalizeTk1688SelfopVideoParameters, tk1688SelfopVideoRequestIssues, tk1688SelfopVideoTransport } from "./tk1688-selfop-contract.js";

export const TK1688_VIDEO_DOCS = "https://tk1688.com/video-station";
export const TK1688_VIDEO_MODEL_IDS = ["tx2.0-480p", "tx2.0-720p", "tx2.0-1080p", "tx2.0f-720p", "tx2.5-480p", "tx2.5-720p", "tx2.5-1080p"] as const;
const baseId = (id: string) => id.replace(/@s56c673$/u, "");
/** Exact 2026-10-29 offers identify these IDs as SD2.0/SD2.5. Other
 * merchants or arbitrary version numbers do not inherit this evidence. */
export const isTk1688VideoModel = (id: string): boolean => isTk1688SelfopVideoModel(id) || (TK1688_VIDEO_MODEL_IDS as readonly string[]).includes(baseId(id));
const fallbackFor = (id: string) => seedanceDurationFallback(baseId(id).startsWith("tx2.5-") ? "sd-2.5" : "sd-2.0", {})!;
const resolutionFor = (id: string) => baseId(id).split("-").at(-1)!;
function stationSizes(id: string) {
  const height = Number.parseInt(resolutionFor(id), 10), width = Math.round(height * 16 / 9);
  return [["16:9", `${width}x${height}`], ["9:16", `${height}x${width}`], ["1:1", `${height}x${height}`]] as const;
}

export function tk1688VideoModel(id: string, current?: ModelDescriptor): ModelDescriptor | undefined {
  if (isTk1688SelfopVideoModel(id)) return tk1688SelfopVideoModel(id, current);
  if (!isTk1688VideoModel(id)) return undefined;
  const fallback = fallbackFor(id), resolution = resolutionFor(id);
  return { ...current, id, name: current?.name ?? id, operations: ["video.generate", "video.image-to-video"],
    inputKinds: ["text", "image"], outputKinds: ["video"],
    parameters: [
      { key: "duration", label: "视频时长", control: "number", valueType: "integer", min: fallback.min, max: fallback.max, step: 1,
        default: 5, description: `${seedanceDurationFallbackDescription(fallback)}初始 5 秒沿用供应商工作台预设。` },
      { key: "resolution", label: "输出分辨率", control: "select", valueType: "string", default: resolution,
        options: [{ label: resolution, value: resolution }], description: "档位由完整型号固定；接口以 model 和 size 表达。" },
      { key: "size", label: "比例与尺寸", control: "select", valueType: "string", default: "", allowCustomValue: true,
        options: [{ label: "供应商默认", value: "" }, ...stationSizes(id).map(([ratio, value]) => ({ label: `${resolution} · ${ratio} · ${value.replace("x", " × ")}`, value }))],
        description: "选项沿用供应商视频工作台的比例换算；属于通用预设，未实测输出像素。自定义 size 原样发送，留空不发送。" },
    ], limits: { maxInputImages: 1, maxInputVideos: 0, maxInputAudios: 0 },
    metadata: { ...current?.metadata, ...seedanceDurationFallbackMetadata(fallback), supplier: "tk1688", modality: "video",
      catalogCapability: "video", operationsSource: "declared", inputKindsSource: "declared", outputKindsSource: "declared",
      protocol: "openai-videos", endpointTypes: ["openai-videos"], endpointPath: "/v1/videos", endpointMethod: "POST",
      documentationUrl: TK1688_VIDEO_DOCS, videoContractCheckedAt: "2026-10-29", parameterSource: "supplier-documented-contract",
      protocolEvidence: "supplier-documentation", generationVerified: false, parameterControlsUnavailable: false, remoteMediaUrlsOnly: false,
      videoSupportedResolutions: [resolution], videoMinDuration: fallback.min, videoMaxDuration: fallback.max,
      videoParameterAliases: { duration: ["seconds"] }, videoReferenceImageLimit: 1, videoReferenceVideoLimit: 0, videoReferenceAudioLimit: 0,
      supportsFirstLastFrames: false, videoSupportsFirstLastFrames: false, billingUnit: "second", billingLabel: "按秒计费",
      videoSizePresetSource: "official-video-station-common", videoContractNote: "文生视频或单张参考图驱动首帧。原文件使用 multipart 上传；任务查询与下载使用创建任务的同一 Key。" } };
}

export function normalizeTk1688VideoParameters(request: NormalizedRequest): Record<string, unknown> {
  if (isTk1688SelfopVideoModel(request.model ?? "")) return normalizeTk1688SelfopVideoParameters(request);
  const original = request.parameters ?? {}, p: Record<string, unknown> = { seconds: original.duration ?? original.seconds ?? 5 };
  if (original.size !== undefined && original.size !== "") p.size = original.size;
  const image = request.assets?.find(asset => asset.kind === "image") ?? original.input_reference;
  if (image !== undefined) p.input_reference = image;
  return p;
}

export function tk1688VideoRequestIssues(request: NormalizedRequest): ValidationIssue[] {
  if (isTk1688SelfopVideoModel(request.model ?? "")) return tk1688SelfopVideoRequestIssues(request);
  const issues: ValidationIssue[] = [], p = request.parameters ?? {}, normalized = normalizeTk1688VideoParameters(request);
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  if (!isTk1688VideoModel(request.model ?? "")) { add("model", "该完整型号未匹配词元视频接口资料。"); return issues; }
  const range = fallbackFor(request.model!), seconds = normalized.seconds;
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds < range.min || seconds > range.max)
    add("parameters.duration", `当前型号按用户指定兜底使用 ${range.min}–${range.max} 秒；原值保留，请修改后提交。`);
  if (p.duration !== undefined && p.seconds !== undefined && p.duration !== p.seconds) add("parameters.duration", "duration 与 seconds 不能冲突。");
  if (p.resolution !== undefined && p.resolution !== resolutionFor(request.model!)) add("parameters.resolution", "分辨率与当前完整型号不一致，请切换型号或修改参数。");
  if (normalized.size !== undefined && (typeof normalized.size !== "string" || !/^\d+x\d+$/u.test(normalized.size) || !normalized.size.split("x").every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)))
    add("parameters.size", "size 使用正整数宽x高；具体尺寸范围由供应商处理。");
  const assets = request.assets ?? [];
  if (assets.some(asset => asset.kind !== "image" || asset.role && !["reference", "firstFrame"].includes(asset.role))) add("assets", "当前接口使用一张普通参考图驱动首帧。");
  if (assets.filter(asset => asset.kind === "image").length + (p.input_reference === undefined ? 0 : 1) > 1) add("assets", "当前接口最多一张参考图，请保留一张后提交。");
  if (["aspect_ratio", "ratio"].some(key => p[key] !== undefined && p[key] !== "" && p[key] !== "auto")) add("parameters.size", "当前接口通过 size 表达比例；请在比例与尺寸控件选择对应值，原比例参数保留。");
  return issues;
}

export function tk1688VideoTransport(id?: string): RestModelConnectorOverride {
  if (id && isTk1688SelfopVideoModel(id)) return tk1688SelfopVideoTransport();
  const response = { taskIdPath: "$.id", taskIdFallbackPaths: ["$.task_id", "$.data.id", "$.data.task_id"], statusPath: "$.status", statusFallbackPaths: ["$.data.status"], progressPath: "$.progress", errorPath: "$.error.message" };
  return { submit: { path: "/v1/videos", method: "POST", bodyMode: "multipart", idempotent: false,
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      { target: "/seconds", source: { kind: "request", path: "$.parameters.seconds" }, coerce: "string" },
      ...["size", "input_reference"].map(field => ({ target: `/${field}`, source: { kind: "request" as const, path: `$.parameters.${field}` }, omitIfUndefined: true, omitIfEmpty: true }))], response },
    poll: { path: "/v1/videos/{taskId}", method: "GET", bodyMode: "none", response }, pollIntervalMs: 4000,
    statusMap: { queued: "queued", pending: "queued", submitted: "queued", QUEUED: "queued", QUEUE: "queued", SUBMITTED: "queued", NOT_START: "queued",
      running: "running", processing: "running", in_progress: "running", IN_PROGRESS: "running", PROCESSING: "running",
      completed: "succeeded", succeeded: "succeeded", success: "succeeded", SUCCESS: "succeeded", SUCCEED: "succeeded", COMPLETED: "succeeded",
      failed: "failed", error: "failed", FAILURE: "failed", FAILED: "failed", ERROR: "failed", cancelled: "cancelled", canceled: "cancelled" },
    output: { path: "$.artifact.content_url", fallbackPaths: ["$.legacy_content_url", "$.video_url", "$.url", "$.data.artifact.content_url"], kind: "video", defaultMimeType: "video/mp4", contentFallback: { path: "/v1/videos/{taskId}/content" } } };
}
