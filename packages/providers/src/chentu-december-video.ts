import type { VideoContract } from "./remaining-video-contracts.js";

export const CHENTU_MEDIA_GUIDE = "https://tu.988236.xyz/docs/api-video-image.zh-CN.md";
export const CHENTU_UNMAPPED_FLASH = "seedance-2.5-flash-线路4";
export const CHENTU_UNMAPPED_REASON = "此完整型号虽有目录价格，辰途当前尚未配置上游映射。";
export const chentuVideoMappingMissing = (origin: unknown, group: unknown, model: unknown): boolean =>
  model === CHENTU_UNMAPPED_FLASH && group === "视频模型" && /^https:\/\/tu\.988236\.xyz(?:\/v1)?\/?$/u.test(String(origin));

const guide = {
  docs: CHENTU_MEDIA_GUIDE, checkedAt: "2026-12-06T08:00:00Z", ratios: [], resolutions: [],
  secondsField: "seconds", ratioField: "aspect_ratio", durationOptional: true, directoryContract: true, httpsOnly: true,
  imageField: "reference_images", videoField: "reference_videos", audioField: "reference_audios",
} as const satisfies VideoContract;
const seconds = { ...guide, billingUnit: "second" } as const;
const perRequest = { ...guide, billingUnit: "request" } as const;
const happyWan = {
  ...guide, checkedAt: "2026-12-09T00:17:00Z",
  resolutions: ["480p", "720p", "1080p"], images: 50, videos: 10, audios: 10,
} as const;
const route3 = { ...guide, imageField: "reference_image_urls", videoField: "reference_video_urls", audioField: "reference_audio_urls",
  frames: "chentu-url-pair", ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "9:21"] } as const;
const route6 = { ...seconds, structuredReferences: true, ratios: ["16:9", "4:3", "1:1", "3:4", "9:16"] } as const;
const route6v2 = { ...route6, min: 5, max: 15, images: 9, videos: 3, audios: 35, resolutions: ["480p", "720p"],
  note: "本线路广场标注最多 35 段音频，实际生成未实测。" } as const;
const plazaCheckedAt = "2026-12-13T04:19:59.199Z";
// The Dec 5 guide declares the common video fields, but its reference table
// ends at route 6. Preserve the marketplace quotas without guessing a format.
const route7 = (images: number, videos: number, audios: number) => ({
  ...perRequest, checkedAt: plazaCheckedAt, min: 4, ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
  images, videos, audios, imageField: undefined, videoField: undefined, audioField: undefined,
  declaredReferenceLimits: { images, videos, audios }, missingReferenceFields: ["image", "video", "audio"],
  note: "线路7已公布素材上限，视频专册尚未列出该线路的素材字段。",
} as const satisfies VideoContract);
const route7Fixed = {
  ...route7(9, 3, 3), max: 15, resolutions: ["720p"], videoMaxSeconds: 15, audioMinSeconds: 1,
  audioSeconds: 15, maxPromptCharacters: 112000, maxVideoAndAudioInputs: 3,
  note: "线路7固定 720p，提示词最多 112000 个字符。图片可用 PNG、JPG、WebP、GIF。单张图片和单段音频最多 20 MB，单段视频最多 15 秒。音频每段 1–15 秒，合计最多 15 秒。视频和音频合计最多 3 个。专册尚未列出该线路的素材字段。",
} as const satisfies VideoContract;

export const chentuDecemberVideoContracts: Readonly<Record<string, VideoContract>> = {
  "seedance-2.0-Fast-线路7": route7Fixed,
  "seedance-2.0-Mini-线路7": route7Fixed,
  "seedance2.0-满血特惠线路7": { ...route7(9, 3, 3), max: 15, defaultDuration: 15, resolutions: ["480p", "720p", "1080p", "4k"] },
  "seedance2.5flash-满血特惠线路7": { ...route7(10, 5, 5), max: 30, defaultDuration: 30, resolutions: ["480p", "720p"] },
  "seedance2.5-满血特惠线路7": { ...route7(30, 10, 10), max: 30, defaultDuration: 30,
    durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 20, 25, 30], resolutions: ["480p", "720p", "1080p", "4k"],
    note: "广场说明与分档单价均含 1080p 和 4K，计费字段枚举仅列 480p 和 720p。高档未实测。线路7素材字段待公布。" },
  "happywan-线路4": { ...happyWan, checkedAt: plazaCheckedAt, min: 4, max: 45, defaultDuration: 5,
    billingUnit: "second", maxAssets: 70, videoSeconds: 45, audioSeconds: 45, visualWithAudio: true,
    note: "图片、视频、音频合计最多 70 份，参考视频和音频各最多 45 秒。不能仅提供音频，输出和参考视频均按秒计费。" },
  "happywan-官": { ...happyWan, min: 4, max: 45, frames: "native-pair", billingUnit: "second" },
  "happywan-线路2": { ...happyWan, min: 4, max: 20, billingUnit: "request",
    durationByResolution: { "720p": { max: 10 }, "1080p": { min: 5, max: 5 } } },
  "happywan-特价线路7": { ...happyWan, min: 2, max: 45, billingUnit: "second",
    ratios: ["adaptive", "1:1", "3:4", "4:3", "9:16", "16:9", "21:9"],
    imageField: undefined, videoField: undefined, audioField: undefined,
    declaredReferenceLimits: { images: 50, videos: 10, audios: 10 }, missingReferenceFields: ["image", "video", "audio"],
    note: "广场列出最多 50 张图片、10 段视频和 10 段音频，当前视频专册的素材字段表尚未列出线路7。" },
  "wan3.0-video": { ...seconds, openResolution: true, note: "12 月 5 日专册示例使用 720p，未列完整时长及参考数量范围。输出时长与参考视频时长计费，音频不计。" },
  "wan3.0-video-nsfw": { ...seconds, openResolution: true, note: "12 月 5 日专册列出请求结构，标注广场能力介绍待填写。" },
  "seedance2.5-1": { ...perRequest, durations: [30], resolutions: ["480p", "720p"], images: 30, videos: 10, audios: 10 },
  "seedance2.5-2": { ...perRequest, min: 4, max: 30, resolutions: ["480p", "720p"], images: 30, videos: 10, audios: 10 },
  "MiniMaxH3-480p": { ...seconds, min: 5, max: 15, images: 9, videos: 0, audios: 3, requiresImage: true,
    resolutions: ["480p"], omitResolution: true, extraParameters: [{ key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", default: "848x480" }] },
  "MiniMaxH3-768p": { ...seconds, min: 5, max: 15, images: 9, videos: 0, audios: 3, requiresImage: true,
    resolutions: ["768p"], omitResolution: true, extraParameters: [{ key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", default: "1376x768" }] },
  "grok-imagine-video-1.5（按次）": { ...perRequest, min: 3, max: 15, images: 7, videos: 0, audios: 0 },
  "seedance-2.0-fast-线路1": { ...perRequest, openResolution: true },
  "seedance-2.5-flash-线路1": { ...perRequest, openResolution: true },
  "minimax-h3-15s-线路1": { ...perRequest, durations: [4, 6, 8, 12, 15], defaultDuration: 15, ratios: ["16:9"], omitResolution: true, images: 9, videos: 3, audios: 3,
    note: "固定输出 1344 × 768。" },
  "minimax-h3-30s-线路1": { ...perRequest, durations: [30], ratios: ["16:9"], omitResolution: true, images: 9, videos: 3, audios: 3,
    note: "固定输出 1184 × 672。" },
  "wan-3.0-线路2": { ...perRequest, min: 4, max: 20, resolutions: ["480p", "720p"], durationByResolution: { "720p": { max: 10 } }, images: 10, videos: 0, audios: 3 },
  "magi-2-线路2": { ...perRequest, min: 4, max: 12, resolutions: ["1080p"], images: 10, videos: 5, audios: 5 },
  "seedance-2.0-full-线路3": { ...route3, billingUnit: "second", openResolution: true, images: 9, videos: 3, audios: 3, visualWithAudio: true },
  "seedance-2.5-full-线路3": { ...route3, billingUnit: "second", openResolution: true, images: 30, videos: 10, audios: 10 },
  "seedance-2.5-满血-线路3": { ...route3, billingUnit: "request", min: 5, max: 30, resolutions: ["720p"], images: 30, videos: 10, audios: 10 },
  "seedance-2.0-fast-线路4": { ...perRequest, min: 4, max: 15, resolutions: ["720p"], images: 9, videos: 0, audios: 0 },
  "magi-2-线路4.1": { ...perRequest, min: 4, max: 30, resolutions: ["1080p"], images: 9, videos: 3, audios: 3 },
  "magi-2-线路4.2": { ...perRequest, min: 4, max: 12, resolutions: ["1080p"], images: 10, videos: 3, audios: 3 },
  "seedance_v2.5-线路4": { ...perRequest, min: 5, max: 30, resolutions: ["720p"], images: 10, videos: 5, audios: 5 },
  "seedance-2.5-满血2-线路4": { ...perRequest, checkedAt: plazaCheckedAt, min: 5, max: 30, defaultDuration: 30, resolutions: ["720p"], images: 30, videos: 10, audios: 10,
    maxAssets: 50, videoSeconds: 30, audioSeconds: 30, visualWithAudio: true, note: "按当前广场上限，最多 30 张图片、10 段视频、10 段音频，合计 50 份。参考视频和音频各最多 30 秒，不支持纯音频参考。" },
  "minimax-h3-线路5": { ...perRequest, chentuH3Presets: true, min: 2, max: 30, images: 9, videos: 3, audios: 3, frames: "ordered-images", omitRatio: true, httpsOnly: false },
  "seedance2.0-mini-线路6": route6v2,
  "seedance2.0-fast-线路6": route6v2,
  "seedance2.0-线路6": route6v2,
  "seedance2.5-flash-线路6": { ...route6, min: 4, max: 30, images: 10, videos: 5, audios: 5, resolutions: ["480p", "720p"] },
  "seedance2.5-线路6": { ...route6, min: 4, max: 30, images: 30, videos: 10, audios: 10, resolutions: ["480p", "720p", "1080p"] },
};
