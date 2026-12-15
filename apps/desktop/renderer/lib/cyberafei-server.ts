import {
  readBoundedModelJson,
  readModelDenialEvidence,
  scanAlternateSupplier,
} from "./supplier-scan-utils";
import { matchesSupplierTemplate } from "./supplier-template-source";
import {
  getRepository,
  type JsonObject,
  type ProviderConnectionRecord,
} from "@super-canvas/db";
import {
  decryptSecret,
  providerFetch,
  type ModelDescriptor,
} from "@super-canvas/providers";
import { requireServerMasterKey } from "./master-key";
import { clearEmptyScanConfirmation } from "./model-scan-confirmation";
import {
  CYBERAFEI_BASE_URL,
  CYBERAFEI_CATALOG_SOURCE,
  CYBERAFEI_PRESET_ID,
  CYBERAFEI_SUPPLIER_KEY,
  cyberAfeiConnectorForGroup,
  cyberAfeiCatalogFromPricing,
  loadCyberAfeiCatalog,
  resolveCyberAfeiScannedGroup,
  type CyberAfeiMarketplaceGroup,
  type CyberAfeiCatalogSnapshot,
} from "./cyberafei-catalog";

export type CyberAfeiModelScanStatus =
  "live" | "empty" | "unauthorized" | "unconfigured" | "failed";

export interface CyberAfeiKeyScan {
  status: CyberAfeiModelScanStatus;
  checkedAt: string;
  modelIds: string[];
  error?: string;
  /** Actual directory response status, kept separate from the scan classification. */
  httpStatus?: number;
  upstreamErrorCode?: string;
}

/** Public protocol declarations belong to the supplier/source/group, not a Key.
 * A failed price read must not erase them. Current authenticated Key IDs still
 * decide visibility below; retained quotes remain historical and unestimated. */
async function sameSourceSavedCatalog(
  connection: ProviderConnectionRecord,
  group: string,
  current: CyberAfeiCatalogSnapshot,
): Promise<CyberAfeiCatalogSnapshot> {
  if (current.source !== "unavailable" || typeof connection.config.supplierId !== "string" ||
      typeof connection.config.supplierSourceId !== "string" ||
      connection.config.accountKeyGroup !== undefined && connection.config.accountKeyGroup !== group) return current;
  const supplier = await getRepository().getSupplier(connection.config.supplierId);
  if (!supplier || supplier.state?.sourceId !== connection.config.supplierSourceId) return current;
  try {
    if (new URL(supplier.siteUrl).origin !== CYBERAFEI_BASE_URL || new URL(supplier.apiUrl).origin !== CYBERAFEI_BASE_URL) return current;
  } catch { return current; }
  // Account prose may be retained while independent public model rows are
  // fresh. Inspect each model's fact status, not the group's prose status.
  const saved = supplier.catalog?.groups.find(row => row.id === group && row.source === "catalog" && row.status !== "missing");
  if (!saved) return current;
  const publicModels = saved.models.filter(row => row.metadata?.supplierCatalogModelStale !== true &&
    !["manual", "paid-test"].includes(String(row.metadata?.source)) && row.metadata?.protocolEvidence !== "paid-test");
  if (!publicModels.length) return current;
  const evidence = new Map(publicModels.map(row => [row.id, row]));
  const retained = cyberAfeiCatalogFromPricing({ data: publicModels.map(row => ({
    model_name: row.id, enable_groups: [group], supported_endpoint_types: row.metadata?.endpointTypes,
    ...(typeof row.metadata?.description === "string" ? { description: row.metadata.description } : {}),
    tags: row.metadata?.outputKindsSource !== "inferred" && row.outputKinds?.includes("video") ? ["视频生成"]
      : row.metadata?.outputKindsSource !== "inferred" && row.outputKinds?.includes("image") ? ["图片生成"] : [],
  })) });
  const checkedAt = supplier.scannedAt ?? supplier.scanLastSuccessAt ?? "";
  for (const model of retained.groups[group] ?? []) {
    const previous = evidence.get(model.id), label = previous?.priceLabel;
    model.pricing = undefined;
    model.metadata = { ...model.metadata, priceStatus: "partial", priceSource: "supplier-catalog",
      ...(label ? { priceLabel: `${label.replace(/（上次价格）$/u, "")}（上次价格）` } : {}),
      priceCheckedAt: checkedAt, priceLastAttemptAt: current.checkedAt,
      retainedProtocolSource: CYBERAFEI_CATALOG_SOURCE, retainedProtocolCheckedAt: checkedAt };
  }
  for (const row of retained.marketplaceGroups.find(row => row.id === group)?.models ?? []) {
    const label = evidence.get(row.id)?.priceLabel;
    if (label) row.priceLabel = `${label.replace(/（上次价格）$/u, "")}（上次价格）`;
  }
  return { ...retained, checkedAt, source: "stale" };
}

export interface CyberAfeiConnectionScan extends CyberAfeiKeyScan {
  connection: ProviderConnectionRecord | null;
  marketplaceGroup: CyberAfeiMarketplaceGroup | null;
  canvasModels: ModelDescriptor[];
  canvasDisplayModels: ModelDescriptor[];
  catalogSource: "live" | "unavailable" | "stale" | "fallback";
}

interface OpenAIModelsPayload {
  data?: unknown;
}

function scanFailure(
  status: Exclude<CyberAfeiModelScanStatus, "live" | "empty">,
  error: string,
  evidence?: { httpStatus: number; upstreamErrorCode?: string },
): CyberAfeiKeyScan {
  return {
    status,
    checkedAt: new Date().toISOString(),
    modelIds: [],
    error,
    ...evidence,
  };
}

/**
 * Reads the models granted to one exact key. This result is never shared
 * across connections or keys and never falls back to an older inventory.
 */
export async function scanCyberAfeiKeyModels(
  apiKey: string,
  options?: { fetch?: typeof fetch; baseUrl?: string },
): Promise<CyberAfeiKeyScan> {
  const checkedAt = new Date().toISOString();
  const fetchImpl = options?.fetch ?? providerFetch;
  try {
    const response = await fetchImpl(
      `${(options?.baseUrl ?? CYBERAFEI_BASE_URL).replace(/\/+$/u, "").replace(/\/v1$/u, "")}/v1/models`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (response.status === 401 || response.status === 403)
      return scanFailure(
        "unauthorized",
        "赛博阿飞拒绝了当前分组 Key，或该 Key 没有模型读取权限",
        await readModelDenialEvidence(response),
      );
    if (!response.ok)
      return scanFailure(
        "failed",
        `赛博阿飞模型扫描失败（HTTP ${response.status}）`,
      );
    const payload = (await readBoundedModelJson(
      response,
    )) as OpenAIModelsPayload;
    if (!Array.isArray(payload.data))
      return scanFailure("failed", "赛博阿飞模型扫描返回了无效数据");
    const modelIds = [
      ...new Set(
        payload.data.flatMap((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item))
            return [];
          const id = (item as Record<string, unknown>).id;
          return typeof id === "string" && id.trim() ? [id.trim()] : [];
        }),
      ),
    ];
    return {
      status: modelIds.length > 0 ? "live" : "empty",
      checkedAt,
      modelIds,
    };
  } catch {
    return scanFailure(
      "failed",
      "赛博阿飞模型扫描网络超时或返回无法解析，将保留上次成功模型",
    );
  }
}

function configForLiveScan(
  connection: ProviderConnectionRecord,
  group: string,
  scan: CyberAfeiKeyScan,
  _marketplaceGroup: CyberAfeiMarketplaceGroup,
  canvasModels: readonly ModelDescriptor[],
  catalogSource: CyberAfeiConnectionScan["catalogSource"],
): JsonObject {
  const previousUsage = connection.config.usage;
  // A catalog refresh updates availability, never the user's enabled state.
  // This includes older disabled connections, regardless of why they were disabled.
  const savedUsage =
    previousUsage === "canvas" || previousUsage === "disabled"
      ? previousUsage
      : undefined;
  const config: JsonObject = {
    ...connection.config,
    preset: CYBERAFEI_PRESET_ID,
    supplierKey: CYBERAFEI_SUPPLIER_KEY,
    modelGroup: group,
    modelScanStatus: scan.status,
    scannedModelIds: [...scan.modelIds],
    catalogSource,
  };

  if (canvasModels.length > 0) {
    config.usage = savedUsage ?? "canvas";
    config.baseUrl = connection.config.baseUrl;
    config.connector = cyberAfeiConnectorForGroup(
      group,
      canvasModels,
    ) as unknown as JsonObject;
    delete config.allowedModels;
    if (savedUsage !== "disabled") delete config.disabledReason;
    return config;
  }

  config.usage = savedUsage ?? "disabled";
  config.baseUrl = connection.config.baseUrl;
  config.disabledReason =
    scan.status === "empty"
      ? "当前分组 Key 扫描成功，但没有任何模型权限"
      : scan.modelIds.length > 0
        ? `已扫描到 ${scan.modelIds.length} 个模型，但尚无已验证的画布生成协议`
        : "当前分组未扫描到可运行模型";
  delete config.connector;
  // Keep the saved choice even when the current Key has no runnable models.
  // Availability and submission permission checks still reject unavailable IDs.
  delete config.allowedModels;
  return config;
}

/**
 * Scans one saved Cyber Afei connection and reconciles its callable connector.
 * Failed/unauthorized scans never overwrite the saved key or last successful
 * connector. A failed scan includes a stale view of the last successful model
 * IDs when available, so a temporary upstream outage cannot make the canvas
 * selector disappear. Successful empty scans remain authoritative.
 */
export async function scanCyberAfeiConnection(
  id: string,
  options?: {
    fetch?: typeof fetch;
    forcePricing?: boolean;
    persist?: boolean;
    retryOnConcurrentChange?: boolean;
  },
): Promise<CyberAfeiConnectionScan> {
  const repository = getRepository();
  const connection = await repository.getConnection(id);
  if (
    !connection ||
    connection.config.supplierArchived === true ||
    connection.config.preset !== CYBERAFEI_PRESET_ID
  ) {
    const failed = scanFailure("failed", "赛博阿飞连接不存在");
    return {
      ...failed,
      connection,
      marketplaceGroup: null,
      canvasModels: [],
      canvasDisplayModels: [],
      catalogSource: "unavailable",
    };
  }
  if (!matchesSupplierTemplate(connection))
    return scanAlternateSupplier(connection, options);
  let emptyCatalog = await loadCyberAfeiCatalog({
    force: options?.forcePricing,
    fetch: options?.fetch ?? providerFetch,
  });
  const group =
    typeof connection.config.modelGroup === "string"
      ? connection.config.modelGroup.trim()
      : "";
  emptyCatalog = await sameSourceSavedCatalog(connection, group, emptyCatalog);
  if (!group || !connection.encryptedSecret) {
    const failed = scanFailure(
      "unconfigured",
      !group ? "赛博阿飞连接未配置分组" : "赛博阿飞分组尚未保存 API Key",
    );
    return {
      ...failed,
      connection,
      marketplaceGroup: group
        ? resolveCyberAfeiScannedGroup(emptyCatalog, group, []).marketplaceGroup
        : null,
      canvasModels: [],
      canvasDisplayModels: [],
      catalogSource: emptyCatalog.source,
    };
  }

  let apiKey: string;
  try {
    apiKey = decryptSecret(
      connection.encryptedSecret,
      requireServerMasterKey(),
    );
  } catch {
    const failed = scanFailure(
      "unconfigured",
      "已保存的赛博阿飞分组 Key 无法解密，请重新填写",
    );
    return {
      ...failed,
      connection,
      marketplaceGroup: resolveCyberAfeiScannedGroup(emptyCatalog, group, [])
        .marketplaceGroup,
      canvasModels: [],
      canvasDisplayModels: [],
      catalogSource: emptyCatalog.source,
    };
  }

  const scan = await scanCyberAfeiKeyModels(apiKey, {
    baseUrl:
      typeof connection.config.baseUrl === "string"
        ? connection.config.baseUrl
        : undefined,
    ...(options?.fetch ? { fetch: options.fetch } : {}),
  });
  const resolved = resolveCyberAfeiScannedGroup(
    emptyCatalog,
    group,
    scan.modelIds,
    { capabilityBlocks: connection.config.capabilityBlocks },
  );
  const savedModelIds = Array.isArray(connection.config.scannedModelIds)
    ? connection.config.scannedModelIds.filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0,
      )
    : [];
  const staleResolved =
    scan.status === "failed" && savedModelIds.length > 0
      ? resolveCyberAfeiScannedGroup(emptyCatalog, group, savedModelIds, {
          capabilityBlocks: connection.config.capabilityBlocks,
        })
      : null;
  const baseResult: CyberAfeiConnectionScan = {
    ...scan,
    connection,
    marketplaceGroup:
      staleResolved?.marketplaceGroup ?? resolved.marketplaceGroup,
    canvasModels:
      scan.status === "live" || scan.status === "empty"
        ? resolved.canvasModels
        : (staleResolved?.canvasModels ?? []),
    canvasDisplayModels:
      scan.status === "live" || scan.status === "empty"
        ? resolved.canvasDisplayModels
        : (staleResolved?.canvasDisplayModels ?? []),
    catalogSource: emptyCatalog.source,
  };
  if (
    (scan.status !== "live" && scan.status !== "empty") ||
    options?.persist === false
  )
    return baseResult;

  const latest = await repository.getConnection(id);
  if (
    !latest ||
    latest.updatedAt !== connection.updatedAt ||
    latest.encryptedSecret !== connection.encryptedSecret
  ) {
    return baseResult;
  }

  const config = configForLiveScan(
    latest,
    group,
    scan,
    resolved.marketplaceGroup,
    resolved.canvasModels,
    emptyCatalog.source,
  );
  clearEmptyScanConfirmation(config);
  if (JSON.stringify(config) === JSON.stringify(latest.config))
    return { ...baseResult, connection: latest };
  const saved = await repository.saveConnection(
    {
      id: latest.id,
      name: latest.name,
      provider: "rest",
      encryptedSecret: latest.encryptedSecret,
      config,
    },
    { expected: latest },
  );
  return { ...baseResult, connection: saved };
}

export async function syncCyberAfeiConnection(id: string) {
  const result = await scanCyberAfeiConnection(id);
  return result.connection;
}

export async function syncAllCyberAfeiConnections() {
  const repository = getRepository();
  const connections = await repository.listConnections();
  return Promise.all(
    connections
      .filter((connection) => connection.config.preset === CYBERAFEI_PRESET_ID)
      .map((connection) => syncCyberAfeiConnection(connection.id)),
  );
}
