import { remainingVideoModel, type ModelDescriptor } from "@super-canvas/providers";

/** Only this historical automatic schema may yield to a fresh same-Key declaration. */
export function miaowuCurrentChatReplacesLegacySchema(connection: { provider: string; config: Readonly<Record<string, unknown>> }, model: ModelDescriptor,
  evidence: { live: boolean; modelIds: readonly string[]; endpointTypes: unknown; liveDream: boolean }): boolean {
  const { config } = connection, endpoints = evidence.endpointTypes;
  const hasBinding = [config.autoModelInterfaces, config.modelInterfaces].some(value => value && typeof value === "object" && !Array.isArray(value) && (value as Record<string, unknown>)[model.id]);
  const protectedModel = (row: ModelDescriptor) => ["manual", "paid-test"].includes(String(row.metadata?.source)) || row.metadata?.protocolEvidence === "paid-test";
  return model.id === "seedance-2.0-fast-deal" && ["https://api.miaowuai.store", "https://api.miaowuai.store/", "https://api.miaowuai.store/v1", "https://api.miaowuai.store/v1/"].includes(String(config.baseUrl)) &&
    String(config.accountKeyGroupId ?? config.accountKeyGroup ?? config.modelGroup) === "default" && ["rest", "openai"].includes(connection.provider) &&
    config.usage === "canvas" && config.supplierArchived !== true && config.manualProtocol !== true && config.autoProtocol !== false &&
    !["empty", "unauthorized"].includes(String(config.modelScanStatus)) && evidence.live && evidence.modelIds.includes(model.id) && !evidence.liveDream &&
    !protectedModel(model) && model.metadata?.catalogMembershipVerified !== false && model.metadata?.catalogMembership !== false &&
    !/401|403|权限|未开通|拒绝|下架|停用|未返回|unauthor|forbidden|not.?returned|unavailable|disabled/iu.test(String(model.metadata?.canvasUnavailableReason ?? "")) &&
    Array.isArray(endpoints) && endpoints.includes("openai") && endpoints.every(endpoint => endpoint === "openai" || endpoint === "chat-completions") &&
    (model.metadata?.parameterSource === "dream.video_schema" || model.metadata?.miaowuLegacyDreamSchemaReplacedByCurrentChat === true &&
      model.metadata.parameterSource === "supplier-documented-contract" && model.metadata.protocol === "openai-chat" && model.metadata.documentationUrl === "https://api.miaowuai.store/v1/models") &&
    !hasBinding &&
    (!Array.isArray(config.manualModels) || !config.manualModels.some(row => row && typeof row === "object" && !Array.isArray(row) && row.id === model.id));
}

export function miaowuLegacySchemaToCurrentChat(model: ModelDescriptor): ModelDescriptor {
  const metadata: Record<string, unknown> = { ...model.metadata, parameterSource: "key-model-scan", videoSchemaStale: true,
    miaowuLegacyDreamSchemaReplacedByCurrentChat: true,
    miaowuLegacyDreamParameterKeys: [...new Set([...(Array.isArray(model.metadata?.miaowuLegacyDreamParameterKeys) ? model.metadata.miaowuLegacyDreamParameterKeys.filter((key): key is string => typeof key === "string") : []),
      ...(model.parameters ?? []).map(parameter => parameter.key), "duration", "seconds", "resolution", "aspect_ratio", "ratio"])],
    miaowuLegacyDreamSchemaSource: model.metadata?.videoSchemaSourceUrl, miaowuLegacyDreamSchemaCheckedAt: model.metadata?.videoSchemaCheckedAt };
  delete metadata.canvasRunnable; delete metadata.canvasUnavailableReason;
  const current = remainingVideoModel("miaowu", model.id, { ...model, metadata }, { baseUrl: "https://api.miaowuai.store", group: "default", currentKeyModelIds: [model.id] }) ?? model;
  return retainMiaowuLegacyDreamChatPrice(current);
}

/** The old Dream480p tariff remains visible history, never a new Chat total. */
export function retainMiaowuLegacyDreamChatPrice(model: ModelDescriptor): ModelDescriptor {
  const original = model.metadata ?? {};
  if (model.id !== "seedance-2.0-fast-deal" || original.supplier !== "miaowu" || original.miaowuLegacyDreamSchemaReplacedByCurrentChat !== true ||
      original.parameterSource !== "supplier-documented-contract" || original.protocol !== "openai-chat" ||
      original.documentationUrl !== "https://api.miaowuai.store/v1/models" || ["manual", "paid-test"].includes(String(original.source)) ||
      original.protocolEvidence === "paid-test" || original.customBilling === true || original.priceSource === "manual") return model;
  const metadata = { ...original };
  if (metadata.catalogContractStatus === "pending") { delete metadata.catalogContractStatus; delete metadata.catalogContractPolicy; }
  const pricing = model.pricing;
  let dreamSource = false;
  try { const url = new URL(String(pricing?.sourceUrl ?? ""));dreamSource = url.origin === "https://api.miaowuai.store" &&
    ["/v1/dream/model_schema", "/v1/dream/model_list"].includes(url.pathname); } catch { /* No declared Dream tariff source, no price rewrite. */ }
  if (!pricing || !dreamSource) return { ...model, metadata };
  metadata.miaowuLegacyDreamPricing = metadata.miaowuLegacyDreamPricing ?? structuredClone(pricing);
  metadata.priceStatus = "partial";
  if (typeof metadata.priceLabel === "string") metadata.priceLabel = `${metadata.priceLabel.replace(/（上次价格）$/u, "")}（上次价格）`;
  return { ...model, metadata, pricing: { ...pricing,
    ...(pricing.evidence ? { evidence: { ...pricing.evidence, status: "retained" } } : {}),
    ...(pricing.tiers ? { tiers: pricing.tiers.map(tier => ({ ...tier, ...(tier.evidence ? { evidence: { ...tier.evidence, status: "retained" as const } } : {}) })) } : {}) } };
}
