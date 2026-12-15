import { arePortKindsCompatible, createConnectionCycleCheck, getEdgeTargetPortId, resolveNodePort, type PortKind } from "@super-canvas/core";
import type { Connection } from "@xyflow/react";
import type { CanvasEdge, CanvasNode } from "../components/types";
import { indexCanvasGraph, type CanvasGraphIndex } from "../features/canvas/document/graph-index";

export interface BatchConnectionSource {
  nodeId: string;
  handleId: string;
  kind: PortKind;
}

export type ConnectionSkipReason = "incompatible" | "cycle" | "duplicate" | "occupied" | "limit";

export function checkCanvasConnection(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], connection: Connection) {
  return createCanvasConnectionChecker(indexCanvasGraph(nodes, edges)).check(connection);
}

/** Lazily resolve the selected model's input ports once per target. No graph
 * clones, model scans or adjacency rebuilds per prospective input handle. */
export function createCanvasConnectionChecker(
  graph: CanvasGraphIndex, inputsForNode?: (node: CanvasNode) => CanvasNode["data"]["inputs"],
) {
  const targets = new Map<string, CanvasNode>();
  let cycle: ReturnType<typeof createConnectionCycleCheck> | undefined;
  let batchTarget: string | undefined;
  const addedSources = new Set<string>(), addedInputs = new Map<string, number>();
  const targetFor = (id: string) => {
    const original = graph.nodeById.get(id);
    if (!original || !inputsForNode) return original;
    const cached = targets.get(id);
    if (cached) return cached;
    const target = { ...original, data: { ...original.data, inputs: inputsForNode(original) } };
    targets.set(id, target);
    return target;
  };
  const check = (connection: Connection) => {
    const source = graph.nodeById.get(connection.source), target = targetFor(connection.target);
    const incoming = graph.incomingEdges.get(connection.target) ?? [];
    // React Flow permits an omitted visual node type; core requires one. Keep
    // all declared ports while adapting that optional presentation field.
    const sourceDefinition = source ? { ...source, type: source.type ?? "workflow" } : undefined;
    const targetDefinition = target ? { ...target, type: target.type ?? "workflow" } : undefined;
    const sourceKind = sourceDefinition ? resolveNodePort(sourceDefinition, "output", connection.sourceHandle ?? undefined)?.kind : undefined;
    const targetPort = targetDefinition ? resolveNodePort(targetDefinition, "input", connection.targetHandle ?? undefined) : undefined;
    const targetKind = targetPort?.kind;
    const maximum = targetPort?.maxConnections ??
      (targetPort?.multiple === true || targetKind?.endsWith("[]") ? Infinity : 1);
    let code: ConnectionSkipReason | undefined;
    let reason = "";
    if (!source || !target || !targetDefinition || !sourceKind || !targetKind || !arePortKindsCompatible(sourceKind, targetKind)) {
      code = "incompatible";
      reason = `不能连接 ${sourceKind ?? "?"} → ${targetKind ?? "?"}`;
    } else if ((cycle ??= createConnectionCycleCheck(graph))(connection.source, connection.target)) {
      code = "cycle";
      reason = "这条连线会形成循环，画布只支持无环工作流";
    } else if (addedSources.has(connection.source) || incoming.some(edge => edge.source === connection.source)) {
      code = "duplicate";
      reason = "同一图片只能连接目标节点的一个接口";
    } else if (Number.isFinite(maximum) && incoming.filter(edge =>
      resolveNodePort(targetDefinition, "input", getEdgeTargetPortId(edge))?.id === targetPort?.id).length +
        (addedInputs.get(targetPort!.id) ?? 0) >= maximum) {
      code = "occupied";
      reason = `${targetPort?.label ?? targetPort?.id} 最多连接 ${maximum} 个上游节点`;
    }
    return { valid: !code, source, target, sourceKind, targetKind, targetPort, reason, code };
  };
  return {
    check,
    inputs: (node: CanvasNode) => targetFor(node.id)?.data.inputs,
    /** All planned edges end at one target, so they cannot extend a path
     * starting at that target. Only duplicate and occupancy checks change. */
    acceptForBatch(source: string, target: string, port: string) {
      if (batchTarget !== undefined && batchTarget !== target) throw new Error("批量连接的目标节点发生变化");
      batchTarget = target;
      addedSources.add(source);
      addedInputs.set(port, (addedInputs.get(port) ?? 0) + 1);
    },
  };
}

/** Rows use half the first card's height as tolerance, then read left to right. */
export function readingOrderCanvasNodes(nodes: readonly CanvasNode[]): CanvasNode[] {
  const pending = [...nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x || a.id.localeCompare(b.id));
  const ordered: CanvasNode[] = [];
  while (pending.length) {
    const first = pending.shift()!;
    const tolerance = (first.measured?.height ?? first.height ?? (Number(first.style?.height) || 240)) / 2;
    const row = [first];
    while (pending[0] && pending[0].position.y - first.position.y <= tolerance) row.push(pending.shift()!);
    ordered.push(...row.sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id)));
  }
  return ordered;
}

export function batchOutputSources(nodes: readonly CanvasNode[]): BatchConnectionSource[] {
  if (nodes.length < 2) return [];
  const byKind = new Map<PortKind, BatchConnectionSource[]>();
  for (const node of readingOrderCanvasNodes(nodes)) {
    const kinds = new Set<string>();
    for (const port of node.data.outputs ?? []) {
      if (kinds.has(port.kind)) continue;
      kinds.add(port.kind);
      const kind = port.kind as PortKind;
      const entries = byKind.get(kind) ?? [];
      entries.push({ nodeId: node.id, handleId: port.id, kind });
      byKind.set(kind, entries);
    }
  }
  return [...byKind.values()].sort((a, b) => b.length - a.length)[0]?.filter((_, _index, all) => all.length >= 2) ?? [];
}

/** The batch handle is hidden during a node drag; skip its layout until release. */
export function batchOutputPresentation(
  nodes: readonly CanvasNode[],
  interacting: boolean,
  dimensions: (node: CanvasNode) => { width: number; height: number },
) {
  const bounds = { x: 0, y: 0, width: 0, height: 0 };
  if (interacting || nodes.length < 2) return { sources: [] as BatchConnectionSource[], bounds };
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const node of nodes) {
    const size = dimensions(node);
    left = Math.min(left, node.position.x); top = Math.min(top, node.position.y);
    right = Math.max(right, node.position.x + size.width); bottom = Math.max(bottom, node.position.y + size.height);
  }
  return { sources: batchOutputSources(nodes), bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}

export function planBatchConnections(options: {
  sources: readonly BatchConnectionSource[];
  targetId: string;
  targetHandle: string;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  maxInputImages?: number;
}) {
  const { sources, targetId, targetHandle, nodes, maxInputImages } = options;
  const graph = indexCanvasGraph(nodes, options.edges);
  const { nodeById } = graph;
  const checker = createCanvasConnectionChecker(graph);
  const sourceById = new Map(sources.map(source => [source.nodeId, source]));
  const orderedSources = readingOrderCanvasNodes(sources.flatMap(source => nodeById.get(source.nodeId) ? [nodeById.get(source.nodeId)!] : []))
    .map(node => sourceById.get(node.id)!);
  orderedSources.push(...sources.filter(source => !nodeById.has(source.nodeId)));
  const edges: CanvasEdge[] = [];
  const skipped: Array<{ source: BatchConnectionSource; reason: ConnectionSkipReason }> = [];
  const imageAssets = new Set<string>();
  const addImages = (node: CanvasNode | undefined, handle: string | null | undefined) => {
    if (!node) return;
    const port = node.data.outputs?.find(port => port.id === handle) ?? (!handle ? node.data.outputs?.[0] : undefined);
    if (port?.kind !== "image" && port?.kind !== "image[]") return;
    const ids = [node.data.assetId, ...(node.data.lastOutputAssetIds ?? [])].filter((id): id is string => typeof id === "string");
    for (const id of ids.length ? ids : [node.id]) imageAssets.add(id);
  };
  for (const edge of options.edges) if (edge.target === targetId) addImages(nodeById.get(edge.source), edge.sourceHandle);
  for (const source of orderedSources) {
    const connection = { source: source.nodeId, sourceHandle: source.handleId, target: targetId, targetHandle };
    const check = checker.check(connection);
    if (!check.valid) { skipped.push({ source, reason: check.code! }); continue; }
    const before = new Set(imageAssets);
    addImages(check.source, source.handleId);
    if (maxInputImages !== undefined && imageAssets.size > before.size && imageAssets.size > maxInputImages) {
      imageAssets.clear(); for (const id of before) imageAssets.add(id);
      skipped.push({ source, reason: "limit" }); continue;
    }
    checker.acceptForBatch(source.nodeId, targetId, check.targetPort!.id);
    edges.push({ ...connection, id: `batch-${source.nodeId}-${targetId}-${edges.length}`, type: "smoothstep" });
  }
  return { edges, skipped };
}

export function batchConnectionSummary(count: number, label: string, skipped: readonly { reason: ConnectionSkipReason }[], limit?: number): string {
  const labels: Record<ConnectionSkipReason, string> = { incompatible: "类型不兼容", cycle: "形成循环", duplicate: "已连接", occupied: "输入端口连接数已满", limit: `超出参考图上限（最多 ${limit} 张）` };
  const counts = new Map<ConnectionSkipReason, number>();
  for (const item of skipped) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  return `已连接 ${count} 个素材到「${label}」${skipped.length ? `；跳过 ${skipped.length} 个：${[...counts].map(([reason, total]) => `${labels[reason]} ${total}`).join("、")}` : ""}`;
}
