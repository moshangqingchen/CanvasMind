import { describe, expect, it } from "vitest";
import type { CanvasNode } from "../components/types";
import { removeUnreturnedGeneratedResults } from "./generated-result-sync";

function resultNode(
  outputIndex: number,
  options: Partial<CanvasNode["data"]> = {},
): CanvasNode {
  return {
    id: `result-${outputIndex}`,
    type: "workflow",
    position: { x: 0, y: 0 },
    data: {
      label: `生成图片 ${outputIndex + 1}`,
      generatedResult: true,
      generatedFromNodeId: "source",
      generatedFromRunId: "run",
      generatedOutputIndex: outputIndex,
      ...options,
    },
  };
}

describe("generated result synchronization", () => {
  it("removes stale empty slots beyond the frozen requested count", () => {
    const result = removeUnreturnedGeneratedResults(
      [
        resultNode(0, { assetId: "asset-1" }),
        resultNode(1, { generatedStatus: "failed" }),
        resultNode(2, { generatedStatus: "failed" }),
        resultNode(0, { generatedFromNodeId: "other-source" }),
      ],
      [resultNode(3, { generatedStatus: "failed" })],
      "source",
      "run",
      undefined,
      1,
      1,
    );

    expect(result.nodes.map((node) => node.id)).toEqual([
      "result-0",
      "result-0",
    ]);
    expect(result.additions).toEqual([]);
  });

  it("preserves requested missing slots when a two-image request returns only one", () => {
    const returned = resultNode(0, { assetId: "asset-1" });
    const missing = resultNode(1, { generatedStatus: "failed", generatedError: { code: "artifact_output_slot_missing", message: "供应商未返回该结果" } });
    const stale = resultNode(2, { generatedStatus: "failed" });
    const result = removeUnreturnedGeneratedResults([returned, missing, stale], [], "source", "run", undefined, 1, 2);

    expect(result.nodes).toEqual([returned, missing]);
    expect(result.additions).toEqual([]);
  });

  it("preserves a requested missing addition linked by the pending request", () => {
    const missing = resultNode(1, { generatedFromRunId: undefined, generatedPendingRequestId: "pending", generatedStatus: "failed" });
    const stale = resultNode(2, { generatedFromRunId: undefined, generatedPendingRequestId: "pending" });
    const result = removeUnreturnedGeneratedResults([], [missing, stale], "source", "run", "pending", 1, "2");

    expect(result.additions).toEqual([missing]);
  });

  it.each([undefined, null, true, "", "invalid", 0, -1, 1.5])("does not invent a requested count from %s", (requestedCount) => {
    const result = removeUnreturnedGeneratedResults([resultNode(1)], [], "source", "run", undefined, 1, requestedCount);
    expect(result.nodes).toEqual([]);
  });

  it("preserves an existing asset beyond the returned count", () => {
    const existing = resultNode(2, { assetId: "already-archived" });
    const result = removeUnreturnedGeneratedResults(
      [existing],
      [],
      "source",
      "run",
      undefined,
      1,
    );

    expect(result.nodes).toEqual([existing]);
  });
});
