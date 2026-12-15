/** Exact video-group model plaza schema sampled 2026-10-31.
 * Supplier declarations only; no paid generation. Historical IDs retain their own contracts. */
export const CHUANGXIANG_VIDEO_CAPABILITY_SOURCE = {
  url: "https://vapi.chuangxiangai.asia/api/v1/model-plaza",
  groupId: "27",
  sampledAt: "2026-10-31T11:15:00.957Z",
  docsUrl: "https://vapi.chuangxiangai.asia/docs/video",
  docsSampledAt: "2026-10-31T11:15:00.957Z",
} as const;
export const CHUANGXIANG_HISTORICAL_VIDEO_CAPABILITY_SOURCE = {
  url: "https://vapi.chuangxiangai.asia/v1/models", sampledAt: "2026-10-18T00:28:15.223Z",
  docsUrl: "https://vapi.chuangxiangai.asia/ui-price-20260922/assets/VideoApiDocsView-DUQJ-jyA.js",
  docsSampledAt: "2026-10-18T00:32:19.320Z",
} as const;
const CHUANGXIANG_NOVEMBER_VIDEO_CAPABILITY_SOURCE = {
  ...CHUANGXIANG_VIDEO_CAPABILITY_SOURCE,
  sampledAt: "2026-11-07T01:54:57.357Z",
  docsSampledAt: "2026-11-07T01:54:57.357Z",
} as const;

export interface ChuangxiangVideoCapability {
  minDuration: number;
  maxDuration: number;
  resolutions: readonly string[];
  images: number;
  videos: number;
  audios: number;
  frames: boolean;
  durationOptions?: readonly number[];
  defaultDuration?: number;
  defaultResolution?: string;
  supportsLastFrame?: boolean;
  framePairRequired?: boolean;
  allowFrameMediaMix?: boolean;
  maxAssets?: number;
  requiresVideo?: boolean;
  supportsAudioGeneration?: boolean;
  audioRequiresVisualReference?: boolean;
  supportsVideoEditing?: boolean;
  supportsMuseControls?: boolean;
}

const capability = (minDuration: number, maxDuration: number, resolutions: readonly string[], images: number,
  videos = 0, audios = 0, frames = false, durationOptions?: readonly number[]): ChuangxiangVideoCapability =>
  ({ minDuration, maxDuration, resolutions, images, videos, audios, frames, ...(durationOptions ? { durationOptions } : {}) });
const historical: Readonly<Record<string, ChuangxiangVideoCapability>> = {
  "grok-imagine-video": capability(1, 15, ["480p", "720p"], 1),
  "grok-imagine-video-1.5": capability(1, 15, ["480p", "720p", "1080p"], 7),
  "gv3-grok-video-1.5": capability(3, 15, ["720p"], 7),
  "gv4-grok-imagine-video-1.5": capability(6, 15, ["480p", "720p"], 7),
  "happyhorse-1.1": capability(3, 15, ["720p", "1080p"], 9),
  "kling-3.0": capability(3, 15, ["720p"], 1),
  "kling-3.0-pro": capability(3, 15, ["720p"], 4),
  "mm3-minimax-h3-2k": capability(15, 15, ["2k"], 9, 3, 3),
  "mm4-minimax-h3-2k": capability(5, 15, ["2k"], 9, 3, 3),
  "niulai-pro": capability(4, 15, ["768p", "2k"], 9, 3, 3, true),
  "omni-fast": capability(1, 15, ["720p"], 5, 0, 0, true),
  "omni-fast-no-water": capability(1, 15, ["720p"], 5, 0, 0, true),
  "omni-v2v": capability(1, 15, ["720p"], 5, 2),
  "omni-v2v-no-water": capability(1, 15, ["720p"], 5, 2),
  "sd10-seedance-2.5": capability(30, 30, ["720p"], 30),
  "sd13-seedance-2.0": capability(4, 15, ["480p", "720p", "1080p", "4k"], 9, 3),
  "sd13-seedance-2.0-fast": capability(4, 15, ["480p", "720p"], 9, 3),
  "sd13-seedance-2.0-mini": capability(4, 15, ["480p", "720p"], 9, 3),
  "sd13-seedance-2.5": capability(4, 30, ["480p", "720p"], 30, 10),
  "sd15-seedance-2.5-2": capability(4, 30, ["720p"], 30, 10, 10),
  "sd14-seedance-2.0": capability(4, 15, ["720p"], 9, 3, 3, true),
  "sd16-seedance-2.0": capability(4, 15, ["480p", "720p", "1080p", "4k"], 9, 3, 3, true),
  "sd16-seedance-2.0-fast": capability(4, 15, ["480p", "720p"], 9, 3, 3, true),
  "sd16-seedance-2.0-mini": capability(4, 15, ["480p", "720p"], 9, 3, 3, true),
  "sd17-seedance-2.0": capability(5, 15, ["720p"], 9, 0, 3),
  "sd17-seedance-2.0-2": capability(5, 15, ["720p"], 9, 0, 3),
  "sd17-seedance-2.0-3": capability(5, 15, ["720p"], 9, 0, 0, false, [5, 10, 15]),
  "sd17-seedance-2.0-4": capability(5, 15, ["480p", "720p"], 9, 3, 3),
  "sd17-seedance-2.5": capability(5, 30, ["720p"], 30, 10),
  "sd17-seedance-2.5-2": capability(10, 30, ["720p"], 30, 10, 10),
  "sd17-seedance-2.5-3": capability(30, 30, ["720p"], 9),
  "sd17-seedance-2.5-4": capability(5, 30, ["480p", "720p", "1080p"], 30, 10, 10),
  "sd8-seedance-2.5-n": capability(30, 30, ["720p"], 30, 10, 10),
  "sd8-seedance-2.5-s": capability(30, 30, ["720p"], 30, 10, 10),
};

const currentVideo = (base: ChuangxiangVideoCapability, defaultDuration: number, defaultResolution?: string,
  extra: Partial<ChuangxiangVideoCapability> = {}): ChuangxiangVideoCapability =>
  ({ ...base, defaultDuration, ...(defaultResolution ? { defaultResolution } : {}),
    supportsLastFrame: base.frames, framePairRequired: false, allowFrameMediaMix: base.frames, supportsAudioGeneration: false, ...extra });

const november: Readonly<Record<string, ChuangxiangVideoCapability>> = {
  "gf1-gemini-omni-flash": currentVideo(capability(3, 10, ["720p", "1080p", "4k"], 5, 2), 5, "720p"),
  "mm5-minimax-h3": currentVideo(capability(4, 15, ["768p", "2k"], 9, 3, 3, true), 5, "768p",
    { allowFrameMediaMix: false, audioRequiresVisualReference: true, maxAssets: 12 }),
  "mu1-muse-video": currentVideo(capability(1, 10, [], 4, 0, 0, true), 10, undefined, { supportsMuseControls: true }),
  ...Object.fromEntries([20, 30, 40, 50, 60].map(seconds => [`mu1-muse-video-${seconds}s`,
    currentVideo(capability(1, seconds, [], 4, 1, 0, true), seconds, undefined, { supportsMuseControls: true })])),
  "sd10-seedance-2.0": currentVideo(capability(4, 15, ["480p", "720p"], 9, 3, 3), 10, "720p"),
  "sd10-seedance-2.5": currentVideo(capability(4, 28, ["480p", "720p"], 9, 3, 3), 10, "480p"),
  "sd14-seedance-2.0": currentVideo(capability(4, 15, ["720p"], 9, 3, 3, true), 8, "720p", { allowFrameMediaMix: false }),
  "sd16-seedance-2.0-x1": currentVideo(capability(5, 15, ["720p"], 9, 3, 3), 5, "720p", { supportsAudioGeneration: true }),
  "sd16-seedance-2.5-4": currentVideo(capability(5, 30, ["720p"], 30, 10, 10), 5, "720p", { supportsAudioGeneration: true }),
  "sd18-seedance-2.5": currentVideo(capability(4, 30, ["720p"], 30, 10, 10, true), 5, "720p",
    { supportsAudioGeneration: true, supportsVideoEditing: true, allowFrameMediaMix: false, maxAssets: 50 }),
  "sd19-seedance-2.5": currentVideo(capability(5, 30, ["720p"], 30, 10, 10), 5, "720p", { maxAssets: 30 }),
  ...Object.fromEntries(["720p", "1080p"].map(resolution => [`sd7-seedance-2.0-${resolution}`,
    currentVideo(capability(4, 15, [resolution], 5, 3, 3), 5, resolution, { supportsAudioGeneration: true })])),
};

// Current exact-group schema overrides historical records; absent models retain their historical contract.
const current: Readonly<Record<string, ChuangxiangVideoCapability>> = {
  "grok-imagine-video": {
    "minDuration": 1,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 1,
    "videos": 0,
    "audios": 0,
    "frames": false,
    "defaultDuration": 8,
    "defaultResolution": "480p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "grok-imagine-video-1.5": {
    "minDuration": 1,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "images": 7,
    "videos": 0,
    "audios": 0,
    "frames": false,
    "defaultDuration": 8,
    "defaultResolution": "480p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "gv4-grok-imagine-video-1.5": {
    "minDuration": 6,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 7,
    "videos": 0,
    "audios": 0,
    "frames": false,
    "defaultDuration": 6,
    "defaultResolution": "480p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "gv5-grok-imagine-1.5": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 5,
    "videos": 0,
    "audios": 0,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "kl1-kling-3.0": {
    "minDuration": 3,
    "maxDuration": 15,
    "resolutions": [
      "720p",
      "1080p"
    ],
    "images": 0,
    "videos": 0,
    "audios": 0,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "kling-o3": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "720p",
      "1080p"
    ],
    "images": 3,
    "videos": 0,
    "audios": 0,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "mm2-minimax-h3": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "768p",
      "2k"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "768p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "mm2-minimax-h3-max": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "768p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "mm4-minimax-h3": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "768p",
      "2k"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "2k",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "omni-fast": {
    "minDuration": 1,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 5,
    "videos": 0,
    "audios": 0,
    "frames": true,
    "defaultDuration": 10,
    "defaultResolution": "720p",
    "supportsLastFrame": true,
    "framePairRequired": true,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "omni-fast-no-water": {
    "minDuration": 1,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 5,
    "videos": 0,
    "audios": 0,
    "frames": true,
    "defaultDuration": 10,
    "defaultResolution": "720p",
    "supportsLastFrame": true,
    "framePairRequired": true,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "omni-v2v": {
    "minDuration": 1,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 5,
    "videos": 2,
    "audios": 0,
    "frames": false,
    "defaultDuration": 10,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": true,
    "supportsAudioGeneration": false
  },
  "omni-v2v-no-water": {
    "minDuration": 1,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 5,
    "videos": 2,
    "audios": 0,
    "frames": false,
    "defaultDuration": 10,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": true,
    "supportsAudioGeneration": false
  },
  "sd11-seedance-2.0": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 7,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd11-seedance-2.0-fast": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 7,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd11-seedance-2.0-mini": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 7,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd11-seedance-2.5": {
    "minDuration": 4,
    "maxDuration": 30,
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "images": 30,
    "videos": 10,
    "audios": 10,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd16-seedance-2.0": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p",
      "1080p",
      "4k"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": true,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": true
  },
  "sd16-seedance-2.0-fast": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": true,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": true
  },
  "sd16-seedance-2.0-mini": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": true,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": true
  },
  "sd16-seedance-2.5-3": {
    "minDuration": 5,
    "maxDuration": 30,
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "images": 30,
    "videos": 10,
    "audios": 10,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": true
  },
  "sd17-seedance-2.0": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 9,
    "videos": 0,
    "audios": 3,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd17-seedance-2.0-2": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 9,
    "videos": 0,
    "audios": 3,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd17-seedance-2.0-3": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 9,
    "videos": 0,
    "audios": 0,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false,
    "durationOptions": [
      5,
      10,
      15
    ]
  },
  "sd17-seedance-2.0-4": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 9,
    "videos": 3,
    "audios": 3,
    "frames": false,
    "defaultDuration": 8,
    "defaultResolution": "480p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd17-seedance-2.5-2": {
    "minDuration": 10,
    "maxDuration": 30,
    "resolutions": [
      "720p"
    ],
    "images": 30,
    "videos": 10,
    "audios": 10,
    "frames": false,
    "defaultDuration": 10,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd17-seedance-2.5-3": {
    "minDuration": 5,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 9,
    "videos": 0,
    "audios": 0,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false,
    "durationOptions": [
      5,
      10,
      15
    ]
  },
  "sd17-seedance-2.5-4": {
    "minDuration": 5,
    "maxDuration": 30,
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "images": 30,
    "videos": 10,
    "audios": 10,
    "frames": false,
    "defaultDuration": 8,
    "defaultResolution": "480p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "sd8-seedance-2.0-mini": {
    "minDuration": 4,
    "maxDuration": 15,
    "resolutions": [
      "720p"
    ],
    "images": 3,
    "videos": 0,
    "audios": 1,
    "frames": false,
    "defaultDuration": 15,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false,
    "maxAssets": 4
  },
  "sd8-seedance-2.5": {
    "minDuration": 5,
    "maxDuration": 30,
    "resolutions": [
      "480p",
      "720p"
    ],
    "images": 30,
    "videos": 10,
    "audios": 10,
    "frames": false,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false,
    "maxAssets": 50
  },
  "sd8-seedance-2.5-n": {
    "minDuration": 30,
    "maxDuration": 30,
    "resolutions": [
      "720p"
    ],
    "images": 30,
    "videos": 10,
    "audios": 10,
    "frames": false,
    "defaultDuration": 30,
    "defaultResolution": "720p",
    "supportsLastFrame": false,
    "framePairRequired": false,
    "allowFrameMediaMix": false,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  },
  "wan4-wan3.0": {
    "minDuration": 2,
    "maxDuration": 30,
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "images": 10,
    "videos": 5,
    "audios": 5,
    "frames": true,
    "defaultDuration": 5,
    "defaultResolution": "480p",
    "supportsLastFrame": true,
    "framePairRequired": false,
    "allowFrameMediaMix": true,
    "requiresVideo": false,
    "supportsAudioGeneration": false
  }
};

export function chuangxiangVideoCapability(id: string): ChuangxiangVideoCapability | undefined {
  return Object.hasOwn(november, id) ? november[id] : Object.hasOwn(current, id) ? current[id] : Object.hasOwn(historical, id) ? historical[id] : undefined;
}
export function chuangxiangVideoCapabilitySource(id: string) {
  if (Object.hasOwn(november, id)) return CHUANGXIANG_NOVEMBER_VIDEO_CAPABILITY_SOURCE;
  return Object.hasOwn(current, id) ? CHUANGXIANG_VIDEO_CAPABILITY_SOURCE : CHUANGXIANG_HISTORICAL_VIDEO_CAPABILITY_SOURCE;
}
export const CHUANGXIANG_CURRENT_VIDEO_IDS = [...new Set([...Object.keys(historical), ...Object.keys(current), ...Object.keys(november)])];
