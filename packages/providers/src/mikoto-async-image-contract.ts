import type { RestConnectorConfig, RestModelConnectorOverride } from "./rest.js";
import type { ModelDescriptor, ProviderOperation, ValidationIssue } from "./contracts.js";
import { validateModelParameters } from "./cli-contracts.js";

export const MIKOTO_ASYNC_IMAGE_DOCS = "https://api.mikoto.vip/image-api-guide.html";
export const MIKOTO_ASYNC_IMAGE_CHECKED_AT = "2026-10-28T06:14:51.269Z";

/** This is the OpenAI-style image route, never Gemini's native task API. */
export function isMikotoAsyncImageContract(baseUrl: unknown, config: RestConnectorConfig): boolean {
  try {
    const u = new URL(String(baseUrl));
    return u.origin === "https://api.mikoto.vip" && !u.username && !u.password && !u.search && !u.hash &&
      /^(?:\/v1)?\/?$/u.test(u.pathname) && config.output.kind === "image" &&
      /^\/v1\/images\/(?:generations|edits)\/async$/u.test(config.submit.path) &&
      config.poll?.path === "/v1/images/tasks/{taskId}";
  } catch { return false; }
}

const GPT_IMAGE_IDS = ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

/** Repair only a legacy official automatic GPT image template, never a manual
 * wire contract or another key's model. This adds no count range or permission. */
function automaticCountModel(settings: Readonly<Record<string, unknown>>, model: string | undefined): boolean {
  const group = String(settings.accountKeyGroupId ?? "");
  if (!model || !GPT_IMAGE_IDS.includes(model) || settings.preset !== "mikoto-pro" || settings.supplierKey !== "mikoto" ||
      settings.customGroup === true || settings.manualProtocol === true || settings.supplierArchived === true ||
      ["agent", "disabled"].includes(String(settings.usage)) || ["unauthorized", "empty", "unconfigured"].includes(String(settings.modelScanStatus)) ||
      !(group === "5" || group === "16" && model === "gpt-image-2") ||
      !Array.isArray(settings.scannedModelIds) || !settings.scannedModelIds.includes(model) ||
      record(settings.autoModelInterfaces) && settings.autoModelInterfaces[model]) return false;
  const rows = Array.isArray(settings.modelCatalogModels) ? settings.modelCatalogModels : [];
  for (const container of [settings.connector, settings.modelProtocolTemplate]) {
    const models = record(container) && Array.isArray(container.models) ? container.models : [];
    if (models.some(value => record(value) && value.id === model && record(value.metadata) &&
      (["manual", "paid-test"].includes(String(value.metadata.source)) || value.metadata.protocolEvidence === "paid-test"))) return false;
  }
  const row = rows.find(value => record(value) && value.id === model);
  if (!record(row) || !Array.isArray(row.operations) || !row.operations.some(op => op === "image.generate" || op === "image.edit")) return false;
  const metadata = record(row.metadata) ? row.metadata : {};
  if (metadata.canvasRunnable === false || ["manual", "paid-test"].includes(String(metadata.source)) || metadata.protocolEvidence === "paid-test") return false;
  for (const key of ["sourceUrl", "documentationUrl", "imageCapabilitiesDocumentation"]) {
    if (typeof metadata[key] !== "string") continue;
    try { if (new URL(metadata[key]).origin !== "https://api.mikoto.vip") return false; } catch { return false; }
  }
  return true;
}

export function withMikotoAutomaticImageCountMapping(baseUrl: unknown, settings: Readonly<Record<string, unknown>>,
  model: string | undefined, config: RestConnectorConfig): RestConnectorConfig {
  if (!automaticCountModel(settings, model) || !isMikotoAsyncImageContract(baseUrl, config) ||
      !["json", "multipart"].includes(config.submit.bodyMode ?? "json") ||
      ![undefined, "POST"].includes(config.submit.method) ||
      config.submit.mappings?.some(mapping => mapping.target === "/n") ||
      !record(config.submit.template) || config.submit.template.n !== 1) return config;
  return { ...config, submit: { ...config.submit, mappings: [...(config.submit.mappings ?? []),
    { target: "/n", source: { kind: "request", path: "$.parameters.n" }, omitIfUndefined: true }] } };
}

/** An open count field is not a promise that a model supports every count.
 * The supplier explicitly keeps each synchronous model's own restrictions. */
export function applyMikotoAutomaticImageCountContract(connection: { provider: string; config: Readonly<Record<string, unknown>> }, model: ModelDescriptor): ModelDescriptor {
  const settings = connection.config, metadata = model.metadata ?? {};
  if (connection.provider !== "rest" || !automaticCountModel(settings, model.id) ||
      ["manual", "paid-test"].includes(String(metadata.source)) || metadata.protocolEvidence === "paid-test" || metadata.fixedOutputCountSource !== undefined ||
      typeof metadata.fixedOutputCount === "number" && metadata.fixedOutputCount !== 1) return model;
  const base = settings.connector as RestConnectorConfig | undefined;
  if (!base?.submit || !base.output) return model;
  const config = { ...base, ...base.modelOverrides?.[model.id] };
  if (!isMikotoAsyncImageContract(settings.baseUrl, config)) return model;
  const overrides = [base.operationOverrides, base.modelOverrides?.[model.id]?.operationOverrides];
  const submits = [config.submit, ...overrides.flatMap(operations => [operations?.["image.generate"]?.submit, operations?.["image.edit"]?.submit])];
  if (submits.some(submit => submit?.mappings?.some(mapping => mapping.target === "/n" &&
    (mapping.source.kind !== "request" || mapping.source.path !== "$.parameters.n" || mapping.when?.length)))) return model;
  const existing = model.parameters?.find(field => field.key === "n");
  if (model.limits?.maxOutputImages === 1 || existing?.max === 1 || existing?.options?.length === 1 && existing.options[0]?.value === 1) return model;
  const fields = (model.parameters ?? []).filter(field => field.key !== "n");
  const resultFormat = fields.findIndex(field => field.key === "response_format");
  const countIndex = resultFormat < 0 ? fields.length : resultFormat;
  if (existing && model.parameters?.indexOf(existing) === countIndex && metadata.fixedOutputCount === undefined && metadata.mikotoAsyncCountContract === "2026-10-28") return model;
  const nextMetadata: Record<string, unknown> = { ...metadata, mikotoAsyncCountContract: "2026-10-28", mikotoAsyncCountSource: MIKOTO_ASYNC_IMAGE_DOCS };
  delete nextMetadata.fixedOutputCount;
  fields.splice(countIndex, 0, existing ?? {
    key: "n", label: "图片数量", control: "number", valueType: "integer", default: 1, min: 1, step: 1,
    ...(model.limits?.maxOutputImages !== undefined ? { max: model.limits.maxOutputImages } : {}),
    operations: ["image.generate", "image.edit"], description: "异步沿用当前完整型号同步接口的数量限制；未公布统一上限，多张输出尚未收费验证。",
  });
  return { ...model, parameters: fields, metadata: nextMetadata };
}

export function mikotoAutomaticImageCountIssues(baseUrl: unknown, settings: Readonly<Record<string, unknown>>, modelId: string | undefined,
  config: RestConnectorConfig, n: unknown, operation?: ProviderOperation): ValidationIssue[] {
  if (n === undefined || !automaticCountModel(settings, modelId) || !isMikotoAsyncImageContract(baseUrl, config)) return [];
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1)
    return [{ path: "parameters.n", code: "invalid_count", message: "图片数量必须是正整数。" }];
  const rows = [...(config.models ?? []), ...(Array.isArray(settings.modelCatalogModels) ? settings.modelCatalogModels as ModelDescriptor[] : [])];
  const issues: ValidationIssue[] = [];
  for (const model of rows.filter(row => row.id === modelId)) {
    const fields = model.parameters?.filter(field => field.key === "n") ?? [];
    if (fields.length) issues.push(...validateModelParameters({ ...model, parameters: fields }, { n }, operation).issues);
    if (model.limits?.maxOutputImages !== undefined && n > model.limits.maxOutputImages)
      issues.push({ path: "parameters.n", code: "invalid_count", message: `当前型号每次最多支持 ${model.limits.maxOutputImages} 张。` });
  }
  return issues;
}

/** Used only after a successful scan of the same saved key. Preserve every
 * descriptor, limit, explicit mapping, selected default and unrelated route. */
export function migrateMikotoAutomaticImageCountTemplates(settings: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const migrate = (value: unknown): unknown => {
    if (!record(value) || !record(value.submit) || !record(value.output)) return value;
    const base = value as unknown as RestConnectorConfig;
    const defaultModel = typeof settings.defaultModel === "string" ? settings.defaultModel : undefined;
    // A shared base must not alter a manual/paid model that inherits it.
    const inheritedModels = Array.isArray(settings.scannedModelIds) ? settings.scannedModelIds.filter(id =>
      typeof id === "string" && GPT_IMAGE_IDS.includes(id)) : [];
    const mayRepairBase = inheritedModels.every(id => automaticCountModel(settings, String(id)));
    let result = mayRepairBase ? withMikotoAutomaticImageCountMapping(settings.baseUrl, settings, defaultModel, base) : base;
    const operations = (node: RestModelConnectorOverride, inherited: RestConnectorConfig, model: string | undefined): RestModelConnectorOverride => {
      const effective = { ...inherited, ...node } as RestConnectorConfig;
      const repaired = node.submit ? withMikotoAutomaticImageCountMapping(settings.baseUrl, settings, model, effective) : effective;
      let updated = repaired.submit === effective.submit ? node : { ...node, submit: repaired.submit };
      for (const operation of ["image.generate", "image.edit"] as const) {
        const child = node.operationOverrides?.[operation];
        if (!child) continue;
        const next = operations(child, effective, model);
        if (next !== child) updated = { ...updated, operationOverrides: { ...updated.operationOverrides, [operation]: next } };
      }
      return updated;
    };
    if (mayRepairBase) {
      const repaired = operations(result, result, defaultModel);
      if (repaired !== result) result = repaired as RestConnectorConfig;
    }
    for (const [model, override] of Object.entries(base.modelOverrides ?? {})) {
      const next = operations(override, result, model);
      if (next !== override) result = { ...result, modelOverrides: { ...result.modelOverrides, [model]: next } };
    }
    return result;
  };
  let connector = migrate(settings.connector);
  let modelProtocolTemplate = migrate(settings.modelProtocolTemplate);
  const descriptor = (model: ModelDescriptor) => applyMikotoAutomaticImageCountContract({ provider: "rest", config: settings }, model);
  const models = Array.isArray(settings.modelCatalogModels) ? (settings.modelCatalogModels as ModelDescriptor[]).map(descriptor) : settings.modelCatalogModels;
  const modelsChanged = Array.isArray(models) && models.some((model, index) => model !== (settings.modelCatalogModels as unknown[])[index]);
  const descriptors = (value: unknown): unknown => {
    if (!record(value) || !Array.isArray(value.models)) return value;
    const next = (value.models as ModelDescriptor[]).map(descriptor);
    return next.some((model, index) => model !== (value.models as unknown[])[index]) ? { ...value, models: next } : value;
  };
  connector = descriptors(connector);
  modelProtocolTemplate = descriptors(modelProtocolTemplate);
  return connector === settings.connector && modelProtocolTemplate === settings.modelProtocolTemplate && !modelsChanged ? settings :
    { ...settings, ...(connector !== settings.connector ? { connector } : {}),
      ...(modelsChanged ? { modelCatalogModels: models } : {}),
      ...(modelProtocolTemplate !== settings.modelProtocolTemplate ? { modelProtocolTemplate } : {}) };
}

/** Only the accepted receipt and query parser change. Original submit fields,
 * multipart files, selected parameters and the original task ID stay intact. */
export function withMikotoAsyncImageResponseContract(baseUrl: unknown, config: RestConnectorConfig): RestConnectorConfig {
  if (!isMikotoAsyncImageContract(baseUrl, config)) return config;
  return { ...config, submit: { ...config.submit, response: { ...config.submit.response,
    taskIdPath: "$.task_id", taskIdFallbackPaths: ["$.id", ...(config.submit.response?.taskIdFallbackPaths ?? [])],
    statusPath: "$.status", errorPath: "$.error.message" } },
    poll: { ...config.poll!, response: { ...config.poll?.response, statusPath: "$.status", errorPath: "$.error.message" } },
    output: { ...config.output, path: "$.result.data", fallbackPaths: [...new Set([
      config.output.path, ...(config.output.fallbackPaths ?? []), "$.image_url",
    ])].filter(path => path !== "$.result.data") },
    statusMap: { ...config.statusMap, processing: "running", completed: "succeeded", failed: "failed" },
  };
}

export function knownMikotoImageStatus(raw: unknown, config: RestConnectorConfig): boolean {
  return typeof raw === "string" && (Object.hasOwn(config.statusMap ?? {}, raw) ||
    ["processing", "completed", "failed", "queued", "pending", "running", "success", "error", "cancelled", "canceled", "expired"].includes(raw.toLowerCase()));
}
