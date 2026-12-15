import type { ModelDescriptor, ModelParameterDescriptor, NormalizedRequest, ProviderAssetInput, ValidationIssue } from "./contracts.js";
import { mediaPricingLabel } from "./media-billing.js";
import type { RestModelConnectorOverride } from "./rest.js";

export const JIJIU_VIDEO_DOCS = "https://newapi.jijiucanvas.com/docs/api-docs.md";
interface Contract {
  group: string; min: number; max: number; resolutions?: readonly string[]; durations?: readonly number[];
  images?: number; videos?: number; audios?: number; inputDurationBilling?: boolean;
  wan?: boolean; wanJson?: boolean; minimax?: boolean; openDuration?: boolean; note?: string; commonTextOnly?: boolean;
  referenceOnly?: boolean; httpsOnly?: boolean; ratios?: readonly string[]; adaptiveRatio?: boolean; mediaMinSeconds?: number; mediaTotalSeconds?: number; totalAssets?: number;
  fields?: readonly [string, string | undefined, string | undefined];
  timedReferences?: { min: number; max: number; total?: number }; requiresReference?: boolean;
  requiresImage?: boolean; videoRequiresImage?: boolean; minimumDurationByResolution?: Readonly<Record<string, number>>;
  omitResolution?: boolean; defaultDuration?: number; defaultRatio?: string; defaultResolution?: string; optionalTimedAudio?: boolean;
  maxImageBytes?: number; maxVideoBytes?: number; maxAudioBytes?: number; audioRequiresVisual?: boolean;
  sourceConflict?: string; fixedOutputResolution?: string; combinedReferenceSeconds?: number; referenceAndOutputSeconds?: number;
  billingSecondsConflict?: boolean;
  firstFrameOnly?: boolean; lastRequiresFirst?: boolean; maxPromptLength?: number; exclusiveFrames?: boolean; minReferenceImageWidth?: number;
}
const wideRatios = ["16:9", "9:16", "4:3", "3:4", "1:1", "21:9"] as const;
const frameFields = ["first_frame_image", "last_frame_image"] as const;
function strictFrameFields(c: Contract | undefined): readonly string[] {
  if (c?.firstFrameOnly) return ["first_frame_image"];
  return c?.exclusiveFrames ? frameFields : [];
}
/** Exact IDs from the current pricing directory; bounds from the same site's guide §4.5. */
const contracts: Readonly<Record<string, Contract>> = {
  MinimaxH3: { group: "视频-MnimaxH3", min: 4, max: 15, openDuration: true, resolutions: ["480p", "768p", "1080p", "2k-upscale", "4k-upscale"], images: 9, videos: 3, audios: 3, minimax: true, fields: ["reference_images", "reference_videos", "reference_audios"] },
  "Minimax漫剧优化版": { group: "视频-MnimaxH3", min: 4, max: 15, openDuration: true, resolutions: ["480p", "768p", "2k-upscale", "4k-upscale"], images: 9, videos: 3, audios: 3, minimax: true,
    note: "1080p 未开放；官网说明该输入会按 768p 出片并计费，当前不提供伪 1080p 选项。" },
  "MinimaxH3特价版": { group: "视频-MnimaxH3", min: 4, max: 15, fields: ["reference_images", "reference_videos", "reference_audios"], note: "固定 2K 出片；resolution 使用供应商声明的字符串字段，未公布此线路完整输入枚举。" },
  "SD2.0满血稳定933-线路一": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 9, videos: 3, audios: 3, httpsOnly: true, fields: ["images", "videos", "audios"], exclusiveFrames: true, minReferenceImageWidth: 301, mediaMinSeconds: 2, mediaTotalSeconds: 15,
    note: "480p / 720p / 1080p 按输出秒数计费；参考图宽须大于300px，参考视频和音频每段2–15秒，各类型合计≤15秒。首尾帧与参考素材互斥。" },
  "SD2.0满血稳定933-线路二": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["480p", "720p", "1080p", "4k"], images: 9, videos: 3, audios: 3, httpsOnly: true, referenceOnly: true, inputDurationBilling: true, timedReferences: { min: 2, max: 15 }, fields: ["images", "videos", "audios"] },
  "SD2.0满血稳定933-线路三": { group: "视频SD2.0", min: 5, max: 15, resolutions: ["720p"], images: 9, videos: 3, audios: 3, httpsOnly: true, fields: ["images", "video_refs", "audio_refs"] },
  "SD2.0满血稳定933-线路四": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["480p", "720p"], images: 9, videos: 3, audios: 3, httpsOnly: true, fields: ["images", "videos", "audios"], note: "官网专属指南 §5.4 声明 4–15 秒、480p / 720p，按输出秒数和档位计费；上游会收口超范围时长并将 1080p 按 720p 出片，本程序保留原值并提示改选，不静默裁剪或降档。" },
  "SD2.0特价稳定903z": { group: "视频SD2.0", min: 5, max: 15, resolutions: ["720p"], omitResolution: true, images: 9, videos: 0, audios: 3, referenceOnly: true, httpsOnly: true,
    sourceConflict: "接口指南列出 3 段参考视频，当前分组的型号说明明确禁止参考视频。",
    maxImageBytes: 15_000_000, maxAudioBytes: 15_000_000, fields: ["images", undefined, "audios"] },
  "SD2.0mini特价稳定903z": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["720p"], omitResolution: true, images: 9, videos: 0, audios: 3, referenceOnly: true, httpsOnly: true,
    maxImageBytes: 15_000_000, maxAudioBytes: 15_000_000, fields: ["images", undefined, "audios"], note: "2026-11-11专属文档：固定720p、不发送resolution；4–15秒，9图/3音频，单个素材≤15MB，按次¥0.9；不支持参考视频与adaptive比例。旧参数保留并提示修改，不静默裁剪。" },
  "SD2.0特价933-线路五": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["720p"], images: 9, videos: 3, audios: 3, httpsOnly: true, referenceOnly: true, requiresReference: true,
    ratios: ["21:9", "16:9", "3:2", "4:3", "1:1", "3:4", "2:3", "9:16"], fields: ["images", "videos", "audios"], note: "必须至少一个参考素材，不支持纯文生视频；按次计费。" },
  "SD2.0满血稳定933-线路六": { group: "视频SD2.0", min: 5, max: 15, resolutions: ["720p"], images: 9, videos: 3, audios: 3, httpsOnly: true, referenceOnly: true, ratios: ["16:9", "9:16", "1:1"], fields: ["images", "videos", "audios"] },
  "SD2.0特价933-线路七": { group: "视频SD2.0", min: 10, max: 15, resolutions: ["720p"], commonTextOnly: true, adaptiveRatio: true, ratios: ["adaptive", "16:9", "9:16", "4:3", "3:4", "1:1"],
    note: "当前目录声明10–15秒、720p与9图/3视频/3音频；当前逐型号文档尚无线路七素材字段。本次接通统一文本接口；参考生成等待供应商公开专属字段，未借用其他线路。" },
  "SD2.0fast稳定903A": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["720p"], images: 9, videos: 0, audios: 3 },
  "SD2.0fast特价稳定903z": { group: "视频SD2.0", min: 4, max: 15, resolutions: ["720p"], omitResolution: true, images: 9, videos: 0, audios: 0, referenceOnly: true, httpsOnly: true,
    sourceConflict: "接口指南列出视频与音频，当前分组的型号说明明确只接受参考图。",
    maxImageBytes: 15_000_000, fields: ["images", undefined, undefined], ratios: ["16:9", "9:16"] },
  "SD2.5特价A": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], images: 10, videos: 0, audios: 5, requiresImage: true, referenceOnly: true, httpsOnly: true, ratios: wideRatios, defaultRatio: "9:16", fields: ["images", undefined, "audios"], mediaTotalSeconds: 30,
    note: "固定720p，至少一张参考图；音频总长上限30秒。接口文档的素材字段是 images 和 audios，旧目录描述仍列有480p。" },
  "SD2.5特价S": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 30, videos: 0, audios: 10, referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", undefined, "audios"],
    note: "供应商建议携带至少一张参考图。纯文生请求由供应商决定是否受理。" },
  // This new exact ID has no model-specific row in the guide. Only the guide's
  // common in-sale video JSON fields apply. Never inherit 900D's media contract.
  "SD2.0fast900": { group: "视频SD2.0", min: 1, max: 15, images: 0, videos: 0, audios: 0, commonTextOnly: true,
    note: "2026-10-17 当前完整型号已上架；统一在售视频协议仅确认文本模式的 model / prompt / seconds / resolution / aspect_ratio。分辨率为开放字符串；时长 1–15 秒是用户指定的 Seedance 2.0 兜底。专属素材字段与范围尚未公布，当前文本模式不传素材。" },
  "SD2.0fast稳定900D": { group: "视频SD2.0", min: 5, max: 15, durations: [5, 10, 15], ratios: ["9:16"], resolutions: ["720p"], images: 9, videos: 0, audios: 0, fields: ["reference_images", undefined, undefined] },
  "SD2.0mini稳定900B": { group: "视频SD2.0", min: 5, max: 15, resolutions: ["720p"], images: 9, videos: 0, audios: 0, fields: ["image_urls", undefined, undefined] },
  "SD2.0mini稳定903C": { group: "视频SD2.0", min: 5, max: 10, resolutions: ["480p"], images: 9, videos: 0, audios: 3, fields: ["image_urls", undefined, "audio_urls"] },
  "SD2.5特价30-10-10-线路一": { group: "视频SD2.5", min: 5, max: 30, resolutions: ["720p"], images: 30, videos: 10, audios: 10, fields: ["images", "videos", "audios"] },
  "SD2.5特价30-10-10-线路二": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], images: 30, videos: 10, audios: 10, httpsOnly: true, fields: ["image_urls", "video_urls", "audio_urls"] },
  "SD2.5特价30-10-10-线路三": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], images: 30, videos: 10, audios: 10, fields: ["images", "video_refs", "audio_refs"] },
  "SD2.5特价30-10-10-线路四": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], images: 30, videos: 10, audios: 10, fields: ["images", "videos", "audios"] },
  "SD2.5特价30-10线路一": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], images: 30, videos: 0, audios: 10, fields: ["image_urls", undefined, "audio_urls"], note: "专属文档固定 720p；价格 schema 同时列出 480p/720p。报价保留原始档位，生成按专属文档使用 720p；480p 生成能力未实测。" },
  "SD2.5特价30-10线路二": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], omitResolution: true, images: 30, videos: 10, audios: 10, httpsOnly: true, referenceOnly: true, ratios: ["auto", ...wideRatios], mediaMinSeconds: 2, mediaTotalSeconds: 30, totalAssets: 30, fields: ["images", "videos", "audios"],
    note: "固定720p、4–30秒。支持 auto 自适应及六种固定比例；30图/10视频/10音频，素材合计≤30项，视频、音频分别合计≤30秒，单段至少2秒。" },
  "SD2.5特价301010线路一": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], omitResolution: true, images: 30, videos: 10, audios: 10, referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", "videos", "audios"],
    sourceConflict: "计价字段 ratio 列出 auto。该线路的请求专章 §5.4 仅列六种固定 aspect_ratio。" },
  "SD2.5特价301010线路三": { group: "视频SD2.5", min: 4, max: 30, resolutions: ["720p"], omitResolution: true, images: 10, videos: 5, audios: 5,
    referenceOnly: true, httpsOnly: true, totalAssets: 20, ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"], fields: ["images", "videos", "audios"] },
  "SD2.5特价301010线路四": { group: "视频SD2.5", min: 10, max: 30, resolutions: ["720p"], omitResolution: true, images: 30, videos: 10, audios: 10, referenceOnly: true, httpsOnly: true, adaptiveRatio: true,
    ratios: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4", "adaptive"], maxImageBytes: 50_000_000, maxVideoBytes: 50_000_000, maxAudioBytes: 15_000_000, fields: ["images", "video_refs", "audio_refs"] },
  "SD2.5特价900线路一": { group: "视频SD2.5", min: 5, max: 30, resolutions: ["720p"], images: 9, videos: 0, audios: 0, fields: ["images", undefined, "audios"] },
  "满血seedance-2.5全参A": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["720p"], omitResolution: true, images: 30, videos: 0, audios: 10, referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", undefined, "audios"],
    note: "固定720p，4–30秒；30图/10音频，不支持参考视频。素材使用HTTPS直链，按输出秒数计费。" },
  "满血seedance-2.5全参B": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["480p", "720p"], images: 30, videos: 0, audios: 10, fields: ["imageUrls", undefined, "audioUrls"], note: "供应商说明此线路成片带数字水印，仅 480p / 720p，按秒计费；不提供 1080p。" },
  "满血seedance-2.5全参C": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["480p", "720p", "1080p"], images: 30, videos: 10, audios: 10,
    referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", "video_refs", "audio_refs"],
    note: "按输出时长及所选分辨率计价，参考素材不另计费。" },
  "稳定seedance-2.5全参D": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["480p", "720p", "1080p"], images: 30, videos: 10, audios: 10, referenceOnly: true, httpsOnly: true, ratios: wideRatios, mediaTotalSeconds: 30, fields: ["images", "videos", "audios"],
    note: "30图/10视频/10音频；视频、音频各合计≤30秒；单段时长由上游校验。按输出秒数计费，分辨率决定对应费率。" },
  "稳定seedance-2.5全参E": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 30, videos: 10, audios: 10, referenceOnly: true, httpsOnly: true, mediaMinSeconds: 2, mediaTotalSeconds: 30,
    ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"], fields: ["images", "videos", "audios"], note: "2026-10-28专属文档：480p/720p/1080p，省略默认720p；30图/10视频/10音频，4–30秒；不支持adaptive；按输出秒数计费，参考素材不另加价。素材时长沿既有已声明限制校验。" },
  "官转seedance-2.0全参": { group: "稳定满血视频模型", min: 4, max: 15, resolutions: ["720p", "1080p"], images: 9, videos: 0, audios: 3, referenceOnly: true, httpsOnly: true, adaptiveRatio: true,
    ratios: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"], mediaMinSeconds: 2, mediaTotalSeconds: 15, audioRequiresVisual: true, fields: ["images", undefined, "audios"] },
  "官转seedance-2.5全参": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["720p", "1080p"], images: 30, videos: 10, audios: 10, referenceOnly: true, httpsOnly: true, adaptiveRatio: true,
    ratios: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"], mediaMinSeconds: 2, mediaTotalSeconds: 30, timedReferences: { min: 2, max: 30, total: 30 }, inputDurationBilling: true, billingSecondsConflict: true, fields: ["images", "videos", "audios"],
    note: "参考视频每段须带durationMs或seconds，至少2秒、总长≤30秒；文档计费秒为输出加参考视频秒，价格schema的seconds说明仍写输出秒，保留计价冲突。" },
  "稳定seedance-2.5参图参音F": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["480p"], images: 30, videos: 0, audios: 10, maxImageBytes: 10_000_000, maxAudioBytes: 10_000_000, fields: ["images", undefined, "audios"],
    sourceConflict: "2026-10-31专属文档§5.4写单素材≤10 MB（10,000,000字节），同日价格目录描述写10 MiB（10,485,760字节）。应用采用两源共同允许的10,000,000字节上限，保留单位差异；未实测供应商精确字节边界。",
    note: "2026-10-31官网专属指南§5.1/§5.4：固定480p、4–30秒，30图/10音频，不支持参考视频。单个图片/音频按10 MB上限校验，单位冲突见来源说明。" },
  "wan3.0-video": { group: "视频WAN3", min: 2, max: 30, resolutions: ["720p", "1080p"], images: 10, videos: 1, audios: 1,
    wanJson: true, referenceOnly: true, httpsOnly: true, ratios: ["16:9", "9:16", "4:3", "3:4"], fields: ["images", "videos", "audios"], videoRequiresImage: true,
    fixedOutputResolution: "720p", mediaMinSeconds: 1, mediaTotalSeconds: 15, totalAssets: 10,
    note: "固定输出 720p，选择 1080p 同价。参考视频需同时提供参考图，参考视频和音频每段 1–15 秒，全部参考素材共限 10 项。" },
  "wan4.0-video": { group: "视频WAN3", min: 2, max: 45, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 50, videos: 0, audios: 10,
    wanJson: true, httpsOnly: true, exclusiveFrames: true, lastRequiresFirst: true, ratios: wideRatios, fields: ["images", undefined, "audios"] },
  "wan4.0-videos": { group: "视频WAN3", min: 4, max: 45, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 50, videos: 0, audios: 10,
    wanJson: true, httpsOnly: true, firstFrameOnly: true, totalAssets: 60, ratios: wideRatios, maxPromptLength: 15000, fields: ["images", undefined, "audios"],
    note: "按分辨率计次。首帧计入 50 张参考图，最多 10 段音频，不接受尾帧或参考视频。" },
  "wan3.0-videoAS": { group: "视频WAN3", min: 4, max: 30, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 10, videos: 5, audios: 5,
    wanJson: true, exclusiveFrames: true, lastRequiresFirst: true, httpsOnly: true, ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "auto"], fields: ["images", "videos", "audios"],
    note: "按分辨率和输出秒数计费。尾帧需搭配首帧，使用首尾帧时请移除参考素材。" },
  "Magi2": { group: "视频-其他", min: 4, max: 10, resolutions: ["1080p"], omitResolution: true, images: 10, videos: 5, audios: 5,
    referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", "videos", "audios"], maxPromptLength: 20000 },
  "Vidu-Q4": { group: "视频-其他", min: 4, max: 10, resolutions: ["720p"], omitResolution: true, images: 15, videos: 0, audios: 3,
    requiresImage: true, referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", undefined, "audios"], maxPromptLength: 12000 },
  "MiniMax-H3": { group: "视频-其他", min: 20, max: 30, durations: [20, 30], resolutions: ["720p"], omitResolution: true, images: 9, videos: 3, audios: 3,
    referenceOnly: true, httpsOnly: true, ratios: ["16:9", "9:16"], fields: ["images", "videos", "audios"],
    note: "固定 720p，时长选 20 秒或 30 秒。两段提示词之间单独写一行 ------。" },
  "MiniMax-H3-720P": { group: "视频-其他", min: 15, max: 15, resolutions: ["720p"], omitResolution: true, images: 8, videos: 3, audios: 3, totalAssets: 14,
    referenceOnly: true, httpsOnly: true, ratios: ["16:9", "9:16"], fields: ["images", "videos", "audios"] },
  "特惠seedance-2.5图音E": { group: "稳定满血视频模型", min: 4, max: 30, resolutions: ["480p", "720p", "1080p"], defaultResolution: "720p", images: 30, videos: 10, audios: 10,
    referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", "videos", "audios"], note: "使用参考视频时，供应商建议将时长设为 5 秒以上。" },
  "wan3.0-videos": { group: "视频WAN3", min: 5, max: 30, resolutions: ["1080p"], images: 10, videos: 5, audios: 5, wanJson: true, referenceOnly: true, httpsOnly: true, ratios: wideRatios, fields: ["images", "videos", "audios"],
    note: "固定1080p，5–30整数秒；JSON公网HTTPS直链最多10图/5视频/5音频，按次计费2.2元。" },
  "wan3.0-video-prime": { group: "视频WAN3", min: 2, max: 30, resolutions: ["480p", "720p", "1080p"], images: 10, videos: 5, audios: 5, wan: true },
  // These historical exact -S contracts retain their original URL fields.
  // The current wan3.0-video JSON update must not rewrite other exact IDs.
  "wan3.0-video-S": { group: "视频WAN3", min: 2, max: 30, resolutions: ["480p", "720p", "1080p"], images: 10, videos: 5, audios: 5, wanJson: true, referenceOnly: true, httpsOnly: true, fields: ["reference_images", "videos", "audios"] },
  "wan3.0-video-prime-S": { group: "视频WAN3", min: 2, max: 30, resolutions: ["480p", "720p", "1080p"], images: 10, videos: 5, audios: 5, wanJson: true, referenceOnly: true, httpsOnly: true, fields: ["reference_images", "videos", "audios"] },
  "wan3.0-video特价720": { group: "视频WAN3", min: 5, max: 30, durations: [5, 10, 15, 30], defaultDuration: 30, resolutions: ["720p"], omitResolution: true, images: 10, videos: 0, audios: 5, wanJson: true, referenceOnly: true, httpsOnly: true, optionalTimedAudio: true, fields: ["reference_image_urls", undefined, "reference_audio_urls"], note: "固定720p；时长仅5/10/15/30秒，默认30秒，不自动对齐用户输入；10图/5音频，不支持参考视频。" },
  "wan3.0-video特价1080": { group: "视频WAN3", min: 8, max: 30, resolutions: ["720p", "1080p"], defaultResolution: "1080p", minimumDurationByResolution: { "720p": 10, "1080p": 8 }, images: 10, videos: 0, audios: 5, wanJson: true, referenceOnly: true, httpsOnly: true, ratios: ["16:9", "9:16", "1:1"], fields: ["reference_image_urls", undefined, "reference_audio_urls"],
    note: "720p为10–30秒，1080p为8–30秒。按输出秒计费。" },
  "Minimax-h3-933特价": { group: "视频-MnimaxH3", min: 5, max: 20, resolutions: ["768p", "1080p"], defaultResolution: "768p", images: 9, videos: 3, audios: 3, referenceOnly: true, httpsOnly: true, ratios: ["21:9", "16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16"], defaultRatio: "9:16", fields: ["images", "videos", "audios"], note: "带参考图时，输出比例由参考图决定。" },
};
const reviewed20261022 = new Set(["wan3.0-video特价720", "wan3.0-video特价1080", "Minimax-h3-933特价", "SD2.5特价30-10线路二", "SD2.0特价933-线路七"]);
const reviewed20261025 = new Set(["稳定seedance-2.5全参D", "稳定seedance-2.5全参E", "官转seedance-2.0全参", "官转seedance-2.5全参", "SD2.5特价301010线路一", "SD2.5特价301010线路三", "SD2.5特价301010线路四", "SD2.5特价30-10线路二"]);
const reviewed20261028 = new Set(["SD2.0特价稳定903z", "SD2.0mini特价稳定903z", "稳定seedance-2.5全参E", "SD2.5特价301010线路三", "SD2.5特价30-10线路二", "wan3.0-video特价1080"]);
const reviewed20261029 = new Set(["满血seedance-2.5全参C"]);
const reviewed20261031 = new Set(["SD2.0特价稳定903z", "SD2.0mini特价稳定903z", "wan3.0-video"]);
const reviewed20261118 = new Set(["SD2.0特价稳定903z", "SD2.0fast特价稳定903z", "SD2.5特价A", "SD2.5特价S", "SD2.5特价301010线路一", "SD2.5特价30-10线路二", "Minimax-h3-933特价", "wan3.0-video", "wan3.0-video特价1080"]);
const reviewed20261111 = new Set(["SD2.0特价稳定903z", "SD2.0mini特价稳定903z", "SD2.0fast特价稳定903z", "SD2.5特价30-10线路二", "SD2.5特价301010线路一", "SD2.5特价S"]);
const reviewed20261106 = new Set(["SD2.0满血稳定933-线路一", "SD2.5特价30-10线路二", "SD2.5特价301010线路一", "满血seedance-2.5全参A", "wan3.0-video", "wan3.0-videos"]);
const reviewed20261020 = new Set(["SD2.0满血稳定933-线路一", "SD2.0满血稳定933-线路四", "满血seedance-2.5全参A", "满血seedance-2.5全参B", "满血seedance-2.5全参C", "wan3.0-video", "wan3.0-video-prime"]);
const reviewed20261021 = new Set(["SD2.0满血稳定933-线路二", "SD2.0特价933-线路五", "SD2.0满血稳定933-线路六", "SD2.5特价30-10线路二", "稳定seedance-2.5全参D"]);
const reviewed20261202 = new Set(["wan3.0-video", "wan3.0-videoAS", "Magi2", "Vidu-Q4", "MiniMax-H3-720P", "特惠seedance-2.5图音E", "满血seedance-2.5全参C", "稳定seedance-2.5全参D", "SD2.5特价301010线路三"]);
const reviewed20261208 = new Set(["wan4.0-video", "wan4.0-videos", "wan3.0-video", "SD2.5特价301010线路三"]);
const reviewed20261214 = new Set(["wan4.0-videos", "wan3.0-videoAS", "Magi2", "Vidu-Q4", "MiniMax-H3", "SD2.0特价稳定903z", "SD2.0fast特价稳定903z"]);
const strictContract = (id: string) => reviewed20261214.has(id) || reviewed20261208.has(id) || reviewed20261021.has(id) || reviewed20261022.has(id) || reviewed20261025.has(id) || reviewed20261028.has(id) || reviewed20261029.has(id) || reviewed20261031.has(id) || reviewed20261106.has(id) || reviewed20261111.has(id) || reviewed20261118.has(id) || reviewed20261202.has(id);
export function isJijiuApiUrl(value: unknown): boolean {
  try { const u = new URL(String(value)); return u.origin === "https://newapi.jijiucanvas.com" && !u.username && !u.password && !u.search && !u.hash && /^(?:\/v1)?\/?$/u.test(u.pathname); }
  catch { return false; }
}
function contract(id: string, current?: ModelDescriptor): Contract | undefined {
  if (["manual", "paid-test"].includes(String(current?.metadata?.source)) || current?.metadata?.protocolEvidence === "paid-test") return undefined;
  return Object.hasOwn(contracts, id) ? contracts[id] : undefined;
}
export const jijiuVideoModelIds = (): string[] => Object.keys(contracts);
export const isJijiuVideoModel = (id: string, current?: ModelDescriptor): boolean => Boolean(contract(id, current));
export const isJijiuWanVideoModel = (id: string | undefined): boolean => Boolean(id && contracts[id]?.wan);
export const jijiuVideoGroupMismatch = (settings: Readonly<Record<string, unknown>> | undefined): boolean => settings?.accountKeyGroup !== undefined && settings.modelGroup !== undefined && settings.accountKeyGroup !== settings.modelGroup;
function groupAllowed(id: string, c: Contract, group: string | undefined): boolean {
  // Keep the historical descriptor for existing records and task recovery.
  if (id === "wan3.0-video" && group === "视频WAN3") return false;
  return !group || group === c.group || c.group === "视频SD2.5" && group === "视频SD.2.5" || group === "auto" || id === "SD2.0fast稳定903A" && group === "vip";
}
export function jijiuVideoModel(id: string, current?: ModelDescriptor, group?: string): ModelDescriptor | undefined {
  const c = contract(id, current); if (!c) return undefined;
  const min = c.min, max = c.max;
  const metadata = { ...current?.metadata };
  for (const key of ["durationRangeUnverified", "durationRangeSource", "durationRangeFallbackFamily", "userFallbackDurationRange", "resolutionRangeUnverified", "videoParameterConfirmedDefaults", "videoResolutionAllowsCustom", "videoDurationValues", "videoSupportsAutomaticDuration", "videoAutomaticDurationPrechargeSeconds", "videoAutomaticDurationSettlement"]) delete metadata[key];
  if (reviewed20261214.has(id) || reviewed20261106.has(id) || reviewed20261111.has(id) || reviewed20261118.has(id) || reviewed20261202.has(id)) {
    for (const key of ["videoContractSourceConflict", "videoFixedOutputResolution", "videoResolutionOmittedFromRequest", "videoReferenceMaxImageBytes", "videoReferenceMaxVideoBytes", "videoReferenceMaxAudioBytes", "videoReferenceCapabilitiesUnpublished", "videoReferenceFieldsUnpublished", "videoDeclaredReferenceLimits", "videoContractNote"])
      delete metadata[key];
  }
  // Retire only this exact line's former input-duration contract. Saved inputs
  // remain on the request and are rejected below, rather than silently changed.
  if (id === "稳定seedance-2.5全参E" || id === "稳定seedance-2.5全参D" || id === "wan3.0-video") {
    delete metadata.billingIncludesInputDuration;
    delete metadata.priceContractWarning;
    delete metadata.jijiuReferenceVideoDurationBilling;
    delete metadata.referenceVideoObjects;
    delete metadata.videoReferenceDurationRange;
  }
  if (id === "wan3.0-video") delete metadata.videoReferenceAudioRequiresVisual;
  if (metadata.jijiuGroupUnavailable === true && groupAllowed(id, c, group)) { delete metadata.canvasUnavailableReason; delete metadata.canvasRunnable; }
  const parameters: ModelParameterDescriptor[] = [
    { key: "duration", label: "视频时长", control: c.wan || c.durations || min === max ? "select" : "number", valueType: "integer", step: 1,
      ...(c.defaultDuration === undefined ? {} : { default: c.defaultDuration }),
      ...(c.minimumDurationByResolution ? { constraints: Object.entries(c.minimumDurationByResolution).map(([value, limit]) => ({ when: [{ parameter: "resolution", values: [value] }], min: limit })) } : {}),
      ...(c.wan || c.durations ? { min: c.wan ? -1 : min, max, options: [...(c.wan ? [{ label: "自动时长（-1）", value: -1 }] : []), ...(c.durations ?? Array.from({ length: max - min + 1 }, (_, i) => min + i)).map(value => ({ label: `${value} 秒`, value }))] }
        : c.openDuration ? { min: 1, allowCustomValue: true } : { ...(min === max ? { default: min, options: [{ label: `${min} 秒`, value: min }] } : {}), min, max }),
      description: c.commonTextOnly && id === "SD2.0fast900" ? "供应商未公布此完整型号时长范围，按用户指定 Seedance 2.0 兜底使用 1–15 秒；这不是供应商官方范围。" : c.openDuration ? "官网画布提供 4–15 秒选择，API真实上下限未确认；按用户填写的正整数发送，保留旧值。" : c.wan ? "支持 2–30 秒正整数或 -1 自动时长；自动按 30 秒预扣，出片后按真实时长结算差额。参考视频与输出合计不超过 30 秒，输入与输出秒数分别向上取整计费。" : "留空采用供应商线路默认时长；超范围或旧值请改选，不静默裁剪。" },
    { key: "resolution", label: "输出分辨率", control: c.resolutions?.length ? "select" : "text", valueType: "string",
      ...(c.resolutions?.length ? { options: c.resolutions.map(value => ({ label: value, value })), ...(c.defaultResolution ? { default: c.defaultResolution } : {}), ...(c.note ? { description: c.note } : {}) }
        : { allowCustomValue: true, placeholder: "供应商默认（留空）", description: c.note ?? "供应商声明 resolution 字符串字段；按填写值发送，由当前分组与型号校验。留空不发送。" }) },
    { key: "size", label: "输出像素尺寸", control: "text", valueType: "string", allowCustomValue: true, placeholder: "如 1280x720",
      description: "供应商声明的 WIDTHxHEIGHT 字段，服务端换算到对应分辨率档；留空不发送，输入范围由当前分组与型号处理。" },
    { key: "aspect_ratio", label: "画面比例", control: c.ratios ? "select" : "text", valueType: "string", placeholder: "供应商默认（留空）",
      ...(c.ratios ? { options: c.ratios.map(value => ({ label: value, value })) } : {}),
      ...(c.defaultRatio ? { default: c.defaultRatio } : {}),
      description: c.ratios ? "供应商声明的比例；留空不发送，按画面自适应。" : c.adaptiveRatio ? "可填写 adaptive 或自定义正数宽高比；留空不发送，保留用户原值。" : "快捷比例来自供应商官方示例，也可填写自定义正数宽高比；留空不发送比例，由供应商决定，官方未公布具体默认比例。" },
    { key: "seed", label: "随机种子", control: "number", valueType: "integer" },
    ...(c.inputDurationBilling && !c.timedReferences ? [{ key: "reference_video_seconds", label: "参考视频总时长", control: "number" as const, valueType: "number" as const, min: 0, description: "带参考视频时必填真实总秒数，参与上游计费；不按素材条数估算。" }] : []),
    ...(!c.wan && !c.wanJson ? [{ key: "negative_prompt", label: "负面提示词", control: "text" as const, valueType: "string" as const }] : []),
    ...(c.minimax ? [
      { key: "watermark", label: "平台水印", control: "toggle" as const, valueType: "boolean" as const },
      { key: "prompt_optimizer", label: "提示词优化", control: "toggle" as const, valueType: "boolean" as const },
      { key: "callback_url", label: "完成回调地址", control: "text" as const, valueType: "string" as const, placeholder: "公网 HTTP(S) URL", description: "官网仅为 MinimaxH3 标准/漫剧线路声明此字段；留空不发送。" },
    ] : []),
  ];
  // The current plaza lists both WAN 4 variants. Its billing expressions take
  // precedence over the superseded flat rate in the general API guide.
  const staleGuide = id === "wan4.0-videos" && current?.pricing?.sourceUrl === JIJIU_VIDEO_DOCS && current.pricing.kind === "per-request";
  if (staleGuide && current) {
    delete metadata.officialCatalogPricing;
    delete metadata.priceLabel;
    current = { ...current };
    delete current.pricing;
  }
  if ((id === "wan4.0-video" || id === "wan4.0-videos" || id === "wan3.0-videoAS") && group === "视频WAN3" &&
      current?.pricing?.sourceUrl === "https://newapi.jijiucanvas.com/api/pricing" && current.pricing.tiers?.length) {
    metadata.priceLabel = mediaPricingLabel(current.pricing);
    metadata.officialCatalogPricing = current.pricing;
    metadata.officialCatalogPriceGroupVerified = true;
  }
  return { ...current, id, name: current?.name ?? id, operations: c.requiresReference || c.requiresImage ? ["video.image-to-video"] : c.commonTextOnly ? ["video.generate"] : ["video.generate", "video.image-to-video"], inputKinds: c.commonTextOnly ? ["text"] : ["text", "image", "image[]", ...(c.videos !== 0 ? ["video" as const, "video[]" as const] : []), ...(c.audios !== 0 ? ["audio" as const, "audio[]" as const] : [])], outputKinds: ["video"], parameters: c.commonTextOnly || strictContract(id) ? parameters.filter(parameter => ["duration", "resolution", "aspect_ratio"].includes(parameter.key)) : parameters,
    limits: { ...(c.images === undefined ? {} : { maxInputImages: c.images }), ...(c.videos === undefined ? {} : { maxInputVideos: c.videos }), ...(c.audios === undefined ? {} : { maxInputAudios: c.audios }), ...(c.totalAssets ? { maxInputAssets: c.totalAssets } : {}), ...(c.maxPromptLength ? { maxPromptCharacters: c.maxPromptLength } : {}), ...(c.wan ? { maxInputVideoDurationSeconds: 15 } : {}) },
    metadata: { ...metadata, supplier: "jijiu", modality: "video", catalogCapability: "video", operationsSource: "declared", outputKindsSource: "declared", protocol: "openai-videos", documentationUrl: JIJIU_VIDEO_DOCS,
      endpointPath: "/v1/videos", endpointMethod: "POST", parameterSource: "supplier-documented-contract", protocolEvidence: "supplier-documentation", generationVerified: false, videoContractCheckedAt: reviewed20261214.has(id) ? "2026-12-14" : id === "wan4.0-video" ? "2026-12-12" : reviewed20261208.has(id) ? "2026-12-08" : ["SD2.5特价30-10线路二", "SD2.5特价301010线路一"].includes(id) ? "2026-12-07" : ["wan3.0-video", "Magi2", "SD2.5特价301010线路三"].includes(id) ? "2026-12-06" : reviewed20261202.has(id) ? "2026-12-02" : reviewed20261118.has(id) ? "2026-11-18" : reviewed20261111.has(id) ? "2026-11-11" : reviewed20261106.has(id) ? "2026-11-06" : reviewed20261031.has(id) || id === "稳定seedance-2.5参图参音F" ? "2026-10-31" : reviewed20261029.has(id) ? "2026-10-29" : reviewed20261028.has(id) ? "2026-10-28" : reviewed20261025.has(id) ? "2026-10-25" : reviewed20261022.has(id) ? "2026-10-22" : reviewed20261021.has(id) ? "2026-10-21" : reviewed20261020.has(id) ? "2026-10-20" : "2026-10-17",
      ...(c.sourceConflict ? { videoContractSourceConflict: c.sourceConflict } : {}),
      ...(c.billingSecondsConflict ? { jijiuBillingSecondsConflict: true } : {}),
      ...(c.audioRequiresVisual ? { videoReferenceAudioRequiresVisual: true } : {}),
      videoMinDuration: c.openDuration ? undefined : min, videoMaxDuration: c.openDuration ? undefined : max, ...(c.durations ? { videoDurationValues: [...c.durations] } : min === max ? { videoDurationValues: [min], videoParameterConfirmedDefaults: { duration: min } } : {}), videoSupportedResolutions: [...(c.resolutions ?? [])],
      ...(c.defaultDuration !== undefined || c.defaultRatio || c.defaultResolution ? { videoParameterConfirmedDefaults: { ...(c.defaultDuration === undefined ? {} : { duration: c.defaultDuration }), ...(c.defaultRatio ? { aspect_ratio: c.defaultRatio } : {}), ...(c.defaultResolution ? { resolution: c.defaultResolution } : {}) } } : {}),
      ...(c.omitResolution ? { videoFixedOutputResolution: c.resolutions?.[0], videoResolutionOmittedFromRequest: true } : {}),
      ...(c.fixedOutputResolution ? { videoFixedOutputResolution: c.fixedOutputResolution } : {}),
      ...(c.maxImageBytes ? { videoReferenceMaxImageBytes: c.maxImageBytes, videoReferenceMaxVideoBytes: c.maxVideoBytes, videoReferenceMaxAudioBytes: c.maxAudioBytes } : {}),
      videoParameterAliases: { duration: ["seconds", "duration_seconds"], aspect_ratio: ["ratio"] },
      ...(c.commonTextOnly ? { ...(id === "SD2.0fast900" ? { durationRangeSource: "user-fallback", durationRangeFallbackFamily: "seedance-2.0", userFallbackDurationRange: { min: 1, max: 15 } } : {}),
        videoReferenceCapabilitiesUnpublished: true, ...(id === "SD2.0特价933-线路七" ? { videoDeclaredReferenceLimits: { images: 9, videos: 3, audios: 3 }, videoReferenceFieldsUnpublished: true } : {}) } : {}),
      ...(!c.resolutions?.length ? { resolutionRangeUnverified: true, videoResolutionAllowsCustom: true } : {}),
      videoAspectRatioPresets: c.ratios ? c.ratios.map(value => ({ label: value, value })) : [...(c.adaptiveRatio ? [{ label: "自适应（adaptive）", value: "adaptive" }] : []), { label: "16:9（横屏）", value: "16:9" }, { label: "9:16（竖屏）", value: "9:16" }, { label: "1:1（方形）", value: "1:1" }],
      ...(c.firstFrameOnly ? { supportsLastFrame: false } : {}), remoteMediaUrlsOnly: !c.wan, supportsFirstLastFrames: !c.wan && !c.referenceOnly && !c.commonTextOnly, videoSupportsFirstLastFrames: !c.wan && !c.referenceOnly && !c.commonTextOnly, allowFrameMediaMix: !c.wan && !c.referenceOnly && !c.commonTextOnly && !c.exclusiveFrames, videoReferenceImageLimit: c.images, videoReferenceVideoLimit: c.videos, videoReferenceAudioLimit: c.audios,
      ...(c.wan ? { videoDurationValues: [-1, ...Array.from({ length: max - min + 1 }, (_, i) => min + i)], videoMediaTransport: "multipart-files", videoReferenceAudioRequiresVisual: true, videoSupportsAutomaticDuration: true,
        videoAutomaticDurationPrechargeSeconds: 30, videoAutomaticDurationSettlement: "actual-duration" } : {}),
      ...(c.wanJson ? { videoMediaTransport: "json-urls", videoSupportsAutomaticDuration: false } : {}),
      parameterControlsUnavailable: false, jijiuVideoContract: true, ...(group ? { jijiuContractGroup: group } : {}), ...(c.note ? { videoContractNote: c.note } : {}), ...(c.wan ? { videoContractNote: "无素材使用 JSON；有素材使用 multipart 原文件。参考视频总时长最多 15 秒；参考视频与输出合计最多 30 秒，输入与输出秒数分别向上取整后合计计费。seconds=-1 自动时长按 30 秒预扣，出片后按真实时长结算差额。" } : {}),
      ...(c.minimax ? { durationRangeUnverified: true, videoDocumentedCanvasDurationRange: { min: 4, max: 15 }, videoApiDurationRangeUnverified: true, videoResolutionOutputUnverified: true, videoContractNote: "当前官方文档画布选择为 4–15 秒；API真实上下限未确认，正整数按填写值发送。顶层分辨率/放大字段尚未完成上游传递，选择档位不代表实际输出已核验。" } : {}),
      ...(c.wan || c.inputDurationBilling ? { billingIncludesInputDuration: true, priceContractWarning: "按参考视频总时长加输出时长计费；未计入输入视频时长时不显示输出秒数推算的总价。" } : {}),
      ...(c.timedReferences ? { jijiuReferenceVideoDurationBilling: true, referenceVideoObjects: true, videoReferenceDurationRange: c.timedReferences } : {}),
      ...(c.requiresReference || c.requiresImage ? { videoRequiresReference: true } : {}),
      ...(c.minimumDurationByResolution ? { videoMinDurationByResolution: c.minimumDurationByResolution } : {}),
      jijiuGroupUnavailable: !groupAllowed(id, c, group), ...(!groupAllowed(id, c, group) ? { canvasRunnable: false, canvasUnavailableReason: "当前极九分组未上架此完整型号。" } : {}) } };
}
const list = (v: unknown): unknown[] => v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
const aliases = { image: ["images", "imageUrls", "image_refs", "input_reference", "reference_images", "reference_image_urls", "image_urls", "image_url", "image"], video: ["reference_videos", "videoUrls", "video_refs", "videos", "video_urls", "video_url"], audio: ["reference_audio_urls", "reference_audios", "audioUrls", "audio_refs", "audios", "audio_urls", "audio_url"] } as const;
/** Billing selectors are application facts; never send these instead of wire fields. */
export function jijiuVideoPricingParameters(id: string, parameters: Readonly<Record<string, unknown>>, pricing?: ModelDescriptor["pricing"]): Record<string, unknown> {
  const next = { ...parameters };
  const native = aliases.video.some(key => list(parameters[key]).length > 0);
  const declared = parameters.has_reference_video ?? parameters.has_video_ref;
  const reference = native ? true : declared === true || declared === "true" ? true : declared === false || declared === "false" ? false : undefined;
  if (reference !== undefined) next.has_video_ref = reference;
  if (id === "稳定seedance-2.5全参D" && (!pricing || pricing.tiers?.some(tier => String(tier.value).endsWith("_video")))) {
    if (reference === undefined) delete next.resolution;
    else if (reference && typeof parameters.resolution === "string" && /^(?:480|720|1080)p$/u.test(parameters.resolution)) next.resolution = `${parameters.resolution}_video`;
  }
  return next;
}
function materialFields(c?: Contract): readonly [string, string | undefined, string | undefined] {
  return c?.fields ?? (c?.wan ? ["images", "videos", "audios"] : ["images", "reference_videos", "reference_audios"]);
}
function references(request: NormalizedRequest, kind: keyof typeof aliases): unknown[] {
  const wan = isJijiuWanVideoModel(request.model);
  const timed = kind === "video" && contracts[request.model ?? ""]?.timedReferences;
  const values = [...aliases[kind].flatMap(key => list(request.parameters?.[key])), ...(request.assets ?? []).filter(a => a.kind === kind && (!a.role || a.role === "reference")).map(a => wan ? a : timed ? { url: a.url, durationMs: a.durationSeconds === undefined ? undefined : a.durationSeconds * 1000 } : a.url)];
  if (!timed) return values;
  const normalized = values.map(value => { if (!value || typeof value !== "object" || Array.isArray(value)) return value; const v = value as Record<string, unknown>;
    const seconds = v.seconds ?? v.duration_seconds; return { url: v.url, ...(v.durationMs !== undefined ? { durationMs: v.durationMs } : typeof seconds === "number" ? { durationMs: seconds * 1000 } : {}) }; });
  // Parameters and canvas edges can describe the same reference. Keep its
  // original first position, without sending/charging it twice.
  const seen = new Set<string>();
  return normalized.filter(value => { const key = JSON.stringify(value); if (seen.has(key)) return false; seen.add(key); return true; });
}
const frameAssets = (request: NormalizedRequest, role: ProviderAssetInput["role"]) => (request.assets ?? []).filter(a => a.kind === "image" && a.role === role);
function referenceVideoSeconds(value: unknown): number | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const seconds = row.durationMs !== undefined ? typeof row.durationMs === "number" ? row.durationMs / 1000 : undefined : row.seconds ?? row.duration_seconds;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}
/** Exact input-duration billing; missing measured reference facts never become zero. */
export function jijiuVideoBillingSeconds(id: string, parameters: Readonly<Record<string, unknown>>): number | undefined {
  const c = contracts[id]; if (!c?.timedReferences) return undefined;
  const seconds = parameters.duration ?? parameters.seconds;
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds < c.min || seconds > c.max) return undefined;
  const refs = aliases.video.flatMap(key => list(parameters[key]));
  if (!refs.length) return parameters.has_reference_video === false ? seconds : undefined;
  if (c.videos !== undefined && refs.length > c.videos) return undefined;
  const measured = new Map<string, number>();
  for (const item of refs) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return undefined;
    const row = item as Record<string, unknown>, duration = referenceVideoSeconds(item);
    if (!publicUrl(row.url) || duration === undefined || duration < c.timedReferences.min || duration > c.timedReferences.max) return undefined;
    if (measured.has(String(row.url)) && measured.get(String(row.url)) !== duration) return undefined;
    measured.set(String(row.url), duration);
  }
  const total = [...measured.values()].reduce((a, b) => a + b, 0);
  return c.timedReferences.total !== undefined && total > c.timedReferences.total ? undefined : seconds + total;
}
export function normalizeJijiuVideoParameters(request: NormalizedRequest): Record<string, unknown> {
  const s = request.parameters ?? {}, p: Record<string, unknown> = {};
  const fixed = contracts[request.model ?? ""];
  // The guide only promises duration_seconds on some upstream lines. Preserve
  // its value through the seconds field explicitly supported by every line.
  const seconds = s.duration ?? s.seconds ?? s.duration_seconds ?? (fixed?.min !== undefined && fixed.min === fixed.max ? fixed.min : undefined), ratio = s.aspect_ratio ?? s.ratio;
  if (seconds !== undefined && seconds !== "") p.seconds = seconds;
  if (ratio !== undefined && ratio !== "") p.aspect_ratio = ratio;
  if (fixed?.commonTextOnly) {
    if (s.resolution !== undefined && s.resolution !== "") p.resolution = s.resolution;
    return p;
  }
  for (const key of strictContract(request.model ?? "") ? ["resolution"] : ["resolution", "size", "seed", "negative_prompt", "watermark", "prompt_optimizer", "callback_url", "metadata", "reference_video_seconds"])
    if (s[key] !== undefined && s[key] !== "" && !(fixed?.omitResolution && key === "resolution") && !(request.model === "稳定seedance-2.5全参E" && key === "reference_video_seconds")) p[key] = s[key];
  const fields = materialFields(fixed);
  for (const [kind, field] of [["image", fields[0]], ["video", fields[1]], ["audio", fields[2]]] as const) {
    if (!field) continue;
    const values = references(request, kind);
    if (values.length) p[field] = fixed?.wan ? values.map((value, i) => typeof value === "string"
      ? { id: `jijiu-${kind}-${i}`, kind, mimeType: kind === "image" ? "image/png" : kind === "video" ? "video/mp4" : "audio/mpeg", url: value } : value) : values;
  }
  for (const [role, field] of [["firstFrame", "first_frame_image"], ["lastFrame", "last_frame_image"]] as const) {
    const value = s[field] ?? frameAssets(request, role)[0]?.url; if (value !== undefined) p[field] = value;
  }
  return p;
}
function publicUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try { const u = new URL(value); return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password && !/^(?:localhost$|127\.|0\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[(?:::1\]|f[cd][\da-f]*:|fe80:))/iu.test(u.hostname) && !/\.(?:local|localhost)$/iu.test(u.hostname); }
  catch { return false; }
}
export function jijiuVideoRequestIssues(request: NormalizedRequest, current?: ModelDescriptor, group?: string): ValidationIssue[] {
  const c = contract(request.model ?? "", current); if (!c) return [];
  const p = normalizeJijiuVideoParameters(request), source = request.parameters ?? {};
  const issues: ValidationIssue[] = [], add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  if (c.commonTextOnly) {
    for (const key of Object.keys(source)) if (!["duration", "seconds", "duration_seconds", "aspect_ratio", "ratio", "resolution"].includes(key) && source[key] !== undefined && source[key] !== "")
      add(`parameters.${key}`, "此完整型号当前仅接入官方统一文本视频字段；未声明的参数原值已保留，请移除后提交。");
    if (request.assets?.length || request.operation !== "video.generate") add("assets", "此完整型号尚未公布专属素材字段；当前接入文本生成模式，已保存素材保持不变。");
  }
  if (["稳定seedance-2.5全参E", "稳定seedance-2.5全参D"].includes(request.model ?? "") && source.reference_video_seconds !== undefined && source.reference_video_seconds !== "")
    add("parameters.reference_video_seconds", "此线路按输出秒数计费，参考视频使用当前素材字段；已保存的旧计费时长保留，请移除后提交。");
  if (request.model === "MiniMax-H3" && p.seconds === undefined) add("parameters.duration", "请选择 20 秒或 30 秒。");
  if (c.firstFrameOnly && p.last_frame_image) add("assets", "此型号仅支持首帧。");
  if (c.lastRequiresFirst && p.last_frame_image && !p.first_frame_image) add("assets", "使用尾帧时还需提供首帧。");
  if (c.maxPromptLength && Array.from(request.prompt).length > c.maxPromptLength) add("prompt", `此型号提示词最多 ${c.maxPromptLength} 个字符。`);
  if (!groupAllowed(request.model!, c, group)) add("model", "当前极九分组未上架此完整型号。");
  if (p.seconds !== undefined && !(c.wan && p.seconds === -1) && (typeof p.seconds !== "number" || !Number.isSafeInteger(p.seconds) || (c.openDuration ? p.seconds <= 0 : p.seconds < c.min || p.seconds > c.max || c.durations && !c.durations.includes(p.seconds)))) add("parameters.duration", c.openDuration ? "视频时长必须为正整数秒；API真实范围由此分组上游校验，保留用户原值。" : c.durations ? `此型号时长仅支持 ${c.durations.join(" / ")} 秒；保留原值，请改选。` : `此型号时长必须为 ${c.min}–${c.max} 的整数秒${c.wan ? "，或 -1 自动时长" : ""}；保留原值，请改选。`);
  const durationAliases = ["duration", "seconds", "duration_seconds"].filter(key => source[key] !== undefined).map(key => source[key]);
  if (new Set(durationAliases).size > 1) add("parameters.duration", "duration、seconds 与 duration_seconds 不能冲突。");
  if (source.aspect_ratio !== undefined && source.ratio !== undefined && source.aspect_ratio !== source.ratio) add("parameters.aspect_ratio", "aspect_ratio 与 ratio 不能冲突。");
  if (source.resolution !== undefined && source.resolution !== "" && (typeof source.resolution !== "string" || c.resolutions?.length && !c.resolutions.includes(source.resolution)))
    add("parameters.resolution", c.resolutions?.length ? `此型号分辨率仅支持 ${c.resolutions.join(" / ")}。` : "resolution 必须为字符串。");
  if (p.aspect_ratio !== undefined && !c.ratios?.includes(String(p.aspect_ratio)) && !(c.adaptiveRatio && p.aspect_ratio === "adaptive") && (typeof p.aspect_ratio !== "string" || !/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/u.test(p.aspect_ratio) || !p.aspect_ratio.split(":").every(v => Number(v) > 0))) add("parameters.aspect_ratio", c.adaptiveRatio ? "画面比例必须为 adaptive 或正数宽高比。" : "画面比例必须为正数宽高比。");
  if (c.ratios && p.aspect_ratio !== undefined && !c.ratios.includes(String(p.aspect_ratio))) add("parameters.aspect_ratio", `此型号画面比例仅支持 ${c.ratios.join(" / ")}。`);
  if (p.size !== undefined && (typeof p.size !== "string" || !/^\d+x\d+$/u.test(p.size) || !p.size.split("x").every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)))
    add("parameters.size", "输出像素尺寸必须为正整数 WIDTHxHEIGHT，例如 1280x720。");
  if (p.seed !== undefined && (typeof p.seed !== "number" || !Number.isSafeInteger(p.seed))) add("parameters.seed", "随机种子必须为安全整数。");
  for (const field of ["watermark", "prompt_optimizer"]) if (p[field] !== undefined && (!c.minimax || typeof p[field] !== "boolean")) add(`parameters.${field}`, "此参数只支持 MiniMax H3 标准/漫剧线路，且必须为布尔值。");
  if (p.callback_url !== undefined && (!c.minimax || !publicUrl(p.callback_url))) add("parameters.callback_url", "此线路未支持该回调地址。");
  if (p.metadata !== undefined && (!c.minimax || !p.metadata || typeof p.metadata !== "object" || Array.isArray(p.metadata))) add("parameters.metadata", "透传 metadata 只支持 MiniMax H3 标准/漫剧线路的对象。");
  if (p.reference_video_seconds !== undefined && (!c.inputDurationBilling || typeof p.reference_video_seconds !== "number" || !Number.isFinite(p.reference_video_seconds) || p.reference_video_seconds <= 0)) add("parameters.reference_video_seconds", "该字段仅用于此线路带参考视频的真实总时长，必须为正数。");
  if (c.inputDurationBilling && !c.timedReferences && references(request, "video").length && p.reference_video_seconds === undefined) add("parameters.reference_video_seconds", "此线路带参考视频时须填写 reference_video_seconds 真实总秒数，不能按素材数量估算计费。");
  if (strictContract(request.model ?? "")) {
    const declared = new Set(["duration", "seconds", "duration_seconds", "aspect_ratio", "ratio", "resolution", ...Object.values(aliases).flat(), ...strictFrameFields(c)]);
    for (const key of Object.keys(source)) if (!declared.has(key) && source[key] !== undefined && source[key] !== "") add(`parameters.${key}`, "当前逐型号专属合同未声明此字段；保留原值，请移除后提交。");
  }
  const timedVideos = c.timedReferences ? references(request, "video") : [];
  if (c.timedReferences && timedVideos.length) {
    const seconds = timedVideos.map(referenceVideoSeconds);
    if (seconds.some(value => value === undefined || value < c.timedReferences!.min || value > c.timedReferences!.max)) add("assets", `参考视频须逐段携带真实时长，每段${c.timedReferences.min}–${c.timedReferences.max}秒，不能只发送URL或素材数量。`);
    if (c.timedReferences.total !== undefined && seconds.reduce<number>((sum, value) => sum + (value ?? 0), 0) > c.timedReferences.total) add("assets", `参考视频总时长最多${c.timedReferences.total}秒。`);
    if (p.seconds === undefined) add("parameters.duration", "带参考视频时请填写输出秒数，以核对完整计费时长。");
    const byUrl = new Map<string, number | undefined>();
    for (const value of timedVideos) if (value && typeof value === "object" && !Array.isArray(value)) {
      const url = String((value as Record<string, unknown>).url), duration = referenceVideoSeconds(value);
      if (byUrl.has(url) && byUrl.get(url) !== duration) add("assets", "同一参考视频的时长存在冲突，请保留一致的真实测量值。");
      byUrl.set(url, duration);
    }
  }
  const tierMin = c.minimumDurationByResolution?.[String(source.resolution ?? c.defaultResolution)];
  if (tierMin && typeof p.seconds === "number" && p.seconds >= c.min && p.seconds < tierMin) add("parameters.duration", `此分辨率最少需要 ${tierMin} 秒。`);
  if ((c.requiresImage || c.videoRequiresImage && references(request, "video").length) && !references(request, "image").length) add("assets", "此组合至少需要一张参考图。");
  if (c.requiresReference && !["image", "video", "audio"].some(kind => references(request, kind as keyof typeof aliases).length)) add("assets", "此完整型号必须至少一个参考素材，不支持纯文生视频。");
  for (const [kind, limit] of [["image", c.images], ["video", c.videos], ["audio", c.audios]] as const) {
    const values = references(request, kind);
    if (kind === "image") for (const field of ["first_frame_image", "last_frame_image"]) values.push(...list(p[field]));
    if (kind === "audio" && c.optionalTimedAudio) for (const value of values) if (value && typeof value === "object" && !Array.isArray(value)) {
      const row = value as Record<string, unknown>;
      if (Object.keys(row).some(key => !["url", "durationMs"].includes(key)) || row.durationMs !== undefined && (typeof row.durationMs !== "number" || !Number.isFinite(row.durationMs) || row.durationMs <= 0)) add("assets", "参考音频对象仅支持url和正数durationMs。");
    }
    const maxBytes = kind === "image" ? c.maxImageBytes : kind === "audio" ? c.maxAudioBytes : c.maxVideoBytes;
    if (maxBytes && (request.assets ?? []).some(asset => asset.kind === kind && asset.data && asset.data.byteLength > maxBytes)) add("assets", `参考${kind === "image" ? "图片" : kind === "video" ? "视频" : "音频"}单文件最多 ${maxBytes / 1_000_000}MB。`);
    if (limit !== undefined && values.length > limit) add("assets", c.sourceConflict && kind === "video"
      ? "此完整型号的官网参考视频声明存在冲突，尚未提交；已保存素材保留，请核对当前分组的专属文档与价格目录。"
      : `此型号最多支持 ${limit} 个${kind === "image" ? "图片" : kind === "video" ? "视频" : "音频"}素材（含首尾帧）。`);
    if (c.wan ? values.some(v => !wanReferenceAsset(v, kind)) : values.some(v => { const url = (kind === "video" && c.timedReferences || kind === "audio" && c.optionalTimedAudio) && v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>).url : v; return !publicUrl(url) || c.httpsOnly && !String(url).startsWith("https://"); })) add("assets", c.wan
      ? "WAN 参考素材须提供文件字节或可下载的公网 HTTP(S) 地址；素材会作为 multipart 文件上传。" : `极九参考素材只接受公网 ${c.httpsOnly ? "HTTPS" : "HTTP(S)"} URL，不接受文件、对象或本地地址。`);
  }
  for (const [role, field] of [["firstFrame", "first_frame_image"], ["lastFrame", "last_frame_image"]] as const)
    if (frameAssets(request, role).length + list(source[field]).length > 1) add("assets", "首帧和尾帧分别最多一张。");
  for (const asset of request.assets ?? []) if (asset.role === "mask" || asset.kind !== "image" && asset.role && asset.role !== "reference") add("assets", "极九视频只支持参考素材与图片首尾帧角色。");
  if (c.wan) {
    for (const field of ["negative_prompt", "mode", "quality", "fps", "n", "output_format", "file_id"])
      if (source[field] !== undefined && source[field] !== "") add(`parameters.${field}`, "WAN 此线路不接受该字段。");
    if (["first_frame_image", "last_frame_image"].some(field => source[field] !== undefined && source[field] !== "") || request.assets?.some(asset => asset.role === "firstFrame" || asset.role === "lastFrame")) add("assets", "WAN 此线路不支持首帧或尾帧角色，请使用参考图片。");
    if (references(request, "audio").length && !references(request, "image").length && !references(request, "video").length) add("assets", "WAN 参考音频须同时连接参考图片或参考视频。");
  }
  if (c.wanJson) for (const field of ["negative_prompt", "mode", "quality", "fps", "n", "output_format", "file_id"])
    if (source[field] !== undefined && source[field] !== "") add(`parameters.${field}`, "当前 WAN -S 专属合同未声明该字段，原值已保留。");
  if (c.referenceOnly && (["first_frame_image", "last_frame_image"].some(field => source[field] !== undefined && source[field] !== "") || request.assets?.some(asset => asset.role === "firstFrame" || asset.role === "lastFrame"))) add("assets", "此完整型号仅支持参考生成，不支持首帧或尾帧。");
  if (c.exclusiveFrames && frameFields.some(field => p[field] !== undefined) &&
      (references(request, "image").length || references(request, "video").length || references(request, "audio").length))
    add("assets", "此型号首尾帧与参考素材只能选择一种。");
  const minImageWidth = c.minReferenceImageWidth;
  if (minImageWidth !== undefined && request.assets?.some(asset => asset.kind === "image" && (!asset.role || asset.role === "reference") &&
      asset.width !== undefined && asset.width < minImageWidth)) add("assets", `此型号参考图宽度至少 ${minImageWidth}px。`);
  if (c.totalAssets && ["image", "video", "audio"].reduce((sum, kind) => sum + references(request, kind as keyof typeof aliases).length, 0) > c.totalAssets) add("assets", `此型号参考素材合计最多 ${c.totalAssets} 个。`);
  let combinedSeconds = 0;
  if (c.mediaTotalSeconds || c.combinedReferenceSeconds) for (const kind of ["video", "audio"] as const) {
    const refs = references(request, kind);
    const measured = refs.map(value => { const row = value && typeof value === "object" ? value as Record<string, unknown> : undefined;
      return referenceVideoSeconds(value) ?? (request.assets ?? []).find(asset => asset.kind === kind && asset.url === (row?.url ?? value))?.durationSeconds; });
    if (measured.some(seconds => typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0 || c.mediaMinSeconds !== undefined && seconds < c.mediaMinSeconds)) add("assets", `此型号参考${kind === "video" ? "视频" : "音频"}须有实际测量时长${c.mediaMinSeconds ? `，每段至少 ${c.mediaMinSeconds} 秒` : ""}。`);
    const seconds = measured.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    combinedSeconds += seconds;
    if (c.mediaTotalSeconds && seconds > c.mediaTotalSeconds) add("assets", `此型号参考${kind === "video" ? "视频" : "音频"}总时长最多 ${c.mediaTotalSeconds} 秒。`);
    if (kind === "video" && c.referenceAndOutputSeconds && seconds + Number(p.seconds ?? c.max) > c.referenceAndOutputSeconds)
      add("parameters.duration", `请选择输出时长，使参考视频与输出合计不超过 ${c.referenceAndOutputSeconds} 秒。`);
  }
  if (c.combinedReferenceSeconds && combinedSeconds > c.combinedReferenceSeconds)
    add("assets", `此型号参考视频与音频累计最多 ${c.combinedReferenceSeconds} 秒。`);
  if (c.audioRequiresVisual && references(request, "audio").length && !references(request, "image").length)
    add("assets", "此完整型号参考音频须与画面素材一起使用，不能仅提交音频。");
  if (c.wan && references(request, "video").length) {
    const videos = references(request, "video").flatMap(value => typeof value === "object" && value !== null ? [value as ProviderAssetInput] : (request.assets ?? []).filter(a => a.kind === "video" && a.url === value));
    const refs = references(request, "video");
    if (videos.length !== refs.length || videos.some(a => typeof a.durationSeconds !== "number" || !Number.isFinite(a.durationSeconds) || a.durationSeconds <= 0)) add("assets", "WAN 参考视频必须具备已测量的实际时长，才能校验合计上限及报价。");
    if (videos.reduce((sum, asset) => sum + (asset.durationSeconds ?? 0), 0) > 15) add("assets", "WAN 参考视频总时长最多 15 秒。");
    if (p.seconds === undefined) add("parameters.duration", "WAN 带参考视频时请选择输出时长，以核对合计 30 秒上限。");
    else if (p.seconds !== -1 && videos.reduce((sum, asset) => sum + (asset.durationSeconds ?? 0), 0) + Number(p.seconds) > 30) add("parameters.duration", "WAN 参考视频总时长与输出时长合计最多 30 秒。");
  }
  return issues;
}
function wanReferenceAsset(value: unknown, kind: keyof typeof aliases): boolean {
  if (typeof value === "string") return publicUrl(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const asset = value as ProviderAssetInput;
  return asset.kind === kind && typeof asset.id === "string" && typeof asset.mimeType === "string" &&
    (asset.data instanceof Uint8Array && asset.data.byteLength > 0 || publicUrl(asset.url));
}
export function jijiuVideoTransport(id?: string, request?: NormalizedRequest): RestModelConnectorOverride {
  const wan = isJijiuWanVideoModel(id);
  const wanJson = Boolean(id && contracts[id]?.wanJson);
  const commonTextOnly = Boolean(id && contracts[id]?.commonTextOnly);
  const fields = materialFields(id ? contracts[id] : undefined).filter((field): field is string => Boolean(field));
  const contractFrames = strictFrameFields(id ? contracts[id] : undefined);
  const multipart = wan && Boolean(request && ["images", "videos", "audios"].some(field => list(request.parameters?.[field]).length));
  const response = { taskIdPath: "$.id", statusPath: "$.status", progressPath: "$.progress", errorPath: "$.error.message",
    errorFallbackPaths: ["$.message", "$.fail_reason"] };
  return { auth: { type: "bearer" }, submit: { path: "/v1/videos", method: "POST", bodyMode: multipart ? "multipart" : "json", idempotent: false,
    mappings: [{ target: "/model", source: { kind: "request", path: "$.model" } }, { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      ...(commonTextOnly ? ["seconds", "resolution", "aspect_ratio"] : strictContract(id ?? "") ? ["seconds", ...(contracts[id ?? ""]?.omitResolution ? [] : ["resolution"]), "aspect_ratio", ...fields, ...contractFrames] : ["seconds", "resolution", "size", "aspect_ratio", ...fields, ...(wan || wanJson ? [] : ["first_frame_image", "last_frame_image", "negative_prompt", "watermark", "prompt_optimizer", "callback_url", "metadata", "reference_video_seconds"]), "seed"]).map(field => ({ target: `/${field}`, source: { kind: "request" as const, path: `$.parameters.${field}` }, omitIfUndefined: true, omitIfEmpty: true }))], response },
    poll: { path: "/v1/videos/{taskId}", method: "GET", bodyMode: "none", response }, pollIntervalMs: 5000,
    statusMap: { queued: "queued", in_progress: "running", unknown: "running", completed: "succeeded", failed: "failed", failure: "failed" },
    output: { path: "$.content_url", fallbackPaths: ["$.video_url", "$.download_url", "$.result_url", "$.url", "$.video.url"], kind: "video", defaultMimeType: "video/mp4",
      contentFallback: { path: "/v1/videos/{taskId}/content", alternatePaths: ["/v1/tasks/{taskId}/artifacts/video/content"] } } };
}
