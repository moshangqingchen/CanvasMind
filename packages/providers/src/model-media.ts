import type { ModelDescriptor, ProviderOperation } from "./contracts.js";

export type GenerationMediaKind = "image" | "video" | "music";
type MediaModel = Pick<ModelDescriptor, "operations"> & Partial<Pick<ModelDescriptor, "id" | "outputKinds" | "metadata">>;

const nonGeneration = /(?:^|[-_\s/.])(?:understanding|understand|vision|caption(?:ing|er)?|embedding|rerank|moderation|transcription|transcribe|speech|tts|whisper|lyrics?|helper|chat|analysis|analyzer)(?:$|[-_\s/.])/iu;

/** Model IDs are only a fallback; reference-image inputs never prove image output. */
export function inferGenerationMediaKinds(id: string): GenerationMediaKind[] {
  const value = id.normalize("NFKC").trim().replace(/^(?:AZ-|leo-|doubao-|kl\d+-(?=kling)|gv\d+-(?=grok)|N (?=nano-banana))/iu, "");
  if (nonGeneration.test(value)) return [];
  if (/^(?:lyria-\d+(?:\.\d+)?(?:-pro)?|suno(?:[-_.].+)?|udio(?:[-_.].+)?|chirp-v\d+(?:[-_.].+)?|music-(?:generate|generation|generator|pro)(?:[-_.].+)?)$/iu.test(value)) return ["music"];
  if (/^grok(?:[-_.]imagine)?[-_.]image(?:$|[-_.])/iu.test(value) || /^kling(?:[-_.](?:v\d+|omni))?[-_.](?:image|text-to-image)(?:$|[-_.])/iu.test(value)) return ["image"];
  // Check output-video families first: image-to-video includes the word image.
  if (/^rh-minimaxh3(?:-pro)?-overseas$/iu.test(value) || /^(?:(?:sd\d+-)?seedance|(?:mm\d+-)?minimax[-_]?h\d|happyhorse|kling|runway|sora|veo|hailuo|luma|wan\d|grok[-_.](?:imagine[-_.])?video)(?:$|[-_.\d])/iu.test(value) ||
    /^video-(?:generate|generation|generator|pro|image-to-video|text-to-video)(?:$|[-_.])/iu.test(value) || value === "omni_video_edit") return ["video"];
  if (/^(?:gpt-image|(?:gemini[-_.].*[-_.])?image|gemini[-_.].*[-_.]image|gemini[-_.]nano[-_.]banana|nano[-_ ]?banana|dall[-_ ]?e|flux|stable[-_ ]?diffusion|sdxl|imagen|seedream|midjourney)(?:$|[-_.\d])/iu.test(value)) return ["image"];
  return [];
}

function operationKinds(operations: readonly ProviderOperation[]): GenerationMediaKind[] {
  const kinds = new Set<GenerationMediaKind>();
  for (const operation of operations) {
    if (operation === "image.generate" || operation === "image.edit") kinds.add("image");
    if (operation === "video.generate" || operation === "video.image-to-video") kinds.add("video");
    if (operation === "music.generate") kinds.add("music");
  }
  return [...kinds];
}

/** Only generation-specific endpoint declarations prove media output, never chat protocols. */
export function endpointGenerationMediaKinds(endpointTypes: unknown): GenerationMediaKind[] {
  if (!Array.isArray(endpointTypes)) return [];
  const kinds = new Set<GenerationMediaKind>();
  for (const endpoint of endpointTypes) {
    if (typeof endpoint !== "string") continue;
    const value = endpoint.trim().toLowerCase();
    if (/^(?:image-generation|image-edit|openai-images?|\/(?:v1\/)?images\/(?:generations|edits))$/u.test(value)) kinds.add("image");
    if (/^(?:video-generation|openai-videos?|\/(?:v1\/)?(?:videos|video\/generations))$/u.test(value)) kinds.add("video");
  }
  return [...kinds];
}

/** Share one output classification across scans, saved catalogs, node pickers and preflight. */
export function modelGenerationMediaKinds(model: MediaModel): GenerationMediaKind[] {
  // This exact Cangyuan model returns audio despite being listed under /v1/videos.
  // https://ai.cangyuansuanli.cn/docs-static/models/mu1-muse-podcast.json (2026-10-31)
  if (model.id?.trim().toLowerCase() === "mu1-muse-podcast") return [];
  const metadata = model.metadata ?? {};
  const operations = operationKinds(model.operations ?? []);
  const inferredOperations = metadata.operationsSource === "inferred" ||
    metadata.modelFactsSource === "model-api" && metadata.outputKindsSource === "inferred";
  const capability = String(metadata.catalogCapability ?? metadata.modality ?? metadata.modelKind ?? "").toLowerCase();
  const named = inferGenerationMediaKinds(model.id ?? "");
  // Audio output may be speech or a spoken chat response. Music needs its own declaration.
  const music = operations.includes("music") && !inferredOperations || capability === "music" || named.includes("music");
  if (Array.isArray(model.outputKinds) && metadata.outputKindsSource !== "inferred") {
    const outputs = model.outputKinds.map(kind => kind.replace(/\[\]$/u, ""));
    return [...new Set(outputs.flatMap((kind): GenerationMediaKind[] => kind === "image" || kind === "video"
      ? [kind] : kind === "audio" && music ? ["music"] : []))];
  }
  if (metadata.operationsSource === "declared") return operations;
  if (capability === "image" || capability === "video" || capability === "music") return [capability];
  if (["chat", "text", "audio", "speech", "tts", "embedding", "rerank", "other"].includes(capability)) return capability === "audio" && music ? ["music"] : [];
  if (operations.length && !inferredOperations) return operations;
  const endpointKinds = endpointGenerationMediaKinds(metadata.endpointTypes);
  if (endpointKinds.length) return endpointKinds;
  return named;
}

export function modelSupportsGenerationMedia(model: MediaModel, kind: GenerationMediaKind): boolean {
  return modelGenerationMediaKinds(model).includes(kind);
}

/**
 * Check only the selected connection's Key inventory. Some adapters persist an
 * ID-only scan before the descriptors are rebuilt. A cached protocol, price or
 * public listing cannot grant access to an ID missing from that scan.
 */
export function savedModelAvailabilityError(
  config: Readonly<Record<string, unknown>>,
  requestedModel?: string,
): string | null {
  const status = config.modelScanStatus;
  if (status === "unauthorized") return "当前分组 Key 鉴权失败，请更新密钥并刷新模型后再运行";
  if (status === "empty") return "当前分组 Key 的最新模型列表为空，请刷新或重新选择可用模型";
  if (status !== "live" && status !== "failed") return null;
  const ids = Array.isArray(config.scannedModelIds) ? config.scannedModelIds : undefined;
  const catalog = Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels as ModelDescriptor[] : undefined;
  if (!ids && !catalog) return null;
  const model = requestedModel?.trim() ||
    (typeof config.defaultModel === "string" ? config.defaultModel.trim() : "");
  if (!model) return "请先选择当前分组 Key 模型列表中的可用模型";
  const selected = catalog?.find(item => item?.id === model);
  const listed = ids?.includes(model);
  if (listed === false || (catalog && !selected)) {
    if (listed)
      return `当前分组 Key 已返回模型 ${model}，本地模型目录尚未同步，请刷新后再运行`;
    if (config.modelScanComplete === false || (status === "failed" && !ids?.length && !catalog?.length))
      return `当前分组 Key 的目录读取不完整，无法确认模型 ${model}，请刷新后再运行`;
    return `模型 ${model} 已不在当前分组 Key 的最新模型列表中，请重新选择，不会自动切换模型或分组`;
  }
  if (selected?.metadata?.publicCatalogOnly === true || selected?.metadata?.catalogMembershipVerified === false)
    return `当前分组 Key 尚未确认模型 ${model} 的访问权限，请刷新模型后再运行`;
  if (selected && (selected.metadata?.canvasRunnable === false || !selected.operations?.length))
    return `模型 ${model} 当前不可用于画布，${String(selected.metadata?.canvasUnavailableReason || "调用协议尚未适配")}`;
  return null;
}

/** Preserve declared operations; derive defaults only for declared output or precise model families. */
export function inferredMediaOperations(kinds: readonly GenerationMediaKind[]): ProviderOperation[] {
  return kinds.flatMap((kind): ProviderOperation[] => kind === "image" ? ["image.generate", "image.edit"]
    : kind === "video" ? ["video.generate", "video.image-to-video"] : ["music.generate"]);
}
