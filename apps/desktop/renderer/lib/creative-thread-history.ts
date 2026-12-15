import type { JsonObject, WorkflowRunRecord } from "@super-canvas/db";
import type { AssetView } from "../components/types";
import type { CreativeThreadSummary, CreativeTurn } from "./creative-thread";
import { publicRunSnapshot, redactPublicText, repository, safeJsonObject } from "./server";

const privateField = /^(?:__.*|authorization|headers?|cookies?|.*secret.*|.*credential.*|.*password.*|(?:access|refresh|auth)?[-_]?token|(?:api|private)[-_]?key|signature|providerTask|historicalInputs)$/iu;

function publicParameter(value: unknown): unknown {
  if (typeof value === "string") return redactPublicText(value);
  if (Array.isArray(value)) return value.map(publicParameter);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !privateField.test(key))
    .map(([key, item]) => [key, publicParameter(item)]));
}

// Generation nodes may hold frozen connection secrets. Extract only composer
// fields, never return a raw node, provider payload or private asset metadata.
export function creativeGraph(graph: JsonObject) {
  const nodes = (Array.isArray(graph.nodes) ? graph.nodes : []).map(safeJsonObject).map(node => {
    const data = safeJsonObject(node.data);
    return { id: node.id, type: data.nodeType ?? node.type, data };
  });
  const targets = nodes.filter(node => node.type === "image-generation" || node.type === "video-generation");
  const target = targets[0];
  if (!target || targets.length !== 1 || typeof target.id !== "string") return null;
  const sources = new Map(nodes.filter(node => node !== target).map(node => [node.id, node]));
  const edges = (Array.isArray(graph.edges) ? graph.edges : []).map(safeJsonObject);
  let prompt: string | undefined;
  const assetIds: string[] = [];
  for (const edge of edges) {
    const node = sources.get(edge.source);
    if (!node || edge.target !== target.id) return null;
    sources.delete(edge.source);
    if (node.type === "prompt" && prompt === undefined && Array.isArray(node.data.parts)) {
      const parts = node.data.parts.map(safeJsonObject);
      if (parts.some(part => part.type !== "text" || typeof part.text !== "string")) return null;
      prompt = parts.map(part => part.text).join("");
    } else if (node.type === "asset-input" && typeof node.data.assetId === "string" && node.data.assetId.trim()) {
      assetIds.push(node.data.assetId);
    } else return null;
  }
  if (sources.size || (!prompt?.trim() && !assetIds.length)) return null;
  const { connectionId, model, qualityMode, parameters } = target.data;
  if (typeof connectionId !== "string" || !connectionId.trim() || typeof model !== "string" || !model.trim()) return null;
  return {
    nodeId: target.id, assetIds,
    draft: {
      mode: target.type === "video-generation" ? "video" as const : "image" as const,
      prompt: redactPublicText(prompt ?? ""), connectionId, modelId: model,
      parameters: safeJsonObject(publicParameter(parameters)),
      ...(qualityMode === "highest" || qualityMode === "custom" ? { qualityMode } : {}),
    } satisfies Omit<CreativeTurn["draft"], "files" | "assets" | "references">,
  };
}

async function assetsInOrder(ids: readonly string[], owner?: { runId: string; nodeId: string }): Promise<AssetView[]> {
  const records = await Promise.all(ids.map(id => repository.getAsset(id)));
  return records.flatMap(asset => {
    if (!asset || asset.deleted || asset.kind === "text" || asset.metadata.purpose === "supplier-verification") return [];
    if (owner && ((asset.metadata.runId !== undefined && asset.metadata.runId !== owner.runId) ||
        (asset.metadata.nodeId !== undefined && asset.metadata.nodeId !== owner.nodeId))) return [];
    const { id, kind, name, size, mimeType, storageKey, createdAt } = asset;
    const metadata = Object.fromEntries(Object.entries(asset.metadata).filter(([key, value]) =>
      ["width", "height", "duration", "durationSeconds", "durationMs", "outputIndex"].includes(key) && typeof value === "number"));
    return [{ id, kind, name: redactPublicText(name), size, mimeType, storageKey, createdAt, metadata }];
  });
}

export async function creativeTurn(run: WorkflowRunRecord): Promise<CreativeTurn | null> {
  const graph = creativeGraph(run.revisionGraph);
  if (!graph) return null;
  const nodes = await repository.listNodeRuns(run.id);
  const snapshot = publicRunSnapshot({ run, nodes }, true);
  if (!snapshot) return null;
  // Input nodes also have outputAssetIds. Only the generator of this exact
  // run owns its results, even when another turn reuses the same node IDs.
  const outputIds = nodes.filter(node => node.workflowRunId === run.id && node.nodeId === graph.nodeId)
    .flatMap(node => node.outputAssetIds);
  const [assets, outputs] = await Promise.all([assetsInOrder(graph.assetIds),
    assetsInOrder([...new Set(outputIds)], { runId: run.id, nodeId: graph.nodeId })]);
  return {
    snapshot, outputs,
    ...(assets.length < graph.assetIds.length ? { missingReferenceCount: graph.assetIds.length - assets.length } : {}),
    draft: { ...graph.draft, files: [], assets,
      references: assets.map(asset => ({ kind: "asset", key: "asset:" + asset.id, asset })) },
  };
}

export async function creativeThreadSummaries(): Promise<CreativeThreadSummary[]> {
  const threads = (await repository.listCreativeThreadHeaders())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return threads.map(({ id, title, updatedAt, revision, coverAssetId }) => ({
    id, title: redactPublicText(title), updatedAt, revision, ...(coverAssetId ? { coverAssetId } : {}),
  }));
}
