"use client";
import { useMemo, useState, type ReactNode } from "react";
import type { ModelParameterDescriptor, ModelParameterOption } from "@super-canvas/providers";
import { Dropdown } from "../../../components/ui/Dropdown";
import { ResolutionSegments } from "./resolution-segments";
import { Disclosure } from "../../../components/ui/Disclosure";
import { Switch } from "../../../components/ui/Switch";
import { RatioIcon } from "../../../components/ui/RatioIcon";
import { dimensionParts, canonicalDimension, resolutionTierShortcuts, activeResolutionTierForValue, resolutionOptionsForTier,
  resolutionTierFromLabel, resolutionTierForValue, sizeOnTierChange, parameterDataValue, RESOLUTION_TIER_LABELS, type ResolutionTierShortcut } from "./parameter-rules";

export function DimensionsControl({
  id,
  descriptor,
  value,
  savedTier,
  automaticQualityLabel,
  update,
  readOnlyDimensions = false,
  showAllResolutionTiers = false,
  useSavedResolutionTier = false,
  automaticOptions,
  automaticTierLabel = "自动",
  allowOptionalAlignment = true,
  showContractDescription = false,
  showResolutionShortcuts = true,
  explicitRatio,
  independentSizePreferences = false,
  panelPresentation = false,
  allowSingleOptionDisplay = true,
  renderLayout,
  onRequestAdvanced,
  presetLabel,
  unitPrice,
}: {
  id: string;
  descriptor: ModelParameterDescriptor;
  value: unknown;
  savedTier: unknown;
  automaticQualityLabel?: string;
  update: (raw: string, tier?: ResolutionTierShortcut["label"] | null) => void;
  readOnlyDimensions?: boolean;
  showAllResolutionTiers?: boolean;
  useSavedResolutionTier?: boolean;
  automaticOptions?: readonly ModelParameterOption[];
  automaticTierLabel?: string;
  allowOptionalAlignment?: boolean;
  showContractDescription?: boolean;
  showResolutionShortcuts?: boolean;
  explicitRatio?: unknown;
  independentSizePreferences?: boolean;
  panelPresentation?: boolean;
  allowSingleOptionDisplay?: boolean;
  renderLayout?: (common: ReactNode, advanced: ReactNode) => ReactNode;
  onRequestAdvanced?: () => void;
  presetLabel?: string;
  unitPrice?: (raw: string, tier?: ResolutionTierShortcut["label"] | null) => string;
}) {
  const initial = useMemo(() => dimensionParts(value), [value]);
  const [width, setWidth] = useState(initial[0]);
  const [height, setHeight] = useState(initial[1]);
  const [previousValue, setPreviousValue] = useState(value);
  // Synchronize presets, undo and external edits without remounting inputs.
  // Remounting on every committed size loses the next field's focus and resets
  // the user's alignment choice when moving from width to height.
  if (previousValue !== value) {
    setPreviousValue(value);
    setWidth(initial[0]);
    setHeight(initial[1]);
  }
  const requires16PixelAlignment = descriptor.step === 16;
  const [align16, setAlign16] = useState(requires16PixelAlignment);
  const shouldAlign16 = requires16PixelAlignment || (allowOptionalAlignment && align16);
  const resolutionShortcuts = resolutionTierShortcuts(descriptor);
  const autoOption = descriptor.options?.find(
    (option) => String(option.value) === "auto",
  );
  const automatic = String(value || descriptor.default || "") === "auto";
  const activeResolutionTier = activeResolutionTierForValue(
    resolutionShortcuts,
    useSavedResolutionTier || automatic ? "auto" : `${width}x${height}`,
    savedTier,
  );
  // An 8K quality tier does not imply an 8K pixel table.
  const displayedTier = automaticQualityLabel ?? activeResolutionTier;
  const fullyAutomatic =
    (useSavedResolutionTier ? Boolean(autoOption) : automatic) &&
    activeResolutionTier === undefined;
  const visiblePresetOptions =
    useSavedResolutionTier && !activeResolutionTier && automaticOptions
      ? automaticOptions
      : resolutionOptionsForTier(descriptor, activeResolutionTier);
  const presetValue = visiblePresetOptions.some(
    (option) => String(option.value) === String(value),
  )
    ? String(value)
    : "";
  const [customSizeOpen, setCustomSizeOpen] = useState(!readOnlyDimensions && !automatic && !presetValue);
  const automaticLabel = autoOption?.label ?? "自动";
  const presetOptions = [
    { value: autoOption ? "auto" : "__automatic_size_unavailable__", label: automaticLabel,
      detail: displayedTier ? `保持 ${displayedTier}` : undefined,
      disabled: !autoOption, disabledReason: !autoOption
        ? readOnlyDimensions ? "当前渠道使用固定尺寸，自动比例不可用；请选择已列尺寸。" : "当前尺寸选项没有自动项，请选择已列比例或填写宽高。"
        : undefined },
    ...visiblePresetOptions.filter(option => String(option.value) !== "auto").map(option => {
      const ratio = option.label.match(/\d+\s*:\s*\d+/u)?.[0]?.replaceAll(" ", "");
      const dimensions = canonicalDimension(option.value);
      const tier = resolutionTierFromLabel(option.label);
      return { value: String(option.value), label: ratio ?? option.label,
        icon: ratio ? <RatioIcon ratio={ratio} /> : undefined,
        detail: dimensions ? [tier, dimensions.replace("x", " × ")].filter(Boolean).join(" · ") : undefined };
    }),
    { value: "", label: readOnlyDimensions ? "选择比例与尺寸（W × H）" : "自定义尺寸（W × H）", disabled: readOnlyDimensions },
  ];

  const normalized = (raw: string, alignTo16 = shouldAlign16) => {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
    const step = alignTo16 ? 16 : Math.max(1, descriptor.step ?? 1);
    const rounded = Math.round(numeric / step) * step;
    return Math.max(
      descriptor.min ?? step,
      Math.min(descriptor.max ?? Number.MAX_SAFE_INTEGER, rounded),
    );
  };
  const commit = (
    nextWidth = width,
    nextHeight = height,
    alignTo16 = shouldAlign16,
  ) => {
    if (readOnlyDimensions) return;
    const w = normalized(nextWidth, alignTo16);
    const h = normalized(nextHeight, alignTo16);
    if (w === undefined || h === undefined) return;
    setWidth(String(w));
    setHeight(String(h));
    const exactSize = `${w}x${h}`;
    update(
      exactSize,
      (useSavedResolutionTier ? activeResolutionTier : undefined) ?? resolutionTierForValue(resolutionShortcuts, exactSize) ?? null,
    );
  };

  const tierSelection = (tier: ResolutionTierShortcut["label"]) => {
    const shortcut = resolutionShortcuts.find(item => item.label === tier);
    if (!shortcut) return undefined;
    const next = readOnlyDimensions && !useSavedResolutionTier && String(value).toLowerCase() === "auto"
      ? shortcut.value : sizeOnTierChange(descriptor, value, tier, showContractDescription ? { ratio: explicitRatio } : undefined);
    return { next, tier: readOnlyDimensions && !useSavedResolutionTier ? null : tier };
  };
  const heading = <label title={descriptor.description}>{descriptor.label}</label>;
  const common = <>
      {showResolutionShortcuts && (resolutionShortcuts.length > 0 || showAllResolutionTiers) &&
        !(panelPresentation && readOnlyDimensions && !resolutionShortcuts.length) ? (
        <ResolutionSegments heading={heading} compactPrices={Boolean(unitPrice)} animated={panelPresentation} label="自动与输出分辨率快捷档位" className="parameter-resolution-segmented"
          singleOptionDisplay={panelPresentation && allowSingleOptionDisplay ? "static" : undefined}
          value={fullyAutomatic ? "auto" : activeResolutionTier ?? ""}
          options={[
            { value: "auto", label: automaticTierLabel, detail: unitPrice ? autoOption ? unitPrice("auto", null) : "—" : undefined, disabled: !autoOption, title: !autoOption ? "当前型号未提供自动尺寸选项" : undefined },
            ...(showAllResolutionTiers
            ? RESOLUTION_TIER_LABELS
            : resolutionShortcuts.map(shortcut => shortcut.label)
          ).map((tier) => {
            const shortcut = resolutionShortcuts.find(
              shortcut => shortcut.label === tier,
            );
            const selection = tierSelection(tier);
            return { value: tier, label: tier, detail: unitPrice ? selection ? unitPrice(selection.next, selection.tier) : "—" : undefined,
              disabled: !shortcut, title: !shortcut ? "当前渠道未声明支持此档位" : undefined };
          })]}
          onChange={tier => {
            if (tier === "auto") { setWidth(""); setHeight(""); update("auto", null); return; }
            const selection = tierSelection(tier as ResolutionTierShortcut["label"]);
                  if (!selection) return;
                  const [w, h] = dimensionParts(selection.next);
                  setWidth(w);
                  setHeight(h);
                  update(selection.next, selection.tier);
          }} />
      ) : <div className="parameter-dimensions-heading">{heading}</div>}
      {descriptor.options?.length ? (
        <div className="parameter-ratio-dropdown">
        <label htmlFor={`${id}-preset`}>{presetLabel ?? (independentSizePreferences ? "尺寸比例" : "画面比例")}</label>
        <Dropdown id={`${id}-preset`} label={presetLabel ?? "画面比例"} value={presetValue} options={presetOptions}
          singleOptionDisplay={panelPresentation && readOnlyDimensions && allowSingleOptionDisplay ? "static" : undefined}
          onChange={next => {
            if (!next) { setCustomSizeOpen(true); onRequestAdvanced?.(); return; }
            if (next === "auto") {
              setWidth("");
              setHeight("");
              update(next, activeResolutionTier ?? null);
              return;
            }
            if (readOnlyDimensions) {
              update(
                next,
                useSavedResolutionTier
                  ? activeResolutionTier ?? null
                  : resolutionTierForValue(resolutionShortcuts, next) ?? null,
              );
              return;
            }
            const [nextWidth, nextHeight] = dimensionParts(next);
            commit(nextWidth, nextHeight);
          }} />
        </div>
      ) : null}
      {showContractDescription && activeResolutionTier && String(value).toLowerCase() !== "auto" &&
        !resolutionOptionsForTier(descriptor, activeResolutionTier).some(option => String(option.value) === String(value)) &&
        <small className="parameter-help" role="status">已保留 {activeResolutionTier} 档位偏好与当前 W/H；该档位没有此比例的已列像素，请确认 W/H 后提交。</small>}
      <div className="parameter-size-summary" aria-label="当前尺寸">
        {automatic ? <span>{displayedTier ? `保持 ${displayedTier} · ` : "自动尺寸 · "}实际像素由供应商决定</span>
          : canonicalDimension(value) ? <span>请求尺寸 <strong>{canonicalDimension(value)!.replace("x", " × ")}</strong></span>
          : <span>已保存尺寸：{parameterDataValue(value)}</span>}
      </div>
    </>;
  const dimensionFields = <>
      {!readOnlyDimensions && (requires16PixelAlignment || allowOptionalAlignment) && <Switch id={`${id}-align`}
        label={requires16PixelAlignment ? "16 倍数（必需）" : "16 倍数对齐"} checked={shouldAlign16} disabled={requires16PixelAlignment}
        onChange={nextAlign16 => { setAlign16(nextAlign16); if (nextAlign16) commit(width, height, nextAlign16); }} />}
      <div className="parameter-dimensions-inputs">
        <span>W</span>
        <input
          id={`${id}-width`}
          aria-label="图片宽度"
          type="number"
          value={width}
          disabled={readOnlyDimensions}
          readOnly={readOnlyDimensions}
          title={readOnlyDimensions ? "请从上方选择当前渠道支持的比例与尺寸" : undefined}
          min={descriptor.min}
          max={descriptor.max}
          step={shouldAlign16 ? 16 : descriptor.step ?? 1}
          placeholder="宽"
          onChange={(event) => setWidth(event.target.value)}
          onBlur={() => commit()}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") { setWidth(initial[0]); setHeight(initial[1]); }
          }}
        />
        <span className="parameter-dimensions-swap">↔</span>
        <span>H</span>
        <input
          id={`${id}-height`}
          aria-label="图片高度"
          type="number"
          value={height}
          disabled={readOnlyDimensions}
          readOnly={readOnlyDimensions}
          title={readOnlyDimensions ? "请从上方选择当前渠道支持的比例与尺寸" : undefined}
          min={descriptor.min}
          max={descriptor.max}
          step={shouldAlign16 ? 16 : descriptor.step ?? 1}
          placeholder="高"
          onChange={(event) => setHeight(event.target.value)}
          onBlur={() => commit()}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") { setWidth(initial[0]); setHeight(initial[1]); }
          }}
        />
      </div>
      {(descriptor.min !== undefined || descriptor.max !== undefined || descriptor.step !== undefined) && <small className="parameter-help">
        {descriptor.min !== undefined ? `最小 ${descriptor.min}` : ""}{descriptor.max !== undefined ? ` · 最大 ${descriptor.max}` : ""}{descriptor.step !== undefined ? ` · 步长 ${descriptor.step}` : ""}
      </small>}
      </>;
  const advanced = renderLayout ? <section className="parameter-field parameter-custom-size" aria-label={readOnlyDimensions ? "查看宽高" : "独立宽高"}>
    <label>{readOnlyDimensions ? "宽高" : "独立宽高"}</label>{dimensionFields}
  </section> : <Disclosure label={readOnlyDimensions ? "查看宽高" : "自定义宽高"} open={customSizeOpen} onOpenChange={setCustomSizeOpen} className="parameter-custom-size">{dimensionFields}</Disclosure>;
  return renderLayout ? renderLayout(<div className="field parameter-field parameter-dimensions">{common}</div>, advanced)
    : <div className="field parameter-field parameter-dimensions">{common}{advanced}</div>;
}
