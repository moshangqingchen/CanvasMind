import { endpointGenerationMediaKinds, inferGenerationMediaKinds } from "./model-media.js";
import type { ModelDescriptor } from "./contracts.js";

export type ModelProductScopeKind = "media" | "text-only" | "audio-music" | "unknown" | "conflict";
export interface ModelProductScopeIdentity {
  modelId: string;
  supplierId?: string;
  sourceId?: string;
  sourceUrl?: string;
  connectionId?: string;
  groupId?: string;
  operation?: string;
}
export interface ModelProductScopeFacts {
  id: string;
  operations?: readonly string[];
  outputKinds?: readonly string[];
  inputKinds?: readonly string[];
  capability?: string;
  metadata?: Readonly<Record<string, unknown>>;
  output_modalities?: unknown;
  outputModalities?: unknown;
}
export interface ModelProductScopeEvidence {
  source: "declaration" | "inference" | "contract" | "name";
  field: string;
  values: readonly string[];
}
export interface ModelProductScopeDecision {
  kind: ModelProductScopeKind;
  identity: ModelProductScopeIdentity;
  retained: boolean;
  needsReview: boolean;
  mediaKinds: readonly ("image" | "video")[];
  evidence: readonly ModelProductScopeEvidence[];
}

/** Provenance for a normalized output array, not a new execution capability. */
export interface ModelOutputEvidence {
  version: 1;
  field: string;
  basis: "raw-field" | "normalized-field" | "local-inference";
  values: readonly string[];
  complete: boolean;
}

const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const aliases: Record<string, string> = { images: "image", videos: "video", audios: "audio" };
const normalize = (value: string): string => (aliases[value.trim().toLowerCase()] ?? value.trim().toLowerCase()).replace(/\[\]$/u, "");
const outputKinds = new Set(["text", "image", "video", "audio"]);

/** Capture bounded raw values before normalization can discard an unknown output. */
export function captureModelOutputEvidence(value: readonly unknown[], field: string, basis: ModelOutputEvidence["basis"]): ModelOutputEvidence {
  const values = value.filter((item): item is string => typeof item === "string").slice(0, 64).map(item => item.slice(0, 128));
  return { version: 1, field, basis, values,
    complete: value.length <= 64 && values.length === value.length && values.every(item => outputKinds.has(normalize(item))) };
}

export function readModelOutputEvidence(value: unknown): ModelOutputEvidence | undefined {
  const record = object(value);
  if (record?.version !== 1 || typeof record.field !== "string" ||
      !["raw-field", "normalized-field", "local-inference"].includes(String(record.basis)) ||
      !Array.isArray(record.values) || record.values.some(item => typeof item !== "string") || typeof record.complete !== "boolean") return;
  return { version: 1, field: record.field, basis: record.basis as ModelOutputEvidence["basis"],
    values: record.values as string[], complete: record.complete };
}

/** Product scope only. This never grants Key membership, an operation or a transport. */
export function classifyModelProductScope(model: ModelProductScopeFacts, identity: ModelProductScopeIdentity = { modelId: model.id }): ModelProductScopeDecision {
  const metadata = model.metadata ?? {}, evidence: ModelProductScopeEvidence[] = [];
  const add = (source: ModelProductScopeEvidence["source"], field: string, values: readonly string[]) => {
    if (values.length) evidence.push({ source, field, values: [...values] });
  };
  const direct = Array.isArray(model.output_modalities) ? captureModelOutputEvidence(model.output_modalities, "output_modalities", "raw-field")
    : Array.isArray(model.outputModalities) ? captureModelOutputEvidence(model.outputModalities, "outputModalities", "raw-field") : undefined;
  const provenance = direct ?? readModelOutputEvidence(metadata.modelOutputEvidence);
  const outputs = [...new Set([...(model.outputKinds ?? []),
    ...(provenance?.basis === "raw-field" ? provenance.values : direct?.values ?? [])].map(normalize))];
  const originalOutputs = provenance?.values.map(normalize) ?? outputs;
  const hasUnknownOutput = provenance?.complete === false || originalOutputs.some(value => !outputKinds.has(value));
  // Old Tk1688 per-token rows manufactured text output from charge_type. Only
  // a new raw output declaration can prove that such a row is text-only.
  const legacyTkText = metadata.tk1688Catalog === true && outputs.every(value => value === "text") && provenance?.basis !== "raw-field";
  const declaredOutput = provenance?.basis === "raw-field" || !legacyTkText && metadata.outputKindsSource === "declared" &&
    (!provenance || provenance.basis === "normalized-field" && metadata.modelOutputNormalizedDeclared === true);
  const outputSource = declaredOutput ? "declaration" : "inference";
  add(outputSource, provenance?.field ?? "outputKinds", provenance?.values ?? model.outputKinds ?? []);
  // Catalog rows have no top-level operation field. Their internal projection
  // can retain the original evidence here without extending runtime contracts.
  const operations = model.operations ?? strings(metadata.modelScopeOperations), mediaOperations = operations.filter(value => /^(?:image|video)\./u.test(value));
  const operationMedia = [...new Set(mediaOperations.map(value => value.startsWith("image.") ? "image" as const : "video" as const))];
  const declaredOperations = metadata.operationsSource === "declared";
  const contractOperations = !["inferred"].includes(String(metadata.operationsSource)) &&
    (metadata.protocolEvidence === "official-docs" || metadata.protocolEvidence === "supplier-documentation" ||
      metadata.parameterSource === "supplier-documented-contract" ||
      typeof metadata.imageContractDocumentSha256 === "string" || typeof metadata.videoContractDocumentSha256 === "string");
  add(declaredOperations ? "declaration" : contractOperations ? "contract" : "inference", "operations", operations);
  const capability = String(model.capability ?? metadata.catalogCapability ?? metadata.modality ?? metadata.modelKind ?? "").toLowerCase();
  const categoryDeclared = metadata.catalogGenerationDeclarationSource === "official-category-tag" || metadata.langframeCatalog === true;
  add(categoryDeclared ? "declaration" : "inference", "catalogCapability", capability ? [capability] : []);
  const endpoints = strings(metadata.endpointTypes), endpointMedia = endpointGenerationMediaKinds(endpoints).filter((kind): kind is "image" | "video" => kind !== "music");
  add("declaration", "endpointTypes", endpoints);
  const named = inferGenerationMediaKinds(model.id);
  add("name", "id", named);
  const audioRequest = object(metadata.cangyuanAudioRequest);
  const audioContract = metadata.cangyuanAudioCatalogContract === 1 && typeof audioRequest?.path === "string" &&
    /^\/v1\/audio\/(?:speech|transcriptions)$/u.test(audioRequest.path);
  if (audioContract) add("contract", "cangyuanAudioRequest.path", [String(audioRequest!.path)]);
  const audioEndpoint = endpoints.some(endpoint => /^(?:\/(?:v1\/)?audio\/(?:speech|transcriptions|translations)|audio|speech|tts|stt|transcription)$/iu.test(endpoint));
  const podcast = model.id === "mu1-muse-podcast" && [identity.sourceUrl, metadata.documentationUrl].some(value => {
    try { return typeof value === "string" && new URL(value).origin === "https://ai.cangyuansuanli.cn"; } catch { return false; }
  });
  if (podcast) add("contract", "documented-audio-output", ["mu1-muse-podcast"]);
  const audio = outputs.includes("audio") || operations.includes("music.generate") || audioContract || audioEndpoint ||
    ["music", "audio", "speech", "tts", "stt", "transcription"].includes(capability) || podcast;
  const outputMedia = outputs.filter((kind): kind is "image" | "video" => kind === "image" || kind === "video");
  const declaredOutputs = provenance?.basis === "raw-field" ? provenance.values.map(normalize) : declaredOutput ? outputs : [];
  const declaredOutputMedia = declaredOutputs.filter((kind): kind is "image" | "video" => kind === "image" || kind === "video");
  const strongOperationMedia = declaredOperations || contractOperations ? operationMedia : [];
  const categoryMedia: Array<"image" | "video"> = categoryDeclared && (capability === "image" || capability === "video") ? [capability] : [];
  const mediaKinds = [...new Set([...outputMedia, ...operationMedia, ...categoryMedia, ...endpointMedia])];
  const onlyText = declaredOutputs.length > 0 && declaredOutputs.every(value => value === "text");
  const textDeclaration = declaredOutput && onlyText && !hasUnknownOutput || categoryDeclared && ["text", "chat"].includes(capability) && !hasUnknownOutput;
  // Audio transcription produces text too. Without an exact audio contract,
  // audio-only material input is a reason to retain/review, not proof of an
  // audio capability. Optional text prompts do not change that ambiguity.
  const inputs = strings(model.inputKinds).map(normalize);
  const possibleTranscription = textDeclaration && inputs.includes("audio") && inputs.every(kind => kind === "audio" || kind === "text");
  if (possibleTranscription && !audio) add("inference", "audio-input-text-output", inputs);
  const conflictingMedia = textDeclaration && (operationMedia.length > 0 || outputMedia.length > 0 || categoryMedia.length > 0 || endpointMedia.length > 0);
  // The legacy podcast uses a video-shaped transport for audio. That exact
  // exception must not hide a later output declaration or an evidence conflict.
  const strongMedia = declaredOutputMedia.length > 0 || strongOperationMedia.length > 0 || categoryMedia.length > 0;
  let kind: ModelProductScopeKind;
  if (identity.modelId !== model.id) kind = "conflict";
  else if ((podcast || audioContract && !outputMedia.length) && !strongMedia && !conflictingMedia) kind = "audio-music";
  else if (conflictingMedia || categoryDeclared && ["text", "chat"].includes(capability) && outputMedia.length > 0) kind = "conflict";
  else if (declaredOutputMedia.length || strongOperationMedia.length || categoryMedia.length || endpointMedia.length) kind = "media";
  else if (audio) kind = "audio-music";
  else if (possibleTranscription) kind = "unknown";
  else if (textDeclaration) kind = "text-only";
  else kind = "unknown";
  return { kind, identity: { ...identity }, retained: kind !== "text-only", needsReview: kind === "unknown" || kind === "conflict", mediaKinds, evidence };
}

export function isModelInProductScope(model: ModelProductScopeFacts, identity?: ModelProductScopeIdentity): boolean {
  return classifyModelProductScope(model, identity).retained;
}

/** Read a server-owned current-fact overlay without rewriting the archived text
 * rows. This is not membership evidence: settings must reject overlay writes,
 * and changing credentials/source/account/group must clear the overlay.
 * Current rows can only shadow an archived text ID still in the saved raw Key
 * receipt. Runtime/UI callers keep their own operation and permission checks. */
export function currentModelCatalog(config?: Readonly<Record<string, unknown>>): ModelDescriptor[] {
  if (!config) return [];
  const scopeShape = (row: Record<string, unknown>): boolean =>
    (row.operations === undefined || Array.isArray(row.operations) && row.operations.every(operation => typeof operation === "string")) &&
      (row.outputKinds === undefined || Array.isArray(row.outputKinds) && row.outputKinds.every(kind => typeof kind === "string")) &&
      (row.metadata === undefined || Boolean(object(row.metadata)));
  // Historical catalog schemas also accepted ID-only rows. Preserve those
  // exact objects; callers keep their existing normalization at the read edge.
  const history: ModelDescriptor[] = Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels.filter((item): item is ModelDescriptor =>
    Boolean(object(item) && typeof item.id === "string" && item.id.length > 0)) : [];
  if (!Array.isArray(config.modelScopeCurrentModels) || config.modelScopeCurrentModels.length === 0) return history;
  if (!["live", "partial", "failed", "stale"].includes(String(config.modelScanStatus))) return history;
  const members = new Set(strings(config.scannedModelIds));
  const archivedText = new Set(history.filter(model => scopeShape(model as unknown as Record<string, unknown>) &&
    classifyModelProductScope(model).kind === "text-only").map(model => model.id));
  const rows: ModelDescriptor[] = Array.isArray(config.modelScopeCurrentModels) ? config.modelScopeCurrentModels.filter((item): item is ModelDescriptor => {
    const row = object(item);
    return Boolean(row && typeof row.id === "string" && row.id.length > 0 && (row.name === undefined || typeof row.name === "string") &&
      Array.isArray(row.operations) && scopeShape(row));
  }) : [];
  const current = new Map(rows.filter(model => members.has(model.id) && archivedText.has(model.id) &&
    ["media", "unknown", "conflict"].includes(classifyModelProductScope(model).kind)).map(model => [model.id, model]));
  return history.map(model => current.get(model.id) ?? model);
}
