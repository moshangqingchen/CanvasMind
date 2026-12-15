import type { ModelDescriptor, ModelParameterDescriptor, ValidationIssue } from "@super-canvas/providers";
import { modelParameterAliases, parameterValueForModel } from "../../../lib/model-parameters";

export const IMAGE_COMMON_PARAMETER_KEYS = new Set(["size", "size_tier", "resolution", "image_size", "imageSize", "output_resolution", "tier", "series", "aspect_ratio", "aspectRatio", "ratio", "quality", "image_quality", "output_quality", "n", "count", "batch_size"]);
const topazCommonKeys = new Set(["topaz_model", "upscale_factor"]);

export function isCommonImageParameter(key: string, model?: ModelDescriptor | null): boolean {
  return model?.metadata?.topazPostProcessing === true ? topazCommonKeys.has(key) : IMAGE_COMMON_PARAMETER_KEYS.has(key);
}

/** A value/default comparison, never a rewrite or a guess at a provider's default. */
export function advancedParameterSummary(input: {
  model?: ModelDescriptor | null;
  descriptors: readonly ModelParameterDescriptor[];
  parameters: Readonly<Record<string, unknown>>;
  issues: readonly Pick<ValidationIssue, "path">[];
  customSize?: boolean;
}): { changedKeys: string[]; issueKeys: string[]; summary: string; attentionKey?: string } {
  const aliases = modelParameterAliases(input.model);
  const canonical = (key: string) => aliases.find(([, values]) => values.includes(key))?.[0] ?? key;
  const keys = new Set(Object.keys(input.parameters).filter(key => input.parameters[key] !== undefined && !isCommonImageParameter(canonical(key), input.model)));
  if (input.customSize && input.parameters.size !== undefined) keys.add("size");
  const changedKeys = [...keys].filter(key => {
    const descriptor = input.descriptors.find(item => item.key === canonical(key));
    const value = parameterValueForModel(input.model, input.parameters, canonical(key));
    return descriptor?.default === undefined ? value !== undefined && value !== "" : JSON.stringify(value) !== JSON.stringify(descriptor.default);
  }).sort();
  const issueKeys = [...new Set(input.issues.map(issue => issue.path.replace(/^parameters\./u, "").split(/[.[]/u)[0]!))].sort();
  const summary = `高级设置${changedKeys.length ? ` · 已改 ${changedKeys.length} 项` : ""}${issueKeys.length ? ` · ${issueKeys.length} 项需核对` : ""}`;
  return { changedKeys, issueKeys, summary,
    ...(changedKeys.length || issueKeys.length ? { attentionKey: JSON.stringify([changedKeys, issueKeys]) } : {}) };
}
