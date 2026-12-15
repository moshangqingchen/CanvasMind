"use client";
import { useId, useState, type ReactNode } from "react";
import type { ModelParameterDescriptor, ModelParameterOption } from "@super-canvas/providers";
import type { GenerationNodeType } from "../../../lib/graph-ui";
import { coerceParameterInput, parameterValueForModel, modelParameterAliases, usesSecureSeedreamSizePrecedence } from "../../../lib/model-parameters";
import { videoDurationControl, videoDurationControlContext, confirmedVideoParameterDefault } from "../../../lib/video-duration-control";
import { isImageRatioParameter } from "../../../lib/native-image-resolution";
import { parameterOptionDisplayLabel } from "../../../lib/parameter-display";
import { Dropdown, type DropdownOption } from "../../../components/ui/Dropdown";
import { Switch } from "../../../components/ui/Switch";
import { RatioIcon } from "../../../components/ui/RatioIcon";
import { NumberStepper } from "../../../ui/NumberStepper";
import { DimensionsControl } from "./dimensions-control";
import { controlId, jijiuVideoAspectRatioPresets, savedSelectValueMissingFromDescriptor, setParameterValueWithSizeExclusivity,
  hasIndependentImageTier, usesCangyuanQualityTier, imageDimensionsPresentation, type SizeAspectRatioContext, type ResolutionTierShortcut } from "./parameter-rules";
import { imageDimensionsIntent } from "./image-dimensions-intent";
import styles from "./parameter-fields.module.css";

function ParameterSuggestions({
  id, descriptor, presets, value, disabledReason, update, ratio = false,
}: {
  id: string;
  descriptor: ModelParameterDescriptor;
  presets: Array<{ value: string; label: string }>;
  value: string;
  disabledReason?: string;
  update: (value: string) => void;
  ratio?: boolean;
}) {
  // This choice controls presentation only. It must never become a request value.
  const customChoice = "__custom_ratio__";
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const custom = editingValue === value || value !== "" && !presets.some(option => option.value === value);
  const autoOption = presets.find(option => option.value === "auto");
  const automaticLabel = autoOption?.label ?? "自动";
  const quality = ["quality", "image_quality", "output_quality"].includes(descriptor.key);
  const requiresInput = descriptor.required && descriptor.default === undefined;
  return (
    <>
      <Dropdown id={id} label={descriptor.label} value={custom ? customChoice : value} disabled={Boolean(disabledReason)}
        title={disabledReason ?? descriptor.description} required={descriptor.required} ariaInvalid={requiresInput && !value || undefined}
        options={[
          ...(ratio ? [{ value: autoOption ? "auto" : "__automatic_ratio_unavailable__", label: automaticLabel,
            disabled: !autoOption, disabledReason: !autoOption ? "当前型号未声明此自动比例；可选择供应商默认或输入自定义比例。" : undefined }] : []),
          { value: "", label: requiresInput ? "请选择" + descriptor.label : "供应商默认" },
          ...presets.filter(option => !ratio || option.value !== "auto").map(option => ({ ...option,
            label: quality ? parameterOptionDisplayLabel(descriptor.key, option.value, option.label) : option.label,
            detail: quality ? option.value : undefined,
            icon: ratio && /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/u.test(option.value) ? <RatioIcon ratio={option.value} /> : undefined })),
          { value: customChoice, label: "自定义" },
        ]}
        onChange={next => {
          if (next === customChoice) setEditingValue(value);
          else { setEditingValue(null); update(next); }
        }} />
      {custom && <input type={descriptor.control === "number" ? "number" : "text"} aria-label={`${descriptor.label}（自定义）`} value={value}
        min={descriptor.control === "number" ? descriptor.min : undefined} max={descriptor.control === "number" ? descriptor.max : undefined}
        step={descriptor.control === "number" ? descriptor.step : undefined}
        disabled={Boolean(disabledReason)} placeholder={descriptor.placeholder}
        title={disabledReason ?? descriptor.description} aria-required={descriptor.required}
        onChange={event => { setEditingValue(event.target.value); update(event.target.value); }} />}
    </>
  );
}

export function ParameterControl({
  nodeId,
  nodeType,
  modelId,
  descriptor,
  parameters,
  onChange,
  disabledReason,
  sizeAspectRatioContext,
  clampNumericInput,
  durationRangeUnverified,
  durationUpperBoundConfirmed,
  resolutionRangeUnverified,
  imageLayout,
  panelPresentation,
  hasParameterIssue,
  renderDimensionsLayout,
  hideResolutionShortcuts = false,
  onRequestAdvanced,
  dimensionsPresetLabel,
  unitPrice,
}: {
  nodeId: string;
  nodeType: GenerationNodeType;
  modelId?: string;
  descriptor: ModelParameterDescriptor;
  parameters: Record<string, unknown>;
  onChange: (parameters: Record<string, unknown>) => void;
  disabledReason?: string;
  sizeAspectRatioContext: SizeAspectRatioContext;
  clampNumericInput: boolean;
  durationRangeUnverified: boolean;
  durationUpperBoundConfirmed: boolean;
  resolutionRangeUnverified: boolean;
  imageLayout: boolean;
  panelPresentation: boolean;
  hasParameterIssue: boolean;
  renderDimensionsLayout?: (common: ReactNode, advanced: ReactNode) => ReactNode;
  hideResolutionShortcuts?: boolean;
  onRequestAdvanced?: () => void;
  dimensionsPresetLabel?: string;
  unitPrice?: (parameters: Record<string, unknown>) => string;
}) {
  // The same node can be configured in the inspector and a popover at once.
  // Each rendered control needs its own ID so labels target the local input.
  const instanceId = useId();
  const id = `${controlId(nodeId, descriptor.key)}-${instanceId}`;
  const aspectRatioKey = sizeAspectRatioContext.aspectRatioKey ?? "aspect_ratio";
  const value = descriptor.key === "size" && usesSecureSeedreamSizePrecedence(sizeAspectRatioContext.model)
    ? (parameterValueForModel(sizeAspectRatioContext.model, parameters, "size") ?? descriptor.default ?? "")
    : descriptor.key === aspectRatioKey &&
    parameters[aspectRatioKey] === undefined &&
    parameters.size !== undefined &&
    sizeAspectRatioContext.hasSizeControl
      ? ""
      : descriptor.key === "size" &&
          parameters.size === undefined &&
          parameters[aspectRatioKey] !== undefined
        ? ""
        : (parameterValueForModel(sizeAspectRatioContext.model, parameters, descriptor.key) ?? descriptor.default ?? "");
  const durationContext = videoDurationControlContext(sizeAspectRatioContext.model, descriptor.key);
  const ratioPresets = nodeType === "video-generation" ? jijiuVideoAspectRatioPresets(sizeAspectRatioContext.model, descriptor) : [];
  const durationControl = videoDurationControl(nodeType, descriptor, value, durationRangeUnverified, durationUpperBoundConfirmed, durationContext);
  const unverifiedValue = parameterValueForModel(sizeAspectRatioContext.model, parameters, descriptor.key) ?? "";
  const confirmedDefault = durationControl?.kind === "unavailable" ? durationControl.confirmedDefault
    : confirmedVideoParameterDefault(sizeAspectRatioContext.model, descriptor.key) === descriptor.default ? descriptor.default : undefined;
  const unverifiedValueMissing = unverifiedValue !== "" && (confirmedDefault === undefined || String(unverifiedValue) !== String(confirmedDefault));
  const selectOptions = durationControl?.kind === "select" ? durationControl.options : descriptor.options;
  const ratioControl = isImageRatioParameter(descriptor);
  const qualityControl = ["quality", "image_quality", "output_quality"].includes(descriptor.key);
  const savedSelectValueMissing = savedSelectValueMissingFromDescriptor(
    durationControl?.kind === "select" ? { ...descriptor, control: "select", options: selectOptions } : descriptor,
    value,
  );
  const hasSavedAlias = modelParameterAliases(sizeAspectRatioContext.model).find(([key]) => key === descriptor.key)?.[1]
    .some(alias => parameters[alias] !== undefined) === true;
  const canDisplaySingleOption = panelPresentation && !hasParameterIssue && !hasSavedAlias && !savedSelectValueMissing;
  const fixedOption = canDisplaySingleOption && descriptor.allowCustomValue !== true && selectOptions?.length === 1 && String(selectOptions[0]!.value) === String(value)
    ? selectOptions[0] : undefined;
  const pngLocked = panelPresentation && descriptor.key === "output_format" && parameters.background === "transparent" && String(value) === "png" && sizeAspectRatioContext.model?.metadata?.weaiMaskFieldIgnored !== true
    ? selectOptions?.find(option => String(option.value) === "png") : undefined;
  const optionPresentation = (option: ModelParameterOption): DropdownOption => ({ value: String(option.value),
    label: qualityControl ? parameterOptionDisplayLabel(descriptor.key, option.value, option.label) : option.label,
    detail: qualityControl ? String(option.value) : undefined,
    icon: ratioControl && /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/u.test(String(option.value)) ? <RatioIcon ratio={String(option.value)} /> : undefined });
  const emptyOptionLabel = descriptor.key === aspectRatioKey && parameters.size !== undefined && sizeAspectRatioContext.hasSizeControl
    ? "按精确尺寸" : descriptor.required && descriptor.default === undefined ? "请选择" + descriptor.label : "模型默认";
  const fullDropdownOptions: DropdownOption[] = [
    ...(ratioControl ? [{ value: (selectOptions ?? []).some(option => String(option.value) === "auto") ? "auto" : "__automatic_ratio_unavailable__",
      label: selectOptions?.find(item => String(item.value) === "auto")?.label ?? "自动",
      disabled: !(selectOptions ?? []).some(option => String(option.value) === "auto"),
      disabledReason: !(selectOptions ?? []).some(option => String(option.value) === "auto") ? "当前型号未声明此自动比例，请选择已列比例或模型默认。" : undefined }] : []),
    { value: "", label: emptyOptionLabel },
    ...(savedSelectValueMissing ? [{ value: String(value), label: `${String(value)}（已保存）`, disabled: nodeType === "video-generation" }] : []),
    ...(selectOptions ?? []).filter(option => !ratioControl || String(option.value) !== "auto").map(optionPresentation),
  ];
  // The implicit default/clear action is unnecessary for a fixed value, but
  // disabled choices still explain the exact contract and remain inspectable.
  const dropdownOptions = pngLocked || fixedOption
    ? fullDropdownOptions.filter(option => option.disabled || option.value === String((pngLocked ?? fixedOption)!.value))
    : fullDropdownOptions;
  const update = (raw: string | boolean) => {
    let nextValue = coerceParameterInput(descriptor, raw, nodeType);
    if (
      clampNumericInput && nodeType !== "video-generation" &&
      typeof nextValue === "number" &&
      Number.isFinite(nextValue)
    ) {
      nextValue = Math.min(
        descriptor.max ?? Number.POSITIVE_INFINITY,
        Math.max(descriptor.min ?? Number.NEGATIVE_INFINITY, nextValue),
      );
    }
    const next = setParameterValueWithSizeExclusivity(
      parameters,
      descriptor.key,
      nextValue,
      sizeAspectRatioContext,
    );
    if (
      descriptor.key === "output_format" &&
      nextValue !== "jpeg" &&
      nextValue !== "webp"
    ) {
      delete next.output_compression;
    }
    onChange(next);
  };
  const dimensionsParameters = (raw: string, tier?: ResolutionTierShortcut["label"] | null) =>
    imageDimensionsIntent(parameters, descriptor, sizeAspectRatioContext, nodeType, raw, tier);
  const updateDimensions = (raw: string, tier?: ResolutionTierShortcut["label"] | null) => onChange(dimensionsParameters(raw, tier));

  const nativeImageContract = nodeType === "image-generation" && imageLayout && (sizeAspectRatioContext.model?.metadata?.imageNativeParameterContract === true ||
    sizeAspectRatioContext.model?.metadata?.mikotoImageContract === true);
  const imageDimensions = nodeType === "image-generation" && imageLayout
    ? { ...imageDimensionsPresentation(descriptor), ...(nativeImageContract ? { label: sizeAspectRatioContext.model?.metadata?.imageUserSizePresets ? "比例与尺寸（W × H）" : descriptor.label } : {}) }
    : descriptor;
  if (imageDimensions.control === "dimensions") {
    const nativeQualityTier = usesCangyuanQualityTier(sizeAspectRatioContext.model)
      ? sizeAspectRatioContext.model?.parameters?.find(field => field.key === "quality") : undefined;
    const selectedQuality = parameters.quality ?? nativeQualityTier?.default;
    const qualityLabel = nativeQualityTier?.options?.find(option => option.value === selectedQuality)?.value;
    return (
      <>
      <DimensionsControl
        key={id}
        id={id}
        descriptor={imageDimensions}
        automaticTierLabel={sizeAspectRatioContext.model?.metadata?.chuangxiangSeriesContract === true ? "网页档" : "自动"}
        value={value}
        automaticQualityLabel={qualityLabel == null ? undefined : String(qualityLabel).toUpperCase()}
        savedTier={nativeQualityTier ? selectedQuality : parameters.size_tier ?? parameters[String(sizeAspectRatioContext.model?.metadata?.imageResolutionTierParameter ?? sizeAspectRatioContext.model?.metadata?.imageNativeResolutionParameter ?? "size_tier")]}
        useSavedResolutionTier={Boolean(sizeAspectRatioContext.model?.metadata?.imageUserSizePresets &&
          (parameters.size_tier !== undefined || parameters[String(sizeAspectRatioContext.model.metadata.imageResolutionTierParameter ?? sizeAspectRatioContext.model.metadata.imageNativeResolutionParameter ?? "size_tier")] !== undefined))}
        update={updateDimensions}
        unitPrice={unitPrice ? (raw, tier) => unitPrice(dimensionsParameters(raw, tier)) : undefined}
        readOnlyDimensions={descriptor.control === "select"}
        allowOptionalAlignment={!nativeImageContract}
        showContractDescription={nativeImageContract}
        showResolutionShortcuts={!hideResolutionShortcuts && !hasIndependentImageTier(sizeAspectRatioContext.model)}
        renderLayout={renderDimensionsLayout}
        presetLabel={dimensionsPresetLabel}
        onRequestAdvanced={onRequestAdvanced}
        explicitRatio={parameters.aspect_ratio ?? parameters.aspectRatio ?? parameters.ratio}
        independentSizePreferences={hasIndependentImageTier(sizeAspectRatioContext.model) || sizeAspectRatioContext.model?.metadata?.imageOpenSizePreferences === true || usesSecureSeedreamSizePrecedence(sizeAspectRatioContext.model)}
        panelPresentation={panelPresentation}
        allowSingleOptionDisplay={!hasSavedAlias && !hasParameterIssue}
      />
      {savedSelectValueMissing && <small role="status" className="parameter-help parameter-wide">已保存：{String(value)}；目录尺寸：{(descriptor.options ?? []).map(option => option.label).join(" / ") || "—"}</small>}
      </>
    );
  }

  if (descriptor.control === "toggle") {
    return (
      <div title={descriptor.description} className="parameter-switch-field">
        <Switch id={id} label={descriptor.label} checked={Boolean(value)} onChange={update} />
      </div>
    );
  }

  return (
    <div
      className={`field parameter-field${descriptor.key === "lyrics" || nodeType === "image-generation" && imageLayout && isImageRatioParameter(descriptor) ? " parameter-wide" : ""}${disabledReason ? " is-disabled" : ""}${panelPresentation && durationControl?.kind === "range" ? ` ${styles.durationField}` : ""}`}
    >
      {!(panelPresentation && durationControl?.kind === "range") && <label htmlFor={id} title={disabledReason ?? descriptor.description}>
        {descriptor.label}
      </label>}
      {panelPresentation && nodeType === "image-generation" && ["n", "count", "batch_size"].includes(descriptor.key) && descriptor.control === "number" ? (
        <NumberStepper id={id} ariaLabel={descriptor.label} value={String(value)} min={descriptor.min} max={descriptor.max} step={descriptor.step}
          disabled={Boolean(disabledReason)} invalid={hasParameterIssue} onChange={update} />
      ) : durationControl?.kind === "range" ? (
        <div className={`parameter-duration-range${panelPresentation ? ` ${styles.durationRange}` : ""}`}>
          {panelPresentation && <div className={styles.durationHeading}>
            <label htmlFor={id} title={disabledReason ?? descriptor.description}>{descriptor.label}</label>
            <output htmlFor={id}>{durationControl.invalidValue !== undefined ? `${durationControl.invalidValue}（已保存）` : `${durationControl.value} 秒`}</output>
          </div>}
          <div className="parameter-duration-track">
            <input
              id={id}
              className="parameter-duration-slider nodrag nopan"
              type="range"
              min={durationControl.min}
              max={durationControl.max}
              step={durationControl.step}
              value={durationControl.value}
              disabled={Boolean(disabledReason)}
              title={disabledReason ?? descriptor.description}
              aria-valuetext={durationControl.invalidValue !== undefined ? `已保存 ${durationControl.invalidValue}；候选 ${durationControl.value} 秒` : `${durationControl.value} 秒`}
              aria-invalid={durationControl.invalidValue !== undefined || undefined}
              aria-describedby={`${id}-bounds${durationContext.userFallbackRange ? ` ${id}-source` : ""}${durationControl.invalidValue !== undefined ? ` ${id}-saved` : ""}`}
              onChange={(event) => update(event.target.value)}
            />
            {!panelPresentation && <output htmlFor={id}>{durationControl.invalidValue !== undefined ? `${durationControl.invalidValue}（已保存）` : `${durationControl.value} 秒`}</output>}
          </div>
          <small id={`${id}-bounds`} className="parameter-duration-bounds">
            <span>{durationControl.min} 秒</span>
            <span>{durationControl.max} 秒</span>
          </small>
          {durationContext.userFallbackRange && <small id={`${id}-source`} className="parameter-help" data-duration-source="user-fallback">
            用户兜底范围：{durationControl.min}–{durationControl.max} 秒；完整依据见“参数与来源”。
          </small>}
          {durationControl.invalidValue !== undefined && <div id={`${id}-saved`} className="parameter-duration-saved parameter-help" role="status">
            <span>当前值：{durationControl.invalidValue} · 目录范围：{durationControl.min}–{durationControl.max} 秒 · 步长：{durationControl.step} 秒。</span>
            <button type="button" className="button nodrag nopan" disabled={Boolean(disabledReason)}
              onClick={() => update(String(durationControl.value))}>使用 {durationControl.value} 秒</button>
          </div>}
        </div>
      ) : durationControl?.kind === "unavailable" || nodeType === "video-generation" && descriptor.key === "resolution" && resolutionRangeUnverified && descriptor.allowCustomValue !== true && sizeAspectRatioContext.model?.metadata?.videoResolutionValueMode !== "derived-size" ? (
        <div className="parameter-duration-unavailable">
          {panelPresentation ? <Dropdown id={id} label={descriptor.label} value={String(unverifiedValue)} disabled={Boolean(disabledReason)}
            title={disabledReason ?? descriptor.description} describedBy={`${id}-unavailable`} required={descriptor.required}
            ariaInvalid={unverifiedValueMissing || hasParameterIssue || undefined} onChange={update} options={[
              { value: "", label: "供应商默认（未公开可选范围）" },
              ...(confirmedDefault !== undefined ? [{ value: String(confirmedDefault), label: `${String(confirmedDefault)}（已公布默认值）` }] : []),
              ...(unverifiedValueMissing ? [{ value: String(unverifiedValue), label: `${String(unverifiedValue)}（已保存）`, disabled: true }] : []),
            ]} /> : <select id={id} value={String(unverifiedValue)} disabled={Boolean(disabledReason)}
            title={disabledReason ?? descriptor.description} aria-describedby={`${id}-unavailable`}
            aria-invalid={unverifiedValueMissing || undefined} onChange={event => update(event.target.value)}>
            <option value="">供应商默认（未公开可选范围）</option>
            {confirmedDefault !== undefined && <option value={String(confirmedDefault)}>{String(confirmedDefault)}（已公布默认值）</option>}
            {unverifiedValueMissing && <option value={String(unverifiedValue)} disabled>{String(unverifiedValue)}（已保存）</option>}
          </select>}
          <small id={`${id}-unavailable`} role="status" className="parameter-help">
            当前值：{unverifiedValue !== "" ? String(unverifiedValue) : "供应商默认"} · 目录范围：—。
            {durationControl?.kind === "unavailable" && durationControl.reason}
            选择供应商默认会清除当前自定义值。
          </small>
        </div>
      ) : descriptor.control === "select" && descriptor.allowCustomValue === true && durationControl?.kind !== "select" ? (
        <ParameterSuggestions key={`${nodeId}:${modelId ?? ""}:${descriptor.key}`}
          id={id} descriptor={descriptor} presets={(selectOptions ?? []).map(option => ({ value: String(option.value), label: option.label }))}
          value={String(value)} disabledReason={disabledReason} update={update} ratio={ratioControl} />
      ) : descriptor.control === "select" && (ratioControl || qualityControl || panelPresentation) || panelPresentation && durationControl?.kind === "select" ? (
        <Dropdown id={id} label={descriptor.label} value={String(value)} disabled={Boolean(disabledReason)}
          title={disabledReason ?? descriptor.description} required={descriptor.required}
          ariaInvalid={nodeType === "video-generation" && savedSelectValueMissing || panelPresentation && hasParameterIssue || undefined}
          singleOptionDisplay={canDisplaySingleOption || pngLocked ? "static" : undefined}
          singleOptionDescription={pngLocked ? disabledReason : fixedOption ? "当前型号使用固定选项" : undefined}
          options={dropdownOptions} onChange={update} />
      ) : durationControl?.kind === "select" || descriptor.control === "select" ? (
        <select
          id={id}
          value={String(value)}
          disabled={Boolean(disabledReason)}
          title={disabledReason ?? descriptor.description}
          aria-required={descriptor.required}
          aria-invalid={nodeType === "video-generation" && savedSelectValueMissing || undefined}
          onChange={(event) => update(event.target.value)}
        >
          <option value="">{emptyOptionLabel}</option>
          {savedSelectValueMissing ? (
            <option value={String(value)} disabled={nodeType === "video-generation"}>{String(value)}（已保存）</option>
          ) : null}
          {(selectOptions ?? []).map((option) => (
            <option key={String(option.value)} value={String(option.value)}>
              {option.label}
            </option>
          ))}
        </select>
      ) : ratioPresets.length > 0 ? (
        <ParameterSuggestions key={`${nodeId}:${modelId ?? ""}:${descriptor.key}`}
          id={id} descriptor={descriptor} presets={ratioPresets} value={String(value)} disabledReason={disabledReason} update={update} ratio />
      ) : ratioControl && descriptor.control === "text" ? (
        <ParameterSuggestions key={`${nodeId}:${modelId ?? ""}:${descriptor.key}`} id={id} descriptor={descriptor}
          presets={(descriptor.options ?? []).map(option => ({ value: String(option.value), label: option.label }))}
          value={String(value)} disabledReason={disabledReason} update={update} ratio />
      ) : qualityControl && (descriptor.control === "text" || descriptor.control === "number") ? (
        <ParameterSuggestions key={`${nodeId}:${modelId ?? ""}:${descriptor.key}`} id={id} descriptor={descriptor}
          presets={(descriptor.options ?? descriptor.examples ?? []).map(option => ({ value: String(option.value), label: option.label }))}
          value={String(value)} disabledReason={disabledReason} update={update} />
      ) : descriptor.key === "lyrics" ? (
        <textarea id={id} value={String(value)} rows={6} maxLength={20000} disabled={Boolean(disabledReason)} placeholder="[Verse] 你的歌词…" onChange={event => update(event.target.value)} />
      ) : (
        <>
          <input
            id={id}
            type={descriptor.control === "number" ? "number" : "text"}
            value={String(value)}
            min={descriptor.min}
            max={descriptor.max}
            step={descriptor.step}
            disabled={Boolean(disabledReason)}
            title={disabledReason ?? descriptor.description}
            aria-required={descriptor.required}
            list={descriptor.options?.length ? `${id}-options` : undefined}
            placeholder={descriptor.placeholder}
            onChange={(event) => update(event.target.value)}
          />
          {descriptor.options?.length ? (
            <datalist id={`${id}-options`}>
              {descriptor.options.map((option) => (
                <option key={String(option.value)} value={String(option.value)}>
                  {option.label}
                </option>
              ))}
            </datalist>
          ) : null}
          {descriptor.allowCustomValue && <small className="parameter-help">
            {descriptor.options?.length ? `API 示例：${descriptor.options.map(option => String(option.value)).join(" / ")}。` : ""}
            {descriptor.required && descriptor.default === undefined ? "必填，按输入发送。" : "按输入发送；留空使用供应商默认值。"}
          </small>}
        </>
      )}
      {durationControl?.kind === "select" && savedSelectValueMissing && <small role="status" className="parameter-help">当前值：{String(value)} · 目录时长：{durationControl.options.map(option => option.label).join(" / ") || "—"}。</small>}
      {disabledReason && !pngLocked && <small className="parameter-help">{disabledReason}</small>}
    </div>
  );
}
