"use client";

import type { ReactNode } from "react";
import "../../../ui/canvas-theme.css";
import "./canvas-shell.css";

/** Layout only: resizing the viewport never changes its saved transform. */
export function CanvasShellFrame({ children, hasDock, dockCollapsed, minimap, motion, leaving }: {
  children: ReactNode; hasDock: boolean; dockCollapsed: boolean; minimap: boolean; motion: boolean; leaving: boolean;
}) {
  return <div data-minimap={minimap} data-dock={hasDock ? dockCollapsed ? "collapsed" : "open" : "closed"}
    className={`shell canvas-editor canvas-design canvas-shell-layout ${motion ? "" : "motion-disabled"} ${leaving ? "is-leaving" : ""}`}>
    {children}
  </div>;
}
