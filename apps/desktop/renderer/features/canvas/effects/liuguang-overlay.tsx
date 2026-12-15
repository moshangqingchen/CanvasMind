"use client";
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useStore, useStoreApi } from "@xyflow/react";
import { useLiuguangStore } from "./liuguang-provider";
import { createLiuguangEngine, type LiuguangEngine } from "./liuguang-engine";
import "./liuguang.css";

type TelemetryCanvas = HTMLCanvasElement & {
  getLiuguangMetrics?: LiuguangEngine["metrics"];
  resetLiuguangMetrics?: LiuguangEngine["resetMetrics"];
  getLiuguangEdgeMetrics?: LiuguangEngine["edgeMetrics"];
};
export const LiuguangOverlay = memo(function LiuguangOverlay({ motion, ready, connectionsVisible, interactive }: {
  motion: boolean; ready: boolean; connectionsVisible: boolean; interactive: boolean;
}) {
  const store = useLiuguangStore(), flow = useStoreApi();
  const root = useStore(state => state.domNode);
  const target = useMemo(() => root?.querySelector<HTMLElement>(".react-flow__renderer") ?? null, [root]);
  const ref = useRef<TelemetryCanvas>(null);
  const engineRef = useRef<LiuguangEngine | null>(null);
  const optionsRef = useRef({ motion, visible: connectionsVisible, interactive });
  useLayoutEffect(() => {
    optionsRef.current = { motion, visible: connectionsVisible, interactive };
    engineRef.current?.options({ ...optionsRef.current, nodeCount: flow.getState().nodes.length });
  }, [motion, connectionsVisible, interactive, flow]);
  useEffect(() => {
    const canvas = ref.current;
    if (!root || !canvas || !store || !ready) return;
    const engine = createLiuguangEngine(canvas, root, store, { ...optionsRef.current, nodeCount: flow.getState().nodes.length });
    if (!engine) return;
    engineRef.current = engine;
    canvas.getLiuguangMetrics = engine.metrics; canvas.resetLiuguangMetrics = engine.resetMetrics;
    canvas.getLiuguangEdgeMetrics = engine.edgeMetrics;
    let transform = flow.getState().transform, graph = flow.getState().edges;
    let edgeIds = new Set(graph.map(edge => edge.id)), nodeCount = flow.getState().nodes.length;
    engine.viewport(transform);
    const unsubscribe = flow.subscribe(state => {
      if (state.transform !== transform) { transform = state.transform; engine.viewport(transform); }
      if (state.edges !== graph) {
        graph = state.edges; const next = new Set(graph.map(edge => edge.id));
        for (const id of next) if (!edgeIds.has(id)) store.connect(id);
        edgeIds = next;
      }
      if (state.nodes.length !== nodeCount) { nodeCount = state.nodes.length; engine.options({ ...optionsRef.current, nodeCount }); }
    });
    let pressed = false, wheeling = false, wheelTimer = 0;
    const down = () => { pressed = true; engine.gesture(true); };
    const up = () => { pressed = false; engine.gesture(wheeling); };
    const wheel = () => {
      wheeling = true; engine.gesture(true); window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => { wheeling = false; engine.gesture(pressed); }, 160);
    };
    const reset = () => { pressed = false; wheeling = false; window.clearTimeout(wheelTimer); engine.gesture(false); };
    const blur = () => { reset(); engine.activity(false, document.hidden); };
    const focus = () => engine.activity(true, document.hidden);
    const visibility = () => { if (document.hidden) reset(); engine.activity(document.hasFocus(), document.hidden); };
    root.addEventListener("pointerdown", down, true); root.addEventListener("wheel", wheel, { passive: true, capture: true });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", reset);
    window.addEventListener("blur", blur); window.addEventListener("focus", focus); document.addEventListener("visibilitychange", visibility);
    const theme = new MutationObserver(() => engine.theme());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    return () => {
      unsubscribe(); theme.disconnect(); window.clearTimeout(wheelTimer); engine.destroy(); engineRef.current = null;
      delete canvas.getLiuguangMetrics; delete canvas.resetLiuguangMetrics;
      delete canvas.getLiuguangEdgeMetrics;
      root.removeEventListener("pointerdown", down, true); root.removeEventListener("wheel", wheel, true);
      window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", reset);
      window.removeEventListener("blur", blur); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", visibility);
    };
  }, [root, store, flow, ready]);
  return target ? createPortal(<canvas ref={ref} className="liuguang-overlay" data-testid="canvas-liuguang-effects" aria-hidden="true" />, target) : null;
});
