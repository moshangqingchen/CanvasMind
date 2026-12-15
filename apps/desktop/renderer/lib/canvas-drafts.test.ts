import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireCanvasDraftLease, canvasDraftRecovery, canvasDraftSessionId, draftAfterAcknowledgement, draftAfterRejection, type CanvasDraft } from "./canvas-drafts";

const graph = { schemaVersion: 1, nodes: [], edges: [] };
const draft: CanvasDraft = { canvasId: "a", title: "草稿", graph, baseRevision: 4, version: 2 };

describe("canvas draft recovery", () => {
  it("retains actual local edits, their own viewport, and conflict ownership after a navigation patch", () => {
    const view = { x: 8, y: 4, zoom: .5 };
    const local = { ...draft, graph: { ...graph, drawings: [{ id: "d", color: "#ffffff", width: 2, points: [{ x: 5, y: 8 }] }], viewport: view } };
    const server = { title: draft.title, graph: { ...graph, viewport: { x: 44, y: 4, zoom: .25 } }, revision: draft.baseRevision };
    expect(canvasDraftRecovery(local, server)).toBe("recover");
    expect(local.graph.viewport).toEqual(view);
    expect(canvasDraftRecovery(local, { ...server, revision: server.revision + 1 })).toBe("conflict");
    expect(canvasDraftRecovery({ ...local, recoveryConflict: true }, server)).toBe("conflict");
  });
  it("does not revive an acknowledged edit after navigating the saved graph", () => {
    expect(canvasDraftRecovery({ ...draft, graph: { ...graph, viewport: { x: 12, y: 53, zoom: 1 } } },
      { title: draft.title, graph: { ...graph, viewport: { x: 0, y: 0, zoom: .7 } }, revision: 6 })).toBe("already-saved");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("gives a duplicated tab its own draft identity while the original session is editing", async () => {
    const held = new Set<string>();
    vi.stubGlobal("navigator", { locks: { request: async (name: string, _options: unknown, callback: (lock: object | null) => Promise<void>) => {
      if (held.has(name)) return callback(null);
      held.add(name);
      try { await callback({ name }); } finally { held.delete(name); }
    } } });
    const before = canvasDraftSessionId();
    const releaseFirst = await acquireCanvasDraftLease("same-canvas");
    const releaseSecond = await acquireCanvasDraftLease("same-canvas");
    expect(canvasDraftSessionId()).not.toBe(before);
    expect(held.size).toBe(2);
    releaseFirst(); releaseSecond();
    await vi.waitFor(() => expect(held.size).toBe(0));
  });

  it("keeps normal editing available when Web Locks are not supported", async () => {
    vi.stubGlobal("navigator", {});
    const release = await acquireCanvasDraftLease("unsupported-browser");
    expect(() => release()).not.toThrow();
  });

  it("does not prevent canvas initialization when browser policy rejects Web Locks", async () => {
    vi.stubGlobal("navigator", { locks: { request: () => Promise.reject(new DOMException("disabled", "SecurityError")) } });
    expect(await acquireCanvasDraftLease("policy-denied")).toBeTypeOf("function");
    vi.stubGlobal("navigator", { get locks() { throw new DOMException("disabled", "SecurityError"); } });
    expect(await acquireCanvasDraftLease("policy-denied-getter")).toBeTypeOf("function");
  });

  it("does not silently choose among conflicting abandoned drafts at the same revision", () => {
    expect(canvasDraftRecovery({ ...draft, recoveryConflict: true }, { title: draft.title, graph, revision: 4 })).toBe("conflict");
  });
  it("discards only the rejected snapshot, retaining older fallback and newer local edits", () => {
    expect(draftAfterRejection(draft, 2)).toBeUndefined();
    expect(draftAfterRejection(draft, 3)).toBe(draft);
    expect(draftAfterRejection(draft, 1)).toBe(draft);
    expect(draft.baseRevision).toBe(4);
  });
  it("recovers an unsaved draft only against the same server revision", () => {
    expect(canvasDraftRecovery(draft, { title: "原稿", graph, revision: 4 })).toBe("recover");
    expect(canvasDraftRecovery(draft, { title: "原稿", graph, revision: 5 })).toBe("conflict");
  });
  it("recognizes a successful save whose response was lost", () => {
    expect(canvasDraftRecovery(draft, { title: draft.title, graph, revision: 5 })).toBe("already-saved");
  });
  it("ignores object key order changed by server validation, including nested objects", () => {
    const local = { schemaVersion: 1, nodes: [], edges: [], viewport: { x: 1, y: 2, zoom: 0.85 } };
    const server = { viewport: { zoom: 0.85, y: 2, x: 1 }, edges: [], nodes: [], schemaVersion: 1 };
    expect(canvasDraftRecovery({ ...draft, graph: local }, { title: draft.title, graph: server, revision: 5 })).toBe("already-saved");
  });
  it("preserves array order when comparing graph values", () => {
    const drawing = { id: "stroke", color: "#ffffff", width: 2, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] };
    const local = { ...graph, drawings: [drawing] };
    const server = { ...graph, drawings: [{ ...drawing, points: [...drawing.points].reverse() }] };
    expect(canvasDraftRecovery({ ...draft, graph: local }, { title: draft.title, graph: server, revision: 5 })).toBe("conflict");
  });
  it("treats omitted optional object fields as their JSON representation", () => {
    expect(canvasDraftRecovery({ ...draft, graph: { ...graph, viewport: undefined } }, { title: draft.title, graph, revision: 5 })).toBe("already-saved");
  });
  it("preserves edits made during an in-flight save and advances their base revision", () => {
    expect(draftAfterAcknowledgement(draft, 1, 5)).toEqual({ ...draft, baseRevision: 5 });
    expect(draftAfterAcknowledgement(draft, 2, 5)).toBeUndefined();
    expect(draft.baseRevision).toBe(4);
  });
});
