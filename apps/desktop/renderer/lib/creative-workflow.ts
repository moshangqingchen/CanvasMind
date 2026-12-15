import { arePortKindsCompatible, type PortKind } from "@super-canvas/core";
import type { AssetView, CanvasDocument, CanvasEdge } from "../components/types";
import type { CreativeDraft, CreativeMode } from "../components/creative-composer";
import type { CanvasModelSearchCandidate } from "./canvas-model-search";
import { creativeParameterPreview, type CreativeParameterContext } from "./creative-parameter-context";
import { createNode, createAssetInputNode, configureNewGenerationNode, creativeModelChoices } from "./canvas-node-factory";
import { fetchConnections, fetchProjects, uploadAsset } from "./client-api";
import { nextWorkspaceTitle } from "./neural-workspace";

type Connections = Awaited<ReturnType<typeof fetchConnections>>;

function creativeGenerationTarget(mode: CreativeMode, connections: Connections,
  selection?: { connectionId: string; modelId: string }, choices = creativeModelChoices(connections)) {
  const type = mode === "video" ? "video-generation" : "image-generation";
  const choice = selection && choices.find(item => item.nodeType === type &&
    item.connectionId === selection.connectionId && item.model.id === selection.modelId);
  if (selection && !choice) throw new Error("所选连接或型号已更改，请重新选择模型。");
  const node = configureNewGenerationNode(createNode(type, { x: 600, y: 160 }), connections, choice);
  if (!node) throw Object.assign(new Error("请打开「模型配置」添加可用的模型连接，再创建工作流。"), {
    code: "MODEL_SETUP_REQUIRED",
  });
  const resolved = choice ?? choices.find(item => item.nodeType === type &&
    item.connectionId === node.data.connectionId && item.model.id === node.data.model);
  const connection = connections.find(item => item.id === node.data.connectionId);
  if (!resolved || !connection) throw new Error("当前画布默认型号不在可用目录中，请选择创作模型。");
  return { node, resolved, connection };
}

/** A single composer owns this snapshot. Submission always validates against a fresh read. */
export async function loadCreativeCatalog() {
  const connections = await fetchConnections();
  const choices = creativeModelChoices(connections);
  function resolve(mode: CreativeMode, candidate?: CanvasModelSearchCandidate): CreativeParameterContext {
    const { node, resolved, connection } = creativeGenerationTarget(mode, connections,
      candidate && { connectionId: candidate.connectionId, modelId: candidate.model.id }, choices);
    return { key: resolved.key, nodeType: resolved.nodeType, connection, model: resolved.model,
      candidates: choices.filter(item => item.connectionId === connection.id && item.nodeType === resolved.nodeType),
      parameters: node.data.parameters ?? {}, qualityMode: node.data.qualityMode };
  }
  return { connections, choices, resolve };
}

// If one file in a batch fails, a retry may reuse files already archived locally.
const archivedFiles = new WeakMap<File, AssetView>();
export const archivedCreativeAssetId = (file: File) => archivedFiles.get(file)?.id;

/** Canvas creation and direct generation must prepare exactly the same inputs. */
export async function prepareCreativeWorkflow(draft: CreativeDraft, intent: "canvas" | "generate" = "canvas") {
  const connections = await fetchConnections();
  if ((draft.parameters || draft.modelId) && !(draft.connectionId && draft.modelId))
    throw new Error("当前参数缺少对应的模型连接，请重新选择创作模型。");
  const { node: generation, resolved, connection } = creativeGenerationTarget(draft.mode, connections, draft.connectionId && draft.modelId
    ? { connectionId: draft.connectionId, modelId: draft.modelId } : undefined);
  if (draft.parameters) {
    generation.data.parameters = { ...draft.parameters };
    generation.data.qualityMode = draft.qualityMode ?? generation.data.qualityMode;
  }
  if (intent === "generate") {
    // A restored turn or a catalog change during confirmation can bypass the visible form.
    // Recheck the current contract before storing any files or creating a thread.
    const parameters = generation.data.parameters ?? {};
    const { missingHint } = creativeParameterPreview({ ...resolved, connection, candidates: [resolved], parameters },
      parameters, draft.references, draft.prompt);
    if (missingHint) throw new Error(`${missingHint}。尚未提交生成。`);
  }
  const prompt = createNode("prompt", { x: 100, y: 160 });
  prompt.data.parts = [{ type: "text", text: draft.prompt }];
  const hasPrompt = Boolean(draft.prompt.trim());
  const nodes = hasPrompt ? [prompt, generation] : [generation];
  const edges: CanvasEdge[] = hasPrompt ? [{
    id: crypto.randomUUID(), source: prompt.id, sourceHandle: "prompt", target: generation.id, targetHandle: "prompt",
  }] : [];
  let y = hasPrompt ? 430 : 160;
  for (const reference of draft.references) {
    let asset = reference.kind === "asset" ? reference.asset : archivedFiles.get(reference.file);
    if (!asset && reference.kind === "file") {
      asset = await uploadAsset(reference.file);
      archivedFiles.set(reference.file, asset);
    }
    if (!asset || asset.kind === "text") throw new Error("请选择图片、视频或音频作为参考素材。");
    const kind = asset.kind;
    const inputs = generation.data.inputs?.filter(port => arePortKindsCompatible(kind, port.kind as PortKind)) ?? [];
    const target = inputs.find(port => port.multiple || port.kind.endsWith("[]")) ??
      inputs.find(port => !edges.some(edge => edge.targetHandle === port.id));
    if (!target) throw new Error(`当前模型没有可接收「${asset.name}」的参考端口。请调整素材或选择其他模型。`);
    const node = createAssetInputNode(asset, { x: 100, y });
    y += Number(node.style?.height ?? 230) + 48;
    nodes.push(node);
    edges.push({ id: crypto.randomUUID(), source: node.id, sourceHandle: "asset", target: generation.id, targetHandle: target.id });
  }
  const graph: CanvasDocument = { schemaVersion: 1, nodes, edges, viewport: { x: 32, y: 12, zoom: 0.8 } };
  const topic = Array.from(draft.prompt.trim().split(/\r?\n/u)[0] ?? "").slice(0, 48).join("");
  return { graph, topic, label: generation.data.label };
}

export async function createCreativeWorkflow(draft: CreativeDraft) {
  const { graph, topic, label } = await prepareCreativeWorkflow(draft);
  return saveNewCreativeCanvas(graph, topic, label);
}

/** Save a local workflow only. Submitting a generation is always a separate action. */
export async function saveNewCreativeCanvas(graph: CanvasDocument, topic: string, label: string) {
  const title = nextWorkspaceTitle(topic ? `${label} · ${topic}` : label, await fetchProjects());
  const id = crypto.randomUUID();
  const response = await fetch("/api/canvas", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, title, graph }),
  }).catch(async error => {
    // A lost response can follow a successful local commit. Recover that exact project.
    const committed = await fetch(`/api/canvas/${id}`, { cache: "no-store" });
    if (committed.ok) return committed;
    throw error;
  });
  const result = await response.json();
  if (!response.ok || result.id !== id) throw new Error(result.error ?? "创作画布保存失败，请重试。");
  return id;
}
