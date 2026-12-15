import { CHENTU_UNMAPPED_REASON, chentuVideoMappingMissing } from "./chentu-december-video.js";
import { canApplyCangyuanCurrentContract, isCangyuanTopazId, cangyuanTopazKeyScope, isCangyuanCurrentRequest } from "./cangyuan-current-models.js";
import type { ModelDescriptor, NormalizedRequest, ProviderAdapter, ProviderConnectionResolver, ProviderTask } from "./contracts.js";
import type { DocumentedModelInterface } from "./documented-interface.js";
import { GenericRestAdapter, preservesMiaowuExplicitVideoContract, type GenericRestAdapterOptions, type RestConnectorConfig } from "./rest.js";
import { BananaImageAdapter, bananaImageRoute, applyBananaImageCapabilities, bananaNativeOutputs } from "./banana-image.js";
import { isPdogImageConnection, pdogImageOrigin, PdogImageAdapter } from "./pdog-image.js";
import { isChuangxiangImageConnection, ChuangxiangImageAdapter } from "./chuangxiang-images-contract.js";
import { isChuangxiangMidjourneyConnection, applyChuangxiangMidjourneyCapabilities, ChuangxiangMidjourneyAdapter } from "./chuangxiang-midjourney.js";
import { imageEditingConnection, imageEditingRequestIssues, usesDeclaredImagesEditingRoute } from "./image-editing-capabilities.js";
import { assertValidResult } from "./contracts.js";
import { verifiedTransparentImageEvidence, verifiedTransparentImageJsonEndpoint, verifiedTransparentImageMultipartEditEndpoint } from "./transparent-image-evidence.js";
import { isCangyuanMusicRequest } from "./cangyuan-music.js";
import { cangyuanVideoModel, cangyuanVideoTransport, isCangyuanNativeSeedanceRequest } from "./cangyuan-video-contract.js";
import { chuangxiangVideoModel, chuangxiangVideoTransport, isChuangxiangVideoConnection } from "./chuangxiang-video-contract.js";
import { remainingVideoSupplier, remainingVideoModel, remainingVideoTransport, remainingVideoRequiresPublicUrls, restoreRemainingVideoModel, type RemainingVideoContext } from "./remaining-video-contracts.js";
import { modelSupportsGenerationMedia } from "./model-media.js";
import { supplierImageParameterIssues } from "./supplier-image-constraints.js";
import { isJiasuImageConnection, isJiasuImageResult, JiasuImageAdapter } from "./jiasu-images.js";
import { isJiasuApiUrl, jiasuVideoGroupMismatch } from "./jiasu-video-contract.js";
import { isJijiuApiUrl, jijiuVideoGroupMismatch } from "./jijiu-video-contract.js";
import { isJijiuOpenAIImage, jijiuOpenAIImageRequestIssues } from "./jijiu-image-contract.js";
import { OpenAIImageAdapter } from "./openai.js";
import { isGenimageImageConnection } from "./genimage-image-capabilities.js";
import { cOpenImageRoute } from "./c-open-image-contract.js";
import { validateModelParameters } from "./cli-contracts.js";
import { isSecureSkillImageConnection } from "./secure-skill-image.js";
import { isTk1688GrokImageConnection, tk1688GrokImageModel, tk1688GrokImageRequestIssues, tk1688GrokImageTransport } from "./tk1688-grok-image-contract.js";
import { prepareTk1688GrokImageAssets } from "./tk1688-grok-image-assets.server.js";
import { providerFetch } from "./http.js";

export function savedModelInterfaces(settings: Readonly<Record<string, unknown>> | undefined): Record<string, DocumentedModelInterface> {
  const value = settings?.autoModelInterfaces;
  return Object.assign(Object.create(null) as Record<string, DocumentedModelInterface>,
    value && typeof value === "object" && !Array.isArray(value) ? value : {});
}

const marked = (result: unknown) => result && typeof result === "object" && "autoInterface" in result && result.autoInterface === true;
const jijiuImagesResult = (result: unknown) => result && typeof result === "object" &&
  "autoInterfaceTransport" in result && result.autoInterfaceTransport === "jijiu-native-images";
const genimageImagesResult = (result: unknown) => result && typeof result === "object" &&
  "autoInterfaceTransport" in result && ["genimage-native-images", "c-open-native-images"].includes(String(result.autoInterfaceTransport));
const tkGrokImagesResult = (result: unknown) => result && typeof result === "object" &&
  "autoInterfaceTransport" in result && result.autoInterfaceTransport === "tk1688-grok-images";
const explicitImageContract = (model: ModelDescriptor | undefined) => ["manual", "paid-test"].includes(String(model?.metadata?.source)) || model?.metadata?.protocolEvidence === "paid-test";
function mark(task: ProviderTask): ProviderTask {
  return { ...task, result: { ...(task.result as Record<string, unknown>), autoInterface: true } };
}

/** Prefer supplier-documented routes and freeze each task's transport for recovery. */
export class AutoInterfaceAdapter implements ProviderAdapter {
  private readonly rest: GenericRestAdapter;
  private readonly jijiuImages: OpenAIImageAdapter;
  private readonly genimageImages: OpenAIImageAdapter;
  private readonly cOpenImages: OpenAIImageAdapter;
  private readonly tkGrokImages = new WeakSet<ProviderAdapter>();
  constructor(private readonly connections: ProviderConnectionResolver, private readonly fallback: ProviderAdapter,
    private readonly options: GenericRestAdapterOptions = {}) {
    this.rest = new GenericRestAdapter(connections, options);
    this.jijiuImages = new OpenAIImageAdapter(connections, options);
    this.genimageImages = new OpenAIImageAdapter(connections, options);
    this.cOpenImages = new OpenAIImageAdapter(connections, options);
  }

  private async selected(request: NormalizedRequest): Promise<ProviderAdapter> {
    if (!request.model) return this.fallback;
    const connection = await this.connections.resolve(request.connectionId);
    const config = imageEditingConnection(connection).config;
    if (request.operation.startsWith("video.") && isJiasuApiUrl(connection.baseUrl) && jiasuVideoGroupMismatch(connection.settings))
      throw new Error("当前佳速 Key 绑定的分组与型号分组不一致，请同步正确分组后再生成。");
    if (request.operation.startsWith("video.") && isJijiuApiUrl(connection.baseUrl) && jijiuVideoGroupMismatch(connection.settings))
      throw new Error("当前极九 Key 绑定的分组与型号分组不一致，请同步正确分组后再生成。");
    if (["openai", "rest"].includes(connection.provider) && request.operation.startsWith("image.") && isJiasuImageConnection(config, request.model))
      return new JiasuImageAdapter(this.connections, this.options, request.model);
    if ((pdogImageOrigin(connection.baseUrl) || config.supplierKey === "chentu") &&
        (config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage))))
      throw new Error("当前供应商连接已归档或未启用图片用途");
    const editingIssues = [...imageEditingRequestIssues(imageEditingConnection(connection), request),
      ...supplierImageParameterIssues(imageEditingConnection(connection), { ...request, model: request.model })];
    assertValidResult({ valid: !editingIssues.length, issues: editingIssues });
    const catalog = connection.settings?.modelCatalogModels;
    let current = Array.isArray(catalog) ? (catalog as ModelDescriptor[]).find(model => model?.id === request.model) : undefined;
    const binding = savedModelInterfaces(connection.settings)[request.model];
    if (connection.provider === "rest" && isCangyuanTopazId(request.model) && isCangyuanCurrentRequest(request.model, connection.baseUrl) &&
        config.manualProtocol !== true && !explicitImageContract(current) && !explicitImageContract(binding?.model)) {
      if (!cangyuanTopazKeyScope(config, request.model)) throw new Error("当前 Key 和实际分组尚未确认该后处理型号。");
      if (canApplyCangyuanCurrentContract(config, connection.baseUrl, request.model)) return this.fallback;
    }
    if (request.operation.startsWith("image.") && isTk1688GrokImageConnection({ provider: connection.provider,
      config: { ...config, supplierArchived: false, usage: "canvas" } }, request.model)) {
      const ids = config.scannedModelIds;
      if (config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage)) ||
          ["empty", "unauthorized"].includes(String(config.modelScanStatus)) || !Array.isArray(ids) || !ids.includes(request.model) ||
          current?.metadata?.catalogMembership === false || current?.metadata?.catalogMembershipVerified === false ||
          /401|403|权限|拒绝|停用|未开通|未返回|下架|unauthor|forbidden|disabled|unavailable|not.?returned/iu.test(String(current?.metadata?.canvasUnavailableReason ?? "")))
        throw new Error("当前词元 Key 或分组没有此完整 Grok 图片型号的可用权限");
      const configured = this.options.config ?? config.connector as RestConnectorConfig | undefined;
      const configuredModel = configured?.models?.find(model => model.id === request.model);
      // User/paid contracts keep both their schema and transport. Automatically
      // discovered old Images templates must not impose their quality/n=4.
      if (binding?.connector && binding.model?.id === request.model && binding.model.operations.includes(request.operation) &&
          (explicitImageContract(binding.model) || explicitImageContract(current)))
        return new GenericRestAdapter(this.connections, { ...this.options, config: { ...binding.connector,
          models: [explicitImageContract(binding.model) ? binding.model : current!], restrictModels: true } });
      if (configured && (explicitImageContract(configuredModel) || explicitImageContract(current)))
        return new GenericRestAdapter(this.connections, { ...this.options, config: configured });
      if (explicitImageContract(current)) return this.fallback;
      const issues = tk1688GrokImageRequestIssues(request);
      assertValidResult({ valid: !issues.length, issues });
      const descriptor = tk1688GrokImageModel(request.model, current)!;
      const connector: RestConnectorConfig = { ...tk1688GrokImageTransport(descriptor), allowedHosts: [new URL(connection.baseUrl!).hostname] };
      const resolver: ProviderConnectionResolver = { resolve: async id => id === connection.id
        ? { ...connection, settings: { ...connection.settings, connector,
          modelCatalogModels: [descriptor] } } : this.connections.resolve(id) };
      const { config: _fixedConfig, ...nativeOptions } = this.options;
      const fetch = nativeOptions.fetch ?? providerFetch;
      const adapter = new class extends GenericRestAdapter {
        override async submit(input: NormalizedRequest) {
          assertValidResult(await this.validate(input));
          return super.submit(await prepareTk1688GrokImageAssets(input, fetch));
        }
      }(resolver, nativeOptions);
      this.tkGrokImages.add(adapter);
      return adapter;
    }
    if (connection.provider === "openai" && request.operation.startsWith("image.") && cOpenImageRoute(config, request.model) &&
        !explicitImageContract(current) && !explicitImageContract(binding?.model)) {
      const ids = connection.settings?.scannedModelIds;
      if (["empty", "unauthorized"].includes(String(config.modelScanStatus)) || current?.metadata?.canvasRunnable === false ||
          (Array.isArray(ids) && !ids.includes(request.model))) throw new Error("当前 Key 或官方分组没有此完整图片型号的可用权限");
      return this.cOpenImages;
    }
    if (connection.provider === "openai" && request.operation.startsWith("image.") &&
        isGenimageImageConnection(config, request.model) && !explicitImageContract(current) && !explicitImageContract(binding?.model)) {
      // Generic automatically discovered templates predate the site's current
      // tier strings and can omit response_format or replace size with pixels.
      // Exact supplier fields take precedence while Key permissions still apply.
      const ids = connection.settings?.scannedModelIds;
      if (["empty", "unauthorized"].includes(String(config.modelScanStatus)) || current?.metadata?.canvasRunnable === false ||
          (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前基因形象 Key 或分组没有此完整图片型号的可用权限");
      return this.genimageImages;
    }
    if (["openai", "rest"].includes(connection.provider) && request.operation.startsWith("image.") && isJijiuOpenAIImage(config, request.model)) {
      // An automatic OpenAPI binding can predate the exact supplier contract:
      // its auto-only schema or body template must not reject/drop size/quality.
      // Explicit user/paid contracts retain their own schema and transport.
      const permissionIssues = jijiuOpenAIImageRequestIssues(imageEditingConnection(connection), request).filter(issue => issue.path === "model");
      assertValidResult({ valid: !permissionIssues.length, issues: permissionIssues });
      const declaredBinding = binding?.connector && binding.model?.id === request.model && binding.model.operations.includes(request.operation);
      if (declaredBinding && (explicitImageContract(binding.model) || explicitImageContract(current))) {
        const configuredModel = explicitImageContract(binding.model) ? binding.model : current!;
        if (configuredModel.parameters?.length) assertValidResult(validateModelParameters(configuredModel, request.parameters, request.operation));
        return new GenericRestAdapter(this.connections, { ...this.options,
          config: { ...binding.connector, models: [configuredModel], restrictModels: true } });
      }
      const connector = this.options.config ?? connection.settings?.connector as RestConnectorConfig | undefined;
      const connectorModel = connector?.models?.find(model => model.id === request.model);
      if (connector && (explicitImageContract(connectorModel) || explicitImageContract(current))) {
        const configuredModel = explicitImageContract(connectorModel) ? connectorModel : current;
        if (configuredModel?.parameters?.length) assertValidResult(validateModelParameters(configuredModel, request.parameters, request.operation));
        return new GenericRestAdapter(this.connections, { ...this.options, config: connector });
      }
      if (explicitImageContract(current)) return this.fallback;
      return this.jijiuImages;
    }
    const supplier = remainingVideoSupplier(connection.baseUrl);
    const group = connection.settings?.accountKeyGroup ?? connection.settings?.modelGroup ?? connection.settings?.group ?? connection.settings?.supplierGroupId;
    if (request.operation.startsWith("video.") && chentuVideoMappingMissing(connection.baseUrl, group, request.model)) throw new Error(CHENTU_UNMAPPED_REASON);
    const description = connection.settings?.supplierGroupDescription ?? connection.settings?.groupDescription;
    const officialGroupId = connection.settings?.accountKeyGroupId;
    const context: RemainingVideoContext = { baseUrl: connection.baseUrl, manualProtocol: connection.settings?.manualProtocol, group: typeof group === "string" ? group : "",
      currentKeyModelIds: Array.isArray(connection.settings?.scannedModelIds) ? connection.settings.scannedModelIds.filter((id): id is string => typeof id === "string") : undefined,
      ...(typeof officialGroupId === "string" || typeof officialGroupId === "number" ? { officialGroupId } : {}),
      groupDescription: typeof description === "string" ? description : "", ...(current ? { model: current } : {}), assets: request.assets };
    if (request.operation.startsWith("video.") && !preservesMiaowuExplicitVideoContract(config, current, request.operation)) current = restoreRemainingVideoModel(supplier, request.model, current, connection.settings, context) ?? current;
    if (["openai", "weai"].includes(connection.provider) && (request.operation.startsWith("video.") || request.operation === "music.generate")) {
      const ids = connection.settings?.scannedModelIds;
      const unavailableReason = String(current?.metadata?.canvasUnavailableReason ?? "");
      if (connection.settings?.supplierArchived === true || ["empty", "unauthorized"].includes(String(connection.settings?.modelScanStatus)) ||
          current?.metadata?.canvasRunnable === false || (Array.isArray(ids) && !ids.includes(request.model)) ||
          /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthorized|forbidden|not.?returned|unavailable|disabled/iu.test(unavailableReason))
        throw new Error("当前 Key 或分组没有此媒体型号的可用权限或完整接口");
      const media = request.operation === "music.generate" ? "music" : "video";
      if (current && !modelSupportsGenerationMedia(current, media))
        throw new Error(media === "video" ? "当前型号未声明视频输出，不能用于视频节点" : "当前型号未声明音乐输出，不能用于音乐节点");
      const explicitBinding = binding?.model?.id === request.model && binding.model.operations.includes(request.operation) && binding.connector?.output.kind === (media === "video" ? "video" : "audio");
      if (media === "video" && !explicitBinding && !preservesMiaowuExplicitVideoContract(config, current, request.operation)) {
        // Account settings are authoritative: cached catalog group metadata
        // cannot grant another Key's Flow/SD transport when group is absent.
        const nativeCangyuan = connection.provider === "openai" && isCangyuanNativeSeedanceRequest(request.model, connection.baseUrl);
        const nativeChuangxiang = connection.provider === "openai" && isChuangxiangVideoConnection(imageEditingConnection(connection).config, request.model);
        const descriptor = nativeCangyuan ? cangyuanVideoModel(current ?? {
          id: request.model, name: request.model, operations: ["video.generate"],
        }) : nativeChuangxiang ? chuangxiangVideoModel(request.model, current)
          : supplier ? remainingVideoModel(supplier, request.model, current, context) : undefined;
        const transport = nativeCangyuan ? cangyuanVideoTransport(request.model)
          : nativeChuangxiang ? chuangxiangVideoTransport()
            : supplier && descriptor ? remainingVideoTransport(supplier, request.model, context) : undefined;
        if (descriptor && transport?.submit && transport.output) {
          // Supplying the connector through the resolver keeps REST's native
          // validation and parameter normalization active; options.config would
          // freeze them out. Saved credentials, provider and settings stay intact.
          const connector: RestConnectorConfig = { ...transport, submit: transport.submit, output: transport.output,
            auth: { type: "bearer" }, allowedHosts: [new URL(connection.baseUrl!).hostname],
            assetsRequirePublicUrls: supplier ? remainingVideoRequiresPublicUrls(supplier, request.model, context) : true, models: [descriptor], restrictModels: true };
          const resolver: ProviderConnectionResolver = { resolve: async id => id === connection.id
            ? { ...connection, settings: { ...connection.settings, connector } } : this.connections.resolve(id) };
          const { config: _fixedConfig, ...nativeOptions } = this.options;
          return new GenericRestAdapter(resolver, nativeOptions);
        }
      }
      // An explicitly saved media contract can still handle custom routes. An
      // unknown music/video name must never reach an Images fallback adapter.
      if (!binding?.connector || binding.model?.id !== request.model || !binding.model.operations.includes(request.operation) ||
          binding.connector.output.kind !== (media === "video" ? "video" : "audio"))
        throw new Error("此媒体型号的供应商接口说明待补充，暂不能生成");
    }
    if (connection.provider === "rest" && isCangyuanMusicRequest(request.model, connection.baseUrl)) {
      const ids = connection.settings?.scannedModelIds;
      if (current?.metadata?.canvasRunnable === false || (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前沧元分组没有此音乐模型的可用权限");
      return this.fallback;
    }
    const source = imageEditingConnection(connection);
    const transparentEvidence = verifiedTransparentImageEvidence(source, request.model, request.parameters,
      request.operation === "image.edit" ? "image.edit" : "image.generate");
    const bananaRoute = bananaImageRoute(source, request.model);
    if (bananaRoute && request.operation.startsWith("image.")) {
      const ids = connection.settings?.scannedModelIds;
      const descriptor = applyBananaImageCapabilities(source, current ?? {
        id: request.model, name: request.model, operations: ["image.generate", "image.edit"],
      });
      if (!modelSupportsGenerationMedia(descriptor, "image")) throw new Error("当前型号未声明图片输出，不能用于图片节点");
      if (descriptor.metadata?.canvasRunnable === false || (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前分组没有此香蕉模型的可用权限或接口");
      const submitRoute = bananaRoute.asyncTextGeneration && (!request.assets?.length || bananaRoute.secureBatch && Number(request.parameters?.n) > 1)
        ? { ...bananaRoute, kind: "secure-async" as const } : bananaRoute;
      return new BananaImageAdapter(this.connections, submitRoute, descriptor, this.options);
    }
    if (connection.provider === "openai" && request.operation.startsWith("image.") && isPdogImageConnection(source.config, request.model)) {
      const ids = connection.settings?.scannedModelIds;
      if (current?.metadata?.canvasRunnable === false || (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前 PDog 分组没有此图片模型的可用权限或接口");
      const mode = request.parameters?.background === "transparent" && transparentEvidence?.transport.kind === "pdog-async"
        ? "async" : connection.settings?.pdogImageMode === "sync" ? "sync" : "async";
      return new PdogImageAdapter(this.connections, this.options, mode);
    }
    if (["openai", "rest"].includes(connection.provider) && request.operation.startsWith("image.") && isChuangxiangMidjourneyConnection(source.config, request.model)) {
      const ids = connection.settings?.scannedModelIds;
      const descriptor = applyChuangxiangMidjourneyCapabilities(source, current ?? {
        id: request.model, name: request.model, operations: ["image.generate", "image.edit"],
      });
      if (descriptor.metadata?.canvasRunnable === false || !modelSupportsGenerationMedia(descriptor, "image") ||
          (Array.isArray(ids) && !ids.includes(request.model))) throw new Error("当前创想分组没有此 Midjourney 型号的可用权限或接口");
      return new ChuangxiangMidjourneyAdapter(this.connections, this.options);
    }
    if (connection.provider === "openai" && request.operation.startsWith("image.") && isChuangxiangImageConnection(source.config, request.model)) {
      const ids = connection.settings?.scannedModelIds;
      if (current?.metadata?.canvasRunnable === false || (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前创想分组没有此图片模型的可用权限或接口");
      return new ChuangxiangImageAdapter(this.connections, this.options);
    }
    // Secure's documented reference route is native JSON image:URL[], with its
    // own async lifecycle. A measured transparent edit must not be rejected
    // merely because the generic Images guard expects multipart. The fallback
    // OpenAI adapter already delegates this exact origin/model to that route.
    if (connection.provider === "openai" && request.operation.startsWith("image.") &&
        isSecureSkillImageConnection(source.config, request.model) && !explicitImageContract(binding?.model)) {
      const ids = connection.settings?.scannedModelIds;
      if (["empty", "unauthorized"].includes(String(config.modelScanStatus)) || current?.metadata?.canvasRunnable === false ||
          current?.metadata?.autoInterfaceStatus === "incomplete" || (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前分组没有此图片型号的可用权限或完整接口");
      return this.fallback;
    }
    // These contracts are implemented by the dedicated Images adapter. A saved
    // generic mapping must not silently omit a newly selected background/mask.
    // New measured capabilities pin only transparent requests. Ordinary requests
    // keep their saved route; legacy declared Images and mask contracts stay intact.
    if (["openai", "weai"].includes(connection.provider) && (usesDeclaredImagesEditingRoute(source, request.model, request.parameters) ||
        transparentEvidence && request.parameters?.background === "transparent")) {
      const ids = connection.settings?.scannedModelIds;
      if (current?.metadata?.canvasRunnable === false || current?.metadata?.autoInterfaceStatus === "incomplete" ||
          (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前分组没有此图片型号的可用权限或完整接口");
      if (transparentEvidence && request.parameters?.background === "transparent" &&
          !(request.operation === "image.edit"
            ? verifiedTransparentImageMultipartEditEndpoint(source, request.model, request.parameters, transparentEvidence)
            : verifiedTransparentImageJsonEndpoint(source, request.model, request.parameters, transparentEvidence, "openai-images")))
        throw new Error("此已验证透明接口需要对应的专用传输配置，不能切换为通用图片接口");
      return this.fallback;
    }
    if (connection.provider === "rest" && request.operation === "image.edit" && transparentEvidence?.transport.kind === "saved-rest" &&
        ["api.mikoto.vip", "api.3365api.cn"].includes(transparentEvidence.hostname)) {
      const ids = connection.settings?.scannedModelIds;
      if (current?.metadata?.canvasRunnable === false || (Array.isArray(ids) && !ids.includes(request.model)))
        throw new Error("当前分组没有此参考编辑型号的可用权限或接口");
      return this.fallback;
    }
    if (current?.metadata?.autoInterfaceStatus === "incomplete") throw new Error(String(current.metadata.canvasUnavailableReason ?? "供应商接口说明待补充"));
    if (!binding?.connector || binding.model?.id !== request.model || !binding.model.operations.includes(request.operation)) return this.fallback;
    // A sparse directory refresh must not discard the saved video interface's
    // parameter schema. Explicit current declarations still take precedence.
    const configuredModel = current && request.operation.startsWith("video.") && !current.parameters?.length && binding.model.parameters?.length
      ? { ...current, parameters: binding.model.parameters } : current ?? binding.model;
    return new GenericRestAdapter(this.connections, { ...this.options,
      config: { ...binding.connector, models: [configuredModel], restrictModels: true } });
  }

  testConnection(id: string) { return this.fallback.testConnection(id); }
  listModels(id: string) { return this.fallback.listModels(id); }
  async validate(request: NormalizedRequest) {
    try { return await (await this.selected(request)).validate(request); }
    catch (error) { return { valid: false, issues: [{ path: "model", code: "interface_unavailable", message: error instanceof Error ? error.message : "供应商接口配置无法读取" }] }; }
  }
  async submit(request: NormalizedRequest) {
    const adapter = await this.selected(request);
    const task = await adapter.submit(request);
    if (adapter === this.jijiuImages) return { ...mark(task), result: { ...(task.result as Record<string, unknown>),
      autoInterface: true, autoInterfaceTransport: "jijiu-native-images" } };
    if (adapter === this.genimageImages) return { ...mark(task), result: { ...(task.result as Record<string, unknown>),
      autoInterface: true, autoInterfaceTransport: "genimage-native-images" } };
    if (adapter === this.cOpenImages) return { ...mark(task), result: { ...(task.result as Record<string, unknown>),
      autoInterface: true, autoInterfaceTransport: "c-open-native-images" } };
    if (this.tkGrokImages.has(adapter)) return { ...mark(task), result: { ...(task.result as Record<string, unknown>),
      autoInterface: true, autoInterfaceTransport: "tk1688-grok-images" } };
    return adapter === this.fallback ? task : mark(task);
  }
  async restoreCloudTask(request: NormalizedRequest, response: unknown): Promise<ProviderTask> {
    const connection = await this.connections.resolve(request.connectionId), source = imageEditingConnection(connection);
    const model = request.model ?? "", binding = savedModelInterfaces(connection.settings)[model];
    const catalog = connection.settings?.modelCatalogModels;
    const current = Array.isArray(catalog) ? (catalog as ModelDescriptor[]).find(item => item?.id === model) : undefined;
    const declared = binding?.connector && binding.model?.id === model && binding.model.operations.includes(request.operation);
    const banana = bananaImageRoute(source, model);
    const transparent = verifiedTransparentImageEvidence(source, model, request.parameters, request.operation === "image.edit" ? "image.edit" : "image.generate");
    const savedConnector = this.options.config ?? connection.settings?.connector as RestConnectorConfig | undefined;
    const connectorModel = savedConnector?.models?.find(item => item.id === model);
    let adapter: ProviderAdapter = this.fallback, marker: string | undefined, transport: string | undefined;
    // Recover from the frozen connection contract, without any of selected()'s
    // new-submission validation, catalog permissions or reference preparation.
    if (["openai", "rest"].includes(connection.provider) && isJiasuImageConnection(source.config, model)) {
      adapter = new JiasuImageAdapter(this.connections, this.options, model); marker = "jiasuImage";
    } else if (declared && (explicitImageContract(binding.model) || explicitImageContract(current)) &&
        (isJijiuOpenAIImage(source.config, model) || cOpenImageRoute(source.config, model) || isGenimageImageConnection(source.config, model))) {
      adapter = new GenericRestAdapter(this.connections, { ...this.options, config: binding.connector });
    } else if (connection.provider === "openai" && cOpenImageRoute(source.config, model)) {
      adapter = this.cOpenImages; transport = "c-open-native-images";
    } else if (isTk1688GrokImageConnection({ provider: source.provider, config: { ...source.config, supplierArchived: false, usage: "canvas" } }, model) &&
        !explicitImageContract(current) && !explicitImageContract(binding?.model) && !explicitImageContract(connectorModel)) {
      adapter = new GenericRestAdapter(this.connections, { ...this.options, config: tk1688GrokImageTransport(tk1688GrokImageModel(model, current)!) });
      transport = "tk1688-grok-images";
    } else if (connection.provider === "openai" && isGenimageImageConnection(source.config, model)) {
      adapter = this.genimageImages; transport = "genimage-native-images";
    } else if (["openai", "rest"].includes(connection.provider) && isJijiuOpenAIImage(source.config, model) && savedConnector &&
        (explicitImageContract(connectorModel) || explicitImageContract(current))) {
      adapter = new GenericRestAdapter(this.connections, { ...this.options, config: savedConnector });
    } else if (["openai", "rest"].includes(connection.provider) && isJijiuOpenAIImage(source.config, model) && !explicitImageContract(current)) {
      adapter = this.jijiuImages; transport = "jijiu-native-images";
    } else if (banana) {
      const route = banana.asyncTextGeneration && (request.operation === "image.generate" || banana.secureBatch && Number(request.parameters?.n) > 1) ? { ...banana, kind: "secure-async" as const } : banana;
      adapter = new BananaImageAdapter(this.connections, route, applyBananaImageCapabilities(source, current ?? { id: model, name: model, operations: [request.operation] }), this.options);
      marker = "bananaImage";
    } else if (connection.provider === "openai" && isPdogImageConnection(source.config, model)) {
      adapter = new PdogImageAdapter(this.connections, this.options, request.parameters?.background === "transparent" && transparent?.transport.kind === "pdog-async"
        ? "async" : connection.settings?.pdogImageMode === "sync" ? "sync" : "async"); marker = "pdogImage";
    } else if (["openai", "rest"].includes(connection.provider) && isChuangxiangMidjourneyConnection(source.config, model)) {
      adapter = new ChuangxiangMidjourneyAdapter(this.connections, this.options); marker = "chuangxiangMidjourneyImages";
    } else if (connection.provider === "openai" && isChuangxiangImageConnection(source.config, model)) {
      adapter = new ChuangxiangImageAdapter(this.connections, this.options); marker = "chuangxiangCurrentImages";
    } else if (!(connection.provider === "openai" && isSecureSkillImageConnection(source.config, model)) &&
        !(usesDeclaredImagesEditingRoute(source, model, request.parameters) || transparent && request.parameters?.background === "transparent") && declared) {
      adapter = new GenericRestAdapter(this.connections, { ...this.options, config: binding.connector });
    }
    if (!adapter.restoreCloudTask) throw new Error("此供应商缺少原云任务响应解析入口，禁止重新生成");
    const task = await adapter.restoreCloudTask(request, response);
    return adapter === this.fallback ? task : { ...mark(task), result: { ...(task.result as Record<string, unknown>), autoInterface: true,
      ...(marker ? { [marker]: true } : {}), ...(transport ? { autoInterfaceTransport: transport } : {}) } };
  }
  async poll(task: ProviderTask) {
    if (tkGrokImagesResult(task.result)) {
      if (!(await this.rest.extractOutputs(task.result)).length) throw new Error("图片原响应中没有可恢复的图片，请核对原请求，不能自动重发");
      return { ...task, status: "succeeded" as const };
    }
    if (jijiuImagesResult(task.result) || genimageImagesResult(task.result)) {
      // Images returns synchronously. Recovery decodes the persisted response,
      // without reselecting an edited binding, polling or resubmitting a task.
      const adapter = genimageImagesResult(task.result) ? this.genimageImages : this.jijiuImages;
      if (!(await adapter.extractOutputs(task.result)).length) throw new Error("图片原响应中没有可恢复的图片，请核对原请求，不能自动重发");
      return { ...task, status: "succeeded" as const };
    }
    if (isJiasuImageResult(task.result)) return new JiasuImageAdapter(this.connections, this.options).poll(task);
    if (marked(task.result)) {
      const state = await this.rest.poll(task);
      if (state.status === "succeeded" && task.result && typeof task.result === "object" &&
          "bananaImage" in task.result && task.result.bananaImage === true &&
          !(await this.extractOutputs(state.result)).length) return { ...state, status: "running" as const };
      return state;
    }
    if (!this.fallback.poll) throw new Error("当前接口不支持任务查询");
    return this.fallback.poll(task);
  }
  async cancel(task: ProviderTask) {
    if (tkGrokImagesResult(task.result)) return;
    if (jijiuImagesResult(task.result) || genimageImagesResult(task.result)) return;
    if (marked(task.result)) return this.rest.cancel(task);
    return this.fallback.cancel?.(task);
  }
  async verifyWebhook(request: Request, id?: string) {
    if (!this.fallback.verifyWebhook) throw new Error("当前接口不支持回调");
    return this.fallback.verifyWebhook(request, id);
  }
  extractOutputs(result: unknown) {
    if (jijiuImagesResult(result)) return this.jijiuImages.extractOutputs(result);
    if (genimageImagesResult(result)) return this.genimageImages.extractOutputs(result);
    if (isJiasuImageResult(result)) return new JiasuImageAdapter(this.connections, this.options).extractOutputs(result);
    const banana = bananaNativeOutputs(result);
    if (banana) return Promise.resolve(banana);
    return marked(result) ? this.rest.extractOutputs(result) : this.fallback.extractOutputs(result);
  }
  async cleanup(result: unknown) { if (!marked(result) && !jijiuImagesResult(result)) await this.fallback.cleanup?.(result); }
}
