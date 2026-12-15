import type {
  ModelDescriptor,
  ModelParameterDescriptor,
  ModelParameterValue,
  ProviderOperation,
} from "@super-canvas/providers";
import type { GenerationNodeType } from "./graph-ui";
import { withHighestQualityDefault } from "./model-quality";
import { preserveImageMaskParameters } from "./image-editing";
import { getModelParameterDescriptor, resolveModelParameters } from "@super-canvas/providers/cli-contracts";
import { confirmedVideoParameterDefault } from "./video-duration-control";
import { imageParameterAliases, imageParameterControls } from "@super-canvas/providers/image-parameter-contract";
import { isSecureOmni12Contract } from "./secure-omni12-price-context";
import { isExplicitEmptyChatVideoContract } from "@super-canvas/providers/remaining-video-contracts";

const IMAGE_PARAMETERS: readonly ModelParameterDescriptor[] = [
  {
    key: "aspect_ratio",
    label: "画面比例",
    control: "select",
    valueType: "string",
    default: "auto",
    options: [
      { label: "自动（提示词优先，其次参考图）", value: "auto" },
      { label: "方形 1:1", value: "1:1" },
      { label: "横向 16:9", value: "16:9" },
      { label: "竖向 9:16", value: "9:16" },
      { label: "横向 4:3", value: "4:3" },
      { label: "竖向 3:4", value: "3:4" },
    ],
    description:
      "自动模式优先读取提示词中的比例；提示词没有明确比例时跟随第一张参考图",
  },
  {
    key: "size",
    label: "精确尺寸",
    control: "text",
    valueType: "string",
    placeholder: "例如 1024x1024（可选）",
    options: [
      { label: "方形 1024 x 1024", value: "1024x1024" },
      { label: "横向 1536 x 1024", value: "1536x1024" },
      { label: "竖向 1024 x 1536", value: "1024x1536" },
    ],
    description: "填写精确尺寸后，不再发送画面比例",
  },
  {
    key: "quality",
    label: "质量",
    control: "select",
    valueType: "string",
    default: "high",
    options: [
      { label: "自动", value: "auto" },
      { label: "低", value: "low" },
      { label: "中", value: "medium" },
      { label: "高", value: "high" },
    ],
  },
  {
    key: "n",
    label: "数量",
    control: "number",
    valueType: "integer",
    default: 1,
    min: 1,
    max: 10,
    step: 1,
  },
];

const VIDEO_PARAMETERS: readonly ModelParameterDescriptor[] = [
  {
    key: "duration",
    label: "时长（秒）",
    control: "number",
    valueType: "integer",
    default: 5,
    min: 2,
    max: 10,
    step: 1,
  },
  {
    key: "ratio",
    label: "画面比例",
    control: "text",
    valueType: "string",
    default: "1280:720",
    placeholder: "1280:720",
    options: [
      { label: "横屏 1280:720", value: "1280:720" },
      { label: "竖屏 720:1280", value: "720:1280" },
      { label: "方形 1024:1024", value: "1024:1024" },
    ],
  },
];

const REST_VIDEO_COUNT: ModelParameterDescriptor = {
  key: "n",
  label: "数量",
  control: "number",
  valueType: "integer",
  default: 1,
  min: 1,
  max: 10,
  step: 1,
};

const controls = new Set(["select", "number", "text", "toggle", "dimensions"]);

/** True when `size` represents an exact WIDTHxHEIGHT constraint, not a K tier. */
export function isExactSizeParameterDescriptor(
  descriptor: ModelParameterDescriptor,
): boolean {
  if (descriptor.key !== "size") return false;
  if (descriptor.control === "dimensions" || descriptor.control === "text")
    return true;
  const concreteOptions = (descriptor.options ?? []).filter(
    (option) => String(option.value).toLowerCase() !== "auto",
  );
  return (
    concreteOptions.length > 0 &&
    concreteOptions.every((option) =>
      /^\d+x\d+$/iu.test(String(option.value).trim()),
    )
  );
}

function isParameterDescriptor(
  value: unknown,
): value is ModelParameterDescriptor {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const descriptor = value as Record<string, unknown>;
  return (
    typeof descriptor.key === "string" &&
    descriptor.key.length > 0 &&
    descriptor.key.length <= 128 &&
    typeof descriptor.label === "string" &&
    descriptor.label.length > 0 &&
    controls.has(String(descriptor.control))
  );
}

function operationsForNodeType(
  nodeType: GenerationNodeType,
): readonly ProviderOperation[] {
  return nodeType === "image-generation"
    ? ["image.generate", "image.edit"]
    : nodeType === "music-generation" ? ["music.generate"] : ["video.generate", "video.image-to-video"];
}

export function parameterDescriptorsFor(
  nodeType: GenerationNodeType,
  provider: string,
  model?: Pick<ModelDescriptor, "parameters" | "metadata"> | null,
): ModelParameterDescriptor[] {
  if (model?.metadata?.parameterControlsUnavailable === true) return [];
  if (nodeType === "video-generation" && isExplicitEmptyChatVideoContract(model)) return [];
  const operations = operationsForNodeType(nodeType);
  const declared = (model?.parameters ?? [])
    .filter(isParameterDescriptor)
    .map(descriptor => provider === "cli" ? descriptor : withHighestQualityDefault(descriptor))
    .filter(
      (descriptor) =>
        !descriptor.operations?.length ||
        descriptor.operations.some((operation) =>
          operations.includes(operation),
        ),
    );
  // An explicit supplier contract may intentionally have no controls. An
  // empty list must not revive generic size/quality fields omitted on the wire.
  if (model?.metadata?.imageNativeParameterContract === true && Array.isArray(model.parameters) && !model.parameters.length) return [];
  if (declared.length > 0) {
    if (provider === "cli") return declared;
    const fixedOutputCount = model?.metadata?.fixedOutputCount;
    return nodeType === "image-generation"
      ? declared.filter(
          (descriptor) =>
            descriptor.key !== "n" ||
            (fixedOutputCount !== 1 &&
              (typeof descriptor.max !== "number" || descriptor.max > 1)),
        )
      : declared;
  }
  if (provider === "cli") return [];
  if (nodeType === "music-generation") return [];
  if (nodeType === "image-generation") {
    const fallback = [...IMAGE_PARAMETERS];
    return model?.metadata?.fixedOutputCount === 1
      ? fallback.filter((descriptor) => descriptor.key !== "n")
      : provider === "openai" || provider === "fake"
        ? fallback
        : fallback.filter((descriptor) => descriptor.key !== "n");
  }
  return provider === "rest"
    ? [...VIDEO_PARAMETERS, REST_VIDEO_COUNT]
    : [...VIDEO_PARAMETERS];
}

/** Applies model-declared cross-field bounds without changing other models. */
interface ModelParameterContext {
  hasReferenceVideo?: boolean;
}

export function parameterDescriptorsForValues(
  nodeType: GenerationNodeType,
  provider: string,
  model: Pick<ModelDescriptor, "parameters" | "metadata"> | null | undefined,
  parameters: Readonly<Record<string, unknown>>,
  operation?: ProviderOperation,
  context?: ModelParameterContext,
): ModelParameterDescriptor[] {
  const declared = parameterDescriptorsFor(nodeType, provider, model);
  // The same supplier contract drives controls and submission validation.
  // Evaluate visibility and option/range constraints for every provider.
  const effective = { ...Object.fromEntries(declared.filter(d => d.default !== undefined).map(d => [d.key, d.default])), ...parameters };
  let descriptors = nodeType === "image-generation" && model?.parameters?.length
    ? imageParameterControls({ ...model, parameters: declared }, parameters, operation)
    : model?.parameters?.length ? declared.flatMap(descriptor => {
    const resolved = getModelParameterDescriptor(model, descriptor.key, effective, operation);
    if (!resolved) return [];
    const result = { ...descriptor, ...resolved, default: descriptor.default };
    if (result.default !== undefined && !result.allowCustomValue && result.options?.length && !result.options.some(option => option.value === result.default)) result.default = result.options[0]?.value;
    return [result];
  }) : declared;
  if (provider === "cli") return descriptors;
  const referenceMaximum = model?.metadata?.durationMaxWithReferenceVideo;
  const hasReferenceVideo = context?.hasReferenceVideo === true ||
    (Array.isArray(parameters.reference_videos) && parameters.reference_videos.length > 0);
  if (nodeType === "video-generation" && hasReferenceVideo && isSecureOmni12Contract(model)) {
    descriptors = descriptors.map(descriptor => descriptor.key === "duration" ? {
      key: "duration", label: "视频时长", control: "select", valueType: "string", default: "auto",
      options: [{ value: "auto", label: "跟随源视频" }],
      description: "编辑按源视频真实时长计费，最长30秒。已保存秒数保留，请主动选择跟随源视频后提交。",
    } : descriptor);
  }
  if (hasReferenceVideo && typeof referenceMaximum === "number" && Number.isFinite(referenceMaximum)) {
    descriptors = descriptors.map(descriptor => descriptor.key === "duration"
      ? { ...descriptor, max: Math.min(descriptor.max ?? referenceMaximum, referenceMaximum) }
      : descriptor);
  }
  const conditional = model?.metadata?.durationMaxByResolution;
  const resolution = effective.resolution;
  if (
    !conditional ||
    typeof conditional !== "object" ||
    Array.isArray(conditional) ||
    typeof resolution !== "string"
  )
    return descriptors;
  const maximum = Number(
    (conditional as Readonly<Record<string, unknown>>)[resolution],
  );
  if (!Number.isFinite(maximum)) return descriptors;
  return descriptors.map((descriptor) =>
    descriptor.key === "duration"
      ? {
          ...descriptor,
          max: Math.min(descriptor.max ?? maximum, maximum),
        }
      : descriptor,
  );
}

export function modelDescriptorFromConnectionConfig(
  config: Readonly<Record<string, unknown>>,
  modelId?: string,
): ModelDescriptor | null {
  const candidates = modelDescriptorsFromConnectionConfig(config);
  return (
    candidates.find((model) => model.id === modelId) ??
    candidates.find((model) => model.isDefault === true) ??
    candidates[0] ??
    null
  );
}

export function modelDescriptorsFromConnectionConfig(
  config: Readonly<Record<string, unknown>>,
): ModelDescriptor[] {
  if (config.supplierArchived === true || ["empty", "unauthorized"].includes(String(config.modelScanStatus))) return [];
  const scanned = ["live", "failed"].includes(String(config.modelScanStatus));
  const membership = scanned && Array.isArray(config.scannedModelIds) ? new Set(config.scannedModelIds) : null;
  const current = (models: unknown[]): ModelDescriptor[] => models.filter((model): model is ModelDescriptor =>
    Boolean(
      model &&
      typeof model === "object" &&
      !Array.isArray(model) &&
      typeof (model as Record<string, unknown>).id === "string" &&
      (!membership || membership.has((model as Record<string, unknown>).id)) &&
      typeof (model as Record<string, unknown>).name === "string" &&
      Array.isArray((model as Record<string, unknown>).operations),
    ),
  );
  if (Array.isArray(config.modelCatalogModels)) {
    const saved = current(config.modelCatalogModels);
    if (saved.length || scanned) return saved;
  }
  const connector = config.connector;
  if (!connector || typeof connector !== "object" || Array.isArray(connector)) return [];
  const models = (connector as Record<string, unknown>).models;
  return Array.isArray(models) ? current(models) : [];
}

/** Resolves obsolete saved model aliases to the documented API model IDs. */
export function modelDescriptorForSavedSelection(
  models: readonly ModelDescriptor[],
  savedModel: unknown,
  savedParameters?: Readonly<Record<string, unknown>>,
): ModelDescriptor | undefined {
  if (typeof savedModel !== "string" || !savedModel.trim()) return undefined;
  const normalizedModel = savedModel.trim();
  const exact = models.find((model) => model.id === normalizedModel);
  if (exact) return exact;

  // Older canvas builds exposed resolution as a fake Adobe model suffix
  // (`gpt-image-2::2k`). We-AI only accepts the real quality-specific model
  // IDs; resolution remains an independent `size` request parameter.
  const legacyAdobeVariant =
    /^gpt-image-2(?:-(low|medium|high))?::(1k|2k|4k)$/iu.exec(normalizedModel);
  const hasRealAdobeModels = models.some((model) =>
    /^gpt-image-2-(?:low|medium|high)$/u.test(model.id),
  );
  if (
    hasRealAdobeModels &&
    (legacyAdobeVariant || normalizedModel === "gpt-image-2")
  ) {
    const savedQuality = savedParameters?.quality;
    const quality =
      legacyAdobeVariant?.[1]?.toLowerCase() ??
      (typeof savedQuality === "string" &&
      ["low", "medium", "high"].includes(savedQuality.toLowerCase())
        ? savedQuality.toLowerCase()
        : "low");
    return (
      models.find((model) => model.id === `gpt-image-2-${quality}`) ??
      models.find((model) => model.isDefault) ??
      models.find((model) => model.id === "gpt-image-2-low")
    );
  }

  const canonicalGeminiModel = normalizedModel.replace(/-preview$/u, "");
  return canonicalGeminiModel !== normalizedModel
    ? models.find((model) => model.id === canonicalGeminiModel)
    : undefined;
}

/**
 * Resolves the saved model without replacing an explicit selection when a
 * transient catalog snapshot does not contain it. Catalogs can be refreshed
 * in multiple stages (saved snapshot first, live response second), so falling
 * back in that situation makes the model selector jump unexpectedly.
 */
export function modelDescriptorForSavedSelectionOrDefault(
  models: readonly ModelDescriptor[],
  savedModel: unknown,
  savedParameters?: Readonly<Record<string, unknown>>,
): ModelDescriptor | undefined {
  const saved = modelDescriptorForSavedSelection(
    models,
    savedModel,
    savedParameters,
  );
  if (saved) return saved;
  if (typeof savedModel === "string" && savedModel.trim()) return undefined;
  return models.find((model) => model.isDefault) ?? models[0];
}

export function modelDescriptorListsEqual(
  left: readonly ModelDescriptor[],
  right: readonly ModelDescriptor[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (model, index) => JSON.stringify(model) === JSON.stringify(right[index]),
    )
  );
}

export function parametersWithDefaults(
  descriptors: readonly ModelParameterDescriptor[],
  current: Readonly<Record<string, unknown>> = {},
  preserveDeclaredDefaults = false,
): Record<string, unknown> {
  // Native image controls replaced the legacy GPT dimensions for Banana.
  // Migrate saved choices before defaults are applied; GPT descriptors have no image_size.
  if (descriptors.some(d => d.key === "image_size") &&
      descriptors.some(d => d.key === "aspect_ratio") && !descriptors.some(d => d.key === "size")) {
    const migrated = { ...current };
    const dimensions = typeof current.size === "string" ? /^(\d+)x(\d+)$/iu.exec(current.size) : null;
    const pixels = dimensions ? Number(dimensions[1]) * Number(dimensions[2]) : 0;
    const openSize = descriptors.find(d => d.key === "image_size")?.allowCustomValue === true;
    const tier = current.image_size ?? current.imageSize ?? (openSize ? current.resolution : undefined) ?? current.size_tier ??
      (openSize ? current.size : undefined) ??
      (/^(?:512|[124]k)$/iu.test(String(current.size)) ? current.size : undefined) ??
      (/^[124]k$/iu.test(String(current.quality)) ? current.quality : undefined) ??
      (dimensions ? (pixels > 6_400_000 ? "4K" : pixels > 1_600_000 ? "2K" : "1K") : undefined);
    if (typeof tier === "string") migrated.image_size = openSize ? tier : tier.toUpperCase();
    if (current.aspect_ratio === undefined) {
      if (typeof current.aspectRatio === "string") migrated.aspect_ratio = current.aspectRatio;
      else if (/^\d+:\d+$/u.test(String(current.size))) migrated.aspect_ratio = current.size;
      else if (dimensions) {
        const ratios = descriptors.find(d => d.key === "aspect_ratio")?.options?.map(o => String(o.value)).filter(r => /^\d+:\d+$/u.test(r)) ?? [];
        const target = Number(dimensions[1]) / Number(dimensions[2]);
        const distance = (r: string) => Math.abs(Math.log(target / (Number(r.split(":")[0]) / Number(r.split(":")[1]))));
        if (ratios.length) migrated.aspect_ratio = ratios.reduce((best, ratio) => distance(ratio) < distance(best) ? ratio : best);
      }
    }
    current = migrated;
  }
  const parameters = Object.fromEntries(
    descriptors.flatMap((original) => {
      const descriptor = preserveDeclaredDefaults ? original : withHighestQualityDefault(original);
      const currentValue = current[descriptor.key];
      const acceptsCurrentValue =
        currentValue === undefined ||
        descriptor.control !== "select" ||
        descriptor.allowCustomValue || !descriptor.options?.length ||
        descriptor.options.some(
          (option) => String(option.value) === String(currentValue),
        );
      const value = acceptsCurrentValue
        ? (currentValue ?? descriptor.default)
        : descriptor.default;
      return value === undefined ? [] : [[descriptor.key, value]];
    }),
  );

  // Some image contracts bill an explicit "web" tier alongside 1k/2k/4k.
  // Only those contracts need a bridge between the native field and pixel presets.
  const webTier = descriptors.find(descriptor => descriptor.key === "tier" && descriptor.control === "select" &&
    descriptor.options?.some(option => option.value === "web") &&
    descriptor.options.some(option => /^[124]k$/iu.test(String(option.value))));
  const savedResolutionTier =
    typeof current.size_tier === "string"
      ? current.size_tier.trim().toUpperCase()
      : typeof current.resolution === "string" && descriptors.some(descriptor => descriptor.key === "resolution" &&
          descriptor.options?.some(option => ["1K", "2K", "4K"].includes(String(option.value).toUpperCase())))
        ? current.resolution.trim().toUpperCase()
      : "";
  const hasTieredDimensionControl = descriptors.some(
    (descriptor) =>
      descriptor.key === "size" &&
      descriptor.control === "dimensions" &&
      ["1K", "2K", "4K"].some((tier) =>
        descriptor.options?.some((option) =>
          option.label.toUpperCase().startsWith(tier),
        ),
      ),
  );
  if (hasTieredDimensionControl) {
    if (
      ["1K", "2K", "4K"].includes(savedResolutionTier) &&
      descriptors.some(
        (d) =>
          d.key === "size" &&
          d.options?.some((o) =>
            o.label.toUpperCase().startsWith(savedResolutionTier),
          ),
      )
    ) {
      parameters.size_tier = savedResolutionTier;
      if (webTier && current.tier === undefined) {
        const selected = webTier.options?.find(option => String(option.value).toUpperCase() === savedResolutionTier);
        if (selected) parameters.tier = selected.value;
      }
    } else {
      const sizeDescriptor = descriptors.find(
        (descriptor) =>
          descriptor.key === "size" && descriptor.control === "dimensions",
      );
      const hasAutomaticSize = sizeDescriptor?.options?.some(
        (option) => String(option.value).trim().toLowerCase() === "auto",
      );
      // Tiered exact-size models can still choose their aspect ratio from the
      // prompt/reference image. Keep the size value automatic while selecting
      // the highest documented tier as the default output resolution.
      if (
        hasAutomaticSize &&
        (current.size === undefined ||
          (typeof current.size === "string" &&
            current.size.trim().toLowerCase() === "auto")) &&
        current.size_tier !== null
      ) {
        parameters.size = "auto";
        // Never overlay a native web choice with the highest K preset.
        const defaultTier = ["4K", "2K", "1K"].find((tier) =>
          (!webTier || String(parameters.tier).toUpperCase() === tier) &&
          sizeDescriptor?.options?.some((o) =>
            o.label.toUpperCase().startsWith(tier),
          ),
        );
        if (defaultTier) parameters.size_tier = defaultTier;
      }
    }
  }

  // Exact dimensions and an aspect ratio describe the same output constraint.
  // Resolution tiers such as 1K/2K/4K remain independent from aspect ratio.
  // Preserve whichever value was explicitly saved instead of reintroducing the
  // other field's descriptor default during model discovery or page reload.
  const hasSize = descriptors.some(isExactSizeParameterDescriptor);
  const aspectRatioKeys = descriptors.filter(
    (descriptor) => ["aspect_ratio", "aspectRatio", "ratio"].includes(descriptor.key),
  ).map(descriptor => descriptor.key);
  if (hasSize && aspectRatioKeys.length) {
    if (current.size !== undefined) {
      for (const key of aspectRatioKeys) delete parameters[key];
    } else if (aspectRatioKeys.some(key => current[key] !== undefined)) {
      delete parameters.size;
    } else if (parameters.size !== undefined) {
      for (const key of aspectRatioKeys) delete parameters[key];
    }
  }

  // These are application-owned controls, independent of a supplier's catalog.
  // Never lose a painted selection or transparency during a catalog refresh.
  if (current.background === "transparent") {
    parameters.background = "transparent";
    parameters.output_format = current.output_format === "webp" ? "webp" : "png";
    if (parameters.output_format === "png") delete parameters.output_compression;
  }
  return preserveImageMaskParameters(parameters, current);
}

/**
 * Normalize persisted generation parameters against the selected model.
 * Older canvas snapshots may retain `n` after switching to a fixed-output
 * model, so an absent multi-output descriptor must remove it entirely.
 */
export function normalizedParametersForModel(
  nodeType: GenerationNodeType,
  provider: string,
  model: Pick<ModelDescriptor, "parameters" | "metadata"> | null | undefined,
  current: Readonly<Record<string, unknown>> = {},
  context?: ModelParameterContext,
): Record<string, unknown> {
  if (nodeType === "video-generation" && !model) return { ...current };
  if (provider === "cli") return model ? preserveImageMaskParameters(resolveModelParameters(model as ModelDescriptor, current).parameters, current) : { ...current };
  const descriptors = parameterDescriptorsForValues(
    nodeType,
    provider,
    model,
    current,
    undefined,
    context,
  );
  if (model?.metadata?.langframeCatalog === true) {
    const parameters = { ...parametersWithDefaults(descriptors, {}, true), ...current };
    if (nodeType === "image-generation") {
      const tier = current.resolution ?? current.size_tier ?? parameters.resolution ?? parameters.size_tier;
      if (tier !== undefined) {
        if (current.resolution === undefined) parameters.resolution = tier;
        if (current.size_tier === undefined) parameters.size_tier = tier;
      }
      if (current.size === undefined && ["aspect_ratio", "aspectRatio", "ratio"].some(key => current[key] !== undefined)) delete parameters.size;
    }
    return preserveImageMaskParameters(parameters, current);
  }
  // Exact supplier refreshes retain saved choices, including values rejected by
  // the current contract, so validation can explain the change before charging.
  // Native video objects such as materials/face have no individual UI descriptor.
  // New nodes still receive defaults; explicit model changes use parametersWithDefaults.
  if (model?.metadata?.imageNativeParameterContract === true || model?.metadata?.mikotoImageContract === true) {
    const parameters = { ...parametersWithDefaults(descriptors, current, true), ...current };
    for (const [canonical, previousKeys] of modelParameterAliases(model)) {
      if (current[canonical] !== undefined) continue;
      const previous = previousKeys.find(key => current[key] !== undefined);
      // A saved native tier alias must not conflict with an injected auto default.
      // Retain the original fields so genuine conflicts still reach validation.
      if (previous) parameters[canonical] = current[previous];
    }
    return parameters;
  }
  if (model?.metadata?.jiasuImageProtocol === 1 ||
      nodeType === "video-generation") {
    const defaults = parametersWithDefaults(descriptors, {}, true);
    if (nodeType === "video-generation") {
      for (const key of ["duration", "seconds", "resolution"]) {
        const rangeUnverified = key === "resolution" ? model?.metadata?.resolutionRangeUnverified : model?.metadata?.durationRangeUnverified;
        if (rangeUnverified === true && confirmedVideoParameterDefault(model, key) === undefined) delete defaults[key];
      }
    }
    const parameters = { ...defaults, ...current };
    for (const [canonical, previousKeys] of modelParameterAliases(model)) {
      if (current[canonical] !== undefined) continue;
      const previous = previousKeys.find(key => current[key] !== undefined);
      // Show a saved alias in the current control instead of masking it with a
      // default. Retain all originals so invalid values/conflicts reach validation.
      if (previous) parameters[canonical] = current[previous];
    }
    return parameters;
  }
  const aliases = modelParameterAliases(model);
  const parameters = parametersWithDefaults(descriptors, current);
  for (const [canonical, previousKeys] of aliases) {
    for (const alias of previousKeys) if (current[alias] !== undefined) parameters[alias] = current[alias];
    if (current[canonical] !== undefined) continue;
    const previous = previousKeys.find(key => current[key] !== undefined);
    if (previous) parameters[canonical] = current[previous];
  }
  if (model?.metadata?.clampNumericParameters === true) {
    for (const descriptor of descriptors) {
      const value = parameters[descriptor.key];
      const numeric =
        typeof value === "number"
          ? value
          : typeof value === "string" && value.trim()
            ? Number(value)
            : Number.NaN;
      if (!Number.isFinite(numeric)) continue;
      const integer =
        descriptor.valueType === "integer" ? Math.trunc(numeric) : numeric;
      parameters[descriptor.key] = Math.min(
        descriptor.max ?? Number.POSITIVE_INFINITY,
        Math.max(descriptor.min ?? Number.NEGATIVE_INFINITY, integer),
      );
    }
  }
  const countDescriptor = descriptors.find(
    (descriptor) => descriptor.key === "n",
  );
  if (!countDescriptor) {
    delete parameters.n;
    return parameters;
  }

  const minimum = Number.isFinite(countDescriptor.min)
    ? Math.ceil(countDescriptor.min!)
    : 1;
  const maximum = Number.isFinite(countDescriptor.max)
    ? Math.floor(countDescriptor.max!)
    : 10;
  const requested = Number(parameters.n);
  const fallback = Number(countDescriptor.default ?? minimum);
  const count = Number.isFinite(requested) ? Math.trunc(requested) : fallback;
  parameters.n = Math.min(maximum, Math.max(minimum, count));
  return parameters;
}

export function coerceParameterInput(
  descriptor: ModelParameterDescriptor,
  raw: string | boolean,
  nodeType?: string,
): ModelParameterValue | undefined {
  if (descriptor.control === "toggle") return Boolean(raw);
  if (typeof raw !== "string" || raw === "") return undefined;
  const option = descriptor.options?.find(
    (candidate) => String(candidate.value) === raw,
  );
  if (option) return option.value;
  if (
    descriptor.valueType === "number" ||
    descriptor.valueType === "integer" ||
    descriptor.control === "number"
  ) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return undefined;
    return descriptor.valueType === "integer" && nodeType !== "video-generation" ? Math.trunc(value) : value;
  }
  if (descriptor.valueType === "boolean") return raw === "true";
  return raw;
}

export function setParameterValue(
  parameters: Readonly<Record<string, unknown>>,
  key: string,
  value: ModelParameterValue | undefined,
  model?: Pick<ModelDescriptor, "metadata"> | null,
): Record<string, unknown> {
  const next = { ...parameters };
  if (value === undefined) delete next[key];
  else next[key] = value;
  if (key === "duration" && value === "auto" && isSecureOmni12Contract(model)) {
    delete next.seconds;
    const config = next.generationConfig;
    if (config && typeof config === "object" && !Array.isArray(config)) {
      const video = (config as Record<string, unknown>).videoConfig;
      if (video && typeof video === "object" && !Array.isArray(video)) {
        const rest = { ...video as Record<string, unknown> };
        delete rest.duration;
        next.generationConfig = { ...config, videoConfig: rest };
      }
    }
  }
  // One image size control owns the current choice. Explicitly selecting new
  // pixels supersedes this supplier's higher-priority legacy W/H and ratio.
  if (key === "size" && usesSecureSeedreamSizePrecedence(model)) {
    delete next.width;
    delete next.height;
    delete next.aspect_ratio;
  }
  // A user's explicit control edit supersedes that field's saved aliases.
  // Readback and run normalization preserve originals for conflict validation.
  for (const [canonical, aliases] of modelParameterAliases(model))
    if (key === canonical) for (const alias of aliases) delete next[alias];
  return next;
}

export function modelParameterAliases(model?: Pick<ModelDescriptor, "metadata" | "parameters"> | null): ReadonlyArray<readonly [string, readonly string[]]> {
  const imageAliases = imageParameterAliases(model);
  if (imageAliases.length) return imageAliases;
  if (model?.metadata?.jiasuVideoContract === true)
    return [["duration", ["seconds"]], ["aspect_ratio", ["ratio"]]];
  const metadata = model?.metadata;
  if (metadata?.source !== "manual" && metadata?.protocolEvidence !== "paid-test" && metadata?.source !== "paid-test" &&
    typeof metadata?.supplier === "string" && typeof metadata.videoContractCheckedAt === "string") {
    const aliases: Array<readonly [string, readonly string[]]> = [];
    if (model?.parameters?.some(parameter => parameter.key === "duration") && !model.parameters.some(parameter => parameter.key === "seconds"))
      aliases.push(["duration", ["seconds"]]);
    const declared = metadata.videoParameterAliases;
    if (declared && typeof declared === "object" && !Array.isArray(declared)) {
      for (const [canonical, previous] of Object.entries(declared)) {
        if (!model?.parameters?.some(parameter => parameter.key === canonical) ||
            !Array.isArray(previous) || !previous.every(key => typeof key === "string" && key !== canonical)) continue;
        const retained = previous.filter(key => !model.parameters?.some(parameter => parameter.key === key));
        if (retained.length) {
          const existing = aliases.findIndex(([key]) => key === canonical);
          if (existing < 0) aliases.push([canonical, retained]);
          else aliases[existing] = [canonical, [...new Set([...aliases[existing]![1], ...retained])]];
        }
      }
    }
    return aliases;
  }
  return [];
}

export function usesSecureSeedreamSizePrecedence(model?: Pick<ModelDescriptor, "metadata"> | null): boolean {
  return model?.metadata?.imageParameterContract === "secure-seedream-5.0-pro";
}

/** Display saved supplier aliases without writing or replacing their values. */
export function parameterValueForModel(
  model: Pick<ModelDescriptor, "metadata"> | null | undefined,
  parameters: Readonly<Record<string, unknown>>,
  key: string,
): unknown {
  if (key === "size" && usesSecureSeedreamSizePrecedence(model)) {
    if (parameters.width !== undefined || parameters.height !== undefined)
      return `${parameters.width ?? ""}x${parameters.height ?? ""}`;
    if (parameters.aspect_ratio !== undefined) {
      const sizes = model?.metadata?.imageAspectRatioSizes;
      return sizes && typeof sizes === "object" && !Array.isArray(sizes)
        ? (sizes as Record<string, unknown>)[String(parameters.aspect_ratio)] ?? "" : "";
    }
  }
  if (parameters[key] !== undefined) return parameters[key];
  const aliases = modelParameterAliases(model).find(([canonical]) => canonical === key)?.[1];
  const previous = aliases?.find(alias => parameters[alias] !== undefined);
  return previous ? parameters[previous] : undefined;
}
