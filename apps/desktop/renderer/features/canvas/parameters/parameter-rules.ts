import type { ModelDescriptor, ModelParameterDescriptor, ModelParameterValue, ProviderOperation, ValidationIssue } from "@super-canvas/providers";
import { isExactSizeParameterDescriptor, setParameterValue } from "../../../lib/model-parameters";
import { isImageRatioParameter } from "../../../lib/native-image-resolution";
import { confirmedVideoParameterDefault } from "../../../lib/video-duration-control";

export function controlId(nodeId: string, key: string) {
  return `node-parameter-${nodeId}-${key.replace(/[^a-z0-9_-]/giu, "-")}`;
}

export function dimensionParts(value: unknown): [string, string] {
  const match = /^(\d*)x(\d*)$/iu.exec(String(value ?? "").trim());
  return match ? [match[1]!, match[2]!] : ["", ""];
}

export const RESOLUTION_TIER_LABELS = ["1K", "2K", "4K"] as const;

export interface ResolutionTierShortcut {
  readonly label: (typeof RESOLUTION_TIER_LABELS)[number];
  /** First matching descriptor option, used when the shortcut is clicked. */
  readonly value: string;
  /** Every exact descriptor size belonging to this tier, used for active state. */
  readonly values: readonly string[];
}

export function canonicalDimension(value: unknown): string | undefined {
  const [width, height] = dimensionParts(value);
  if (!width || !height) return undefined;
  return `${Number(width)}x${Number(height)}`;
}

export function resolutionTierFromLabel(
  label: string,
): ResolutionTierShortcut["label"] | undefined {
  const normalized = label.toUpperCase();
  return RESOLUTION_TIER_LABELS.find((tier) => {
    if (new RegExp(`非\\s*${tier}`, "iu").test(normalized)) return false;
    return new RegExp(`(^|[^A-Z0-9])${tier}([^A-Z0-9]|$)`, "u").test(
      normalized,
    );
  });
}

export function resolutionTierShortcuts(
  descriptor: ModelParameterDescriptor,
): readonly ResolutionTierShortcut[] {
  const shortcuts: Array<ResolutionTierShortcut | undefined> =
    RESOLUTION_TIER_LABELS.map((label) => {
      const values = (descriptor.options ?? []).flatMap((option) => {
        if (resolutionTierFromLabel(option.label) !== label) return [];
        const value = canonicalDimension(option.value);
        return value ? [value] : [];
      });
      return values.length > 0
        ? { label, value: values[0]!, values }
        : undefined;
    });
  return shortcuts.filter(
    (shortcut): shortcut is ResolutionTierShortcut => shortcut !== undefined,
  );
}

/** Preserve the chosen shape when moving to another resolution budget. */
export function sizeOnTierChange(
  descriptor: ModelParameterDescriptor,
  value: unknown,
  tier: ResolutionTierShortcut["label"],
  exactPreference?: { ratio?: unknown },
): string {
  if (String(value ?? "auto").toLowerCase() === "auto") return "auto";
  const current = descriptor.options?.find(
    (o) => String(o.value) === String(value),
  );
  const explicitRatio = typeof exactPreference?.ratio === "string" && /^\d+:\d+$/u.test(exactPreference.ratio) ? exactPreference.ratio : undefined;
  const ratioLabel = explicitRatio ?? current?.label.match(/\d+\s*:\s*\d+/u)?.[0];
  const options = resolutionOptionsForTier(descriptor, tier).filter((o) =>
    canonicalDimension(o.value),
  );
  const matching =
    ratioLabel &&
    options.find((o) => o.label.match(/\d+\s*:\s*\d+/u)?.[0] === ratioLabel);
  if (matching) return String(matching.value);
  if (exactPreference) return String(value);
  const [width, height] = dimensionParts(value).map(Number);
  if (!width || !height || !options.length) return "auto";
  const closest = options.reduce((best, option) => {
    const distance = (v: unknown) => {
      const [w, h] = dimensionParts(v).map(Number);
      return Math.abs(Math.log(w! / h! / (width / height)));
    };
    return distance(option.value) < distance(best.value) ? option : best;
  });
  return String(closest.value);
}

export function resolutionTierForValue(
  shortcuts: readonly ResolutionTierShortcut[],
  value: unknown,
): ResolutionTierShortcut["label"] | undefined {
  const current = canonicalDimension(value);
  return current
    ? shortcuts.find((shortcut) => shortcut.values.includes(current))?.label
    : undefined;
}

export function activeResolutionTierForValue(
  shortcuts: readonly ResolutionTierShortcut[],
  value: unknown,
  savedTier: unknown,
): ResolutionTierShortcut["label"] | undefined {
  if (String(value).toLowerCase() !== "auto")
    return resolutionTierForValue(shortcuts, value);
  const normalizedTier = String(savedTier ?? "").toUpperCase();
  return shortcuts.find((shortcut) => shortcut.label === normalizedTier)?.label;
}

/** Keep the supplier's declared tier spelling and automatic mode on the wire. */
export function syncUserImageNativeTier(
  model: Pick<ModelDescriptor, "metadata" | "parameters"> | null | undefined,
  parameters: Readonly<Record<string, unknown>>,
  tier: ResolutionTierShortcut["label"] | null,
): Record<string, unknown> {
  const next = { ...parameters };
  const aliases = model?.metadata?.imageLegacyResolutionTierKeys;
  if (Array.isArray(aliases)) for (const alias of aliases) {
    if (typeof alias !== "string" || !Object.hasOwn(next, alias)) continue;
    if (tier) next[alias] = tier;
    else delete next[alias];
  }
  const key = model?.metadata?.imageResolutionTierParameter ?? model?.metadata?.imageNativeResolutionParameter;
  if (typeof key !== "string" || key === "size" || key === "size_tier") return next;
  const descriptor = model?.parameters?.find(parameter => parameter.key === key);
  if (!descriptor) return next;
  const option = descriptor.options?.find(item => tier
    ? String(item.value).toUpperCase() === tier
    : ["auto", "web"].includes(String(item.value).toLowerCase()));
  if (option) next[key] = option.value;
  else if (tier && !descriptor.options?.length) next[key] = tier;
  return next;
}

export function resolutionOptionsForTier(
  descriptor: ModelParameterDescriptor,
  tier: ResolutionTierShortcut["label"] | undefined,
) {
  const options = descriptor.options ?? [];
  return tier
    ? options.filter(
        (option) =>
          String(option.value) === "auto" ||
          resolutionTierFromLabel(option.label) === tier,
      )
    : options;
}

export function shouldUseUnifiedResolutionControl(
  descriptors: readonly ModelParameterDescriptor[],
  parameters: Readonly<Record<string, unknown>>,
): boolean {
  const dimensions = descriptors.find(
    (descriptor) =>
      descriptor.key === "size" && descriptor.control === "dimensions",
  );
  if (!dimensions || resolutionTierShortcuts(dimensions).length === 0)
    return false;
  // A legacy node may contain only aspect_ratio. Keep its old control visible
  // until the user selects an exact/automatic size, then use the unified UI.
  const ratioKey = descriptors.find(isImageRatioParameter)?.key;
  return parameters.size !== undefined || !ratioKey || parameters[ratioKey] === undefined;
}

export interface SizeAspectRatioContext {
  hasSizeControl: boolean;
  hasAspectRatioControl: boolean;
  defaultAspectRatio?: ModelParameterValue;
  aspectRatioKey?: string;
  model?: Pick<ModelDescriptor, "metadata" | "parameters"> | null;
}

/**
 * Keeps the provider's exact-size and aspect-ratio inputs mutually exclusive,
 * regardless of whether `size` is rendered as text, select, or dimensions.
 */
export function usesCangyuanQualityTier(model?: SizeAspectRatioContext["model"]): boolean {
  return model?.metadata?.imageNativeResolutionParameter === "quality" &&
    ["gemini-nano-banana-3", "doubao-seedream-5-0-pro"].includes(String(model.metadata.cangyuanCurrentContract));
}

export function hasIndependentImageTier(model?: SizeAspectRatioContext["model"]): boolean {
  if (model?.metadata?.imageUserSizePresets) return false;
  return Boolean(((model?.metadata?.imageNativeParameterContract === true || model?.metadata?.mikotoImageContract === true || model?.metadata?.pdogImageProtocol === 1 || model?.metadata?.imageApplicationOnlyResolution === true) && model.metadata.imageResolutionTierParameter === "size_tier") ||
    (model?.metadata?.tk1688ImageSizeContract === 2 && model.metadata.imageResolutionTierParameter === "resolution"));
}

/** This combination is stamped only by the exact Genimage official native route. */
export function isGenimageNativeImageContractModel(model: ModelDescriptor | null | undefined): boolean {
  const contracts: Readonly<Record<string, string>> = {
    "gemini-3-pro-image-preview": "declared-tiers",
    "gemini-3.1-flash-image-preview": "declared-tiers",
    "gemini-2.5-flash-image": "omit-size",
    "gemini-3.1-flash-lite-image": "open-size",
    "gemini-nano-banana-2.1": "open-size",
  };
  const coverage = model?.metadata?.imageContractParameterCoverage;
  const exactNativeCoverage = coverage === "exact-full-id-description-and-linked-native-schema" ||
    (coverage === "native-fields-with-user-application-presets" && contracts[model?.id ?? ""] === "open-size" &&
      model?.metadata?.imageUserNativeSizePresets === true && model.metadata.imageUserNativeSizePresetSource === "user-request");
  return Boolean(model && model.metadata?.source !== "manual" && model.metadata?.source !== "paid-test" &&
    model.metadata?.protocolEvidence !== "paid-test" && model.metadata?.imageNativeParameterContract === true &&
    model.metadata.bananaProtocolVersion === 1 && model.metadata.protocol === "gemini-generate-content" &&
    exactNativeCoverage &&
    model.metadata.documentationUrl === "https://docs.newapi.ai/zh/docs/api/ai-model/images/gemini/geminirelayv1beta-383837589" &&
    contracts[model.id] !== undefined && model.metadata.imageSizeFieldContract === contracts[model.id]);
}

export function undeclaredGenimageNativeImageParameterKeys(model: ModelDescriptor | null | undefined, parameters: Readonly<Record<string, unknown>>): string[] {
  if (!isGenimageNativeImageContractModel(model)) return [];
  const declared = ["aspect_ratio", "aspectRatio", "ratio", "image_size", "imageSize", "resolution", "size_tier", "size", "n"];
  // The adapter checks key presence, including empty/auto unknown values.
  // Keep every saved alias; only an explicit clear action removes an extra key.
  return Object.keys(parameters).filter(key => !declared.includes(key));
}

export function undeclaredCOpenImageParameterKeys(model: ModelDescriptor | undefined, parameters: Readonly<Record<string, unknown>>, operation?: ProviderOperation): string[] {
  if (model?.metadata?.cOpenImageContract !== 1 || model.metadata.imageAdditionalFieldContract !== "not-declared-in-exact-supplier-material") return [];
  const measured = model.metadata.imageMeasuredAdditionalFields as Readonly<Record<string, unknown>> | undefined;
  const exactMeasuredPng = operation === "image.generate" && measured?.operation === "image.generate" &&
    measured.origin === "https://api.hangzhale.com" && measured.officialGroupId === "75" && measured.fullModelId === model.id &&
    ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"].includes(model.id) &&
    measured.source === "same-exact-identity-original-transparent-png-evidence" &&
    measured.background === "transparent" && measured.output_format === "png" &&
    parameters.background === "transparent" && parameters.output_format === "png";
  return ["output_format", "output_compression", "background", "moderation", "user"].filter(key =>
    !(exactMeasuredPng && ["background", "output_format"].includes(key)) && parameters[key] !== undefined && parameters[key] !== "" && parameters[key] !== "auto");
}

export function setParameterValueWithSizeExclusivity(
  parameters: Readonly<Record<string, unknown>>,
  key: string,
  value: ModelParameterValue | undefined,
  context: SizeAspectRatioContext,
): Record<string, unknown> {
  const next = setParameterValue(parameters, key, value, context.model);
  const aspectRatioKey = context.aspectRatioKey ?? "aspect_ratio";
  // This supplier's tier selection has no published pixel/ratio mapping.
  // Editing W/H retains both preferences; only size is sent on the wire.
  if (context.model?.metadata?.imageOpenSizePreferences === true || hasIndependentImageTier(context.model)) return next;

  if (key === "size" && context.hasSizeControl && context.hasAspectRatioControl && aspectRatioKey !== "size") {
    if (value === undefined) {
      const restored = setParameterValue(
        next,
        aspectRatioKey,
        context.defaultAspectRatio,
      );
      delete restored.size_tier;
      return restored;
    }
    delete next[aspectRatioKey];
  }

  if (key === aspectRatioKey && value !== undefined && context.hasSizeControl && aspectRatioKey !== "size") {
    delete next.size;
    delete next.size_tier;
  }

  return next;
}

export function savedSelectValueMissingFromDescriptor(
  descriptor: ModelParameterDescriptor,
  value: unknown,
): boolean {
  return (
    descriptor.control === "select" &&
    value !== "" &&
    value !== undefined &&
    !(descriptor.options ?? []).some(
      (option) => String(option.value) === String(value),
    )
  );
}

export function parameterDataValue(value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (Array.isArray(value)) return `数组（${value.length} 项）`;
  if (typeof value === "object") return "对象";
  return String(value);
}

/** Saved values and this model's contract data replace editor verdicts.
 * The validator and adapter still decide whether an actual request is legal.
 */
export function parameterIssueFacts(
  issues: readonly Pick<ValidationIssue, "path">[],
  descriptors: readonly ModelParameterDescriptor[],
  parameters: Readonly<Record<string, unknown>>,
  model?: Pick<ModelDescriptor, "metadata"> | null,
): string[] {
  return [...new Set(issues.map(issue => issue.path.replace(/^parameters\./u, "")))].map(key => {
    const descriptor = descriptors.find(item => item.key === key);
    const duration = ["duration", "seconds", "duration_seconds"].includes(key);
    const conditional = model?.metadata?.durationMaxByResolution;
    const resolution = parameters.resolution ?? descriptors.find(item => item.key === "resolution")?.default;
    const conditionalMax = conditional && typeof conditional === "object" && !Array.isArray(conditional)
      ? (conditional as Record<string, unknown>)[String(resolution)] : undefined;
    const rangeMissing = duration && model?.metadata?.durationRangeUnverified === true &&
      !(typeof conditionalMax === "number" && Number.isFinite(conditionalMax)) ||
      ["resolution", "size_tier", "image_size"].includes(key) && model?.metadata?.resolutionRangeUnverified === true;
    const unit = duration ? " 秒" : "";
    let range = "—";
    if (descriptor && !rangeMissing) {
      const choices = descriptor.options?.map(option => option.label === String(option.value)
        ? option.label : `${option.label}（${String(option.value)}）`).join(" / ");
      const minimum = typeof descriptor.min === "number" && Number.isFinite(descriptor.min) ? descriptor.min : undefined;
      const maximum = typeof descriptor.max === "number" && Number.isFinite(descriptor.max) ? descriptor.max : undefined;
      const bounds = minimum !== undefined && maximum !== undefined ? `${minimum}–${maximum}${unit}`
        : minimum !== undefined ? `≥ ${minimum}${unit}` : maximum !== undefined ? `≤ ${maximum}${unit}` : undefined;
      const step = typeof descriptor.step === "number" && Number.isFinite(descriptor.step) ? `步长 ${descriptor.step}${unit}` : undefined;
      range = [choices, bounds, step].filter(Boolean).join(" · ") || (descriptor.control === "toggle" ? "true / false" : "—");
    }
    const defaultValue = rangeMissing ? confirmedVideoParameterDefault(model, key) : descriptor?.default;
    return `${descriptor?.label ?? key} · 当前值：${parameterDataValue(parameters[key])} · 目录范围：${range} · 默认值：${parameterDataValue(defaultValue)}${duration && model?.metadata?.durationRangeSource === "user-fallback" ? " · 用户指定兜底" : ""}${descriptor?.valueType ? ` · 数据类型：${descriptor.valueType}` : ""}${descriptor?.required ? " · 必填：true" : ""}`;
  });
}

/** Use one layout for exact sizes, without extending a select-only contract. */
export function imageDimensionsPresentation(descriptor: ModelParameterDescriptor): ModelParameterDescriptor {
  return isExactSizeParameterDescriptor(descriptor)
    ? { ...descriptor, label: "分辨率", control: "dimensions" }
    : descriptor;
}

export function jijiuVideoAspectRatioPresets(
  model: Pick<ModelDescriptor, "metadata"> | null | undefined,
  descriptor: ModelParameterDescriptor,
): Array<{ value: string; label: string }> {
  if (model?.metadata?.jijiuVideoContract !== true || descriptor.key !== "aspect_ratio" || descriptor.control !== "text") return [];
  const presets = model.metadata.videoAspectRatioPresets;
  if (!Array.isArray(presets)) return [];
  const seen = new Set<string>();
  return presets.flatMap((preset: unknown) => {
    if (!preset || typeof preset !== "object" || !("value" in preset) || !("label" in preset) || typeof preset.value !== "string" || typeof preset.label !== "string"
      || !preset.label.trim() || !/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/u.test(preset.value)
      || !preset.value.split(":").every(part => Number(part) > 0 && Number.isFinite(Number(part))) || seen.has(preset.value)) return [];
    seen.add(preset.value);
    return [{ value: preset.value, label: preset.label }];
  });
}
