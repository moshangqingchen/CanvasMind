/** Exact public /api/pricing declarations sampled 2026-10-28. No copied tariffs. */
export const JIASU_VIDEO_UPDATE_20261028 = [
  { id: "sd-2.5-j5-v2", description: "30图 10视频 10音频 720P 过真人 5-30秒 15000字",
    apiParameters: [{ name: "resolution", type: "enum", default: "720p", range: "720p, 1080p", description: "输出分辨率预设" }] },
  // The broad pricing directory publishes these IDs and openai-video. It does
  // not publish model-specific material counts, resolution enums, or prices.
  { id: "sd-2.5-J3-1080", description: "", apiParameters: [] },
  { id: "sd2.0-933-hm", description: "", apiParameters: [] },
  { id: "sd2.0-900-hm", description: "", apiParameters: [] },
  { id: "sd2.5-30-10-10-hm", description: "", apiParameters: [] },
] as const;
