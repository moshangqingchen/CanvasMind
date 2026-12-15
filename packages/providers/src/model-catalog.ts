import type { ModelDescriptor, ProviderOperation } from "./contracts.js";
import { catalogPriceLabel } from "./catalog-pricing.js";
import { modelInterfaceEvidence } from "./documented-interface.js";
import { inferredMediaOperations, modelGenerationMediaKinds } from "./model-media.js";
import { captureModelOutputEvidence, readModelOutputEvidence } from "./model-product-scope.js";
import { remainingVideoModel, remainingVideoSupplier } from "./remaining-video-contracts.js";
import { chuangxiangVideoModel, isChuangxiangVideoConnection } from "./chuangxiang-video-contract.js";

export interface ProviderCatalogGroup {
  id: string;
  label: string;
  modelIds: readonly string[];
}

export interface ProviderCatalogScan {
  models: ModelDescriptor[];
  groups: ProviderCatalogGroup[];
  checkedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 256): string | undefined {
  if (typeof value !== "string") return undefined;
  const result = value.trim();
  return result ? result.slice(0, max) : undefined;
}

function number(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value.replace(/[$￥¥,\s]/gu, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function operationsForModel(
  id: string,
  value: Record<string, unknown>,
  facts: ReturnType<typeof parseProviderModelFacts>,
): ProviderOperation[] {
  const declared = value.operations ?? value.capabilities;
  if (Array.isArray(declared) && (!isRecord(value.metadata) || value.metadata.operationsSource !== "inferred")) {
    const operations = declared.filter(
      (item): item is ProviderOperation =>
        item === "image.generate" ||
        item === "image.edit" ||
        item === "video.generate" ||
        item === "video.image-to-video" ||
        item === "music.generate",
    );
    return operations;
  }
  const metadata = isRecord(value.metadata) ? value.metadata : {};
  return inferredMediaOperations(modelGenerationMediaKinds({ id, operations: [], ...(facts.outputKinds ? { outputKinds: facts.outputKinds } : {}),
    metadata: { ...metadata, ...facts.metadata, operationsSource: "inferred" } }));
}

type ModelFactsSource = "model-api" | "supplier-catalog";

function modalities(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const aliases: Record<string, string> = { images: "image", videos: "video", audios: "audio" };
  return [...new Set(value.filter((item): item is string => typeof item === "string")
    .map(item => item.trim().toLowerCase()).map(item => aliases[item] ?? item))];
}

/** Only explicit upload/input limits are read from prose; output counts are unrelated. */
function documentedInputCount(documentation: string, kind: "image" | "video" | "audio"): number | undefined {
  const chinese = { image: "(?:图片|图像)", video: "视频", audio: "音频" }[kind];
  const patterns = [
    new RegExp(`(?:最多|至多)\\s*(?:支持|可)?\\s*(?:上传|输入|附加)\\s*(\\d+)\\s*(?:张|个|段|条)?\\s*${chinese}`, "iu"),
    new RegExp(`${chinese}\\s*(?:输入|上传)(?:数量)?\\s*(?:上限(?:为)?|最多(?:为)?|[:：])\\s*(\\d+)`, "iu"),
    new RegExp(`(?:upload|attach|input)\\s+(?:up to\\s+|at most\\s+|a maximum of\\s+)?(\\d+)\\s+(?:input\\s+)?${kind}s?\\b`, "iu"),
    new RegExp(`(?:up to|at most|maximum(?: of)?)\\s+(\\d+)\\s+input\\s+${kind}s?\\b`, "iu"),
    new RegExp(`(?:maximum|max)\\s+(?:number of\\s+)?input\\s+${kind}s?\\s*[:=]?\\s*(\\d+)`, "iu"),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(documentation);
    if (match) return Number(match[1]);
  }
  return undefined;
}

/** Preserve explicit model facts separately from the scanner's display defaults. */
export function parseProviderModelFacts(entry: Record<string, unknown>, source: ModelFactsSource = "model-api"): {
  inputKinds?: ModelDescriptor["inputKinds"];
  outputKinds?: ModelDescriptor["outputKinds"];
  limits?: ModelDescriptor["limits"];
  metadata: Record<string, unknown>;
} {
  const metadata = isRecord(entry.metadata) ? entry.metadata : {};
  const capabilities = isRecord(entry.capabilities) ? entry.capabilities : {};
  const architecture = isRecord(entry.architecture) ? entry.architecture : {};
  const documentation = [entry.documentation, entry.docs].filter(isRecord);
  const records = [entry, metadata, capabilities, architecture,
    ...documentation.flatMap(value => [value, ...(isRecord(value.capabilities) ? [value.capabilities] : [])])];
  const input = modalities(entry.input_modalities ??
    (metadata.inputKindsSource === "inferred" ? undefined : entry.inputKinds) ??
    records.map(record => record.input_modalities ?? record.inputModalities).find(Array.isArray));
  const outputValue = entry.output_modalities ??
    (metadata.outputKindsSource === "inferred" ? undefined : entry.outputKinds) ??
    records.map(record => record.output_modalities ?? record.outputModalities).find(Array.isArray);
  const output = modalities(outputValue);
  const directOutput = entry.output_modalities != null;
  const normalizedOutput = !directOutput && metadata.outputKindsSource !== "inferred" && entry.outputKinds != null;
  const priorOutputEvidence = readModelOutputEvidence(metadata.modelOutputEvidence);
  const recordNames = ["entry", "metadata", "capabilities", "architecture", ...documentation.flatMap((value, index) =>
    [`documentation[${index}]`, ...(isRecord(value.capabilities) ? [`documentation[${index}].capabilities`] : [])])];
  const nestedOutputIndex = records.findIndex(record => Array.isArray(record.output_modalities ?? record.outputModalities));
  const outputField = directOutput ? "output_modalities" : normalizedOutput ? "outputKinds"
    : `${recordNames[nestedOutputIndex] ?? "entry"}.${records[nestedOutputIndex]?.output_modalities != null ? "output_modalities" : "outputModalities"}`;
  // The runtime normalization above stays unchanged. Scope separately retains
  // unknown raw outputs and never promotes a source-less saved text default.
  const rawOutputFields = records.flatMap((record, index) => ["output_modalities", "outputModalities"].flatMap(key =>
    Array.isArray(record[key]) ? [{ field: `${recordNames[index]}.${key}`, values: record[key] as unknown[] }] : []));
  const rawOutputEvidence = rawOutputFields.length ? captureModelOutputEvidence(rawOutputFields.flatMap(item => item.values),
    rawOutputFields.map(item => item.field).join("|"), "raw-field") : undefined;
  const outputEvidence = rawOutputEvidence ?? (Array.isArray(outputValue) ? normalizedOutput && priorOutputEvidence ? priorOutputEvidence
    : captureModelOutputEvidence(outputValue, outputField, normalizedOutput ? "normalized-field" : "raw-field") : undefined);
  const normalizedDeclared = normalizedOutput && (metadata.modelOutputNormalizedDeclared === true ||
    !priorOutputEvidence && metadata.outputKindsSource === "declared");
  const prose = records.flatMap(record => [record.description, record.documentation, record.notes, record.text, record.content])
    .flatMap(value => typeof value === "string" ? [value.slice(0, 16000)] : []).join("\n");
  const limits: NonNullable<ModelDescriptor["limits"]> = {};
  const limitSources: Record<string, "declared" | "documentation"> = {};
  const limitRecords = records.flatMap(record => [record, record.limits, record.inputLimits, record.input_limits].filter(isRecord));
  for (const kind of ["image", "video", "audio"] as const) {
    const title = `${kind[0]!.toUpperCase()}${kind.slice(1)}`;
    const key = `maxInput${title}s` as "maxInputImages" | "maxInputVideos" | "maxInputAudios";
    const aliases = [key, `max_input_${kind}s`, `max_input_${kind}_count`, `max_${kind}_inputs`];
    const inputRecords = records.flatMap(record => [record.inputLimits, record.input_limits].filter(isRecord));
    const declared = [...limitRecords.flatMap(record => aliases.map(alias => number(record[alias]))),
      ...inputRecords.flatMap(record => [number(record[`max_${kind}s`]), number(record[`${kind}_limit`]), number(record[`${kind}s`])])]
      .find(value => value !== undefined && Number.isSafeInteger(value) && value >= 0);
    const documented = declared === undefined ? documentedInputCount(prose, kind) : undefined;
    const count = declared ?? documented;
    if (count !== undefined && Number.isSafeInteger(count) && count >= 0) {
      limits[key] = count;
      limitSources[key] = declared === undefined ? "documentation" : "declared";
    }
  }
  const total = limitRecords.flatMap(record => [record.maxInputAssets, record.max_input_assets, record.maxAttachments, record.max_attachments].map(number))
    .find(value => value !== undefined && Number.isSafeInteger(value) && value >= 0);
  if (total !== undefined) {
    limits.maxInputAssets = total;
    limitSources.maxInputAssets = "declared";
  }
  const protocol = records.map(record => text(record.protocol)).find(Boolean);
  // Preserve explicit upstream identities, including conflicts/dynamic routes.
  // Similar names and reseller suffixes are never an identity mapping.
  const officialModelCandidates = [...new Set(records.flatMap(record => [
    record.officialModelId, record.official_model, record.upstreamModelId, record.upstream_model,
    record.base_model, record.actual_model, record.aliasFor, record.alias_for,
    ...(Array.isArray(record.officialModelCandidates) ? record.officialModelCandidates : []),
  ]).flatMap(value => typeof value === "string" && value.trim() ? [value.trim().slice(0, 256)] : []))];
  const kind = text(entry.type ?? entry.kind ?? metadata.modelKind);
  const catalogCapability = text(entry.capability ?? metadata.catalogCapability ?? metadata.modality);
  return {
    ...(input ? { inputKinds: input.filter((v): v is NonNullable<ModelDescriptor["inputKinds"]>[number] => ["text", "image", "image[]", "video", "video[]", "audio", "audio[]"].includes(v)) } : {}),
    ...(output ? { outputKinds: output.filter((v): v is NonNullable<ModelDescriptor["outputKinds"]>[number] => ["text", "image", "image[]", "video", "video[]", "audio", "audio[]"].includes(v)) } : {}),
    ...(Object.keys(limits).length ? { limits } : {}),
    metadata: {
      modelFactsSource: source,
      ...modelInterfaceEvidence(entry),
      inputKindsSource: input ? "declared" : "inferred",
      outputKindsSource: output ? "declared" : "inferred",
      ...(outputEvidence ? { modelOutputEvidence: outputEvidence } : {}),
      ...(outputEvidence?.basis === "normalized-field" ? { modelOutputNormalizedDeclared: normalizedDeclared } : {}),
      ...(Object.keys(limitSources).length ? { inputLimitSources: limitSources } : {}),
      ...(protocol ? { protocol } : {}),
      ...(officialModelCandidates.length ? { officialModelCandidates } : {}),
      ...(kind ? { modelKind: kind } : {}),
      ...(catalogCapability && ["image", "video", "music", "chat", "text", "audio", "other"].includes(catalogCapability)
        ? { catalogCapability } : {}),
    },
  };
}

function pricing(value: Record<string, unknown>): {
  priceLabel?: string;
  billingLabel?: string;
} {
  const nested = [value.pricing, value.price, value.billing].find(isRecord);
  const priceLabel =
    catalogPriceLabel(value) ??
    text(value.priceLabel) ??
    text(value.price_label) ??
    text(value.billingLabel) ??
    text(value.billing_label) ??
    text(typeof value.price === "string" ? value.price : undefined) ??
    (typeof value.price === "number" ? String(value.price) : undefined) ??
    (nested
      ? (text(nested.label) ??
        text(nested.priceLabel) ??
        (() => {
          const input = number(nested.input ?? nested.input_price);
          const output = number(nested.output ?? nested.output_price);
          if (input === undefined && output === undefined) return undefined;
          return [
            input === undefined ? "" : `输入 ${input}/1M`,
            output === undefined ? "" : `输出 ${output}/1M`,
          ]
            .filter(Boolean)
            .join(" · ");
        })())
      : undefined);
  const billingLabel =
    text(value.billingLabel) ??
    text(value.billing_label) ??
    text(value.billingMode) ??
    text(value.billing_mode) ??
    (nested ? (text(nested.unit) ?? text(nested.dimension)) : undefined);
  return {
    ...(priceLabel ? { priceLabel: priceLabel.slice(0, 256) } : {}),
    ...(billingLabel ? { billingLabel: billingLabel.slice(0, 128) } : {}),
  };
}

function entriesFromPayload(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload))
    return payload.filter(isRecord) as Record<string, unknown>[];
  if (!isRecord(payload)) return [];
  const candidates = [
    payload.data,
    payload.models,
    payload.items,
    payload.result,
  ];
  return candidates.flatMap((candidate) => {
    if (Array.isArray(candidate))
      return candidate.filter(isRecord) as Record<string, unknown>[];
    if (isRecord(candidate))
      return Object.entries(candidate).flatMap(([id, value]) =>
        isRecord(value) ? [{ id, ...value }] : [],
      );
    return [];
  });
}

function officialSecureCatalogSource(baseUrl: string | undefined): boolean {
  try {
    const url = new URL(baseUrl ?? "");
    return url.origin === "https://token.secure-skill.com" && !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname);
  } catch { return false; }
}

/**
 * Convert common OpenAI-compatible model responses into isolated descriptors.
 * The parser is deliberately conservative: unknown models remain visible,
 * but are never marked canvas-runnable unless their id/type implies an image
 * or video protocol. Price fields are copied into metadata for the settings
 * panel and model selector.
 */
export function scanProviderModelCatalog(
  payload: unknown,
  options: { defaultModel?: string; checkedAt?: string; baseUrl?: string; modelGroup?: string; groupDescription?: string;
    officialGroupId?: string | number; manualProtocol?: unknown; keyInventory?: boolean } = {},
): ProviderCatalogScan {
  const byId = new Map<string, ModelDescriptor>();
  const groupIds = new Map<string, string[]>();
  const entries = entriesFromPayload(payload);
  const currentKeyModelIds = options.keyInventory === true ? entries.flatMap(entry => {
    const id = text(entry.id ?? entry.model_name ?? entry.model ?? entry.name);return id ? [id] : [];
  }) : undefined;
  for (const entry of entries) {
    const rawId = text(
      entry.id ?? entry.model_name ?? entry.model ?? entry.name,
    );
    const id = rawId;
    if (!id) continue;
    const name = text(entry.display_name ?? entry.name) ?? id;
    const facts = parseProviderModelFacts(entry);
    const operations = operationsForModel(id, entry, facts);
    // A music name/output identifies its node type, but never proves a music
    // HTTP transport. Dedicated supplier and explicitly saved contracts bind later.
    const unboundMusic = operations.includes("music.generate");
    const unboundWeAiSeedance = remainingVideoSupplier(options.baseUrl) === "weai" && /^seedance-2\.0(?:-|$)/iu.test(id);
    const canvasRunnable = operations.length > 0 && !/^midjourney(?:[-_]|$)/iu.test(id) && !unboundMusic && !unboundWeAiSeedance;
    const prices = pricing(entry);
    const group =
      text(
        entry.group ??
          entry.model_group ??
          entry.modelGroup ??
          entry.category ??
          entry.channel,
      ) ?? "默认群组";
    const descriptor: ModelDescriptor = {
      id,
      name,
      description:
        text(entry.description) ??
        (operations.length > 0
          ? "由当前供应商 API 实时返回的模型。"
          : "由当前供应商 API 实时返回；画布协议尚未验证。"),
      operations,
      inputKinds: facts.inputKinds ?? [
        "text",
        ...(operations.some((op) => op.startsWith("image."))
          ? (["image"] as const)
          : []),
      ],
      outputKinds: facts.outputKinds ?? (operations.length ? [...new Set(operations.map(operation =>
        operation.startsWith("video.") ? "video" as const : operation.startsWith("image.") ? "image" as const : "audio" as const))] : ["text"]),
      isDefault: id === options.defaultModel,
      ...(facts.limits ? { limits: facts.limits } : {}),
      metadata: {
        ...facts.metadata,
        operationsSource: Array.isArray(entry.operations ?? entry.capabilities) &&
          (isRecord(entry.metadata) ? entry.metadata.operationsSource !== "inferred" : true) ? "declared" : "inferred",
        canvasRunnable,
        ...(canvasRunnable
          ? {}
          : { canvasUnavailableReason: unboundMusic ? "尚未验证该模型的音乐生成调用协议" : unboundWeAiSeedance ? "We-AI SD2 调用协议的请求路径尚未确认" : "尚未验证该模型的画布调用协议" }),
        ...(prices.priceLabel ? { priceLabel: prices.priceLabel } : {}),
        ...(prices.billingLabel ? { billingLabel: prices.billingLabel } : {}),
        catalogGroup: group,
      },
    };
    const videoSupplier = remainingVideoSupplier(options.baseUrl);
    const hasDeclaredNonVideoOutput = facts.metadata.outputKindsSource === "declared" && !modelGenerationMediaKinds(descriptor).includes("video");
    const documentedVideo = videoSupplier && !hasDeclaredNonVideoOutput && (videoSupplier !== "secure" || officialSecureCatalogSource(options.baseUrl)) ? remainingVideoModel(videoSupplier, id, descriptor, {
      baseUrl: options.baseUrl,
      group: options.modelGroup ?? (group === "默认群组" ? undefined : group), groupDescription: options.groupDescription,
      officialGroupId: options.officialGroupId, manualProtocol: options.manualProtocol, currentKeyModelIds,
    }) : undefined;
    const videoMetadata = documentedVideo ? { ...documentedVideo.metadata, canvasRunnable: documentedVideo.metadata?.jijiuGroupUnavailable !== true } : undefined;
    if (videoMetadata?.canvasRunnable) delete (videoMetadata as Record<string, unknown>).canvasUnavailableReason;
    let current = documentedVideo && videoMetadata ? { ...documentedVideo, metadata: videoMetadata } : descriptor;
    // Sparse Key lists omit modalities for Muse/GF1/Omni. Their exact supplier
    // contract supplies output identity before canvas filtering, never a broad
    // model-name guess or public-catalog permission.
    if (options.keyInventory === true && options.manualProtocol !== true && !hasDeclaredNonVideoOutput &&
        !["manual", "paid-test"].includes(String(descriptor.metadata?.source)) && descriptor.metadata?.protocolEvidence !== "paid-test" &&
        isChuangxiangVideoConnection({ baseUrl: options.baseUrl, accountKeyGroupId: options.officialGroupId,
          accountKeyGroup: options.modelGroup }, id)) {
      const documented = chuangxiangVideoModel(id, descriptor), metadata = { ...documented.metadata, canvasRunnable: true };
      delete (metadata as Record<string, unknown>).canvasUnavailableReason;
      current = { ...documented, metadata };
    }
    if (!byId.has(id)) byId.set(id, current);
    const memberships = Array.isArray(entry.enable_groups)
      ? entry.enable_groups.flatMap((value) =>
          text(value) ? [text(value)!] : [],
        )
      : [group];
    for (const membership of memberships.length ? memberships : [group]) {
      const ids = groupIds.get(membership) ?? [];
      if (!ids.includes(id)) ids.push(id);
      groupIds.set(membership, ids);
    }
  }
  const models = [...byId.values()];
  const groups = [...groupIds.entries()].map(([id, modelIds]) => ({
    id,
    label: id,
    modelIds,
  }));
  return {
    models,
    groups,
    checkedAt: options.checkedAt ?? new Date().toISOString(),
  };
}
