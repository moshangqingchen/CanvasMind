import type { ModelDescriptor, ModelParameterDescriptor, NormalizedRequest, NormalizedTaskState, ProviderConnectionResolver, ProviderTask, ValidationResult } from "./contracts.js";
import { assertValidResult } from "./contracts.js";
import { GenericRestAdapter, type GenericRestAdapterOptions, type RestConnectorConfig, type RestRequestMapping } from "./rest.js";
import { providerFetch, ProviderHttpError } from "./http.js";

export const FRIMODEL_MIDJOURNEY_MODEL_IDS = ["mj_imagine", "mj_blend", "mj_describe", "mj_variation", "mj_reroll", "mj_upscale", "mj_high_variation", "mj_low_variation", "mj_zoom", "mj_custom_zoom", "mj_pan", "mj_inpaint", "mj_modal"] as const;
const ids = new Set<string>(FRIMODEL_MIDJOURNEY_MODEL_IDS);
const doc = "https://ai-doc.apifox.cn/9582853m0.md";
export const isFriModelMidjourneyResult = (result: unknown): boolean => !!result && typeof result === "object" && "frimodelMidjourney" in result && result.frimodelMidjourney === true;
function marked<T extends ProviderTask>(task: T): T { return { ...task, result: { ...(task.result as Record<string, unknown>), frimodelMidjourney: true } }; }
type Connection = { provider: string; config: Readonly<Record<string, unknown>> };
export function isFriModelMidjourneyScope(config: Readonly<Record<string, unknown>>, model?: string): boolean {
  if (!ids.has(model ?? "") || config.manualProtocol === true || config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage)) ||
      String(config.accountKeyGroup ?? config.modelGroup) !== "mj_image") return false;
  try { const u = new URL(String(config.baseUrl)); return u.origin === "https://api.frimodel.com" && !u.username && !u.password && !u.search && !u.hash && /^(?:\/v1)?\/?$/u.test(u.pathname); } catch { return false; }
}
export function isFriModelMidjourneyConnection(config: Readonly<Record<string, unknown>>, model?: string): boolean {
  return isFriModelMidjourneyScope(config, model) && config.modelScanStatus === "live" && Array.isArray(config.scannedModelIds) && config.scannedModelIds.includes(model) &&
    !(Array.isArray(config.unavailableModels) && config.unavailableModels.some(x => x === model || !!x && typeof x === "object" && x.id === model));
}
export function friModelMidjourneyRequiresPublicAssets(config: Readonly<Record<string, unknown>>, model?: string): boolean {
  return model === "mj_imagine" && isFriModelMidjourneyConnection(config, model);
}
const text = (key: string, label: string, required = false): ModelParameterDescriptor => ({ key, label, control: "text", valueType: "string", required });
/** Documentation supplies a contract, never an account or Key permission. */
export function friModelMidjourneyModel(connection: Connection, model: ModelDescriptor): ModelDescriptor | undefined {
  if (!["openai", "rest"].includes(connection.provider) || !isFriModelMidjourneyScope(connection.config, model.id) || model.metadata?.source === "manual" || model.metadata?.protocolEvidence === "paid-test") return;
  const describe = model.id === "mj_describe", imagine = model.id === "mj_imagine", blend = model.id === "mj_blend", modal = model.id === "mj_modal";
  const visible = isFriModelMidjourneyConnection(connection.config, model.id) &&
    !/401|403|权限|拒绝|停用|下架|unauthorized|forbidden/iu.test(String(model.metadata?.canvasUnavailableReason ?? ""));
  const metadata = { ...model.metadata };
  if (visible) { delete metadata.canvasUnavailableReason; delete metadata.parameterControlsUnavailable; if (metadata.autoInterfaceStatus === "incomplete") delete metadata.autoInterfaceStatus; }
  const parameters: ModelParameterDescriptor[] = [text("state", "业务关联标识")];
  if (blend) parameters.push(text("dimensions", "融合画幅（供应商原值）"));
  if (!imagine && !blend && !describe) parameters.push(text("taskId", modal ? "Action 返回的任务 ID" : "成功父任务 ID", true));
  if (!imagine && !blend && !modal && !describe) parameters.push(text("customId", "父任务按钮 customId（原样）", true),
    { key: "enableRemix", label: "Remix / 确认模式", control: "toggle", valueType: "boolean", default: ["mj_custom_zoom", "mj_inpaint"].includes(model.id) });
  const operations = describe ? [] : imagine ? ["image.generate" as const, "image.edit" as const] : ["image.edit" as const];
  return { ...model, operations, capabilities: operations, parameters, inputKinds: imagine ? ["text", "image", "image[]"] : !blend && !describe ? ["text"] : ["image", "image[]"], outputKinds: describe ? ["text"] : ["image", "image[]"],
    metadata: { ...metadata, protocol: "frimodel-midjourney-native", documentationUrl: doc, operationsSource: "declared", outputKindsSource: "declared",
      catalogCapability: describe ? "other" : "image", canvasRunnable: visible && !describe, imageNativeParameterContract: true,
      imagePixelBudgetPublished: false, imageResolutionMode: "provider-decided", imageOutputEncodingDeclared: false, multipleOutputsPerRequest: true,
      imageSizePresetsForbidden: true, imageSizeOptionsCompleteEnum: true, imageQualityParameterUnsupported: true,
      remoteMediaUrlsOnly: imagine,
      midjourneyActionRequiresOriginalButtons: !imagine && !blend && !describe && !modal,
      ...(describe ? { canvasUnavailableReason: "此型号输出文字描述，当前画布没有文本结果操作。" } : !visible ? { canvasUnavailableReason: "当前 mj_image 分组 Key 尚未返回此完整型号。" } : {}) } };
}
const mapping = (key: string, source = `$.parameters.${key}`): RestRequestMapping => ({ target: `/${key}`, source: { kind: "request", path: source }, omitIfUndefined: true });
export function friModelMidjourneyConnector(): RestConnectorConfig {
  const response = { taskIdPath: "$.result", errorPath: "$.description" };
  const overrides: NonNullable<RestConnectorConfig["modelOverrides"]> = Object.fromEntries(FRIMODEL_MIDJOURNEY_MODEL_IDS.map(id => {
    const suffix = id === "mj_imagine" ? "imagine" : id === "mj_blend" ? "blend" : id === "mj_describe" ? "describe" : id === "mj_modal" ? "modal" : "action";
    const fields = suffix === "imagine" ? [mapping("prompt", "$.prompt")] : suffix === "blend" ? [mapping("base64Array"), mapping("dimensions")]
      : suffix === "describe" ? [mapping("link")] : suffix === "modal" ? [mapping("taskId"), mapping("prompt", "$.prompt"), mapping("maskBase64")]
      : [mapping("taskId"), mapping("customId"), mapping("enableRemix")];
    return [id, { submit: { path: `/mj/submit/${suffix}`, method: "POST" as const, bodyMode: "json" as const, idempotent: false,
      ...(suffix === "imagine" || suffix === "blend" || suffix === "describe" ? { template: { botType: "MID_JOURNEY" } } : {}),
      mappings: [...fields, mapping("state")], response } }];
  }));
  return { auth: { type: "bearer" }, allowedHosts: ["api.frimodel.com"], test: { path: "/v1/models", method: "GET", bodyMode: "none" },
    submit: overrides.mj_imagine!.submit!, modelOverrides: overrides, pollIntervalMs: 5_000,
    poll: { path: "/mj/task/{taskId}/fetch", method: "GET", bodyMode: "none", response: { statusPath: "$.status", errorPath: "$.failReason", progressPath: "$.progress" } },
    statusMap: { NOT_START: "queued", SUBMITTED: "queued", IN_PROGRESS: "running", MODAL: "running", SUCCESS: "succeeded", FAILURE: "failed", CANCEL: "cancelled" },
    output: { path: "$.imageUrls[*]", fallbackPaths: ["$.imageUrl"], kind: "image", requireOutput: true } };
}

/** Native MJ tasks keep their own IDs. Modal is always a separate explicit request. */
export class FriModelMidjourneyAdapter extends GenericRestAdapter {
  private readonly fetcher: typeof fetch;
  constructor(private readonly resolver: ProviderConnectionResolver, options: GenericRestAdapterOptions = {}) {
    super(resolver, { ...options, config: friModelMidjourneyConnector() }); this.fetcher = options.fetch ?? providerFetch;
  }
  override async listModels(connectionId: string): Promise<ModelDescriptor[]> {
    const c = await this.resolver.resolve(connectionId), config: Record<string, unknown> = { ...c.settings, baseUrl: c.baseUrl };
    const rows = Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels as ModelDescriptor[] : [];
    return rows.flatMap(m => friModelMidjourneyModel({ provider: c.provider, config }, m) ?? []);
  }
  override async validate(request: NormalizedRequest): Promise<ValidationResult> {
    const base = await super.validate(request), issues = [...base.issues].filter(i => !(i.path === "prompt" && i.code === "required" && request.model !== "mj_imagine" && request.model !== "mj_modal"));
    const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
    const c = await this.resolver.resolve(request.connectionId), config: Record<string, unknown> = { ...c.settings, baseUrl: c.baseUrl }, p = request.parameters ?? {}, id = request.model;
    if (!isFriModelMidjourneyConnection(config, id)) add("model", "当前同组 Key 没有此完整 Midjourney 型号的有效目录权限。");
    if (id === "mj_describe") add("operation", "Describe 输出文字，不能提交图片生成或编辑。");
    if (id === "mj_imagine" ? !["image.generate", "image.edit"].includes(request.operation) : request.operation !== "image.edit") add("operation", "此操作与 Midjourney 完整型号不一致。");
    const stored = Array.isArray(config.modelCatalogModels) ? (config.modelCatalogModels as ModelDescriptor[]).find(m => m.id === id) : undefined;
    if (stored && /401|403|权限|拒绝|停用|下架|unauthorized|forbidden/iu.test(String(stored.metadata?.canvasUnavailableReason ?? ""))) add("model", "此完整型号仍有原权限拒绝记录，不能用文档覆盖。");
    const action = id && !["mj_imagine", "mj_blend", "mj_describe", "mj_modal"].includes(id);
    if (action || id === "mj_modal") if (typeof p.taskId !== "string" || !p.taskId.trim()) add("parameters.taskId", "请提供原任务 ID。");
    if (action) {
      if (typeof p.customId !== "string" || !p.customId.trim()) add("parameters.customId", "请原样提供成功父任务按钮的 customId。");
      if (p.enableRemix !== undefined && typeof p.enableRemix !== "boolean") add("parameters.enableRemix", "enableRemix 必须为布尔值。");
      const buttons = request.metadata?.midjourneyParentButtons;
      if (Array.isArray(buttons) && !buttons.some(b => !!b && typeof b === "object" && b.customId === p.customId)) add("parameters.customId", "customId 不在原父任务按钮中，不能自行拼接。");
    }
    if (id === "mj_blend" && !(request.assets?.length || Array.isArray(p.base64Array) && p.base64Array.length)) add("assets", "图片融合需要原始参考图。");
    for (const a of request.assets ?? []) {
      if (a.kind !== "image" || a.role && !["reference", "mask"].includes(a.role)) add("assets", "此 MJ 操作仅接收图片参考或 PNG 蒙版。");
      if (id !== "mj_imagine" && id !== "mj_blend" && !(id === "mj_modal" && a.role === "mask")) add("assets", "此操作使用原任务按钮；仅 Imagine、Blend 或 Modal 蒙版可上传原图。");
      if (id === "mj_imagine" && (!a.url || !/^https:\/\//u.test(a.url))) add("assets", "素材准备失败，尚未提交生成：Imagine 参考图需要已配置通道提供的 HTTPS 原文件链接。");
      if (a.role === "mask" && a.mimeType !== "image/png") add("assets", "局部重绘蒙版必须是 PNG 原文件。");
      const parentDimensions = request.metadata?.midjourneyParentImageDimensions;
      if (a.role === "mask" && parentDimensions && typeof parentDimensions === "object" && "width" in parentDimensions && "height" in parentDimensions &&
          a.width !== undefined && a.height !== undefined && (a.width !== parentDimensions.width || a.height !== parentDimensions.height)) add("assets", "蒙版实际尺寸与原单图不一致，不能缩放后替代。");
      if (!a.data?.byteLength && (!a.url || !/^https:\/\//u.test(a.url))) add("assets", "参考素材需要原文件字节或可读取的 HTTPS 原文件链接。");
    }
    if (request.assets?.filter(a => a.role === "mask").length && request.assets.filter(a => a.role === "mask").length > 1) add("assets", "一次 Modal 只能提供一张原始蒙版。");
    if (p.base64Array !== undefined && (!Array.isArray(p.base64Array) || p.base64Array.some(x => typeof x !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/u.test(x)))) add("parameters.base64Array", "融合输入必须是无 Data URL 前缀的原始 Base64。");
    if (p.maskBase64 !== undefined && (typeof p.maskBase64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/u.test(p.maskBase64))) add("parameters.maskBase64", "蒙版必须是无 Data URL 前缀的原始 PNG Base64。");
    const allowed = new Set(["state", ...(id === "mj_blend" ? ["base64Array", "dimensions"] : id === "mj_modal" ? ["taskId", "maskBase64"] : action ? ["taskId", "customId", "enableRemix"] : [])]);
    for (const key of Object.keys(p)) if (!allowed.has(key)) add(`parameters.${key}`, "该 MJ 原生操作未声明此请求字段。");
    return { valid: !issues.length, issues };
  }
  private async bytes(asset: NonNullable<NormalizedRequest["assets"]>[number]): Promise<Uint8Array> {
    if (asset.data?.byteLength) return asset.data;
    const response = await this.fetcher(asset.url!, { method: "GET", redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error("素材准备失败，尚未提交生成：MJ 无法完整读取原文件。");
    return new Uint8Array(await response.arrayBuffer());
  }
  override async submit(request: NormalizedRequest): Promise<ProviderTask> {
    assertValidResult(await this.validate(request));
    const p = { ...request.parameters };
    if (request.model === "mj_blend" && request.assets?.length) {
      if (p.base64Array !== undefined) throw new Error("请明确选择文件或原始 Base64，不能丢弃任一素材来源。");
      p.base64Array = await Promise.all(request.assets.map(async a => Buffer.from(await this.bytes(a)).toString("base64")));
    }
    const mask = request.assets?.find(a => a.role === "mask");
    if (mask) { if (p.maskBase64 !== undefined) throw new Error("蒙版来源冲突，尚未提交生成。"); p.maskBase64 = Buffer.from(await this.bytes(mask)).toString("base64"); }
    // Keep user request/bytes intact; the prepared body owns only native Base64 fields.
    const prompt = request.model === "mj_imagine" && request.assets?.length ? `${request.assets.map(a => a.url).join(" ")} ${request.prompt}` : request.prompt;
    const task = await super.submit({ ...request, prompt, assets: [], parameters: p });
    if (task.providerTaskId.startsWith("rest:sync:")) throw new ProviderHttpError("MJ 已响应但没有原任务 ID，请追查原请求，禁止自动重发。", {
      kind: "invalid_response", phase: "submit", retryable: false, submissionMayHaveOccurred: true, responseBody: task.result });
    return marked(task);
  }
  override async restoreCloudTask(request: NormalizedRequest, response: unknown): Promise<ProviderTask> { return marked(await super.restoreCloudTask(request, response)); }
  override async poll(task: ProviderTask): Promise<NormalizedTaskState> { return marked(await super.poll(task)); }
}
