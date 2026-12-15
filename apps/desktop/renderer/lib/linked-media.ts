import type { ModelDescriptor } from "@super-canvas/providers";
import type { AssetView, CanvasEdge, CanvasNode } from "../components/types";
import { orderedIncomingCanvasEdges } from "./canvas-arrangement";

export type MediaDurationMap = Readonly<Record<string, number>>;

function nodeAssetIds(node: CanvasNode): string[] {
  return [
    ...(typeof node.data.assetId === "string" ? [node.data.assetId] : []),
    ...(node.data.lastOutputAssetIds ?? []),
  ];
}

/** Collect only media produced by nodes with an edge directly into targetId. */
export function directLinkedAssetsForNode(
  targetId: string,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  assets: readonly AssetView[],
): AssetView[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const seen = new Set<string>();
  const linked: AssetView[] = [];

  for (const edge of orderedIncomingCanvasEdges(targetId, edges)) {
    const source = nodeById.get(edge.source);
    if (!source) continue;
    const ids = nodeAssetIds(source);
    for (const id of ids) {
      if (seen.has(id)) continue;
      const asset = assetById.get(id);
      if (!asset || asset.kind === "text") continue;
      seen.add(id);
      linked.push(asset);
    }
  }
  return linked;
}

/** Remove every direct edge that brings one asset into the target node. */
export function removeDirectLinkedAssetEdges(
  targetId: string,
  assetId: string,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): CanvasEdge[] {
  const sourceIds = new Set(
    nodes
      .filter((node) => nodeAssetIds(node).includes(assetId))
      .map((node) => node.id),
  );
  if (sourceIds.size === 0) return [...edges];
  return edges.filter(
    (edge) => !(edge.target === targetId && sourceIds.has(edge.source)),
  );
}

function promptParts(node: CanvasNode): { key: "parts" | "prompt"; parts: readonly unknown[] } | undefined {
  if (Array.isArray(node.data.parts)) return { key: "parts", parts: node.data.parts };
  if (Array.isArray(node.data.prompt)) return { key: "prompt", parts: node.data.prompt };
  return undefined;
}

function mentionedAssetId(part: unknown): string | undefined {
  if (!part || typeof part !== "object" || !("type" in part) || part.type !== "asset" || !("assetId" in part)) return;
  return typeof part.assetId === "string" ? part.assetId : undefined;
}

function upstreamAssetIndex(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  assetsByNode: ReadonlyMap<string, readonly string[]>,
): (targetId: string) => ReadonlySet<string> {
  const nodeIds = new Set(nodes.map(node => node.id));
  const incoming = new Map<string, string[]>();
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    const sources = incoming.get(edge.target) ?? [];
    sources.push(edge.source);
    incoming.set(edge.target, sources);
  }
  const cache = new Map<string, ReadonlySet<string>>();
  return targetId => {
    const cached = cache.get(targetId);
    if (cached) return cached;
    const visited = new Set([targetId]);
    const queue = [targetId];
    const assetIds = new Set<string>();
    for (let cursor = 0; cursor < queue.length; cursor++) {
      for (const sourceId of incoming.get(queue[cursor]!) ?? []) {
        if (visited.has(sourceId)) continue;
        visited.add(sourceId);
        queue.push(sourceId);
        for (const assetId of assetsByNode.get(sourceId) ?? []) assetIds.add(assetId);
      }
    }
    cache.set(targetId, assetIds);
    return assetIds;
  };
}

/** Remove only mentions whose upstream source was lost by this graph edit. */
export function removeUnavailableAssetMentions(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  previous: { nodes: readonly CanvasNode[]; edges: readonly CanvasEdge[] },
): CanvasNode[] {
  const mentions = (node: CanvasNode) => (promptParts(node)?.parts ?? []).flatMap(part => {
    const id = mentionedAssetId(part);
    return id ? [id] : [];
  });
  const before = upstreamAssetIndex(previous.nodes, previous.edges, new Map(previous.nodes.map(node => [
    node.id, [...nodeAssetIds(node), ...mentions(node)],
  ])));
  // A standalone prompt reference is itself a valid material source. Linked
  // mentions only inherit their source: keeping them as roots would preserve
  // stale references farther down a prompt chain after its material is removed.
  const origins = new Map(nodes.map(node => [node.id, [
    ...nodeAssetIds(node), ...mentions(node).filter(id => !before(node.id).has(id)),
  ]]));
  const after = upstreamAssetIndex(nodes, edges, origins);
  return nodes.map((node) => {
    const prompt = promptParts(node);
    if (!prompt || !prompt.parts.some(part => mentionedAssetId(part))) return node;
    const { key, parts } = prompt;
    const previousAssetIds = before(node.id), availableAssetIds = after(node.id);
    const nextParts = parts.filter(part => {
      const assetId = mentionedAssetId(part);
      return !assetId || !previousAssetIds.has(assetId) || availableAssetIds.has(assetId);
    });
    if (nextParts.length === parts.length) return node;
    return {
      ...node,
      data: {
        ...node.data,
        [key]:
          nextParts.length > 0
            ? nextParts
            : [{ type: "text" as const, text: "" }],
      },
    };
  });
}

function mediaCount(
  assets: readonly AssetView[],
  kind: AssetView["kind"],
): number {
  return assets.filter((asset) => asset.kind === kind).length;
}

function formatSeconds(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function linkedMediaLimitText(
  model: ModelDescriptor | null | undefined,
  assets: readonly AssetView[],
): string | undefined {
  if (!model || mediaCount(assets, "video") === 0) return undefined;
  const limits = model.limits;
  if (limits?.maxInputVideos === 0) return "当前模型不支持视频输入";
  const details = [
    limits?.maxInputVideos !== undefined
      ? `最多 ${limits.maxInputVideos} 个视频`
      : null,
    limits?.maxInputVideoDurationSeconds !== undefined
      ? `单个最长 ${formatSeconds(limits.maxInputVideoDurationSeconds)} 秒`
      : null,
    limits?.maxTotalInputVideoDurationSeconds !== undefined
      ? `合计最长 ${formatSeconds(limits.maxTotalInputVideoDurationSeconds)} 秒`
      : null,
  ].filter((value): value is string => Boolean(value));
  return details.length > 0 ? details.join("，") : undefined;
}

export function validateLinkedMediaInputs(
  model: ModelDescriptor | null | undefined,
  assets: readonly AssetView[],
  durations: MediaDurationMap = {},
  durationReadFailures: Readonly<Record<string, boolean>> = {},
): string[] {
  if (!model || assets.length === 0) return [];
  const limits = model.limits;
  const imageCount = mediaCount(assets, "image");
  const videos = assets.filter((asset) => asset.kind === "video");
  const audioCount = mediaCount(assets, "audio");
  const audios = assets.filter((asset) => asset.kind === "audio");
  const modelName = model.name || model.id;
  const warnings: string[] = [];
  const supportsVideoByKind = model.inputKinds?.some(
    (kind) => kind === "video" || kind === "video[]",
  );

  if (
    videos.length > 0 &&
    (limits?.maxInputVideos === 0 ||
      (model.inputKinds !== undefined && !supportsVideoByKind))
  ) {
    warnings.push(`模型“${modelName}”不支持输入视频，请删除视频连线或更换模型`);
  } else if (
    limits?.maxInputVideos !== undefined &&
    videos.length > limits.maxInputVideos
  ) {
    warnings.push(
      `模型“${modelName}”最多支持 ${limits.maxInputVideos} 个视频，当前连接了 ${videos.length} 个`,
    );
  }

  if (
    limits?.maxInputImages !== undefined &&
    imageCount > limits.maxInputImages
  ) {
    warnings.push(
      `模型“${modelName}”最多支持 ${limits.maxInputImages} 张图片，当前连接了 ${imageCount} 张`,
    );
  }
  if (
    limits?.maxInputAudios !== undefined &&
    audioCount > limits.maxInputAudios
  ) {
    warnings.push(
      `模型“${modelName}”最多支持 ${limits.maxInputAudios} 个音频，当前连接了 ${audioCount} 个`,
    );
  }
  if (
    limits?.maxInputAssets !== undefined &&
    assets.length > limits.maxInputAssets
  ) {
    warnings.push(
      `模型“${modelName}”最多支持 ${limits.maxInputAssets} 个参考素材，当前连接了 ${assets.length} 个`,
    );
  }

  const maxVideoSeconds = limits?.maxInputVideoDurationSeconds;
  if (maxVideoSeconds !== undefined) {
    videos.forEach((asset, index) => {
      const duration = durations[asset.id];
      if (durationReadFailures[asset.id]) {
        warnings.push(
          `无法读取视频 ${index + 1} 的时长，请确认文件可以播放后重试`,
        );
      } else if (duration !== undefined && duration > maxVideoSeconds + 0.05) {
        warnings.push(
          `视频 ${index + 1} 为 ${formatSeconds(duration)} 秒，超过当前模型单个视频最多 ${formatSeconds(maxVideoSeconds)} 秒`,
        );
      }
    });
  }
  const maxAudioSeconds = limits?.maxInputAudioDurationSeconds;
  if (maxAudioSeconds !== undefined) {
    audios.forEach((asset, index) => {
      const duration = durations[asset.id];
      if (durationReadFailures[asset.id]) {
        warnings.push(
          `无法读取音频 ${index + 1} 的时长，请确认文件可以播放后重试`,
        );
      } else if (duration !== undefined && duration > maxAudioSeconds + 0.05) {
        warnings.push(
          `音频 ${index + 1} 为 ${formatSeconds(duration)} 秒，超过当前模型单个音频最多 ${formatSeconds(maxAudioSeconds)} 秒`,
        );
      }
    });
  }
  const maxTotalSeconds = limits?.maxTotalInputVideoDurationSeconds;
  if (
    maxTotalSeconds !== undefined &&
    videos.length > 0 &&
    videos.every((asset) => durations[asset.id] !== undefined)
  ) {
    const total = videos.reduce(
      (sum, asset) => sum + (durations[asset.id] ?? 0),
      0,
    );
    if (total > maxTotalSeconds + 0.05) {
      warnings.push(
        `参考视频合计 ${formatSeconds(total)} 秒，超过当前模型最多 ${formatSeconds(maxTotalSeconds)} 秒`,
      );
    }
  }
  return warnings;
}
