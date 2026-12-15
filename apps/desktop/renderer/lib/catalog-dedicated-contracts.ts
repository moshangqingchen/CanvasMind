import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { bananaImageRoute, canApplyCangyuanCurrentContract, isCangyuanMusicRequest, isCangyuanNativeSeedanceRequest,
  isCangyuanVideoRequest, isCangyuanCurrentRequest, cangyuanCurrentModel, cangyuanCurrentTransport, cangyuanVideoModel,
  isChuangxiangVideoConnection, isChuangxiangImageConnection, isChuangxiangMidjourneyConnection, isJiasuImageConnection,
  isJijiuOpenAIImage, jijiuImageGroupAllowed, isPdogImageConnection, isSecureSkillImageConnection, isSecureSkillSeedreamConnection,
  isTk1688ApiUrl,
  isFriModelMidjourneyConnection,
  remainingVideoModel, remainingVideoSupplier, remainingVideoTransport, type ModelDescriptor, type ProviderOperation, type RestConnectorConfig } from "@super-canvas/providers";
import { cOpenImageRoute } from "@super-canvas/providers/c-open-image-contract";
import { isTk1688SelfopImageModel, isTk1688GrokImageConnection, tk1688GrokImageModel } from "@super-canvas/providers/tk1688-model-policy";
import { isGenimageImageConnection } from "@super-canvas/providers/genimage-image-capabilities";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { catalogConnectionScopes } from "./catalog-source-plan";
import { catalogContractFromDocumented, type CatalogContractObservation } from "./catalog-contract-policy";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { applyChentuImageCapabilities } from "./chentu-image-capabilities";
import { chentuFallbackImageDescriptor } from "./chentu-catalog";
import { cyberAfeiDocumentedModel, cyberAfeiConnectorForModels } from "./cyberafei-catalog";
import { friModelFallbackImageDescriptor } from "./frimodel-presets";
import { applyMiaowuImageSchema, type MiaowuImageSchemaContract } from "./miaowu-image-schema";
import { applyMiaowuVideoSchema, type MiaowuVideoSchemaContract } from "./miaowu-video-schema";
import { MIAOWU_CONNECTOR, MIAOWU_IMAGE_OVERRIDE } from "./miaowu-presets";
import { miaowuCurrentChatReplacesLegacySchema, miaowuLegacySchemaToCurrentChat, retainMiaowuLegacyDreamChatPrice } from "./miaowu-current-chat-contract";
import { matchesSupplierTemplate } from "./supplier-template-source";
import { supplierKeyForConnection } from "./supplier-identity";
import { MIKOTO_IMAGE_1K_GROUP, mikotoConnectorForGroup, mikotoGroup } from "./mikoto-presets";
import { catalogModelNeedsEnrichment, classifyModelProductScope, connectionModelScopeIdentity } from "./model-product-scope";

const protectedModel = (model: ModelDescriptor) => ["manual", "paid-test"].includes(String(model.metadata?.source)) || model.metadata?.protocolEvidence === "paid-test";
const denied = (model: ModelDescriptor) => /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthor|forbidden|not.?returned/iu.test(String(model.metadata?.canvasUnavailableReason ?? ""));
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** The router uses these same origin/group/model predicates. No saved/template route is consulted. */
function nativeAdapterForKind(connection: ProviderConnectionRecord, model: ModelDescriptor, kind: "image" | "video" | "music"): string | undefined {
  const { config, provider } = connection, id = model.id, baseUrl = String(config.baseUrl);
  if (config.manualProtocol === true || config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage)) ||
    !["openai", "weai", "rest"].includes(provider) || model.metadata?.canvasRunnable === false || denied(model)) return;
  if (kind === "image") {
    if (provider === "openai" && id !== "mj_describe" && isFriModelMidjourneyConnection(config, id)) return "frimodel-midjourney-native";
    if (!protectedModel(model) && isTk1688GrokImageConnection(connection, id)) return "tk1688-grok-images";
    // The existing OpenAI adapter preserves these exact merchant IDs and uses
    // Tk1688's own size/quality policy. A public description is never a route
    // or permission predicate; the caller still requires current-Key evidence.
    const tkUrl = isTk1688ApiUrl(baseUrl) ? new URL(baseUrl) : undefined;
    if (provider === "openai" && tkUrl && !tkUrl.search && !tkUrl.hash && /^\/(?:v1\/?)?$/u.test(tkUrl.pathname) &&
      !["empty", "unauthorized"].includes(String(config.modelScanStatus)) && !protectedModel(model) &&
      config.autoProtocol !== false && (!Array.isArray(config.manualModels) || !config.manualModels.some(row => record(row).id === id)) &&
      (/^(?:gpt-image-2(?:-(?:low|medium|high))?|gpt-image-2\.5(?:-(?:flare|sunburst))?)(?:@s\d+c\d+)?$/u.test(id) ||
        /^gpt-image-2\.6(?:-(?:flare|sunburst))?$/u.test(id) || isTk1688SelfopImageModel(id))) return "tk1688-images";
    const banana = bananaImageRoute(connection, id);
    if (banana && !banana.unavailableReason) return "banana-native";
    if (provider === "openai" && cOpenImageRoute(config, id)) return "c-open-native";
    if (provider === "openai" && isGenimageImageConnection(config, id)) return "genimage-native";
    if (["openai", "rest"].includes(provider) && isJiasuImageConnection(config, id)) return "jiasu-native";
    if (["openai", "rest"].includes(provider) && isJijiuOpenAIImage(config, id) && jijiuImageGroupAllowed(config, id)) return "jijiu-native";
    if (provider === "openai" && isPdogImageConnection(config, id)) return "pdog-native";
    if (provider === "openai" && isChuangxiangImageConnection(config, id)) return "chuangxiang-native";
    if (["openai", "rest"].includes(provider) && isChuangxiangMidjourneyConnection(config, id)) return "chuangxiang-midjourney";
    if (provider === "openai" && (isSecureSkillImageConnection(config, id) || isSecureSkillSeedreamConnection(config, id))) return "secure-skill-native";
    if (provider === "rest" && canApplyCangyuanCurrentContract(config, baseUrl, id)) return "cangyuan-current";
    if (["openai", "weai"].includes(provider) && matchesSupplierTemplate(connection)) {
      const supplier = supplierKeyForConnection(connection), group = String(config.accountKeyGroup ?? config.modelGroup ?? "");
      if (supplier === "chentu" && chentuFallbackImageDescriptor(id, group)?.metadata?.protocol === "openai-images") return "chentu-images";
      if (supplier === "frimodel" && friModelFallbackImageDescriptor(id, group)?.metadata?.protocol === "frimodel-images") return "frimodel-images";
      if (supplier === "weai" && ["4", "6", "19", "24", "35"].includes(String(config.accountKeyGroupId ?? "")) &&
          ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"].includes(id)) return "weai-images";
      if (supplier === "mikoto" && /^gpt-image-2\.6-(?:flare|sunburst)$/u.test(id)) return "mikoto-images";
      if (["openai", "mikoto", "weai"].includes(supplier) && /^gpt-image-(?:1(?:\.5)?|2(?:\.5)?)(?:-(?:low|medium|high|flare|sunburst|adobe|az|1k|2k|4k))*$/iu.test(id)) return `${supplier}-images`;
    }
    return;
  }
  if (kind === "music" && provider === "rest" && isCangyuanMusicRequest(id, baseUrl)) return "cangyuan-music";
  if (kind === "video") {
    if (provider === "rest" && isCangyuanVideoRequest(id, baseUrl)) return "cangyuan-video";
    if (["openai", "rest"].includes(provider) && isCangyuanNativeSeedanceRequest(id, baseUrl)) return "cangyuan-video";
    if (["openai", "rest"].includes(provider) && isChuangxiangVideoConnection(config, id)) return "chuangxiang-video";
    const supplier = remainingVideoSupplier(baseUrl), context = { baseUrl, manualProtocol: config.manualProtocol,
      currentKeyModelIds: Array.isArray(config.scannedModelIds) ? config.scannedModelIds.filter((id): id is string => typeof id === "string") : undefined,
      group: String(config.accountKeyGroup ?? config.modelGroup ?? ""), model,
      officialGroupId: typeof config.accountKeyGroupId === "string" || typeof config.accountKeyGroupId === "number" ? config.accountKeyGroupId : undefined,
      groupDescription: String(config.supplierGroupDescription ?? config.groupDescription ?? "") };
    if (supplier && remainingVideoModel(supplier, id, model, context) && remainingVideoTransport(supplier, id, context)) return `${supplier}-video`;
  }
}

function nativeAdapter(connection: ProviderConnectionRecord, model: ModelDescriptor): string | undefined {
  if (!model.operations.length) return;
  if (model.operations.every(operation => operation.startsWith("image."))) return nativeAdapterForKind(connection, model, "image");
  if (model.operations.every(operation => operation.startsWith("video."))) return nativeAdapterForKind(connection, model, "video");
  if (model.operations.every(operation => operation === "music.generate")) return nativeAdapterForKind(connection, model, "music");
}

function withoutSavedTransports(connection: ProviderConnectionRecord): ProviderConnectionRecord {
  const config = { ...connection.config };
  for (const key of ["connector", "modelProtocolTemplate", "autoModelInterfaces", "modelInterfaces", "modelCatalogModels", "modelScopeCurrentModels"]) delete config[key];
  return { ...connection, config };
}
function builtinRestContract(connection: ProviderConnectionRecord, model: ModelDescriptor): { adapter: string; model: ModelDescriptor; connector: RestConnectorConfig } | undefined {
  if (connection.provider !== "rest" || !matchesSupplierTemplate(connection) || protectedModel(model) || denied(model) ||
    connection.config.manualProtocol === true || connection.config.supplierArchived === true || ["agent", "disabled"].includes(String(connection.config.usage))) return;
  const config = connection.config, supplier = supplierKeyForConnection(connection), context = { baseUrl: config.baseUrl,
    group: String(config.accountKeyGroup ?? config.modelGroup ?? ""), model, manualProtocol: config.manualProtocol,
    officialGroupId: typeof config.accountKeyGroupId === "string" || typeof config.accountKeyGroupId === "number" ? config.accountKeyGroupId : undefined };
  if (supplier === "cangyuan" && new URL(String(config.baseUrl)).origin === "https://ai.cangyuansuanli.cn" &&
    config.autoProtocol !== false && isCangyuanCurrentRequest(model.id, String(config.baseUrl)) &&
    (!Array.isArray(config.manualModels) || !config.manualModels.some(row => record(row).id === model.id))) {
    const descriptor = completeBuiltinDescriptor(cangyuanCurrentModel(model)), transport = cangyuanCurrentTransport(model.id);
    if (model.outputKinds?.length && !model.outputKinds.some(kind => descriptor.outputKinds?.includes(kind))) return;
    if (transport?.submit && transport.output) return { adapter: "cangyuan-current", model: descriptor,
      connector: { auth: { type: "bearer" }, assetsRequirePublicUrls: descriptor.metadata?.remoteMediaUrlsOnly === true,
        statusMap: { queued: "queued", in_progress: "running", completed: "succeeded", failed: "failed" },
        restrictModels: true, models: [descriptor], ...transport, submit: transport.submit, output: transport.output } };
  }
  if (supplier === "cyberafei") {
    const endpoints = model.metadata?.endpointTypes;
    const descriptor = cyberAfeiDocumentedModel(model.id, Array.isArray(endpoints) && endpoints.length ? { endpointTypes: endpoints.filter((value): value is string => typeof value === "string") } : undefined, context);
    if (descriptor && descriptor.metadata?.canvasRunnable !== false && descriptor.operations.length &&
      (!model.outputKinds?.length || !descriptor.outputKinds?.length || model.outputKinds.some(kind => descriptor.outputKinds!.includes(kind))))
      return { adapter: "cyberafei-rest", model: completeBuiltinDescriptor(descriptor), connector: cyberAfeiConnectorForModels([descriptor], context) };
  }
  if (supplier === "mikoto" && config.preset === "mikoto-pro") {
    const stableGroupId = String(config.accountKeyGroupId ?? "");
    const displayGroup = mikotoGroup(config.accountKeyGroup ?? config.modelGroup);
    // Group5 Flare/Sunburst receipts belong to its official stable identity,
    // including a rename. A reused display name must not grant another Key's
    // group that exact built-in contract.
    const group = stableGroupId === "5" ? mikotoGroup(MIKOTO_IMAGE_1K_GROUP) : displayGroup;
    if (stableGroupId && stableGroupId !== "5" && group?.id === MIKOTO_IMAGE_1K_GROUP &&
      ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"].includes(model.id)) return;
    const descriptor = group?.provider === "rest" ? group.models.find(row => row.id === model.id) : undefined;
    if (group && descriptor && (!model.outputKinds?.length || !descriptor.outputKinds?.length || model.outputKinds.some(kind => descriptor.outputKinds!.includes(kind))))
      return { adapter: "mikoto-rest", model: completeBuiltinDescriptor(descriptor), connector: mikotoConnectorForGroup(group.id) };
  }
}
/** Older built-in descriptors omitted canonical media arrays although their
 * exact adapter's operation and limits already define them. This fills only
 * those structural fields; no request field, size, price or limit is added. */
function completeBuiltinDescriptor(model: ModelDescriptor): ModelDescriptor {
  const image = model.operations.every(operation => operation.startsWith("image."));
  const video = model.operations.every(operation => operation.startsWith("video."));
  return { ...model, parameters: model.parameters ?? [], limits: model.limits ?? {},
    inputKinds: model.inputKinds ?? ["text", ...(model.operations.includes("image.edit") || model.operations.includes("video.image-to-video") || Number(model.limits?.maxInputImages) > 0 ? ["image" as const, "image[]" as const] : []),
      ...(Number(model.limits?.maxInputVideos) > 0 ? ["video" as const, "video[]" as const] : []), ...(Number(model.limits?.maxInputAudios) > 0 ? ["audio" as const, "audio[]" as const] : [])],
    outputKinds: model.outputKinds ?? (image ? ["image"] : video ? ["video"] : []) };
}
function preservePrice(original: ModelDescriptor, descriptor: ModelDescriptor): ModelDescriptor {
  if (descriptor.metadata?.topazPostProcessing === true && descriptor.metadata.priceConditionsIncomplete === true) return descriptor;
  // These fields constrain a quote's legal billing basis. They belong to the
  // current exact contract, even though their names contain pricing/billing.
  // Historical numeric-price metadata must never replace those restrictions.
  const contractBillingFields = new Set(["billingIncludesInputDuration", "referenceVideoPricingUnpublished", "referenceVideoPricingSourceUrl",
    "referenceVideoPricingUpdatedAt", "priceContractWarning", "videoReferenceVideoBilling", "jijiuReferenceVideoDurationBilling",
    "videoAutomaticBillingSeconds", "chentuBillingUsageSchema", "cangyuanAudioBillingBasis", "cangyuanAudioBillingEvidence", "cangyuanAudioRawBillingValues"]);
  const priceField = (key: string) => /price|pricing|billing/iu.test(key) && !contractBillingFields.has(key);
  const metadata = { ...descriptor.metadata };
  for (const key of Object.keys(metadata)) if (priceField(key)) delete metadata[key];
  for (const [key, value] of Object.entries(original.metadata ?? {})) if (priceField(key)) metadata[key] = value;
  return retainMiaowuLegacyDreamChatPrice({ ...descriptor, name: original.name, pricing: original.pricing, metadata });
}

export interface CatalogDedicatedContractOptions {
  identityEpoch: string;
  observationCycleId: string;
  /** Accepted exact-Key source contributions, never legacy display cache. */
  membershipModelIds?: readonly string[];
}
export interface CatalogDedicatedContracts {
  models: ModelDescriptor[];
  nativeModels: ModelDescriptor[];
  contracts: CatalogContractObservation[];
  nativeBindings: CatalogContractObservation[];
}

/** Compile normalized dedicated facts through the existing pure adapter contracts.
 * This performs no I/O, does not change prices, and cannot mint Key membership. */
export function collectCatalogDedicatedContracts(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined,
  models: readonly ModelDescriptor[], observations: readonly CatalogReadObservation[], options: CatalogDedicatedContractOptions): CatalogDedicatedContracts {
  const scopes = catalogConnectionScopes(connection, supplier), origin = new URL(String(connection.config.baseUrl)).origin;
  const applicable = observations.filter(row => row.receipt.context.identityEpoch === options.identityEpoch &&
    row.receipt.spec.applyScope.supplierSourceId === scopes.apply.supplierSourceId &&
    row.receipt.spec.applyScope.groupIdentity === scopes.apply.groupIdentity &&
    row.receipt.spec.authScope.kind === "connection-key" && isDeepStrictEqual(row.receipt.spec.authScope, scopes.key) &&
    row.receipt.spec.applyScope.connectionIds.includes(connection.id));
  const freshMemberReads = applicable.filter(row => row.receipt.context.observationCycleId === options.observationCycleId &&
    row.receipt.spec.role === "key-membership" && row.receipt.status === "succeeded" && row.receipt.complete && row.receipt.freshness === "live")
    .sort((a, b) => b.receipt.context.dispatchSeq - a.receipt.context.dispatchSeq);
  const freshModels = freshMemberReads.flatMap(row => row.facts.models);
  const freshMembers = new Set(freshModels.filter(model => !denied(model)).map(model => model.id));
  const proven = new Set(options.membershipModelIds ?? []), nativeModels: ModelDescriptor[] = [], contracts: CatalogContractObservation[] = [], nativeBindings: CatalogContractObservation[] = [];
  const safeConnection = withoutSavedTransports(connection);
  // Native predicates must see the just-accepted exact Key inventory, rather
  // than yesterday's saved IDs. freshMembers above already requires the same
  // source, stable group, Key scope, identity epoch and live current cycle.
  if (freshMembers.size) {
    safeConnection.config = { ...safeConnection.config, scannedModelIds: [...freshMembers], modelScanStatus: "live" };
  }
  const eligible = (model: ModelDescriptor) => catalogModelNeedsEnrichment(model, connectionModelScopeIdentity(connection, model.id));
  // Sparse raw IDs may be recognized only by an exact built-in adapter (for
  // example Fri MJ). This pure binder reads no documents/prices. Its result
  // still needs exact current-Key proof below before it can become media.
  const prepared = models.flatMap(model => {
    const wasEligible = eligible(model);
    if (!wasEligible && (protectedModel(model) || denied(model) ||
      !freshMembers.has(model.id) && !(proven.has(model.id) && record(model.metadata?.catalogNativeContract).schemaVersion === 1) ||
      classifyModelProductScope(model, connectionModelScopeIdentity(connection, model.id)).kind === "text-only")) return [];
    if (protectedModel(model)) return [structuredClone(model)];
    // The installed October snapshot retained an automatic Dream schema for
    // this exact alias. A newly accepted same-Key Chat declaration supersedes
    // that historical route; a live schema read in this cycle still wins.
    const member = freshModels.find(row => row.id === model.id);
    const endpoints = member?.metadata?.endpointTypes;
    const currentDream = applicable.some(row => row.receipt.context.observationCycleId === options.observationCycleId &&
      row.receipt.spec.applyScope.modelId === model.id && row.receipt.status === "succeeded" && row.receipt.complete && row.receipt.freshness === "live" &&
      row.facts.sourceFacts?.kind === "miaowu-schema" && row.facts.sourceFacts.contract);
    if (member && !protectedModel(member) && !denied(member) && member.metadata?.catalogMembershipVerified !== false && member.metadata?.catalogMembership !== false &&
        miaowuCurrentChatReplacesLegacySchema(connection, model, { live: true, modelIds: [...freshMembers], endpointTypes: endpoints, liveDream: currentDream }))
      model = miaowuLegacySchemaToCurrentChat(model);
    if (!denied(model) && isTk1688GrokImageConnection(safeConnection, model.id)) model = tk1688GrokImageModel(model.id, model) ?? model;
    const metadata = { ...model.metadata }; delete metadata.catalogContractPolicy;
    if (metadata.canvasRunnable === false && !denied(model) && /契约尚未完整读取|上次型号仅供历史|协议|尚未内置/u.test(String(metadata.canvasUnavailableReason ?? ""))) {
      delete metadata.canvasRunnable; delete metadata.canvasUnavailableReason;
    }
    const candidate = { ...model, metadata };
    // Unknown IDs with no exact candidate never enter even the local binder.
    // The kind-specific predicates only select a candidate, the binder must
    // still return a media descriptor and precise membership must verify it.
    if (!wasEligible && !nativeAdapterForKind(safeConnection, candidate, "image") &&
      !nativeAdapterForKind(safeConnection, candidate, "video") && !builtinRestContract(safeConnection, candidate)) return [];
    return [structuredClone(candidate)];
  });
  // This old binding path sees no saved connector, interfaces or template, so
  // only built-in source-checked adapters can enrich it. It cannot resurrect a
  // custom/private transport or infer a sibling's model override.
  const nativeCandidates = prepared.length ? bindScannedModelProtocols(safeConnection, prepared, safeConnection).models : [];
  // The media binder filters text/retired music rows. Its returned indices
  // cannot identify rows in a mixed Key directory; keep the complete ID.
  const nativeById = new Map(nativeCandidates.map(model => [model.id, model]));
  const preparedIds = new Set(prepared.map(model => model.id));
  let projected = models.map(original => {
    const wasEligible = eligible(original);
    if (!wasEligible && !preparedIds.has(original.id)) return original;
    let candidate = nativeById.get(original.id) ?? original;
    // Rest's Cangyuan adapter normalizes roles into the exact documented fields
    // before sending its native video contract; it does not inherit a saved URL.
    if (connection.provider === "rest" && supplierKeyForConnection(safeConnection) === "cangyuan" && matchesSupplierTemplate(safeConnection) &&
      connection.config.manualProtocol !== true && connection.config.autoProtocol !== false && !protectedModel(original) && !denied(original) &&
      isCangyuanVideoRequest(original.id, String(connection.config.baseUrl)))
      candidate = cangyuanVideoModel({ ...candidate, metadata: { ...candidate.metadata, canvasRunnable: true } });
    const builtin = builtinRestContract(safeConnection, candidate);
    if (builtin) candidate = builtin.model;
    if (!wasEligible && !eligible(candidate)) return original;
    const adapter = builtin?.adapter ?? nativeAdapter(safeConnection, candidate);
    const identity = digest([connection.provider, origin, scopes.key, scopes.apply.supplierSourceId, scopes.apply.groupIdentity ?? "name:", original.id]);
    const marker = record(original.metadata?.catalogNativeContract);
    const accepted = marker.schemaVersion === 1 && marker.identity === identity && marker.adapter === adapter && proven.has(original.id);
    if (!adapter || !freshMembers.has(original.id) && !accepted || original.metadata?.catalogMembershipVerified === false || denied(original))
      return wasEligible ? structuredClone(original) : original;
    const memberSample = applicable.find(row => row.receipt.spec.role === "key-membership" && row.receipt.status === "succeeded" && row.receipt.complete && row.facts.models.some(model => model.id === original.id));
    const checkedAt = memberSample?.receipt.checkedAt ?? (typeof marker.checkedAt === "string" ? marker.checkedAt : undefined);
    let current = preservePrice(original, candidate);
    for (const row of applicable) if (row.receipt.status === "succeeded" && row.receipt.complete &&
      row.facts.sourceFacts?.kind === "chentu-capabilities" && origin === "https://tu.988236.xyz") current = applyChentuImageCapabilities([current],
        { data: row.facts.sourceFacts.capabilities?.map(item => ({ model: item.modelId, sizes: item.sizes })) }, row.receipt.checkedAt)[0]!;
    current = { ...current, metadata: { ...current.metadata, catalogNativeContract: { schemaVersion: 1, identity, adapter, ...(checkedAt ? { checkedAt } : {}) }, canvasRunnable: true } };
    delete (current.metadata as Record<string, unknown>).canvasUnavailableReason;
    if (builtin) {
      if (!checkedAt) return structuredClone(original);
      const bindings: CatalogContractObservation[] = [];
      for (const operation of current.operations) try {
        const compiled = catalogContractFromDocumented({ origin, sourceId: scopes.apply.supplierSourceId, groupIdentity: scopes.apply.groupIdentity ?? "name:",
          modelId: current.id, operation }, builtin.adapter, { model: current, connector: builtin.connector,
            sourceUrl: `${origin}/` });
        bindings.push({ ...compiled, sourceKey: `builtin:${identity}`, checkedAt,
          owner: "automatic", presence: "present", complete: true });
      } catch { /* Existing builder cannot express a complete bundle for this exact model. */ }
      if (bindings.length !== current.operations.length) return structuredClone(original);
      nativeBindings.push(...bindings);
    }
    nativeModels.push(current); return current;
  });
  if (origin === "https://api.miaowuai.store") for (const row of applicable) {
    const fact = row.facts.sourceFacts, id = row.receipt.spec.applyScope.modelId;
    if (row.receipt.status !== "succeeded" || !row.receipt.complete || row.receipt.freshness !== "live" || fact?.kind !== "miaowu-schema" || !fact.contract || !id) continue;
    const contract = fact.contract;
    projected = projected.map(model => {
      if (model.id !== id || !eligible(model) || protectedModel(model) || denied(model)) return model;
      const receipt = { id, sourceUrl: `https://api.miaowuai.store/v1/dream/model_schema?model=${encodeURIComponent(id)}`,
        checkedAt: row.receipt.checkedAt, status: "live" as const, normalizedSchemaSha256: row.facts.contractDigests?.[0] };
      const image = "modes" in contract;
      const descriptor = preservePrice(model, image ? applyMiaowuImageSchema(model, { ...receipt, contract: contract as MiaowuImageSchemaContract })
        : applyMiaowuVideoSchema(model, { ...receipt, contract: contract as MiaowuVideoSchemaContract }));
      if (descriptor.metadata?.parameterSource !== (image ? "dream.image_schema" : "dream.video_schema")) return model;
      const connector = { ...structuredClone(MIAOWU_CONNECTOR), models: [descriptor], modelOverrides: image ? { [id]: structuredClone(MIAOWU_IMAGE_OVERRIDE) } : {} };
      for (const operation of descriptor.operations) {
        try {
          const compiled = catalogContractFromDocumented({ origin, sourceId: scopes.apply.supplierSourceId,
            groupIdentity: scopes.apply.groupIdentity ?? "name:", modelId: id, operation: operation as ProviderOperation }, image ? "miaowu-images" : "miaowu-videos",
          { model: descriptor, connector, sourceUrl: receipt.sourceUrl });
          contracts.push({ ...compiled, sourceKey: row.receipt.spec.sourceKey, checkedAt: row.receipt.checkedAt,
            owner: "automatic", presence: "present", complete: true });
        } catch { /* An unsupported bundle stays pending rather than borrowing an old mapping. */ }
      }
      return descriptor;
    });
  }
  return { models: projected, nativeModels, contracts, nativeBindings };
}

/** The schema parser already validates a complete per-call display tariff.
 * Only its exact Key/group/model price facts are exposed to the P4 reducer. */
export function normalizeCatalogDedicatedPriceFacts(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined,
  observations: readonly CatalogReadObservation[]): CatalogReadObservation[] {
  let origin: string; try { origin = new URL(String(connection.config.baseUrl)).origin; } catch { return [...observations]; }
  if (origin !== "https://api.miaowuai.store") return [...observations];
  const scopes = catalogConnectionScopes(connection, supplier);
  const group = String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? "");
  return observations.map(row => {
    const { spec } = row.receipt, facts = row.facts.sourceFacts, id = spec.applyScope.modelId;
    if (row.receipt.status !== "succeeded" || !row.receipt.complete || row.receipt.freshness !== "live" || spec.role !== "schema" ||
      facts?.kind !== "miaowu-schema" || !facts.contract || !("modes" in facts.contract) || !facts.contract.pricingDisplay || !id ||
      spec.sourceUrl !== `${origin}/v1/dream/model_schema?model=${encodeURIComponent(id)}` || !isDeepStrictEqual(spec.authScope, scopes.key) ||
      spec.applyScope.groupIdentity !== scopes.apply.groupIdentity || spec.applyScope.supplierSourceId !== scopes.apply.supplierSourceId ||
      !spec.applyScope.connectionIds.includes(connection.id) || !facts.contract.pricingDisplay.groups[group]) return row;
    const descriptor = applyMiaowuImageSchema({ id, name: id, operations: ["image.generate"], inputKinds: ["text"], outputKinds: ["image"],
      metadata: { marketplaceGroup: group, catalogPriceOperation: "image.generate" } }, { id, sourceUrl: spec.sourceUrl, checkedAt: row.receipt.checkedAt, status: "live", contract: facts.contract });
    if (!descriptor.pricing) return row;
    return { ...row, facts: { ...row.facts, models: [descriptor] } };
  });
}
