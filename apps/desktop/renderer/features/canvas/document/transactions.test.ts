import { describe, expect, it } from "vitest";
import type { CanvasDocument, CanvasNode } from "../../../components/types";
import { applyFieldPatch, reduceEdit, type EditSession } from "./transactions";
import { emptyHistory, recordHistory, sanitizeHistory, stepHistory } from "./history";

const identity = { canvasId: "canvas", epoch: 1, transactionId: "edit-1" };
const node = (id = "a", x = 20): CanvasNode => ({ id, type: "workflow", position: { x, y: 80 },
  data: { nodeType: "image-generation", label: id, parameters: { n: 1, quality: "high" } } });
const graph = (...nodes: CanvasNode[]): CanvasDocument => ({ schemaVersion: 1, nodes, edges: [], viewport: { x: 0, y: 0, zoom: 1 } });
function begin(document: CanvasDocument, operation: "EditNodeConfiguration" | "MoveNodes" = "EditNodeConfiguration") {
  return reduceEdit(null, { ...identity, type: "begin", operation, nodeIds: document.nodes.map(node => node.id) }, document).session!;
}
function update(session: EditSession, before: CanvasDocument, after: CanvasDocument) {
  return reduceEdit(session, { ...identity, type: "update", next: after }, before).session!;
}
const commit = (session: EditSession, document: CanvasDocument) => reduceEdit(session, { ...identity, type: "commit" }, document);

describe("field transactions and the mixed timeline", () => {
  it("records a continuous edit once, preserving unrelated parameter fields and runtime facts", () => {
    const a = graph(node());
    const b = graph({ ...a.nodes[0]!, data: { ...a.nodes[0]!.data, parameters: { n: 2, quality: "high" } } });
    const c = graph({ ...b.nodes[0]!, data: { ...b.nodes[0]!.data, parameters: { n: 4, quality: "high" } } });
    const entry = commit(update(update(begin(a), a, b), b, c), c).entry!;
    expect(entry.fields).toHaveLength(1);
    const latest = graph({ ...c.nodes[0]!, data: { ...c.nodes[0]!.data, parameters: { n: 4, quality: "low", discovered: true }, lastOutputAssetIds: ["result"] } });
    const undone = applyFieldPatch(latest, entry, "before");
    expect(undone.nodes[0]!.data.parameters).toEqual({ n: 1, quality: "low", discovered: true });
    expect(undone.nodes[0]!.data.lastOutputAssetIds).toEqual(["result"]);
  });
  it("retains field absence and composes child changes into a new parameters object", () => {
    const original = node(); delete original.data.parameters;
    const a = graph(original), b = graph(node()), c = graph({ ...node(), data: { ...node().data, parameters: { n: 5 } } });
    const entry = commit(update(update(begin(a), a, b), b, c), c).entry!;
    expect(Object.hasOwn(applyFieldPatch(c, entry, "before").nodes[0]!.data, "parameters")).toBe(false);
    expect(applyFieldPatch(a, entry, "after").nodes[0]!.data.parameters).toEqual({ n: 5 });
  });
  it("does not discard parameters discovered later when undoing an originally absent container", () => {
    const original = node(); delete original.data.parameters;
    const a = graph(original), b = graph({ ...original, data: { ...original.data, parameters: { n: 2 } } });
    const entry = commit(update(begin(a), a, b), b).entry!;
    const latest = graph({ ...b.nodes[0]!, data: { ...b.nodes[0]!.data, parameters: { n: 2, discovered: "keep" } } });
    expect(applyFieldPatch(latest, entry, "before").nodes[0]!.data.parameters).toEqual({ discovered: "keep" });
  });
  it("returning to the initial parameter value commits nothing and preserves redo", () => {
    const a = graph(node()), b = graph({ ...node(), data: { ...node().data, parameters: { n: 3, quality: "high" } } });
    const reduced = commit(update(update(begin(a), a, b), b, a), a);
    const history = { ...emptyHistory(), future: [{ kind: "legacy" as const, snapshot: b }] };
    expect(reduced.entry).toBeUndefined();
    expect(history.future).toHaveLength(1);
  });
  it("ignores stale epoch and request events", () => {
    const a = graph(node()), session = begin(a);
    expect(reduceEdit(session, { ...identity, epoch: 0, type: "cancel" }, a).session).toBe(session);
    expect(reduceEdit(session, { ...identity, transactionId: "old", type: "commit" }, a).session).toBe(session);
  });
  it.each(["runtime", "metadata", "ack"] as const)("%s cannot commit a user transaction or clear redo", origin => {
    const a = graph(node()), session = begin(a);
    const result = reduceEdit(session, { ...identity, origin, type: "commit" }, a);
    expect(result.session).toBe(session); expect(result.entry).toBeUndefined();
  });
  it("keeps ports and removed edges in one command", () => {
    const a = graph(node(), node("other")); a.nodes[0]!.data.inputs = [{ id: "image", kind: "image", label: "image" }];
    a.edges = [{ id: "edge", source: "other", target: "a", targetHandle: "image" }];
    const b = structuredClone(a); b.nodes[0]!.data.inputs = []; b.edges = [];
    const entry = commit(update(begin(a), a, b), b).entry!;
    expect(applyFieldPatch(b, entry, "before")).toEqual(a);
  });
  it("moves multiple targets without restoring data, selection, new results or unrelated geometry", () => {
    const a = graph(node(), node("b", 100)), session = begin(a, "MoveNodes");
    const b = graph(...a.nodes.map(item => ({ ...item, selected: true, position: { x: item.position.x + 90, y: 120 },
      data: { ...item.data, lastOutputAssetIds: ["completed"] } })), node("result", 700));
    const entry = commit(session, b).entry!;
    const undone = applyFieldPatch(b, entry, "before");
    expect(undone.nodes.map(item => item.position)).toEqual([{ x: 20, y: 80 }, { x: 100, y: 80 }, { x: 700, y: 80 }]);
    expect(undone.nodes[0]!.data).toBe(b.nodes[0]!.data);
    expect(undone.nodes[0]!.selected).toBe(true);
    expect(undone.nodes[2]).toBe(b.nodes[2]);
  });
  it("ignores deleted/reparented targets and round-trip drags", () => {
    const a = graph(node()), session = begin(a, "MoveNodes");
    expect(commit(session, graph()).entry).toBeUndefined();
    expect(commit(session, graph({ ...node(), parentId: "group", position: { x: 0, y: 0 } })).entry).toBeUndefined();
    expect(commit(session, graph({ ...node(), selected: true, measured: { width: 400, height: 500 } })).entry).toBeUndefined();
    const moved = graph({ ...node(), position: { x: 50, y: 80 } });
    const entry = commit(session, moved).entry!;
    const reparented = graph({ ...moved.nodes[0]!, parentId: "group" });
    expect(applyFieldPatch(reparented, entry, "before")).toBe(reparented);
  });
  it("orders legacy structural edits, configuration edits and moves on one timeline", () => {
    const a = graph(node()), b = graph(node(), node("added"));
    const c = graph({ ...b.nodes[0]!, data: { ...b.nodes[0]!.data, parameters: { n: 7 } } }, b.nodes[1]!);
    const config = commit(update(begin(b), b, c), c).entry!;
    const history = recordHistory(recordHistory(emptyHistory(), { kind: "legacy", snapshot: a }, 1), config, 2);
    const undoConfig = stepHistory(history, c, "undo"); expect(undoConfig.document).toEqual(b);
    const undoStructural = stepHistory(undoConfig.history, undoConfig.document, "undo"); expect(undoStructural.document).toEqual(a);
    const redoStructural = stepHistory(undoStructural.history, undoStructural.document, "redo"); expect(redoStructural.document).toEqual(b);
    expect(stepHistory(redoStructural.history, redoStructural.document, "redo").document).toEqual(c);
  });
  it("sanitizes both sides of field entries after an original asset is physically deleted", () => {
    const a = graph(node()), b = graph({ ...node(), data: { ...node().data, parameters: { maskAssetId: "deleted" } } });
    const entry = commit(update(begin(a), a, b), b).entry!;
    const history = sanitizeHistory(recordHistory(emptyHistory(), entry, 1), value => value, new Set(["deleted"]));
    const restored = stepHistory(history, b, "undo");
    expect(restored.history.future[0]?.kind).toBe("patch");
    expect(history.past[0]?.kind === "patch" && history.past[0].fields.some(field => JSON.stringify(field).includes("deleted"))).toBe(false);
  });
});
