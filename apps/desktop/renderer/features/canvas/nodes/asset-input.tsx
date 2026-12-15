"use client";
import type { CanvasNodeData } from "../../../components/types";
import { AssetPreviewImage } from "../../../components/asset-preview-image";
import { assetHasKnownAlpha } from "../../../lib/node-state-presentation";
import { Music, Upload } from "lucide-react";
import { handleAssetDragStart } from "./asset-drag";

type InputAsset = NonNullable<CanvasNodeData["assets"]>[number];

/** Input media only. Generated result state/recovery remains in the S5 surface. */
export function AssetInputCard({ data, asset, previewUrl, selected }: {
  data: CanvasNodeData;
  asset?: InputAsset;
  previewUrl?: string | null;
  selected?: boolean;
}) {
  const kind = asset?.kind ?? data.assetKind;
  if (previewUrl && kind === "image") return <div
    className={`node-preview asset-node-preview previewable-image ${assetHasKnownAlpha(asset) ? "node-image-transparent" : ""}`}
    draggable={Boolean(data.assetId)} onDragStart={event => handleAssetDragStart(event, data.assetId)}
    onDoubleClick={event => { event.stopPropagation(); if (data.assetId) data.onOpenPreview?.(data.assetId); }}>
    <AssetPreviewImage key={data.assetId ?? previewUrl} assetId={data.assetId} src={previewUrl} alt={asset?.name ?? data.label}
      title={data.pendingImport ? "正在导入原图" : "双击查看原图"} loading="lazy" decoding="async"
      onLoad={event => { const { naturalWidth, naturalHeight } = event.currentTarget; if (naturalWidth > 0 && naturalHeight > 0) data.onMediaAspectRatio?.(naturalWidth / naturalHeight); }} />
  </div>;
  if (previewUrl && kind === "video") return <div className={`node-preview asset-node-preview video-cover ${selected ? "active" : ""}`}
    draggable={Boolean(data.assetId)} onDragStart={event => handleAssetDragStart(event, data.assetId)}>
    <video src={previewUrl} controls={selected} muted playsInline preload="metadata"
      onLoadedMetadata={event => { const { videoWidth, videoHeight } = event.currentTarget; if (videoWidth > 0 && videoHeight > 0) data.onMediaAspectRatio?.(videoWidth / videoHeight); }} />
  </div>;
  if (previewUrl && kind === "audio") return <div className="node-preview asset-input-audio nodrag nopan nowheel"><Music size={28} /><audio src={previewUrl} controls preload="metadata" aria-label={asset?.name ?? data.label} /></div>;
  return <div className="asset-input-empty"><Upload size={24} aria-hidden="true" /><span>{data.assetId ? "素材已就绪" : "拖入图片、视频或音频"}</span></div>;
}
