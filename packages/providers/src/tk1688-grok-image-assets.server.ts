import type { FetchImplementation, NormalizedRequest } from "./contracts.js";
import { fetchProviderBytes } from "./http.js";
import { prepareMaterial } from "./material-preparation.js";

/** URL-only inputs are read in full before the paid request, then sent through
 * this same contract's Base64 option. No storage, conversion or lost ordering. */
export async function prepareTk1688GrokImageAssets(request: NormalizedRequest, fetch: FetchImplementation): Promise<NormalizedRequest> {
  if (request.operation !== "image.edit" || !request.assets?.length) return request;
  const assets = await Promise.all(request.assets.map(async asset => {
    if (asset.data?.byteLength || asset.url?.startsWith("data:")) return asset;
    return prepareMaterial("read", async () => {
      const downloaded = await fetchProviderBytes(fetch, asset.url!, { phase: "prepare" });
      if (!downloaded.data.byteLength) throw new Error("参考原文件为空。");
      return { ...asset, data: downloaded.data };
    });
  }));
  return { ...request, assets };
}
