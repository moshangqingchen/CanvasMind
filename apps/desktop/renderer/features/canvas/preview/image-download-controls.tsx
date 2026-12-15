"use client";

import { useId, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { Dropdown } from "../../../components/ui/Dropdown";
import { downloadAssetPreferLocal } from "../../../lib/asset-download";
import { safeErrorDisplay } from "../../../lib/safe-error-display";
import { Banner } from "../../../ui/Banner";
import styles from "./image-preview.module.css";

type ConversionFormat = "png" | "jpg" | "webp";
const notes: Record<ConversionFormat, string> = {
  png: "无损 PNG，保留透明通道与原始尺寸。",
  jpg: "高质量 JPG，保留原始尺寸；透明区域将填充白色。",
  webp: "无损 WebP，保留透明通道与原始尺寸。",
};

/** A direct original-file action: no conversion choice or nested dialog. */
export function OriginalImageDownloadButton({ assetId, filename, className, ariaLabel, label = "下载原图" }: {
  assetId: string;
  filename?: string;
  className?: string;
  ariaLabel?: string;
  label?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  return <>
    <button type="button" className={className} aria-label={ariaLabel ?? label} title="下载原图，保留原始文件字节"
      aria-describedby={error ? errorId : undefined} onClick={async () => {
        setError(null);
        try { await downloadAssetPreferLocal(assetId, filename, "original"); }
        catch (failure) { setError(safeErrorDisplay(failure instanceof Error ? failure.message : undefined, "原图下载失败，请重试") || "原图下载失败，请重试"); }
      }}><Download size={14} aria-hidden="true" />{label}</button>
    {error && <span id={errorId} className={styles.error} role="alert">{error}</span>}
  </>;
}

/** Conversion is explicit and lives only inside the current image preview. */
export function ImageConversionControls({ assetId, filename, onBusyChange }: {
  assetId: string;
  filename: string;
  onBusyChange: (busy: boolean) => void;
}) {
  const [format, setFormat] = useState<ConversionFormat>("png");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const descriptionId = useId();
  return <section className={styles.conversion} aria-label="图片格式转换" aria-busy={busy}>
    <div className={styles.conversionHeading}>
      <strong>转换副本</strong>
      <span>仅转换本次下载，画布原图保持不变。</span>
    </div>
    <div className={styles.conversionControls}>
      <Dropdown label="转换格式" value={format} disabled={busy} describedBy={descriptionId}
        options={[{ value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP" }]}
        onChange={value => { setFormat(value as ConversionFormat); setError(null); }} />
      <button type="button" className="button" disabled={busy} onClick={async () => {
        setBusy(true); onBusyChange(true); setError(null);
        try { await downloadAssetPreferLocal(assetId, filename, format); }
        catch (failure) { setError(safeErrorDisplay(failure instanceof Error ? failure.message : undefined, "图片转换失败，请重试") || "图片转换失败，请重试"); }
        finally { setBusy(false); onBusyChange(false); }
      }}>{busy ? <LoaderCircle size={15} className="spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
        {busy ? "正在转换…" : `转换为 ${format === "webp" ? "WebP" : format.toUpperCase()}`}
      </button>
    </div>
    <p id={descriptionId}>{notes[format]}</p>
    {error && <Banner tone="danger" role="alert">{error}</Banner>}
  </section>;
}
