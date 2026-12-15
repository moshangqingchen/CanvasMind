"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Brush, ChevronLeft, ChevronRight, X } from "lucide-react";
import { AssetPreviewImage } from "../../../components/asset-preview-image";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import type { AssetView } from "../../../components/types";
import { ImageConversionControls, OriginalImageDownloadButton } from "./image-download-controls";
import { AssetDownloadStatus } from "./asset-download-status";
import "../../../ui/canvas-theme.css";
import styles from "./image-preview.module.css";

export interface ImagePreviewProps {
  asset: AssetView;
  onClose: () => void;
  onBack?: () => void;
  onEditMask?: (assetId: string) => void;
  returnFocus?: HTMLElement | null;
  orderedAssets?: readonly AssetView[];
  onSelectAsset?: (asset: AssetView) => void;
}

export function ImagePreview({ asset, onClose, onBack, onEditMask, returnFocus, orderedAssets, onSelectAsset }: ImagePreviewProps) {
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) onClose(); };
  const dialogRef = useDialogFocus(true, close, returnFocus);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [viewAssetId, setViewAssetId] = useState(asset.id);
  // Keep the dialog/focus mounted during history navigation, while resetting
  // image-local view state before the newly selected original paints.
  if (viewAssetId !== asset.id) {
    setViewAssetId(asset.id); setZoom(1); setDragging(false);
  }
  useLayoutEffect(() => {
    const stage = stageRef.current, pointer = dragRef.current?.pointerId;
    if (pointer !== undefined && stage?.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
    dragRef.current = null;
    if (stage) { stage.scrollLeft = 0; stage.scrollTop = 0; }
  }, [asset.id]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let wheelFrame = 0, currentZoom = 1;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault(); event.stopPropagation();
      const previous = currentZoom;
      const next = Math.min(5, Math.max(.25, Number((previous + (event.deltaY < 0 ? .15 : -.15)).toFixed(2))));
      if (next === previous) return;
      const bounds = stage.getBoundingClientRect();
      const cursorX = event.clientX - bounds.left, cursorY = event.clientY - bounds.top;
      const contentX = stage.scrollLeft + cursorX, contentY = stage.scrollTop + cursorY;
      currentZoom = next; setZoom(next);
      window.cancelAnimationFrame(wheelFrame);
      wheelFrame = window.requestAnimationFrame(() => {
        stage.scrollLeft = contentX * next / previous - cursorX;
        stage.scrollTop = contentY * next / previous - cursorY;
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => { stage.removeEventListener("wheel", onWheel); window.cancelAnimationFrame(wheelFrame); };
  }, [asset.id]);
  const index = orderedAssets?.findIndex(item => item.id === asset.id) ?? -1;
  const previous = index > 0 ? orderedAssets?.[index - 1] : undefined;
  const next = index >= 0 ? orderedAssets?.[index + 1] : undefined;
  const stopDrag = (pointerId: number, releaseCapture = true) => {
    const stage = stageRef.current;
    if (dragRef.current?.pointerId !== pointerId) return;
    dragRef.current = null; setDragging(false);
    if (releaseCapture && stage?.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
  };
  return <div className={`modal-backdrop canvas-design ${styles.backdrop}`} role="presentation" onMouseDown={event => {
    if (event.currentTarget === event.target) close();
  }}>
    <section ref={dialogRef} className={`modal-window asset-modal ${styles.preview}`} role="dialog" aria-modal="true"
      aria-label="素材预览" tabIndex={-1} onKeyDown={event => {
        if (busy || !onSelectAsset || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            (event.target as HTMLElement).closest('input,textarea,video,audio,[contenteditable=true],[role="combobox"],[role="listbox"]')) return;
        const target = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : undefined;
        if (target) { event.preventDefault(); event.stopPropagation(); onSelectAsset(target); }
      }}>
      <header className={`modal-head ${styles.header}`}>
        <div className="asset-modal-heading">
          {onBack && <button className="icon-button asset-back-button" type="button" disabled={busy} onClick={onBack}
            aria-label="返回历史生成" title="返回历史生成"><ArrowLeft size={17} /></button>}
          <div><span className="eyebrow">原图预览</span><h2 title={asset.name}>{asset.name}</h2></div>
        </div>
        <div className={`modal-head-actions ${styles.headerActions}`}>
          {onSelectAsset && orderedAssets && orderedAssets.length > 1 && <>
            <button className="icon-button" type="button" disabled={busy || !previous} onClick={() => previous && onSelectAsset(previous)} aria-label="上一素材" title="上一素材（←）"><ChevronLeft size={17} /></button>
            <span className="asset-zoom-level">{index + 1} / {orderedAssets.length}</span>
            <button className="icon-button" type="button" disabled={busy || !next} onClick={() => next && onSelectAsset(next)} aria-label="下一素材" title="下一素材（→）"><ChevronRight size={17} /></button>
          </>}
          {onEditMask && <button className="button small" type="button" disabled={busy} onClick={() => onEditMask(asset.id)}><Brush size={15} />绘制蒙版</button>}
          <span className="asset-zoom-level">{Math.round(zoom * 100)}%</span>
          <button className="icon-button" type="button" disabled={busy} onClick={close} aria-label="关闭" title="关闭（Esc）"><X size={17} /></button>
        </div>
      </header>
      <div ref={stageRef} className={`asset-stage ${styles.stage}${zoom > 1 ? ` ${styles.canPan}` : ""}${dragging ? ` ${styles.dragging}` : ""}`}
        data-image-zoom-stage="true" data-pan-enabled={zoom > 1} data-dragging={dragging}
        onPointerDown={event => {
          const stage = stageRef.current;
          if (zoom <= 1 || event.button !== 0 || !stage) return;
          event.preventDefault(); event.stopPropagation(); stage.setPointerCapture(event.pointerId);
          dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, scrollLeft: stage.scrollLeft, scrollTop: stage.scrollTop };
          setDragging(true);
        }} onPointerMove={event => {
          const drag = dragRef.current, stage = stageRef.current;
          if (!drag || !stage || drag.pointerId !== event.pointerId) return;
          event.preventDefault(); stage.scrollLeft = drag.scrollLeft - (event.clientX - drag.startX); stage.scrollTop = drag.scrollTop - (event.clientY - drag.startY);
        }} onPointerUp={event => stopDrag(event.pointerId)} onPointerCancel={event => stopDrag(event.pointerId)} onLostPointerCapture={event => stopDrag(event.pointerId, false)}>
        <div className={`${styles.imageCanvas}${zoom > 1 ? ` ${styles.zoomed}` : ""}`} style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
          {/* Already the original: no thumbnail, download flag or new Blob lease.
              Only explicit downloads invoke finished-directory archival. */}
          <AssetPreviewImage src={`/api/assets/${encodeURIComponent(asset.id)}/content`} alt={asset.name} draggable={false}
            failureHint="原图暂时无法读取，可关闭后重试或查看任务详情" />
        </div>
      </div>
      <ImageConversionControls key={asset.id} assetId={asset.id} filename={asset.name} onBusyChange={setBusy} />
      <footer className={`asset-footer ${styles.footer}`}>
        <span>{asset.mimeType} · {Math.max(1, Math.round(asset.size / 1024))} KB</span>
        <OriginalImageDownloadButton assetId={asset.id} filename={asset.name} className="button primary" />
        <AssetDownloadStatus assetId={asset.id} className={styles.downloadStatus} />
      </footer>
    </section>
  </div>;
}
