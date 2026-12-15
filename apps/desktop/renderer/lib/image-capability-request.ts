import type { ImageCapabilityEvidence } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { evaluateImageParameters } from "@super-canvas/providers/image-parameter-contract";

/** Only explicit exclusions/conflicts block existing nodes. Unknown controls remain editable. */
export function imageCapabilityRequestError(
  model: ModelDescriptor,
  parameters: Record<string, unknown>,
): string | null {
  const entries = model.metadata?.imageCapabilityEvidence as
    ImageCapabilityEvidence[] | undefined;
  if (!Array.isArray(entries)) return null;
  // The very same contract drives the panel and price. Do not guess a
  // resolution from the area of an arbitrary user-entered size.
  const resolved = evaluateImageParameters(model, parameters);
  const tier = [resolved.resolutionTier, resolved.pricingParameters.resolution,
    parameters.size_tier, parameters.resolution, parameters.size, parameters.image_size, parameters.imageSize]
    .find((value): value is string => typeof value === "string" && /^[124]k$/iu.test(value))?.toUpperCase();
  if (!tier) return null;
  const blocked = entries.find(
    (item) =>
      item.resolution === tier &&
      ["unsupported", "conflict"].includes(item.status),
  );
  return blocked
    ? `${tier} 在当前分组${blocked.status === "conflict" ? "的说明存在冲突，需要核对" : "不受支持"}，请重新选择分辨率。已有节点参数仍保留。`
    : null;
}
