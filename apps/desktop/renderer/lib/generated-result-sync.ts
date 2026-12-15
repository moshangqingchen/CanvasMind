import type { CanvasNode } from "../components/types";

/**
 * Remove stale empty slots beyond the original request, while keeping missing
 * requested outputs visible. The frozen request, not today's node settings,
 * determines that boundary; an existing asset is always preserved.
 */
export function removeUnreturnedGeneratedResults(
  nodes: readonly CanvasNode[],
  additions: readonly CanvasNode[],
  sourceId: string,
  runId: string,
  pendingRequestId: string | undefined,
  returnedCount: number,
  frozenRequestedCount?: unknown,
): { nodes: CanvasNode[]; additions: CanvasNode[] } {
  const requestedCount =
    typeof frozenRequestedCount === "number" || typeof frozenRequestedCount === "string"
      ? Number(frozenRequestedCount)
      : Number.NaN;
  const retainedCount = Math.max(
    returnedCount,
    Number.isSafeInteger(requestedCount) && requestedCount > 0 ? requestedCount : 0,
  );
  const shouldRemove = (node: CanvasNode): boolean => {
    if (node.data.generatedResult !== true || node.data.assetId) return false;
    if (node.data.generatedFromNodeId !== sourceId) return false;
    if (typeof node.data.generatedOutputIndex !== "number") return false;
    if (node.data.generatedOutputIndex < retainedCount) return false;
    const belongsToRun =
      node.data.generatedFromRunId === runId ||
      (pendingRequestId !== undefined &&
        node.data.generatedPendingRequestId === pendingRequestId);
    return belongsToRun;
  };

  return {
    nodes: nodes.filter((node) => !shouldRemove(node)),
    additions: additions.filter((node) => !shouldRemove(node)),
  };
}
