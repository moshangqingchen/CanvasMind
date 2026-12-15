import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunSnapshot } from "../components/types";
import { TaskCenterReader } from "./task-center-client";
import type { TaskHistoryPage } from "./task-center-data";
import { taskSummary } from "./task-center-summary";

const snapshot = (id = "run", status: RunSnapshot["run"]["status"] = "succeeded", updatedAt = "2026-10-27T00:00:00Z"): RunSnapshot => ({
  run: { id, canvasId: "canvas", clientRequestId: "original-request", scope: "node", status, createdAt: "2026-10-26T00:00:00Z", updatedAt, canRecoverOutputs: true },
  nodes: [{ id: "node-run", nodeId: "image", status, outputAssetIds: [], taskEvidence: { taskId: "original-provider-task" }, request: { provider: "rest", model: "exact-model" } }],
});
const page = (values: RunSnapshot[] = [snapshot()], cursor: string | null = null): TaskHistoryPage => ({ items: values.map(taskSummary), nextCursor: cursor, total: values.length,
  counts: { all: values.length, active: values.filter(item => item.run.status === "running").length, attention: 0, succeeded: values.filter(item => item.run.status === "succeeded").length },
  activeRunIds: values.filter(item => item.run.status === "running").map(item => item.run.id) });
const defer = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());

describe("task center incremental reader", () => {
  it("polls supplier percentages for the original task in the list and open details without a database timestamp change", async () => {
    const initial = snapshot("run", "running"), changed = snapshot("run", "running");
    initial.nodes[0]!.progress = 0;
    changed.nodes[0]!.progress = 65;
    const transport = { page: vi.fn().mockResolvedValueOnce(page([initial])).mockResolvedValueOnce(page([changed])),
      details: vi.fn().mockResolvedValueOnce(initial).mockResolvedValueOnce(changed) };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport);
    await reader.refresh();
    reader.watchDetails(["run"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(reader.state.items[0]?.progress).toEqual({ percent: 0 });
    expect(reader.state.details.run?.nodes[0]?.progress).toBe(0);
    await vi.advanceTimersByTimeAsync(4000);
    expect(transport.page.mock.calls[1][0].runIds).toEqual(["run"]);
    expect(reader.state.items[0]?.progress).toEqual({ percent: 65 });
    expect(reader.state.details.run?.nodes[0]?.progress).toBe(65);
    reader.dispose();
  });
  it("does not poll completed history or fetch unopened details", async () => {
    const transport = { page: vi.fn().mockResolvedValue(page()), details: vi.fn().mockResolvedValue(snapshot()) };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport);
    await reader.refresh(); await vi.advanceTimersByTimeAsync(20000);
    expect(transport.page).toHaveBeenCalledTimes(1); expect(transport.details).not.toHaveBeenCalled();
    await reader.ensureDetails("run"); await reader.ensureDetails("run"); expect(transport.details).toHaveBeenCalledTimes(1);
    expect(reader.state.details.run.run.clientRequestId).toBe("original-request"); reader.dispose();
  });
  it("polls only active IDs and stops after their terminal response", async () => {
    const transport = { page: vi.fn().mockResolvedValueOnce(page([snapshot("run", "running")])).mockResolvedValueOnce(page()), details: vi.fn() };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport); await reader.refresh();
    await vi.advanceTimersByTimeAsync(4000); expect(transport.page.mock.calls[1][0]).toMatchObject({ runIds: ["run"] });
    expect(reader.state.items[0].run.status).toBe("succeeded"); await vi.advanceTimersByTimeAsync(20000); expect(transport.page).toHaveBeenCalledTimes(2); reader.dispose();
  });
  it("aborts hidden reads, ignores their late response, and reads a lightweight page on visibility return", async () => {
    const pending = defer<TaskHistoryPage>();
    const transport = { page: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(page([snapshot("fresh")])), details: vi.fn() };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport); const first = reader.refresh();
    reader.setVisible(false); expect(transport.page.mock.calls[0][1].aborted).toBe(true);
    pending.resolve(page([snapshot("old")])); await first; await vi.advanceTimersByTimeAsync(20000); expect(reader.state.items).toEqual([]);
    reader.setVisible(true); await vi.advanceTimersByTimeAsync(0); expect(reader.state.items[0].run.id).toBe("fresh"); reader.dispose();
  });
  it("deduplicates pages without letting an older page overwrite a newer active response", async () => {
    const older = defer<TaskHistoryPage>();
    const transport = { page: vi.fn().mockResolvedValueOnce(page([snapshot("run", "running")], "next")).mockReturnValueOnce(older.promise).mockResolvedValueOnce(page()), details: vi.fn() };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport); await reader.refresh(); const more = reader.loadMore();
    await vi.advanceTimersByTimeAsync(4000); older.resolve(page([snapshot("run", "running"), snapshot("older")], null)); await more;
    expect(reader.state.items.map(item => item.run.id)).toEqual(["run", "older"]); expect(reader.state.items[0].run.status).toBe("succeeded"); reader.dispose();
  });
  it("rejects details from another canvas and reports an actionable error", async () => {
    const wrong = snapshot(); wrong.run.canvasId = "other";
    const transport = { page: vi.fn().mockResolvedValue(page()), details: vi.fn().mockResolvedValue(wrong) };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport); await reader.refresh(); await reader.ensureDetails("run");
    expect(reader.state.details.run).toBeUndefined(); expect(reader.state.detailErrors.run).toContain("身份已改变"); reader.dispose();
  });
  it("replaces a stale expanded detail read after an active update finishes", async () => {
    const pending = defer<RunSnapshot>();
    const transport = { page: vi.fn().mockResolvedValueOnce(page([snapshot("run", "running")])).mockResolvedValueOnce(page([snapshot("run", "succeeded", "2026-10-27T00:00:01Z")])),
      details: vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(snapshot("run", "succeeded", "2026-10-27T00:00:01Z")) };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport); await reader.refresh(); reader.watchDetails(["run"]);
    await vi.advanceTimersByTimeAsync(4000); pending.resolve(snapshot("run", "running")); await vi.advanceTimersByTimeAsync(0);
    expect(transport.details).toHaveBeenCalledTimes(2); expect(reader.state.details.run.run.status).toBe("succeeded"); reader.dispose();
  });
  it("refreshes expanded node progress even when the parent run timestamp/status do not change", async () => {
    const initial = snapshot("run", "running"), changed = snapshot("run", "running");
    changed.nodes[0].request = { ...changed.nodes[0].request, submissionPhase: "receiving" };
    const transport = { page: vi.fn().mockResolvedValueOnce(page([initial])).mockResolvedValueOnce(page([changed])),
      details: vi.fn().mockResolvedValueOnce(initial).mockResolvedValueOnce(changed) };
    const reader = new TaskCenterReader({ canvasId: "canvas" }, vi.fn(), transport); await reader.refresh(); reader.watchDetails(["run"]);
    await vi.advanceTimersByTimeAsync(0); await vi.advanceTimersByTimeAsync(4000);
    expect(transport.details).toHaveBeenCalledTimes(2); expect(reader.state.details.run.nodes[0].request?.submissionPhase).toBe("receiving"); reader.dispose();
  });
});
