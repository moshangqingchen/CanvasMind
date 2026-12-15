const cangyuanRoot = "https://ai.cangyuansuanli.cn";
/** Persisted jobs can predate the correction of the site's HTML page URL. */
export function isRetiredKeyDirectory(url: string) {
  return url === `${cangyuanRoot}/models`;
}

/** One ordered set of endpoints for the plan, queued reads and manual scans. */
export function keyDirectoryUrls(baseUrl: string, protocol?: unknown): string[] {
  const base = baseUrl.replace(/\/+$/u, "");
  // This exact site serves HTML at /models, even with a valid Key.
  if (base === cangyuanRoot) return [`${base}/v1/models`];
  const version = protocol === "google-generate-content" ? "v1beta" : "v1";
  const root = base.replace(/\/v1(?:beta)?$/u, "");
  return [...new Set([`${base}/models`, `${root}/${version}/models`])];
}
