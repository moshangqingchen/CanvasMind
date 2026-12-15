import { afterEach, describe, expect, it, vi } from "vitest";
import { useCanvasStore } from "../../../components/canvas-store";
import type { CanvasDocument, CanvasNode } from "../../../components/types";
import { LatestTaskQueue } from "../../../lib/latest-task-queue";
import { persistCanvasSaveRequest } from "../../../lib/client-api-canvas";
import { dispatchEdit } from "./edit-adapter";
import { emptyHistory, recordHistory } from "./history";
import type { EditSession } from "./transactions";

afterEach(() => vi.unstubAllGlobals());
describe("existing store and save queue adapter", () => {
  it("persists cancel after an already saved draft through the same queue and rejects old-epoch completion", async () => {
    const node: CanvasNode = { id: "source", type: "workflow", position: { x: 0, y: 0 }, data: { nodeType: "image-generation", label: "source", parameters: { n: 1 } } };
    useCanvasStore.setState({ nodes: [node], edges: [], drawings: [] });
    const read = (): CanvasDocument => ({ schemaVersion: 1, nodes: useCanvasStore.getState().nodes, edges: useCanvasStore.getState().edges });
    const writes: CanvasDocument[] = [];
    let revision = 1, concurrent = 0, maxConcurrent = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
      maxConcurrent = Math.max(maxConcurrent, ++concurrent);
      const body = JSON.parse(init.body); writes.push(body.graph);
      expect(body.expectedRevision).toBe(revision);
      await Promise.resolve(); concurrent -= 1;
      return Response.json({ id: "canvas", title: "test", graph: body.graph, revision: ++revision });
    }));
    const queue = new LatestTaskQueue(async (graph: CanvasDocument) => persistCanvasSaveRequest({ canvasId: "canvas", graph, title: "test", expectedRevision: revision }));
    const saves: Promise<unknown>[] = [];
    let history = emptyHistory(), session: EditSession | null = null;
    const effects = {
      write: (graph: CanvasDocument) => useCanvasStore.setState({ nodes: graph.nodes, edges: graph.edges }),
      persist: (graph: CanvasDocument) => { saves.push(queue.enqueue(graph)); },
      record: (entry: Parameters<typeof recordHistory>[1]) => { history = recordHistory(history, entry, 1); },
    };
    const id = { canvasId: "canvas", epoch: 2, transactionId: "edit" };
    session = dispatchEdit(session, { ...id, type: "begin", operation: "EditNodeConfiguration", nodeIds: ["source"] }, read(), effects);
    session = dispatchEdit(session, { ...id, type: "update", next: { ...read(), nodes: [{ ...node, data: { ...node.data, parameters: { n: 3 } } }] } }, read(), effects);
    await Promise.all(saves);
    session = dispatchEdit(session, { ...id, epoch: 1, type: "commit" }, read(), effects);
    expect(session).not.toBeNull(); expect(history.past).toHaveLength(0);
    session = dispatchEdit(session, { ...id, type: "cancel" }, read(), effects);
    await Promise.all(saves);
    expect(writes.map(graph => graph.nodes[0]!.data.parameters!.n)).toEqual([3, 1]);
    expect(read().nodes[0]!.data.parameters!.n).toBe(1);
    expect(history.past).toHaveLength(0); expect(session).toBeNull(); expect(maxConcurrent).toBe(1);
  });
});
