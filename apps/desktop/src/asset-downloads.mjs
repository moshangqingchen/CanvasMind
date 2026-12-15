import { basename, isAbsolute } from "node:path";

const ID = /^[a-zA-Z0-9_-]{8,100}$/u;
const MAX_RECEIPTS = 100;

/** Register only an asset response or a Blob created by this app's renderer. */
export function assetDownloadUrl(value, origin, id) {
  if (typeof value !== "string" || !origin || !ID.test(id ?? "")) throw new Error("无效的下载请求");
  const url = new URL(value);
  if (url.origin !== origin || url.username || url.password || url.hash) throw new Error("下载必须来自当前本地服务");
  if (url.protocol === "blob:") {
    if (!url.pathname.startsWith(`${origin}/`) || url.search) throw new Error("无效的下载内容");
  } else if (!/^\/api\/assets\/[^/]+\/content$/u.test(url.pathname) || url.searchParams.get("download") !== "1" ||
      url.searchParams.get("desktopDownloadId") !== id ||
      [...url.searchParams.keys()].some(key => !["download", "format", "desktopDownloadId"].includes(key)) ||
      [...url.searchParams.keys()].some(key => url.searchParams.getAll(key).length !== 1) ||
      url.searchParams.has("format") && !["png", "jpg", "webp"].includes(url.searchParams.get("format"))) {
    throw new Error("无效的素材下载地址");
  }
  return url.href;
}

/** Paths stay in main; renderer receipts contain only an opaque ID and facts. */
export function createAssetDownloads({ send, reveal, exists, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const records = new Map();
  const cleanups = new Map();
  const publish = record => {
    const { id, filename, state, receivedBytes } = record;
    const receipt = { id, filename, state, receivedBytes };
    if (!record.owner.isDestroyed()) send(record.owner, receipt);
    return receipt;
  };
  const remove = record => { clearTimer(record.timer); record.detach?.(); records.delete(record.id); };
  const prune = () => {
    for (const record of records.values()) {
      if (records.size < MAX_RECEIPTS) break;
      if (["completed", "cancelled", "interrupted"].includes(record.state)) remove(record);
    }
  };
  function register(owner, origin, input) {
    const url = assetDownloadUrl(input?.url, origin, input?.id);
    if (!owner || owner.isDestroyed()) throw new Error("下载窗口已关闭");
    prune();
    if (records.size >= MAX_RECEIPTS || records.has(input.id) || [...records.values()].some(record => record.owner === owner && record.url === url && ["pending", "unconfirmed"].includes(record.state)))
      throw new Error("下载请求正在处理中，请稍后重试");
    if (!cleanups.has(owner)) {
      const cleanup = () => { for (const record of records.values()) if (record.owner === owner) remove(record); cleanups.delete(owner); };
      cleanups.set(owner, cleanup);
      owner.once("destroyed", cleanup);
    }
    const record = { id: input.id, owner, origin, url, state: "pending", filename: "", receivedBytes: 0 };
    record.timer = setTimer(() => {
      if (record.state !== "pending") return;
      record.state = "unconfirmed"; publish(record);
    }, 30_000);
    record.timer?.unref?.();
    records.set(record.id, record);
  }
  function observe(item, owner) {
    const urls = [item.getURL(), ...(item.getURLChain?.() ?? [])];
    const record = [...records.values()].find(value => value.owner === owner && ["pending", "unconfirmed"].includes(value.state) && urls.includes(value.url));
    if (!record) return false;
    clearTimer(record.timer);
    const attachment = /^\s*attachment(?:\s*;|\s*$)/iu.test(item.getContentDisposition?.() ?? "");
    const rejected = !attachment && /^(?:application\/json|text\/html)(?:;|$)/iu.test(item.getMimeType()) ||
      urls.some(value => { try { return new URL(value).origin !== record.origin; } catch { return true; } });
    record.state = "progressing";
    record.filename = basename(item.getFilename());
    if (!rejected) publish(record);
    const done = (_event, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.state = !rejected && ["completed", "cancelled"].includes(state) ? state : "interrupted";
      const path = record.state === "completed" ? item.getSavePath() : "";
      if (record.state === "completed" && (!path || !isAbsolute(path) || record.receivedBytes <= 0)) record.state = "interrupted";
      if (record.state === "completed") { record.path = path; record.filename = basename(path); }
      record.detach = undefined;
      publish(record);
    };
    record.detach = () => item.removeListener("done", done);
    item.once("done", done);
    if (rejected) item.cancel();
    return true;
  }
  async function showInFolder(owner, id) {
    const record = typeof id === "string" && ID.test(id) ? records.get(id) : undefined;
    if (!record || record.owner !== owner || owner.isDestroyed() || record.state !== "completed" || !record.path)
      throw new Error("只能打开当前窗口已完成下载的文件");
    if (!await exists(record.path)) throw new Error("下载文件已移动或删除");
    if (owner.isDestroyed()) throw new Error("下载窗口已关闭");
    reveal(record.path);
  }
  return { register, observe, showInFolder,
    dispose() { for (const record of records.values()) remove(record); for (const [owner, cleanup] of cleanups) owner.removeListener("destroyed", cleanup); cleanups.clear(); },
  };
}
