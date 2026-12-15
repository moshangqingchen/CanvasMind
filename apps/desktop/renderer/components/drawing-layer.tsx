"use client";

import { ViewportPortal } from "@xyflow/react";
import {
  memo,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from "react";
import { drawingStrokeBounds, normalizeDrawingRect } from "../lib/drawing";
import type { CanvasDrawingPoint, CanvasDrawingStroke } from "./types";

function localPath(
  points: readonly CanvasDrawingPoint[],
  offsetX: number,
  offsetY: number,
): string {
  if (points.length === 0) return "";
  return points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"} ${point.x - offsetX} ${point.y - offsetY}`,
    )
    .join(" ");
}

const DrawingStrokeView = memo(function DrawingStrokeView({
  stroke,
  selected = false,
  active = false,
}: {
  stroke: CanvasDrawingStroke;
  selected?: boolean;
  active?: boolean;
}) {
  const bounds = drawingStrokeBounds(stroke, selected ? 7 : 3);
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const point = stroke.points[0];
  const path =
    stroke.points.length > 1
      ? localPath(stroke.points, bounds.minX, bounds.minY)
      : undefined;
  return (
    <svg
      className={`canvas-drawing-stroke ${selected ? "selected" : ""} ${active ? "active" : ""}`}
      style={{
        left: bounds.minX,
        top: bounds.minY,
        width,
        height,
        transform: selected ? "var(--drawing-translation, none)" : undefined,
      }}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {selected && point ? (
        stroke.points.length === 1 ? (
          <circle
            className="canvas-drawing-selection-outline"
            cx={point.x - bounds.minX}
            cy={point.y - bounds.minY}
            r={stroke.width / 2 + 4}
          />
        ) : (
          <path
            className="canvas-drawing-selection-outline"
            d={path}
            strokeWidth={stroke.width + 7}
          />
        )
      ) : null}
      {point ? (
        stroke.points.length === 1 ? (
          <circle
            cx={point.x - bounds.minX}
            cy={point.y - bounds.minY}
            r={stroke.width / 2}
            fill={stroke.color}
          />
        ) : (
          <path
            d={path}
            fill="none"
            stroke={stroke.color}
            strokeWidth={stroke.width}
          />
        )
      ) : null}
    </svg>
  );
});

type Preview =
  | { stroke: CanvasDrawingStroke }
  | { start: CanvasDrawingPoint; end: CanvasDrawingPoint };

type PreviewUpdate = Preview | { offset: CanvasDrawingPoint } | null;
export type DrawingPreviewHandle = {
  update: (next: PreviewUpdate) => void;
};

// Pointer samples are retained synchronously by the gesture handler. Only
// the transient preview is frame-limited, independently of the graph and
// previously committed strokes. Finishing a gesture cancels a queued paint.
function DrawingPreview({
  previewRef,
  viewport,
}: {
  previewRef: Ref<DrawingPreviewHandle>;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const latest = useRef<PreviewUpdate>(null);
  const frame = useRef<number | null>(null);
  useImperativeHandle(
    previewRef,
    () => ({
      update(next) {
        latest.current = next;
        if (!next) {
          if (frame.current !== null) cancelAnimationFrame(frame.current);
          frame.current = null;
          viewport.current?.style.removeProperty("--drawing-translation");
          setPreview(null);
        } else if (frame.current === null) {
          frame.current = requestAnimationFrame(() => {
            frame.current = null;
            const current = latest.current;
            if (current && "offset" in current) {
              // One transform moves the selected strokes without rebuilding
              // their point arrays or paths for every pointer event.
              viewport.current?.style.setProperty(
                "--drawing-translation",
                `translate(${current.offset.x}px, ${current.offset.y}px)`,
              );
            } else {
              setPreview(current);
            }
          });
        }
      },
    }),
    [viewport],
  );
  useLayoutEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    [],
  );

  if (!preview) return null;
  if ("stroke" in preview)
    return <DrawingStrokeView stroke={preview.stroke} active />;
  const rect = normalizeDrawingRect(preview.start, preview.end);
  return (
    <div
      className="canvas-drawing-selection-box"
      style={{
        left: rect.minX,
        top: rect.minY,
        width: Math.max(1, rect.maxX - rect.minX),
        height: Math.max(1, rect.maxY - rect.minY),
      }}
    />
  );
}

export const DrawingLayer = memo(function DrawingLayer({
  drawings,
  previewRef,
  selectedIds,
}: {
  drawings: readonly CanvasDrawingStroke[];
  previewRef: Ref<DrawingPreviewHandle>;
  selectedIds: ReadonlySet<string>;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  return (
    <ViewportPortal>
      <div ref={viewport} className="canvas-drawing-viewport" aria-hidden="true">
        {drawings.map((stroke) => (
          <DrawingStrokeView
            key={stroke.id}
            stroke={stroke}
            selected={selectedIds.has(stroke.id)}
          />
        ))}
        <DrawingPreview previewRef={previewRef} viewport={viewport} />
      </div>
    </ViewportPortal>
  );
});
