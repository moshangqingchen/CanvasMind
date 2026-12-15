import type { ModelDescriptor } from "@super-canvas/providers";
import { modelSupportsGenerationMedia, savedModelAvailabilityError as keyInventoryError, type GenerationMediaKind } from "@super-canvas/providers/model-media";
import { classifyModelProductScope, currentModelCatalog, type ModelProductScopeFacts } from "@super-canvas/providers/model-product-scope";
import { catalogScopeComparison } from "./catalog-scope-comparison";
import { connectionModelScopeIdentity } from "./model-product-scope";

export interface InventoryModel { id: string; name: string }

/** Saved canvases and manual IDs must pass the same media gate as the current picker. */
export function savedModelMediaError(config: Readonly<Record<string, unknown>>, requestedModel: string | undefined,
  kind: GenerationMediaKind): string | null {
  const connector = config.connector && typeof config.connector === "object" ? config.connector as Record<string, unknown> : {};
  const catalogs = Array.isArray(config.modelCatalogModels) ? currentModelCatalog(config) :
    Array.isArray(connector.models) ? connector.models : Array.isArray(config.models) ? config.models : [];
  const modelId = requestedModel?.trim() || (typeof config.defaultModel === "string" ? config.defaultModel.trim() : "");
  const raw = catalogs.find(value => value && typeof value === "object" && value.id === modelId) as ModelDescriptor | undefined;
  // Without a saved declaration the adapter still owns unknown legacy-model validation.
  // A precise known family can already reject a mismatched stale/manual selection.
  const model = raw ?? (modelId ? { id: modelId, operations: [] } : undefined);
  if (!model) return null;
  if (!raw && !["image", "video", "music"].some(media => modelSupportsGenerationMedia(model, media as GenerationMediaKind))) return null;
  if (modelSupportsGenerationMedia(model, kind)) return null;
  const label = { image: "图片", video: "视频", music: "音乐" }[kind];
  return `模型 ${modelId} 不支持${label}输出，请选择当前节点对应的模型`;
}

/** Reject a removed selection using only this connection's saved Key inventory. */
export function savedModelAvailabilityError(
  config: Readonly<Record<string, unknown>>,
  requestedModel?: string,
): string | null {
  return keyInventoryError(Array.isArray(config.modelScopeCurrentModels)
    ? { ...config, modelCatalogModels: currentModelCatalog(config) } : config, requestedModel);
}

export function inventoryModels(value: unknown): InventoryModel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || typeof item.id !== "string") return [];
    return [{ id: item.id, name: typeof item.name === "string" ? item.name : item.id }];
  });
}

/** Keep just enough scope evidence for opaque IDs to survive a second
 * comparison. Never copy prices, credentials or request contracts here. */
function comparisonRow(model: InventoryModel & ModelProductScopeFacts) {
  const scope = classifyModelProductScope(model);
  const capability = model.capability ?? model.metadata?.catalogCapability ?? model.metadata?.modality ?? model.metadata?.modelKind;
  return {
    id: model.id, name: model.name ?? model.id,
    ...(scope.mediaKinds.length ? { outputKinds: scope.mediaKinds } : {}),
    ...(scope.kind === "audio-music" ? { capability: "audio" } :
      typeof capability === "string" && /^(image|video)$/iu.test(capability) ? { capability: capability.toLowerCase() } : {}),
  };
}

/** Compare the last complete Key inventory across partial reads and transient
 * empty results. The baseline is for comparison only, never for selection. */
export function inventoryChanges(previous: Record<string, unknown>, models: readonly ModelDescriptor[], complete = true) {
  const old = currentModelCatalog(previous);
  const fallback = Array.isArray(previous.scannedModelIds)
    ? previous.scannedModelIds.filter((id): id is string => typeof id === "string").map(id => ({ id, name: id })) : [];
  const baseline = Array.isArray(previous.modelScanPendingBaseline)
    ? currentModelCatalog({ modelCatalogModels: previous.modelScanPendingBaseline }) : [...fallback, ...old];
  const compared = catalogScopeComparison(baseline, models,
    modelId => connectionModelScopeIdentity({ config: previous }, modelId));
  const known = compared.before;
  const current = new Set(compared.after.keys());
  const removed = new Map(inventoryModels(previous.modelRemovedModels).filter(model => !compared.excludedIds.has(model.id)).map(m => [m.id, m]));
  if (complete) for (const model of known.values()) if (!current.has(model.id)) removed.set(model.id, model);
  for (const id of current) removed.delete(id);
  return {
    modelAddedIds: complete && known.size ? [...compared.after.values()].filter(m => !known.has(m.id)).map(m => m.id) : [],
    modelRemovedModels: [...removed.values()].map(model => ({ id: model.id, name: model.name ?? model.id })),
    modelScanPendingBaseline: complete ? null : [...known.values()].map(comparisonRow),
  };
}

export function modelAvailability(model: ModelDescriptor, status: string): { label: string; tone: string; detail: string } {
  if (status === "unauthorized") return { label: "鉴权失败", tone: "error", detail: "当前 Key 没有访问权限，请更新 Key 后刷新" };
  if (status !== "live") return { label: "待确认", tone: "unknown", detail: "本次未确认可用性，展示上次读取结果" };
  if (model.metadata?.canvasRunnable === false || !model.operations.length)
    return { label: "协议待适配", tone: "unknown", detail: String(model.metadata?.canvasUnavailableReason || "Key 已返回此模型，但应用尚未支持其调用协议") };
  if (typeof model.metadata?.imageCapabilitiesVerifiedAt === "string")
    return { label: "已实测", tone: "ok", detail: `${model.metadata.imageCapabilitiesVerifiedAt} 已完成付费出图验证。${String(model.metadata.imageCapabilityNote ?? "支持范围以当前模型的参数选项为准。")}` };
  return { label: "可用", tone: "ok", detail: "Key 的模型列表已返回，调用协议已支持；未进行付费生成测试" };
}
