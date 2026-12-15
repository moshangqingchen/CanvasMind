import { decideGenerationOperation, generationOperationLabel } from "@super-canvas/core";
import type { ModelDescriptor } from "@super-canvas/providers";
import { modelSupportsGenerationMedia } from "@super-canvas/providers/model-media";
import type { ProviderConnectionView } from "./client-api";
import { cliConnectionReady } from "./cli-connections";
import { modelCanvasUnavailableReason } from "./graph-ui";
import { providerConnectionSupplierKey, providerConnectionUsage } from "./provider-connection-options";

type OperationModel = Pick<ModelDescriptor, "operations" | "metadata">;

/** Facts belong below the picker, never in the model's name or menu label. */
export function operationProblem(nodeType: string, hasImageInput: boolean, model: OperationModel | null | undefined): string | null {
  const decision = decideGenerationOperation({ nodeType, hasImageInput, declaredOperations: model?.operations, metadata: model?.metadata });
  if (decision.declaration !== "not_declared" || !decision.operation) return null;
  const context = hasImageInput
    ? nodeType === "image-generation" ? "接入参考图后" : "接入图片后"
    : "当前没有图片输入";
  const declarations = decision.declaredOperations.map(operation => operation === "music.generate" ? "音乐生成"
    : generationOperationLabel(operation as NonNullable<typeof decision.operation>)).join("、");
  const action = hasImageInput
    ? "请切换下方型号或线路，或移除图片输入。"
    : "请接入图片，或切换下方型号或线路。";
  return `${context}，本次需要${generationOperationLabel(decision.operation)}；这个型号的目录只声明${declarations}。${action}`;
}

export interface OperationAlternative {
  connectionId: string;
  modelId: string;
  label: string;
}

export interface OperationAlternativesInput {
  nodeType: string;
  hasImageInput: boolean;
  currentConnection: ProviderConnectionView | null | undefined;
  currentModelId: string | undefined;
  candidates: readonly { connection: ProviderConnectionView; models: readonly ModelDescriptor[] }[];
}

function configured(connection: ProviderConnectionView): boolean {
  if (connection.provider === "cli") return cliConnectionReady(connection);
  if (connection.apiKeyUsable ?? connection.apiKeySet) return true;
  const connector = connection.config.connector as { auth?: { type?: unknown } } | null | undefined;
  return connector?.auth?.type === "none";
}

function supplierId(connection: ProviderConnectionView): string | undefined {
  const id = connection.config.supplierId;
  return typeof id === "string" && id.trim() ? id.trim() : undefined;
}

function sameSupplier(current: ProviderConnectionView, candidate: ProviderConnectionView): boolean {
  if (current.id === candidate.id) return true;
  const currentId = supplierId(current), candidateId = supplierId(candidate);
  if (currentId && candidateId) return currentId === candidateId;
  const key = providerConnectionSupplierKey(current);
  if (key !== providerConnectionSupplierKey(candidate)) return false;
  // A protocol fallback such as "rest" or "openai" is not a supplier identity.
  const explicit = (connection: ProviderConnectionView) =>
    typeof connection.config.supplierKey === "string" && connection.config.supplierKey.trim().length > 0 ||
    providerConnectionSupplierKey(connection) !== connection.provider;
  return explicit(current) && explicit(candidate);
}

/** Suggestions only; no selection, parameter or source-array mutation. */
export function findOperationAlternatives(input: OperationAlternativesInput): OperationAlternative[] {
  const current = input.currentConnection;
  if (!current || !["image-generation", "video-generation"].includes(input.nodeType)) return [];
  const candidates = [...input.candidates].sort((a, b) => Number(b.connection.id === current.id) - Number(a.connection.id === current.id));
  const result: OperationAlternative[] = [], seen = new Set<string>();
  for (const { connection, models } of candidates) {
    if (!sameSupplier(current, connection) || providerConnectionUsage(connection) !== "canvas" || !configured(connection) ||
      ["unauthorized", "empty"].includes(String(connection.config.modelScanStatus))) continue;
    for (const model of models) {
      if (connection.id === current.id && model.id === input.currentModelId || modelCanvasUnavailableReason(model) !== null ||
        !modelSupportsGenerationMedia(model, input.nodeType === "image-generation" ? "image" : "video")) continue;
      const decision = decideGenerationOperation({ nodeType: input.nodeType, hasImageInput: input.hasImageInput,
        declaredOperations: model.operations, metadata: model.metadata });
      if (decision.declaration !== "declared") continue;
      const identity = JSON.stringify([connection.id, model.id]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      result.push({ connectionId: connection.id, modelId: model.id, label: `${model.id} · ${connection.name}` });
      if (result.length === 3) return result;
    }
  }
  return result;
}
