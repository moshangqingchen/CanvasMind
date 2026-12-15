type ReferenceNode = { id: string; data: { assetId?: string; lastOutputAssetIds?: readonly string[]; parts?: readonly { type: string; assetId?: string }[] } };
type ReferenceEdge = { source: string; target: string };
export interface UpstreamAssetIndex { nodeIds: readonly string[]; get(nodeId: string): readonly string[] }

/** Status, layout, text and model changes do not invalidate graph reachability. */
export function createUpstreamAssetIndexCache() {
  let previousKey = "";
  let previous: UpstreamAssetIndex | undefined;
  return (nodes: readonly ReferenceNode[], edges: readonly ReferenceEdge[]): UpstreamAssetIndex => {
    const refs = nodes.map(node => [node.id, [...new Set([
      ...(node.data.assetId ? [node.data.assetId] : []), ...(node.data.lastOutputAssetIds ?? []),
      ...(node.data.parts ?? []).flatMap(part => part.type === "asset" && part.assetId ? [part.assetId] : []),
    ])]] as const);
    const key = JSON.stringify([refs, edges.map(edge => [edge.source, edge.target])]);
    if (previous && previousKey === key) return previous;
    const assetsByNode = new Map(refs);
    const incoming = new Map<string, string[]>();
    for (const edge of edges) { const sources = incoming.get(edge.target) ?? []; sources.push(edge.source); incoming.set(edge.target, sources); }
    const resolved = new Map<string, readonly string[]>();
    previousKey = key;
    previous = { nodeIds: nodes.map(node => node.id), get(nodeId) {
      const cached = resolved.get(nodeId);
      if (cached) return cached;
      const seen = new Set<string>();
      const queue = [nodeId];
      const result = new Set<string>();
      for (let cursor = 0; cursor < queue.length; cursor++) {
        for (const source of incoming.get(queue[cursor]!) ?? []) {
          if (seen.has(source)) continue;
          seen.add(source); queue.push(source);
          for (const assetId of assetsByNode.get(source) ?? []) result.add(assetId);
        }
      }
      const value = [...result]; resolved.set(nodeId, value); return value;
    } };
    return previous;
  };
}
