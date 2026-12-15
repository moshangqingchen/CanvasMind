import { describe, expect, it } from "vitest";
import type { CanvasNode, RunSnapshot } from "../components/types";
import { collectIslandTasks, islandCanvasBounds, islandElapsed, islandProblemSummary, islandTaskTransition, islandKnownProgress, islandCompletedDuration, islandCostText, type IslandTask } from "./dynamic-island";
import { MISSING_OUTPUT_SLOT_CODE } from "./result-recovery";
import { canvasUsableArea } from "./canvas-usable-area";

function node(id: string, data: Partial<CanvasNode["data"]> = {}): CanvasNode {
  return { id, type: "workflow", position: { x: 0, y: 0 }, data: { label: id, ...data } };
}
const since = "2026-10-15T12:00:00.000Z";
const task = (status: string, id = "one"): IslandTask => ({ id, nodeId: id, title: id, status, startedAt: since });

describe("dynamic island task presentation", () => {
  it("keeps genuine failure, unknown attention and completed-result recovery counts distinct", () => {
    expect(islandProblemSummary([task("failed"), task("needs_attention", "two"), task("awaiting_result", "three")]))
      .toBe("1 个任务失败、1 个任务待处理、1 个结果待取回 · 查看");
    expect(islandProblemSummary([task("needs_attention")])).toBe("1 个任务待处理 · 查看");
    expect(islandProblemSummary([task("awaiting_result")])).toBe("1 个结果待取回 · 查看");
    expect(islandProblemSummary([task("succeeded")])).toBeUndefined();
  });

  it("presents completed provider results as awaiting recovery, then completed without changing saved evidence", () => {
    const output = node("output", { generatedResult: true, generatedFromNodeId: "source", generatedFromRunId: "run-a",
      generatedStatus: "needs_attention", generatedRecoveryAction: "resume_archive", generatedError: { code: "artifact_archive_failed", message: "read ECONNRESET" },
      generatedDetails: { taskEvidence: { taskId: "provider-task", status: "succeeded" } } });
    const before = collectIslandTasks([output], new Map(), new Map(), new Map());
    const after = collectIslandTasks([{ ...output, data: { ...output.data, assetId: "original-output" } }], new Map(), new Map(), new Map());
    expect(before[0]?.status).toBe("awaiting_result");
    expect(after[0]?.status).toBe("succeeded");
    expect(output.data.generatedStatus).toBe("needs_attention");
    expect(islandTaskTransition(before, after).completed).toBe(true);
  });

  it("preserves a missing output sibling as a real failure even if the provider task succeeded", () => {
    const base = { generatedResult: true, generatedFromNodeId: "source", generatedFromRunId: "run-a", generatedDetails: { taskEvidence: { taskId: "provider-task", status: "succeeded" } } } as const;
    const snapshot: RunSnapshot = { run: { id: "run-a", status: "succeeded", canvasId: "canvas", scope: "node", createdAt: since },
      nodes: [{ id: "run-node", nodeId: "source", status: "succeeded", outputAssetIds: ["first-output"], errorJson: null, taskEvidence: { taskId: "provider-task", status: "succeeded" } }] };
    const tasks = collectIslandTasks([node("first", { ...base, generatedStatus: "succeeded", assetId: "first-output", generatedOutputIndex: 0 }),
      node("missing", { ...base, generatedStatus: "failed", generatedOutputIndex: 1, generatedError: { code: MISSING_OUTPUT_SLOT_CODE, message: "供应商未返回该结果" } })],
    new Map(), new Map(), new Map([["run-a", snapshot]]));
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ nodeId: "missing", status: "failed" });
  });
  it("keeps the same fit area when transient task feedback expands and ignores hidden islands", () => {
    const canvas = { left: 0, right: 1366, top: 0, bottom: 768 };
    const collapsed = { left: 558, right: 808, top: 12, bottom: 56 };
    const expanded = { left: 503, right: 863, top: 12, bottom: 240 };
    expect(canvasUsableArea(canvas, [islandCanvasBounds(expanded)])).toEqual(canvasUsableArea(canvas, [islandCanvasBounds(collapsed)]));
    expect(islandCanvasBounds({ left: 0, right: 0, top: 0, bottom: 0 })).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
  });
  it("groups multiple result cards from the same run and source into one real task", () => {
    const nodes = [node("source", { label: "主视觉" }), node("output-a", { generatedResult: true, generatedFromNodeId: "source", generatedFromRunId: "run-a", generatedStatus: "succeeded", generatedCreatedAt: since }), node("output-b", { generatedResult: true, generatedFromNodeId: "source", generatedFromRunId: "run-a", generatedStatus: "archiving", generatedCreatedAt: since })];
    const tasks = collectIslandTasks(nodes, new Map([["source", "archiving"]]), new Map([["source", { startedAt: since }]]), new Map());
    expect(tasks).toEqual([{ id: "run-a:source", nodeId: "output-b", title: "主视觉", status: "archiving", startedAt: since }]);
    expect(tasks[0]).not.toHaveProperty("progress");
  });

  it("whitelists the original run model without retaining the request or error body", () => {
    const snapshot: RunSnapshot = { run: { id: "run-a", status: "failed", canvasId: "canvas", scope: "node", createdAt: since }, nodes: [{ id: "run-node", nodeId: "source", status: "failed", outputAssetIds: [], request: { model: "private-model" }, errorJson: { message: "测试错误" } }] };
    const tasks = collectIslandTasks([node("output", { generatedResult: true, generatedFromNodeId: "source", generatedFromRunId: "run-a", generatedStatus: "running" })], new Map(), new Map(), new Map([["run-a", snapshot]]));
    expect(tasks[0]?.status).toBe("failed");
    expect(tasks[0]?.model).toBe("private-model");
    expect(tasks[0]).not.toHaveProperty("request");
    expect(JSON.stringify(tasks)).not.toContain("测试错误");
  });

  it("includes a new source submission beside an older completed output and ignores hidden outputs", () => {
    const old = "2026-10-14T12:00:00.000Z";
    const hidden = { ...node("hidden", { generatedResult: true, generatedStatus: "failed" }), hidden: true };
    const tasks = collectIslandTasks([node("source", { nodeType: "image-generation" }), node("old", { generatedResult: true, generatedFromNodeId: "source", generatedFromRunId: "old-run", generatedStatus: "succeeded", generatedCreatedAt: old }), hidden], new Map([["source", "submitting"]]), new Map([["source", { startedAt: since }]]), new Map());
    expect(tasks.map(item => item.status)).toEqual(["succeeded", "submitting"]);
    expect(tasks.map(item => item.nodeId)).not.toContain("hidden");
  });

  it("does not surface unrelated historical snapshots that have no nodes in this canvas", () => {
    const unrelated: RunSnapshot = { run: { id: "historical", status: "failed", canvasId: "canvas", scope: "all", createdAt: since }, nodes: [] };
    expect(collectIslandTasks([], new Map(), new Map(), new Map([["historical", unrelated]]))).toEqual([]);
  });

  it("detects real start and completion transitions and does not announce historical success as a completion", () => {
    expect(islandTaskTransition([], [task("succeeded")])).toEqual({ started: false, completed: false });
    expect(islandTaskTransition([], [task("queued")])).toEqual({ started: true, completed: false });
    expect(islandTaskTransition([task("queued")], [task("running")])).toEqual({ started: false, completed: false });
    expect(islandTaskTransition([task("running")], [task("succeeded")])).toEqual({ started: false, completed: true });
    expect(islandTaskTransition([task("running")], [task("failed")])).toEqual({ started: false, completed: false });
  });

  it("times only active real tasks, clamps clock skew, and leaves missing timestamps blank", () => {
    expect(islandElapsed([task("running"), { ...task("failed", "old"), startedAt: "2020-01-01" }], Date.parse(since) + 42000)).toBe("0:42");
    expect(islandElapsed([task("queued")], Date.parse(since) - 1000)).toBe("0:00");
    expect(islandElapsed([{ ...task("running"), startedAt: "invalid" }], Date.now())).toBeUndefined();
    expect(islandElapsed([task("succeeded")], Date.now())).toBeUndefined();
  });

  it("never derives a percentage from elapsed time or one known sibling", () => {
    expect(islandKnownProgress([task("running")])).toBeUndefined();
    expect(islandKnownProgress([{ ...task("running"), progress: 45 }, task("queued", "two")])).toBeUndefined();
    expect(islandKnownProgress([{ ...task("running"), progress: 101 }])).toBeUndefined();
    expect(islandKnownProgress([{ ...task("running"), progress: 45 }, { ...task("running", "two"), progress: 75 }])).toBe(60);
  });

  it("requires factual completion timestamps and matching complete cost evidence", () => {
    const completed = { ...task("succeeded"), finishedAt: "2026-10-15T12:00:04.200Z" };
    expect(islandCompletedDuration([completed])).toBe("4.2 秒");
    expect(islandCompletedDuration([task("succeeded")])).toBeUndefined();
    expect(islandCostText([completed])).toBeUndefined();
    const actual = { ...completed, cost: { kind: "actual" as const, amount: .02, currency: "CNY" } };
    expect(islandCostText([actual])).toBe("实扣 ¥0.02");
    expect(islandCostText([{ ...actual, cost: { ...actual.cost, kind: "estimate" } }])).toBe("预计 ¥0.02");
    expect(islandCostText([actual, completed])).toBeUndefined();
    expect(islandCostText([actual, { ...actual, cost: { ...actual.cost, currency: "USD" } }])).toBeUndefined();
  });
});
