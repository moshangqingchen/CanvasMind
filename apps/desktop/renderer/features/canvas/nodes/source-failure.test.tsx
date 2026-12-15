import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasNode } from "../../../components/types";
import { sourceFailureResult } from "./source-failure";
import { SourceFailureSummary } from "./source-failure-summary";
import { ResultFailureFeedback } from "../../../components/result-failure-feedback";

afterEach(() => vi.unstubAllGlobals());
const result = (id: string, runId?: string, requestId?: string, sourceId = "source"): CanvasNode => ({
  id, position: { x: 0, y: 0 }, data: { label: id, generatedResult: true, generatedFromNodeId: sourceId,
    generatedFromRunId: runId, generatedPendingRequestId: requestId },
});
describe("source failure diagnosis identity", () => {
  it("locates only the exact source/run, regardless of result insertion order", () => {
    const nodes = [result("new", "run2"), result("another", "run1", undefined, "other"), result("old", "run1")];
    expect(sourceFailureResult(nodes, "source", { runId: "run1" })).toBe("old");
    expect(sourceFailureResult(nodes, "source", { runId: "run2" })).toBe("new");
    expect(sourceFailureResult(nodes, "source", { runId: "missing" })).toBeUndefined();
  });
  it("uses the exact pending request only before run identity is known; never falls back to newest", () => {
    const nodes = [result("pending", undefined, "req"), result("other", "newer")];
    expect(sourceFailureResult(nodes, "source", { requestId: "req" })).toBe("pending");
    expect(sourceFailureResult(nodes, "source", { runId: "missing", requestId: "req" })).toBeUndefined();
    expect(sourceFailureResult(nodes, "source", {})).toBeUndefined();
    expect(sourceFailureResult([], "source", { requestId: "req" })).toBeUndefined();
    expect(sourceFailureResult([{ ...nodes[0]!, hidden: true }], "source", { requestId: "req" })).toBeUndefined();
  });
  it("source renders one summary, not a second full diagnostic; details retain original evidence", () => {
    vi.stubGlobal("React", React);
    const error = { message: "请查看详情。", code: "UNCLASSIFIED" };
    const source = renderToStaticMarkup(<SourceFailureSummary data={{ label: "花器", runError: error }} />);
    expect(source).toContain("查看本次运行诊断");
    expect(source).not.toContain("<details");
    const full = renderToStaticMarkup(<ResultFailureFeedback rawError={error} />);
    expect(full).toContain("阶段：未确认");
    expect(full).not.toContain("阶段：阶段");
    expect(full).not.toContain("请查看详情。查看完整错误详情");
    expect(full).toContain("请查看详情。");
  });
});
