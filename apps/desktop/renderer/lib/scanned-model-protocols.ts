import { cangyuanMidjourneyKeyScope, cangyuanCurrentTransport } from "@super-canvas/providers/cangyuan-current-models";
import { isDeepStrictEqual } from "node:util";
import {
  catalogPriceLabel,
  type ModelDescriptor,
  type RestConnectorConfig,
  type RestRequestDefinition,
  cangyuanCurrentModel,
  canApplyCangyuanCurrentContract,
  cangyuanVideoModel,
  cangyuanVideoTransport,
  isCangyuanVideoRequest,
  isCangyuanNativeSeedanceRequest,
  modelGenerationMediaKinds,
  remainingVideoModel,
  remainingVideoTransport,
  remainingVideoSupplier,
  isMiaowuUnverifiedKeyScanVideoModel,
  isMiaowuUnverifiedAutoVideoContract,
  isMiaowuLegacyChatVideoOverride,
  isMiaowuLegacyVideoBaseConnector,
  MIAOWU_VIDEO_CONTRACT_PENDING_REASON,
  savedModelInterfaces,
  friModelMidjourneyModel,
} from "@super-canvas/providers";
import { applyPdogImageCapabilities } from "@super-canvas/providers/pdog-image-contract";
import { applyJiasuImageCapabilities } from "@super-canvas/providers/jiasu-image-contract";
import { applyJijiuImageCapabilities } from "@super-canvas/providers/jijiu-image-contract";
import { applyBananaImageCapabilities, applyGenimageOpenRatioPresets } from "@super-canvas/providers/banana-image-contract";
import { applyHangImageCapabilities } from "@super-canvas/providers/hang-image-contract";
import { applySupplierImageConstraints, isMikotoImage26Scope } from "@super-canvas/providers/supplier-image-constraints";
import { applyChuangxiangCurrentImageCapabilities } from "@super-canvas/providers/chuangxiang-image-contract";
import { applyChuangxiangMidjourneyCapabilities } from "@super-canvas/providers/chuangxiang-midjourney-contract";
import { applyChuangxiangCurrentVideoCapabilities, chuangxiangVideoModel, isChuangxiangVideoConnection } from "@super-canvas/providers/chuangxiang-video-contract";
import { MIKOTO_IMAGE_1K_GROUP, mikotoConnectorForGroup, mikotoGroup } from "./mikoto-presets";
import { chentuFallbackImageDescriptor } from "./chentu-catalog";
import { isChentuNativeGeminiModel, chentuNativeGeminiDescriptor, chentuNativeGeminiConnector } from "./chentu-gemini";
import { cyberAfeiDocumentedModel, cyberAfeiConnectorForModels } from "./cyberafei-catalog";
import { supplierKeyForConnection } from "./supplier-identity";
import { matchesSupplierTemplate } from "./supplier-template-source";
import { hasExplicitChatVideoParameterMapping, isExplicitEmptyChatVideoContract } from "@super-canvas/providers/remaining-video-contracts";
import { miaowuCurrentChatReplacesLegacySchema, retainMiaowuLegacyDreamChatPrice } from "./miaowu-current-chat-contract";
import { applyTk1688GrokImageMenuContract, supplierImageMenuContract } from "./supplier-image-menu-contract";
import { langframeImagePresentation } from "@super-canvas/providers/langframe-catalog";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { applyVerifiedImage25Capabilities } from "./verified-image25-capabilities";
import { applyMonsterImageCapabilities } from "@super-canvas/providers/monster-image-capabilities";
import { applyChuangxiangImageCapabilities } from "@super-canvas/providers/chuangxiang-image-capabilities";
import { withHighestModelQualityDefault } from "./model-quality";
import { applyGenimageImageCapabilities } from "@super-canvas/providers/genimage-image-capabilities";
import { applySavedModelInterfaces, hasMiaowuExplicitVideoInterface } from "./supplier-interface-discovery";
import { guardNativeVideoRunnableContract } from "./native-video-runnable-contract";
import { isCatalogContractProjection, projectCatalogContractModels, type CatalogContractProjectionOptions } from "./catalog-contract-policy";
import { priceMetadata, removeInheritedCatalogPriceEvidence } from "./supplier-catalog-price-merge";

type Connection = { provider: string; config: Record<string, unknown> };

function isDefaultMiaowuConnection(connection: Connection): boolean {
  if (connection.provider !== "rest" || connection.config.preset !== "miaowu-openai-videos" ||
      (connection.config.accountKeyGroup ?? connection.config.modelGroup) !== "default") return false;
  try {
    const url = new URL(String(connection.config.baseUrl ?? ""));
    return url.origin === "https://api.miaowuai.store" && !url.username && !url.password && !url.search && !url.hash && /^(?:\/v1)?\/?$/u.test(url.pathname);
  } catch { return false; }
}

function connectorOf(connection: Connection): RestConnectorConfig | undefined {
  const value = connection.config.connector;
  return value && typeof value === "object" && "submit" in value
    ? (value as RestConnectorConfig)
    : undefined;
}

function family(id: string): string {
  // Supplier channel prefixes select distinct payloads even within one model family.
  const scoped = /^(?:sd\d+-seedance|(?:mm\d+-)?minimax-h\d+)/iu.exec(id)?.[0];
  if (scoped) return scoped.toLowerCase();
  return (
    id
      .toLowerCase()
      .match(
        /gpt-image|gemini|nano-banana|seedance|seedream|kling-omni|kling|sora|veo|grok|flux|wan|hailuo|dall-e/,
      )?.[0] ?? ""
  );
}

function capability(model: ModelDescriptor): string | undefined {
  const kinds = modelGenerationMediaKinds(model);
  return kinds.length ? [...kinds].sort().join("+") : undefined;
}

function hasDeclaredOutput(model: ModelDescriptor): boolean {
  return model.metadata?.outputKindsSource === "declared" || model.metadata?.operationsSource === "declared" ||
    model.metadata?.outputKindsSource !== "inferred" && model.metadata?.operationsSource !== "inferred" &&
      ["chat", "text", "audio", "other"].includes(String(model.metadata?.catalogCapability ?? ""));
}

function hasFixedResolution(id: string): boolean {
  return /^(?:sd\d+-seedance|(?:mm\d+-)?minimax-h\d+)/iu.test(id) &&
    /-(?:480p|720p|768p|1080p|2k|4k)$/iu.test(id);
}

function transportForModel(connector: RestConnectorConfig, sourceId: string, targetId: string) {
  const original = connector.modelOverrides?.[sourceId];
  if (!original || !hasFixedResolution(targetId)) return original;
  const override = structuredClone(original);
  const omitResolution = (submit?: RestRequestDefinition) => {
    if (submit?.mappings) submit.mappings = submit.mappings.filter(mapping =>
      !(mapping.omitIfUndefined && mapping.source.kind === "request" &&
        mapping.source.path === "$.parameters.resolution"));
  };
  omitResolution(override.submit);
  for (const operation of Object.values(override.operationOverrides ?? {}))
    omitResolution(operation?.submit);
  return override;
}

function canInherit(model: ModelDescriptor): boolean {
  if (model.metadata?.canvasRunnable !== false) return true;
  // A pending directory ID cannot regain a guessed sibling transport on a
  // second cached read. Exact documented bindings are applied separately.
  if (model.metadata.miaowuVideoContractPending === true && isMiaowuUnverifiedKeyScanVideoModel(model)) return false;
  const reason = String(model.metadata.canvasUnavailableReason ?? "");
  // An absent catalog entry is different from an upstream permission denial.
  return (
    /协议|尚未内置/u.test(reason) &&
    !/403|权限|未开通|拒绝|下架|停用/u.test(reason)
  );
}

function savedWeAiSeedanceContract(connection: Connection, connector: RestConnectorConfig, id: string): boolean {
  if (remainingVideoSupplier(connection.config.baseUrl) !== "weai" || !/^seedance-2\.0(?:-|$)/iu.test(id)) return true;
  const override = connector.modelOverrides?.[id];
  const submit = override?.submit ?? connector.submit;
  // Preserve an exact user-configured SD2 contract, including its chosen path.
  // An Omni-shaped body is not the standardised SD2 request in the official guide.
  return Boolean(submit.mappings?.some(mapping => mapping.target === "/duration_seconds") &&
    submit.mappings?.some(mapping => /^\/reference_(?:images|videos|audios)/u.test(mapping.target)));
}

function knownChentuVideoContract(connection: Connection, model: ModelDescriptor): boolean {
  if (remainingVideoSupplier(connection.config.baseUrl) !== "chentu" || capability(model) !== "video") return true;
  if (remainingVideoModel("chentu", model.id)) return true;
  const metadata = model.metadata ?? {};
  return Boolean(model.parameters?.length && (metadata.source === "manual" || metadata.source === "paid-test" || metadata.operationsSource === "declared" ||
    metadata.autoInterfaceStatus === "connected" || metadata.protocolEvidence === "paid-test"));
}

function unresolved(model: ModelDescriptor): ModelDescriptor {
  return {
    ...model,
    metadata: {
      ...model.metadata,
      canvasRunnable: false,
      canvasUnavailableReason:
        "当前分组没有匹配的调用协议，请选择对应的图片或视频分组",
    },
  };
}

function withKnownPriceLabel(model: ModelDescriptor): ModelDescriptor {
  const pricing = model.pricing;
  const placeholder = /价格以(?:平台|模型广场)为准|价格未公布|价格查询失败|价格需登录查询|价格未查询/u;
  if (!pricing || pricing.confidence !== "exact") return model;
  const label = catalogPriceLabel({ pricing });
  if (!label) return model;
  const name = model.name.replace(placeholder, () => label);
  const oldLabel = model.metadata?.priceLabel;
  const metadata =
    !oldLabel || (typeof oldLabel === "string" && placeholder.test(oldLabel))
      ? { ...model.metadata, priceLabel: label }
      : model.metadata;
  return name === model.name && metadata === model.metadata
    ? model
    : { ...model, name, metadata };
}

/** Bind live model IDs to this connection's existing transport, including polling and edits. */
function bindExistingModelProtocols(
  connection: Connection,
  scanned: readonly ModelDescriptor[],
  previous: Connection = connection,
): {
  models: ModelDescriptor[];
  connector?: RestConnectorConfig;
  templateConnector?: RestConnectorConfig;
} {
  if (
    connection.provider === "openai" &&
    supplierKeyForConnection(connection) === "chentu" &&
    matchesSupplierTemplate(connection)
  ) {
    return {
      models: scanned.map((model) => {
        if (model.metadata?.canvasRunnable !== false || !canInherit(model))
          return model;
        const descriptor = chentuFallbackImageDescriptor(
          model.id,
          String(connection.config.modelGroup ?? ""),
        );
        const nativeGemini = isChentuNativeGeminiModel(model.id) && descriptor?.metadata?.protocol === "gemini-generate-content";
        if (!descriptor || capability(model) !== "image" || descriptor.metadata?.protocol !== "openai-images" && !nativeGemini) return model;
        const metadata: Record<string, unknown> = {
          ...descriptor.metadata,
          ...model.metadata,
          canvasRunnable: true,
        };
        delete metadata.canvasUnavailableReason;
        delete metadata.pendingLiveScan;
        return {
          ...model,
          operations: descriptor.operations,
          inputKinds: descriptor.inputKinds,
          outputKinds: descriptor.outputKinds,
          parameters: descriptor.parameters,
          limits: descriptor.limits,
          metadata: { ...metadata, protocol: descriptor.metadata?.protocol },
        };
      }),
    };
  }
  const current = connectorOf(connection);
  const old = connectorOf(previous);
  const savedTemplate = connectorOf({
    ...previous,
    config: { connector: previous.config.modelProtocolTemplate },
  });
  const geminiGroup =
    connection.provider === "weai" && connection.config.preset === "mikoto-pro"
      ? mikotoGroup(connection.config.modelGroup)
      : undefined;
  if (geminiGroup?.protocol === "gemini-generate-content") {
    const template = geminiGroup.models[0]!;
    return {
      models: scanned.map((model) => {
        if (!canInherit(model) || capability(model) !== "image" || !/^gemini-.*image/iu.test(model.id))
          return model;
        if (geminiGroup.models.some((m) => m.id === model.id)) return model;
        const metadata = { ...model.metadata };
        delete metadata.canvasUnavailableReason;
        return {
          ...model,
          name: `${model.id}（价格以平台为准）`,
          pricing: undefined,
          operations: template.operations,
          inputKinds: template.inputKinds,
          outputKinds: template.outputKinds,
          parameters: template.parameters,
          limits: template.limits,
          metadata: {
            ...metadata,
            priceLabel: "价格以平台为准",
            canvasRunnable: true,
            protocolSourceModel: template.id,
            protocol: geminiGroup.protocol,
          },
        };
      }),
    };
  }
  if (connection.provider !== "rest" || !current)
    return { models: [...scanned] };
  const connector: RestConnectorConfig = {
    ...structuredClone(current),
    ...(savedTemplate?.modelOverrides !== undefined || old?.modelOverrides !== undefined || current.modelOverrides !== undefined ? { modelOverrides: {
      ...savedTemplate?.modelOverrides,
      ...old?.modelOverrides,
      ...current.modelOverrides,
    } } : {}),
  };
  // A refreshed native connector deliberately has no per-model override. The
  // merge above must not revive the old automatic Chat route from its template.
  // The same repair applies to a cached scan, without replacing custom routes.
  if (isDefaultMiaowuConnection(connection) && connection.config.modelScanStatus === "live" &&
      isMiaowuLegacyVideoBaseConnector(connector)) {
    for (const model of scanned) {
      const metadata = model.metadata;
      const previousModels = [model, ...(current.models ?? []), ...(old?.models ?? []), ...(savedTemplate?.models ?? []),
        ...[connection, previous].flatMap(value => Array.isArray(value.config.modelCatalogModels)
          ? value.config.modelCatalogModels as ModelDescriptor[] : [])]
        .filter(row => row?.id === model.id);
      if (capability(model) !== "video" || metadata?.canvasRunnable === false || metadata?.videoSchemaStale === true ||
          !["dream.video_schema", "pricing.video_api"].includes(String(metadata?.parameterSource)) ||
          metadata?.parameterSource === "dream.video_schema" && metadata.videoSchemaStatus !== "live" ||
          previousModels.some(row => ["manual", "paid-test"].includes(String(row.metadata?.source)) || row.metadata?.protocolEvidence === "paid-test") ||
          [connection, previous].some(value => value.config.manualProtocol === true || value.config.autoProtocol === false ||
            savedModelInterfaces(value.config)[model.id] || Array.isArray(value.config.manualModels) &&
            value.config.manualModels.some(row => row && typeof row === "object" && row.id === model.id)) ||
          model.operations.some(operation => operation.startsWith("video.") &&
            [current, old, savedTemplate].some(value => Object.keys(value?.operationOverrides?.[operation] ?? {}).length > 0))) continue;
      // A native schema is evidence for the new route, not a user override.
      // Both unchanged automatic Chat templates may be retired; altered routes
      // and exact saved interfaces remain protected by the checks above.
      const override = connector.modelOverrides?.[model.id];
      if (isMiaowuLegacyChatVideoOverride(override) || override &&
          isDeepStrictEqual(override, remainingVideoTransport("miaowu", model.id))) {
        const overrides = { ...connector.modelOverrides };
        delete overrides[model.id];
        connector.modelOverrides = overrides;
      }
    }
  }
  const exactMikotoTemplates: ModelDescriptor[] = [];
  // Existing group5 connections keep an older complete connector snapshot.
  // A successful current Key read must add the exact new IDs and their full
  // gen/edit transport before the legacy same-family fallback runs.
  if (connection.config.preset === "mikoto-pro" && supplierKeyForConnection(connection) === "mikoto" &&
      matchesSupplierTemplate(connection) && String(connection.config.accountKeyGroupId) === "5") {
    const native = mikotoConnectorForGroup(MIKOTO_IMAGE_1K_GROUP);
    for (const model of scanned) {
      if (!isMikotoImage26Scope(connection, model.id) || capability(model) !== "image" || !canInherit(model)) continue;
      const binding = savedModelInterfaces(connection.config)[model.id];
      const related = [model, ...(current.models ?? []), ...(old?.models ?? []), ...(savedTemplate?.models ?? []), binding?.model]
        .filter((row): row is ModelDescriptor => row?.id === model.id);
      if (related.some(row => ["manual", "paid-test"].includes(String(row.metadata?.source)) || row.metadata?.protocolEvidence === "paid-test" ||
          row.metadata?.catalogMembershipVerified === false || row.metadata?.catalogMembership === false ||
          /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthor|forbidden|not.?returned|unavailable|disabled/iu.test(String(row.metadata?.canvasUnavailableReason ?? "")))) continue;
      if (model.metadata?.canvasRunnable === false && !/当前分组没有匹配的调用协议|尚未验证.*画布调用协议|当前调用契约尚未完整读取/u.test(String(model.metadata.canvasUnavailableReason ?? ""))) continue;
      const descriptor = native.models?.find(row => row.id === model.id), transport = native.modelOverrides?.[model.id];
      if (!descriptor || !transport?.submit || !transport.operationOverrides?.["image.edit"]?.submit) continue;
      // A saved explicit per-model/operation route is not an automatic missing
      // contract. The new aliases previously had no override at all.
      if ([current, old, savedTemplate].some(value => value?.modelOverrides?.[model.id])) continue;
      connector.modelOverrides = { ...connector.modelOverrides, [model.id]: structuredClone(transport) };
      exactMikotoTemplates.push({ ...descriptor, metadata: { ...descriptor.metadata, canvasRunnable: true } });
    }
  }
  const midjourney = scanned.find(model => model.id === "midjourney");
  if (midjourney && canInherit(midjourney) && capability(midjourney) === "image" && connection.provider === "rest" &&
      cangyuanMidjourneyKeyScope(connection.config, String(connection.config.baseUrl)) &&
      canApplyCangyuanCurrentContract(connection.config, String(connection.config.baseUrl), midjourney.id) &&
      [old, savedTemplate].every(prior => !prior || canApplyCangyuanCurrentContract(
        { ...previous.config, connector: prior, scannedModelIds: connection.config.scannedModelIds }, String(previous.config.baseUrl), midjourney.id))) {
    connector.modelOverrides = { ...connector.modelOverrides, midjourney: cangyuanCurrentTransport(midjourney.id)! };
  }
  const templates = [
    ...new Map(
      [
        ...(savedTemplate?.models ?? []),
        ...(old?.models ?? []),
        ...(current.models ?? []),
        ...exactMikotoTemplates,
      ].map((m) => [m.id, m]),
    ).values(),
  ].filter((m) => {
    const inheritedFrom = m.metadata?.protocolSourceModel;
    return m.metadata?.canvasRunnable !== false && m.operations.length && Boolean(capability(m)) &&
      (typeof inheritedFrom !== "string" ||
        (Boolean(family(m.id)) && family(m.id) === family(inheritedFrom)));
  });
  const templateConnector = {
    ...structuredClone(connector),
    models: templates,
  };
  const models = scanned.map((model): ModelDescriptor => {
    if (!canInherit(model)) return model;
    if (hasDeclaredOutput(model) && !capability(model)) return model;
    if (supplierKeyForConnection(connection) === "chentu" && matchesSupplierTemplate(connection) && isChentuNativeGeminiModel(model.id) &&
        (!hasDeclaredOutput(model) || capability(model) === "image") && connection.config.supplierArchived !== true &&
        !["agent", "disabled"].includes(String(connection.config.usage)) && !["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) &&
        (model.metadata?.canvasRunnable !== false || Array.isArray(connection.config.scannedModelIds) && connection.config.scannedModelIds.includes(model.id))) {
      const descriptor = chentuNativeGeminiDescriptor(model.id, String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? "")), native = chentuNativeGeminiConnector([descriptor]);
      connector.modelOverrides = { ...connector.modelOverrides, [model.id]: { ...native.modelOverrides?.[model.id], auth: native.auth, output: native.output } };
      const metadata: Record<string, unknown> = { ...model.metadata, ...descriptor.metadata, canvasRunnable: true };
      delete metadata.canvasUnavailableReason;
      if (metadata.autoInterfaceStatus === "incomplete") delete metadata.autoInterfaceStatus;
      return { ...model, operations: descriptor.operations, inputKinds: descriptor.inputKinds, outputKinds: descriptor.outputKinds,
        parameters: descriptor.parameters, limits: descriptor.limits, metadata };
    }
    if (supplierKeyForConnection(connection) === "cyberafei" && matchesSupplierTemplate(connection) &&
        connection.config.supplierArchived !== true && !["agent", "disabled"].includes(String(connection.config.usage)) &&
        !["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) &&
        (model.metadata?.canvasRunnable !== false || Array.isArray(connection.config.scannedModelIds) && connection.config.scannedModelIds.includes(model.id))) {
      const endpoints = model.metadata?.endpointTypes;
      const cyberContext = { baseUrl: connection.config.baseUrl, manualProtocol: connection.config.manualProtocol, group: String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? ""), model };
      const documented = cyberAfeiDocumentedModel(model.id, Array.isArray(endpoints) && endpoints.length ? {
        endpointTypes: endpoints.filter((value): value is string => typeof value === "string"),
        ...(model.description ? { description: model.description } : {}),
      } : undefined, cyberContext);
      if (documented && (!hasDeclaredOutput(model) || capability(model) === capability(documented))) {
        const transport = cyberAfeiConnectorForModels([documented], cyberContext).modelOverrides?.[model.id];
        if (transport) connector.modelOverrides = { ...connector.modelOverrides, [model.id]: transport };
        const metadata: Record<string, unknown> = { ...model.metadata, ...documented.metadata, canvasRunnable: true };
        delete metadata.canvasUnavailableReason;
        delete metadata.parameterControlsUnavailable;
        if (metadata.autoInterfaceStatus === "incomplete") delete metadata.autoInterfaceStatus;
        return { ...model, operations: documented.operations, inputKinds: documented.inputKinds,
          outputKinds: documented.outputKinds, parameters: documented.parameters,
          limits: { ...model.limits, ...documented.limits }, metadata };
      }
    }
    if (supplierKeyForConnection(connection) === "cangyuan" && matchesSupplierTemplate(connection) &&
        isCangyuanVideoRequest(model.id, String(connection.config.baseUrl ?? "")) &&
        connection.config.manualProtocol !== true && connection.config.autoProtocol !== false &&
        connection.config.supplierArchived !== true && !["agent", "disabled"].includes(String(connection.config.usage)) &&
        !["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) &&
        Array.isArray(connection.config.scannedModelIds) && connection.config.scannedModelIds.includes(model.id) &&
        (connection.config.accountKeyGroup === undefined || connection.config.accountKeyGroup === connection.config.modelGroup) &&
        !["manual", "paid-test"].includes(String(model.metadata?.source)) && model.metadata?.protocolEvidence !== "paid-test" &&
        !savedModelInterfaces(connection.config)[model.id] && (!hasDeclaredOutput(model) || capability(model) === "video")) {
      const documented = cangyuanVideoModel(model), transport = cangyuanVideoTransport(model.id)!;
      connector.modelOverrides = { ...connector.modelOverrides, [model.id]: transport };
      const metadata: Record<string, unknown> = { ...documented.metadata, canvasRunnable: true };
      delete metadata.canvasUnavailableReason;
      delete metadata.parameterControlsUnavailable;
      delete metadata.protocolSourceModel;
      if (metadata.autoInterfaceStatus === "incomplete") delete metadata.autoInterfaceStatus;
      return { ...documented, metadata };
    }
    // Dedicated contracts execute dynamically for their exact IDs. Do not
    // inherit and persist a generic sibling route into the shared connector.
    if (supplierKeyForConnection(connection) === "cangyuan" && matchesSupplierTemplate(connection) &&
      canApplyCangyuanCurrentContract(connection.config, String(connection.config.baseUrl ?? ""), model.id))
      return cangyuanCurrentModel(model);
    const existing = templates.find((m) => m.id === model.id);
    if (existing) {
      if (hasDeclaredOutput(model) && capability(existing) !== capability(model)) return unresolved(model);
      if (!savedWeAiSeedanceContract(connection, connector, model.id)) return unresolved(model);
      if (!knownChentuVideoContract(connection, model) && !knownChentuVideoContract(connection, existing)) return {
        ...unresolved(model), parameters: [], metadata: { ...unresolved(model).metadata, parameterControlsUnavailable: true,
          canvasUnavailableReason: "该型号的视频参数与调用协议待供应商文档确认" },
      };
      const metadata = { ...existing.metadata, ...model.metadata, canvasRunnable: true };
      delete (metadata as Record<string, unknown>).canvasUnavailableReason;
      if (remainingVideoSupplier(connection.config.baseUrl) === "chentu" && knownChentuVideoContract(connection, existing) && existing.parameters?.length) delete (metadata as Record<string, unknown>).parameterControlsUnavailable;
      return {
        ...existing, ...model,
        operations: existing.operations,
        inputKinds: model.metadata?.inputKindsSource === "declared" ? model.inputKinds : existing.inputKinds ?? model.inputKinds,
        outputKinds: model.metadata?.outputKindsSource === "declared" ? model.outputKinds : existing.outputKinds ?? model.outputKinds,
        parameters: model.parameters ?? existing.parameters,
        limits: model.limits ?? existing.limits,
        metadata,
      };
    }
    const kind = capability(model);
    if (!kind) return model;
    if (!knownChentuVideoContract(connection, model)) return { ...unresolved(model), parameters: [], metadata: {
      ...unresolved(model).metadata, parameterControlsUnavailable: true, canvasUnavailableReason: "该型号的视频参数与调用协议待供应商文档确认" } };
    if (remainingVideoSupplier(connection.config.baseUrl) === "weai" && /^seedance-2\.0(?:-|$)/iu.test(model.id)) return unresolved(model);
    let candidates = existing
      ? [existing]
      : templates.filter((m) => capability(m) === kind);
    const sameFamily = candidates.filter(
      (m) => family(m.id) && family(m.id) === family(model.id),
    );
    // Similar output kinds alone do not make Grok, Veo, MiniMax, etc. share a protocol.
    candidates = sameFamily;
    // A mixed group may have incompatible video/image APIs. Only infer a
    // transport when the candidate family has one consistent configuration.
    const transports = new Set(
      candidates.map((m) =>
        JSON.stringify(transportForModel(connector, m.id, model.id) ?? {}),
      ),
    );
    if (!candidates.length || transports.size !== 1) return unresolved(model);
    const template = candidates.find((m) => m.isDefault) ?? candidates[0]!;
    const override = transportForModel(connector, template.id, model.id);
    // Only reuse transports that send the selected model ID. A hard-coded
    // model endpoint must not silently generate with the template's model.
    if (
      !template.operations.every((operation) => {
        const submit =
          override?.operationOverrides?.[operation]?.submit ??
          connector.operationOverrides?.[operation]?.submit ??
          override?.submit ??
          connector.submit;
        return submit.mappings?.some(
          (mapping) =>
            mapping.source.kind === "request" &&
            mapping.source.path === "$.model",
        );
      })
    )
      return unresolved(model);
    if (override)
      connector.modelOverrides = {
        ...connector.modelOverrides,
        [model.id]: structuredClone(override),
      };
    // A compatible transport does not grant the sibling's price provenance.
    const templateMetadata = Object.fromEntries(Object.entries(template.metadata ?? {}).filter(([key]) =>
      !priceMetadata(key) && key !== "cost" && key !== "supplierChannelDescription"));
    const metadata = { ...templateMetadata, ...model.metadata };
    delete metadata.canvasUnavailableReason;
    return {
      id: model.id,
      name:
        model.pricing || model.name.includes("价格")
          ? model.name
          : `${model.name}（${model.metadata?.priceLabel ?? "价格以平台为准"}）`,
      provider: model.provider,
      operations: template.operations,
      inputKinds: template.inputKinds,
      outputKinds: template.outputKinds,
      parameters: structuredClone(model.parameters ?? template.parameters)?.filter(parameter =>
        !(hasFixedResolution(model.id) && parameter.key === "resolution")),
      limits: structuredClone(model.limits ?? template.limits),
      ...(model.pricing ? { pricing: model.pricing } : {}),
      isDefault: model.isDefault,
      description: "当前 Key 扫描到的模型，使用当前分组的调用协议。",
      metadata: {
        ...metadata,
        canvasRunnable: true,
        protocolSourceModel: template.id,
      },
    };
  });
  connector.models = models.filter(
    (m) => m.operations.length && m.metadata?.canvasRunnable !== false,
  );
  const liveIds = new Set(connector.models.map((m) => m.id));
  const previousOverrides = connector.modelOverrides;
  const retainedOverrides = Object.fromEntries(
    Object.entries(previousOverrides ?? {}).filter(([id]) =>
      liveIds.has(id),
    ),
  );
  if (previousOverrides !== undefined || Object.keys(retainedOverrides).length) connector.modelOverrides = retainedOverrides;
  else delete connector.modelOverrides;
  return { models, connector, templateConnector };
}

export function bindScannedModelProtocols(
  connection: Connection,
  scanned: readonly ModelDescriptor[],
  previous: Connection = connection,
  contractProjection?: CatalogContractProjectionOptions,
): ReturnType<typeof bindExistingModelProtocols> {
  // A retired music model must never inherit an image route from an old cache.
  scanned = scanned.filter(model => {
    const kinds = modelGenerationMediaKinds(model);
    return !kinds.includes("music") || kinds.some(kind => kind === "image" || kind === "video");
  });
  if (connection.provider === "langframe") return { models: scanned.filter(model => modelGenerationMediaKinds(model).some(kind => kind === "image" || kind === "video")).map(applyUserImageSizePresets).map(langframeImagePresentation) };
  const preserveChatParameterMapping = (model: ModelDescriptor): ModelDescriptor => {
    const automatic = { ...model, metadata: { ...model.metadata, emptyChatVideoCustomMapping: undefined } };
    if (!isExplicitEmptyChatVideoContract(automatic)) return model;
    const custom = model.operations.some(operation => hasExplicitChatVideoParameterMapping(connection.config, automatic, operation));
    if (!custom && model.metadata?.emptyChatVideoCustomMapping !== true) return model;
    const metadata = { ...model.metadata };if (custom) metadata.emptyChatVideoCustomMapping = true;else delete metadata.emptyChatVideoCustomMapping;
    return { ...model, metadata };
  };
  const restoreMiaowuTransition = (current: ModelDescriptor): ModelDescriptor => {
    if (current.metadata?.miaowuLegacyDreamSchemaReplacedByCurrentChat !== true ||
        !miaowuCurrentChatReplacesLegacySchema(connection, current, { live: ["live", "failed"].includes(String(connection.config.modelScanStatus)),
          modelIds: Array.isArray(connection.config.scannedModelIds) ? connection.config.scannedModelIds.filter((id): id is string => typeof id === "string") : [],
          endpointTypes: current.metadata.endpointTypes, liveDream: current.metadata.parameterSource === "dream.video_schema" && current.metadata.videoSchemaStatus === "live" })) return current;
    return retainMiaowuLegacyDreamChatPrice(current);
  };
  // A previously accepted wire contract cannot override a newer, exact-group
  // supplier restriction. Apply the same guards on fresh and cached projections.
  const restrictedProjection = (projection: ReturnType<typeof bindExistingModelProtocols>) => {
    const models = projection.models.filter(model => modelGenerationMediaKinds(model).some(kind => kind === "image" || kind === "video")).map(model => {
      const cached = model.metadata?.catalogContractStatus === "native" ? applyGenimageOpenRatioPresets(connection, model) : model;
      const current = applyTk1688GrokImageMenuContract(connection, applySupplierImageConstraints(connection, applyPdogImageCapabilities(connection, cached)));
      // Like the legacy path below, apply user presets after the exact current
      // restriction has rebuilt its fields; never persist a half-projected contract.
      return preserveChatParameterMapping(restoreMiaowuTransition(applyUserImageSizePresets(current)));
    });
    return { ...projection, models, ...(projection.connector ? { connector: { ...projection.connector,
      models: models.filter(model => model.operations.length && model.metadata?.canvasRunnable !== false),
    } } : {}) };
  };
  if (contractProjection) return restrictedProjection(projectCatalogContractModels(connection, scanned, contractProjection));
  if (scanned.some(isCatalogContractProjection)) {
    const legacy = bindScannedModelProtocols(connection, scanned.filter(model => !isCatalogContractProjection(model)), previous);
    const byId = new Map(legacy.models.map(model => [model.id, model]));
    const models = scanned.flatMap(model => {
      const projected = isCatalogContractProjection(model) ? structuredClone(model) : byId.get(model.id);
      return projected ? [projected] : [];
    });
    const connector = connectorOf(connection);
    if (!connector) return restrictedProjection({ models });
    const exactMikotoOverrides = Object.fromEntries(legacy.models.flatMap(model => {
      if (connection.provider !== "rest" || connection.config.preset !== "mikoto-pro" || String(connection.config.accountKeyGroupId) !== "5" ||
          !isMikotoImage26Scope(connection, model.id) || model.metadata?.canvasRunnable === false || connector.modelOverrides?.[model.id]) return [];
      const transport = legacy.connector?.modelOverrides?.[model.id];
      return transport ? [[model.id, structuredClone(transport)]] : [];
    }));
    const liveIds = new Set(models.filter(model => model.operations.length && model.metadata?.canvasRunnable !== false).map(model => model.id));
    return restrictedProjection({ models, connector: { ...structuredClone(connector), restrictModels: true, models: models.filter(model => liveIds.has(model.id)),
      modelOverrides: Object.fromEntries(Object.entries({ ...connector.modelOverrides, ...exactMikotoOverrides }).filter(([id]) => liveIds.has(id))) } });
  }
  // Older agent discovery stamped Chat text output onto this video directory
  // entry. Its exact video endpoint and current Key inventory are stronger facts.
  const currentScan = scanned.map(model => {
    const endpoints = model.metadata?.endpointTypes;
    if (model.id !== "omni-flash" || supplierKeyForConnection(connection) !== "cyberafei" || !matchesSupplierTemplate(connection) ||
        connection.config.supplierArchived === true || ["agent", "disabled"].includes(String(connection.config.usage)) ||
        ["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) ||
        !Array.isArray(connection.config.scannedModelIds) || !connection.config.scannedModelIds.includes(model.id) ||
        model.metadata?.canvasUnavailableReason !== "尚无已验证的画布生成协议" || model.metadata.catalogCapability !== "video" ||
        model.metadata.modelFactsSource !== "model-api" || !Array.isArray(endpoints) || !endpoints.includes("openai-video") ||
        !model.operations.some(operation => operation.startsWith("video."))) return model;
    return { ...model, outputKinds: [...new Set([...(model.outputKinds ?? []), "video" as const])] };
  });
  // Only undo a refusal that this guard produced, after its automatic transport
  // was replaced with a custom/verified contract. Existing Key denials stay put.
  const prepared = currentScan.map(model => {
    const explicitMiaowu = hasMiaowuExplicitVideoInterface(connection, model);
    if (explicitMiaowu && model.metadata?.autoInterfaceStatus === "incomplete") return model;
    const supplier = remainingVideoSupplier(connection.config.baseUrl);
    const documented = supplier && remainingVideoModel(supplier, model.id, model, {
      baseUrl: connection.config.baseUrl,
      currentKeyModelIds: Array.isArray(connection.config.scannedModelIds) ? connection.config.scannedModelIds.filter((id): id is string => typeof id === "string") : undefined,
      manualProtocol: connection.config.manualProtocol,
      group: String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? ""),
      officialGroupId: typeof connection.config.accountKeyGroupId === "string" || typeof connection.config.accountKeyGroupId === "number" ? connection.config.accountKeyGroupId : undefined,
      groupDescription: String(connection.config.supplierGroupDescription ?? connection.config.groupDescription ?? ""),
    });
    const contractPending = model.metadata?.canvasRunnable === false && (
      model.metadata.canvasUnavailableReason === MIAOWU_VIDEO_CONTRACT_PENDING_REASON ||
      model.metadata.canvasUnavailableReason === "当前分组列出此型号，但尚未提供其参数与调用合同" ||
      canInherit(model)
    );
    if (documented && contractPending && (!hasDeclaredOutput(model) || capability(model) === "video") &&
        connection.config.supplierArchived !== true && !["agent", "disabled"].includes(String(connection.config.usage)) &&
        !["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) &&
        Array.isArray(connection.config.scannedModelIds) && connection.config.scannedModelIds.includes(model.id)) {
      const restored = explicitMiaowu ? model : documented;
      const metadata: Record<string, unknown> = { ...restored.metadata, canvasRunnable: true };
      delete metadata.canvasUnavailableReason;
      delete metadata.parameterControlsUnavailable;
      delete metadata.miaowuVideoContractPending;
      if (metadata.autoInterfaceStatus === "incomplete") delete metadata.autoInterfaceStatus;
      return { ...restored, metadata };
    }
    if (model.metadata?.miaowuVideoContractPending !== true || model.metadata.canvasRunnable !== false ||
        model.metadata.canvasUnavailableReason !== MIAOWU_VIDEO_CONTRACT_PENDING_REASON ||
        !isDefaultMiaowuConnection(connection) ||
        connection.config.supplierArchived === true || ["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) ||
        Array.isArray(connection.config.scannedModelIds) && !connection.config.scannedModelIds.includes(model.id) ||
        !connectorOf(connection) || isMiaowuUnverifiedAutoVideoContract(connection.config, model)) return model;
    const metadata: Record<string, unknown> = { ...model.metadata, canvasRunnable: true };
    delete metadata.miaowuVideoContractPending;
    delete metadata.canvasUnavailableReason;
    return { ...model, metadata };
  });
  const bound = bindExistingModelProtocols(connection, prepared, previous);
  const compatibleModels = bound.models.map(removeInheritedCatalogPriceEvidence).map((model) =>
    withHighestModelQualityDefault(
      withKnownPriceLabel(
        applyGenimageImageCapabilities(connection, applyChuangxiangImageCapabilities(
          connection,
          applyMonsterImageCapabilities(connection, applyVerifiedImage25Capabilities(connection, model)),
        )),
      ),
    ),
  );
  const currentCangyuan = connection.provider === "rest" && supplierKeyForConnection(connection) === "cangyuan" && matchesSupplierTemplate(connection);
  let models = applySavedModelInterfaces(connection, compatibleModels)
    .map(model => friModelMidjourneyModel(connection, model) ?? model)
    .map(model => applyJijiuImageCapabilities(connection, model))
    .map(model => applyBananaImageCapabilities(connection, model))
    .map(model => applyHangImageCapabilities(connection, model))
    .map(model => applyChuangxiangMidjourneyCapabilities(connection, model))
    .map(model => applyPdogImageCapabilities(connection, applyChuangxiangCurrentImageCapabilities(connection, model)))
    .map(model => applyJiasuImageCapabilities(connection, model))
    .map(model => applyChuangxiangCurrentVideoCapabilities(connection, model)).map(withHighestModelQualityDefault)
    .map(model => applySupplierImageConstraints(connection, model))
    .map(model => applyJijiuImageCapabilities(connection, model))
    .map(model => supplierImageMenuContract(connection, model));
  if (currentCangyuan) {
    for (let i = 0; i < models.length; i++) if (canInherit(models[i]!) &&
      canApplyCangyuanCurrentContract(connection.config, String(connection.config.baseUrl ?? ""), models[i]!.id))
      models[i] = cangyuanCurrentModel(models[i]!);
  }
  // Cached transport and native-contract enrichment cannot rewrite an explicit
  // live output declaration into a different node type for the same ID.
  const originalById = new Map(currentScan.map(model => [model.id, model]));
  const remainingSupplier = remainingVideoSupplier(connection.config.baseUrl);
  models = models.map(model => {
    if (hasMiaowuExplicitVideoInterface(connection, model)) return model;
    if (model.metadata?.autoInterfaceStatus === "connected" && model.parameters?.length && model.metadata.parameterControlsUnavailable) {
      const metadata = { ...model.metadata };
      delete metadata.parameterControlsUnavailable;
      model = { ...model, metadata };
    }
    const original = originalById.get(model.id);
    if (original && hasDeclaredOutput(original) && capability(original) !== capability(model)) return unresolved(original);
    const nativeCangyuan = connection.provider === "openai" && isCangyuanNativeSeedanceRequest(model.id, String(connection.config.baseUrl));
    const nativeChuangxiang = connection.provider === "openai" && isChuangxiangVideoConnection(connection.config, model.id);
    if (nativeCangyuan || nativeChuangxiang) {
      if (connection.config.supplierArchived === true || ["empty", "unauthorized"].includes(String(connection.config.modelScanStatus)) ||
          Array.isArray(connection.config.scannedModelIds) && !connection.config.scannedModelIds.includes(model.id) ||
          /401|403|权限|未开通|拒绝|下架|停用|未返回|unauthorized|forbidden|not.?returned|unavailable|disabled/iu.test(String(model.metadata?.canvasUnavailableReason ?? ""))) {
        return { ...model, metadata: { ...model.metadata, canvasRunnable: false,
          canvasUnavailableReason: model.metadata?.canvasUnavailableReason ?? "当前 Key 或分组没有此媒体型号的可用权限" } };
      }
    }
    if ((nativeCangyuan || nativeChuangxiang) && canInherit(model) && (!hasDeclaredOutput(model) || capability(model) === "video")) {
      const documented = nativeCangyuan ? cangyuanVideoModel(model) : chuangxiangVideoModel(model.id, model);
      const metadata: Record<string, unknown> = { ...documented.metadata, canvasRunnable: true };
      delete (metadata as Record<string, unknown>).canvasUnavailableReason;
      delete (metadata as Record<string, unknown>).parameterControlsUnavailable;
      if (metadata.autoInterfaceStatus === "incomplete") delete (metadata as Record<string, unknown>).autoInterfaceStatus;
      return { ...documented, metadata };
    }
    // Native OpenAI-compatible connections also need an exact video contract;
    // an inferred directory operation alone does not establish request parameters.
    if (canInherit(model) && !knownChentuVideoContract(connection, model)) return {
      ...unresolved(model), parameters: [], metadata: { ...unresolved(model).metadata,
        parameterControlsUnavailable: true, canvasUnavailableReason: "该型号的视频参数与调用协议待供应商文档确认" },
    };
    const documented = remainingSupplier && canInherit(model) && (!hasDeclaredOutput(model) || capability(model) === "video")
      ? remainingVideoModel(remainingSupplier, model.id, model, {
          baseUrl: connection.config.baseUrl,
          currentKeyModelIds: Array.isArray(connection.config.scannedModelIds) ? connection.config.scannedModelIds.filter((id): id is string => typeof id === "string") : undefined,
          manualProtocol: connection.config.manualProtocol,
          group: String(connection.config.modelGroup ?? connection.config.group ?? ""),
          officialGroupId: typeof connection.config.accountKeyGroupId === "string" || typeof connection.config.accountKeyGroupId === "number" ? connection.config.accountKeyGroupId : undefined,
          groupDescription: String(connection.config.modelGroupDescription ?? connection.config.groupDescription ?? ""),
        }) : undefined;
    if (!documented) return model;
    const metadata = { ...documented.metadata, canvasRunnable: documented.metadata?.jijiuGroupUnavailable !== true };
    if (metadata.canvasRunnable) delete (metadata as Record<string, unknown>).canvasUnavailableReason;
    return { ...documented, metadata };
  });
  models = models.map(model => guardNativeVideoRunnableContract(connection, model));
  const miaowuPending = new Set<string>();
  const miaowuBindings = isDefaultMiaowuConnection(connection) ? savedModelInterfaces(connection.config) : {};
  models = models.map(model => {
    const original = originalById.get(model.id), binding = miaowuBindings[model.id];
    if (isMiaowuUnverifiedKeyScanVideoModel(original) && model.metadata?.canvasRunnable !== false &&
        model.metadata?.autoInterfaceStatus === "connected" && modelGenerationMediaKinds(model).join("+") === "video" &&
        binding?.model.id === model.id && binding.connector.submit?.path && binding.connector.output?.kind === "video" &&
        modelGenerationMediaKinds(binding.model).join("+") === "video") {
      // A documented text-to-video binding cannot also grant the inferred
      // image-to-video operation from the old Key-only directory descriptor.
      const operations = model.operations.filter(operation => original!.operations.includes(operation) && binding.model.operations.includes(operation));
      if (operations.length) model = { ...model, operations };
    }
    if (connection.provider !== "rest" || !isMiaowuUnverifiedAutoVideoContract(connection.config, model, bound.connector)) return model;
    miaowuPending.add(model.id);
    return { ...model, metadata: { ...model.metadata, canvasRunnable: false, parameterControlsUnavailable: true,
      miaowuVideoContractPending: true, canvasUnavailableReason: model.metadata?.canvasRunnable === false &&
        model.metadata.canvasUnavailableReason ? model.metadata.canvasUnavailableReason : MIAOWU_VIDEO_CONTRACT_PENDING_REASON } };
  });
  const withoutAutomaticMiaowuOverrides = (connector: RestConnectorConfig): RestConnectorConfig => ({
    ...connector,
    models: connector.models?.filter(model => !miaowuPending.has(model.id)),
    modelOverrides: Object.fromEntries(Object.entries(connector.modelOverrides ?? {}).filter(([id]) => !miaowuPending.has(id))),
  });
  models = models.map(applyUserImageSizePresets);
  // Contract enrichment can restore inferred capabilities, but cannot restore a
  // model removed by a complete, exact-group official catalog observation.
  models = models.map(model => {
    const original = originalById.get(model.id);
    return original?.metadata?.supplierAvailability20261014 && original.metadata.canvasRunnable === false
      ? { ...model, metadata: { ...model.metadata, canvasRunnable: false,
          canvasUnavailableReason: original.metadata.canvasUnavailableReason } }
      : model;
  });
  models = models.filter(model => modelGenerationMediaKinds(model).some(kind => kind === "image" || kind === "video")).map(restoreMiaowuTransition).map(preserveChatParameterMapping);
  return {
    ...bound,
    models,
    ...(miaowuPending.size && bound.templateConnector ? { templateConnector: withoutAutomaticMiaowuOverrides(bound.templateConnector) } : {}),
    ...(bound.connector
      ? {
          connector: {
            ...(miaowuPending.size ? withoutAutomaticMiaowuOverrides(bound.connector) : bound.connector),
            models: models.filter(
              (m) =>
                m.operations.length && m.metadata?.canvasRunnable !== false,
            ),
          },
        }
      : {}),
  };
}
