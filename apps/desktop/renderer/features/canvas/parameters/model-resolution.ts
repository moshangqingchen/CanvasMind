import {
  defaultModelForConnection,
  verifiedWeAiModelDescriptorsForConnection,
  modelDescriptorsForConnection,
  generationInputsForModel,
} from "../../../lib/canvas-node-factory";
import { ensureMaskNodeSize } from "../../../lib/generation-node-layout";
import { isGenimageNativeImageContractModel } from "./parameter-rules";
import { type ModelDescriptor } from "@super-canvas/providers";
import { type ProviderConnectionView } from "../../../lib/client-api";
import { chentuFallbackImageDescriptor } from "../../../lib/chentu-catalog";
import { CHENTU_PRESET_ID, isChentuOfficialImageGroup } from "../../../lib/chentu-presets";
import { requiresAuthoritativeModelScan } from "../../../lib/model-inventory-identity";
import { FRIMODEL_PRESET_ID, friModelFallbackImageDescriptor } from "../../../lib/frimodel-presets";
import { providerConnectionGroup, providerConnectionSupplierKey } from "../../../lib/provider-connection-options";
import { withCurrentImageRequestParameters } from "../../../lib/image-request-parameters";
import { modelSupportsNodeType } from "../../../lib/graph-ui";
import {
  modelDescriptorForSavedSelection,
  normalizedParametersForModel,
  parameterDescriptorsFor,
  parametersWithDefaults,
} from "../../../lib/model-parameters";
import { weAiCanvasModelDescriptorsFromSavedScan, weAiSizePresetForTier } from "../../../lib/weai-catalog";
import { type CanvasNode, type CanvasNodeData } from "../../../components/types";

export function connectionRequiresAuthoritativeModelScan(
  connection: ProviderConnectionView,
): boolean {
  return requiresAuthoritativeModelScan(connection, verifiedWeAiModelDescriptorsForConnection(connection).length > 0);
}

function generationInputsEqual(
  left: CanvasNodeData["inputs"],
  right: CanvasNodeData["inputs"],
): boolean {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return left.every((input, index) => {
    const other = right[index];
    return (
      input.id === other?.id &&
      input.kind === other.kind &&
      input.label === other.label &&
      input.required === other.required &&
      input.multiple === other.multiple
    );
  });
}

export function ensureGenerationNodeInputs(nodes: CanvasNode[]): CanvasNode[] {
  let changed = false;
  const next = nodes.map((original) => {
    const node = ensureMaskNodeSize(original);
    if (node !== original) changed = true;
    const nodeType = node.data.nodeType;
    if (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
      return node;
    const inputs = generationInputsForModel(nodeType, null, node.data.inputs);
    if (generationInputsEqual(node.data.inputs, inputs)) return node;
    changed = true;
    return { ...node, data: { ...node.data, inputs } };
  });
  return changed ? next : nodes;
}

/**
 * Model discovery is allowed to migrate an obsolete model ID, but it must not
 * rewrite an explicit, still-valid selection. A catalog refresh can change
 * defaults or temporarily return a different parameter schema; applying those
 * defaults here made a saved node change merely because it was selected after
 * a page reload.
 */
export function modelDiscoveryMigrationPatch(
  nodeType: "image-generation" | "video-generation" | "music-generation",
  data: CanvasNodeData,
  provider: string,
  model: ModelDescriptor,
  connectedInputIds: ReadonlySet<string> = new Set(),
): Partial<CanvasNodeData> | null {
  let normalizedInputs = generationInputsForModel(
    nodeType,
    model,
    data.inputs,
  );
  // Discovery may add ports, but must not silently disconnect the user's
  // references. Unsupported linked inputs remain visible to run validation.
  const preserved = (data.inputs ?? []).filter((input) => connectedInputIds.has(input.id) && !normalizedInputs?.some((next) => next.id === input.id));
  if (preserved.length) normalizedInputs = [...(normalizedInputs ?? []), ...preserved];
  if (data.model === model.id && data.provider === provider) {
    if (provider !== "cli" && data.qualityMode === "highest" && model.metadata?.mikotoImageContract !== true) {
      const parameters = { ...data.parameters };
      for (const descriptor of parameterDescriptorsFor(nodeType, provider, model)) {
        if (/^(quality|image_quality|output_quality)$/u.test(descriptor.key) && descriptor.default !== undefined)
          parameters[descriptor.key] = descriptor.default;
      }
      if (!parameterValuesEqual(data.parameters ?? {}, parameters)) return { inputs: normalizedInputs, parameters };
    }
    if (nodeType === "image-generation" && model.metadata?.bananaProtocolVersion === 1) {
      const current = (data.parameters as Readonly<Record<string, unknown>> | undefined) ?? {};
      const parameters = isGenimageNativeImageContractModel(model)
        ? normalizedParametersForModel(nodeType, provider, model, current)
        : parametersWithDefaults(parameterDescriptorsFor(nodeType, provider, model), current);
      if (!parameterValuesEqual(current, parameters)) return { inputs: normalizedInputs, parameters };
    }
    return generationInputsEqual(data.inputs, normalizedInputs)
      ? null
      : { inputs: normalizedInputs };
  }

  const currentParameters =
    (data.parameters as Readonly<Record<string, unknown>> | undefined) ?? {};
  if (provider === "cli") return { provider, model: model.id, inputs: normalizedInputs, parameters: { ...currentParameters } };
  const migratedParameters = { ...currentParameters };
  if (data.qualityMode === "highest") {
    delete migratedParameters.quality;
    delete migratedParameters.image_quality;
    delete migratedParameters.output_quality;
  }
  const isFixedQualityAdobeModel =
    model.metadata?.modelGroup === "生图-openai-adobe-按次" &&
    typeof model.metadata?.fixedQuality === "string";
  if (isFixedQualityAdobeModel) delete migratedParameters.quality;

  return {
    provider,
    model: model.id,
    inputs: normalizedInputs,
    parameters: parametersWithDefaults(
      parameterDescriptorsFor(nodeType, provider, model),
      migratedParameters,
    ),
  };
}

function parameterValuesEqual(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(right, key) &&
        Object.is(left[key], right[key]),
    )
  );
}

/** Migrates obsolete Adobe virtual-resolution IDs to real We-AI model IDs. */
export function migrateSavedWeAiAdobeNodes(
  nodes: CanvasNode[],
  connections: readonly ProviderConnectionView[],
): CanvasNode[] {
  const connectionsById = new Map(
    connections.map((connection) => [connection.id, connection] as const),
  );
  let changed = false;
  const migrated = nodes.map((node) => {
    const nodeType = node.data.nodeType;
    if (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
      return node;
    const connectionId = node.data.connectionId;
    const connection =
      typeof connectionId === "string"
        ? connectionsById.get(connectionId)
        : undefined;
    if (
      !connection ||
      connection.provider !== "weai" ||
      providerConnectionSupplierKey(connection) !== "weai" ||
      providerConnectionGroup(connection) !== "生图-openai-adobe-按次"
    ) {
      return node;
    }
    const compatible = modelDescriptorsForConnection(connection).filter(
      (model) => modelSupportsNodeType(model, nodeType),
    );
    if (compatible.length === 0) return node;
    const currentParameters =
      (node.data.parameters as Readonly<Record<string, unknown>> | undefined) ??
      {};
    const savedModel = node.data.model;
    const legacyVariant =
      typeof savedModel === "string"
        ? /^gpt-image-2(?:-(low|medium|high))?::(1k|2k|4k)$/iu.exec(
            savedModel.trim(),
          )
        : null;
    const alreadyReal = compatible.some(
      (candidate) => candidate.id === savedModel,
    );
    if (alreadyReal && compatible.find(candidate => candidate.id === savedModel)?.metadata?.weaiCurrentImageContract === "2026-10-28") return node;
    if (alreadyReal && currentParameters.quality === undefined) return node;

    const model =
      modelDescriptorForSavedSelection(
        compatible,
        savedModel,
        currentParameters,
      ) ??
      compatible.find((candidate) => candidate.isDefault) ??
      compatible[0]!;

    const migratedParameters = { ...currentParameters };
    // The fixed quality now lives exclusively in the real model ID.
    delete migratedParameters.quality;
    const savedSize = migratedParameters.size;
    if (
      legacyVariant?.[2] &&
      (typeof savedSize !== "string" || savedSize.trim() === "auto")
    ) {
      const size = weAiSizePresetForTier(
        model,
        legacyVariant[2].toLowerCase() as "1k" | "2k" | "4k",
        migratedParameters.aspect_ratio,
      );
      if (size) {
        migratedParameters.size = size;
        // `size` is the documented Images API request parameter.  Keeping an
        // old UI-only aspect ratio beside it can produce conflicting output.
        delete migratedParameters.aspect_ratio;
      }
    }

    const normalizedParameters = parametersWithDefaults(
      parameterDescriptorsFor(nodeType, connection.provider, model),
      migratedParameters,
    );
    if (
      typeof migratedParameters.size === "string" &&
      migratedParameters.size !== "auto"
    ) {
      delete normalizedParameters.aspect_ratio;
    }
    if (
      node.data.provider === connection.provider &&
      node.data.model === model.id &&
      parameterValuesEqual(currentParameters, normalizedParameters)
    ) {
      return node;
    }
    changed = true;
    return {
      ...node,
      data: {
        ...node.data,
        provider: connection.provider,
        model: model.id,
        inputs: generationInputsForModel(nodeType, model, node.data.inputs),
        parameters: normalizedParameters,
      },
    };
  });
  return changed ? migrated : nodes;
}

export function modelOptionsForNode(
  node: CanvasNode,
  connections: readonly ProviderConnectionView[],
  listed: {
    connectionId: string;
    items: readonly ModelDescriptor[];
    authoritative?: boolean;
    loading?: boolean;
  },
  resolveDescriptors: typeof modelDescriptorsForConnection = modelDescriptorsForConnection,
): ModelDescriptor[] {
  const nodeType = node.data.nodeType;
  if (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
    return [];
  if (node.data.provider === "fake") {
    return [
      {
        id: nodeType === "video-generation" ? "fake-video-v1" : nodeType === "music-generation" ? "fake-music-v1" : "fake-image-v1",
        name: "Fake",
        operations:
          nodeType === "video-generation"
            ? ["video.generate", "video.image-to-video"]
            : nodeType === "music-generation" ? ["music.generate"] : ["image.generate", "image.edit"],
      },
    ];
  }
  const connection = connections.find(
    (candidate) => candidate.id === node.data.connectionId,
  );
  const configured = connection
    ? resolveDescriptors(connection).filter((model) =>
        modelSupportsNodeType(model, nodeType),
      )
    : [];
  // CLI catalogs change only through explicit settings actions. A node focus
  // must not introduce an HTTP live-scan loading gap before its first run.
  if (connection?.provider === "cli") return configured;
  const requiresAuthoritativeScan = Boolean(
    connection && connectionRequiresAuthoritativeModelScan(connection),
  );
  const hasSavedWeAiScan = Boolean(
    connection &&
    connection.provider === "weai" &&
    weAiCanvasModelDescriptorsFromSavedScan(connection.config) !== null,
  );
  if (listed.connectionId === node.data.connectionId) {
    const compatible = (connection ? withCurrentImageRequestParameters(connection, listed.items) : listed.items).filter((model) =>
      modelSupportsNodeType(model, nodeType),
    );
    if (
      compatible.length > 0 ||
      (listed.authoritative &&
        !(
          listed.loading &&
          (connection?.config.preset === CHENTU_PRESET_ID ||
            connection?.config.preset === FRIMODEL_PRESET_ID)
        )) ||
      (connection &&
        verifiedWeAiModelDescriptorsForConnection(connection).length > 0)
    )
      return [...compatible];
  }
  if (requiresAuthoritativeScan) {
    if (hasSavedWeAiScan || (connection?.config.modelScanStatus === "live" && Array.isArray(connection.config.modelCatalogModels))) return configured;
    const keyedImageScanPending = Boolean(
      connection &&
      (connection.config.preset === CHENTU_PRESET_ID ||
        connection.config.preset === FRIMODEL_PRESET_ID) &&
      (listed.connectionId !== node.data.connectionId || listed.loading),
    );
    if (keyedImageScanPending && nodeType === "image-generation" && connection) {
      const selectedModel =
        typeof node.data.model === "string" && node.data.model.trim()
          ? node.data.model.trim()
          : defaultModelForConnection(connection);
      const fallback =
        connection.config.preset === CHENTU_PRESET_ID
          ? selectedModel
            ? chentuFallbackImageDescriptor(
                selectedModel,
                providerConnectionGroup(connection),
              )
            : undefined
          : selectedModel
            ? friModelFallbackImageDescriptor(
                selectedModel,
                providerConnectionGroup(connection),
              )
            : undefined;
      return fallback ? [fallback] : [];
    }
    return [];
  }
  return configured;
}

export function normalizeGenerationNodeForRun(
  node: CanvasNode,
  connections: readonly ProviderConnectionView[],
  listed: {
    connectionId: string;
    items: readonly ModelDescriptor[];
    authoritative?: boolean;
    loading?: boolean;
  },
): CanvasNode {
  if (node.data.provider === "cli") return node;
  const nodeType = node.data.nodeType;
  if (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
    return node;
  const connection = connections.find(
    (candidate) => candidate.id === node.data.connectionId,
  );
  const options = modelOptionsForNode(node, connections, listed);
  const model = options.find((candidate) => candidate.id === node.data.model);
  const current =
    (node.data.parameters as Readonly<Record<string, unknown>> | undefined) ??
    {};
  const normalized = normalizedParametersForModel(
    nodeType,
    node.data.provider ?? "fake",
    model,
    current,
  );
  // Keep the pending-result count aligned with supplier capabilities even
  // while a live model scan is still loading. Without this fallback an old
  // node can briefly retain `n > 1` and render phantom failed slots before
  // the server has a chance to normalize or reject it.
  if (nodeType === "image-generation") {
    const supplier = connection
      ? providerConnectionSupplierKey(connection)
      : undefined;
    const group = connection ? providerConnectionGroup(connection) : undefined;
    const singleOutput =
      supplier === "frimodel" ||
      supplier === "cyberafei" ||
      (supplier === "mikoto" && model?.metadata?.mikotoImageContract !== true) ||
      (supplier === "chentu" && !isChentuOfficialImageGroup(group));
    if (singleOutput) delete normalized.n;
  }
  if (parameterValuesEqual(current, normalized)) return node;
  return {
    ...node,
    data: {
      ...node.data,
      parameters: normalized,
    },
  };
}
