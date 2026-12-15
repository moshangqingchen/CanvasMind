import type { ModelDescriptor, NormalizedRequest, StructuredModelPricing, StructuredPriceTier, ValidationIssue } from "./contracts.js";
import type { RestConnectorConfig, RestModelConnectorOverride, RestRequestMapping } from "./rest.js";
import { cangyuanDocumentedImageModel, cangyuanDocumentedImageModelWithCatalogDimensions, cangyuanDocumentedImageTransport, cangyuanDocumentedImageIssues, hasCangyuanImageDocument, type CangyuanCatalogDimensionEvidence } from "./cangyuan-image-contract.js";
import { cangyuanTopazIssues, cangyuanTopazModel, cangyuanTopazTransport, isCangyuanTopazId, withTopazParameters } from "./cangyuan-topaz.js";
export { isCangyuanTopazId, cangyuanTopazTariff } from "./cangyuan-topaz.js";
import { mediaExpressionPricing, tokenComponentPricing } from "./media-billing.js";

export const isCangyuanCurrentModel = (id: string | undefined): boolean => isCangyuanTopazId(id) || hasCangyuanImageDocument(id ?? "");
export function isCangyuanCurrentRequest(id: string | undefined, baseUrl?: string): boolean {
  if (!isCangyuanCurrentModel(id)) return false;
  if (isCangyuanTopazId(id)) {
    try { const url = new URL(baseUrl ?? "");
      return !url.username && !url.password && !url.search && !url.hash && /^\/(?:v1\/?)?$/u.test(url.pathname) &&
        ["https://ai.cangyuansuanli.cn", "https://direct-api.cangyuansuanli.cn", "https://vip-api.cangyuansuanli.cn"].includes(url.origin);
    } catch { return false; }
  }
  try { return /(^|\.)cangyuansuanli\.cn$/u.test(new URL(baseUrl ?? "").hostname); } catch { return false; }
}
export const cangyuanCurrentModel = (model: ModelDescriptor): ModelDescriptor => isCangyuanTopazId(model.id) ? cangyuanTopazModel({ ...model, id: model.id }) : cangyuanDocumentedImageModel(model);
export const cangyuanCurrentCatalogModel = (model: ModelDescriptor, dimensions: CangyuanCatalogDimensionEvidence): ModelDescriptor => isCangyuanTopazId(model.id) ? cangyuanTopazModel({ ...model, id: model.id }) : cangyuanDocumentedImageModelWithCatalogDimensions(model, dimensions);
export const cangyuanCurrentTransport = (id: string, parameters?: Readonly<Record<string, unknown>>, group?: unknown): RestModelConnectorOverride | undefined => isCangyuanTopazId(id) ? cangyuanTopazTransport(id) : cangyuanDocumentedImageTransport(id, parameters, group);
export function cangyuanCurrentRequestIssues(request: NormalizedRequest, baseUrl?: string, group?: unknown): ValidationIssue[] {
  if (!isCangyuanCurrentRequest(request.model, baseUrl)) return [];
  return isCangyuanTopazId(request.model) ? cangyuanTopazIssues(request) : cangyuanDocumentedImageIssues(request, group, baseUrl);
}
/** Preserve the requested shape; never substitute a generic K-to-pixel table. */
export const withCangyuanCurrentRequestParameters = (request: NormalizedRequest, baseUrl?: string): NormalizedRequest =>
  isCangyuanTopazId(request.model) && isCangyuanCurrentRequest(request.model, baseUrl) ? withTopazParameters(request) : request;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Previous shipped native transports, for exact migration only. */
const priorNativeImageTransports: readonly { ids: readonly string[]; transport: RestModelConnectorOverride }[] = [{"ids":["gpt-image-2","midjourney-v7","grok-imagine-image","grok-imagine-image-2.0","seedream-5.0-pro-x","flux-pro-2"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["gpt-image-2-1k","gpt-image-2-2k","gpt-image-2-4k","gpt-image-2-o","gpt-image-2.5-flare-o","gpt-image-2.5-sunburst-o"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true},{"target":"/mask","source":{"kind":"request","path":"$.parameters.mask"},"omitIfUndefined":true,"omitIfEmpty":true},{"target":"/mask","source":{"kind":"assets","assetKind":"image","role":"mask","select":"first"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["gpt-image-2-x"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/tier","source":{"kind":"request","path":"$.parameters.tier"},"omitIfUndefined":true},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true,"when":[{"path":"$.parameters.tier","values":["1k","2k","4k"]}]}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/tier","source":{"kind":"request","path":"$.parameters.tier"},"omitIfUndefined":true},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true,"when":[{"path":"$.parameters.tier","values":["1k","2k","4k"]}]},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true},{"target":"/mask","source":{"kind":"request","path":"$.parameters.mask"},"omitIfUndefined":true,"omitIfEmpty":true,"when":[{"path":"$.parameters.tier","values":["1k","2k","4k"]}]},{"target":"/mask","source":{"kind":"assets","assetKind":"image","role":"mask","select":"first"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["gpt-image-2.5","gpt-image-2.5-flare","gpt-image-2.5-sunburst"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true},{"target":"/mask","source":{"kind":"request","path":"$.parameters.mask"},"omitIfUndefined":true,"omitIfEmpty":true},{"target":"/mask","source":{"kind":"assets","assetKind":"image","role":"mask","select":"first"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["gpt-image-2.5-flare-1k","gpt-image-2.5-flare-2k","gpt-image-2.5-flare-4k","gpt-image-2.5-sunburst-1k","gpt-image-2.5-sunburst-2k","gpt-image-2.5-sunburst-4k"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["gpt-image-2.5-x"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/tier","source":{"kind":"request","path":"$.parameters.tier"},"omitIfUndefined":true},{"target":"/series","source":{"kind":"request","path":"$.parameters.series"},"omitIfUndefined":true},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true,"when":[{"path":"$.parameters.tier","values":["1k","2k","4k"]}]}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/tier","source":{"kind":"request","path":"$.parameters.tier"},"omitIfUndefined":true},{"target":"/series","source":{"kind":"request","path":"$.parameters.series"},"omitIfUndefined":true},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true,"when":[{"path":"$.parameters.tier","values":["1k","2k","4k"]}]},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["nano-banana-pro","gemini-3-pro-image-preview","gemini-3.1-flash-image-preview","gemini-nano-banana-2.1"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/quality","source":{"kind":"request","path":"$.parameters.quality"},"omitIfUndefined":true},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["nano-banana-pro-1k","nano-banana-pro-2k","nano-banana-pro-4k","nano-banana2-1k","nano-banana2-2k","nano-banana2-4k"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["midjourney-1k","midjourney-2k"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/speed","source":{"kind":"request","path":"$.parameters.speed"},"omitIfUndefined":true},{"target":"/reference","source":{"kind":"request","path":"$.parameters.reference"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/speed","source":{"kind":"request","path":"$.parameters.speed"},"omitIfUndefined":true},{"target":"/reference","source":{"kind":"request","path":"$.parameters.reference"},"omitIfUndefined":true},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true},{"target":"/mask","source":{"kind":"request","path":"$.parameters.mask"},"omitIfUndefined":true,"omitIfEmpty":true},{"target":"/mask","source":{"kind":"assets","assetKind":"image","role":"mask","select":"first"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}},{"ids":["grok-imagine-image-lite"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"}}},{"ids":["doubao-seedream-5-0-pro"],"transport":{"submit":{"path":"/v1/images/generations","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/output_format","source":{"kind":"request","path":"$.parameters.output_format"},"omitIfUndefined":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/generations/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"pollIntervalMs":5000,"output":{"path":"$.data","kind":"image","urlPath":"url","base64Path":"b64_json"},"operationOverrides":{"image.edit":{"submit":{"path":"/v1/images/edits","method":"POST","bodyMode":"json","template":{"async":true,"n":1,"response_format":"url"},"mappings":[{"target":"/model","source":{"kind":"request","path":"$.model"}},{"target":"/prompt","source":{"kind":"request","path":"$.prompt"}},{"target":"/size","source":{"kind":"request","path":"$.parameters.aspect_ratio"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/size","source":{"kind":"request","path":"$.parameters.size"},"omitIfUndefined":true,"omitValues":["auto"]},{"target":"/output_format","source":{"kind":"request","path":"$.parameters.output_format"},"omitIfUndefined":true},{"target":"/images","source":{"kind":"assets","assetKind":"image"},"omitIfEmpty":true}],"response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}},"poll":{"path":"/v1/images/edits/{taskId}","method":"GET","bodyMode":"none","response":{"taskIdPath":"$.id","taskIdFallbackPaths":["$.task_id"],"statusPath":"$.status","errorPath":"$.error.message","progressPath":"$.progress"}}}}}}];

/** Shared by the renderer and adapter; never import the server transport to inspect a contract. */
const stableTransport = (value: unknown): string => JSON.stringify(value, (_key, entry) => entry && typeof entry === "object" && !Array.isArray(entry)
  ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b))) : entry);
const generatedImageStatusMap = { queued: "queued", in_progress: "running", completed: "succeeded", failed: "failed" };
/** Persisted connector normalization expands an identical generation operation
 * and adds these exact defaults. They do not change the supplier wire contract.
 * Every other field, header, mapping, condition and operation remains compared. */
function managedImageTransportProjection(transport: RestModelConnectorOverride): RestModelConnectorOverride {
  const result = structuredClone(transport);
  const defaults = (row: RestModelConnectorOverride) => {
    if (stableTransport(row.auth) === stableTransport({ type: "bearer" })) delete row.auth;
    if (stableTransport(row.statusMap) === stableTransport(generatedImageStatusMap)) delete row.statusMap;
  };
  defaults(result);
  for (const [operation, row] of Object.entries(result.operationOverrides ?? {})) {
    defaults(row);
    if (operation === "image.edit") {
      if (stableTransport(row.output) === stableTransport(result.output)) delete row.output;
      if (row.pollIntervalMs === result.pollIntervalMs) delete row.pollIntervalMs;
    }
  }
  const generated = result.operationOverrides?.["image.generate"];
  if (generated) {
    const base = { ...result }; delete base.operationOverrides;
    if (stableTransport(generated) === stableTransport(base)) {
      const operations = { ...result.operationOverrides }; delete operations["image.generate"];
      if (Object.keys(operations).length) result.operationOverrides = operations;
      else delete result.operationOverrides;
    }
  }
  return result;
}
const sameManagedImageTransport = (a: RestModelConnectorOverride, b: RestModelConnectorOverride) =>
  stableTransport(managedImageTransportProjection(a)) === stableTransport(managedImageTransportProjection(b));

/** Exact comparison with the December 2 generated connector; hand-edited transports keep their own contract. */
function previousMidjourneyTransport(current: RestModelConnectorOverride): RestModelConnectorOverride {
  const submit = current.submit!, poll = current.poll!;
  const mappings: RestRequestMapping[] = [
    ...submit.mappings!.slice(0, 2),
    { target: "/size", source: { kind: "request", path: "$.parameters.aspect_ratio" }, omitIfUndefined: true, omitValues: ["auto"] },
    ...["n", "speed", "reference", "response_format", "async", "chaos", "hd", "iw", "no", "raw", "seed", "stylize", "sw", "tile", "version", "weird"].map(key => ({
      target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` }, omitIfUndefined: true,
    })),
  ];
  return { ...current, submit: { ...submit, mappings }, operationOverrides: { "image.edit": {
    submit: { ...submit, path: "/v1/images/edits", mappings: [...mappings,
      { target: "/images", source: { kind: "assets", assetKind: "image", excludeRoles: ["mask"] }, omitIfEmpty: true },
      { target: "/mask", source: { kind: "request", path: "$.parameters.mask" }, omitIfUndefined: true, omitIfEmpty: true },
      { target: "/mask", source: { kind: "assets", assetKind: "image", role: "mask", select: "first" }, omitIfUndefined: true },
    ] }, poll: { ...poll, path: "/v1/images/edits/{taskId}" },
  } } };
}

export function cangyuanMidjourneyKeyScope(settings: Readonly<Record<string, unknown>>, baseUrl?: string): boolean {
  const group = settings.accountKeyGroup ?? settings.modelGroup;
  return /^https:\/\/(?:ai|direct-api)\.cangyuansuanli\.cn(?:\/v1)?\/?$/u.test(baseUrl ?? "") &&
    settings.preset === "cangyuan-gpt-image-2" && settings.supplierArchived !== true && settings.usage === "canvas" &&
    (group === "IMAGE" || group === "全模型-无claude/gpt") &&
    (!settings.accountKeyGroup || !settings.modelGroup || settings.accountKeyGroup === settings.modelGroup) &&
    !["unauthorized", "empty"].includes(String(settings.modelScanStatus)) &&
    Array.isArray(settings.scannedModelIds) && settings.scannedModelIds.includes("midjourney");
}

/** Legacy mixed presets took their root wire contract from the first image SKU.
 * Match the complete shipped root so that a custom field, path or auth stays authoritative. */
function inheritedMidjourneyRoot(config: RestConnectorConfig): boolean {
  const fields = ["auth", "submit", "poll", "output", "pollIntervalMs", "cancel", "statusMap", "operationOverrides"] as const;
  const root = Object.fromEntries(fields.filter(key => config[key] !== undefined).map(key => [key, config[key]]));
  const native = cangyuanCurrentTransport("doubao-seedream-5-0-pro")!;
  return config.assetsRequirePublicUrls === true && config.restrictModels === true &&
    sameManagedImageTransport(root, { submit: native.submit!, poll: native.poll!, output: native.output!, pollIntervalMs: native.pollIntervalMs! });
}

/** Reconstruct only the exact 0.2.178 mappings. Any user change to the saved
 * route, field, condition, auth or response must still fail the full comparison. */
function matchesDecemberImageTransport(id: string, saved: RestModelConnectorOverride, current: RestModelConnectorOverride): boolean {
  const gpt = ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"].includes(id);
  const superResolution = ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"].includes(id);
  const added = gpt || superResolution
    ? ["/output_compression", "/moderation", "/complexity", "/markup", "/safety_identifier", ...(gpt ? ["/output_format"] : [])]
    : id === "gemini-nano-banana-3" ? ["/background", "/layer", "/layer_max_count", "/thinking_level"]
    : id === "doubao-seedream-5-0-pro" ? ["/quality"]
    : id === "mu1-muse-image" ? ["/negative_prompt", "/seed", "/style"] : undefined;
  if (!added) return false;
  const previous = structuredClone(current);
  for (const submit of [previous.submit, previous.operationOverrides?.["image.edit"]?.submit]) {
    if (!submit?.mappings) return false;
    const mappings = submit.mappings.filter(mapping => !added.includes(mapping.target));
    if (id === "mu1-muse-image")
      mappings.splice(3, 0, { target: "/size", source: { kind: "request", path: "$.parameters.size" }, omitIfUndefined: true, omitValues: ["auto"] });
    submit.mappings = mappings;
  }
  return sameManagedImageTransport(saved, previous);
}

/** A native catalog binding may store the same operation on the root or on the full model ID. */
function topazConnectorMatches(config: RestConnectorConfig, model: string): boolean {
  if (!isCangyuanTopazId(model)) return false;
  const expected = cangyuanTopazTransport(model);
  const same = (row: RestModelConnectorOverride) => {
    const fields = ["auth", "submit", "poll", "cancel", "output", "statusMap", "pollIntervalMs"] as const;
    return sameManagedImageTransport(Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]])), expected);
  };
  const override = config.modelOverrides?.[model];
  const operation = model === "topaz-video-upscale" ? "video.generate" : "image.edit";
  const effective = { ...config, ...override, ...config.operationOverrides?.[operation], ...override?.operationOverrides?.[operation] };
  return same(effective);
}

export function cangyuanTopazKeyScope(settings: Readonly<Record<string, unknown>>, model?: string): boolean {
  if (!isCangyuanTopazId(model)) return false;
  const group = settings.accountKeyGroup ?? settings.modelGroup;
  if (settings.accountKeyGroup && settings.modelGroup && settings.accountKeyGroup !== settings.modelGroup) return false;
  return settings.supplierArchived !== true && !["agent", "disabled"].includes(String(settings.usage)) &&
    !["empty", "unauthorized"].includes(String(settings.modelScanStatus)) &&
    (group === (model === "topaz-video-upscale" ? "VIDEO" : "IMAGE") || group === "全模型-无claude/gpt") &&
    Array.isArray(settings.scannedModelIds) && settings.scannedModelIds.includes(model);
}

export function managesCangyuanCurrentTransport(settings: Readonly<Record<string, unknown>>, baseUrl: string | undefined, config: RestConnectorConfig, model?: string): boolean {
  if (!isCangyuanCurrentRequest(model, baseUrl)) return false;
  const topaz = isCangyuanTopazId(model);
  if (topaz && !cangyuanTopazKeyScope(settings, model)) return false;
  if (settings.manualProtocol === true || settings.autoProtocol === false) return false;
  if (Array.isArray(settings.manualModels) && settings.manualModels.some(row => isRecord(row) && row.id === model)) return false;
  const binding = isRecord(settings.autoModelInterfaces) && settings.autoModelInterfaces[model!];
  if (binding && (!topaz || !isRecord(binding) || !isRecord(binding.connector) || !isRecord(binding.model) ||
      binding.model.id !== model || !isRecord(binding.model.metadata) || binding.model.metadata.topazPostProcessing !== true ||
      !topazConnectorMatches(binding.connector as unknown as RestConnectorConfig, model!))) return false;
  const protectedModel = (row: unknown) => isRecord(row) && row.id === model && isRecord(row.metadata) &&
    (["manual", "paid-test"].includes(String(row.metadata.source)) || row.metadata.protocolEvidence === "paid-test");
  for (const rows of [config.models, settings.modelCatalogModels, isRecord(settings.modelProtocolTemplate) ? settings.modelProtocolTemplate.models : undefined])
    if (Array.isArray(rows) && rows.some(protectedModel)) return false;
  if (topaz && (topazConnectorMatches(config, model!) || binding)) return true;
  const override = config.modelOverrides?.[model!];
  const current = cangyuanCurrentTransport(model!);
  if (override && current && (sameManagedImageTransport(override, current) || matchesDecemberImageTransport(model!, override, current))) return true;
  if (model === "midjourney" && override && current && sameManagedImageTransport(override, previousMidjourneyTransport(current))) return true;
  if (model === "midjourney" && !override && current && cangyuanMidjourneyKeyScope(settings, baseUrl) && inheritedMidjourneyRoot(config)) {
    const template = settings.modelProtocolTemplate as RestConnectorConfig | undefined;
    const saved = template?.modelOverrides?.midjourney;
    return !template || (saved ? sameManagedImageTransport(saved, current) || sameManagedImageTransport(saved, previousMidjourneyTransport(current))
      : inheritedMidjourneyRoot(template));
  }
  if (topaz && override) return false;
  if (override && priorNativeImageTransports.some(row => row.ids.includes(model!) && sameManagedImageTransport(override, row.transport))) return true;
  if (model === "midjourney" && settings.preset === "cangyuan-gpt-image-2") return false;
  if (!["cangyuan-gpt-image-2", "cangyuan-gpt-image-2-4k"].includes(String(settings.preset))) return false;
  const definition = override?.submit ?? config.submit;
  if (definition.path !== "/v1/images/generations" || definition.bodyMode !== "json" || !definition.mappings?.length) return false;
  if (definition.template && (!isRecord(definition.template) || Object.keys(definition.template).some(k => !["async", "n"].includes(k)))) return false;
  const expected: Record<string, readonly string[]> = { "/model": ["$.model"], "/prompt": ["$.prompt"], "/size": ["$.parameters.size", "$.parameters.aspect_ratio"],
    "/quality": ["$.parameters.quality"], "/background": ["$.parameters.background"], "/n": ["$.parameters.n"], "/aspect_ratio": ["$.parameters.aspect_ratio"] };
  return definition.mappings.every(mapping => !mapping.when && (
    mapping.source.kind === "request" && expected[mapping.target]?.includes(mapping.source.path) ||
    mapping.target === "/response_format" && mapping.source.kind === "literal" && mapping.source.value === "url" ||
    mapping.target === "/images" && mapping.source.kind === "assets" && mapping.source.assetKind === "image"
  ));
}

export function canApplyCangyuanCurrentContract(settings: Readonly<Record<string, unknown>>, baseUrl: string | undefined, model?: string): boolean {
  const connector = settings.connector;
  return isRecord(connector) && isRecord(connector.submit) && managesCangyuanCurrentTransport(settings, baseUrl, connector as unknown as RestConnectorConfig, model);
}

const officialImageIds = new Set(["gpt-image-2-o", "gpt-image-2.5-flare-o", "gpt-image-2.5-sunburst-o", "gpt-image-2.6-flare-o", "gpt-image-2.6-sunburst-o"]);
export function cangyuanOfficialImagePricing(id: string, group: string, expression: unknown, multiplier: number, checkedAt: string) {
  if (group !== "IMAGE-GPT-OpenAiKey" || !officialImageIds.has(id) || typeof expression !== "string" || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
  const rates = /^tier\("base",tin\/1e6\*(\d+(?:\.\d+)?)[+]iin\/1e6\*(\d+(?:\.\d+)?)[+]iout\/1e6\*(\d+(?:\.\d+)?)\)$/u.exec(expression.replace(/\s/gu, ""));
  if (!rates) return undefined;
  const amount = (i: number) => Number((Number(rates[i]) * multiplier).toPrecision(12));
  return tokenComponentPricing([
    { id: "text-input", label: "文字输入", tokenKind: "input", price: amount(1) },
    { id: "image-input", label: "图片输入", tokenKind: "image_input", price: amount(2) },
    { id: "image-output", label: "图片输出", tokenKind: "image_output", price: amount(3) },
  ], { currency: "CNY", checkedAt, sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", confidence: "exact" });
}

export function cangyuanMuseDirectorPriceLabel(id: string, expression: unknown, multiplier: number): string | undefined {
  if (id !== "mu1-muse-director" || typeof expression !== "string" || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
  const rates = /^tier\("default",img_n\*(\d+(?:\.\d+)?)[+]vs\*(\d+(?:\.\d+)?)\)$/u.exec(expression.replace(/\s/gu, ""));
  if (!rates) return undefined;
  const amount = (i: number) => Number((Number(rates[i]) * multiplier).toPrecision(12));
  if (![amount(1), amount(2)].every(Number.isFinite)) return undefined;
  return `生成图片 ¥${amount(1)}/张 + 成片 ¥${amount(2)}/秒`;
}

export const isCangyuanCurrentImagePriceModel = (id: string): boolean =>
  ["midjourney", "Midjourney-v8.1", "Midjourney-v8.2", "doubao-seedream-5-5-x", "doubao-seedream-5-5", "nano-banana2.1", "gpt-image-2.6-x"].includes(id);

/** Native 5.5 settles on returned pixels and reference count; these rates are
 * deliberately not a flat request total or an output-size guarantee. */
export function cangyuanSeedream55PriceLabel(id: string, expression: unknown, multiplier: number): string | undefined {
  if (id !== "doubao-seedream-5-5-261028" || typeof expression !== "string" || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
  const rates = /^\(img_lo\+img_hi\)>0\?tier\("seedream",img_lo\*(\d+(?:\.\d+)?)\+img_hi\*(\d+(?:\.\d+)?)\+ref\*(\d+(?:\.\d+)?)\):tier\("hold",ref\*(\d+(?:\.\d+)?)\+(\d+(?:\.\d+)?)\*\(param\("layer_decomposition_options\.max_images"\)==nil\?1:param\("layer_decomposition_options\.max_images"\)\)\)$/u.exec(expression.replace(/\s/gu, ""));
  if (!rates || Number(rates[3]) !== Number(rates[4]) || Number(rates[2]) !== Number(rates[5])) return undefined;
  const rate = (index: number) => Number((Number(rates[index]) * multiplier).toPrecision(12));
  if (![rate(1), rate(2), rate(3)].every(Number.isFinite)) return undefined;
  return `≤261万像素 ¥${rate(1)}/张 · >261万像素 ¥${rate(2)}/张 + 参考图 ¥${rate(3)}/张`;
}

/** Parse only published exact billing shapes; never execute supplier expressions. */
export function cangyuanCurrentPricing(id: string, expression: unknown, multiplier: number, checkedAt: string): StructuredModelPricing | undefined {
  if (isCangyuanCurrentImagePriceModel(id) && id !== "gpt-image-2.6-x") {
    if (typeof expression !== "string" || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
    const base = { currency: "CNY", sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", checkedAt, confidence: "exact" as const };
    const rate = (value: string) => Number((Number(value) * multiplier).toPrecision(12));
    if (id === "midjourney") {
      const speedRates = /^\(param\("speed"\)=="turbo"\|\|has\(param\("prompt"\),"--turbo"\)\)\?tier\("turbo",n\*(\d+(?:\.\d+)?)\):\(param\("speed"\)=="fast"\|\|has\(param\("prompt"\),"--fast"\)\)\?tier\("fast",n\*(\d+(?:\.\d+)?)\):tier\("relax",n\*(\d+(?:\.\d+)?)\)$/u.exec(expression.replace(/\s/gu, ""));
      if (speedRates) {
        const [turbo, fast, relax] = speedRates.slice(1).map(rate);
        if (![turbo, fast, relax].every(Number.isFinite)) return undefined;
        return { ...base, kind: "tiered", billingUnit: "request", tiers: [
          { id: "turbo", label: "Turbo", price: turbo!, conditions: [{ parameter: "speed", operator: "equals", value: "turbo" }] },
          { id: "fast", label: "Fast", price: fast!, conditions: [{ parameter: "speed", operator: "equals", value: "fast" }] },
          { id: "relax", label: "Relax", price: relax!, otherwise: true },
        ] };
      }
      // Recognize the previous expression only when reading its original catalog snapshot.
      const template = '(param("hd")==true||param("hd")=="true"||has(param("prompt"),"--hd"))?(!(param("speed")=="fast"||has(param("prompt"),"--fast"))?tier("hd-relax",n*#):tier("hd-fast",n*#)):(!(param("speed")=="fast"||has(param("prompt"),"--fast"))?tier("relax",n*#):tier("fast",n*#))';
      const amounts: number[] = [];
      const actual = expression.replace(/\s/gu, "").replace(/n\*(\d+(?:\.\d+)?)/gu, (_, value: string) => { amounts.push(rate(value)); return "n*#"; });
      if (actual !== template || amounts.length !== 4 || !amounts.every(Number.isFinite)) return undefined;
      const [hdRelax, hdFast, relax, fast] = amounts as [number,number,number,number];
      const hdInputs = [{ parameter: "hd", operator: "equals", value: "true" }, { parameter: "prompt", operator: "contains", value: "--hd" }] as const;
      const fastInputs = [{ parameter: "speed", operator: "equals", value: "fast" }, { parameter: "prompt", operator: "contains", value: "--fast" }] as const;
      return { ...base, kind: "tiered", billingUnit: "request", tiers: [
        ...hdInputs.flatMap((hd,i) => fastInputs.map((speed,j) => ({ id: `hd-fast-${i}-${j}`, label: "HD Fast", price: hdFast, conditionMode: "all" as const, conditions: [hd,speed] }))),
        { id: "hd-relax", label: "HD Relax", price: hdRelax, conditions: hdInputs },
        { id: "fast", label: "标准 Fast", price: fast, conditions: fastInputs },
        { id: "relax", label: "标准 Relax", price: relax, otherwise: true }
      ] };
    }
    if (["doubao-seedream-5-5-x", "doubao-seedream-5-5", "nano-banana2.1"].includes(id)) {
      const match = /^tier\("default",n\*(\d+(?:\.\d+)?)\)$/u.exec(expression.replace(/\s/gu, ""));
      return match && Number.isFinite(rate(match[1]!)) ? { ...base, kind: "per-image", billingUnit: "image", unitAmount: rate(match[1]!) } : undefined;
    }
    const match = /^param\("hd"\)==false\|\|param\("hd"\)=="false"\?tier\("std",(\d+(?:\.\d+)?)\):tier\("hd",(\d+(?:\.\d+)?)\)$/u.exec(expression.replace(/\s/gu, ""));
    return match && Number.isFinite(rate(match[1]!)) && Number.isFinite(rate(match[2]!)) ? { ...base, kind: "tiered", billingUnit: "request",
      tiers: [{ id: "std", label: "标准", price: rate(match[1]!), conditions: [{ parameter: "hd", operator: "equals", value: "false" }] },
        { id: "hd", label: "原生2K", price: rate(match[2]!), otherwise: true }] } : undefined;
  }
  if (["mu1-muse-image", "mu1-muse-video", "mu1-muse-video-20s", "mu1-muse-video-30s", "mu1-muse-video-40s", "mu1-muse-video-50s", "mu1-muse-video-60s"].includes(id)) {
    const match = typeof expression === "string" ? /^tier\("default",\s*n\s*\*\s*(\d+(?:\.\d+)?)\s*\)$/u.exec(expression.trim()) : null;
    if (!match || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
    const price = Number((Number(match[1]) * multiplier).toPrecision(12));
    if (!Number.isFinite(price)) return undefined;
    return { kind: "tiered", currency: "CNY", billingUnit: id === "mu1-muse-image" ? "image" : "request",
      tiers: [{ id: "default", label: "default", price, otherwise: true }], sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", checkedAt, confidence: "exact" };
  }
  if (id === "gemini-nano-banana-3" && typeof expression === "string" && expression.length <= 4096) {
    // This exact SKU uses img_n for output count. Other models may charge for input images.
    const normalized = expression.replace(/\bimg_n\b/gu, "n");
    const pricing = mediaExpressionPricing(normalized, { checkedAt, currency: "CNY", multiplier,
      unit: "image", sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing" });
    return pricing?.billingUnit === "image" ? pricing : undefined;
  }
  if (id === "gemini-nano-banana-2.1") {
    const expected = 'has(param("quality"), "4k") || has(param("quality"), "4K") ? tier("4k", n * 0.10) : has(param("quality"), "2k") || has(param("quality"), "2K") ? tier("2k", n * 0.08) : tier("1k", n * 0.06)';
    const canonical = (s: string) => s.replace(/\s/gu, "").replace(/n\*(\d+(?:\.\d+)?)/gu, (_, v: string) => `n*${Number(v)}`);
    if (typeof expression !== "string" || canonical(expression) !== canonical(expected) || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
    return { kind: "tiered", currency: "CNY", billingUnit: "image", sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", checkedAt, confidence: "exact",
      tiers: ["4k", "2k"].map<StructuredPriceTier>((value, i) => ({ id: value, label: value, price: Number(((i === 0 ? 0.1 : 0.08) * multiplier).toPrecision(12)),
        conditions: [{ parameter: "quality", operator: "contains" as const, value }], conditionMode: "all" as const })).concat([{ id: "1k", label: "1k", price: Number((0.06 * multiplier).toPrecision(12)), otherwise: true } as StructuredPriceTier]) };
  }
  if (!id.endsWith("-x") || typeof expression !== "string" || expression.length > 4096) return undefined;
  const rates = new Map([...expression.matchAll(/tier\("([^"\\]+)",\s*n\s*\*\s*(\d+(?:\.\d+)?)\)/gu)].map(m => [m[1]!, Number(m[2])]));
  const clean = expression.replace(/\s/gu, "");
  const tier = (label: string) => `tier("${label}",n*${rates.get(label)})`;
  let expected: string;
  const tiers: StructuredPriceTier[] = [];
  const condition = (parameter: string, value: string) => ({ parameter, operator: "equals" as const, value });
  const push = (label: string, conditions?: StructuredPriceTier["conditions"]) => {
    const raw = rates.get(label); if (raw === undefined) return;
    tiers.push({ id: `${label}-${tiers.length}`, label, price: Number((raw * multiplier).toPrecision(12)),
      ...(conditions ? { conditions, conditionMode: "all" as const } : { otherwise: true }) });
  };
  if (id === "gpt-image-2-x") {
    expected = ["4k", "2k", "1k"].map(k => `param("tier")=="${k}"?${tier(k)}:`).join("") + tier("web");
    for (const k of ["4k", "2k", "1k"]) push(k, [condition("tier", k)]);
    push("web");
  } else if (id === "gpt-image-2.5-x" || id === "gpt-image-2.6-x") {
    const branch = (series: string) => ["4k", "2k", "1k"].map(k => `param("tier")=="${k}"?((param("quality")=="xhigh"||param("quality")=="max")?${tier(`${series} ${k} xhigh`)}:${tier(`${series} ${k}`)}):`).join("") + tier(`${series} web`);
    expected = `param("series")=="flare"?(${branch("flare")}):(${branch("sunburst")})`;
    for (const series of ["flare", "sunburst"]) {
      for (const k of ["4k", "2k", "1k"]) {
        for (const quality of ["xhigh", "max"]) push(`${series} ${k} xhigh`, [condition("series", series), condition("tier", k), condition("quality", quality)]);
        push(`${series} ${k}`, [condition("series", series), condition("tier", k)]);
      }
      push(`${series} web`, [condition("series", series)]);
    }
  } else return undefined;
  // Numeric literals such as 0.40 and 0.4 are equivalent. Preserve all syntax around them.
  const canonical = (s: string) => s.replace(/\s/gu, "").replace(/n\*(\d+(?:\.\d+)?)/gu, (_, v: string) => `n*${Number(v)}`);
  if (canonical(clean) !== canonical(expected) || !Number.isFinite(multiplier) || multiplier < 0) return undefined;
  return { kind: "tiered", currency: "CNY", billingUnit: "image", tiers, checkedAt,
    sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", confidence: "exact" };
}
