"use client";

import { create } from "zustand";
import type { DesktopBridgeApi, DesktopAssetDownloadReceipt } from "./desktop-client";

export type AssetDownloadState = "preparing" | "pending" | "unconfirmed" | "progressing" | "completed" | "cancelled" | "interrupted" | "browser-handed-off";
export interface AssetDownloadStatus {
  id: string;
  assetId: string;
  filename: string;
  state: AssetDownloadState;
  native: boolean;
  eventSequence: number;
  receivedBytes?: number;
  error?: string;
}
const terminal = new Set<AssetDownloadState>(["completed", "cancelled", "interrupted", "browser-handed-off"]);
const releases = new Map<string, () => void>();
interface AssetDownloadStore { downloads: readonly AssetDownloadStatus[]; eventSequence: number }
export const useAssetDownloadStore = create<AssetDownloadStore>(() => ({ downloads: [], eventSequence: 0 }));

/** Stable rows, ordered by the last accepted event rather than start time. */
export function latestAssetDownload(state: Pick<AssetDownloadStore, "downloads">, assetId?: string): AssetDownloadStatus | undefined {
  let latest: AssetDownloadStatus | undefined;
  for (const row of state.downloads) {
    if ((!assetId || row.assetId === assetId) && (!latest || row.eventSequence > latest.eventSequence)) latest = row;
  }
  return latest;
}
export function startAssetDownload(status: Omit<AssetDownloadStatus, "eventSequence">): void {
  useAssetDownloadStore.setState(({ downloads, eventSequence }) => {
    if (downloads.some(row => row.id === status.id)) throw new Error("下载请求标识已存在");
    const retained = [...downloads];
    while (retained.length >= 100) {
      const index = retained.findIndex(row => terminal.has(row.state));
      if (index < 0) throw new Error("下载任务较多，请等待当前下载完成");
      retained.splice(index, 1);
    }
    return { downloads: [...retained, { ...status, eventSequence: eventSequence + 1 }], eventSequence: eventSequence + 1 };
  });
}
export function updateAssetDownload(id: string, changes: Partial<Omit<AssetDownloadStatus, "id" | "assetId" | "native" | "eventSequence">>): void {
  let changed = false;
  useAssetDownloadStore.setState(state => {
    const row = state.downloads.find(value => value.id === id);
    if (!row || Object.entries(changes).every(([key, value]) => row[key as keyof AssetDownloadStatus] === value)) return state;
    if (terminal.has(row.state) && changes.state && changes.state !== row.state) return state;
    changed = true;
    const eventSequence = state.eventSequence + 1;
    return { downloads: state.downloads.map(value => value === row ? { ...row, ...changes, eventSequence } : value), eventSequence };
  });
  if (changed && changes.state && terminal.has(changes.state)) { releases.get(id)?.(); releases.delete(id); }
}
export function retainAssetDownloadUrl(id: string, release: () => void): void { releases.set(id, release); }
export function acceptAssetDownloadReceipt(receipt: DesktopAssetDownloadReceipt): void {
  const row = useAssetDownloadStore.getState().downloads.find(value => value.id === receipt?.id);
  if (!row?.native || terminal.has(row.state) || !["unconfirmed", "progressing", "completed", "cancelled", "interrupted"].includes(receipt.state)) return;
  if (receipt.state === "unconfirmed" && !["preparing", "pending", "unconfirmed"].includes(row.state)) return;
  updateAssetDownload(row.id, { state: receipt.state, filename: receipt.filename || row.filename,
    receivedBytes: receipt.receivedBytes, ...(receipt.state === "interrupted" ? { error: "下载中断，文件未完整保存，请重试。" } : {}) });
}

let subscribedBridge: DesktopBridgeApi | undefined;
let unsubscribe: (() => void) | undefined;
/** One renderer-lifetime listener, independent of preview/modal mounts. */
export function assetDownloadBridge(): DesktopBridgeApi | undefined {
  const bridge = typeof window === "undefined" ? undefined : window.superCanvasDesktop;
  if (!bridge?.registerAssetDownload || !bridge.onAssetDownload || !bridge.revealAssetDownload) return undefined;
  if (subscribedBridge !== bridge) {
    unsubscribe?.(); subscribedBridge = bridge;
    unsubscribe = bridge.onAssetDownload(acceptAssetDownloadReceipt);
  }
  return bridge;
}
export async function revealAssetDownload(id: string): Promise<void> {
  const row = useAssetDownloadStore.getState().downloads.find(value => value.id === id);
  if (!row?.native || row.state !== "completed") return;
  try {
    const reveal = assetDownloadBridge()?.revealAssetDownload;
    if (!reveal) throw new Error("Desktop download bridge unavailable");
    await reveal(id);
  }
  catch { updateAssetDownload(id, { error: "无法打开所在文件夹，文件可能已移动或删除。" }); }
}
export function assetDownloadLabel(status: AssetDownloadStatus): string {
  switch (status.state) {
    case "preparing": return "正在准备下载";
    case "pending": return "等待保存文件";
    case "unconfirmed": return "尚未收到下载回执";
    case "progressing": return "正在下载";
    case "completed": return "下载完成";
    case "cancelled": return "已取消下载";
    case "interrupted": return "下载失败";
    case "browser-handed-off": return "已交给浏览器下载";
  }
}
