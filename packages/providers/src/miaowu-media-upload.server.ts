import { createHash } from "node:crypto";
import type { FetchImplementation, ProviderAssetInput, ResolvedProviderConnection } from "./contracts.js";
import { distinctAssetSources } from "./asset-preparation-cache.js";
import { assetToBlob, fetchProviderJson, providerFetch, ProviderHttpError, requireApiKey } from "./http.js";
import { MaterialPreparationError, prepareMaterial } from "./material-preparation.js";
import { verifyReferenceOriginal } from "./reference-original-probe.server.js";
import type { RestRequestDefinition } from "./rest.js";

const origin = "https://api.miaowuai.store";
const endpoint = origin + "/v1/dream/assets";
const maxChunk = 8 * 1024 * 1024;

function isMiaowuBase(baseUrl: unknown): boolean {
  return typeof baseUrl === "string" && [origin, origin + "/", origin + "/v1", origin + "/v1/"].includes(baseUrl);
}

export function usesMiaowuAssetLibrary(baseUrl: unknown, submit?: Pick<RestRequestDefinition, "path" | "bodyMode">): boolean {
  return isMiaowuBase(baseUrl) &&
    submit?.bodyMode === "json" && ["/v1/videos", "/v1/images", "/v1/dream/generate"].includes(submit.path);
}

interface AssetRecord { url?: string }
interface UploadState { asset?: AssetRecord; offset?: number; chunk_size?: number; upload_id?: string }

export async function uploadMiaowuMedia(connection: ResolvedProviderConnection, assets: readonly ProviderAssetInput[],
  fetch: FetchImplementation = providerFetch, timeoutMs = 120_000): Promise<ProviderAssetInput[]> {
  if (!isMiaowuBase(connection.baseUrl))
    throw new MaterialPreparationError("initialize", { detail: "素材库需要喵呜官方 API 地址。" });
  const authorization = "Bearer " + await prepareMaterial("initialize", async () => requireApiKey(connection));
  const urls = new Map<string, string>();
  const jsonHeaders = { authorization, "content-type": "application/json" };
  const send = async <T>(url: string, init: RequestInit) => (await fetchProviderJson<{ data?: T }>(fetch, url,
    { ...init, redirect: "error" }, { phase: "prepare", idempotent: false, timeoutMs })).data;
  for (const [index, asset] of distinctAssetSources(assets).entries()) {
    if (!asset.data && asset.url?.startsWith("https://")) continue;
    if (!asset.data && !asset.url?.startsWith("data:"))
      throw new MaterialPreparationError("read", { detail: "缺少可读取的原文件。" });
    const blob = await prepareMaterial("read", () => assetToBlob(asset, fetch));
    if (!blob.size) throw new MaterialPreparationError("read", { detail: "所选原文件为空。" });
    const bytes = asset.data ?? new Uint8Array(await prepareMaterial("read", () => blob.arrayBuffer()));
    const name = asset.filename || asset.id;
    const record = await prepareMaterial("upload", async () => {
      if (blob.size <= maxChunk) {
        const form = new FormData();
        form.append("file", blob, name);
        return send<AssetRecord>(endpoint, { method: "POST", headers: { authorization }, body: form });
      }
      const digest = createHash("sha256").update(bytes).digest("hex");
      const start = () => send<UploadState>(endpoint + "/uploads", { method: "POST", headers: jsonHeaders,
        body: JSON.stringify({ sha256: digest, size: blob.size }) });
      let state = await start();
      const session = endpoint + "/uploads/" + digest;
      let conflicts = 0;
      for (;;) {
        if (state?.asset) return state.asset;
        const offset = state?.offset, chunk = state?.chunk_size;
        if (state?.upload_id !== digest || typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > blob.size ||
            typeof chunk !== "number" || !Number.isSafeInteger(chunk) || chunk <= 0)
          throw new MaterialPreparationError("upload", { detail: "素材库返回了无效的分片位置。" });
        if (offset === blob.size) break;
        const end = Math.min(blob.size, offset + Math.min(chunk, maxChunk));
        try {
          const ack = await send<UploadState>(session + "?offset=" + offset, { method: "PUT",
            headers: { authorization, "content-type": "application/octet-stream" }, body: blob.slice(offset, end) });
          if (ack?.offset !== end) throw new MaterialPreparationError("upload", { detail: "素材库未确认完整分片。" });
          state = { ...state, offset: end };
        } catch (error) {
          if (!(error instanceof ProviderHttpError) || error.details.status !== 409 || ++conflicts > 3) throw error;
          state = await start();
        }
      }
      return send<AssetRecord>(session + "/complete", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ name: name.slice(0, 200) }) });
    });
    const content = typeof record?.url === "string" ? URL.parse(record.url, origin) : null;
    if (!content || content.origin !== origin || content.username || content.password || content.search || content.hash ||
        !/^\/v1\/dream\/assets\/[^/]+\/content\/[^/]+$/u.test(content.pathname))
      throw new MaterialPreparationError("upload", { detail: "素材库没有返回原文件内容地址。" });
    await verifyReferenceOriginal(content.href, { id: asset.id, data: bytes, mimeType: asset.mimeType }, index, { fetch, timeoutMs });
    urls.set(asset.id, content.href);
  }
  return assets.map(asset => {
    const url = urls.get(asset.id);
    if (!url) return asset;
    const { data: _bytes, ...metadata } = asset;
    return { ...metadata, url };
  });
}
