import { extractPromptAssetIds, type PromptPart } from "@super-canvas/core";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { AssetView, CanvasEdge, CanvasNode } from "../components/types";
import { indexCanvasGraph, type CanvasGraphIndex } from "../features/canvas/document/graph-index";

interface OperationInputGraph {
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
}

function nodeType(node: CanvasNode): string | undefined {
  return node.data.nodeType ?? node.type;
}

function promptParts(node: CanvasNode): readonly PromptPart[] {
  const value = node.data.parts ?? node.data.prompt;
  if (Array.isArray(value)) return value as PromptPart[];
  return [{ type: "text", text: typeof value === "string" ? value : typeof node.data.text === "string" ? node.data.text : "" }];
}

/** Unselected Prompt nodes are read from the runtime's historical-input path. */
function historicalPromptParts(node: CanvasNode): readonly PromptPart[] {
  if (Array.isArray(node.data.parts)) return node.data.parts;
  if (Array.isArray(node.data.prompt)) return node.data.prompt as PromptPart[];
  return [{ type: "text", text: typeof node.data.text === "string" ? node.data.text : "" }];
}

/** Mirrors runtime's inline-text precedence over directly connected Prompts. */
function effectivePromptParts(node: CanvasNode, incoming: readonly CanvasNode[], runCandidates?: ReadonlySet<string>): readonly PromptPart[] {
  const inline = promptParts(node);
  const connected = incoming.filter(source => nodeType(source) === "prompt")
    .flatMap(source => runCandidates?.has(source.id) ? promptParts(source) : historicalPromptParts(source));
  return inline.some(part => part.type === "text" && part.text.trim().length > 0) || connected.length === 0 ? inline : connected;
}

/**
 * Determine operation inputs, not preview assets. Inline/connected Prompt
 * references count; mask parameters and unrelated ancestors do not. During a
 * planned run, a direct generation predecessor contributes its future output,
 * rather than a stale asset from a previous run or media type. runCandidates
 * should contain the complete scheduled scope, including Prompt nodes. Standard
 * preview nodes have no output port; this does not invent preview pass-through.
 */
function generationOperationHasMediaInput(
  node: CanvasNode,
  graph: CanvasGraphIndex,
  assets: ReadonlyMap<string, AssetView>,
  kind: "image" | "video",
  runCandidates?: ReadonlySet<string>,
): boolean {
  const hasMedia = (id: string) => assets.get(id)?.kind === kind;
  const incoming = (graph.incomingEdges.get(node.id) ?? [])
    .flatMap(edge => { const source = graph.nodeById.get(edge.source); return source ? [source] : []; });
  for (const source of incoming) {
    const type = nodeType(source);
    if (runCandidates?.has(source.id) && (type === "image-generation" || type === "video-generation")) {
      if (type === `${kind}-generation`) return true;
      continue;
    }
    if (type === "prompt") continue;
    const ids = [typeof source.data.assetId === "string" ? source.data.assetId : "", ...(source.data.lastOutputAssetIds ?? [])];
    if (ids.some(hasMedia)) return true;
  }
  try {
    return extractPromptAssetIds(effectivePromptParts(node, incoming, runCandidates)).some(hasMedia);
  } catch {
    // An invalid/imported Prompt is handled by its existing validation, not by
    // inventing a known operation mismatch from malformed material metadata.
    return false;
  }
}

/** Each resolver owns one graph, asset page and run scope. Never share
 * planned outputs with the ordinary preview of the same node. */
export function createOperationInputs(index: CanvasGraphIndex, assets: ReadonlyMap<string, AssetView>, runCandidates?: ReadonlySet<string>) {
  const images = new WeakMap<CanvasNode, boolean>(), videos = new WeakMap<CanvasNode, boolean>();
  const hasMedia = (node: CanvasNode, kind: "image" | "video") => {
    const cache = kind === "image" ? images : videos;
    const previous = cache.get(node);
    if (previous !== undefined) return previous;
    const value = generationOperationHasMediaInput(node, index, assets, kind, runCandidates);
    cache.set(node, value);
    return value;
  };
  return {
    hasImage: (node: CanvasNode) => hasMedia(node, "image"),
    hasVideo: (node: CanvasNode) => hasMedia(node, "video"),
    topazSourceProblem(model: ModelDescriptor | null | undefined, node: CanvasNode): string | null {
      if (model?.metadata?.topazPostProcessing !== true) return null;
      const video = model.id === "topaz-video-upscale";
      if (hasMedia(node, video ? "video" : "image")) return null;
      return video ? "请先连接一段原视频，再运行视频增强。" : "请先连接一张原图，再运行图片处理。";
    },
  };
}

export function indexOperationInputs(graph: OperationInputGraph, assets: readonly AssetView[], runCandidates?: ReadonlySet<string>) {
  return createOperationInputs(indexCanvasGraph(graph.nodes, graph.edges), new Map(assets.map(asset => [asset.id, asset])), runCandidates);
}

export function generationOperationHasImageInput(node: CanvasNode, graph: OperationInputGraph, assets: readonly AssetView[], runCandidates?: ReadonlySet<string>): boolean {
  return indexOperationInputs(graph, assets, runCandidates).hasImage(node);
}

export function topazSourceProblem(model: ModelDescriptor | null | undefined, node: CanvasNode, graph: OperationInputGraph,
  assets: readonly AssetView[], runCandidates?: ReadonlySet<string>): string | null {
  if (model?.metadata?.topazPostProcessing !== true) return null;
  return indexOperationInputs(graph, assets, runCandidates).topazSourceProblem(model, node);
}
