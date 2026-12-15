import type { AssetView, CanvasDocument, CanvasNode } from "../components/types";
import type { CreativeTurn } from "./creative-thread";
import { archivedCreativeAssetId, prepareCreativeWorkflow, saveNewCreativeCanvas } from "./creative-workflow";
import { fetchAssetsByIds } from "./asset-pages";
import { positiveDimension } from "./canvas-node-factory";
import { createGeneratedResultNode, nodeDimensions, syncGeneratedResultEdges } from "../features/canvas/document/result-graph";
import { canvasDraftRecovery, readCanvasDraft } from "./canvas-drafts";
import { fetchCanvas, saveCanvas } from "./client-api-canvas";
import { generationDetailsFromRun } from "./result-provenance";

function outputNode(turn: CreativeTurn) {
  const { nodes } = turn.snapshot;
  return nodes.find(node => node.request?.model && node.outputAssetIds.length > 0)
    ?? nodes.find(node => turn.outputs.some(asset => node.outputAssetIds.includes(asset.id)));
}

/** A partial conversion can silently change the intent of the next run. */
export function conversionProblem(turn: CreativeTurn) {
  if (turn.missingReferenceCount) return "原参考素材有缺失，请先补齐后再转为画布。";
  if (!turn.draft.connectionId || !turn.draft.modelId) return "缺少原始线路或型号，无法还原这次生成。";
  if (!turn.outputs.length) return "尚未读到结果文件。";
  const node = outputNode(turn);
  if (!node || node.outputAssetIds.some(id => !turn.outputs.some(asset => asset.id === id)) ||
      turn.outputs.some(asset => !node.outputAssetIds.includes(asset.id) || asset.kind !== turn.draft.mode))
    return "成品与原始生成记录不完整，请重新读取对话。";
  if (node.status !== "succeeded") return "请等本轮生成完成后再转为画布。";
}

/** Only the whitelisted historical request belongs on the result, never live credentials or a task payload. */
export function withCreativeResults(graph: CanvasDocument, turn: CreativeTurn): CanvasDocument {
  const problem = conversionProblem(turn);
  if (problem) throw new Error(problem);
  const { draft, snapshot: { run }, outputs } = turn;
  const node = outputNode(turn)!;
  const request = node.request;
  const source = graph.nodes.find(item => item.data.nodeType === draft.mode + "-generation");
  const output = source?.data.outputs?.find(item => item.kind === draft.mode || item.kind === draft.mode + "[]");
  if (!source || !output || source.data.model !== draft.modelId || source.data.connectionId !== draft.connectionId)
    throw new Error("工作流与原始模型或输出类型不一致，未保存画布。");
  const assets = new Map(outputs.map(asset => [asset.id, asset]));
  let top = source.position.y;
  const results = node.outputAssetIds.map((assetId, index) => {
    const asset = assets.get(assetId)!;
    const result = createGeneratedResultNode(source, run.id, draft.mode, index, "succeeded", assetId,
      undefined, [], [{ type: "text", text: draft.prompt }]);
    const width = positiveDimension(asset.metadata.width);
    const originalHeight = positiveDimension(asset.metadata.height);
    const aspect = width && originalHeight ? width / originalHeight : result.data.mediaAspectRatio ?? 1;
    const height = Math.min(760, Math.max(130, 320 / aspect));
    result.position = { x: source.position.x + 540, y: top };
    result.style = { width: 320, height };
    top += height + 56;
    result.data = {
      ...result.data,
      mediaAspectRatio: aspect, generatedCreatedAt: run.createdAt,
      generatedDetails: generationDetailsFromRun(node),
      generatedProvider: request?.provider ?? source.data.provider, generatedSupplier: request?.supplier,
      generatedConnectionId: request?.connectionId ?? draft.connectionId, generatedConnectionName: request?.connectionName,
      generatedGroup: request?.modelGroup, generatedModel: request?.model ?? draft.modelId,
      generatedParameters: request?.parameters,
      creativeThreadId: run.canvasId, creativeSourceNodeId: node.nodeId,
    };
    return result;
  });
  const nodes = [...graph.nodes.map(item => item === source ? { ...source, data: {
      ...source.data, materializedOutputAssetIds: [...node.outputAssetIds], lastOutputAssetIds: [...node.outputAssetIds],
      lastOutputRunId: run.id, lastOutputCreatedAt: run.createdAt, assetKind: draft.mode,
    } } : item), ...results];
  const screenWidth = typeof window === "undefined" ? 1440 : window.innerWidth;
  return {
    ...graph, nodes, edges: syncGeneratedResultEdges(nodes, graph.edges),
    viewport: { x: 0, y: 0, zoom: Math.min(.76, Math.max(.35, (screenWidth - 80) / 1480)) },
  };
}

function rightEdge(node: CanvasNode) {
  return node.position.x + nodeDimensions(node).width;
}

/** Append as a separate branch. Preserve the target's viewport, drawings and every pre-existing object. */
export function appendCreativeGraph(target: CanvasDocument, branch: CanvasDocument): CanvasDocument {
  if (target.nodes.length + branch.nodes.length > 1000 || target.edges.length + branch.edges.length > 5000)
    throw new Error("目标画布空间不足，请选择其他画布或新建画布。");
  const identifiers = new Set([...target.nodes, ...target.edges].map(item => item.id));
  for (const item of [...branch.nodes, ...branch.edges]) {
    if (identifiers.has(item.id)) throw new Error("画布条目标识冲突，请重新加入。");
    identifiers.add(item.id);
  }
  let right = Math.max(...target.nodes.map(rightEdge));
  for (const stroke of target.drawings ?? []) {
    for (const point of stroke.points) right = Math.max(right, point.x + stroke.width);
  }
  const left = Math.min(...branch.nodes.map(n => n.position.x));
  const offset = Number.isFinite(right) ? right + 140 - left : 0;
  return {
    ...target,
    nodes: [...target.nodes, ...branch.nodes.map(node => ({
      ...node, position: { x: node.position.x + offset, y: node.position.y },
    }))],
    edges: [...target.edges, ...branch.edges],
  };
}

async function verifyAssets(turn: CreativeTurn) {
  const references = turn.draft.references.map(ref => {
    const id = ref.kind === "file" ? archivedCreativeAssetId(ref.file) : ref.asset.id;
    if (!id) throw new Error("尚未读到原参考素材，请重新读取对话。");
    return id;
  });
  const ids = [...references, ...turn.outputs.map(asset => asset.id)];
  const available = new Map((await fetchAssetsByIds(ids)).map(asset => [asset.id, asset]));
  function get(id: string): AssetView {
    const asset = available.get(id);
    if (!asset || asset.kind === "text" || asset.metadata.purpose === "supplier-verification")
      throw new Error("原参考素材或成品已不可用，未保存画布。");
    return asset;
  }
  const assets = references.map(get);
  const outputs = turn.outputs.map(item => {
    const asset = get(item.id);
    if (asset.kind !== item.kind || (asset.metadata.runId !== undefined && asset.metadata.runId !== turn.snapshot.run.id) ||
        (asset.metadata.nodeId !== undefined && asset.metadata.nodeId !== outputNode(turn)?.nodeId))
      throw new Error("成品来源与原任务不符，未保存画布。");
    return asset;
  });
  return { ...turn, outputs, draft: { ...turn.draft, files: [], assets,
    references: assets.map(asset => ({ kind: "asset" as const, key: "asset:" + asset.id, asset })) } };
}

export async function transferCreativeTurn(turn: CreativeTurn, targetId?: string): Promise<string> {
  const problem = conversionProblem(turn);
  if (problem) throw new Error(problem);
  if (targetId !== undefined && (!targetId.trim() || targetId.startsWith("creative-thread-")))
    throw new Error("请选择一个可编辑的画布。");
  const verified = await verifyAssets(turn);
  const { graph, label, topic } = await prepareCreativeWorkflow(verified.draft);
  const branch = withCreativeResults(graph, verified);
  if (!targetId) return saveNewCreativeCanvas(branch, topic, label);

  const target = await fetchCanvas(targetId);
  if (target.id !== targetId || !Number.isSafeInteger(target.revision) || target.revision < 1)
    throw new Error("无法核对目标画布的版本，请重新选择。");
  const recovery = canvasDraftRecovery(await readCanvasDraft(targetId), target);
  if (recovery === "recover" || recovery === "conflict")
    throw new Error("目标画布还有未保存的草稿，请打开画布处理后再加入。");
  const combined = appendCreativeGraph(target.graph, branch);
  await saveCanvas(target.id, combined, target.title, target.revision);
  return target.id;
}
