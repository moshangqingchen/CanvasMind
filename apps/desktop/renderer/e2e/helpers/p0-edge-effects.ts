import type { Page } from "@playwright/test";
import type { LiuguangEngine } from "../../features/canvas/effects/liuguang-engine";

/** Scalar census only: no DOM, Animation, effect or JSHandle escapes evaluation. */
export async function sampleEdgeEffects(page: Page) {
  return page.evaluate(() => {
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>("canvas.liuguang-overlay")];
    const metrics = canvases.map(canvas => (canvas as HTMLCanvasElement & {
      getLiuguangMetrics?: LiuguangEngine["metrics"];
    }).getLiuguangMetrics?.() ?? null);
    const animations = { count: 0, running: 0, paused: 0, finished: 0, idle: 0, pending: 0 };
    for (const animation of document.getAnimations()) {
      animations.count++;
      if (animation.playState === "running") animations.running++;
      else if (animation.playState === "paused") animations.paused++;
      else if (animation.playState === "finished") animations.finished++;
      else if (animation.playState === "idle") animations.idle++;
      if (animation.pending) animations.pending++;
    }
    return { policy: "shared-canvas-readonly; no-visual-intervention", feedbackFamily: canvases.length ? "liuguang" : "none",
      layers: canvases.length, metrics, normalPaths: document.querySelectorAll(".studio-edge .react-flow__edge-path").length,
      animations };
  });
}
