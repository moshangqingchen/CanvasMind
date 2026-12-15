import type { RestModelConnectorOverride } from "./rest.js";

const ids = new Set(["lyria-3-pro", "lyria-3.5", "suno"]);
export const isCangyuanMusicModel = (id: string | undefined): boolean => ids.has(id ?? "");

export function isCangyuanMusicRequest(model: string | undefined, baseUrl?: string): boolean {
  if (!isCangyuanMusicModel(model)) return false;
  try {
    const url = new URL(baseUrl ?? "");
    if (model === "suno") return url.origin === "https://ai.cangyuansuanli.cn" && !url.username && !url.password &&
      !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname);
    return /(^|\.)cangyuansuanli\.cn$/u.test(url.hostname);
  } catch { return false; }
}


export const cangyuanMusicMimeType = (format: unknown): string => format === "wav" ? "audio/wav" : format === "m4a" ? "audio/mp4" : "audio/mpeg";

/** Read-only contract for recovering already submitted historical music tasks. */
export function cangyuanMusicRecoveryTransport(format?: unknown, model?: string): RestModelConnectorOverride {
  const response = { taskIdPath: "$.id", taskIdFallbackPaths: ["$.task_id"], statusPath: "$.status", errorPath: "$.error.message", errorFallbackPaths: ["$.error"], progressPath: "$.progress" };
  return {
    poll: { path: "/v1/music/{taskId}", method: "GET", bodyMode: "none", response },
    pollIntervalMs: 5000,
    statusMap: { queued: "queued", pending: "queued", processing: "running", running: "running", completed: "succeeded", succeeded: "succeeded", failed: "failed", cancelled: "cancelled" },
    output: model === "suno" ? { path: "$.music_url", kind: "audio" }
      : { path: "$.music_url", fallbackPaths: ["$.data.music_url", "$.result.music_url", "$.data", "$.result"], kind: "audio", urlPath: "music_url", urlFallbackPaths: ["url"], defaultMimeType: cangyuanMusicMimeType(format) },
  };
}
