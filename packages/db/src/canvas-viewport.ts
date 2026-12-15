import { readFileSync } from "node:fs";
import type { CanvasRecord, CanvasViewportUpdate } from "./types.js";

export function validViewport(value: unknown): value is CanvasViewportUpdate["viewport"] {
  if (!value || typeof value !== "object") return false;
  const { x, y, zoom } = value as CanvasViewportUpdate["viewport"];
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(zoom) && zoom > 0 && zoom <= 8;
}

/** A stale view must never apply to a later edit, a restored backup or a reused ID. */
export function restoreCanvasViewports(path: string, canvases: CanvasRecord[]): void {
  let views: unknown;
  try {
    views = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // An optional navigation file must not prevent opening the content database.
    return;
  }
  if (!Array.isArray(views)) return;
  const owners = new Map(canvases.map(canvas => [canvas.id, canvas]));
  for (const entry of views) {
    if (!entry || typeof entry.id !== "string") continue;
    const owner = owners.get(entry.id);
    if (!owner || owner.creativeThread || owner.revision !== entry.revision ||
        owner.createdAt !== entry.createdAt || owner.updatedAt !== entry.updatedAt || !validViewport(entry.viewport)) continue;
    const { x, y, zoom } = entry.viewport;
    owner.graph = { ...owner.graph, viewport: { x, y, zoom } };
  }
}
