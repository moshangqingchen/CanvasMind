import type { ModelDescriptor } from "@super-canvas/providers";

export type ModelResolutionTier = "1K" | "2K" | "4K";

function fixedTier(model: ModelDescriptor | null | undefined) {
  if (!model?.operations.some((o) => o.startsWith("image."))) return undefined;
  const match = /^(.+)-(1k|2k|4k)$/iu.exec(model.id);
  return match
    ? {
        family: match[1]!.toLowerCase(),
        tier: match[2]!.toUpperCase() as ModelResolutionTier,
      }
    : undefined;
}

function ratio(value: unknown): number | undefined {
  const m = /^(\d+(?:\.\d+)?)\s*[:x]\s*(\d+(?:\.\d+)?)$/iu.exec(
    String(value ?? ""),
  );
  return m && Number(m[1]) > 0 && Number(m[2]) > 0
    ? Number(m[1]) / Number(m[2])
    : undefined;
}

/** Return only size/shape overrides; normal model switching supplies new defaults. */
export function parametersForResolutionModelChange(
  current: ModelDescriptor | null | undefined,
  next: ModelDescriptor | null | undefined,
  parameters: Readonly<Record<string, unknown>>,
): Record<string, unknown> | undefined {
  const from = fixedTier(current),
    to = fixedTier(next);
  if (!from || !to || from.family !== to.family || !next) return undefined;
  return parametersForResolutionTierChange(next, parameters, to.tier);
}

/** Geometry only. The caller must already establish the exact destination tier/route. */
export function parametersForResolutionTierChange(
  next: ModelDescriptor,
  parameters: Readonly<Record<string, unknown>>,
  targetTier: ModelResolutionTier,
): Record<string, unknown> {
  const shapeKeys = ["aspect_ratio", "aspectRatio", "ratio"];
  const source =
    parameters.size ??
    shapeKeys.map((k) => parameters[k]).find((v) => v !== undefined);
  const shape = ratio(source);
  const size = next.parameters?.find((p) => p.key === "size");
  const aspect = next.parameters?.find((p) => shapeKeys.includes(p.key));
  const target = size ?? aspect;
  const options = target?.options ?? [];
  const auto = source === undefined || source === "auto";
  if (auto && options.some((o) => o.value === "auto")) {
    return {
      [target!.key]: "auto",
      ...(size?.control === "dimensions" ? { size_tier: targetTier } : {}),
    };
  }
  if (!shape) return {};
  // Open size controls can contain presets from multiple tiers. A fixed-model
  // shortcut must choose pixels from its destination tier, even if another
  // tier contains a closer rounding of the previous aspect ratio.
  const tierOptions = size?.control === "dimensions"
    ? options.filter(option => new RegExp(`(?:^|[^A-Z0-9])${targetTier}(?:[^A-Z0-9]|$)`, "iu").test(option.label))
    : [];
  const concrete = (tierOptions.length ? tierOptions : options).filter((o) => ratio(o.value) !== undefined);
  const closest = concrete.reduce<(typeof concrete)[number] | undefined>(
    (best, option) =>
      !best ||
      Math.abs(Math.log(ratio(option.value)! / shape)) <
        Math.abs(Math.log(ratio(best.value)! / shape))
        ? option
        : best,
    undefined,
  );
  return closest && target
    ? {
        [target.key]: closest.value,
        ...(size?.control === "dimensions" ? { size_tier: targetTier } : {}),
      }
    : {};
}
