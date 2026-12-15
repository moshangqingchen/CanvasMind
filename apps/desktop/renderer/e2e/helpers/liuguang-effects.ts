import type { Page } from "@playwright/test";
import type { LiuguangEngine } from "../../features/canvas/effects/liuguang-engine";

/** Uses the real preference in the isolated browser; disables all canvas motion. */
export async function setCanvasMotion(page: Page, enabled: boolean) {
  await page.evaluate(enabled => {
    localStorage.setItem("super-canvas:gentle-motion", enabled ? "on" : "off");
    window.dispatchEvent(new Event("canvas-motion-preference"));
  }, enabled);
}

export function readLiuguangEffects(page: Page) {
  return page.getByTestId("canvas-liuguang-effects").evaluate(canvas =>
    (canvas as HTMLCanvasElement & { getLiuguangMetrics?: LiuguangEngine["metrics"] }).getLiuguangMetrics?.());
}
export function readLiuguangEdge(page: Page, id: string) {
  return page.getByTestId("canvas-liuguang-effects").evaluate((canvas, edgeId) =>
    (canvas as HTMLCanvasElement & { getLiuguangEdgeMetrics?: LiuguangEngine["edgeMetrics"] }).getLiuguangEdgeMetrics?.(edgeId), id);
}
