import { cliConnectionReady } from "./cli-connections";
import { resolveModelParameters } from "@super-canvas/providers/cli-contracts";
import { cliInputPorts, cliOperationForNode } from "./cli-input-ports";
import { buildCanvasModelSearchCandidates, type CanvasModelSearchCandidate } from "./canvas-model-search";
import { type PortKind, type PromptPart } from "@super-canvas/core";
import type { ModelDescriptor } from "@super-canvas/providers";
import { getCachedModels, type ProviderConnectionView } from "./client-api";
import { CANGYUAN_ALL_MODELS_GROUP, CANGYUAN_IMAGE_4K_MODEL, isCangyuanImagePreset } from "./provider-presets";
import { providerConnectionGroup, providerConnectionSupplierKey, providerConnectionUsage } from "./provider-connection-options";
import { weAiImageGenerationDefault } from "./new-image-generation-default";
import { withCurrentImageRequestParameters } from "./image-request-parameters";
import { preferredConnectionModel, runnableConnectionModels } from "./node-connection-selection";
import { type GenerationNodeType } from "./graph-ui";
import {
  modelDescriptorsFromConnectionConfig,
  parameterDescriptorsFor,
  parametersWithDefaults,
} from "./model-parameters";
import { weAiCanvasModelDescriptors, weAiCanvasModelDescriptorsFromSavedScan } from "./weai-catalog";
import type { AssetView, CanvasNode, CanvasNodeData } from "../components/types";

export const port = (
  id: string,
  kind: PortKind,
  label: string,
  required = false,
  multiple = false,
) => ({ id, kind, label, required, multiple });

export function createNode(
  type: string,
  position: { x: number; y: number },
): CanvasNode {
  const base: CanvasNodeData = {
    nodeType: type,
    label:
      type === "asset-input"
        ? "素材输入"
        : type === "prompt"
          ? "Prompt"
          : type === "image-generation"
            ? "图片生成"
            : type === "video-generation"
              ? "视频生成"
              : type === "music-generation" ? "音乐生成" : "结果预览",
  };
  if (type === "asset-input")
    Object.assign(base, {
      description: "选择一个图片、视频或音频素材",
      assetKind: "image",
      outputs: [port("asset", "image", "素材")],
    });
  if (type === "prompt")
    Object.assign(base, {
      parts: [
        {
          type: "text",
          text: "",
        } satisfies PromptPart,
      ],
      outputs: [port("prompt", "text", "提示词")],
    });
  if (type === "image-generation")
    Object.assign(base, {
      provider: "fake",
      model: "fake-image-v1",
      parts: [{ type: "text", text: "" } satisfies PromptPart],
      inputs: [
        port("prompt", "text", "Prompt", false),
        port("references", "image[]", "参考图", false, true),
      ],
      outputs: [port("images", "image", "图片")],
      parameters: { size: "1024x1024", quality: "high", n: 1 },
    });
  if (type === "video-generation")
    Object.assign(base, {
      provider: "fake",
      model: "fake-video-v1",
      parts: [{ type: "text", text: "" } satisfies PromptPart],
      inputs: [
        port("prompt", "text", "Prompt", false),
        port("firstFrame", "image", "首帧", false),
        port("lastFrame", "image", "尾帧", false),
        port("references", "image[]", "参考图", false, true),
        port("referenceVideos", "video[]", "参考视频", false, true),
        port("referenceAudios", "audio[]", "参考音频", false, true),
      ],
      outputs: [port("video", "video", "视频")],
      parameters: { duration: 5, ratio: "1280:720" },
    });

  if (type === "preview")
    Object.assign(base, {
      inputs: [
        // Preview accepts both a single artifact and an artifact array. The
        // core port rules coerce single outputs into these array inputs, while
        // keeping fan-in available for multi-output providers.
        port("image", "image[]", "图片", false, true),
        port("video", "video[]", "视频", false, true),
        port("audio", "audio[]", "音频", false, true),
      ],
    });
  return {
    id: `${type}-${crypto.randomUUID().slice(0, 8)}`,
    type: "workflow",
    position,
    style:
      type === "image-generation" || type === "video-generation" || type === "music-generation"
        ? { width: 420, height: 210 }
        : type === "prompt"
          ? { width: 360, height: 210 }
          : type === "asset-input" || type === "preview"
            ? { width: 300, height: 230 }
            : undefined,
    data: base,
  };
}

export function createAssetInputNode(
  asset: AssetView,
  position: { x: number; y: number },
): CanvasNode {
  const node = createNode("asset-input", position);
  node.data = {
    ...node.data,
    label: asset.name,
    description: "固定引用素材库中的不可变素材 ID",
    assetId: asset.id,
    assetKind:
      asset.kind === "video"
        ? "video"
        : asset.kind === "audio"
          ? "audio"
          : "image",
    outputs: [
      port(
        "asset",
        asset.kind === "video"
          ? "video"
          : asset.kind === "audio"
            ? "audio"
            : "image",
        asset.kind === "video"
          ? "视频"
          : asset.kind === "audio"
            ? "音频"
            : "图片",
      ),
    ],
  };
  const width = positiveDimension(asset.metadata.width, asset.metadata.originalWidth);
  const height = positiveDimension(asset.metadata.height, asset.metadata.originalHeight);
  if (width && height && asset.kind !== "audio") setImportedNodeAspectRatio(node, width / height);
  return node;
}

export function setImportedNodeAspectRatio(node: CanvasNode, ratio: number) {
  node.style = { ...node.style, width: 300, height: Math.min(760, Math.max(230, 300 / ratio + 82)) };
  node.data = { ...node.data, mediaAspectRatio: ratio };
}

export function positiveDimension(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export function defaultModelForConnection(
  connection: ProviderConnectionView | undefined,
): string | undefined {
  const direct = connection?.config.defaultModel;
  return typeof direct === "string" && direct.trim()
    ? direct.trim()
    : undefined;
}

export function verifiedWeAiModelDescriptorsForConnection(
  connection: ProviderConnectionView,
): ModelDescriptor[] {
  if (
    connection.provider === "weai" &&
    providerConnectionSupplierKey(connection) === "weai"
  ) {
    return weAiCanvasModelDescriptors(
      providerConnectionGroup(connection),
      connection.config.protocol,
      connection.config.defaultModel,
    );
  }
  return [];
}

export function modelDescriptorsForConnection(
  connection: ProviderConnectionView,
): ModelDescriptor[] {
  if (connection.config.supplierArchived === true || ["empty", "unauthorized"].includes(String(connection.config.modelScanStatus))) return [];
  if (Array.isArray(connection.config.modelCatalogModels)) return withCurrentImageRequestParameters(connection, modelDescriptorsFromConnectionConfig(connection.config));
  if (
    connection.provider === "weai" &&
    providerConnectionSupplierKey(connection) === "weai"
  ) {
    const saved = weAiCanvasModelDescriptorsFromSavedScan(connection.config);
    if (saved) return withCurrentImageRequestParameters(connection, saved);
  }
  const verified = verifiedWeAiModelDescriptorsForConnection(connection);
  if (verified.length > 0) return verified;
  return withCurrentImageRequestParameters(connection, modelDescriptorsFromConnectionConfig(connection.config));
}

export function modelForConnectionAndNode(
  connection: ProviderConnectionView,
  nodeType: "image-generation" | "video-generation" | "music-generation",
  preferredId?: string,
): ModelDescriptor | null {
  return preferredConnectionModel(runnableConnectionModels(modelDescriptorsForConnection(connection), nodeType), preferredId);
}

export function connectionIsConfigured(connection: ProviderConnectionView): boolean {
  if (connection.provider === "cli") return cliConnectionReady(connection);
  if (connection.apiKeyUsable ?? connection.apiKeySet) return true;
  const connector = connection.config.connector;
  if (!connector || typeof connector !== "object" || Array.isArray(connector))
    return false;
  const auth = (connector as Record<string, unknown>).auth;
  return Boolean(
    auth &&
    typeof auth === "object" &&
    !Array.isArray(auth) &&
    (auth as Record<string, unknown>).type === "none",
  );
}

/** Offer only the local model inventory associated with the selected connection. */
export function creativeModelChoices(connections: readonly ProviderConnectionView[]) {
  return buildCanvasModelSearchCandidates(connections, connectionIsConfigured, connection => {
    const cached = getCachedModels(connection.id);
    return cached ? withCurrentImageRequestParameters(connection, cached) : modelDescriptorsForConnection(connection);
  });
}

function newGenerationConnectionPriority(
  connection: ProviderConnectionView,
  nodeType: "image-generation" | "video-generation" | "music-generation",
): number {
  if (providerConnectionUsage(connection) === "disabled") return -1;
  if (!connectionIsConfigured(connection)) return -1;
  if (
    nodeType === "image-generation" &&
    isCangyuanImagePreset(connection.config.preset)
  ) {
    if (connection.config.modelGroup === CANGYUAN_ALL_MODELS_GROUP) return 100;
    if (connection.config.modelGroup === "IMAGE") return 80;
    return 60;
  }
  return 0;
}

function generationNodeWithModel(
  node: CanvasNode,
  nodeType: GenerationNodeType,
  connection: ProviderConnectionView,
  model: ModelDescriptor,
  parameters = connection.provider === "cli"
    ? resolveModelParameters(model, {}, cliOperationForNode(nodeType, false)).parameters
    : parametersWithDefaults(parameterDescriptorsFor(nodeType, connection.provider, model)),
): CanvasNode {
  return {
    ...node,
    data: {
      ...node.data,
      provider: connection.provider,
      connectionId: connection.id,
      model: model.id,
      qualityMode: connection.provider === "cli" ? undefined : "highest",
      inputs: generationInputsForModel(nodeType, model, node.data.inputs),
      parameters,
    },
  };
}

export function configureNewGenerationNode(
  node: CanvasNode,
  connections: readonly ProviderConnectionView[],
  selection?: Pick<CanvasModelSearchCandidate, "nodeType" | "connectionId" | "model">,
): CanvasNode | null {
  const nodeType = node.data.nodeType;
  if (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
    return node;
  if (selection) {
    const connection = connections.find(item => item.id === selection.connectionId);
    if (!connection || selection.nodeType !== nodeType || providerConnectionUsage(connection) !== "canvas" || !connectionIsConfigured(connection)) return null;
    const preset = nodeType === "image-generation" ? weAiImageGenerationDefault(connection, [selection.model]) : undefined;
    return generationNodeWithModel(node, nodeType, connection, selection.model, preset?.parameters);
  }
  const rankedConnections = connections
    .map((connection, index) => ({
      connection,
      index,
      priority: newGenerationConnectionPriority(connection, nodeType),
    }))
    .filter((candidate) => candidate.priority >= 0)
    .sort(
      (left, right) =>
        right.priority - left.priority || left.index - right.index,
    );
  let fallback: CanvasNode | null = null;
  for (const { connection } of rankedConnections) {
    if (providerConnectionUsage(connection) === "disabled") continue;
    if (!connectionIsConfigured(connection)) continue;
    const preferredModel =
      nodeType === "image-generation" &&
      isCangyuanImagePreset(connection.config.preset) &&
      connection.config.modelGroup === CANGYUAN_ALL_MODELS_GROUP
        ? CANGYUAN_IMAGE_4K_MODEL
        : defaultModelForConnection(connection);
    const model = modelForConnectionAndNode(
      connection,
      nodeType,
      preferredModel,
    );
    if (!model) continue;
    const configuredNode = generationNodeWithModel(node, nodeType, connection, model);
    if (nodeType === "video-generation" || nodeType === "music-generation") return configuredNode;
    fallback ??= configuredNode;
    const preferred = weAiImageGenerationDefault(connection, modelDescriptorsForConnection(connection));
    if (preferred) return generationNodeWithModel(node, nodeType, connection, preferred.model, preferred.parameters);
  }
  return fallback;
}

export function generationInputsForModel(
  nodeType: "image-generation" | "video-generation" | "music-generation",
  model: ModelDescriptor | null | undefined,
  fallback: CanvasNodeData["inputs"],
): CanvasNodeData["inputs"] {
  if (nodeType === "music-generation") return [port("prompt", "text", "音乐描述")];
  if (model?.provider === "cli") return cliInputPorts(model);
  if (nodeType === "image-generation") {
    const existing = [...(fallback ?? [])];
    // Image nodes created by older canvas versions may have only a Prompt
    // input. Restore the canonical reference port whenever the selected model
    // advertises image editing/reference support, so old edges remain usable.
    const supportsReferences =
      !model ||
      (model.limits?.maxInputImages !== undefined
        ? model.limits.maxInputImages > 0
        : model.operations?.includes("image.edit") === true ||
          model.inputKinds?.some(
            (kind) => kind === "image" || kind === "image[]",
          ) === true);
    if (!supportsReferences)
      return existing.filter((input) => input.id !== "references");
    if (existing.length === 0)
      return [
        port("prompt", "text", "Prompt", false),
        port("references", "image[]", "参考图", false, true),
      ];
    if (!existing.some((input) => input.id === "references"))
      existing.push(port("references", "image[]", "参考图", false, true));
    return existing;
  }
  if (!model) return fallback;
  const hasDeclaredMediaLimits = [
    model.limits?.maxInputImages,
    model.limits?.maxInputVideos,
    model.limits?.maxInputAudios,
  ].some((value) => value !== undefined);
  const hasDeclaredReferenceMode =
    model.metadata?.referenceMode !== undefined ||
    model.metadata?.supportsFirstLastFrames !== undefined;
  // Some built-in and legacy model descriptors intentionally omit media
  // capability metadata. In that case the saved ports are the authoritative
  // contract; treating an unknown limit as zero would silently remove existing
  // first-frame/reference connections from the canvas.
  if (!hasDeclaredMediaLimits && !hasDeclaredReferenceMode) return fallback;
  const inputs = [port("prompt", "text", "Prompt", false)];
  const maxImages = model.limits?.maxInputImages ?? 0;
  const maxVideos = model.limits?.maxInputVideos ?? 0;
  const maxAudios = model.limits?.maxInputAudios ?? 0;
  const metadata = model.metadata ?? {};
  const referenceMode = metadata.referenceMode;
  const firstLast = metadata.supportsFirstLastFrames === true;
  if (maxImages > 0 && (referenceMode === "frame" || firstLast)) {
    inputs.push(
      port("firstFrame", "image", maxImages === 1 ? "参考帧" : "首帧", false),
    );
    if (maxImages > 1 && metadata.supportsLastFrame !== false && metadata.videoSupportsLastFrame !== false)
      inputs.push(port("lastFrame", "image", "尾帧", false));
  }
  if (maxImages > 0 && (referenceMode !== "frame" || firstLast)) {
    inputs.push(port("references", "image[]", "参考图", false, true));
  }
  if (maxVideos > 0) {
    inputs.push(port("referenceVideos", "video[]", "参考视频", false, true));
  }
  if (maxAudios > 0) {
    inputs.push(port("referenceAudios", "audio[]", "参考音频", false, true));
  }
  return inputs;
}
