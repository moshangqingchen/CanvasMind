import type { DragEvent } from "react";

export function handleAssetDragStart(event: DragEvent<HTMLElement>, assetId: string | undefined) {
  if (!assetId) return;
  event.stopPropagation();
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData("application/x-super-canvas-asset", assetId);
  event.dataTransfer.setData("text/plain", assetId);
}
