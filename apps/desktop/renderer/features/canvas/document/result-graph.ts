import { port, positiveDimension } from "../../../lib/canvas-node-factory";
import { hasImageMask, MASK_EDIT_NODE_MIN_HEIGHT } from "../../../lib/generation-node-layout";
import { generatedOutputCount } from "./run-facts";
import { indexCanvasGraph, type CanvasGraphIndex } from "./graph-index";
import { type NodeRunStatus, type PromptPart } from "@super-canvas/core";
import { closestAvailableResultPosition } from "../../../lib/graph-ui";
import { type CanvasEdge, type CanvasNode, type RunErrorDetails } from "../../../components/types";

const terminalGeneratedResultStatuses = new Set<NodeRunStatus>([
  "blocked",
  "succeeded",
  "failed",
  "cancelled",
  "needs_attention",
]);
const GENERATED_RESULT_INPUT_HANDLE = "generated";
export const GENERATED_RESULT_EDGE_PREFIX = "edge-generated-";
// Failed and unknown-result cards have a 280px CSS minimum. Reserve that
// footprint while a result is empty so a later failure cannot cover its neighbor.
const GENERATED_RESULT_ERROR_MIN_HEIGHT = 280;

export type RunScope = "node" | "downstream" | "all";

export interface RunRequestKey {
  nodeId: string | undefined;
  scope: RunScope;
}

export function runRequestKey(request: RunRequestKey): string {
  return `${request.scope}:${request.nodeId ?? "all"}`;
}

function parseAspectRatio(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }
  if (typeof value !== "string") return undefined;
  const match = value
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*(?:x|:|\/)\s*(\d+(?:\.\d+)?)$/iu);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? width / height : undefined;
}

function generatedMediaAspectRatio(source: CanvasNode): number {
  if (source.data.nodeType === "music-generation") return 2.5;
  const parameters = source.data.parameters ?? {};
  const candidates =
    source.data.nodeType === "video-generation"
      ? [parameters.ratio, parameters.size, parameters.aspect_ratio]
      : [parameters.size, parameters.aspect_ratio];
  for (const candidate of candidates) {
    const ratio = parseAspectRatio(candidate);
    if (ratio) return Math.min(4, Math.max(0.25, ratio));
  }
  return 1;
}

export function nodeDimensions(node: CanvasNode): { width: number; height: number } {
  const unmeasuredResultMinimum = node.data.generatedResult === true &&
    (node.data.generatedStatus === "failed" || node.data.generatedStatus === "needs_attention")
    ? GENERATED_RESULT_ERROR_MIN_HEIGHT : 0;
  return {
    width:
      positiveDimension(node.measured?.width, node.width, node.style?.width) ??
      300,
    height:
      Math.max(node.data.nodeType === "image-generation" && hasImageMask(node.data.parameters) ? MASK_EDIT_NODE_MIN_HEIGHT : 0,
        positiveDimension(node.measured?.height) ?? Math.max(unmeasuredResultMinimum,
          positiveDimension(node.height, node.style?.height) ?? 230)),
  };
}

export function nodeGroupBounds(nodes: readonly CanvasNode[]): {
  position: { x: number; y: number };
  width: number;
  height: number;
} {
  const left = Math.min(...nodes.map((node) => node.position.x));
  const top = Math.min(...nodes.map((node) => node.position.y));
  const right = Math.max(
    ...nodes.map((node) => node.position.x + nodeDimensions(node).width),
  );
  const bottom = Math.max(
    ...nodes.map((node) => node.position.y + nodeDimensions(node).height),
  );
  return {
    position: { x: left, y: top },
    width: right - left,
    height: bottom - top,
  };
}

export function generatedResultPosition(
  source: CanvasNode,
  width: number,
  height: number,
  occupiedNodes: readonly CanvasNode[],
): { x: number; y: number } {
  const sourceSize = nodeDimensions(source);
  return closestAvailableResultPosition(
    {
      id: source.id,
      position: source.position,
      ...sourceSize,
    },
    { width, height },
    occupiedNodes.map((node) => {
      const dimensions = nodeDimensions(node);
      return {
        id: node.id,
        position: node.position,
        ...dimensions,
        height: node.data.generatedResult === true && !node.data.assetId
          ? Math.max(dimensions.height, GENERATED_RESULT_ERROR_MIN_HEIGHT)
          : dimensions.height,
      };
    }),
  );
}

export function createGeneratedResultNode(
  source: CanvasNode,
  runId: string,
  kind: "image" | "video" | "audio",
  outputIndex: number,
  status: NodeRunStatus,
  assetId: string | undefined,
  error: string | RunErrorDetails | undefined,
  occupiedNodes: readonly CanvasNode[],
  generatedPromptParts: PromptPart[] = [],
): CanvasNode {
  const aspectRatio = generatedMediaAspectRatio(source);
  const width = 320;
  const height = width / aspectRatio;
  return {
    id: `generated-result-${runId}-${source.id}-${outputIndex}`,
    type: "workflow",
    position: generatedResultPosition(source, width,
      assetId ? height : Math.max(height, GENERATED_RESULT_ERROR_MIN_HEIGHT), occupiedNodes),
    style: { width, height },
    data: {
      nodeType: "asset-input",
      label:
        kind === "video"
          ? `生成视频 ${outputIndex + 1}`
          : kind === "audio" ? `生成音乐 ${outputIndex + 1}` : `生成图片 ${outputIndex + 1}`,
      assetId,
      assetKind: kind,
      generatedResult: true,
      generatedStatus: status,
      generatedError: error,
      generatedFromNodeId: source.id,
      generatedFromRunId: runId,
      generatedPromptParts: structuredClone(generatedPromptParts),
      ...(typeof source.data.provider === "string"
        ? { generatedProvider: source.data.provider }
        : {}),
      generatedOutputIndex: outputIndex,
      mediaAspectRatio: aspectRatio,
      inputs: [port(GENERATED_RESULT_INPUT_HANDLE, kind, "生成来源")],
      outputs: [port("asset", kind, kind === "video" ? "视频" : kind === "audio" ? "音乐" : "图片")],
    },
  };
}

function generatedResultEdgeId(resultNodeId: string): string {
  return `${GENERATED_RESULT_EDGE_PREFIX}${resultNodeId}`;
}

function generatedResultSourceHandle(
  source: CanvasNode,
  kind: "image" | "video" | "audio",
): string {
  const compatibleKinds =
    kind === "video"
      ? new Set(["video", "video[]"])
      : kind === "audio" ? new Set(["audio", "audio[]"]) : new Set(["image", "image[]"]);
  return (
    source.data.outputs?.find((output) => compatibleKinds.has(output.kind))
      ?.id ?? (kind === "video" ? "video" : kind === "audio" ? "audio" : "images")
  );
}

export function ensureGeneratedResultInputs(nodes: CanvasNode[]): CanvasNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.data.generatedResult !== true) return node;
    const kind = node.data.assetKind === "video" ? "video" : node.data.assetKind === "audio" ? "audio" : "image";
    const input = node.data.inputs?.find(
      (candidate) => candidate.id === GENERATED_RESULT_INPUT_HANDLE,
    );
    if (
      input?.kind === kind &&
      input.label === "生成来源" &&
      input.required !== true &&
      input.multiple !== true
    ) {
      return node;
    }
    changed = true;
    return {
      ...node,
      data: {
        ...node.data,
        inputs: [port(GENERATED_RESULT_INPUT_HANDLE, kind, "生成来源")],
      },
    };
  });
  return changed ? next : nodes;
}

function generatedResultEdge(
  source: CanvasNode,
  result: CanvasNode,
): CanvasEdge {
  const kind = result.data.assetKind === "video" ? "video" : result.data.assetKind === "audio" ? "audio" : "image";
  const status = result.data.generatedStatus;
  const animated = status
    ? !terminalGeneratedResultStatuses.has(status)
    : !result.data.assetId;
  return {
    id: generatedResultEdgeId(result.id),
    source: source.id,
    sourceHandle: generatedResultSourceHandle(source, kind),
    target: result.id,
    targetHandle: GENERATED_RESULT_INPUT_HANDLE,
    type: "smoothstep",
    animated,
    selectable: false,
    deletable: false,
    focusable: false,
  };
}

function sameGeneratedResultEdge(
  current: CanvasEdge,
  expected: CanvasEdge,
): boolean {
  return (
    current.id === expected.id &&
    current.source === expected.source &&
    current.sourceHandle === expected.sourceHandle &&
    current.target === expected.target &&
    current.targetHandle === expected.targetHandle &&
    current.type === expected.type &&
    current.animated === expected.animated &&
    current.selectable === expected.selectable &&
    current.deletable === expected.deletable &&
    current.focusable === expected.focusable
  );
}

export function syncGeneratedResultEdges(
  nodes: readonly CanvasNode[],
  edges: CanvasEdge[],
): CanvasEdge[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const expectedById = new Map<string, CanvasEdge>();
  const resultById = new Map<string, CanvasNode>();

  for (const result of nodes) {
    if (result.data.generatedResult !== true) continue;
    resultById.set(result.id, result);
    const sourceId = result.data.generatedFromNodeId;
    const source = sourceId ? nodeById.get(sourceId) : undefined;
    if (!source) continue;
    const expected = generatedResultEdge(source, result);
    expectedById.set(expected.id, expected);
  }

  const seen = new Set<string>();
  const next: CanvasEdge[] = [];
  for (const edge of edges) {
    const expected = expectedById.get(edge.id);
    if (expected) {
      if (seen.has(expected.id)) continue;
      next.push(sameGeneratedResultEdge(edge, expected) ? edge : expected);
      seen.add(expected.id);
      continue;
    }

    const result = resultById.get(edge.target);
    const expectedForTarget = result
      ? expectedById.get(generatedResultEdgeId(result.id))
      : undefined;
    if (
      expectedForTarget &&
      (edge.targetHandle === GENERATED_RESULT_INPUT_HANDLE ||
        edge.id.startsWith(GENERATED_RESULT_EDGE_PREFIX))
    ) {
      continue;
    }
    next.push(edge);
  }

  for (const [id, expected] of expectedById) {
    if (!seen.has(id)) next.push(expected);
  }

  return next.length === edges.length &&
    next.every((edge, index) => edge === edges[index])
    ? edges
    : next;
}

export function generationNodesForRun(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  nodeId: string | undefined,
  scope: "node" | "downstream" | "all",
): CanvasNode[] {
  if (scope === "all") {
    return nodes.filter(
      (node) =>
        node.data.nodeType === "image-generation" ||
        node.data.nodeType === "video-generation" || node.data.nodeType === "music-generation",
    );
  }
  if (!nodeId) return [];

  const selected = new Set<string>([nodeId]);
  if (scope === "downstream") {
    const pending = [nodeId];
    while (pending.length > 0) {
      const sourceId = pending.pop()!;
      for (const edge of edges) {
        if (edge.source !== sourceId || selected.has(edge.target)) continue;
        selected.add(edge.target);
        pending.push(edge.target);
      }
    }
  }
  return nodes.filter(
    (node) =>
      selected.has(node.id) &&
      (node.data.nodeType === "image-generation" ||
        node.data.nodeType === "video-generation" || node.data.nodeType === "music-generation"),
  );
}

export function pendingAssetReferencesForRun(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  nodeId: string | undefined,
  scope: "node" | "downstream" | "all",
): CanvasNode[] {
  const generationIds = new Set(
    generationNodesForRun(nodes, edges, nodeId, scope).map((node) => node.id),
  );
  if (generationIds.size === 0) return [];
  const pendingIds = new Set(
    nodes
      .filter(
        (node) =>
          node.data.nodeType === "asset-input" &&
          node.data.pendingImport === true,
      )
      .map((node) => node.id),
  );
  if (pendingIds.size === 0) return [];
  const sourceIds = new Set(
    edges
      .filter(
        (edge) =>
          generationIds.has(edge.target) && pendingIds.has(edge.source),
      )
      .map((edge) => edge.source),
  );
  return nodes.filter((node) => sourceIds.has(node.id));
}

function promptPartsFromNode(node: CanvasNode | undefined): PromptPart[] {
  return Array.isArray(node?.data.parts)
    ? structuredClone(node.data.parts)
    : [{ type: "text", text: "" }];
}

function hasPromptText(parts: readonly PromptPart[]): boolean {
  return parts.some(
    (part) => part.type === "text" && part.text.trim().length > 0,
  );
}

export function generationPromptParts(
  source: CanvasNode,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): PromptPart[] {
  return indexedGenerationPromptParts(source, indexCanvasGraph(nodes, edges));
}

export function indexedGenerationPromptParts(source: CanvasNode, graph: CanvasGraphIndex): PromptPart[] {
  const inlineParts = promptPartsFromNode(source);
  if (hasPromptText(inlineParts)) return inlineParts;
  const connectedParts = (graph.incomingEdges.get(source.id) ?? [])
    .map((edge) => graph.nodeById.get(edge.source))
    .filter((node) => node?.data.nodeType === "prompt")
    .flatMap((node, index) => [
      ...(index > 0 ? ([{ type: "text", text: " " }] as PromptPart[]) : []),
      ...promptPartsFromNode(node),
    ]);
  return connectedParts.length ? connectedParts : inlineParts;
}

export function createPendingGeneratedResults(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  nodeId: string | undefined,
  scope: "node" | "downstream" | "all",
  requestId: string,
  retryResultNodeId?: string,
): CanvasNode[] {
  const additions: CanvasNode[] = [];
  let changed = false;
  let nextNodes = [...nodes];
  const sources = generationNodesForRun(nodes, edges, nodeId, scope);
  const graphIndex = indexCanvasGraph(nodes, edges);
  const retryTarget = retryResultNodeId
    ? nodes.find(
        (node) =>
          node.id === retryResultNodeId &&
          node.data.generatedResult === true &&
          node.data.generatedStatus === "failed",
      )
    : undefined;
  const retryRunId = retryTarget?.data.generatedFromRunId;

  if (!retryTarget) {
    const sourceIds = new Set(sources.map((source) => source.id));
    const outputCounts = new Map(
      sources.map((source) => [source.id, generatedOutputCount(source, 0)]),
    );
    const retained = nextNodes.filter((node) => {
      if (
        node.data.generatedResult !== true ||
        node.data.generatedStatus !== "failed" ||
        node.data.assetId !== undefined ||
        !sourceIds.has(node.data.generatedFromNodeId ?? "") ||
        typeof node.data.generatedOutputIndex !== "number"
      )
        return true;
      const outputCount = outputCounts.get(node.data.generatedFromNodeId!);
      return (
        outputCount === undefined ||
        node.data.generatedOutputIndex < outputCount
      );
    });
    if (retained.length !== nextNodes.length) {
      nextNodes = retained;
      changed = true;
    }
  }

  for (const source of sources) {
    const kind =
      source.data.nodeType === "video-generation" ? "video" : source.data.nodeType === "music-generation" ? "audio" : "image";
    const outputCount = generatedOutputCount(source, 0);
    for (let outputIndex = 0; outputIndex < outputCount; outputIndex += 1) {
      const matchesPendingOutput = (node: CanvasNode) =>
        node.data.generatedResult === true &&
        node.data.generatedPendingRequestId === requestId &&
        node.data.generatedFromNodeId === source.id &&
        node.data.generatedOutputIndex === outputIndex;
      const existingIndex = nextNodes.findIndex(matchesPendingOutput);
      if (existingIndex >= 0) {
        const existing = nextNodes[existingIndex]!;
        if (
          existing.data.generatedStatus !== "queued" ||
          existing.data.generatedError !== undefined
        ) {
          nextNodes[existingIndex] = {
            ...existing,
            data: {
              ...existing.data,
              generatedStatus: "queued",
              generatedError: undefined,
            },
          };
          changed = true;
        }
        continue;
      }

      const reusableIndex = retryTarget
        ? nextNodes.findIndex(
            (node) =>
              node.data.generatedResult === true &&
              node.data.generatedStatus === "failed" &&
              node.data.generatedFromNodeId === source.id &&
              node.data.generatedOutputIndex === outputIndex &&
              (node.id === retryTarget.id ||
                (retryRunId !== undefined &&
                  node.data.generatedFromRunId === retryRunId)),
          )
        : -1;
      if (reusableIndex >= 0) {
        const reusable = nextNodes[reusableIndex]!;
        nextNodes[reusableIndex] = {
          ...reusable,
          data: {
            ...reusable.data,
            assetId: undefined,
            generatedStatus: "queued",
            generatedError: undefined,
            generatedFromRunId: undefined,
            generatedPendingRequestId: requestId,
            generatedCreatedAt: new Date().toISOString(),
            generatedPromptParts: structuredClone(
              indexedGenerationPromptParts(source, graphIndex),
            ),
          },
        };
        changed = true;
        continue;
      }

      const pendingNode = createGeneratedResultNode(
        source,
        `pending-${requestId}`,
        kind,
        outputIndex,
        "queued",
        undefined,
        undefined,
        [...nextNodes, ...additions],
        indexedGenerationPromptParts(source, graphIndex),
      );
      pendingNode.data.generatedFromRunId = undefined;
      pendingNode.data.generatedPendingRequestId = requestId;
      pendingNode.data.generatedCreatedAt = new Date().toISOString();
      additions.push(pendingNode);
      changed = true;
    }
  }

  return changed ? [...nextNodes, ...additions] : nodes;
}
