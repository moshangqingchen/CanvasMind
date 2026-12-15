"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { neuralLayout, type NeuralPoint } from "../lib/neural-motion";
import { neuralCssColor, type NeuralModule } from "../lib/neural-tokens";
import { umbrellaCurve } from "../lib/neural-workspace";
import styles from "./neural-workspace.module.css";

export type CurveAnchor = { move: (position: NeuralPoint) => void };

type CurveProps = {
  ref: Ref<CurveAnchor>;
  moduleId: NeuralModule;
  list: RefObject<HTMLDivElement | null>;
  satellites: RefObject<Map<NeuralModule, HTMLButtonElement>>;
  items: readonly { id: string }[];
  view: string;
  selected: string | null;
  motion: boolean;
};

// Rows stay in the DOM for keyboard navigation. Only their visible endpoints need
// an SVG path and moving light. The list is ordered vertically in both views.
export function WorkspaceCurves({ ref, moduleId, list, satellites, items, view, selected, motion }: CurveProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [visible, setVisible] = useState<string[]>([]);
  const ends = useRef(new Map<string, NeuralPoint>());
  const paths = useRef(new Map<string, SVGPathElement>());
  const anchor = useRef<NeuralPoint | null>(null);
  const offset = useRef(0);
  const draw = useCallback(() => {
    if (!anchor.current) return;
    const start = { x: anchor.current.x + offset.current, y: anchor.current.y };
    for (const [id, path] of paths.current) {
      const end = ends.current.get(id);
      if (end) path.setAttribute("d", umbrellaCurve(start, end));
    }
  }, []);
  useImperativeHandle(ref, () => ({
    move(position) {
      const previous = anchor.current;
      if (previous && Math.abs(position.x - previous.x) < .1 && Math.abs(position.y - previous.y) < .1) return;
      anchor.current = position;
      draw();
    },
  }), [draw]);

  // The list is a later sibling, so wait until React has attached both refs.
  useEffect(() => {
    const viewport = list.current, surface = svg.current;
    if (!viewport || !surface) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const bounds = surface.getBoundingClientRect();
      const clip = viewport.getBoundingClientRect();
      const label = satellites.current.get(moduleId)?.querySelector<HTMLElement>("[data-satellite-card]");
      offset.current = 70 + (label?.offsetWidth ?? 102);
      anchor.current ??= neuralLayout(bounds.width, bounds.height, moduleId).modules[moduleId];
      const rows = viewport.children;
      let low = 0, high = bounds.width && bounds.height ? rows.length : 0;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (rows[mid].getBoundingClientRect().bottom <= clip.top) low = mid + 1;
        else high = mid;
      }
      const next = new Map<string, NeuralPoint>();
      for (let i = low; bounds.width && i < rows.length; i++) {
        const row = rows[i] as HTMLElement;
        const rect = row.getBoundingClientRect();
        if (rect.top >= clip.bottom) break;
        const y = rect.top + rect.height / 2;
        if (row.dataset.curveId && y >= clip.top && y <= clip.bottom)
          next.set(row.dataset.curveId, { x: rect.left - bounds.left - 14, y: y - bounds.top });
      }
      const keys = Array.from(next.keys());
      const previous = Array.from(ends.current.keys());
      ends.current = next;
      if (keys.length !== previous.length || keys.some((key, i) => key !== previous[i])) setVisible(keys);
      else draw();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(surface);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    const highlight = (event: Event) => {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-curve-id]") : null;
      setHovered(row?.dataset.curveId ?? null);
    };
    const clear = () => setHovered(null);
    viewport.addEventListener("pointerover", highlight);
    viewport.addEventListener("focusin", highlight);
    viewport.addEventListener("pointerleave", clear);
    viewport.addEventListener("focusout", clear);
    viewport.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("pointerover", highlight);
      viewport.removeEventListener("focusin", highlight);
      viewport.removeEventListener("pointerleave", clear);
      viewport.removeEventListener("focusout", clear);
      viewport.removeEventListener("scroll", schedule);
      observer.disconnect();
    };
  }, [moduleId, list, satellites, items, view, selected, draw]);
  useLayoutEffect(draw, [visible, draw]);

  return <svg ref={svg} className={styles.umbrella} aria-hidden="true"
    style={{ "--module-color": neuralCssColor(moduleId) } as CSSProperties}>
    <defs>
      <linearGradient id="umbrella-light">
        <stop stopColor="var(--module-color)" stopOpacity=".14" />
        <stop offset="1" stopColor="var(--module-color)" stopOpacity=".8" />
      </linearGradient>
    </defs>
    {visible.map((id, i) => (
      <g key={id} data-active={selected === id || hovered === id}
        style={{ "--curve-delay": `${i * 12}ms` } as CSSProperties}>
        <path id={`curve-${moduleId}-${i}`} pathLength={1}
          ref={node => { if (node) paths.current.set(id, node); else paths.current.delete(id); }} />
        {motion && <circle r="2.4">
          <animateMotion dur={`${4 + (i % 4)}s`} repeatCount="indefinite"
            keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear">
            <mpath href={`#curve-${moduleId}-${i}`} />
          </animateMotion>
        </circle>}
      </g>
    ))}
  </svg>;
}
