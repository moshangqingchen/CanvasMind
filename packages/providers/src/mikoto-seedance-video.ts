import type { ModelDescriptor, NormalizedRequest, StructuredModelPricing, ValidationIssue } from "./contracts.js";
import type { RemainingVideoContext } from "./remaining-video-contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";

const docs = "https://api.mikoto.vip/custom/video-api";
const priceSource = "https://api.mikoto.vip/api/v1/groups/available";
const checkedAt = "2026-12-05T05:12:53.389Z";
const rules = new Map([
  ["seedance-2.0-903", { seconds: 15, images: 9, videos: 0, audios: 3, prompt: 15000, price: 3.2 }],
  ["seedance-2.0-fast-903", { seconds: 15, images: 9, videos: 0, audios: 3, prompt: 15000, price: 1.5 }],
  ["seedance-2.0-933", { seconds: 15, images: 9, videos: 3, audios: 3, prompt: undefined, price: 3.4 }],
  ["seedance-2.5", { seconds: 30, images: 30, videos: 10, audios: 10, prompt: 15000, price: 5.4 }],
]);
export const mikotoSeedanceIds = [...rules.keys()];

export function mikotoSeedanceContract(id: string, context: RemainingVideoContext) {
  const rule = rules.get(id);
  if (!rule || context.manualProtocol || !context.currentKeyModelIds?.includes(id) ||
      context.officialGroupId != null && String(context.officialGroupId) !== "46" ||
      context.officialGroupId == null && context.group !== "seedance" ||
      ["manual", "paid-test"].includes(String(context.model?.metadata?.source)) || context.model?.metadata?.protocolEvidence === "paid-test") return;
  try {
    const url = new URL(String(context.baseUrl));
    if (url.origin !== "https://api.mikoto.vip" || url.username || url.password || url.search || url.hash || !/^(?:\/v1)?\/?$/u.test(url.pathname)) return;
  } catch { return; }
  return { min: 4, max: rule.seconds, resolutions: ["720p"], ratios: [], images: rule.images, videos: rule.videos, audios: rule.audios,
    imageField: "images", videoField: "videos", audioField: "audios", secondsField: "duration", ratioField: "ratio",
    extraParameters: [{ key: "generate_audio", label: "生成声音", control: "toggle", valueType: "boolean" }],
    checkedAt, directoryContract: true, docs, submitPath: "/v1/videos/generations", pollPath: "/v1/videos/{taskId}", billingUnit: "request", httpsOnly: true } as const;
}

export function mikotoSeedancePrice(id: string, current?: ModelDescriptor): StructuredModelPricing | undefined {
  const rule = rules.get(id);
  if (!rule || (current?.pricing && Date.parse(current.pricing.checkedAt) >= Date.parse(checkedAt))) return current?.pricing;
  return { kind: "per-request", billingUnit: "request", currency: "CNY", unitAmount: rule.price, sourceUrl: priceSource, checkedAt, confidence: "snapshot",
    evidence: { sourceKey: `mikoto:46:${id}`, sourceUrl: priceSource, checkedAt, status: "published" } };
}

export function mikotoSeedanceIssues(request: NormalizedRequest): ValidationIssue[] {
  const rule = rules.get(request.model ?? "");
  if (!rule) return [];
  const p = request.parameters ?? {}, issues: ValidationIssue[] = [];
  const fail = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  if (!request.prompt?.trim()) fail("prompt", "Mikoto 视频需要提示词。");
  if (rule.prompt && Array.from(request.prompt ?? "").length > rule.prompt) fail("prompt", `该型号最多接受 ${rule.prompt} 字符。`);
  if (p.generate_audio !== undefined && typeof p.generate_audio !== "boolean") fail("parameters.generate_audio", "生成声音需要布尔值。");
  if (p.ratio !== undefined && p.aspect_ratio !== undefined && p.ratio !== p.aspect_ratio) fail("parameters.ratio", "已保存的两个比例值不同，请选择一个比例。");
  if (p.duration !== undefined && p.seconds !== undefined && p.duration !== p.seconds) fail("parameters.duration", "已保存的两个时长值不同，请选择一个时长。");
  for (const field of ["images", "videos", "audios"]) {
    const links = p[field];
    if (links !== undefined && (!Array.isArray(links) || links.some(link => typeof link !== "string"))) fail(`parameters.${field}`, "参考素材需要可下载的原文件直链数组。");
  }
  const supported = new Set(["duration", "seconds", "aspect_ratio", "ratio", "resolution", "generate_audio", "images", "videos", "audios"]);
  for (const key of Object.keys(p)) if (!supported.has(key) && p[key] !== undefined && p[key] !== "") fail(`parameters.${key}`, "当前视频组没有这个请求字段，请核对已保存的参数。");
  return issues;
}

export function mikotoSeedanceTransport(): RestModelConnectorOverride {
  const response = { taskIdPath: "$.task_id", taskIdFallbackPaths: ["$.id", "$.data.id"], statusPath: "$.data.status", statusFallbackPaths: ["$.status"], errorPath: "$.error.message" };
  return { submit: { path: "/v1/videos/generations", method: "POST", bodyMode: "json", idempotent: false, response,
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      ...["duration", "ratio", "resolution", "generate_audio", "images", "videos", "audios"].map(field => ({
        target: `/${field}`, source: { kind: "request" as const, path: `$.parameters.${field}` }, omitIfUndefined: true,
      }))] }, poll: { path: "/v1/videos/{taskId}", method: "GET", bodyMode: "none", response }, pollIntervalMs: 5000,
    statusMap: { queued: "queued", in_progress: "running", completed: "succeeded", failed: "failed" },
    output: { kind: "video", path: "$.data.result.video_url", defaultMimeType: "video/mp4" } };
}
