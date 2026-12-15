import { modelPriceAmount, selectModelQuote, selectedModelPriceTier, tokenComponentRate, catalogRequestBillingCount } from "@super-canvas/providers/media-billing";
import { LANGFRAME_CATALOG_URL, langframePricingParameters } from "@super-canvas/providers/langframe-catalog";
import { normalizeTk1688CnyModel } from "@super-canvas/providers/tk1688-catalog";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { getModelParameterDescriptor, validateModelParameters } from "@super-canvas/providers/cli-contracts";
import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import { measuredPriceScopeMatches } from "./supplier-price-evidence";
import { confirmedVideoParameterDefault, videoDurationControl, videoDurationControlContext } from "./video-duration-control";
import { modelParameterAliases } from "./model-parameters";
import { evaluateImageParameters, imageParameterPriceIssues } from "@super-canvas/providers/image-parameter-contract";
import { modelPickerPriceCompact, modelPickerPriceData } from "./model-picker-data";
import { mikotoImageRatioIssues, mikotoDeclaredImageParameterIssues } from "@super-canvas/providers/supplier-image-constraints";
import { cyberafeiSeedance25SizePreferenceIssues } from "@super-canvas/providers/cyberafei-seedance25-video-contract";
import { chuangxiangWanBillingSeconds, isChuangxiangWanVideoModel, normalizeChuangxiangVideoParameters } from "@super-canvas/providers/chuangxiang-video-contract";
import { jijiuVideoBillingSeconds, jijiuVideoPricingParameters } from "@super-canvas/providers/jijiu-video-contract";
import { secureOmni12BillingSeconds, isExplicitEmptyChatVideoContract } from "@super-canvas/providers/remaining-video-contracts";
import { chentuCombinedBillingSeconds, isCangyuanCombinedVideoQuote, isChentuCombinedVideoQuote } from "./miaowu-price-context";
import { isSecureOmni12Contract } from "./secure-omni12-price-context";

/** A missing local quote is not evidence that the supplier never published one. */
export function displayPriceLabel(label: unknown, status?: unknown): string {
  if (typeof label === "string" && label.trim() && label.trim() !== "价格未公布") return label;
  if (status === "unauthorized") return "价格需登录查询";
  if (status === "failed") return "价格查询失败";
  if (status === "partial") return "价格目录未完整读取";
  return "暂未取得报价";
}
/** Keeps catalog names readable when they already contain their price label. */
export function appendPriceLabelOnce(
  name: string,
  priceLabel: unknown,
): string {
  if (typeof priceLabel !== "string" || !priceLabel.trim()) return name;
  const price = priceLabel.trim();
  const cleanName = name.replace(/[（(]价格以(?:平台|模型广场)为准(?:·快照)?[）)]/gu, "");
  return cleanName.includes(price) ? cleanName : `${cleanName}（${price}）`;
}

/** Prices belong in the price row; the original full name remains available in details. */
export function cleanModelDisplayName(name: string, priceLabel?: unknown): string {
  let result = name;
  if (typeof priceLabel === "string" && priceLabel.trim()) result = result.replace(`（${priceLabel}）`, "").replace(`(${priceLabel})`, "");
  // Catalogs may call the same unit 次 / 请求; their price row is authoritative.
  result = result.replace(/[（(]\s*[¥￥$]\s*\d+(?:\.\d+)?\s*\/\s*(?:次|请求|张|秒)(?:·快照)?\s*[）)]/gu, "");
  if (typeof priceLabel === "string" && priceLabel.trim()) result = result.replace(` · ${priceLabel.trim()}`, "");
  result = result.replace(/[（(](?:价格以(?:平台|模型广场)为准|价格未公布|价格需登录查询)[^）)]*[）)]/gu, "").trim() || name;
  const annotated = /^(.*?)(\s*(?:[（(]FriModel[）)]|·\s*商家.*))$/iu.exec(result);
  const base = annotated?.[1]?.trim() ?? result;
  const annotation = annotated?.[2] ?? "";
  const image = /^gpt-image-(\d+(?:\.\d+)?)(?:-(flare|sunburst|sunburs))?((?:-(?:[124]k|low|medium|high|xhigh|max|web|x))*)$/iu.exec(base);
  if (image) {
    const variant = image[2] ? (/^flare$/iu.test(image[2]) ? " Flare" : " Sunburst") : "";
    const suffix = image[3]?.split("-").filter(Boolean).map(value => /^[124]k$/iu.test(value) ? value.toUpperCase() : value[0]!.toUpperCase() + value.slice(1).toLowerCase()).join(" ");
    return `GPT Image ${image[1]}${variant}${suffix ? ` ${suffix}` : ""}${annotation}`;
  }
  const banana = /^(?:(N)\s+)?(?:image-)?nano-banana(?:-?(pro|2(?:\.\d+)?))?(?:-(lite))?(?:-([124]k))?$/iu.exec(base);
  if (banana) return `${banana[1] ? "N " : ""}Nano Banana${banana[2] ? banana[2].toLowerCase() === "pro" ? " Pro" : ` ${banana[2]}` : ""}${banana[3] ? " Lite" : ""}${banana[4] ? ` ${banana[4].toUpperCase()}` : ""}${annotation}`;
  const gemini = /^(?:(ad|leo)-)?gemini-(?:(\d+(?:\.\d+)?)-(pro|flash)-image|nano-banana-(2\.1))((?:-(?:preview|as|[124]k))*)$/iu.exec(base);
  if (gemini) {
    const channel = gemini[1] ? `${gemini[1].toUpperCase()} · ` : "";
    const name = gemini[4] ? `Gemini Nano Banana ${gemini[4]}` : `Gemini ${gemini[2]} ${gemini[3]!.toLowerCase() === "pro" ? "Pro" : "Flash"} Image`;
    const suffix = gemini[5]?.split("-").filter(Boolean).map(value => /^as$|^[124]k$/iu.test(value) ? value.toUpperCase() : "Preview").join(" ");
    return `${channel}${name}${suffix ? ` ${suffix}` : ""}${annotation}`;
  }
  return result;
}

function mediaPriceParameters(model: ModelDescriptor, parameters: Readonly<Record<string, unknown>>) {
  if (model.metadata?.langframeCatalog === true) return { parameters: langframePricingParameters(parameters), valid: true };
  if (model.metadata?.sourceVideoPriceMode !== "edit") return { parameters, valid: true };
  const mode = parameters.mode ?? model.parameters?.find(parameter => parameter.key === "mode")?.default;
  const hasVideo = parameters.has_reference_video;
  if ((mode === "generate" && hasVideo === true) || (mode === "edit" && hasVideo === false)) return { parameters, valid: false };
  return { parameters: (mode === undefined || mode === "auto") && typeof hasVideo === "boolean"
    ? { ...parameters, mode: hasVideo ? "edit" : "generate" } : parameters, valid: true };
}

/** A Jiasu video observation needs the actual reference-video billing facts.
 * Missing facts cannot mean zero references or reuse a different video sample.
 */
function jiasuMeasuredVideoReferenceMatch(model: ModelDescriptor, measured: Record<string, unknown>,
  current: Readonly<Record<string, unknown>>, previous: Readonly<Record<string, unknown>>): boolean {
  let jiasu = model.metadata?.jiasuVideoContract === true;
  try { jiasu ||= new URL(String(measured.sourceUrl ?? "")).origin === "https://ai.jiasuapi.com"; } catch { /* No source URL. */ }
  if (!jiasu || !model.operations.some(operation => operation.startsWith("video."))) return true;
  const facts = (values: Readonly<Record<string, unknown>>) => {
    const native = Array.isArray(values.videos) ? values.videos : undefined;
    const materials = Array.isArray(values.materials) ? values.materials.filter(value => value && typeof value === "object" &&
      (value as Record<string, unknown>).type === "video") : undefined;
    const references = native || materials ? [...(native ?? []), ...(materials ?? [])] : undefined;
    const videoMode = values.video_input === "none" || values.video_input === "video" ? values.video_input : undefined;
    const referenceMode = values.has_reference_video === true ? "video" : values.has_reference_video === false ? "none" : undefined;
    const declared = videoMode ?? referenceMode;
    const mode = declared ?? (references ? references.length ? "video" : "none" : undefined);
    const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
    const numericFact = (keys: string[]) => {
      const declaredValues = keys.filter(key => values[key] !== undefined).map(key => number(values[key]));
      return { value: declaredValues[0], valid: declaredValues.every(value => value !== undefined && value === declaredValues[0]) };
    };
    const declaredCount = numericFact(["reference_video_count", "input_video_count", "video_count"]);
    const declaredSeconds = numericFact(["reference_video_duration_seconds", "total_input_video_duration_seconds", "input_video_duration_seconds"]);
    const count = declaredCount.value ?? references?.length ?? (mode === "none" ? 0 : undefined);
    const durations = references?.map(value => value && typeof value === "object"
      ? number((value as Record<string, unknown>).duration_seconds) : undefined);
    const measuredSeconds = durations?.every(value => value !== undefined) ? durations.reduce((sum, value) => sum + value!, 0) : undefined;
    const seconds = declaredSeconds.value ?? measuredSeconds ?? (mode === "none" ? 0 : undefined);
    const declarationsAgree = (values.video_input === undefined || videoMode !== undefined) &&
      (values.has_reference_video === undefined || referenceMode !== undefined) &&
      (!videoMode || !referenceMode || videoMode === referenceMode) && declaredCount.valid && declaredSeconds.valid &&
      (references === undefined || count === references.length) &&
      (measuredSeconds === undefined || seconds === measuredSeconds) &&
      (references?.every(value => !value || typeof value !== "object" ||
        (value as Record<string, unknown>).duration_seconds === undefined ||
        (number((value as Record<string, unknown>).duration_seconds) ?? 0) > 0) ?? true);
    const consistent = declarationsAgree && (mode === "none" ? count === 0 && seconds === 0 : mode === "video" ?
      count !== undefined && Number.isInteger(count) && count > 0 && seconds !== undefined && seconds > 0 : false);
    return { mode, count, seconds, consistent };
  };
  const a = facts(current), b = facts(previous);
  return a.consistent && b.consistent && a.mode === b.mode && a.count === b.count && a.seconds === b.seconds;
}

function videoPriceAliases(model: ModelDescriptor, parameters: Readonly<Record<string, unknown>>) {
  if (!model.operations.some(operation => operation.startsWith("video."))) return parameters;
  const values = { ...parameters };
  for (const [canonical, aliases] of modelParameterAliases(model)) {
    const alias = aliases.find(key => parameters[key] !== undefined);
    if (parameters[canonical] === undefined && alias) values[canonical] = parameters[alias];
  }
  return values;
}

function videoParameterPriceIssue(model: ModelDescriptor, parameters: Readonly<Record<string, unknown>>): string | undefined {
  if (!model.operations.some(operation => operation.startsWith("video.")) || !model.parameters?.length) return;
  const values = { ...Object.fromEntries(model.parameters.filter(parameter => parameter.default !== undefined).map(parameter => [parameter.key, parameter.default])), ...parameters };
  const sourceOmni12 = isSecureOmni12Contract(model) && parameters.has_reference_video === true;
  if (sourceOmni12 && secureOmni12BillingSeconds(model, parameters) === undefined) return "请读取源视频时长并选择跟随源视频";
  for (const [canonical, aliases] of modelParameterAliases(model)) {
    if (aliases.some(alias => parameters[canonical] !== undefined && parameters[alias] !== undefined && parameters[canonical] !== parameters[alias])) return "当前参数不支持，请重新选择";
  }
  if (model.metadata?.videoResolutionValueMode === "derived-size" && values.resolution !== undefined) {
    const mappings = model.metadata.videoDerivedSizeMappings as Readonly<Record<string, Readonly<Record<string, string>>>> | undefined;
    const sizes = typeof values.resolution === "string" ? mappings?.[values.resolution] : undefined;
    const size = typeof values.aspect_ratio === "string" ? sizes?.[values.aspect_ratio]
      : typeof values.size === "string" && Object.values(sizes ?? {}).includes(values.size) ? values.size : undefined;
    if (!size || values.size !== undefined && values.size !== size) return "当前像素尺寸与换算档位不一致";
  }
  if (model.id === "seedance2.5" && model.metadata?.videoResolutionValueMode === "application-price-tier" &&
      model.metadata?.supplier === "cyberafei") {
    const source = model.metadata.videoPriceResolutionSource as Record<string, unknown> | undefined;
    if (source?.origin === "https://api.3365api.cn" && source.fullModelId === model.id &&
        ["图片视频模型综合分组", "特价seedance2.0"].includes(String(source.group))) {
      const issue = cyberafeiSeedance25SizePreferenceIssues(values)[0];
      if (issue) return issue.message;
    }
  }
  if (model.metadata?.resolutionRangeUnverified === true && model.metadata?.videoResolutionAllowsCustom !== true && model.metadata?.videoResolutionValueMode !== "derived-size" && values.resolution !== undefined &&
      values.resolution !== confirmedVideoParameterDefault(model, "resolution")) return "当前分辨率未确认，请选择供应商默认";
  for (const key of ["duration", "seconds"]) {
    if (sourceOmni12) continue;
    const descriptor = getModelParameterDescriptor(model, key, values);
    if (!descriptor || values[key] === undefined) continue;
    const confirmedUpperBound = descriptor.constraints?.some(constraint => constraint.max !== undefined &&
      constraint.when.every(condition => condition.values.some(value => value === values[condition.parameter]))) ?? false;
    const control = videoDurationControl("video-generation", descriptor, values[key], model.metadata?.durationRangeUnverified === true, confirmedUpperBound, videoDurationControlContext(model, key));
    // A dropdown-only presentation does not change an open wire contract or
    // invalidate an existing explicit value for price calculation.
    const acceptsExplicitDuration = descriptor.allowCustomValue === true || model.metadata?.durationRangeUnverified !== true &&
      (model.metadata?.source === "manual" || model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test");
    if (control?.kind === "unavailable" && !acceptsExplicitDuration && values[key] !== control.confirmedDefault) return "当前时长范围未确认，请选择供应商默认";
    if (control?.kind === "range" && control.invalidValue !== undefined) return "当前参数不支持，请重新选择";
    if (!validateModelParameters({ parameters: [descriptor] }, { [key]: values[key] }).valid) return "当前参数不支持，请重新选择";
  }
}

function incompletePostProcessingPrice(model: ModelDescriptor | null | undefined): boolean {
  return model?.metadata?.topazPostProcessing === true && model.metadata.priceConditionsIncomplete === true;
}

export function modelPriceSummary(model: ModelDescriptor | undefined, parameters: Readonly<Record<string, unknown>>, operation?: ProviderOperation): string {
  if (!model) return "价格未知";
  if (incompletePostProcessingPrice(model)) return typeof model.metadata?.topazTariffDetails === "string"
    ? model.metadata.topazTariffDetails : "按" + model.metadata?.priceConditions + "计价";
  if (model.metadata?.jiasuVideoContract === true && (parameters.routing_order !== undefined || parameters.routing_preference !== undefined))
    return "按实际成交型号公开价与当前分组倍率结算；门面报价仅供展示";
  model = applyUserImageSizePresets(normalizeTk1688CnyModel(model));
  parameters = videoPriceAliases(model, parameters);
  const parameterIssue = videoParameterPriceIssue(model, parameters);
  if (parameterIssue) return parameterIssue;
  const media = mediaPriceParameters(model, parameters);
  if (!media.valid) return "当前模式与参考视频不匹配";
  parameters = media.parameters;
  const pricing = model.pricing;
  // Jijiu classifies custom pixel sizes on its server without a published
  // pixel-to-tier formula. Keep its tariff visible without choosing a rate.
  if (model.metadata?.miaowuInputVideoPricing) return modelPickerPriceData(model);
  if (model.metadata?.jijiuVideoContract === true && parameters.size !== undefined &&
      pricing?.tiers?.some(tier => tier.conditions?.some(condition => ["resolution", "size_tier", "image_size"].includes(condition.parameter))))
    return modelPickerPriceData(model);
  const image = model.operations.some(operation => operation.startsWith("image."))
    ? evaluateImageParameters(model, parameters) : undefined;
  const tier = image ? image.resolutionTier : String(parameters.size_tier ?? parameters.resolution ?? parameters.image_size ?? "").toUpperCase()
    || model.parameters?.find(p => p.key === "size")?.options?.find(option => option.value === parameters.size)?.label.match(/\b[124]K\b/iu)?.[0]?.toUpperCase();
  const quality = parameters.quality ?? model.parameters?.find(p => p.key === "quality")?.default;
  const measured = model.metadata?.priceSource === "generated-result" && model.metadata.measuredPrice &&
    typeof model.metadata.measuredPrice === "object" && !Array.isArray(model.metadata.measuredPrice)
    ? model.metadata.measuredPrice as Record<string, unknown> : undefined;
  if (measured && typeof model.metadata?.priceLabel === "string") {
    const previousParameters = measured.parameters && typeof measured.parameters === "object" && !Array.isArray(measured.parameters)
      ? measured.parameters as Record<string, unknown> : {};
    if (measured.parameterScope === "exact") {
      const defaults = Object.fromEntries((model.parameters ?? []).filter(parameter => parameter.default !== undefined)
        .map(parameter => [parameter.key, parameter.default]));
      const equivalentDefaults = measured.equivalentDefaults && typeof measured.equivalentDefaults === "object" && !Array.isArray(measured.equivalentDefaults)
        ? measured.equivalentDefaults as Record<string, unknown> : {};
      const matches = measuredPriceScopeMatches({ ...defaults, ...parameters }, previousParameters, equivalentDefaults);
      return `${matches ? "" : "当前组合未测价；上次 "}${model.metadata.priceLabel}`;
    }
    const sampledResolution = String(measured.resolution ?? previousParameters.resolution ?? "").toUpperCase().replace("×", "X");
    const sampledSize = previousParameters.size ?? (/^\d+X\d+$/u.test(sampledResolution) ? sampledResolution : undefined);
    const dimensionChanged = Boolean(tier && tier !== sampledResolution) ||
      Boolean(parameters.size !== undefined && (sampledSize !== undefined
        ? String(parameters.size).toUpperCase().replace("×", "X") !== String(sampledSize).toUpperCase().replace("×", "X") : !tier));
    const qualityChanged = quality !== undefined && String(quality) !== String(measured.quality ?? previousParameters.quality);
    const billingParameterChanged = ["n", "duration", "seconds", "generate_audio", "generateAudio", "audio", "mode", "has_reference_video", "has_reference_image", "has_reference_audio",
      "ratio", "aspect_ratio", "aspectRatio", "fps", "frame_rate", "reference_images", "image_urls", "images", "reference_audio", "audio_url"].some(key => {
      const current = parameters[key] ?? model.parameters?.find(parameter => parameter.key === key)?.default;
      const previous = previousParameters[key] ?? (key === "has_reference_video" ?
        previousParameters.video_input === "video" ? true : previousParameters.video_input === "none" ? false : undefined : undefined);
      if (["has_reference_image", "has_reference_video", "has_reference_audio"].includes(key) && current === false && previous === undefined) return false;
      if (current && typeof current === "object" || previous && typeof previous === "object")
        return !measuredPriceScopeMatches({ [key]: current }, { [key]: previous });
      return current !== undefined && String(current) !== String(previous);
    });
    const referenceChanged = !jiasuMeasuredVideoReferenceMatch(model, measured, parameters, previousParameters);
    return `${dimensionChanged || qualityChanged || billingParameterChanged || referenceChanged ? "当前组合未测价；上次 " : ""}${model.metadata.priceLabel}`;
  }
  if (pricing) {
    const defaults = Object.fromEntries((model.parameters ?? []).filter(p => p.default !== undefined).map(p => [p.key, p.default]));
    const basePriceParameters = image?.pricingParameters ?? { ...defaults, ...parameters, resolution: parameters.resolution ?? (tier || defaults.resolution), quality };
    const priceParameters = model.metadata?.jijiuVideoContract === true ? jijiuVideoPricingParameters(model.id, basePriceParameters, model.pricing) : basePriceParameters;
    const selectedQuote = selectModelQuote(model, priceParameters, { operation });
    const amount = operation ? selectedQuote.amount : modelPriceAmount(selectedQuote.pricing!, priceParameters);
    const evidence = selectedModelPriceTier(pricing, priceParameters)?.evidence ?? pricing.evidence;
    const historical = evidence ? evidence.status === "retained" : model.metadata?.priceStatus === "partial" ||
      typeof model.metadata?.priceLabel === "string" && model.metadata.priceLabel.endsWith("（上次价格）");
    const unit = pricing.billingUnit === "second" || pricing.kind === "per-second" ? "秒" : pricing.billingUnit === "request" || pricing.kind === "per-request" ? "次" : "张";
    if (amount !== undefined && ["per-image", "per-request", "per-second", "tiered"].includes(pricing.kind)) return `${historical ? "上次 " : ""}${model.metadata?.tk1688Catalog === true && pricing.currency === "CNY" ? `¥${amount}` : `${amount} ${pricing.currency === "credits" ? "额度" : pricing.currency}`} / ${unit}${pricing.confidence === "exact" ? "" : "（参考）"}${historical && evidence?.checkedAt ? ` · 采样时间 ${evidence.checkedAt}` : ""}${pricing.timeMultipliers?.length ? "（上海当前时段价，以提交时刻为准）" : ""}`;
    if (pricing.kind === "token") {
      if ((pricing.sourceUrl === "https://token.secure-skill.com/api/v1/pricing/channels" || pricing.sourceUrl === LANGFRAME_CATALOG_URL) &&
        pricing.tiers?.some(tier => tier.conditions?.some(condition => ["resolution", "has_reference_video"].includes(condition.parameter)))) {
        const resolution = String(parameters.resolution ?? defaults.resolution ?? "").toLowerCase();
        const reference = parameters.has_reference_video ?? parameters.hasReferenceVideo;
        // Connected media is not always present in parameter values. Only an
        // explicit reference-video fact can choose the cheaper/different tier.
        const hasReference = reference === true || reference === "true" ? "true" : reference === false || reference === "false" ? "false" : undefined;
        const output = pricing.tiers.filter(tier => Number.isFinite(tier.price) && tier.price >= 0 &&
          tier.conditions?.some(condition => condition.parameter === "token_kind" && condition.value === "output") &&
          (!resolution || tier.conditions?.some(condition => condition.parameter === "resolution" && condition.value.toLowerCase() === resolution)) &&
          (hasReference === undefined || tier.conditions?.some(condition => condition.parameter === "has_reference_video" && condition.value === hasReference)));
        if (!output.length) return "当前分辨率/参考视频组合未报价（按 token 计费）";
        const prices = output.map(tier => tier.price), minimum = Math.min(...prices), maximum = Math.max(...prices);
        const symbol = pricing.currency === "CNY" || pricing.currency === "RMB" ? "¥" : pricing.currency === "USD" ? "$" : `${pricing.currency} `;
        const rate = `${symbol}${minimum}${maximum === minimum ? "" : `–${maximum}`}/1M tokens`;
        const conditions = [!resolution ? "分辨率未确认" : "", hasReference === undefined ? "参考视频条件未确认" : ""].filter(Boolean);
        const previous = typeof model.metadata?.priceLabel === "string" && model.metadata.priceLabel.endsWith("（上次价格）");
        return `${previous ? "上次 " : ""}${resolution ? `${resolution === "4k" ? "4K" : resolution} · ` : ""}${hasReference === undefined ? "输出 " : hasReference === "true" ? "含参考视频 " : "不含参考视频 "}${rate}${conditions.length ? `（${conditions.join("，")}）` : ""}`;
      }
      // Media generation can additionally charge image/video token components;
      // a text input/output pair alone is not its complete quote.
      if (pricing.imageOutputPerMillion !== undefined || model.operations.some(operation =>
        operation.startsWith("image.") || operation.startsWith("video.") || operation === "music.generate"))
        return "按实际用量计费，详见价格说明";
      const input = tokenComponentRate(pricing, "input"), output = tokenComponentRate(pricing, "output");
      const symbol = pricing.currency === "CNY" || pricing.currency === "RMB" ? "¥" : pricing.currency === "USD" ? "$" : `${pricing.currency} `;
      const rates = [input === undefined ? "" : `输入 ${symbol}${input}/1M`, output === undefined ? "" : `输出 ${symbol}${output}/1M`].filter(Boolean);
      const previous = typeof model.metadata?.priceLabel === "string" && model.metadata.priceLabel.endsWith("（上次价格）") ? "上次 " : "";
      const conditions = pricing.tiers?.some(tier => tier.conditions?.some(condition => condition.parameter === "token_context_tier")) ? "上下文档位与用量" : "实际用量";
      return previous + (rates.length ? `${rates.join(" · ")}${pricing.tiers?.some(tier => tier.conditions?.some(condition => condition.parameter === "token_kind" && condition.value.startsWith("cache_"))) ? "（含缓存条件）" : ""}`
        : `按${conditions}计费，详见价格说明`);
    }
  }
  return typeof model.metadata?.priceLabel === "string" ? displayPriceLabel(model.metadata.priceLabel, model.metadata?.priceStatus) : "价格未知";
}

/** The estimate and its tariff branch share parameter defaults, aliases and validation. */
export function modelParameterPricing(model: ModelDescriptor | null | undefined, parameters: Readonly<Record<string, unknown>>, operation?: ProviderOperation) {
  if (!model) return undefined;
  if (incompletePostProcessingPrice(model)) {
    const rate = model.metadata?.topazPricePer24OutputMp, mp = parameters.output_megapixels;
    if (model.id === "topaz-upscale-precision" && typeof rate === "number" && Number.isFinite(rate) && rate >= 0 &&
        typeof mp === "number" && Number.isFinite(mp) && mp >= 0.01 && mp <= 512)
      return { estimate: { cost: `${Number((Math.ceil(mp / 24) * rate).toPrecision(12))} CNY`, parameters, tierIndex: undefined } };
    return undefined;
  }
  if (isExplicitEmptyChatVideoContract(model) && ["duration", "seconds", "duration_seconds", "resolution", "ratio", "aspect_ratio", "aspectRatio",
    "size", "n", "count", "fps", "seed", "mode", "width", "height", "quality", "generate_audio"].some(key =>
    parameters[key] !== undefined && parameters[key] !== null && parameters[key] !== "")) return undefined;
  if (model.metadata?.jijiuBillingSecondsConflict === true && jijiuVideoPricingParameters(model.id, parameters, model.pricing).has_video_ref !== false) return undefined;
  if (model.metadata?.jiasuVideoContract === true && (parameters.routing_order !== undefined || parameters.routing_preference !== undefined)) return undefined;
  if (model.metadata?.referenceVideoPricingUnpublished === true && parameters.has_reference_video !== false) return undefined;
  const capabilitySource = model.metadata?.videoCapabilitySource as Record<string, unknown> | undefined;
  const chuangxiangWan = model.metadata?.chuangxiangWanVideoContract === true && isChuangxiangWanVideoModel(model.id) &&
    capabilitySource?.url === "https://vapi.chuangxiangai.asia/api/v1/model-plaza" && capabilitySource.groupId === "27";
  const jijiuInputSeconds = model.metadata?.jijiuVideoContract === true && model.metadata.jijiuReferenceVideoDurationBilling === true &&
    model.metadata.documentationUrl === "https://newapi.jijiucanvas.com/docs/api-docs.md" &&
    ["SD2.0满血稳定933-线路二", "官转seedance-2.5全参"].includes(model.id);
  const secureOmni12 = isSecureOmni12Contract(model);
  const combinedDuration = isChentuCombinedVideoQuote(model) || isCangyuanCombinedVideoQuote(model);
  const billedSeconds = chuangxiangWan ? chuangxiangWanBillingSeconds(model.id, parameters)
    : jijiuInputSeconds ? jijiuVideoBillingSeconds(model.id, parameters) : secureOmni12 ? secureOmni12BillingSeconds(model, parameters)
    : combinedDuration ? chentuCombinedBillingSeconds(parameters) : undefined;
  if ((chuangxiangWan || jijiuInputSeconds || secureOmni12 || combinedDuration) && billedSeconds === undefined) return undefined;
  if (chuangxiangWan) parameters = normalizeChuangxiangVideoParameters({ connectionId: "quote-only", idempotencyKey: "quote-only", operation: "video.generate", prompt: "", model: model.id, parameters });
  if (model.metadata?.mikotoImageContract === true && model.metadata.imageResolutionTierParameter === "size_tier" &&
      mikotoImageRatioIssues(parameters).length) return undefined;
  model = applyUserImageSizePresets(normalizeTk1688CnyModel(model));
  parameters = videoPriceAliases(model, parameters);
  if (videoParameterPriceIssue(model, parameters)) return undefined;
  const media = mediaPriceParameters(model, parameters);
  if (!media.valid) return undefined;
  parameters = media.parameters;
  const pricing = model.pricing;
  if (!pricing || !["per-image", "per-request", "per-second", "tiered"].includes(pricing.kind)) return undefined;
  if (model.metadata?.jijiuVideoContract === true && parameters.size !== undefined &&
      pricing.tiers?.some(tier => tier.conditions?.some(condition => ["resolution", "size_tier", "image_size"].includes(condition.parameter)))) return undefined;
  // This edit core sends source URLs in chat messages. Saved resolution values
  // are not wire fields and cannot establish a conditional output tariff.
  if (model.metadata?.videoCoreEditOnly === true && (model.metadata.videoEffectiveMode === "edit" || parameters.mode === "edit") &&
      pricing.tiers?.some(tier => tier.conditions?.some(condition => ["resolution", "size", "size_tier", "image_size"].includes(condition.parameter)))) return undefined;
  const values = { ...Object.fromEntries((model.parameters ?? []).filter(p => p.default !== undefined).map(p => [p.key, p.default])), ...parameters };
  const declaredValues = Object.fromEntries(Object.entries(values).filter(([key]) => getModelParameterDescriptor(model, key, values, operation) &&
    !(secureOmni12 && parameters.has_reference_video === true && ["duration", "seconds"].includes(key))));
  const validationModel = secureOmni12 && parameters.has_reference_video === true
    ? { ...model, parameters: model.parameters?.filter(parameter => !["duration", "seconds"].includes(parameter.key)) ?? [] } : model;
  if (model.parameters?.length && !validateModelParameters(validationModel, declaredValues, operation).valid) return undefined;
  const image = model.operations.some(operation => operation.startsWith("image."))
    ? evaluateImageParameters(model, parameters) : undefined;
  const resolution = values.size_tier ?? values.resolution ?? values.image_size;
  const basePriceParameters = image?.pricingParameters ?? { ...values, ...(resolution ? { resolution } : {}) };
  if (image && (imageParameterPriceIssues(model, image.requestParameters).length ||
      mikotoDeclaredImageParameterIssues(model, image.requestParameters).length)) return undefined;
  const priceParameters = model.metadata?.jijiuVideoContract === true ? jijiuVideoPricingParameters(model.id, basePriceParameters, model.pricing) : basePriceParameters;
  const quote = selectModelQuote(model, priceParameters,
    { operation: operation ?? (model.operations.length === 1 ? model.operations[0] : undefined) });
  const perTask = pricing.billingUnit === "request" || pricing.kind === "per-request" || pricing.billingUnit === "second" || pricing.kind === "per-second";
  const managed = model.metadata?.catalogPriceEvidence && typeof model.metadata.catalogPriceEvidence === "object" &&
    (model.metadata.catalogPriceEvidence as { schemaVersion?: unknown }).schemaVersion === 1;
  const tkSelfopVideo = model.metadata?.tk1688SelfopVideo === true && model.metadata.supplier === "tk1688" &&
    model.metadata.documentationUrl === "https://tk1688.com/docs#doc-video";
  const count = tkSelfopVideo || managed && (pricing.billingUnit === "request" || pricing.kind === "per-request")
    ? catalogRequestBillingCount(model, values) : Number(values.n ?? (perTask ? model.metadata?.fixedRequestCount : model.metadata?.fixedOutputCount) ?? 1);
  if (count === undefined) return undefined;
  if (!Number.isInteger(count) || count < 1) return undefined;
  const perSecond = pricing.billingUnit === "second" || pricing.kind === "per-second";
  const duration = billedSeconds ?? Number(values.duration ?? values.duration_seconds ?? values.seconds);
  if (perSecond && (!Number.isFinite(duration) || duration <= 0 || model.metadata?.approximateVideoDurationSeconds || model.metadata?.billingIncludesInputDuration === true && billedSeconds === undefined)) return undefined;
  const amount = quote.amount;
  if (amount === undefined) {
    const last = quote.historicalUnitAmount;
    const checkedAt = quote.tier?.evidence?.checkedAt ?? pricing.evidence?.checkedAt ?? pricing.checkedAt;
    if (!image || last === undefined || !Number.isFinite(last) || last < 0 ||
        pricing.timeMultipliers?.length || quote.tier?.referenceVideoUnitAmount !== undefined ||
        pricing.tiers?.length && !quote.tier || !pricing.sourceUrl ||
        !Number.isFinite(Date.parse(checkedAt)) || model.metadata?.publicCatalogOnly === true) return undefined;
    const unit = perSecond ? "秒" : perTask ? "次" : "张";
    return { historicalUnitPrice: `上次 ${last} ${pricing.currency === "credits" ? "额度" : pricing.currency} / ${unit} · ${checkedAt}` };
  }
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  if (model.metadata?.cangyuanCurrentContract === "gemini-nano-banana-3" && values.layer === true && pricing.billingUnit === "image") {
    const maximum = Number(values.layer_max_count ?? 4);
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 6) return undefined;
    const cap = Number((amount * maximum).toPrecision(12));
    return { estimate: { cost: `${amount} ${pricing.currency}/层，最多 ${cap} ${pricing.currency}`,
      tierIndex: quote.tier ? pricing.tiers?.indexOf(quote.tier) : undefined, parameters: priceParameters } };
  }
  const total = Number(((amount * (perSecond ? duration : 1) + (quote.additionalRequestAmount ?? 0)) * count).toPrecision(12));
  if (!Number.isFinite(total)) return undefined;
  return { amounts: { total, rate: amount, unit: perSecond ? "秒" : perTask ? "次" : "张" },
    estimate: { cost: `${total} ${pricing.currency === "credits" ? "额度" : pricing.currency}${pricing.confidence === "exact" ? "" : "（参考）"}${pricing.timeMultipliers?.length ? "（上海当前时段价，以提交时刻为准）" : ""}`,
    tierIndex: quote.tier ? pricing.tiers?.indexOf(quote.tier) : undefined, parameters: priceParameters } };
}

export function modelEstimatedQuote(model: ModelDescriptor | null | undefined, parameters: Readonly<Record<string, unknown>>, operation?: ProviderOperation) {
  return modelParameterPricing(model, parameters, operation)?.estimate;
}

/** A preview of the selected request, separate from the supplier's unit price. */
export function modelEstimatedCost(model: ModelDescriptor | null | undefined, parameters: Readonly<Record<string, unknown>>): string | undefined {
  return modelEstimatedQuote(model, parameters)?.cost;
}

/** The current selection can use its parameters; other candidate menus keep
 * their complete independent tariff summary. */
export function currentSupplierUnitPrice(model: ModelDescriptor | undefined, parameters: Readonly<Record<string, unknown>>, operation?: ProviderOperation): string {
  if (incompletePostProcessingPrice(model) || model?.metadata?.langframeCatalog === true ||
      model?.id === "seedance-2.5-s" && model.metadata?.cangyuanVideoPricingSource) return modelPriceSummary(model, parameters, operation);
  const pricing = model?.pricing;
  // The selected resolution determines this unit rate even before the user chooses a duration.
  if (model?.metadata?.jijiuVideoContract === true && pricing?.kind === "tiered" &&
      pricing.tiers?.length && pricing.tiers.every(tier => tier.dimension === "resolution" && !tier.conditions && !tier.otherwise) &&
      typeof parameters.resolution === "string" && !parameters.size) {
    const values = jijiuVideoPricingParameters(model.id, parameters, model.pricing);
    const quote = selectModelQuote(model, values, { operation });
    if (quote.tier && quote.amount !== undefined) return modelPriceSummary(model, parameters, operation);
  }
  return modelPickerPriceCompact(model);
}

/** Compare only the exact model and supported parameter combination in this connection. */
export function comparableModelPrice(models: readonly import("@super-canvas/providers").ModelDescriptor[], id: string | undefined, parameters: Readonly<Record<string, unknown>>): string {
  const model = models.find(item => item.id === id);
  if (!model) return id ? "当前分组无此型号" : "未选择型号";
  parameters = videoPriceAliases(model, parameters);
  const parameterIssue = videoParameterPriceIssue(model, parameters);
  if (parameterIssue) return parameterIssue;
  if (model.parameters?.some(parameter => {
    const resolved = getModelParameterDescriptor(model, parameter.key, parameters);
    return parameters[parameter.key] !== undefined && (!resolved || !resolved.allowCustomValue && resolved.options?.length && !resolved.options.some(option => String(option.value) === String(parameters[parameter.key])));
  })) return "当前参数不支持";
  const price = modelPriceSummary(model, parameters);
  return price === "价格未知" ? "同型号未报价" : `同型号 ${price}`;
}
