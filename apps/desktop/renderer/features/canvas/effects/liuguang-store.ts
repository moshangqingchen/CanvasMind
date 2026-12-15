import type { StudioEdgeState } from "../../../lib/canvas-edge-presentation";

export interface LiuguangEdge {
  id: string; source: string; target: string; x: number; y: number; path: string;
  selected: boolean; state?: StudioEdgeState;
}
export interface LiuguangNode {
  id: string; status: string; resultKey?: string; element: HTMLElement | null;
}
export type LiuguangEvent = { kind: "success" | "reveal" | "failure" | "connect"; id: string; at: number; resultKey?: string; element?: HTMLElement | null };
const pending = new Set(["running", "queued", "awaiting_result"]);

/** Canvas-scoped presentation registry. Never writes graph, history or run facts. */
export function createLiuguangStore() {
  const edges = new Map<string, LiuguangEdge>(), nodes = new Map<string, LiuguangNode>();
  const awaitingResult = new Set<string>();
  const listeners = new Set<() => void>(), events: LiuguangEvent[] = [];
  const changed = () => { for (const notify of listeners) notify(); };
  const emit = (event: LiuguangEvent) => { if (events.length === 64) events.shift(); events.push(event); changed(); };
  return {
    edges, nodes,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    edge(value: LiuguangEdge) { edges.set(value.id, value); changed(); },
    removeEdge(id: string) { edges.delete(id); changed(); },
    node(value: LiuguangNode) {
      const previous = nodes.get(value.id); nodes.set(value.id, value);
      if (previous && (previous.status !== value.status || previous.resultKey !== value.resultKey || previous.element !== value.element)) changed();
      if (pending.has(value.status)) awaitingResult.add(value.id);
      // Initial hydration/culling remount and repeated success snapshots are quiet.
      if (previous && value.status === "succeeded" && pending.has(previous.status)) {
        emit({ kind: "success", id: value.id, at: performance.now(), resultKey: value.resultKey, element: value.element });
        if (value.resultKey) awaitingResult.delete(value.id);
      } else if (previous && value.status === "succeeded" && value.resultKey && !previous.resultKey && awaitingResult.has(value.id)) {
        // A success ACK can precede the archived asset/preview. Reveal once when it arrives.
        awaitingResult.delete(value.id);
        emit({ kind: "reveal", id: value.id, at: performance.now(), resultKey: value.resultKey, element: value.element });
      } else if (previous && value.status === "failed" && previous.status !== "failed") {
        awaitingResult.delete(value.id);
        emit({ kind: "failure", id: value.id, at: performance.now(), element: value.element });
      }
    },
    removeNode(id: string) { nodes.delete(id); awaitingResult.delete(id); changed(); },
    connect(id: string) { emit({ kind: "connect", id, at: performance.now() }); },
    takeEvents() { return events.splice(0); },
  };
}
export type LiuguangStore = ReturnType<typeof createLiuguangStore>;
