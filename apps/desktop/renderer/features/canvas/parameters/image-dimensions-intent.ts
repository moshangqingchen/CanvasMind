import type { ModelParameterDescriptor } from "@super-canvas/providers";
import type { GenerationNodeType } from "../../../lib/graph-ui";
import { coerceParameterInput, usesSecureSeedreamSizePrecedence } from "../../../lib/model-parameters";
import { setParameterValueWithSizeExclusivity, syncUserImageNativeTier, hasIndependentImageTier, usesCangyuanQualityTier,
  type SizeAspectRatioContext, type ResolutionTierShortcut } from "./parameter-rules";

/** One explicit size edit, shared by the control and its candidate quote.
 * Preserves the existing alias, independent-size and exact supplier rules. */
export function imageDimensionsIntent(parameters: Record<string, unknown>, descriptor: ModelParameterDescriptor,
  context: SizeAspectRatioContext, nodeType: GenerationNodeType, raw: string, tier?: ResolutionTierShortcut["label"] | null) {
  let next = setParameterValueWithSizeExclusivity(parameters, descriptor.key, coerceParameterInput(descriptor, raw, nodeType), context);
  if (context.model?.metadata?.imageUserSizePresets) {
    if (tier) next.size_tier = tier;
    else delete next.size_tier;
    const chosen = descriptor.options?.find(option => String(option.value) === raw);
    const ratio = chosen?.label.match(/\d+\s*:\s*\d+/u)?.[0]?.replaceAll(" ", "");
    for (const key of ["aspect_ratio", "aspectRatio", "ratio"]) {
      if (parameters[key] !== undefined && !usesSecureSeedreamSizePrecedence(context.model)) {
        if (ratio) next[key] = ratio;
        else delete next[key];
      }
    }
    // The exact W/H and billed quality are separate supplier fields.
    if (!usesCangyuanQualityTier(context.model)) next = syncUserImageNativeTier(context.model, next, tier ?? null);
  } else if (!hasIndependentImageTier(context.model)) {
    if (context.model?.metadata?.imageOpenSizePreferences === true) {
      if (tier !== undefined && tier !== null) next.size_tier = tier;
    } else if (descriptor.control === "select" || tier === null) delete next.size_tier;
    else if (tier !== undefined) next.size_tier = tier;
  }
  return next;
}
