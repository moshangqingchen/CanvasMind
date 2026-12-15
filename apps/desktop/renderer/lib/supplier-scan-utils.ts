import { getRepository, type ProviderConnectionRecord } from "@super-canvas/db";
import {
  decryptSecret,
  providerFetch,
  fetchProviderJson,
  supplierModelUrls,
  scanProviderModelCatalog,
  ProviderHttpError,
} from "@super-canvas/providers";
import { requireServerMasterKey } from "./master-key";
import { modelDirectoryDenialCode, type ModelDirectoryDenialCode } from "./model-inventory-failure";
import { connectionModelScopeIdentity, preserveExcludedModelRows, preserveHiddenModelRows } from "./model-product-scope";
import { currentInventoryModels, modelScopeCurrentFields } from "./model-scope-current-inventory";
/** Bound the response while reading, before allocating a full JSON payload. */
export async function readBoundedModelJson(
  response: Response,
): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 4 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("Model response exceeds size limit");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** Error bodies are read only to identify a reviewed denial code; never retain their text. */
export async function readModelDenialEvidence(response: Response): Promise<{ httpStatus: number; upstreamErrorCode?: ModelDirectoryDenialCode }> {
  const upstreamErrorCode = modelDirectoryDenialCode(await readBoundedModelJson(response).catch(() => undefined));
  return { httpStatus: response.status, ...(upstreamErrorCode ? { upstreamErrorCode } : {}) };
}
/** A branded instance pointed elsewhere gets only that instance's inventory, never template prices or transports. */
export async function scanAlternateSupplier(
  connection: ProviderConnectionRecord,
  options?: { fetch?: typeof fetch; persist?: boolean },
) {
  const checkedAt = new Date().toISOString();
  let status: "live" | "empty" | "unauthorized" | "failed" | "unconfigured" =
    "unconfigured";
  let models: ReturnType<typeof scanProviderModelCatalog>["models"] = [];
  let error: string | undefined;
  if (connection.encryptedSecret) {
    try {
      const key = decryptSecret(
        connection.encryptedSecret,
        requireServerMasterKey(),
      );
      let payload: unknown;
      for (const url of supplierModelUrls(
        String(connection.config.baseUrl ?? ""),
      )) {
        try {
          const candidate = await fetchProviderJson(
            options?.fetch ?? providerFetch,
            url,
            { headers: { authorization: `Bearer ${key}` }, cache: "no-store" },
            {
              phase: "connect",
              timeoutMs: 20000,
              maxResponseBytes: 4 * 1024 * 1024,
            },
          );
          if (
            !candidate ||
            typeof candidate !== "object" ||
            !["data", "models"].some((key) =>
              Array.isArray((candidate as Record<string, unknown>)[key]),
            )
          )
            continue;
          payload = candidate;
          break;
        } catch (e) {
          if (
            e instanceof ProviderHttpError &&
            [401, 403].includes(e.details.status ?? 0)
          )
            throw e;
        }
      }
      if (!payload) throw new Error("Invalid inventory");
      models = scanProviderModelCatalog(payload).models.map((m) => ({
        ...m,
        metadata: {
          ...m.metadata,
          canvasRunnable: false,
          canvasUnavailableReason:
            "此地址的生成协议尚未验证，请通过当前供应商分组配置受支持协议",
        },
      }));
      status = models.length ? "live" : "empty";
    } catch (e) {
      status =
        e instanceof ProviderHttpError &&
        [401, 403].includes(e.details.status ?? 0)
          ? "unauthorized"
          : "failed";
      error =
        status === "unauthorized"
          ? "当前地址 Key 鉴权失败"
          : "当前地址扫描失败，保留同一来源的历史缓存";
    }
  }
  const modelIds = models.map((m) => m.id);
  models = preserveHiddenModelRows(currentInventoryModels(connection), models,
    id => connectionModelScopeIdentity(connection, id));
  const previous = Array.isArray(connection.config.modelCatalogModels)
    ? connection.config.modelCatalogModels as unknown as typeof models : [];
  if (options?.persist !== false)
    connection = await getRepository().saveConnection(
      {
        ...connection,
        config: {
          ...connection.config,
          modelScanStatus: status,
          modelScanCheckedAt: checkedAt,
          ...(status === "live" || status === "empty"
            ? { modelCatalogModels: preserveExcludedModelRows(previous, models,
                connectionModelScopeIdentity(connection, "")) as unknown as typeof connection.config.modelCatalogModels,
              ...modelScopeCurrentFields(connection, models, modelIds), scannedModelIds: modelIds }
            : {}),
        },
      },
      { expected: connection },
    );
  return {
    connection,
    status,
    checkedAt,
    modelIds,
    error,
    marketplaceGroup: null,
    canvasModels: [],
    canvasDisplayModels: models,
    catalogSource: "live" as const,
  };
}
