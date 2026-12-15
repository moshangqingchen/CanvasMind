import type { ModelDescriptor, ModelParameterDescriptor } from "@super-canvas/providers";
import type { GenerationNodeType } from "./graph-ui";

type VideoDurationControl =
  | { kind: "select"; options: NonNullable<ModelParameterDescriptor["options"]> }
  | { kind: "unavailable"; reason: string; confirmedDefault?: string | number | boolean }
  | { kind: "range"; value: number; min: number; max: number; step: number; invalidValue?: string };

export function confirmedVideoParameterDefault(model: Pick<ModelDescriptor, "metadata"> | null | undefined, key: string) {
  const values = model?.metadata?.videoParameterConfirmedDefaults;
  const value = values && typeof values === "object" && !Array.isArray(values) ? (values as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function videoDurationControlContext(model: Pick<ModelDescriptor, "metadata"> | null | undefined, key = "duration") {
  const metadata = model?.metadata;
  return {
    confirmedDefault: confirmedVideoParameterDefault(model, key),
    userFallbackRange: metadata?.durationRangeSource === "user-fallback" && metadata?.durationRangeUnverified !== true,
  };
}

/** Use resolved supplier bounds or an explicitly identified user fallback. */
export function videoDurationControl(
  nodeType: GenerationNodeType,
  descriptor: ModelParameterDescriptor,
  value: unknown,
  rangeUnverified = false,
  conditionalUpperBoundConfirmed = false,
  context: ReturnType<typeof videoDurationControlContext> = { confirmedDefault: undefined, userFallbackRange: false },
): VideoDurationControl | undefined {
  if (nodeType !== "video-generation" || !["duration", "seconds"].includes(descriptor.key)) return;
  const unavailable = (): VideoDurationControl => ({ kind: "unavailable",
    ...(context.confirmedDefault !== undefined && context.confirmedDefault === descriptor.default ? { confirmedDefault: context.confirmedDefault } : {}),
    reason: "当前型号未提供完整时长范围，不代表时长无限。保留已保存值；可选择供应商默认或已公布的默认秒数。" });
  const numeric = typeof value === "number" ? value
    : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;

  if (descriptor.control === "select" && !descriptor.allowCustomValue) {
    const options = descriptor.options ?? [];
    return options.length ? { kind: "select", options } : unavailable();
  }
  if (descriptor.control !== "number" && !(descriptor.control === "select" && descriptor.allowCustomValue &&
      ["integer", "number"].includes(descriptor.valueType ?? ""))) return unavailable();
  // Explicitly open numeric fields retain their input when the supplier omits
  // a bound. Example values are suggestions, not an exhaustive range.
  if (descriptor.allowCustomValue === true && ["integer", "number"].includes(descriptor.valueType ?? "") &&
      (descriptor.min === undefined || descriptor.max === undefined)) return;
  // Older saved catalogs predate the explicit provenance flag. Their existing
  // warning still distinguishes an editor guard from a published supplier cap.
  if (!conditionalUpperBoundConfirmed && (rangeUnverified || !context.userFallbackRange && /未公开[^。；;]*上限/u.test(descriptor.description ?? ""))) return unavailable();
  const { min, max } = descriptor;
  const step = descriptor.step ?? 1;
  if (min === undefined || max === undefined || !Number.isFinite(min) ||
      !Number.isFinite(max) || !Number.isFinite(step) || min < 0 || max < min || step <= 0) return unavailable();
  if (descriptor.valueType === "integer" && ![min, max, step].every(Number.isInteger)) return unavailable();
  // Suggested values inside a confirmed range do not disable its slider, but
  // automatic sentinels outside that range cannot be represented by it.
  if (descriptor.options?.some(option => {
    const optionValue = typeof option.value === "number" ? option.value
      : typeof option.value === "string" && option.value.trim() ? Number(option.value) : Number.NaN;
    return !Number.isFinite(optionValue) || optionValue < min || optionValue > max ||
      Math.abs((optionValue - min) / step - Math.round((optionValue - min) / step)) > 1e-8;
  })) return unavailable();
  if (min === max) return { kind: "select", options: [{ value: min, label: `${min} 秒` }] };
  // The slider endpoint must itself satisfy the supplier's step constraint.
  const reachableMax = min + Math.floor((max - min) / step + 1e-8) * step;
  if (!Number.isFinite(reachableMax) || reachableMax <= min) return unavailable();
  const accepts = (candidate: number) => Number.isFinite(candidate) && candidate >= min && candidate <= reachableMax &&
    (descriptor.valueType !== "integer" || Number.isInteger(candidate)) &&
    Math.abs((candidate - min) / step - Math.round((candidate - min) / step)) <= 1e-8;
  if (accepts(numeric)) return { kind: "range", value: numeric, min, max: reachableMax, step };
  // A bad saved value must not change the control back into an unbounded
  // spinner or be silently replaced. The slider offers a legal candidate;
  // only an explicit user edit applies it to the saved request parameters.
  const fallback = Number(descriptor.default);
  return { kind: "range", value: accepts(fallback) ? fallback : min, min, max: reachableMax, step,
    invalidValue: value === undefined || value === null || value === "" ? "未设置" : String(value) };
}
