import { modelPriceNote } from "./model-price-sources";
import type { ModelDescriptor, ModelParameterDescriptor, ProviderOperation } from "@super-canvas/providers";
import { getModelParameterDescriptor, validateModelParameters } from "@super-canvas/providers/cli-contracts";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import { normalizeTk1688CnyModel } from "@super-canvas/providers/tk1688-catalog";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { quoteMiaowuInputVideo } from "@super-canvas/providers/miaowu-input-video-pricing";
import { modelParameterPricing, type modelEstimatedQuote } from "./model-display";
import { modelPickerPriceCompact, modelPickerPriceSampleAt } from "./model-picker-data";
import { parameterValueForModel } from "./model-parameters";

type Values = Readonly<Record<string, unknown>>;
type MissingParameter = Pick<ModelParameterDescriptor, "key" | "label"> & Partial<Pick<ModelParameterDescriptor, "control">>;
export interface NodeParameterQuote {
  readonly model: ModelDescriptor | null;
  readonly parameters: Values;
  readonly estimate: ReturnType<typeof modelEstimatedQuote>;
  readonly displayCost: string;
  /** Display only. Neither an unselected option nor a rate is a confirmed total. */
  readonly priceRange?: string;
  readonly unitPriceRange?: string;
  readonly missingParameters?: readonly MissingParameter[];
  readonly referencePrice?: string;
  readonly referenceHint?: string;
  readonly historicalUnitPrice?: string;
  readonly unavailableNote?: string;
  readonly priceCheckedAt?: string;
  readonly priceSourceUrl?: string;
}

function requiredFields(model: ModelDescriptor, parameters: Values, operation?: ProviderOperation) {
  const fields = model.parameters ?? [];
  if (!fields.some(p => p.required || p.constraints?.some(c => c.required))) return [];
  const values: Record<string, unknown> = { ...parameters };
  for (const field of fields) {
    if (values[field.key] === undefined) values[field.key] = parameterValueForModel(model, parameters, field.key) ?? field.default;
  }
  return fields.flatMap(({ key }) => {
    const field = getModelParameterDescriptor(model, key, values, operation);
    if (!field?.required || (!operation && field.operations?.length && !model.operations.every(op => field.operations?.includes(op)))) return [];
    const value = parameters[key] === undefined ? parameterValueForModel(model, parameters, key) ?? field.default : parameters[key];
    return value == null || typeof value === "string" && !value.trim() ? [field] : [];
  });
}

export function missingRequiredParameters(model: ModelDescriptor | undefined | null, parameters: Values, operation?: ProviderOperation): readonly MissingParameter[] {
  if (!model) return [];
  return requiredFields(model, parameters, operation ?? (model.operations.length === 1 ? model.operations[0] : undefined))
    .map(({ key, label, control }) => ({ key, label, control }));
}

export function missingParameterHint(fields: readonly MissingParameter[]) {
  if (!fields.length) return "";
  const action = fields.every(f => f.control === "select" || f.control === "toggle") ? "请选择" :
    fields.some(f => f.control === "select" || f.control === "toggle") ? "请补充" : "请填写";
  return action + fields.map(f => f.label || f.key).join("、");
}

function interval(values: readonly number[]) {
  const min = Math.min(...values), max = Math.max(...values);
  if (min === max) return String(Number(min.toPrecision(6)));
  const a = Number(min.toPrecision(4)), b = Number(max.toPrecision(4));
  return a === b ? `${min}–${max}` : `${a}–${b}`;
}

/** Price every legal selection through the ordinary pricing path. Never write a
 * choice into the draft or silently omit an unpriced branch from the range. */
function pendingChoicePrices(model: ModelDescriptor, values: Values, operation?: ProviderOperation) {
  const pricing = model.pricing;
  if (!pricing || pricing.kind === "token" || model.metadata?.publicCatalogOnly || model.metadata?.canvasRunnable === false ||
      operation && !model.operations.includes(operation)) return;
  const totals: number[] = [], rates: number[] = [];
  let budget = 64, unit = "";
  function visit(params: Values, depth: number): boolean {
    const [field] = requiredFields(model, params, operation);
    if (field) {
      if (depth >= 4 || field.control !== "select" || !field.options?.length || field.options.length > budget) return false;
      // Open aspect ratios are examples, not an exhaustive list. Only an
      // independent fixed or resolution-only tariff can be identical for all.
      if (field.allowCustomValue && (field.key !== "aspect_ratio" || !model.operations.some(op => op.startsWith("video.")) ||
          model.metadata?.videoResolutionValueMode === "derived-size" ||
          model.pricing?.tiers?.some(t => t.conditions?.some(c => c.parameter !== "resolution") ||
            !t.conditions && !t.otherwise && t.dimension !== "fixed" && t.dimension !== "resolution") ||
          model.parameters?.some(p => p.constraints?.length || p.visibleWhen?.length))) return false;
      return field.options.every(({ value }) => visit({ ...params, [field.key]: value }, depth + 1));
    }
    if (--budget < 0) return false;
    const amounts = modelParameterPricing(model, params, operation)?.amounts;
    if (!amounts || (unit && amounts.unit !== unit)) return false;
    unit = amounts.unit;
    totals.push(amounts.total);
    rates.push(amounts.rate);
    return true;
  }
  if (!visit(values, 0) || !totals.length) return;
  const currency = pricing.currency === "credits" ? "额度" : pricing.currency;
  const scope = pricing.timeMultipliers?.length ? "（当前时段参考）" : "（参考）";
  return { priceRange: `${interval(totals)} ${currency}${scope}`, unitPriceRange: `${interval(rates)} ${currency} / ${unit}` };
}

/** Without a billable quantity, present the supplier's rate separately. Never
 * multiply an unknown duration, infer a currency or reuse a measured charge. */
function referenceRate(model: ModelDescriptor, values: Values, operation?: ProviderOperation) {
  const { pricing, metadata } = model;
  const note = modelPriceNote(model, operation);
  if (note) return { referencePrice: note.label, referenceHint: note.hint };
  if (metadata?.publicCatalogOnly || metadata?.supplierPriceConflict || metadata?.priceSource === "generated-result" ||
      ["conflict", "failed", "unavailable", "unconfirmed", "unpublished"].includes(String(metadata?.priceStatus)) ||
      operation && (!model.operations.includes(operation) ||
        Array.isArray(metadata?.catalogUnavailablePriceOperations) && metadata.catalogUnavailablePriceOperations.includes(operation))) return;
  const declared: Record<string, unknown> = {};
  for (const p of model.parameters ?? []) {
    const value = parameterValueForModel(model, values, p.key) ?? p.default;
    if (value !== undefined) declared[p.key] = value;
  }
  if (validateModelParameters(model, declared, operation).issues.some(i => i.code !== "required")) return;
  values = { ...values, ...declared };
  const perSecond = pricing?.billingUnit === "second" || pricing?.kind === "per-second";
  const duration = values.duration ?? values.seconds ?? values.duration_seconds;
  const resolution = values.resolution ?? values.size_tier ?? values.image_size;
  const missingDuration = perSecond && (duration == null || duration === "");
  const missingResolution = !resolution && pricing?.tiers?.some(t => t.dimension === "resolution" ||
    t.conditions?.some(c => c.parameter === "resolution"));
  const hint = [missingResolution && "分辨率", missingDuration && "时长"].filter(Boolean).join("和");
  const referenceHint = hint ? `请补充${hint}以核对总价` : "按供应商实际计费条件及用量结算";
  if (pricing) {
    const evidence = pricing.tiers?.map(row => row.evidence ?? pricing.evidence) ?? [pricing.evidence];
    if (evidence.some(e => e?.status === "retained" || e?.operations?.length && (!operation || !e.operations.includes(operation)))) return;
    if (pricing.kind === "token") return { referencePrice: "按 Token 用量计费", referenceHint };
    // A selected, unambiguous per-second rate is more useful than the whole
    // catalog range. More complex reference media charges retain their scope.
    if (missingDuration && resolution && pricing.tiers?.every(t => t.dimension === "resolution" && !t.conditions && !t.otherwise) &&
        !pricing.timeMultipliers?.length && !metadata?.billingIncludesInputDuration && !values.has_reference_video && !values.size) {
      const selected = selectModelQuote(model, values, { operation });
      if (selected.tier && selected.amount !== undefined && !selected.additionalRequestAmount) {
        const currency = pricing.currency === "credits" ? "额度" : pricing.currency;
        return { referencePrice: `${selected.amount} ${currency} / 秒`, referenceHint };
      }
    }
    if (!hint || pricing.timeMultipliers?.length) return;
  }
  if (metadata?.priceStatus === "partial") {
    if (!pricing || !pricing.tiers?.length || !pricing.tiers.every(t => t.dimension === "resolution" && !t.conditions && !t.otherwise)) return;
    const last = modelPickerPriceCompact(model);
    if (!last.startsWith("上次")) return;
    return { referencePrice: last.replace(/ · 采样时间 [^ ]+ · /u, " "), referenceHint: last };
  }
  const referencePrice = modelPickerPriceCompact(model);
  if (!referencePrice || referencePrice === "—" || /上次|实测/.test(referencePrice)) return;
  return { referencePrice, referenceHint };
}

export function createNodeParameterQuote(input: ModelDescriptor | null | undefined, parameters: Values, operation?: ProviderOperation): NodeParameterQuote {
  const model = input ? applyUserImageSizePresets(normalizeTk1688CnyModel(input)) : null;
  const op = operation ?? (model?.operations.length === 1 ? model.operations[0] : undefined);
  const missing = missingRequiredParameters(model, parameters, op);
  const prices = modelParameterPricing(model, parameters, operation);
  const estimate = missing.length ? undefined : prices?.estimate;
  const choices = missing.length && model ? pendingChoicePrices(model, parameters, op) : undefined;
  const inputVideo = model ? quoteMiaowuInputVideo(model, parameters) : undefined;
  const source = model && modelPriceNote(model, op);
  const reference = prices?.historicalUnitPrice
    ? { referencePrice: prices.historicalUnitPrice.split(" · ")[0], referenceHint: prices.historicalUnitPrice }
    : model && !estimate && !choices && !inputVideo?.reason ? referenceRate(model, parameters, op) : undefined;
  return {
    model, parameters, estimate,
    displayCost: estimate?.cost ?? choices?.priceRange ?? "—",
    ...choices, ...reference,
    ...(missing.length ? { missingParameters: missing } : {}),
    ...(prices?.historicalUnitPrice ? { historicalUnitPrice: prices.historicalUnitPrice } : {}),
    ...(!estimate ? { unavailableNote: missingParameterHint(missing) || inputVideo?.reason || "当前参数组合暂无法估算，费率与来源详见价格明细。" } : {}),
    priceCheckedAt: source?.checkedAt ?? modelPickerPriceSampleAt(model),
    priceSourceUrl: source?.sourceUrl ?? model?.pricing?.sourceUrl ?? (typeof model?.metadata?.priceSourceUrl === "string" ? model.metadata.priceSourceUrl : undefined),
  };
}
