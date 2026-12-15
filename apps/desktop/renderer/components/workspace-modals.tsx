"use client";
import { type ComponentProps } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft, ChevronLeft, ChevronRight, Film, X } from "lucide-react";
import { useDialogFocus } from "./use-dialog-focus";
import { assetDownloadPath, downloadAssetPreferLocal } from "../lib/asset-download";
import { ImagePreview, type ImagePreviewProps } from "../features/canvas/preview/image-preview";
import type { AssetView } from "./types";
import { DynamicPanelLoading, WarmPanelBoundary } from "./panel-loading";
import { DeferredPanelContent } from "./deferred-panel-content";
export { SettingsModal } from "./settings-modal";
type RunHistoryProps = ComponentProps<typeof import("./task-center").RunHistoryModal>;
type GenerationHistoryProps = ComponentProps<typeof import("./image-library").GenerationHistoryModal>;
const LoadedRunHistoryModal = dynamic<RunHistoryProps>(
  () => import("./task-center").then(module => module.RunHistoryModal),
  { ssr: false, loading: DynamicPanelLoading },
);
const LoadedGenerationHistoryModal = dynamic<GenerationHistoryProps>(
  () => import("./image-library").then(module => module.GenerationHistoryModal),
  { ssr: false, loading: DynamicPanelLoading },
);

export function RunHistoryModal(props: RunHistoryProps) {
  return <WarmPanelBoundary open={props.open} onClose={props.onClose} title="任务中心" dialogLabel="运行历史">
    <DeferredPanelContent fallback={<DynamicPanelLoading />}>
      <LoadedRunHistoryModal {...props} />
    </DeferredPanelContent>
  </WarmPanelBoundary>;
}

export function GenerationHistoryModal(props: GenerationHistoryProps) {
  return <WarmPanelBoundary open={props.open} onClose={props.onClose} title="素材库" dialogLabel="历史生成">
    <DeferredPanelContent fallback={<DynamicPanelLoading />}>
      <LoadedGenerationHistoryModal {...props} />
    </DeferredPanelContent>
  </WarmPanelBoundary>;
}

type AssetPreviewModalProps = Omit<ImagePreviewProps, "asset"> & { asset: AssetView | null };

/** One public entry point; only the active media-specific preview is mounted. */
export function AssetPreviewModal(props: AssetPreviewModalProps) {
  if (!props.asset) return null;
  return props.asset.kind === "image"
    ? <ImagePreview {...props} asset={props.asset} />
    : <MediaAssetPreview {...props} asset={props.asset} />;
}

/** Video/audio retain their active playback and original-file download path. */
function MediaAssetPreview({ asset, onClose, onBack, returnFocus, orderedAssets, onSelectAsset }: ImagePreviewProps) {
  const dialogRef = useDialogFocus(true, onClose, returnFocus);
  const index = orderedAssets?.findIndex(item => item.id === asset.id) ?? -1;
  const previous = index > 0 ? orderedAssets?.[index - 1] : undefined;
  const next = index >= 0 ? orderedAssets?.[index + 1] : undefined;
  const url = assetDownloadPath(asset.id);
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => {
    if (event.currentTarget === event.target) onClose();
  }}>
    <section ref={dialogRef} className="modal-window asset-modal" role="dialog" aria-modal="true" aria-label="素材预览" tabIndex={-1}
      onKeyDown={event => {
        if (!onSelectAsset || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            (event.target as HTMLElement).closest("input,textarea,video,audio,[contenteditable=true]")) return;
        const target = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : undefined;
        if (target) { event.preventDefault(); event.stopPropagation(); onSelectAsset(target); }
      }}>
      <header className="modal-head">
        <div className="asset-modal-heading">
          {onBack && <button className="icon-button asset-back-button" type="button" onClick={onBack} aria-label="返回历史生成" title="返回历史生成"><ArrowLeft size={17} /></button>}
          <div><span className="eyebrow">素材预览</span><h2 title={asset.name}>{asset.name}</h2></div>
        </div>
        <div className="modal-head-actions">
          {onSelectAsset && orderedAssets && orderedAssets.length > 1 && <>
            <button className="icon-button" type="button" disabled={!previous} onClick={() => previous && onSelectAsset(previous)} aria-label="上一素材" title="上一素材（←）"><ChevronLeft size={17} /></button>
            <span className="asset-zoom-level">{index + 1} / {orderedAssets.length}</span>
            <button className="icon-button" type="button" disabled={!next} onClick={() => next && onSelectAsset(next)} aria-label="下一素材" title="下一素材（→）"><ChevronRight size={17} /></button>
          </>}
          <button className="icon-button" type="button" onClick={onClose} aria-label="关闭" title="关闭（Esc）"><X size={17} /></button>
        </div>
      </header>
      <div className="asset-stage">
        {asset.kind === "video" && asset.metadata.fake !== true ? <video src={url} controls preload="metadata" />
          : asset.kind === "video" ? <div className="fake-video-stage"><Film size={42} /><strong>Fake Provider 视频结果</strong><span>接入 Runway 或 REST 视频 API 后将在这里播放真实视频。</span></div>
            : asset.kind === "audio" ? <audio src={url} controls preload="metadata" />
              : <img src={url} alt={asset.name} draggable={false} />}
      </div>
      <footer className="asset-footer">
        <span>{asset.mimeType} · {Math.max(1, Math.round(asset.size / 1024))} KB</span>
        <a className="button primary" href={url} download={asset.name} onClick={event => {
          event.preventDefault(); void downloadAssetPreferLocal(asset.id, asset.name);
        }}>下载原文件</a>
      </footer>
    </section>
  </div>;
}
