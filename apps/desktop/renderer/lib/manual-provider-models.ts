import type { ModelDescriptor } from "@super-canvas/providers";
import { modelGenerationMediaKinds } from "@super-canvas/providers/model-media";
import { z } from "zod";

export const ManualProviderModelSchema = z
  .object({
    id: z.string().trim().min(1).max(256),
    name: z.string().trim().max(256).optional(),
    capability: z.enum(["image", "video"]),
    protocol: z.enum([
      "openai-images",
      "openai-videos",
      "chat-completions",
      "gemini",
      "rest",
      "google-generate-content",
    ]),
  })
  .strict();
export const ManualProviderModelsSchema = z
  .array(ManualProviderModelSchema)
  .max(500);
export class ManualModelValidationError extends Error {}

export function validateManualProviderModels(
  provider: string,
  config: Record<string, unknown>,
): void {
  if (config.manualModels === undefined) return;
  const parsed = ManualProviderModelsSchema.safeParse(config.manualModels);
  if (!parsed.success)
    throw new ManualModelValidationError(
      "手动模型需要有效的 ID、能力和调用协议",
    );
  const models = parsed.data;
  if (new Set(models.map((model) => model.id)).size !== models.length)
    throw new ManualModelValidationError("手动模型 ID 不能重复");
  for (const model of models) {
    if (provider === "openai") {
      if (model.capability !== "image" || model.protocol !== "openai-images")
        throw new ManualModelValidationError(
          "OpenAI 图片连接只能添加图片模型；视频请使用已配置协议的 REST 连接",
        );
    } else if (provider === "weai") {
      const gemini =
        String(config.protocol ?? "").startsWith("gemini") ||
        config.modelGroup === "gemini香蕉";
      if (
        model.capability !== "image" ||
        model.protocol !== (gemini ? "gemini" : "openai-images")
      )
        throw new ManualModelValidationError(
          "手动图片模型的协议必须与当前 We-AI 分组协议一致",
        );
      const allowed = Array.isArray(config.allowedModels)
        ? config.allowedModels
        : undefined;
      if (allowed?.length && !allowed.includes(model.id))
        throw new ManualModelValidationError(
          "该模型不在当前分组已配置的协议目录中，请先在高级连接配置中确认支持",
        );
    } else if (provider === "rest") {
      const connector = config.connector as
        { models?: ModelDescriptor[] } | undefined;
      const descriptor = connector?.models?.find(
        (entry) => entry.id === model.id,
      );
      const required =
        model.capability === "video" ? "video.generate" : "image.generate";
      if (
        model.protocol !== "rest" ||
        !descriptor?.operations?.includes(required)
      )
        throw new ManualModelValidationError(
          "请先在 REST 连接器中为该模型配置对应的图片或视频调用协议",
        );
    } else
      throw new ManualModelValidationError("此连接类型暂不支持添加手动模型");
  }
  config.manualModels = models;
}

function describeManualProviderModels(connection: {
  provider: string;
  config: Record<string, unknown>;
}, displayOnly: boolean): ModelDescriptor[] {
  const config = { ...connection.config };
  if (Array.isArray(config.manualModels)) config.manualModels = config.manualModels.filter(model =>
    model && typeof model === "object" && ["image", "video"].includes(String(model.capability)));
  try {
    validateManualProviderModels(connection.provider, config);
  } catch {
    return [];
  }
  const models = ManualProviderModelsSchema.safeParse(
    config.manualModels ?? [],
  );
  if (
    config.supplierArchived === true ||
    !models.success ||
    (!displayOnly && ["unauthorized", "empty"].includes(String(config.modelScanStatus)))
  )
    return [];
  return models.data.map((model) => ({
    id: model.id,
    name: model.name || model.id,
    provider: connection.provider,
    operations:
      model.capability === "image"
        ? ["image.generate", "image.edit"]
        : ["video.generate", "video.image-to-video"],
    inputKinds: model.capability === "image" ? ["text", "image"] : ["text"],
    outputKinds: [model.capability],
    metadata: {
      source: "manual",
      catalogCapability: model.capability,
      operationsSource: "declared",
      outputKindsSource: "declared",
      protocol: model.protocol,
      canvasRunnable: true,
      catalogGroup: config.modelGroup || "默认群组",
    },
    isDefault: model.id === config.defaultModel,
  }));
}

export function manualProviderModelDescriptors(connection: { provider: string; config: Record<string, unknown> }): ModelDescriptor[] {
  return describeManualProviderModels(connection, false);
}

/** Display history only. Callers must retain the connection's authorization guard. */
export function manualProviderModelDescriptorsForDisplay(connection: { provider: string; config: Record<string, unknown> }): ModelDescriptor[] {
  return describeManualProviderModels(connection, true);
}

/** A nonempty authenticated inventory is authoritative; manual entries cannot expand it. */
export function mergeManualProviderModels(
  connection: { provider: string; config: Record<string, unknown> },
  scanned: ModelDescriptor[],
  authoritative = false,
): ModelDescriptor[] {
  const byId = new Map(scanned.map((model) => [model.id, model]));
  for (const model of manualProviderModelDescriptors(connection)) {
    if (
      (authoritative || Array.isArray(connection.config.scannedModelIds)) &&
      !byId.has(model.id)
    )
      continue;
    const previous = byId.get(model.id);
    if (
      previous?.metadata?.canvasRunnable === false &&
      /无权|权限|下架|停用|实时扫描未返回/iu.test(
        String(previous.metadata?.canvasUnavailableReason ?? ""),
      )
    )
      continue;
    const keepDeclaredOutput = Boolean(previous?.outputKinds && previous.metadata?.outputKindsSource !== "inferred");
    const keepDeclaredOperations = Boolean(previous && previous.metadata?.operationsSource === "declared");
    const keepOutput = keepDeclaredOutput || keepDeclaredOperations;
    byId.set(model.id, {
      ...previous,
      ...model,
      ...(previous && (previous.operations.length || keepDeclaredOperations)
        ? { operations: previous.operations }
        : {}),
      ...(keepDeclaredOutput ? { outputKinds: previous!.outputKinds } : {}),
      ...(previous?.inputKinds && (
        previous.metadata?.inputKindsSource === "declared" ||
        previous.inputKinds.some(kind => kind !== "text")
      ) ? { inputKinds: previous.inputKinds } : {}),
      metadata: { ...previous?.metadata, ...model.metadata,
        ...(keepOutput ? {
          catalogCapability: previous?.metadata?.catalogCapability,
          operationsSource: previous?.metadata?.operationsSource,
          outputKindsSource: previous?.metadata?.outputKindsSource,
          canvasRunnable: previous?.metadata?.canvasRunnable ?? Boolean(previous?.operations.length),
        } : {}),
      },
    });
  }
  return [...byId.values()].filter(model => modelGenerationMediaKinds(model).some(kind => kind === "image" || kind === "video"));
}
