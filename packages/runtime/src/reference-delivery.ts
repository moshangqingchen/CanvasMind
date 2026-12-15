import {
  bananaRequiresPublicAssets, cangyuanOwnMediaUploadAvailable, chuangxiangMidjourneyRequiresPublicAssets,
  chuangxiangRequiresPublicAssets, isJiasuApiUrl, isJijiuGptImage, isJijiuMultipartImageEdit,
  isRemainingVideoModel, remainingVideoRequiresPublicUrls, remainingVideoSupplier, remainingVideoTransport, usesMiaowuAssetLibrary,
  preservesMiaowuExplicitVideoContract, restRequestRequiresPublicAssets, restSubmitEmbedsAssets, selectedRestSubmit, secureSkillRequiresPublicAssets,
  friModelMidjourneyRequiresPublicAssets,
  type ModelDescriptor, type ProviderAssetInput, type ProviderOperation, type RestConnectorConfig,
} from "@super-canvas/providers";
import { currentModelCatalog } from "@super-canvas/providers/model-product-scope";

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const explicitModel = (value: unknown): boolean => record(value) && record(value.metadata) &&
  (["manual", "paid-test"].includes(String(value.metadata.source)) || value.metadata.protocolEvidence === "paid-test");

export interface ReferenceDeliveryRequest {
  provider: string;
  config?: Readonly<Record<string, unknown>>;
  model?: string;
  operation: ProviderOperation;
  descriptor?: unknown;
  assets?: readonly ProviderAssetInput[];
  maskRequiresUrl?: boolean;
}

/** Match the existing adapter's transport, without changing saved supplier contracts. */
export function requiresPublicReferenceUrls(input: ReferenceDeliveryRequest): boolean {
  const { provider, model, operation } = input;
  const config = input.config && Array.isArray(input.config.modelScopeCurrentModels)
    ? { ...input.config, modelCatalogModels: currentModelCatalog(input.config) } : input.config;
  if (provider === "fake" || provider === "cli" || provider === "langframe") return false;
  const catalog = currentModelCatalog(config);
  const connectorModels = record(config?.connector) && Array.isArray(config.connector.models) ? config.connector.models : [];
  const descriptor = input.descriptor ?? [...catalog, ...connectorModels].find(candidate => record(candidate) && candidate.id === model);
  const binding = model && record(config?.autoModelInterfaces) && record(config.autoModelInterfaces[model])
    ? config.autoModelInterfaces[model] : undefined;
  const hasBinding = binding && record(binding.connector) && record(binding.model) && binding.model.id === model &&
    Array.isArray(binding.model.operations) && binding.model.operations.includes(operation);
  const connector = hasBinding ? binding.connector : config?.connector;

  // These adapters already upload original bytes to their own documented media
  // endpoint. Requiring an unrelated local/public host first prevents that path.
  if (cangyuanOwnMediaUploadAvailable(provider, config, model, operation) ||
      (["openai", "rest"].includes(provider) && operation.startsWith("video.") && isJiasuApiUrl(config?.baseUrl))) return false;

  const explicitImage = config?.manualProtocol === true || explicitModel(descriptor) || explicitModel(hasBinding ? binding.model : undefined) ||
    connectorModels.some(candidate => record(candidate) && candidate.id === model && explicitModel(candidate));
  if (["openai", "rest"].includes(provider) && model && !explicitImage && !input.maskRequiresUrl &&
      isJijiuGptImage(config ?? {}, model) && isJijiuMultipartImageEdit(model, operation)) return false;

  // Existing video contracts can supply multipart files even if an older
  // directory row still says remoteMediaUrlsOnly. A saved binding stays first.
  const supplier = remainingVideoSupplier(typeof config?.baseUrl === "string" ? config.baseUrl : undefined);
  const group = config?.accountKeyGroup ?? config?.modelGroup ?? config?.group ?? config?.supplierGroupId;
  const videoContext = { baseUrl: typeof config?.baseUrl === "string" ? config.baseUrl : undefined,
    currentKeyModelIds: Array.isArray(config?.scannedModelIds) ? config.scannedModelIds.filter((id): id is string => typeof id === "string") : undefined,
    manualProtocol: config?.manualProtocol, group: typeof group === "string" ? group : "",
    ...(typeof config?.accountKeyGroupId === "string" || typeof config?.accountKeyGroupId === "number" ? { officialGroupId: config.accountKeyGroupId } : {}),
    groupDescription: String(config?.supplierGroupDescription ?? config?.groupDescription ?? ""),
    ...(input.assets ? { assets: input.assets } : {}),
    ...(record(descriptor) ? { model: descriptor as unknown as ModelDescriptor } : {}) };
  const preservesVideoContract = record(descriptor) && preservesMiaowuExplicitVideoContract(config ?? {}, descriptor as unknown as ModelDescriptor, operation);
  const nativeVideo = ["openai", "rest", "weai"].includes(provider) && operation.startsWith("video.") &&
    !hasBinding && !preservesVideoContract && supplier && model && isRemainingVideoModel(supplier, model, videoContext);
  if (nativeVideo && !input.maskRequiresUrl && !remainingVideoRequiresPublicUrls(supplier!, model!, videoContext)) return false;
  if (nativeVideo && supplier === "miaowu" && usesMiaowuAssetLibrary(config?.baseUrl, remainingVideoTransport(supplier, model!, videoContext)?.submit)) return false;

  // Positive evidence from the selected request body outranks a legacy blanket
  // URL flag. Do not apply a stale saved template over a current native video route.
  if ((provider === "rest" || hasBinding) && !nativeVideo && record(connector)) {
    const rest = connector as unknown as RestConnectorConfig;
    const selected = selectedRestSubmit(rest, model, operation);
    if (usesMiaowuAssetLibrary(config?.baseUrl, selected)) return false;
    if (!input.maskRequiresUrl && restSubmitEmbedsAssets(selected)) return false;
  }

  return Boolean(input.maskRequiresUrl || nativeVideo && remainingVideoRequiresPublicUrls(supplier!, model!, videoContext) ||
    (provider === "rest" && restRequestRequiresPublicAssets(connector, model, operation, config)) ||
    (hasBinding && restRequestRequiresPublicAssets(connector, model, operation, config)) ||
    (operation.startsWith("video.") && record(descriptor) && record(descriptor.metadata) && descriptor.metadata.remoteMediaUrlsOnly === true) ||
    secureSkillRequiresPublicAssets(provider, config, model, operation) ||
    chuangxiangRequiresPublicAssets(provider, config, model, operation) ||
    chuangxiangMidjourneyRequiresPublicAssets(provider, config, model, operation) ||
    (!explicitImage && ["openai", "rest"].includes(provider) && operation.startsWith("image.") && friModelMidjourneyRequiresPublicAssets(config ?? {}, model)) ||
    (["openai", "rest"].includes(provider) && operation === "image.edit" && model && isJijiuGptImage(config ?? {}, model)) ||
    bananaRequiresPublicAssets(provider, config, model));
}
