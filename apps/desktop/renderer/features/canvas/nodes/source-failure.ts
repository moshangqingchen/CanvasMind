import type { CanvasNode } from "../../../components/types";

export interface SourceFailureIdentity { runId?: string; requestId?: string }

/** Never borrow a neighboring run's result, including concurrent runs of one node. */
export function sourceFailureResult(nodes: readonly CanvasNode[], sourceId: string, identity: SourceFailureIdentity): string | undefined {
  if (!identity.runId && !identity.requestId) return undefined;
  return nodes.find(node => !node.hidden && node.data.generatedResult === true &&
    node.data.generatedFromNodeId === sourceId && (identity.runId
      ? node.data.generatedFromRunId === identity.runId
      : node.data.generatedPendingRequestId === identity.requestId))?.id;
}
