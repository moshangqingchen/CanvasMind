"use client";

import { FolderOpen } from "lucide-react";
import { assetDownloadLabel, latestAssetDownload, revealAssetDownload, useAssetDownloadStore } from "../../../lib/asset-download-status";
import styles from "./asset-download-status.module.css";

/** Shared receipt view; omitting assetId shows the latest canvas download. */
export function AssetDownloadStatus({ assetId, className }: { assetId?: string; className?: string }) {
  const status = useAssetDownloadStore(state => latestAssetDownload(state, assetId));
  if (!status) return null;
  return <div className={`${styles.status} ${className ?? ""}`} role="status" aria-live="polite" aria-label="下载状态"
    data-download-id={status.id} data-download-state={status.state}>
    <span><strong>{assetDownloadLabel(status)}</strong> <span>{status.filename}</span></span>
    {status.native && status.state === "completed" && <button type="button" className="button small"
      onClick={() => void revealAssetDownload(status.id)}><FolderOpen size={14} aria-hidden="true" />打开所在文件夹</button>}
    {status.error && <span className={styles.error}>{status.error}</span>}
  </div>;
}
