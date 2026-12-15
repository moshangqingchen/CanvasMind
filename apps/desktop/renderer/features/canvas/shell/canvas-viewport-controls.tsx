"use client";
import { memo } from "react";
import { Controls } from "@xyflow/react";
import { GitBranch, Map as MapIcon, Maximize, Minus, WandSparkles } from "lucide-react";

export const CanvasViewportControls = memo(function CanvasViewportControls({ zoom, fitViewToCanvas, showMinimap, showConnections,
  showEffects, toggleEffects, onZoomOut, onZoomIn, onToggleMinimap, onToggleConnections }: {
  zoom: number; fitViewToCanvas: () => void; showMinimap: boolean; showConnections: boolean; showEffects: boolean;
  toggleEffects: () => void; onZoomOut: () => void; onZoomIn: () => void; onToggleMinimap: () => void; onToggleConnections: () => void;
}) {
  return (
    <Controls
      showZoom={false}
      showInteractive={false}
      showFitView={false}
    >
      <button className="react-flow__controls-button" type="button" onClick={onZoomOut} title="缩小" aria-label="Zoom Out"><Minus size={14} /></button>
      <button className="canvas-zoom-value" type="button" onClick={fitViewToCanvas} title="适应画布 (F)" aria-label="缩放比例，点击适应画布">{Math.round(zoom * 100)}%</button>
      <button className="react-flow__controls-button" type="button" onClick={onZoomIn} title="放大" aria-label="Zoom In">+</button>
      <button className="react-flow__controls-button react-flow__controls-fitview" type="button" onClick={fitViewToCanvas} title="适应全部（F）" aria-label="Fit View"><Maximize size={14} /></button>
      <button className="react-flow__controls-button" type="button" title={showMinimap ? "收起小地图" : "显示小地图"} aria-label="小地图" aria-pressed={showMinimap} onClick={onToggleMinimap}><MapIcon size={14} /></button>
      <button className="react-flow__controls-button" type="button" title={showConnections ? "隐藏连线" : "显示连线"} aria-label="显示连线" aria-pressed={showConnections} onClick={onToggleConnections}><GitBranch size={14} /></button>
      <button className="react-flow__controls-button" type="button" title={showEffects ? "暂停画布动效" : "开启画布动效"} aria-label="画布动效" aria-pressed={showEffects} onClick={toggleEffects}><WandSparkles size={14} /></button>
    </Controls>
  );
});
