import { supplierKeyForConnection } from "./supplier-identity";
import { readLangframeKeyInventory } from "./langframe-inventory";
import { clearCatalogManualMarker } from "./supplier-catalog-policy";
import { reconcileCangyuanNativeGroupConnection } from "./cangyuan-native-group-connection";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { applyChentuAzTokenImageCapabilities } from "@super-canvas/providers/chentu-az";
import { applySupplierImageConstraints } from "@super-canvas/providers/supplier-image-constraints";
import { inventoryChanges } from "./model-availability";
import { keyDirectoryUrls } from "./key-directory-urls";
import { assertListComplete, isCompleteModelInventoryResponse, ModelInventoryReadError, modelInventoryFailure, modelDirectoryDenialCode,
  modelInventoryFailureConfig, modelInventoryFailureHeaders } from "./model-inventory-failure";
import { createHash, randomUUID } from "node:crypto";
import { MODEL_INVENTORY_IDENTITY_HEADER, modelInventoryIdentity } from "../features/models/inventory-identity";
import { isDeepStrictEqual } from "node:util";
import { SupplierConflictError } from "@super-canvas/db";
import {
  assertCurrentSupplierConnection,
  getSupplierRecord,
  SupplierServiceError,
} from "./supplier-service";
import { matchesSupplierTemplate, SUPPLIER_TEMPLATE_API_URLS } from "./supplier-template-source";
import {
  decryptSecret,
  fetchProviderJson,
  providerFetch,
  scanProviderModelCatalog,
  ProviderHttpError,
  normalizeSupplierSiteBase,
  type ModelDescriptor,
} from "@super-canvas/providers";
import { getRunService, type RunService } from "@super-canvas/runtime";
import { parseRouteIdentifier } from "./api-validation";
import { requireServerMasterKey } from "./master-key";
import { repository, jsonError } from "./server";
import {
  syncCangyuanConnection,
  refreshSavedCangyuanPrices,
} from "./cangyuan-catalog";
import { scanCyberAfeiConnection } from "./cyberafei-server";
import { CHENTU_PRESET_ID } from "./chentu-presets";
import { modelInventoryLastSuccessAt, modelInventoryScanStatus, withModelInventoryMetadata } from "./model-inventory-status";
import { scanChentuConnection } from "./chentu-server";
import {
  FRIMODEL_PLATFORM_GROUPS,
  FRIMODEL_PRESET_ID,
  friModelFallbackImageDescriptor,
  friModelMarketplaceGroup,
} from "./frimodel-presets";
import { scanFriModelConnection } from "./frimodel-server";
import { scanMikotoConnection } from "./mikoto-server";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { discoverSupplierModelInterfaces } from "./supplier-interface-discovery";
import { withHighestModelQualityDefault } from "./model-quality";
import { enrichSupplierModelPrices, type JiasuSupplierExampleContext } from "./supplier-model-pricing";
import { supplierSiteLoginCacheIdentity } from "./supplier-site-session";
import { MIAOWU_PRESET_ID } from "./miaowu-presets";
import { scanMiaowuConnection } from "./miaowu-server";
import { CANGYUAN_IMAGE_PRESET_ID } from "./provider-presets";
import {
  applyWeAiLivePricing,
  readWeAiSavedModelScan,
  weAiCanvasModelDescriptorsFromSavedScan,
  type WeAiLiveGroupPricing,
} from "./weai-catalog";
import { liveWeAiPricingForGroup } from "./weai-pricing-server";
import { isWeAiConnectionConfig } from "./provider-connection-options";
import {
  manualProviderModelDescriptors,
  mergeManualProviderModels,
} from "./manual-provider-models";
import { enrichTk1688ModelInventory } from "./tk1688-catalog";
import { mergeMonsterNativeImageCatalog, mikotoNativeImageCatalogUrl, monsterNativeImageCatalogUrl } from "./monster-native-image-catalog";
import { catalogModelInScope, catalogModelNeedsEnrichment, catalogModelVisible, connectionModelScopeIdentity, preserveExcludedModelRows, preserveHiddenModelRows, retainScopeReviewRows } from "./model-product-scope";
import { preserveLegacyAudioRows } from "./model-legacy-audio-history";
import { currentInventoryModels, modelScopeCurrentFields, modelScopeCurrentModels } from "./model-scope-current-inventory";

function adapterFor(service: RunService, provider: string) {
  const anyService = service as unknown as {
    adapters?: () => Map<string, unknown>;
  };
  return anyService.adapters?.()?.get(provider);
}

/** A denied directory stays denied; preserve why it was denied without exposing upstream bodies. */
function deniedModelsResponse(evidence: { httpStatus?: unknown; errorCode?: unknown; upstreamErrorCode?: unknown }, headers: Record<string, string> = {}): Response {
  const status = evidence.httpStatus === 401 ? 401
    : evidence.httpStatus === 403 || evidence.errorCode === "permission_denied" ? 403 : 401;
  const failure = modelInventoryFailure(new ModelInventoryReadError(
    status === 403 ? "permission_denied" : "invalid_credentials", status, modelDirectoryDenialCode(evidence.upstreamErrorCode),
  ));
  return Response.json({ error: failure.message }, { status,
    headers: { ...headers, "Cache-Control": "no-store", "X-Model-Scan-Status": "unauthorized", ...modelInventoryFailureHeaders(failure) } });
}

interface OpenAIModelList {
  data?: Array<{ id?: unknown; name?: unknown }>;
  models?: Array<{ id?: unknown; name?: unknown }>;
}

interface CustomGroupModelScan {
  models: ModelDescriptor[];
  groups: Array<{ id: string; label: string; modelIds: readonly string[] }>;
  checkedAt: string;
  sourceUrl?: string;
}

// Group descriptions can arrive during price/document enrichment, after the
// initial protocol binding. Reapply current service restrictions at the final
// projection without changing the saved transport or user's parameter values.
type InventoryConnection = Pick<NonNullable<Awaited<ReturnType<typeof repository.getConnection>>>, "provider" | "config"> & { id?: string };
const inventoryNeedsEnrichment = (connection: InventoryConnection, model: ModelDescriptor) =>
  catalogModelNeedsEnrichment(model, connectionModelScopeIdentity(connection, model.id));
const keepHiddenInventoryRows = (previous: InventoryConnection, models: readonly ModelDescriptor[]) =>
  preserveHiddenModelRows(currentInventoryModels(previous), models, id => connectionModelScopeIdentity(previous, id));

/** Only the active subset enters per-model enrichment. Merge by exact ID and
 * keep the original order; skipped rows never become pricing or schema inputs. */
function mergeInventoryEnrichment(models: readonly ModelDescriptor[], enriched: readonly ModelDescriptor[]): ModelDescriptor[] {
  const byId = new Map(enriched.map(model => [model.id, model]));
  return models.map(model => byId.get(model.id) ?? model);
}
async function enrichInventoryModels(connection: InventoryConnection, models: readonly ModelDescriptor[],
  enrich: (active: ModelDescriptor[]) => Promise<ModelDescriptor[]>): Promise<ModelDescriptor[]> {
  const active = models.filter(model => inventoryNeedsEnrichment(connection, model));
  return active.length ? mergeInventoryEnrichment(models, await enrich(active)) : [...models];
}
const currentScopeModels = (connection: InventoryConnection, models: readonly ModelDescriptor[]): ModelDescriptor[] =>
  models.filter(model => catalogModelInScope(model, connectionModelScopeIdentity(connection, model.id), { audioVisible: true }))
    .map(model => inventoryNeedsEnrichment(connection, model)
      ? applySupplierImageConstraints(connection, applyChentuAzTokenImageCapabilities(connection, model)) : model);
const finalImageRestrictions = (connection: InventoryConnection, models: readonly ModelDescriptor[]): ModelDescriptor[] =>
  currentScopeModels(connection, models).filter(model => catalogModelInScope(model, connectionModelScopeIdentity(connection, model.id), { audioVisible: false }));
/** Only the historical descriptor column is retained; it is never Key membership. */
const persistedInventoryModels = (connection: InventoryConnection, models: readonly ModelDescriptor[]): ModelDescriptor[] => {
  const previous = Array.isArray(connection.config.modelCatalogModels) ? connection.config.modelCatalogModels as unknown as ModelDescriptor[] : [];
  const identity = connectionModelScopeIdentity(connection, "");
  // These rows already passed the binder. Storage must not reapply parameter
  // contracts independently of the connector/template saved alongside them.
  const scoped = models.filter(model => catalogModelInScope(model, connectionModelScopeIdentity(connection, model.id), { audioVisible: true }));
  return preserveExcludedModelRows(previous, preserveLegacyAudioRows(previous, scoped, identity), identity);
};
function bindInventoryProtocols(...args: Parameters<typeof bindScannedModelProtocols>): ReturnType<typeof bindScannedModelProtocols> {
  // The pure binder can recover exact media facts from a current receipt and
  // an existing contract. The resulting models gate network recognition.
  const current = Array.isArray(args[0].config.modelScopeCurrentModels)
    ? { ...args[0], config: { ...args[0].config, modelCatalogModels: currentInventoryModels(args[0]) } } : args[0];
  const bound = bindScannedModelProtocols(current, args[1], args[2], args[3]);
  return { ...bound, models: retainScopeReviewRows(args[1], bound.models, connectionModelScopeIdentity(args[0], "")) };
}
function mergeInventoryForDisplay(connection: InventoryConnection, models: ModelDescriptor[], authoritative = false): ModelDescriptor[] {
  return retainScopeReviewRows(models, mergeManualProviderModels(connection, models, authoritative), connectionModelScopeIdentity(connection, ""));
}

function hasMalformedSavedInventory(config: InventoryConnection["config"]): boolean {
  const snapshot = config.modelCatalogModels;
  if (snapshot === undefined) return false;
  return !Array.isArray(snapshot) || snapshot.some(row => !row || typeof row !== "object" || Array.isArray(row) ||
    typeof row.id !== "string" || !row.id.trim() || row.operations !== undefined &&
    (!Array.isArray(row.operations) || row.operations.some((operation: unknown) => typeof operation !== "string")));
}

/** Legacy ID-only rows remain facts without acquiring any callable operations. */
function savedInventoryProjection(connection: InventoryConnection): ModelDescriptor[] {
  return currentInventoryModels(connection).map(model => {
    const name = typeof model.name === "string" && model.name.trim() ? model.name : model.id;
    return model.operations !== undefined && name === model.name ? model
      : { ...model, name, operations: model.operations ?? [] };
  });
}

async function listCustomGroupModels(connection: {
  encryptedSecret?: string | null;
  config: Record<string, unknown>;
}): Promise<CustomGroupModelScan> {
  const baseUrl =
    typeof connection.config.baseUrl === "string"
      ? connection.config.baseUrl.trim()
      : "";
  if (!baseUrl) throw new Error("missing base URL");
  if (!connection.encryptedSecret) throw new Error("missing API key");
  const apiKey = decryptSecret(
    connection.encryptedSecret,
    requireServerMasterKey(),
  );
  const nativeProtocol = String(
    connection.config.protocol ?? "",
  );
  const nativeHeaders: Record<string, string> =
    nativeProtocol === "google-generate-content"
        ? { "x-goog-api-key": apiKey }
        : { authorization: `Bearer ${apiKey}` };
  const candidates = keyDirectoryUrls(baseUrl, nativeProtocol);
  let payload: OpenAIModelList | undefined;
  let sourceUrl: string | undefined;
  let lastError: unknown;
  for (const url of candidates) {
    try {
      const candidate = await fetchProviderJson<OpenAIModelList>(
        providerFetch,
        url,
        {
          method: "GET",
          headers: nativeHeaders,
          cache: "no-store",
        },
        {
          phase: "connect",
          timeoutMs: 20_000,
          allowLoopback: connection.config.allowLocalhost === true,
        },
      );
      assertListComplete(candidate);
      payload = candidate;
      sourceUrl = url;
      break;
    } catch (error) {
      if (
        error instanceof ProviderHttpError && [401, 403].includes(error.details.status ?? 0) ||
        error instanceof ModelInventoryReadError && error.code !== "invalid_response"
      )
        throw error;
      if (!(lastError instanceof ModelInventoryReadError)) lastError = error;
    }
  }
  if (!payload) throw lastError ?? new Error("model list unavailable");
  const defaultModel =
    typeof connection.config.defaultModel === "string"
      ? connection.config.defaultModel.trim()
      : "";
  const scan = scanProviderModelCatalog(payload, { defaultModel, baseUrl, keyInventory: true,
    modelGroup: String(connection.config.accountKeyGroup ?? connection.config.modelGroup ?? ""),
    officialGroupId: typeof connection.config.accountKeyGroupId === "string" || typeof connection.config.accountKeyGroupId === "number" ? connection.config.accountKeyGroupId : undefined,
    groupDescription: String(connection.config.supplierGroupDescription ?? connection.config.groupDescription ?? connection.config.modelGroupDescription ?? ""),
    manualProtocol: connection.config.manualProtocol });
  const nativeImageUrl = monsterNativeImageCatalogUrl(connection.config) ?? mikotoNativeImageCatalogUrl(connection.config);
  if (!nativeImageUrl) return { ...scan, sourceUrl };
  const nativeImages = await fetchProviderJson(providerFetch, nativeImageUrl, {
    method: "GET", headers: { "x-goog-api-key": apiKey }, cache: "no-store",
  }, { phase: "connect", timeoutMs: 20_000 });
  assertListComplete(nativeImages, true);
  return mergeMonsterNativeImageCatalog(scan, nativeImages, defaultModel, baseUrl);
}

function inventoryGroups(groups: CustomGroupModelScan["groups"]) {
  return Object.fromEntries(groups.map(group => [group.id, [...group.modelIds]]));
}

function configuredStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    typeof item === "string" && item.trim() ? [item.trim()] : [],
  );
}

function savedConnectorModels(connection: {
  config: Record<string, unknown>;
}, preferConnector = false): ModelDescriptor[] {
  const connector = connection.config.connector;
  const configuredCatalog = Array.isArray(connection.config.modelCatalogModels) ? currentInventoryModels(connection) : undefined;
  const models = !preferConnector && Array.isArray(configuredCatalog)
    ? configuredCatalog
    : connector && typeof connector === "object" && !Array.isArray(connector)
      ? (connector as Record<string, unknown>).models
      : undefined;
  if (!Array.isArray(models)) return [];
  return models.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const model = value as Record<string, unknown>;
    if (typeof model.id !== "string" || !model.id.trim()) return [];
    return [
      {
        ...(model as unknown as ModelDescriptor),
        id: model.id.trim(),
        name:
          typeof model.name === "string" && model.name.trim()
            ? model.name
            : model.id.trim(),
        operations: Array.isArray(model.operations) ? model.operations : [],
      },
    ];
  });
}

function staleModelsResponse(
  items: readonly ModelDescriptor[],
  headers: Record<string, string> = {},
) {
  return Response.json([...items], {
    headers: {
      "Cache-Control": "no-store",
      ...headers,
      "X-Model-Scan-Status": "stale",
      "X-Model-Scan-Warning": "upstream-temporary-failure-last-success",
    },
  });
}

/** Display/pricing hints may enrich only IDs returned by this exact Key. */
function modelsFromAuthenticatedScan(scan: {
  modelIds: string[];
  canvasDisplayModels: ModelDescriptor[];
}, defaultModel: string): ModelDescriptor[] {
  const hints = new Map(scan.canvasDisplayModels
    .map(model => [model.id, model]));
  return scanProviderModelCatalog(scan.modelIds.map(id => ({ id })), { defaultModel }).models
    .map(model => ({ ...model, ...hints.get(model.id), isDefault: model.id === defaultModel }));
}

function savedFriModelSnapshotModels(connection: {
  config: Record<string, unknown>;
}): ModelDescriptor[] {
  const groupId =
    typeof connection.config.modelGroup === "string"
      ? connection.config.modelGroup
      : "";
  const group = friModelMarketplaceGroup(groupId);
  if (!group) return [];
  const scanned = new Set(configuredStrings(connection.config.scannedModelIds));
  const models =
    scanned.size > 0
      ? group.models.filter((model) => scanned.has(model.id))
      : group.models;
  return models.map((model) => {
    const imageFallback =
      model.capability === "image"
        ? friModelFallbackImageDescriptor(model.id, groupId)
        : undefined;
    return {
      ...(imageFallback ?? {
        id: model.id,
        description: model.description,
        operations:
          model.capability === "video"
            ? ["video.generate", "video.image-to-video"]
            : model.capability === "image"
              ? ["image.generate"]
              : [],
        inputKinds: model.capability === "image" ? ["text"] : ["text"],
        outputKinds: [
          model.capability === "video"
            ? "video"
            : model.capability === "image"
              ? "image"
              : "text",
        ],
      }),
      name: `${model.name}（${model.priceLabel}·快照）`,
      metadata: {
        ...(imageFallback?.metadata ?? {}),
        canvasRunnable:
          group.canvasSupported &&
          (model.capability === "image" || model.capability === "video"),
        priceLabel: model.priceLabel,
        billingLabel: "价格快照",
      },
    };
  });
}

async function persistWeAiModelScan(
  connection: NonNullable<Awaited<ReturnType<typeof repository.getConnection>>>,
  items: readonly ModelDescriptor[],
  livePricing?: WeAiLiveGroupPricing,
): Promise<void> {
  const latest = await repository.getConnection(connection.id);
  if (
    !latest ||
    latest.updatedAt !== connection.updatedAt ||
    latest.encryptedSecret !== connection.encryptedSecret
  )
    return;
  const modelIds = [...new Set(items.map((model) => model.id))];
  const config = {
    ...latest.config,
    modelScanStatus: modelIds.length > 0 ? "live" : "empty",
    modelScanCheckedAt: new Date().toISOString(),
    scannedModelIds: modelIds,
    ...(livePricing ? { weAiLivePricing: livePricing } : {}),
  };
  await repository.saveConnection(
    {
      id: latest.id,
      name: latest.name,
      provider: latest.provider,
      encryptedSecret: latest.encryptedSecret,
      config,
    },
    { expected: connection },
  );
}

/**
 * Marks snapshot models missing from the key's live scan as non-runnable and
 * appends key-visible ids that have no built-in protocol yet, so the settings
 * UI and canvas selector reflect real availability without touching prices.
 */
function annotateScannedAvailability(
  items: readonly ModelDescriptor[],
  config: Readonly<Record<string, unknown>>,
): ModelDescriptor[] {
  const unavailable = new Set(configuredStrings(config.unavailableModels));
  const unknown = configuredStrings(config.unknownModels);
  if (unavailable.size === 0 && unknown.length === 0) return [...items];
  const result: ModelDescriptor[] = items.map((model) =>
    unavailable.has(model.id)
      ? {
          ...model,
          metadata: {
            ...(model.metadata ?? {}),
            canvasRunnable: false,
            canvasUnavailableReason:
              "当前分组 Key 的实时扫描未返回该模型（可能已下架或无权限）",
          },
        }
      : model,
  );
  // Key-visible chat/LLM ids are real scan results but useless in an
  // image/video group's canvas dropdown — keep them out of the appended list.
  const chatLike =
    /^(?:gpt-\d|gpt-4o|chatgpt|codex|claude|o\d|deepseek|kimi|glm|grok-\d)|audio-preview|realtime|chat-latest/iu;
  const present = new Set(items.map((model) => model.id));
  for (const id of unknown) {
    if (present.has(id) || chatLike.test(id)) continue;
    const discovered = scanProviderModelCatalog({ data: [{ id }] }).models[0]!;
    result.push({
      id,
      name: `${id}（价格以平台为准）`,
      description: "当前分组 Key 可见、但内置目录尚未收录的模型。",
      operations: discovered.operations,
      inputKinds: discovered.inputKinds,
      outputKinds: discovered.outputKinds,
      metadata: {
        priceLabel: "价格以平台为准",
        canvasRunnable: false,
        canvasUnavailableReason:
          "该模型在当前 Key 下可见，但画布协议尚未内置；请选择已内置模型",
      },
    });
  }
  return result;
}

/**
 * FriModel exposes no machine-readable pricing; append the documented
 * snapshot price to each live-scanned model so the selector still shows a
 * unified price. Models without a snapshot entry show 价格以平台为准.
 */
function annotateFriModelPrices(
  items: readonly ModelDescriptor[],
): ModelDescriptor[] {
  const snapshotPrices = new Map(
    FRIMODEL_PLATFORM_GROUPS.flatMap((group) =>
      group.models.map((model) => [model.id, model.priceLabel] as const),
    ),
  );
  return items.map((model) => {
    const priceLabel = snapshotPrices.get(model.id) ?? "价格以平台为准";
    return {
      ...model,
      name: `${model.id}（${priceLabel}·快照）`,
      metadata: {
        ...(model.metadata ?? {}),
        priceLabel,
        billingLabel: "价格快照",
      },
    };
  });
}

async function readModels(
  request: Request,
  context: { params: Promise<{ id: string }> },
  pending: { groups?: CustomGroupModelScan["groups"] },
) {
  const params = await context.params;
  const parsedId = parseRouteIdentifier(params.id, "连接 ID");
  if (!parsedId.success) return parsedId.response;
  const id = parsedId.data;
  const searchParams = new URL(request.url).searchParams;
  const refresh = searchParams.get("refresh") === "1";
  const storedConnection = await repository.getConnection(id);
  if (!storedConnection) return jsonError("供应商连接不存在", 404);
  let connection = storedConnection;
  if (connection.provider === "langframe") {
    const scan = await readLangframeKeyInventory(connection);
    await repository.saveConnection({ ...connection, config: { ...connection.config, ...scan.permissionConfig } }, { expected: connection });
    return Response.json(scan.models, { headers: { "Cache-Control": "no-store", "X-Model-Scan-Status": scan.models.length ? "live" : "empty",
      "X-Model-Scan-Complete": "true", "X-Model-Scan-Checked-At": scan.checkedAt } });
  }
  const alternateSource =
    !matchesSupplierTemplate(connection) &&
    Boolean(connection.config.preset || SUPPLIER_TEMPLATE_API_URLS[supplierKeyForConnection(connection)]);

  if (!alternateSource && connection.config.preset === "cyberafei-api") {
    const scan = await scanCyberAfeiConnection(id, {
      forcePricing: refresh,
      persist: refresh,
    });
    const headers = {
      "Cache-Control": "no-store",
      "X-Model-Scan-Status": scan.status,
      "X-Model-Scan-Checked-At": scan.checkedAt,
    };
    if (scan.status === "unauthorized")
      return deniedModelsResponse(scan, headers);
    if (scan.status === "unconfigured")
      return Response.json(
        { error: scan.error ?? "赛博阿飞分组尚未配置 Key" },
        { status: 409, headers },
      );
    if (scan.status === "failed") {
      const stale = savedConnectorModels(scan.connection ?? connection);
      if (stale.length > 0) return staleModelsResponse(stale, headers);
    }
    if (scan.status === "failed")
      return Response.json(
        { error: scan.error ?? "赛博阿飞模型扫描失败" },
        { status: 502, headers },
      );
    return Response.json(modelsFromAuthenticatedScan(scan, String(connection.config.defaultModel ?? "")), { headers });
  }
  if (!alternateSource && connection.config.preset === CHENTU_PRESET_ID) {
    const scan = await scanChentuConnection(id, {
      forcePricing: refresh,
      persist: refresh,
    });
    const headers = {
      "Cache-Control": "no-store",
      "X-Model-Scan-Status": scan.status,
      "X-Model-Scan-Checked-At": scan.checkedAt,
    };
    if (scan.status === "unauthorized")
      return deniedModelsResponse(scan, headers);
    if (scan.status === "unconfigured")
      return Response.json(
        { error: scan.error ?? "辰途分组尚未配置 Key" },
        { status: 409, headers },
      );
    if (scan.status === "failed") {
      const stale = savedConnectorModels(scan.connection ?? connection);
      if (stale.length > 0) return staleModelsResponse(stale, headers);
    }
    if (scan.status === "failed")
      return Response.json(
        { error: scan.error ?? "辰途模型扫描失败" },
        { status: 502, headers },
      );
    return Response.json(modelsFromAuthenticatedScan(scan, String(connection.config.defaultModel ?? "")), { headers });
  }
  if (!alternateSource && connection.config.preset === MIAOWU_PRESET_ID) {
    const scan = await scanMiaowuConnection(id, {
      forcePricing: refresh,
      persist: refresh,
    });
    const scanHeaders = {
      "Cache-Control": "no-store",
      "X-Model-Scan-Status": scan.status,
      "X-Model-Scan-Checked-At": scan.checkedAt,
      "X-Model-Scan-Complete": String(scan.complete !== false && ["live", "empty"].includes(scan.status)),
      ...(scan.complete === false ? {
        "X-Model-Scan-Error-Code": "incomplete_directory",
        "X-Miaowu-Media-Directory-Status": scan.mediaDirectory?.status ?? "failed",
        ...(scan.mediaDirectory?.httpStatus ? { "X-Model-Scan-Http-Status": String(scan.mediaDirectory.httpStatus) } : {}),
      } : {}),
    };
    if (scan.status === "unauthorized")
      return deniedModelsResponse(scan, scanHeaders);
    if (scan.status === "failed") {
      const stale = savedConnectorModels(scan.connection ?? connection);
      if (stale.length > 0) return staleModelsResponse(stale, scanHeaders);
      return Response.json(
        { error: scan.error ?? "喵呜模型扫描失败" },
        { status: 502, headers: scanHeaders },
      );
    }
    if (scan.status === "live" || scan.status === "empty") {
      connection = scan.connection ?? connection;
      const connector = connection.config.connector as
        { models?: ModelDescriptor[] } | undefined;
      return Response.json(connector?.models ?? [], { headers: scanHeaders });
    }
    // unconfigured：尚未保存 Key，继续展示价目目录里的模型信息。
  }
  if (
    !alternateSource &&
    connection.config.preset === FRIMODEL_PRESET_ID &&
    refresh
  ) {
    // 免费的 /models 扫描：把可用性字段持久化给设置界面；模型列表本身
    // 由下方 openai 适配器的实时列举返回。
    const scan = await scanFriModelConnection(id).catch(() => undefined);
    if (scan?.status === "unauthorized")
      return deniedModelsResponse(scan, { "X-Model-Scan-Checked-At": scan.checkedAt });
    connection = (await repository.getConnection(id)) ?? connection;
    if (scan?.status === "failed") {
      const stale = savedFriModelSnapshotModels(connection);
      if (stale.length > 0) return staleModelsResponse(stale);
    }
  }
  let mikotoScanHeaders: Record<string, string> = {};
  if (!alternateSource && connection.config.preset === "mikoto-pro") {
    const scan = await scanMikotoConnection(id, {
      force: refresh,
      persist: refresh,
    });
    mikotoScanHeaders = {
      "X-Model-Scan-Status": scan.status,
      "X-Model-Scan-Checked-At": scan.checkedAt,
    };
    if (scan.status === "unauthorized")
      return deniedModelsResponse(scan, mikotoScanHeaders);
    connection = scan.connection ?? connection;
    if (connection.provider === "rest" && (scan.status === "live" || scan.status === "empty")) {
      // The REST adapter lists its saved connector, which may still contain a
      // removed model. Use the key inventory before binding size/quality controls.
      const saved = new Map(savedConnectorModels(connection).map(model => [model.id, model]));
      const models = scanProviderModelCatalog({ data: scan.modelIds.map(id => ({ id })) }).models
        .map(model => saved.get(model.id) ?? model);
      return Response.json(models, { headers: { "Cache-Control": "no-store", ...mikotoScanHeaders } });
    }
    if (scan.status === "failed") {
      const stale = savedConnectorModels(connection);
      if (stale.length > 0)
        return staleModelsResponse(stale, mikotoScanHeaders);
    }
  }
  if (connection.config.customGroup === true || alternateSource) {
    try {
      const keyScan = await listCustomGroupModels(connection);
      // This bulk join also classifies a raw ID from its exact marketplace row
      // and proves membership. Keep the full receipt, skip hidden writebacks.
      const joined = await enrichTk1688ModelInventory(connection, keyScan.models,
        { force: refresh, refreshId: String(connection.config.modelScanRequestId ?? ""),
          keyCheckedAt: keyScan.checkedAt, keySourceUrl: keyScan.sourceUrl });
      const keyModels = new Map(keyScan.models.map(model => [model.id, model]));
      const scan = { ...keyScan, models: joined.map(model => inventoryNeedsEnrichment(connection, model)
        ? model : keyModels.get(model.id) ?? model) };
      // Publish only after pricing and protocol discovery. A failed or
      // superseded request must not leave a half-bound inventory on disk.
      pending.groups = scan.groups;
      return Response.json(
        scan.models,
        {
          headers: {
            "Cache-Control": "no-store",
            "X-Model-Scan-Status": scan.models.length > 0 ? "live" : "empty",
            "X-Model-Scan-Checked-At": scan.checkedAt,
            "X-Model-Scan-Source": "live",
          },
        },
      );
    } catch (error) {
      const failure = modelInventoryFailure(error);
      if (
        failure.code === "invalid_credentials" || failure.code === "permission_denied"
      ) {
        return Response.json(
          { error: failure.message },
          {
            status: failure.code === "invalid_credentials" ? 401 : 403,
            headers: {
              "X-Model-Scan-Status": "unauthorized",
              "Cache-Control": "no-store",
              ...modelInventoryFailureHeaders(failure),
            },
          },
        );
      }
      const stale = mergeManualProviderModels(
        connection,
        connection.config.modelScanStatus === "live" ||
          connection.config.modelScanStatus === "failed"
          ? savedConnectorModels(connection)
          : [],
      );
      if (stale.length > 0)
        return staleModelsResponse(stale, {
          "X-Model-Scan-Source": "saved",
          ...modelInventoryFailureHeaders(failure),
        });
      return Response.json({ error: failure.message }, { status: 502,
        headers: { "X-Model-Scan-Status": "failed", ...modelInventoryFailureHeaders(failure) } });
    }
  }
  if (refresh && connection.config.preset === CANGYUAN_IMAGE_PRESET_ID) {
    const scan = await listCustomGroupModels(connection);
    if (!scan.models.length)
      return Response.json([], { headers: { "X-Model-Scan-Status": "empty" } });
    connection = (await syncCangyuanConnection(id)) ?? connection;
    const configured = savedConnectorModels(connection, true);
    const byId = new Map(configured.map((m) => [m.id, m]));
    return Response.json(
      scan.models.map(
        (m) =>
          byId.get(m.id) ?? {
            ...m,
            metadata: {
              ...m.metadata,
              canvasRunnable: false,
              canvasUnavailableReason: "此模型已扫描到，但生成协议尚未验证",
            },
          },
      ),
      { headers: { "X-Model-Scan-Status": "live" } },
    );
  }
  // A normal model read is strictly read-only. Explicit refresh may reconcile
  // a preset catalog, but that operation is isolated to the requested
  // connection and never runs as a side effect of canvas initialization.
  if (refresh && connection.config.preset === "cangyuan-gpt-image-2")
    connection = (await syncCangyuanConnection(id)) ?? connection;

  if (isWeAiConnectionConfig(connection) && !refresh) {
    const savedModels = weAiCanvasModelDescriptorsFromSavedScan(
      connection.config,
    );
    const savedScan = readWeAiSavedModelScan(connection.config);
    if (savedModels && savedScan) {
      // A saved key scan is authoritative for availability, but its embedded
      // pricing can be stale. Refresh the supplier's model-plaza prices while
      // retaining the saved scan IDs so a price change reaches the canvas
      // without requiring another authenticated model scan.
      const livePricing = await liveWeAiPricingForGroup(
        connection.config.modelGroup,
        connection.config.baseUrl,
        `${connection.id}:${connection.config.modelScanRequestId ?? ""}`,
      ).catch(() => undefined);
      const pricedModels = livePricing
        ? mergeInventoryEnrichment(savedModels, applyWeAiLivePricing(savedModels.filter(model => inventoryNeedsEnrichment(connection, model)), livePricing))
        : savedModels;
      return Response.json(pricedModels, {
        headers: {
          "Cache-Control": "no-store",
          "X-Model-Scan-Status": savedScan.status,
          ...(savedScan.checkedAt
            ? { "X-Model-Scan-Checked-At": savedScan.checkedAt }
            : {}),
          "X-Model-Scan-Source": "saved",
          ...(livePricing
            ? {
                "X-WeAI-Pricing-Source": livePricing.source,
                "X-WeAI-Pricing-Checked-At": livePricing.checkedAt,
              }
            : {}),
        },
      });
    }
  }
  const adapter = adapterFor(getRunService(), connection.provider);
  if (!adapter || typeof adapter !== "object" || !("listModels" in adapter))
    return jsonError("供应商适配器不可用", 422);
  try {
    const pricingRequest = isWeAiConnectionConfig(connection)
      ? liveWeAiPricingForGroup(
          connection.config.modelGroup,
          connection.config.baseUrl,
          `${connection.id}:${connection.config.modelScanRequestId ?? ""}`,
        ).catch(() => undefined)
      : Promise.resolve(undefined);
    const [listedItems, livePricing] = await Promise.all([
      (
        adapter as { listModels: (id: string) => Promise<ModelDescriptor[]> }
      ).listModels(id) as Promise<ModelDescriptor[]>,
      pricingRequest,
    ]);
    const priced = isWeAiConnectionConfig(connection)
      ? mergeInventoryEnrichment(listedItems, applyWeAiLivePricing(listedItems.filter(model => inventoryNeedsEnrichment(connection, model)), livePricing))
      : listedItems;
    if (isWeAiConnectionConfig(connection) && refresh)
      await persistWeAiModelScan(connection, priced, livePricing);
    const items =
      connection.config.preset === "mikoto-pro"
        ? annotateScannedAvailability(priced, connection.config)
        : connection.config.preset === FRIMODEL_PRESET_ID
          ? annotateFriModelPrices(priced)
          : priced;
    return Response.json(items, {
      headers: {
        "Cache-Control": "no-store",
        ...mikotoScanHeaders,
        ...(isWeAiConnectionConfig(connection)
          ? {
              "X-Model-Scan-Status": items.length > 0 ? "live" : "empty",
              "X-Model-Scan-Source": "live",
              ...(livePricing
                ? {
                    "X-WeAI-Pricing-Source": livePricing.source,
                    "X-WeAI-Pricing-Checked-At": livePricing.checkedAt,
                  }
                : {}),
            }
          : {}),
      },
    });
  } catch (error) {
    const failure = modelInventoryFailure(error);
    const failureHeaders = modelInventoryFailureHeaders(failure);
    if (failure.code === "invalid_credentials" || failure.code === "permission_denied")
      return Response.json({ error: failure.message }, { status: failure.code === "invalid_credentials" ? 401 : 403,
        headers: { ...failureHeaders, "X-Model-Scan-Status": "unauthorized" } });
    const connectorSnapshot = savedConnectorModels(connection);
    const weAiSnapshot = isWeAiConnectionConfig(connection)
      ? (weAiCanvasModelDescriptorsFromSavedScan(connection.config) ?? [])
      : [];
    const stale =
      connectorSnapshot.length > 0 &&
      connection.config.modelScanStatus === "live"
        ? connectorSnapshot
        : weAiSnapshot.length > 0
          ? weAiSnapshot
          : connection.config.preset === FRIMODEL_PRESET_ID
            ? savedFriModelSnapshotModels(connection)
            : [];
    if (stale.length > 0)
      return staleModelsResponse(stale, {
        ...mikotoScanHeaders,
        ...failureHeaders,
        ...(connection.config.preset === FRIMODEL_PRESET_ID
          ? { "X-Model-Scan-Source": "snapshot" }
          : isWeAiConnectionConfig(connection)
            ? { "X-Model-Scan-Source": "saved" }
            : {}),
      });
    const manual = manualProviderModelDescriptors(connection);
    if (manual.length)
      return staleModelsResponse(manual, { "X-Model-Scan-Source": "manual", ...failureHeaders });
    return Response.json({ error: failure.message }, { status: 502, headers: { ...failureHeaders, "X-Model-Scan-Status": "failed" } });
  }
}

/** Price appended manual models and failure snapshots without another upstream read. */
async function offlineInventoryPrices(
  connection: NonNullable<Awaited<ReturnType<typeof repository.getConnection>>>,
  models: ModelDescriptor[],
): Promise<ModelDescriptor[]> {
  const priced = await enrichInventoryModels(connection, models, active => enrichSupplierModelPrices(connection, active, false, false));
  const current = await repository.getConnection(connection.id);
  if (!current || JSON.stringify(current) !== JSON.stringify(connection))
    throw new SupplierConflictError("读取价格期间连接已改变，旧结果已丢弃，请重新读取");
  await assertCurrentSupplierConnection(current);
  return finalImageRestrictions(connection, priced);
}

/** Assistant/plan projection: saved facts only, with no migrations or write-back. */
async function readOnlySavedModelResponse(
  original: NonNullable<Awaited<ReturnType<typeof repository.getConnection>>>,
): Promise<Response> {
  try {
    if (original.config.supplierArchived === true)
      return jsonError("此连接已归档，请重新选择当前供应商连接", 409);
    const supplierId = typeof original.config.supplierId === "string" ? original.config.supplierId : undefined;
    // getSupplierRecord also migrates legacy suppliers. Read the raw saved record instead.
    const supplier = supplierId ? await repository.getSupplier(supplierId) : null;
    if (supplier?.state?.visibility === "deleted" || original.config.supplierSourceId &&
        (!supplier?.state || supplier.state.sourceId !== original.config.supplierSourceId))
      return jsonError("连接属于旧地址，请在设置中选择当前供应商连接", 409);
    if (supplier && (supplier.state && original.config.supplierSourceId !== supplier.state.sourceId ||
        normalizeSupplierSiteBase(String(original.config.baseUrl ?? "")) !== normalizeSupplierSiteBase(supplier.apiUrl || supplier.siteUrl)))
      return jsonError("连接属于旧地址，请在设置中选择当前供应商连接", 409);
    const hasSavedCatalog = Array.isArray(original.config.modelCatalogModels) &&
      (original.provider === "cli" || Boolean(original.config.modelScanStatus) && original.config.modelScanStatus !== "unscanned");
    if (!hasSavedCatalog)
      return withModelInventoryMetadata(Response.json([], { headers: {
        "Cache-Control": "no-store", "X-Model-Scan-Status": "unscanned", "X-Model-Cache-Status": "unread",
      } }), original.config, "saved");
    if (original.config.modelScanStatus === "unauthorized")
      return withModelInventoryMetadata(deniedModelsResponse({ httpStatus: original.config.modelScanHttpStatus,
        errorCode: original.config.modelScanErrorCode, upstreamErrorCode: original.config.modelScanUpstreamErrorCode },
      { "X-Model-Cache-Status": "saved" }), original.config, "saved");
    const snapshot = original.config.modelScanStatus === "empty" ? []
      : structuredClone(savedInventoryProjection(original));
    // Protocol repairs are useful to the editor, but stay confined to this projection.
    const projected = reconcileCangyuanNativeGroupConnection(structuredClone(original));
    const priced = await enrichInventoryModels(projected, snapshot, active => enrichSupplierModelPrices(projected, active, false, false, { savedSupplier: supplier }));
    const bound = bindInventoryProtocols(projected, priced);
    const models = finalImageRestrictions(projected, await enrichInventoryModels(projected, mergeInventoryForDisplay(projected, bound.models),
      active => enrichSupplierModelPrices(projected, active, false, false, { savedSupplier: supplier })));
    if (!isDeepStrictEqual(await repository.getConnection(original.id), original) ||
        supplierId && !isDeepStrictEqual(await repository.getSupplier(supplierId), supplier))
      return jsonError("读取期间连接已改变，请重新读取缓存", 409);
    return withModelInventoryMetadata(Response.json(models, { headers: {
      "Cache-Control": "no-store", "X-Model-Scan-Status": modelInventoryScanStatus(original.config),
      "X-Model-Cache-Status": "saved",
      ...(original.config.preset === MIAOWU_PRESET_ID ? { "X-Model-Scan-Complete": String(original.config.modelScanComplete !== false) } : {}),
    } }), original.config, "saved");
  } catch {
    return jsonError("无法读取已保存的模型目录，请先在设置中刷新", 500);
  }
}

function matchesRequestedInventoryIdentity(request: Request,
  connection: NonNullable<Awaited<ReturnType<typeof repository.getConnection>>>): boolean {
  const requested = request.headers.get(MODEL_INVENTORY_IDENTITY_HEADER);
  if (requested === null) return true;
  const current = modelInventoryIdentity({ id: connection.id, provider: connection.provider, config: connection.config,
    apiKeySet: Boolean(connection.encryptedSecret), ...(connection.encryptedSecret
      ? { credentialEpoch: createHash("sha256").update(connection.encryptedSecret).digest("hex") } : {}) });
  return requested === encodeURIComponent(current);
}

/** One request identity across every adapter prevents delayed results from restoring old state. */
async function readModelResponse(
  request: Request,
  context: { params: Promise<{ id: string }>; supplierRefreshId?: string; jiasuApiExampleContext?: JiasuSupplierExampleContext; clearCatalogMarker?: boolean },
): Promise<Response> {
  const parsedId = parseRouteIdentifier((await context.params).id, "连接 ID");
  if (!parsedId.success) return parsedId.response;
  const id = parsedId.data;
  const storedConnection = await repository.getConnection(id);
  if (!storedConnection) return jsonError("供应商连接已删除，请重新选择连接", 404);
  let original = storedConnection;
  // Another window can replace a Key before this page observes the new
  // connection. Reject its old scope before any scan, repair or write.
  if (!matchesRequestedInventoryIdentity(request, original))
    return jsonError("连接已改变，请重新读取连接后再选择型号", 409);
  if (original.config.usage === "agent") return Response.json([], { headers: { "Cache-Control": "no-store" } });
  const query = new URL(request.url).searchParams;
  // Validate the original snapshot before the tolerant current-facts reader,
  // native repair or any write. Corruption must not become a successful empty scan.
  if ((query.get("readonly") === "1" || query.get("cached") === "1") && hasMalformedSavedInventory(original.config))
    return jsonError("无法读取已保存的模型目录，请先在设置中刷新", 500);
  // This explicit consumer flag precedes native repairs and supplier migrations.
  // Canvas reads opt into saved-only projection; explicit refreshes use the
  // guarded scan path below.
  if (new URL(request.url).searchParams.get("readonly") === "1")
    return readOnlySavedModelResponse(original);
  const nativeGroup = reconcileCangyuanNativeGroupConnection(original);
  if (nativeGroup !== original) {
    await assertCurrentSupplierConnection(original);
    original = await repository.saveConnection(nativeGroup, { expected: original });
  }
  if (original.provider === "cli") {
    // Opening a canvas (including ?refresh=1 from legacy clients) must never
    // execute a local program. Only the explicit CLI POST action probes it.
    return Response.json(currentInventoryModels(original), {
      headers: {
        "Cache-Control": "no-store",
        "X-Model-Scan-Source": "cli-saved",
        "X-Model-Scan-Status": String(original.config.modelScanStatus ?? "unscanned"),
      },
    });
  }
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const cachedOnly = new URL(request.url).searchParams.get("cached") === "1";
  try {
    await assertCurrentSupplierConnection(original);
    // Settings hydration must never turn a save/open into an upstream scan,
    // including pricing reads and legacy preset inventory fallbacks.
    if (cachedOnly) {
      if (original.config.modelScanStatus === "unauthorized")
        return withModelInventoryMetadata(deniedModelsResponse({ httpStatus: original.config.modelScanHttpStatus,
          errorCode: original.config.modelScanErrorCode, upstreamErrorCode: original.config.modelScanUpstreamErrorCode }), original.config, "saved");
      const snapshot = original.config.modelScanStatus !== "empty" && Array.isArray(original.config.modelCatalogModels)
        ? savedInventoryProjection(original) : [];
      const bound = bindInventoryProtocols(original, await enrichInventoryModels(original, snapshot,
        active => enrichSupplierModelPrices(original, active, false, false)));
      const models = await offlineInventoryPrices(original, mergeInventoryForDisplay(original, bound.models));
      return withModelInventoryMetadata(Response.json(models, {
        headers: {
          "X-Model-Scan-Status": modelInventoryScanStatus(original.config),
          ...(original.config.preset === MIAOWU_PRESET_ID ? { "X-Model-Scan-Complete": String(original.config.modelScanComplete !== false) } : {}),
          "Cache-Control": "no-store",
        },
      }), original.config, "saved");
    }
    if (
      !refresh &&
      original.config.supplierSourceId &&
      (!original.config.modelScanStatus ||
        original.config.modelScanStatus === "unscanned") &&
      original.encryptedSecret
    ) {
      const url = new URL(request.url);
      url.searchParams.set("refresh", "1");
      return readProviderModelInventory(new Request(url, { headers: request.headers }), context);
    }

    if (refresh)
      original = await repository.saveConnection(
        {
          ...original,
          config: { ...original.config, modelScanRequestId: randomUUID(),
            modelScanLastSuccessAt: modelInventoryLastSuccessAt(original.config) ?? null },
        },
        { expected: original },
      );
    const requestId = original.config.modelScanRequestId;
    if (!refresh && original.config.modelScanStatus === "unauthorized")
      return withModelInventoryMetadata(deniedModelsResponse({ httpStatus: original.config.modelScanHttpStatus,
        errorCode: original.config.modelScanErrorCode, upstreamErrorCode: original.config.modelScanUpstreamErrorCode }), original.config, "saved");
    if (!refresh && original.config.modelScanStatus === "empty")
      return withModelInventoryMetadata(Response.json([], {
        headers: {
          "X-Model-Scan-Status": modelInventoryScanStatus(original.config),
          ...(original.config.preset === MIAOWU_PRESET_ID ? { "X-Model-Scan-Complete": String(original.config.modelScanComplete !== false) } : {}),
          "Cache-Control": "no-store",
        },
      }), original.config, "saved");
    if (
      !refresh &&
      Array.isArray(original.config.modelCatalogModels) &&
      ["live", "failed"].includes(String(original.config.modelScanStatus))
    ) {
      // Cached inventories still contain the old protocol decisions after a
      // software update. Rebind those exact IDs without a new upstream scan.
      const cached = currentInventoryModels(original);
      const currentPrices = await enrichInventoryModels(original, cached,
        active => refreshSavedCangyuanPrices(original, active, { offline: true }));
      const bound = bindInventoryProtocols(original, await enrichInventoryModels(original, currentPrices,
        active => enrichSupplierModelPrices(original, active, false, false)));
      const modelsForStorage = keepHiddenInventoryRows(original, bound.models);
      const reboundConfig = {
        ...original.config,
        modelCatalogModels: persistedInventoryModels(original, modelsForStorage) as unknown as typeof original.config.modelCatalogModels,
        ...modelScopeCurrentFields(original, modelsForStorage, configuredStrings(original.config.scannedModelIds)),
        ...(bound.connector ? { connector: bound.connector as unknown as typeof original.config.connector,
          modelProtocolTemplate: bound.templateConnector as unknown as typeof original.config.connector } : {}),
      };
      // A transport-only repair must reach the saved connection used by runs,
      // even when the displayed model descriptors are already current.
      // JSON persistence drops undefined keys; property order is not a catalog
      // change. Source and application preset projection may rebuild key order.
      if (!isDeepStrictEqual(JSON.parse(JSON.stringify(reboundConfig)), JSON.parse(JSON.stringify(original.config)))) {
        original = await repository.saveConnection({ ...original, config: reboundConfig }, { expected: original });
      }
      const models = await offlineInventoryPrices(original, mergeInventoryForDisplay(original, bound.models));
      return withModelInventoryMetadata(Response.json(
        models,
        {
          headers: {
            "X-Model-Scan-Status":
              original.config.modelScanStatus === "failed" ? "stale" : "live",
            ...(original.config.preset === MIAOWU_PRESET_ID ? { "X-Model-Scan-Complete": String(original.config.modelScanComplete !== false) } : {}),
            "Cache-Control": "no-store",
          },
        },
      ), original.config, "saved");
    }
    const pending: { groups?: CustomGroupModelScan["groups"] } = {};
    const response = await readModels(request, context, pending);
    let latest = await repository.getConnection(id);
    if (
      !latest ||
      latest.config.modelScanRequestId !== requestId ||
      latest.encryptedSecret !== original.encryptedSecret
    )
      throw new SupplierConflictError(
        "扫描期间连接已改变，旧结果已丢弃，请重新读取",
      );
    await assertCurrentSupplierConnection(latest);
    if (refresh) {
      const payload: unknown = response.ok
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : null;
      let config = { ...latest.config };
      // Miaowu has two independently authenticated inventories. A partial
      // media read still supplies this attempt's successful generic models;
      // update that snapshot so a later cached GET cannot resurrect denied
      // Dream-only IDs. Only a complete union establishes a new success time.
      const partialMiaowu = latest.config.preset === MIAOWU_PRESET_ID && matchesSupplierTemplate(latest) &&
        response.ok && Array.isArray(payload) && response.headers.get("X-Model-Scan-Complete") === "false" &&
        ["live", "empty"].includes(response.headers.get("X-Model-Scan-Status") ?? "");
      if (partialMiaowu) {
        if ((payload as ModelDescriptor[]).some(model => !model || typeof model.id !== "string" || !model.id.trim() || !Array.isArray(model.operations)))
          throw new ModelInventoryReadError("invalid_response", 200);
        const rawModels = payload as ModelDescriptor[];
        const currentMemberIds = rawModels.map(model => model.id);
        const partialConnection = { ...latest, config: { ...latest.config,
          scannedModelIds: currentMemberIds, modelScanStatus: currentMemberIds.length ? "live" : "empty",
          modelScopeCurrentModels: modelScopeCurrentModels(original, rawModels, currentMemberIds) as unknown as typeof latest.config.modelCatalogModels } };
        const bound = bindInventoryProtocols(partialConnection, rawModels, original);
        const models = keepHiddenInventoryRows(original, currentScopeModels(latest, bound.models.map(model =>
          inventoryNeedsEnrichment(partialConnection, model) ? withHighestModelQualityDefault(model) : model)));
        const currentIdentity = connectionModelScopeIdentity(latest, "");
        const failure = modelInventoryFailure(undefined, response);
        config = {
          ...config,
          ...(bound.connector ? {
            connector: { ...bound.connector, models: models.filter(model => model.operations.length && model.metadata?.canvasRunnable !== false &&
              catalogModelInScope(model, { ...currentIdentity, modelId: model.id }, { audioVisible: false })) } as unknown as typeof config.connector,
            modelProtocolTemplate: bound.templateConnector as unknown as typeof config.connector,
          } : {}),
          modelScanStatus: currentMemberIds.length ? "live" : "empty",
          modelScanAttemptStatus: "failed",
          modelScanLastSuccessAt: modelInventoryLastSuccessAt(original.config) ?? null,
          ...modelInventoryFailureConfig(failure),
          modelCatalogModels: persistedInventoryModels(original, models) as unknown as typeof config.modelCatalogModels,
          ...modelScopeCurrentFields(original, models, currentMemberIds),
          scannedModelIds: currentMemberIds,
          modelCatalogSource: "live",
          ...inventoryChanges(original.config, models, false),
        };
        latest = await repository.saveConnection({ ...latest, config }, { expected: latest });
        return withModelInventoryMetadata(Response.json(mergeInventoryForDisplay(latest, models, true), {
          headers: response.headers,
        }), config, "live");
      }
      if (isCompleteModelInventoryResponse(response, payload)) {
        if ((payload as ModelDescriptor[]).some(model => !model || typeof model.id !== "string" || !model.id.trim() || !Array.isArray(model.operations)))
          throw new ModelInventoryReadError("invalid_response", 200);
        const unavailable = (m: ModelDescriptor) =>
          m.metadata?.canvasRunnable === false &&
          String(m.metadata?.canvasUnavailableReason ?? "").includes("未返回");
        const visible = (payload as ModelDescriptor[]).filter(
          (m) => !unavailable(m),
        );
        // Bind first so exact-ID historical metadata retains catalog ownership.
        // Fresh enrichment can then replace/remove those owned fields without
        // the compatibility binder bringing them back afterward.
        // A complete authenticated read is the current inventory. Do not let
        // the previous cache deny new exact IDs while their contracts are bound.
        const liveDirectoryConnection = { ...latest, config: { ...latest.config,
          ...(pending.groups ? { modelScanGroups: inventoryGroups(pending.groups),
            modelScanComplete: true, modelCatalogSource: "live" } : {}),
          scannedModelIds: visible.map(model => model.id), modelScanStatus: visible.length ? "live" : "empty",
          modelScopeCurrentModels: modelScopeCurrentModels(original, visible, visible.map(model => model.id)) as unknown as typeof latest.config.modelCatalogModels } };
        const bound = bindInventoryProtocols(liveDirectoryConnection, visible, original);
        const owner = typeof latest.config.supplierId === "string" ? await getSupplierRecord(latest.config.supplierId) : null;
        const siteScope = (supplier: typeof owner) => supplier ? JSON.stringify([
          supplier.state?.sourceId, supplier.siteUrl, supplier.kind,
          supplierSiteLoginCacheIdentity(supplier.state?.siteLogin),
        ]) : null;
        const ownerSiteScope = siteScope(owner);
        const refreshId = context.supplierRefreshId ?? String(requestId);
        // A declared manual media contract only applies to an exact current
        // member. Use it before filtering a raw, otherwise opaque descriptor.
        const manual = Array.isArray(latest.config.manualModels)
          ? mergeManualProviderModels(liveDirectoryConnection, bound.models, true) : [];
        const manualById = new Map(manual.filter(model => model.metadata?.source === "manual").map(model => [model.id, model]));
        const active = bound.models.map(model => inventoryNeedsEnrichment(liveDirectoryConnection, model)
          ? model : manualById.get(model.id) ?? model).filter(model => inventoryNeedsEnrichment(liveDirectoryConnection, model));
        const supplierPricedModels = active.length ? await enrichSupplierModelPrices(liveDirectoryConnection, active, true, true, {
          refreshId, jiasuApiExampleContext: context.jiasuApiExampleContext,
        }) : [];
        const pricedModels = supplierPricedModels.length && latest.config.modelGroup === "VIDEO-Seedance官转"
          ? await refreshSavedCangyuanPrices(latest, supplierPricedModels, { force: true }) : supplierPricedModels;
        const discoveryConnection = owner ? { ...liveDirectoryConnection, config: { ...liveDirectoryConnection.config, supplierWebsiteUrl: owner.siteUrl } } : liveDirectoryConnection;
        const discovered = pricedModels.length ? await discoverSupplierModelInterfaces(discoveryConnection, pricedModels, original, undefined, {
          force: true, refreshId,
        }) : { models: [], bindings: {} };
        // Documentation GETs may overlap a Key/source edit or another scan.
        const afterDiscovery = await repository.getConnection(id);
        if (!afterDiscovery || afterDiscovery.updatedAt !== latest.updatedAt || afterDiscovery.config.modelScanRequestId !== requestId
          || afterDiscovery.encryptedSecret !== original.encryptedSecret) throw new SupplierConflictError("接口识别期间连接已改变，旧结果已丢弃");
        if (owner && siteScope(await getSupplierRecord(owner.id)) !== ownerSiteScope)
          throw new SupplierConflictError("刷新期间站点认证已改变，旧价格和接口结果已丢弃，请重新刷新");
        await assertCurrentSupplierConnection(afterDiscovery);
        const models = keepHiddenInventoryRows(original, currentScopeModels(liveDirectoryConnection,
          mergeInventoryEnrichment(bound.models, discovered.models.map(withHighestModelQualityDefault))));
        const currentMemberIds = visible.map(model => model.id);
        // A refresh preserves the exact saved default, even when blank or absent.
        // Availability is validated when submitting, not by changing the choice.
        const checkedAt = new Date().toISOString();
        // Block an empty Key immediately, but don't count a mass withdrawal
        // until a second complete read confirms it for this same connection.
        const pendingEmpty = currentMemberIds.length === 0 && (
          currentInventoryModels(original).some(model => catalogModelInScope(model, connectionModelScopeIdentity(original, model.id), { audioVisible: true })) ||
          Array.isArray(original.config.scannedModelIds) && original.config.scannedModelIds.length > 0 ||
          Array.isArray(original.config.modelScanPendingBaseline) && original.config.modelScanAttemptStatus !== "empty"
        );
        config = {
          ...(context.clearCatalogMarker && !pendingEmpty ? clearCatalogManualMarker(config) : config),
          autoModelInterfaces: discovered.bindings as unknown as typeof config.autoModelInterfaces,
          ...(bound.connector
            ? {
                connector: { ...bound.connector, models: models.filter(model => model.operations.length && model.metadata?.canvasRunnable !== false &&
                  catalogModelInScope(model, connectionModelScopeIdentity(liveDirectoryConnection, model.id), { audioVisible: false })) } as unknown as typeof config.connector,
                modelProtocolTemplate: bound.templateConnector as unknown as typeof config.connector,
              }
            : {}),
          modelScanStatus: currentMemberIds.length ? "live" : "empty",
          modelScanAttemptStatus: currentMemberIds.length ? "live" : "empty",
          modelScanCheckedAt: checkedAt,
          modelScanLastSuccessAt: pendingEmpty ? modelInventoryLastSuccessAt(original.config) ?? null : checkedAt,
          modelScanComplete: !pendingEmpty,
          modelScanError: null,
          modelScanErrorCode: null,
          modelScanUpstreamErrorCode: null,
          modelScanHttpStatus: null,
          modelCatalogModels:
            persistedInventoryModels(original, models) as unknown as typeof config.modelCatalogModels,
          ...modelScopeCurrentFields(original, models, currentMemberIds),
          scannedModelIds: currentMemberIds,
          ...(pending.groups ? { modelScanGroups: inventoryGroups(pending.groups) } : {}),
          modelCatalogSource: "live",
          ...inventoryChanges(original.config, models, !pendingEmpty),
        };
        latest = await repository.saveConnection(
          { ...latest, config },
          { expected: latest },
        );
        return withModelInventoryMetadata(Response.json(mergeInventoryForDisplay(latest, models, true), {
          headers: {
            "Cache-Control": "no-store",
            "X-Model-Scan-Status": currentMemberIds.length ? "live" : "empty",
            "X-Model-Scan-Complete": String(!pendingEmpty),
          },
        }), config, "live");
      }
      const failure = modelInventoryFailure(undefined, response);
      const unauthorized = failure.code === "invalid_credentials" || failure.code === "permission_denied";
      config.modelScanStatus =
        unauthorized
          ? "unauthorized"
          : failure.code === "insufficient_balance" ? "failed"
          : ["unauthorized", "empty"].includes(
                String(original.config.modelScanStatus),
              )
            ? original.config.modelScanStatus
            : config.modelScanStatus === "unauthorized"
              ? "unauthorized"
              : "failed";
      config.modelScanCheckedAt = new Date().toISOString();
      config.modelScanAttemptStatus = unauthorized
        ? "unauthorized" : "failed";
      config.modelCatalogSource = "saved";
      // Some legacy adapters update their own scan state; retain only the
      // success known before this failed attempt, never their attempt timestamp.
      config.modelScanLastSuccessAt = modelInventoryLastSuccessAt(original.config) ?? null;
      Object.assign(config, modelInventoryFailureConfig(failure));
      latest = await repository.saveConnection(
        { ...latest, config },
        { expected: latest },
      );
      if (config.modelScanAttemptStatus === "unauthorized")
        return withModelInventoryMetadata(Response.json({ error: failure.message }, { status: failure.code === "invalid_credentials" ? 401 : 403,
          headers: { "X-Model-Scan-Status": "unauthorized", "X-Model-Scan-Complete": "false", ...modelInventoryFailureHeaders(failure) } }), config, "saved");
    }
    if (response.ok) {
      const payload: unknown = await response.clone().json().catch(() => null);
      if (Array.isArray(payload)) {
        const stale = ["stale", "failed"].includes(response.headers.get("X-Model-Scan-Status") ?? "");
        const enriched = stale
          ? await offlineInventoryPrices(latest, payload as ModelDescriptor[])
          : await enrichInventoryModels(latest, payload as ModelDescriptor[], active => enrichSupplierModelPrices(latest, active));
        const models = finalImageRestrictions(latest, mergeInventoryForDisplay(latest, enriched, true));
        return withModelInventoryMetadata(Response.json(models, { headers: response.headers }), latest.config);
      }
    }
    return withModelInventoryMetadata(response, latest.config);
  } catch (error) {
    if (
      error instanceof SupplierConflictError ||
      error instanceof SupplierServiceError
    )
      return jsonError(
        error.message,
        error instanceof SupplierServiceError ? error.status : 409,
      );
    // A malformed legacy snapshot must not turn a cache-only GET into a write
    // that changes attempt time or makes a previously confirmed model fail.
    if (cachedOnly) return jsonError("无法读取已保存的模型目录，请重新测试连接", 500);
    try {
      const latest = await repository.getConnection(id);
      if (
        !latest ||
        latest.config.modelScanRequestId !==
          original.config.modelScanRequestId ||
        latest.encryptedSecret !== original.encryptedSecret
      )
        return jsonError("扫描期间连接已改变，旧结果已丢弃", 409);
      await assertCurrentSupplierConnection(latest);
      const failure = modelInventoryFailure(error);
      const denied = failure.code === "invalid_credentials" || failure.code === "permission_denied";
      const previousDenial = ["unauthorized", "empty"].includes(
        String(original.config.modelScanStatus),
      );
      const status = denied
        ? "unauthorized"
        : previousDenial
          ? original.config.modelScanStatus
          : "failed";
      const saved = await repository.saveConnection(
        {
          ...latest,
          config: {
            ...latest.config,
            modelScanStatus: status,
            modelCatalogSource: "saved",
            modelScanAttemptStatus: denied ? "unauthorized" : "failed",
            modelScanCheckedAt: new Date().toISOString(),
            modelScanLastSuccessAt: modelInventoryLastSuccessAt(original.config) ?? null,
            ...modelInventoryFailureConfig(failure),
          },
        },
        { expected: latest },
      );
      if (status === "unauthorized")
        return withModelInventoryMetadata(Response.json({ error: denied ? failure.message : "当前 Key 鉴权失败，请重新配置或测试" }, {
          status: denied && failure.code === "permission_denied" ? 403 : 401,
          headers: { "X-Model-Scan-Status": "unauthorized", "X-Model-Scan-Complete": "false", ...modelInventoryFailureHeaders(failure) },
        }), saved.config, "saved");
      if (status === "empty") return withModelInventoryMetadata(staleModelsResponse([]), saved.config, "saved");
      if (Array.isArray(saved.config.modelCatalogModels))
        return withModelInventoryMetadata(staleModelsResponse(
          await offlineInventoryPrices(saved, mergeInventoryForDisplay(
            saved,
            currentInventoryModels(saved),
            true,
          )),
        ), saved.config, "saved");
    } catch (failure) {
      if (
        failure instanceof SupplierConflictError ||
        failure instanceof SupplierServiceError
      )
        return jsonError(
          failure.message,
          failure instanceof SupplierServiceError ? failure.status : 409,
        );
    }
    return jsonError("模型刷新失败，请稍后重试", 502);
  }
}

/** Read-only enrichment: resolving capabilities never creates or submits paid tests. */
export async function readProviderModelInventory(request: Request, context: { params: Promise<{ id: string }>; supplierRefreshId?: string; jiasuApiExampleContext?: JiasuSupplierExampleContext; clearCatalogMarker?: boolean }): Promise<Response> {
  const response = await readModelResponse(request, { ...context,
    clearCatalogMarker: context.clearCatalogMarker ?? new URL(request.url).searchParams.get("refresh") === "1" });
  if (!response.ok) return response;
  const payload: unknown = await response.clone().json().catch(() => null);
  if (!Array.isArray(payload)) return response;
  const { enrichVerifiedSupplierModels } = await import("./supplier-verification");
  const models = await enrichVerifiedSupplierModels((await context.params).id, payload as ModelDescriptor[]);
  const connection = await repository.getConnection((await context.params).id);
  if (request.headers.has(MODEL_INVENTORY_IDENTITY_HEADER) && (!connection || !matchesRequestedInventoryIdentity(request, connection)))
    return jsonError("连接已改变，请重新读取连接后再选择型号", 409);
  // Filter only the final response. All scan, binder, historical storage and raw
  // membership paths above retain unknown evidence, including hidden rows.
  const displayModels = (connection ? finalImageRestrictions(connection, models) : models)
    .filter(model => catalogModelVisible(model, connection ? connectionModelScopeIdentity(connection, model.id) : undefined,
      { audioVisible: false })).map(applyUserImageSizePresets);
  const headers = new Headers(response.headers);
  headers.set("X-Model-Inventory-Visible-Count", String(displayModels.length));
  return Response.json(displayModels, { headers });
}
