"use client";

import React, { memo, useId, useMemo, type CSSProperties } from "react";
import { BaseEdge, getBezierPath, type EdgeProps } from "@xyflow/react";
import type { StudioEdgeState } from "../lib/canvas-edge-presentation";
import { useLiuguangEdge } from "../features/canvas/effects/liuguang-provider";

// Local geometry survives group translations and is shared by fallback SVG and canvas.
export const StudioEdge = memo(function StudioEdge(props: EdgeProps) {
  const targetX = Math.round((props.targetX - props.sourceX) * 1000) / 1000;
  const targetY = Math.round((props.targetY - props.sourceY) * 1000) / 1000;
  const geometry = useMemo(() => ({ sourceX: 0, sourceY: 0, targetX, targetY,
    sourcePosition: props.sourcePosition, targetPosition: props.targetPosition, curvature: .3 }),
    [targetX, targetY, props.sourcePosition, props.targetPosition]);
  const [path] = useMemo(() => getBezierPath(geometry), [geometry]);
  const state = props.data?.studio as StudioEdgeState | undefined;
  const registration = useMemo(() => ({ id: props.id, source: props.source, target: props.target,
    x: props.sourceX, y: props.sourceY, path, selected: Boolean(props.selected), state }),
    [props.id, props.source, props.target, props.sourceX, props.sourceY, path, props.selected, state]);
  useLiuguangEdge(registration);
  return (
    <g transform={`translate(${props.sourceX} ${props.sourceY})`}>
      <StudioEdgeContent {...props} sourceX={0} sourceY={0} targetX={targetX} targetY={targetY} path={path} />
    </g>
  );
});

/** Static no-canvas fallback plus xyflow's unchanged interaction path. */
const StudioEdgeContent = memo(function StudioEdgeContent({
  id, path, targetX, targetY,
  selected, data, style, markerStart, markerEnd,
}: EdgeProps & { path: string }) {
  const gradientId = `edge-focus-${useId().replace(/:/gu, "")}`;
  const state = data?.studio as StudioEdgeState | undefined;
  const focused = Boolean(selected || state?.related);
  const flowing = Boolean(selected || state?.related || state?.transferring) && !state?.preview && !state?.failed;
  const kind = state?.kind ?? "text";
  const targetKind = state?.targetKind ?? kind;
  // User-space coordinates remain defined for horizontal and vertical paths,
  // and preserve source-to-target color order when the connection bends back.
  const paint = focused && !state?.failed ? `url(#${gradientId})` : "var(--edge-idle, #62656d)";
  return (
    <g className={`studio-edge ${focused ? "is-focused" : ""} ${selected ? "is-selected" : ""} ${state?.running ? "is-running" : ""} ${flowing ? "is-flowing" : ""} ${state?.failed ? "is-error" : ""} ${state?.preview ? "is-preview" : ""}`}
      data-port-kind={kind} data-target-port-kind={targetKind} style={{ "--edge-paint": paint } as CSSProperties}>
      {focused && !state?.failed && <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={targetX} y2={targetY}>
          <stop stopColor="var(--edge-focus-start, #1684dd)" />
          <stop offset="1" stopColor="var(--edge-focus-end, #55dff3)" />
        </linearGradient>
      </defs>}
      <BaseEdge id={id} path={path} interactionWidth={24} markerStart={markerStart} markerEnd={markerEnd}
        style={{ ...style, stroke: "var(--liuguang-edge-paint, var(--edge-paint))" }} />
    </g>
  );
});
