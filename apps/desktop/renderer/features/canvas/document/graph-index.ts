import type { AssetView, CanvasEdge, CanvasNode } from "../../../components/types";

type PortCounts = { input: Record<string, number>; output: Record<string, number> };

/** The graph's incoming edge order is the persisted reference numbering.
 * Parking the lookup here keeps rendering and connection previews in sync. */
export function indexCanvasGraph(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[]) {
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const incomingEdges = new Map<string, CanvasEdge[]>();
  const portCounts = new Map<string, PortCounts>();
  const count = (id: string, direction: keyof PortCounts, handle: string | null | undefined) => {
    if (!handle) return;
    let ports = portCounts.get(id);
    if (!ports) {
      ports = { input: Object.create(null), output: Object.create(null) };
      portCounts.set(id, ports);
    }
    ports[direction][handle] = (ports[direction][handle] ?? 0) + 1;
  };
  for (const edge of edges) {
    count(edge.source, "output", edge.sourceHandle ?? nodeById.get(edge.source)?.data.outputs?.[0]?.id);
    count(edge.target, "input", edge.targetHandle ?? nodeById.get(edge.target)?.data.inputs?.[0]?.id);
    const incoming = incomingEdges.get(edge.target);
    if (incoming) incoming.push(edge);
    else incomingEdges.set(edge.target, [edge]);
  }
  return { nodes, edges, nodeById, incomingEdges, portCounts };
}

export type CanvasGraphIndex = ReturnType<typeof indexCanvasGraph>;

/** One immutable asset page and graph snapshot. Run progress and selection
 * changes can reuse these arrays without traversing every edge again. */
export function indexLinkedAssets(index: CanvasGraphIndex, assetById: ReadonlyMap<string, AssetView>) {
  const resolved = new Map<string, AssetView[]>();
  return (nodeId: string): AssetView[] => {
    const cached = resolved.get(nodeId);
    if (cached) return cached;
    const seen = new Set<string>(), linked: AssetView[] = [];
    for (const edge of index.incomingEdges.get(nodeId) ?? []) {
      const source = index.nodeById.get(edge.source);
      if (!source) continue;
      for (const id of [source.data.assetId, ...(source.data.lastOutputAssetIds ?? [])]) {
        if (typeof id !== "string" || seen.has(id)) continue;
        const asset = assetById.get(id);
        if (!asset || asset.kind === "text") continue;
        seen.add(id);
        linked.push(asset);
      }
    }
    resolved.set(nodeId, linked);
    return linked;
  };
}
