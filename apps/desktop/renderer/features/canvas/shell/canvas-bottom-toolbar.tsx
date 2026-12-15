"use client";
import { memo, useId, useLayoutEffect, useRef, useState } from "react";
import { SelectionIndicator } from "../../../ui/SelectionIndicator";
import { useAnchoredSurface } from "../../../components/ui/useAnchoredSurface";
import { nextEnabledIndex } from "../../../components/ui/interactions";
import { ArrowUpRight, Check, ChevronDown, Circle, Combine, Hand, LayoutGrid, Minus, MousePointer2, Pencil, ScanLine, Square } from "lucide-react";
import type { DrawingTool } from "../../../lib/drawing";
import { writeCanvasArrangementOrder, type CanvasArrangementOrder } from "../../../lib/canvas-arrangement";


interface CanvasBottomToolbarProps {
  canvasMode: "pan" | "select" | "draw" | "select-drawing"; drawingTool: DrawingTool;
  changeCanvasMode: (mode: "pan" | "select" | "draw" | "select-drawing") => void;
  activateDrawingTool: (tool: DrawingTool) => void; brushColor: string; brushSize: number;
  setBrushColor: (value: string) => void; setBrushSize: (value: number) => void;
  selectedDrawingCount: number; mergingDrawings: boolean; mergeSelectedDrawings: () => Promise<void>;
  selectedId: string | null; selectedNodeLabel?: string; locateCanvasNode: (id: string) => void;
  tidyCanvasLayout: () => void; nodeCount: number; layoutAnimating: boolean; selectedNodeCount: number;
  arrangementOrder: CanvasArrangementOrder; setArrangementOrder: (order: CanvasArrangementOrder) => void;
  selectedHasGroup: boolean; groupSelectedNodes: () => void; ungroupSelectedNodes: () => void;
}

/** Presentation only: all edits still use the canvas document adapter. */
export const CanvasBottomToolbar = memo(function CanvasBottomToolbar({
  canvasMode, drawingTool, changeCanvasMode, activateDrawingTool, brushColor, brushSize, setBrushColor, setBrushSize, selectedDrawingCount, mergingDrawings, mergeSelectedDrawings, selectedId, selectedNodeLabel, locateCanvasNode, tidyCanvasLayout, nodeCount, layoutAnimating, selectedNodeCount, arrangementOrder, setArrangementOrder, selectedHasGroup, groupSelectedNodes, ungroupSelectedNodes
}: CanvasBottomToolbarProps) {
  const modes = useRef<HTMLDivElement>(null);
  return (
    <div className={`canvas-toolbar ${canvasMode === "draw" ? "is-drawing" : ""} ${canvasMode === "select-drawing" ? "is-selecting-drawing" : ""}`}>
    <div
      ref={modes} className="canvas-drawing-tools canvas-toolbar-segment" data-group="modes"
      role="toolbar"
      aria-label="画布绘图工具"
    >
      <SelectionIndicator containerRef={modes} activeKey={`${canvasMode}:${drawingTool}`} />
      <button
        className={canvasMode === "pan" ? "active" : ""}
        type="button"
        aria-label="抓手模式"
        aria-pressed={canvasMode === "pan"}
        title="抓手：拖动画布和操作节点（1）"
        onClick={() => changeCanvasMode("pan")}
      >
        <Hand size={15} />
        <span>抓手</span>
      </button>
      <button type="button" className={canvasMode === "select" ? "active" : ""} aria-label="选择节点模式" aria-pressed={canvasMode === "select"}
        title="选择：框选节点并拖动所选节点（V）" onClick={() => changeCanvasMode("select")}>
        <MousePointer2 size={15} /><span>选择</span>
      </button>
      <button
        className={
          canvasMode === "draw" && drawingTool === "freehand"
            ? "active"
            : ""
        }
        type="button"
        aria-label="画笔模式"
        aria-pressed={
          canvasMode === "draw" && drawingTool === "freehand"
        }
        title="画笔：绘制自由、不规则涂鸦（2）"
        onClick={() => activateDrawingTool("freehand")}
      >
        <Pencil size={15} />
        <span>画笔</span>
      </button>
      <span className="canvas-drawing-tools-divider" />
      <span className="canvas-shape-label">形状</span>
      <button
        className={
          canvasMode === "draw" && drawingTool === "rectangle"
            ? "active shape-tool"
            : "shape-tool"
        }
        type="button"
        aria-label="矩形工具"
        aria-pressed={
          canvasMode === "draw" && drawingTool === "rectangle"
        }
        title="矩形：拖拽绘制矩形"
        onClick={() => activateDrawingTool("rectangle")}
      >
        <Square size={15} />
      </button>
      <button
        className={
          canvasMode === "draw" && drawingTool === "ellipse"
            ? "active shape-tool"
            : "shape-tool"
        }
        type="button"
        aria-label="椭圆工具"
        aria-pressed={
          canvasMode === "draw" && drawingTool === "ellipse"
        }
        title="椭圆：拖拽绘制圆形或椭圆"
        onClick={() => activateDrawingTool("ellipse")}
      >
        <Circle size={15} />
      </button>
      <button
        className={
          canvasMode === "draw" && drawingTool === "line"
            ? "active shape-tool"
            : "shape-tool"
        }
        type="button"
        aria-label="直线工具"
        aria-pressed={canvasMode === "draw" && drawingTool === "line"}
        title="直线：拖拽绘制直线"
        onClick={() => activateDrawingTool("line")}
      >
        <Minus size={16} />
      </button>
      <button
        className={
          canvasMode === "draw" && drawingTool === "arrow"
            ? "active shape-tool"
            : "shape-tool"
        }
        type="button"
        aria-label="箭头工具"
        aria-pressed={canvasMode === "draw" && drawingTool === "arrow"}
        title="箭头：拖拽绘制指向箭头"
        onClick={() => activateDrawingTool("arrow")}
      >
        <ArrowUpRight size={16} />
      </button>
      <span className="canvas-drawing-tools-divider" />
      <button
        className={`canvas-drawing-selection ${canvasMode === "select-drawing" ? "active" : ""}`}
        type="button"
        aria-label="选择涂鸦"
        aria-pressed={canvasMode === "select-drawing"}
        title="框选图形：点击或框选涂鸦，按 Ctrl 可多选（3）"
        onClick={() => changeCanvasMode("select-drawing")}
      >
        <MousePointer2 size={15} />
        <span>框选图形</span>
      </button>
      <label className="canvas-brush-color" title="画笔颜色">
        <span>颜色</span>
        <input
          type="color"
          aria-label="画笔颜色"
          value={brushColor}
          onChange={(event) => setBrushColor(event.target.value)}
        />
      </label>
      <label className="canvas-brush-size" title="画笔粗细">
        <span>粗细</span>
        <input
          type="range"
          aria-label="画笔粗细"
          min="1"
          max="48"
          step="1"
          value={brushSize}
          onChange={(event) => setBrushSize(Number(event.target.value))}
        />
        <output>{brushSize}px</output>
      </label>
      <button
        className="merge-drawings-button"
        type="button"
        aria-label="将选中涂鸦合并为图片"
        title="合并后会生成可连接参考图输入的图片素材节点"
        disabled={selectedDrawingCount === 0 || mergingDrawings}
        onClick={() => void mergeSelectedDrawings()}
      >
        <Combine size={15} />
        <span>
          {mergingDrawings
            ? "合并中"
            : selectedDrawingCount > 0
              ? `合并 ${selectedDrawingCount} 笔`
              : "合并为图片"}
        </span>
      </button>
    </div>
    <div className="toolbar-group canvas-toolbar-segment" data-group="actions">
      <button className="button small canvas-locate-button" type="button" aria-label="定位所选节点" disabled={!selectedId} title={`定位：${selectedNodeLabel ?? "所选节点"}（L）`} onClick={() => { if (selectedId) locateCanvasNode(selectedId); }}><ScanLine size={14} /><span>定位所选</span></button>
      <div className="canvas-arrangement-split">
        <button className="button small canvas-tidy-button" type="button" disabled={nodeCount < 2 || layoutAnimating}
          aria-label="一键整理画布" title={`${selectedNodeCount >= 2 ? `整理所选（${selectedNodeCount}）` : "整理画布"}（O）`}
          onClick={tidyCanvasLayout}>
          <LayoutGrid size={13} /><span>一键整理</span>
        </button>
        <ArrangementMenu order={arrangementOrder} onChange={setArrangementOrder} />
      </div>
      <button
        className="button small canvas-group-button"
        type="button"
        onClick={
          selectedHasGroup
            ? ungroupSelectedNodes
            : groupSelectedNodes
        }
        disabled={
          selectedHasGroup
            ? false
            : selectedNodeCount < 2
        }
        aria-label={selectedHasGroup ? "解组所选节点" : "将所选节点打组"}
        title={
          selectedHasGroup
            ? "解组所选节点（Ctrl+Shift+G）"
            : "将至少两个所选节点放入一个视觉分组（Ctrl+G）"
        }
      >
        <Combine size={13} />
        <span>{selectedHasGroup ? "解组" : "打组"}</span>
      </button>
    </div>
  </div>
  );
});

const arrangementOptions: readonly { value: CanvasArrangementOrder; label: string; disabled?: boolean }[] = [
  { value: "filename", label: "按文件名称" },
  { value: "connection", label: "按连线顺序" },
];

function ArrangementMenu({ order, onChange }: { order: CanvasArrangementOrder; onChange: (order: CanvasArrangementOrder) => void }) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useAnchoredSurface({ open, onClose: () => setOpen(false), hostRef: host, triggerRef: trigger, surfaceRef: menu,
    minWidth: 156, maxWidth: 156 });
  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [open]);

  return <div ref={host} className="canvas-arrangement-control"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button ref={trigger} type="button" className="button small canvas-arrangement-trigger"
      aria-label="排列顺序" title="排列顺序" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      onClick={() => setOpen(value => !value)} onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); event.stopPropagation(); setOpen(true);
        }
      }}>
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div id={menuId} ref={menu} role="menu" aria-label="排列顺序" popover="manual" className="canvas-arrangement-menu"
      onKeyDown={event => {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        items[nextEnabledIndex(arrangementOptions, index, event.key)]?.focus();
      }}>
      {arrangementOptions.map(option => <button type="button" key={option.value} role="menuitemradio" tabIndex={-1}
        aria-checked={order === option.value} onClick={() => {
          onChange(option.value); writeCanvasArrangementOrder(option.value);
          trigger.current?.focus({ preventScroll: true }); setOpen(false);
        }}>
        {option.label}
        {order === option.value && <Check size={14} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}
