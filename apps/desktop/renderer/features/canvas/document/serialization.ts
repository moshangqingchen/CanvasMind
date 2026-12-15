import { withoutLocalExecutionConfig } from "../../../lib/project-local-config";
import { isUnacceptedRunResult } from "../../../lib/canvas-run-save";
import { filterEdgesToKnownPorts } from "../../../lib/canvas-connections";
import {
  type CanvasDocument,
  type CanvasDrawingStroke,
  type CanvasEdge,
  type CanvasNode,
  type CanvasNodeData,
} from "../../../components/types";

const transientNodeDataKeys = new Set([
  "modelPickerContext",
  "cancelTaskLabel",
  "onRun",
  "onRegenerate",
  "onRecoverResult",
  "onSelect",
  "onOpenPreview",
  "onEditMask",
  "imageEditingCapabilities",
  "operationProblem",
  "operationAlternatives",
  "onOperationAlternative",
  "modelImageCapabilities",
  "onReusePrompt",
  "onDelete",
  "onResizeStart",
  "selectionAlignmentVisible",
  "selectionCount",
  "onAlignSelection",
  "onPromptPartsChange",
  "onConnectionChange",
  "onApplyGenerationScheme",
  "onConfigurationFocus",
  "onConfigurationOpenChange",
  "onRequestConfiguration",
  "onModelChange",
  "onResolutionModelChange",
  "onParametersChange",
  "onMediaAspectRatio",
  "onLinkedAssetDuration",
  "onRemoveLinkedAsset",
  "onOpenApiSettings",
  "generatedPromptText",
  "connectionOptions",
  "modelOptions",
  "catalogPickerDirectory",
  "assets",
  "mentionAssets",
  "linkedAssets",
  "linkedAssetDurations",
  "linkedAssetWarnings",
  "linkedAssetLimitText",
  "connectionPreviewActive",
  "connectionHighlight",
  "compatibleInputIds",
  "status",
  "runStartedAt",
  "runProgress",
  "runTransfer",
  "runError",
  "runFailureIdentity",
  "runFailureEvidence",
  "onLocateFailureResult",
  "portConnectionCounts",
]);

export function serializableNode(node: CanvasNode): CanvasNode {
  return withoutLocalExecutionConfig({
    ...node,
    data: Object.fromEntries(
      Object.entries(node.data).filter(
        ([key, value]) =>
          !transientNodeDataKeys.has(key) && typeof value !== "function",
      ),
    ) as CanvasNodeData,
  });
}

const generatedResultIdentityKeys: readonly (keyof CanvasNodeData)[] = [
  "generatedResult",
  "generatedStatus",
  "generatedError",
  "generatedFromNodeId",
  "generatedFromRunId",
  "generatedProvider",
  "generatedSupplier",
  "generatedConnectionId",
  "generatedConnectionName",
  "generatedGroup",
  "generatedModel",
  "generatedParameters",
  "generatedDetails",
  "generatedCreatedAt",
  "generatedPromptParts",
  "generatedPromptText",
  "generatedPendingRequestId",
  "generatedOutputIndex",
  "generatedRecoveryAction",
];

export function copyableCanvasNode(node: CanvasNode): CanvasNode | null {
  const copy = serializableNode(node);
  if (copy.data.generatedResult !== true) return copy;
  if (!copy.data.assetId) return null;

  const data = { ...copy.data };
  for (const key of generatedResultIdentityKeys) delete data[key];
  data.inputs = [];
  data.label = data.assetKind === "video" ? "固定视频" : data.assetKind === "audio" ? "固定音乐" : "固定图片";
  return { ...copy, data };
}

export function serializableGraph(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  viewport?: { x: number; y: number; zoom: number },
  drawings: readonly CanvasDrawingStroke[] = [],
): CanvasDocument {
  const persistedNodes = nodes.filter(
    (node) =>
      node.data.pendingImport !== true && !isUnacceptedRunResult(node),
  );
  const persistedNodeIds = new Set(persistedNodes.map((node) => node.id));
  const persistedEdges = filterEdgesToKnownPorts(
    persistedNodes,
    edges.filter(
      (edge) =>
        persistedNodeIds.has(edge.source) && persistedNodeIds.has(edge.target),
    ),
  );
  return {
    schemaVersion: 1,
    nodes: persistedNodes.map(serializableNode),
    edges: persistedEdges,
    viewport,
    drawings: drawings.map((stroke) => ({
      ...stroke,
      points: stroke.points.map((point) => ({ ...point })),
    })),
  };
}
