import { describe, expect, it } from "vitest";
import type { NodeRunRecord, WorkflowRunRecord } from "./types.js";
import { queryTaskHistoryPage } from "./task-history.js";

const at = "2026-10-27T12:00:00.000Z";
const run = (id: string, patch: Partial<WorkflowRunRecord> = {}): WorkflowRunRecord => ({ id, canvasId: "canvas", clientRequestId: `request-${id}`, scope: "node", status: "succeeded", revisionGraph: { nodes: [] }, createdAt: at, updatedAt: at, ...patch });
const node = (id: string, patch: Partial<NodeRunRecord> = {}): NodeRunRecord => ({ id: `node-${id}`, workflowRunId: id, nodeId: "image", status: "succeeded", attempt: 1, inputJson: { model: "image-model" }, outputAssetIds: [], createdAt: at, updatedAt: at, ...patch });

describe("task history pages", () => {
  it("uses a stable tie-break cursor and ignores newly inserted newer rows while paging", () => {
    const rows = [run("a"), run("b"), run("c")];
    const first = queryTaskHistoryPage(rows, [], { canvasId: "canvas", limit: 2 });
    expect(first.items.map(item => item.run.id)).toEqual(["c", "b"]);
    const second = queryTaskHistoryPage([run("z", { createdAt: "2026-10-28T00:00:00Z" }), ...rows], [], { canvasId: "canvas", cursor: first.nextCursor!, limit: 2 });
    expect(second.items.map(item => item.run.id)).toEqual(["a"]); expect(second.nextCursor).toBeNull();
    expect(() => queryTaskHistoryPage(rows, [], { canvasId: "other", cursor: first.nextCursor! })).toThrow("分页已失效");
  });
  it("searches all saved model/error identities before paging and excludes other canvases", () => {
    const rows = [run("a"), run("b", { status: "failed" }), run("c", { canvasId: "other" })];
    const nodes = [node("a"), node("b", { status: "failed", inputJson: { model: "exact-long-model" }, errorJson: { message: "storage full" } }), node("c")];
    const page = queryTaskHistoryPage(rows, nodes, { canvasId: "canvas", query: "EXACT-LONG", limit: 1 });
    expect(page.items.map(item => item.run.id)).toEqual(["b"]);
    expect(page.counts).toEqual({ all: 2, active: 0, attention: 1, succeeded: 1 });
    expect(queryTaskHistoryPage(rows, nodes, { canvasId: "canvas", query: "storage full" }).total).toBe(1);
  });
  it("clones only the page, preserves original request identity and does not mutate stored records", () => {
    const cloned: string[] = [];
    const rows = Array.from({ length: 1000 }, (_, index) => {
      const item = run(String(index).padStart(4, "0"));
      Object.defineProperty(item, "revisionGraph", { enumerable: true, get: () => { cloned.push(item.id); return { nodes: [] }; } }); return item;
    });
    const originalNode = node("0999", { providerTaskId: "original-provider-task", inputJson: { model: "exact", parameters: { quality: "max" } } });
    const page = queryTaskHistoryPage(rows, [originalNode], { canvasId: "canvas", limit: 2 });
    expect(cloned).toEqual(["0999", "0998"]);
    expect(page.items[0].run.clientRequestId).toBe("request-0999");
    expect(page.items[0].nodes[0].providerTaskId).toBe("original-provider-task");
    page.items[0].nodes[0].inputJson.model = "changed"; expect(originalNode.inputJson.model).toBe("exact");
  });
  it("targeted polling returns terminal updates and only canvas-owned requested IDs", () => {
    const page = queryTaskHistoryPage([run("done"), run("live", { status: "running" }), run("foreign", { canvasId: "other" })], [], { canvasId: "canvas", runIds: ["done", "foreign"] });
    expect(page.items.map(item => item.run.id)).toEqual(["done"]); expect(page.activeRunIds).toEqual(["live"]);
    expect(() => queryTaskHistoryPage([], [], { canvasId: "canvas", limit: 101 })).toThrow();
  });
});
