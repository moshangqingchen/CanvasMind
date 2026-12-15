import { z } from "zod";
import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import { validateModelParameters } from "@super-canvas/providers/cli-contracts";
import { supplierImageParameterIssues } from "@super-canvas/providers/supplier-image-constraints";
import { parameterDescriptorsForValues, modelParameterAliases } from "./model-parameters";
import type { GenerationNodeType } from "./graph-ui";
import { isGenerationSchemeContextParameter } from "./generation-scheme-parameters";

const forbidden = /^(?:__proto__|prototype|constructor|prompt|negative_prompt|api[-_]?key|access[-_]?token|token|secret|password|authorization|cookie|mask.*|.*asset(?:Id|Ids)?|image|images|image_urls?|reference_(?:images|videos|audios)|first_frame|last_frame|audio_url|video_url|file_path)$/iu;
const scalar = z.union([z.string().max(10_000), z.number().finite(), z.boolean()]);
export const GenerationSchemeSchema = z.object({
  version: z.literal(1), id: z.string().min(1).max(128), name: z.string().trim().min(1).max(80),
  nodeType: z.enum(["image-generation", "video-generation", "music-generation"]),
  connectionId: z.string().min(1).max(128), provider: z.string().min(1).max(80),
  supplierId: z.string().min(1).max(128), sourceId: z.string().min(1).max(256),
  baseUrl: z.string().url().max(2048).refine(value => { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash; }),
  groupIdentity: z.string().min(1).max(512), credentialEpoch: z.string().max(512), model: z.string().min(1).max(512),
  parameters: z.record(scalar).refine(values => Object.keys(values).length <= 100 && Object.keys(values).every(key => key.length <= 128 && !forbidden.test(key) && !isGenerationSchemeContextParameter(key)), "仅保存生成参数；提示词、素材绑定和凭据不能写入常用方案"),
  qualityMode: z.enum(["highest", "custom"]).optional(), createdAt: z.string().datetime(), updatedAt: z.string().datetime(),
}).strict();
export type GenerationScheme = z.infer<typeof GenerationSchemeSchema>;
export const GENERATION_SCHEMES_SETTING = "namedGenerationSchemes:v1";
export interface SchemeConnection {
  id: string; provider: string; apiKeySet: boolean; credentialEpoch?: string;
  config: Readonly<Record<string, unknown>>;
}
export function generationSchemeIdentity(connection: SchemeConnection) {
  const c = connection.config;
  const baseUrl = new URL(String(c.baseUrl ?? ""));
  if (baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) throw new Error("连接地址含临时信息，不能保存为常用方案。");
  const group = c.accountKeyGroupId;
  return { connectionId: connection.id, provider: connection.provider, supplierId: String(c.supplierId ?? ""),
    sourceId: String(c.supplierSourceId ?? ""), baseUrl: baseUrl.href.replace(/\/+$/u, ""),
    groupIdentity: group !== undefined && group !== null && String(group) ? `official:${String(group)}` : `name:${String(c.accountKeyGroup ?? c.modelGroup ?? "default")}`,
    credentialEpoch: String(connection.credentialEpoch ?? "") };
}

/** No coercion, default insertion, model substitution or material binding occurs here. */
export function validateGenerationScheme(scheme: GenerationScheme, context: {
  connection: SchemeConnection | undefined; nodeType: GenerationNodeType; models: readonly ModelDescriptor[];
  supplier: { id: string; state?: { sourceId?: string; visibility?: string } } | undefined;
  scanStatus?: string; complete?: boolean; operation?: ProviderOperation;
}): ModelDescriptor {
  if (!GenerationSchemeSchema.safeParse(scheme).success) throw new Error("常用方案格式无效，请重新保存。");
  const { connection, supplier } = context;
  if (scheme.nodeType !== context.nodeType) throw new Error("方案节点类型不匹配，当前节点未改变。");
  if (!connection || connection.config.supplierArchived === true || ["disabled", "agent"].includes(String(connection.config.usage))) throw new Error("方案原连接已删除、归档或停用，请重新保存方案。");
  const identity = generationSchemeIdentity(connection);
  if (Object.entries(identity).some(([key, value]) => scheme[key as keyof GenerationScheme] !== value)) throw new Error("方案的供应商来源、分组或 Key 已变化，请核对原连接后重新保存方案。");
  if (!supplier || supplier.id !== scheme.supplierId || supplier.state?.sourceId !== scheme.sourceId || supplier.state?.visibility === "deleted") throw new Error("方案原供应商来源已失效，当前节点未改变。");
  const c = connection.config;
  if (!connection.apiKeySet || (context.scanStatus ?? c.modelScanStatus) !== "live" || (context.complete ?? c.modelScanComplete) !== true ||
      !Array.isArray(c.scannedModelIds) || !c.scannedModelIds.includes(scheme.model)) throw new Error("原 Key 的当前完整目录未确认此型号，请先检查原连接；没有改用其他 Key。");
  const model = context.models.find(item => item.id === scheme.model);
  const prefix = scheme.nodeType === "image-generation" ? "image." : scheme.nodeType === "video-generation" ? "video." : "music.";
  if (!model || model.metadata?.canvasRunnable === false || model.metadata?.parameterControlsUnavailable === true || !model.operations.some(operation => operation.startsWith(prefix)) || context.operation && !model.operations.includes(context.operation)) throw new Error("方案原型号当前不可用于此节点和操作模式，当前节点未改变。");
  const parameters = scheme.parameters;
  const descriptors = parameterDescriptorsForValues(scheme.nodeType, connection.provider, model, parameters, context.operation);
  // Fixed-count and other intentionally hidden wire fields still use the actual contract.
  for (const descriptor of model.parameters ?? []) if (!descriptors.some(item => item.key === descriptor.key)) descriptors.push(descriptor);
  const aliases = modelParameterAliases(model);
  for (const [canonical, keys] of aliases) {
    const descriptor = descriptors.find(item => item.key === canonical);
    if (descriptor) for (const key of keys) if (!descriptors.some(item => item.key === key)) descriptors.push({ ...descriptor, key, required: false });
  }
  if (scheme.nodeType === "image-generation" && parameters.size_tier !== undefined && !descriptors.some(d => d.key === "size_tier") && model.metadata?.imageSizePresetsForbidden !== true) {
    const tiers = Array.isArray(model.metadata?.imageSupportedResolutions) ? model.metadata.imageSupportedResolutions : ["1K", "2K", "4K"];
    descriptors.push({ key: "size_tier", label: "分辨率档位", control: "select", options: tiers.map(value => ({ label: String(value), value: String(value) })) });
  }
  const issues = [...validateModelParameters({ parameters: descriptors }, parameters, context.operation).issues];
  if (scheme.nodeType === "image-generation") issues.push(...supplierImageParameterIssues(connection, {
    connectionId: connection.id, idempotencyKey: "local-scheme-parameter-check", operation: context.operation ?? "image.generate", model: scheme.model, prompt: "", parameters,
  }));
  if (issues.length) throw new Error(`方案参数已不符合当前合同：${issues[0]!.message}。原参数保留，没有自动调整。`);
  return model;
}
