import { decideGenerationOperation } from "@super-canvas/core";
import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import { validateModelParameters } from "@super-canvas/providers/cli-contracts";
import { parameterDescriptorsForValues, parameterValueForModel } from "../../../lib/model-parameters";
import { parametersForResolutionTierChange } from "../../../lib/model-resolution-family";
import { nativeImageResolutionControl } from "../../../lib/native-image-resolution";

export type ImageTier = "1K" | "2K" | "4K";
const TIERS: readonly ImageTier[] = ["1K", "2K", "4K"];
const tier = (value: unknown): ImageTier | undefined => TIERS.find(item => item === String(value ?? "").toUpperCase());

export interface ImageTierContext {
  /** All descriptors must come from this one current connection's resolved inventory. */
  connectionIdentity: string;
  provider: string;
  models: readonly ModelDescriptor[];
  selected?: ModelDescriptor | null;
  parameters: Readonly<Record<string, unknown>>;
  operation: ProviderOperation;
}

export interface ImageModelTierChoice {
  tier: ImageTier;
  model: ModelDescriptor;
}

/** UI intent only. The edit owner flushes drafts and re-reads current parameters. */
export interface ImageResolutionModelSelection {
  targetModelId: string;
  expectedModelId: string;
  expectedConnectionIdentity: string;
}

/** An ID suffix locates siblings; a current exact contract must also fix its tier. */
export function declaredFixedImageTier(model: ModelDescriptor | null | undefined): ImageTier | undefined {
  if (!model) return undefined;
  const fixed = tier(model.metadata?.imageFixedResolution);
  if (fixed) return fixed;
  const groupTiers = model.metadata?.imageResolutionTiers;
  if (model.metadata?.imageResolutionTierSource === "official-key-group" && Array.isArray(groupTiers) && groupTiers.length === 1) return tier(groupTiers[0]);
  if (model.metadata?.imageSizeContract === "group-1k-only") return "1K";
  const supported = model.metadata?.imageSupportedResolutions;
  if (Array.isArray(supported) && supported.length === 1) {
    const only = tier(supported[0]);
    const unsupported = [model.metadata?.imageUnsupportedResolutions, model.metadata?.unsupportedResolutions]
      .flatMap(value => Array.isArray(value) ? value.map(tier).filter(Boolean) : []);
    const fixedMode = ["fixed-model-tier", "fixed-model-tier-and-ratio"].includes(String(model.metadata?.imageResolutionMode));
    if (only && (fixedMode || model.metadata?.exclusiveResolutions === true || TIERS.every(value => value === only || unsupported.includes(value)))) return only;
  }
  return undefined;
}

function fixedFamily(model: ModelDescriptor | null | undefined) {
  const fixed = declaredFixedImageTier(model);
  const match = model && /^(.+)-(1k|2k|4k)$/iu.exec(model.id);
  return fixed && match && fixed === match[2]!.toUpperCase()
    ? { family: match[1]!.toLowerCase(), tier: fixed } : undefined;
}

function sameRoute(a: ModelDescriptor, b: ModelDescriptor): boolean {
  // The connection scope owns absent row facts. Conflicting row facts never merge.
  return ["supplier", "supplierId", "supplierSourceId", "modelGroup", "accountKeyGroupId", "protocol"].every(key =>
    a.metadata?.[key] === undefined || b.metadata?.[key] === undefined || a.metadata[key] === b.metadata[key]);
}

function acceptsOperation(model: ModelDescriptor, operation: ProviderOperation): boolean {
  if (model.metadata?.canvasRunnable === false) return false;
  const decision = decideGenerationOperation({ nodeType: "image-generation", hasImageInput: operation === "image.edit",
    declaredOperations: model.operations, metadata: model.metadata });
  return decision.declaration !== "not_declared";
}

/** Three distinct tier contracts; no synthetic size_tier or unproved automatic option. */
export function imageTierPresentation(context: ImageTierContext): {
  kind: "model" | "parameter" | "fixed" | "none";
  choices: readonly ImageModelTierChoice[];
  fixedTier?: ImageTier;
} {
  const current = context.selected;
  if (!current || !context.connectionIdentity || !context.operation.startsWith("image.")) return { kind: "none", choices: [] };
  const family = fixedFamily(current);
  const choices = family ? TIERS.flatMap(value => {
    const candidates = context.models.filter(model => {
      const candidate = fixedFamily(model);
      return candidate?.family === family.family && candidate.tier === value && sameRoute(current, model) && acceptsOperation(model, context.operation);
    });
    // Ambiguous inventory rows must not pick a route on the user's behalf.
    return candidates.length === 1 ? [{ tier: value, model: candidates[0]! }] : [];
  }) : [];
  if (choices.length > 1 && choices.some(choice => choice.model.id === current.id)) return { kind: "model", choices };
  const fixedTier = declaredFixedImageTier(current);
  if (fixedTier) return { kind: "fixed", choices: [], fixedTier };
  const descriptors = parameterDescriptorsForValues("image-generation", context.provider, current, context.parameters, context.operation);
  const native = nativeImageResolutionControl(descriptors, current);
  if (native?.resolution.key === "__fixed_resolution") return { kind: "fixed", choices: [] };
  return { kind: descriptors.some(item => item.control === "dimensions") || Boolean(native) ? "parameter" : "none", choices: [] };
}

export interface ImageResolutionModelPlan {
  modelId: string;
  parameters: Record<string, unknown>;
  changedKeys: string[];
  /** Existing values that the target descriptor rejects stay saved, never silently reset. */
  retainedIssueKeys: string[];
}

/** Re-run with the latest store parameters immediately before one S1 edit. No I/O or defaults reset. */
export function planImageResolutionModelChange(input: Omit<ImageTierContext, "selected"> & {
  expectedConnectionIdentity?: string;
  expectedModelId?: string;
  currentModelId: string;
  targetModelId: string;
}): ImageResolutionModelPlan | null {
  if (input.expectedConnectionIdentity !== undefined && input.expectedConnectionIdentity !== input.connectionIdentity) return null;
  if (input.expectedModelId !== undefined && input.expectedModelId !== input.currentModelId) return null;
  if (input.currentModelId === input.targetModelId) return null;
  const currentRows = input.models.filter(model => model.id === input.currentModelId);
  if (currentRows.length !== 1) return null;
  const current = currentRows[0];
  const presentation = imageTierPresentation({ ...input, selected: current });
  const choice = presentation.kind === "model" ? presentation.choices.find(item => item.model.id === input.targetModelId) : undefined;
  if (!choice || !current) return null;
  const targetDescriptors = parameterDescriptorsForValues("image-generation", input.provider, choice.model, input.parameters, input.operation);
  const sizeChanges = parametersForResolutionTierChange({ ...choice.model, parameters: targetDescriptors }, input.parameters, choice.tier);
  // An independent W/H entry is not a low-tier preset to be rounded away.
  const sourceSize = input.parameters.size;
  const sourceSizeDescriptor = current.parameters?.find(descriptor => descriptor.key === "size");
  if (sourceSize !== undefined && sourceSize !== "auto" &&
      !sourceSizeDescriptor?.options?.some(option => option.value === sourceSize)) delete sizeChanges.size;
  // A model-ID tier does not automatically grant a size_tier request field.
  if (input.parameters.size_tier === undefined && !choice.model.metadata?.imageUserSizePresets &&
      !choice.model.parameters?.some(descriptor => descriptor.key === "size_tier")) delete sizeChanges.size_tier;
  const tierKey = choice.model.metadata?.imageResolutionTierParameter ?? choice.model.metadata?.imageNativeResolutionParameter;
  const tierDescriptor = typeof tierKey === "string" && tierKey !== "size"
    ? choice.model.parameters?.find(descriptor => descriptor.key === tierKey) : undefined;
  const tierOption = tierDescriptor?.options?.find(option => tier(option.value) === choice.tier);
  if (tierDescriptor && tierOption && input.parameters[tierDescriptor.key] !== undefined) sizeChanges[tierDescriptor.key] = tierOption.value;
  const parameters = { ...input.parameters, ...sizeChanges };
  const descriptors = parameterDescriptorsForValues("image-generation", input.provider, choice.model, parameters, input.operation);
  const values = Object.fromEntries(descriptors.map(descriptor => [descriptor.key,
    parameterValueForModel(choice.model, parameters, descriptor.key) ?? descriptor.default]));
  const issues = validateModelParameters({ ...choice.model, parameters: descriptors }, values, input.operation).issues;
  const issueKeys = [...new Set(issues.map(issue => issue.path.replace(/^parameters\./u, "").split(/[.[]/u)[0]!))];
  // Switching a tier may retain an existing invalid value, but must not create one.
  if (issueKeys.some(key => JSON.stringify(input.parameters[key]) !== JSON.stringify(parameters[key]))) return null;
  return {
    modelId: choice.model.id,
    parameters,
    changedKeys: [...new Set([...Object.keys(input.parameters), ...Object.keys(parameters)])]
      .filter(key => JSON.stringify(input.parameters[key]) !== JSON.stringify(parameters[key])),
    retainedIssueKeys: issueKeys
      .filter(key => input.parameters[key] !== undefined && JSON.stringify(input.parameters[key]) === JSON.stringify(parameters[key])),
  };
}
