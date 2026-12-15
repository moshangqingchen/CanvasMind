"use client";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import { validateModelParameters } from "@super-canvas/providers/cli-contracts";
import { mikotoDeclaredImageParameterIssues } from "@super-canvas/providers/supplier-image-constraints";
import { isExplicitEmptyChatVideoContract, emptyChatVideoParameterIssues } from "@super-canvas/providers/remaining-video-contracts";
import { normalizedParametersForModel, parameterDescriptorsForValues, parameterValueForModel, usesSecureSeedreamSizePrecedence, isExactSizeParameterDescriptor } from "../../../lib/model-parameters";
import type { GenerationNodeType } from "../../../lib/graph-ui";
import { imageModeParameters } from "../../../lib/image-editing";
import { tk1688ParametersForResolutionChange, tk1688ResolutionControl } from "../../../lib/tk1688-resolution-control";
import { isImageRatioParameter, nativeImageResolutionControl } from "../../../lib/native-image-resolution";
import { imageTransparencyEvidenceNote, type ImageTransparencyPresentation } from "../../../lib/image-transparency-presentation";
import { parameterPresentationGroups } from "../../../lib/parameter-field-presentation";
import { missingParameterHint } from "../../../lib/node-parameter-quote";
import { Segmented } from "../../../components/ui/Segmented";
import { NodeParameterSources } from "../../../components/node-parameter-sources";
import { NativeImageResolutionFields, NativeImageResolutionSources, nativeImageResolutionSourceNotes } from "./native-image-resolution-fields";
import { DimensionsControl } from "./dimensions-control";
import { ParameterControl } from "./parameter-control";
import { controlId, usesCangyuanQualityTier, undeclaredCOpenImageParameterKeys, undeclaredGenimageNativeImageParameterKeys, shouldUseUnifiedResolutionControl,
  imageDimensionsPresentation, resolutionTierShortcuts, parameterIssueFacts, parameterDataValue, type SizeAspectRatioContext } from "./parameter-rules";
import type { ModelParameterDescriptor } from "@super-canvas/providers";
import { imageTierUnitPrice } from "./image-tier-price";
import { ImageFields } from "./image-fields";
import { VideoFields } from "./video-fields";
import { imageTierPresentation, type ImageResolutionModelSelection } from "./image-tier-selection";
import { isCommonImageParameter } from "./advanced-parameter-summary";
import { Banner } from "../../../ui/Banner";

export * from "./parameter-rules";

export interface NodeParameterFieldsProps {
  nodeId: string;
  nodeType: GenerationNodeType;
  provider: string;
  model?: ModelDescriptor | null;
  parameters: Record<string, unknown>;
  onChange: (parameters: Record<string, unknown>) => void;
  showAdvanced?: boolean;
  operation?: ProviderOperation;
  transparentSupported?: boolean;
  transparency?: ImageTransparencyPresentation;
  hasReferenceVideo?: boolean;
  /** Plan snapshots must change only through explicit controls, not mounting. */
  normalizeAutomatically?: boolean;
  /** Opt in only at the canvas parameter panel; plan editors keep their UI. */
  panelPresentation?: boolean;
  models?: readonly ModelDescriptor[];
  connectionIdentity?: string;
  onResolutionModelChange?: (selection: ImageResolutionModelSelection) => void;
  advancedChildren?: ReactNode;
}
export function NodeParameterFields({
  nodeId,
  nodeType,
  provider,
  model,
  parameters,
  onChange,
  showAdvanced = true,
  operation,
  transparentSupported = false,
  transparency,
  hasReferenceVideo = false,
  normalizeAutomatically = true,
  panelPresentation = false,
  models = [],
  connectionIdentity = "",
  onResolutionModelChange,
  advancedChildren,
}: NodeParameterFieldsProps) {
  const emptyMiaowuChat = nodeType === "video-generation" && isExplicitEmptyChatVideoContract(model);
  const savedChatParameterIssues = emptyMiaowuChat ? emptyChatVideoParameterIssues(model, parameters) : [];
  const savedChatKeys = savedChatParameterIssues.map(issue => issue.path.slice("parameters.".length));
  const undeclaredSavedImageFields = nodeType === "image-generation" ? [...new Set([
    ...undeclaredCOpenImageParameterKeys(model ?? undefined, parameters, operation),
    ...undeclaredGenimageNativeImageParameterKeys(model, parameters),
  ])] : [];
  const descriptors = useMemo(
    () => parameterDescriptorsForValues(nodeType, provider, model, parameters, operation, { hasReferenceVideo }),
    [hasReferenceVideo, model, nodeType, parameters, provider, operation],
  );
  const resolutionControlId = useId();
  const nativeTierKey = model?.metadata?.imageNativeResolutionParameter;
  const hasNativeTierWithoutPixels = descriptors.some(field => field.key === nativeTierKey && field.control === "select" && field.options?.length) &&
    !descriptors.some(isExactSizeParameterDescriptor);
  // The supplier bills the separate quality field. The canvas W/H presets
  // cover only 1K–4K and must not replace or expand this model's actual tiers.
  const independentQualityTier = usesCangyuanQualityTier(model) &&
    descriptors.some(d => d.key === nativeTierKey && d.control === "select" && d.options?.length);
  const userSizePresets = nodeType === "image-generation" && Boolean(model?.metadata?.imageUserSizePresets) &&
    !hasNativeTierWithoutPixels && !independentQualityTier;
  const tk1688Resolution = provider !== "cli"
    ? tk1688ResolutionControl(model, descriptors)
    : undefined;
  const nativeResolution = nodeType === "image-generation" && provider !== "cli" && !tk1688Resolution && !userSizePresets
    ? nativeImageResolutionControl(descriptors, model)
    : undefined;
  const unifiedExactSize = nodeType === "image-generation" && provider !== "cli" && !nativeResolution && !tk1688Resolution &&
    (userSizePresets || shouldUseUnifiedResolutionControl(descriptors.map(imageDimensionsPresentation), parameters));
  const clampNumericInput = provider !== "cli" && model?.metadata?.clampNumericParameters === true;
  const clearUnavailableParameters =
    provider !== "cli" && model?.metadata?.parameterControlsUnavailable === true;
  const resolutionBounds = model?.metadata?.durationMaxByResolution;
  const activeResolution = parameters.resolution ?? descriptors.find(d => d.key === "resolution")?.default;
  const activeDurationMaximum = resolutionBounds && typeof resolutionBounds === "object" && !Array.isArray(resolutionBounds)
    ? (resolutionBounds as Record<string, unknown>)[String(activeResolution)] : undefined;
  const durationUpperBoundConfirmed = typeof activeDurationMaximum === "number" && Number.isFinite(activeDurationMaximum);
  const contractValues = Object.fromEntries(Object.entries(parameters).filter(([key]) => descriptors.some(d => d.key === key)));
  const imageSchemaIssues = model && nodeType === "image-generation" && provider !== "cli"
    ? validateModelParameters({ ...model, parameters: descriptors }, Object.fromEntries(descriptors.map(descriptor =>
      [descriptor.key, parameterValueForModel(model, parameters, descriptor.key) ?? descriptor.default]).filter(([, value]) => value !== undefined)), operation).issues : [];
  const imageConstraintIssues = model && nodeType === "image-generation" ? mikotoDeclaredImageParameterIssues(model, parameters) : [];
  const parameterIssues = emptyMiaowuChat ? savedChatParameterIssues : model && (provider === "cli" || nodeType !== "image-generation")
    ? validateModelParameters(provider === "cli" ? model : { ...model, parameters: descriptors }, provider === "cli" ? parameters : {
      ...Object.fromEntries(descriptors.filter(d => d.default !== undefined).map(d => [d.key, d.default])), ...contractValues,
    }, operation).issues : [...imageSchemaIssues, ...imageConstraintIssues];
  const hasLinkedControls = Boolean(model?.parameters?.some(d => d.visibleWhen?.length || d.constraints?.length));
  const parameterJson = JSON.stringify(parameters, null, 2);
  useEffect(() => {
    if (!normalizeAutomatically || (!clampNumericInput && !clearUnavailableParameters && !hasLinkedControls)) return;
    const normalized = normalizedParametersForModel(
      nodeType,
      provider,
      model,
      parameters,
      { hasReferenceVideo },
    );
    if (JSON.stringify(normalized) !== JSON.stringify(parameters))
      onChange(normalized);
  }, [
    clampNumericInput,
    normalizeAutomatically,
    clearUnavailableParameters,
    hasLinkedControls,
    hasReferenceVideo,
    model,
    nodeType,
    onChange,
    parameterJson,
    parameters,
    provider,
  ]);
  const outputFormat = String(
    parameters.output_format ??
      descriptors.find((descriptor) => descriptor.key === "output_format")
        ?.default ??
      "png",
  ).toLowerCase();
  const compressionEnabled = outputFormat === "jpeg" || outputFormat === "webp";
  const aspectRatioDescriptor = descriptors.find(
    isImageRatioParameter,
  );
  const sizeAspectRatioContext = {
    hasSizeControl: descriptors.some(isExactSizeParameterDescriptor),
    hasAspectRatioControl: Boolean(aspectRatioDescriptor),
    defaultAspectRatio: aspectRatioDescriptor?.default,
    aspectRatioKey: aspectRatioDescriptor?.key,
    model,
  } satisfies SizeAspectRatioContext;
  const visibleDescriptors = descriptors.filter(
    descriptor => (provider === "cli" || descriptor.key !== "background") &&
      (!userSizePresets || !["size_tier", String(model?.metadata?.imageResolutionTierParameter ?? model?.metadata?.imageNativeResolutionParameter ?? "size_tier")].filter(key => key !== "size").includes(descriptor.key)) &&
      (!(nodeType === "image-generation" && usesSecureSeedreamSizePrecedence(model)) || !["width", "height"].includes(descriptor.key)) &&
      (provider === "cli" || descriptor.key !== "mask") && (!tk1688Resolution || !["size", "resolution", "aspect_ratio"].includes(descriptor.key)) &&
      (!nativeResolution || (descriptor.key !== nativeResolution.resolution.key && descriptor.key !== nativeResolution.ratio?.key)) &&
      (!unifiedExactSize || descriptor.key !== aspectRatioDescriptor?.key),
  );
  const presentationGroups = parameterPresentationGroups(nodeType, visibleDescriptors, parameterIssues);
  const nativeSourceProps = nativeResolution ? { model, resolution: nativeResolution.resolution, ratio: nativeResolution.ratio,
    parameters, hasExactSizeControl: sizeAspectRatioContext.hasSizeControl } : undefined;
  const nativeSourceNotes = nativeSourceProps ? nativeImageResolutionSourceNotes(nativeSourceProps) : [];
  const fixedSizeTierRestriction = panelPresentation && tk1688Resolution && !resolutionTierShortcuts(tk1688Resolution.descriptor).length
    ? `当前渠道使用固定尺寸 ${tk1688Resolution.fixedSize.replace("x", " × ")}。自动：当前型号未提供自动尺寸选项；1K / 2K / 4K：当前渠道未声明支持此档位。` : undefined;
  const hasImageOutputMode = nodeType === "image-generation" && provider !== "cli" && model?.metadata?.topazPostProcessing !== true;
  const [advancedRequest, setAdvancedRequest] = useState(0);
  const renderControl = (descriptor: ModelParameterDescriptor, layout?: {
    renderDimensionsLayout?: (common: ReactNode, advanced: ReactNode) => ReactNode;
    hideResolutionShortcuts?: boolean;
    dimensionsPresetLabel?: string;
  }) => <ParameterControl
    key={descriptor.key}
    nodeId={nodeId}
    nodeType={nodeType}
    modelId={model?.id}
    descriptor={descriptor}
    parameters={parameters}
    onChange={onChange}
    sizeAspectRatioContext={sizeAspectRatioContext}
    clampNumericInput={clampNumericInput}
    unitPrice={panelPresentation && nodeType === "image-generation" && model ? candidate => imageTierUnitPrice(model, candidate, operation) : undefined}
    durationRangeUnverified={model?.metadata?.durationRangeUnverified === true || (!model?.parameters?.length && provider !== "fake")}
    durationUpperBoundConfirmed={durationUpperBoundConfirmed}
    resolutionRangeUnverified={model?.metadata?.resolutionRangeUnverified === true}
    imageLayout={provider !== "cli"}
    panelPresentation={panelPresentation}
    hasParameterIssue={parameterIssues.some(issue => issue.path.replace(/^parameters\./u, "").split(/[.[]/u)[0] === descriptor.key)}
    {...layout}
    onRequestAdvanced={() => setAdvancedRequest(value => value + 1)}
    disabledReason={
      provider !== "cli" && descriptor.key === "output_format" && parameters.background === "transparent" && model?.metadata?.weaiMaskFieldIgnored !== true
        ? "透明模式使用 PNG，保留透明通道"
        : descriptor.key === "output_compression" && !compressionEnabled
        ? "压缩率适用格式：JPEG / WebP · 当前格式：PNG（无损）"
        : undefined
    }
  />;

  const imagePanel = panelPresentation && nodeType === "image-generation";
  const tierPresentation = imageTierPresentation({ connectionIdentity, provider, selected: model, models, parameters, operation: operation ?? "image.generate" });
  const externallyOwnedTier = tierPresentation.kind === "model" || tierPresentation.kind === "fixed" && Boolean(tierPresentation.fixedTier);
  const exactSize = visibleDescriptors.find(descriptor => (provider === "cli" ? descriptor : imageDimensionsPresentation(descriptor)).control === "dimensions");
  const separateRatioControl = Boolean(exactSize && visibleDescriptors.some(isImageRatioParameter));
  const customSize = typeof parameters.size === "string" && /^\d+x\d+$/iu.test(parameters.size) &&
    !descriptors.some(descriptor => descriptor.key === "size" && descriptor.options?.some(option => option.value === parameters.size));
  const imageOutputMode = hasImageOutputMode ? <div className="image-output-mode">
    <span>生成模式</span>
    <Segmented animated={panelPresentation} label="生成模式" value={parameters.background === "transparent" ? "transparent" : "normal"}
      options={[
        { value: "normal", label: "普通", disabled: !transparentSupported && parameters.background !== "transparent",
          title: !transparentSupported ? "当前型号仅提供普通模式" : undefined },
        { value: "transparent", label: "透明", disabled: !transparentSupported, title: !transparentSupported ? "当前型号未提供透明背景" : undefined },
      ]}
      onChange={mode => onChange(imageModeParameters(parameters, transparentSupported, mode === "transparent" ? "transparent" : "normal", model))} />
    {transparentSupported && parameters.background === "transparent" && <small>透明背景 · PNG 原图</small>}
    {!transparentSupported && parameters.background === "transparent" && <small role="status">已保存透明模式参数；原值继续保留，可选择普通模式。</small>}
  </div> : null;
  const parameterFacts = nodeType === "image-generation" && provider !== "cli"
    ? [...new Set([...parameterIssueFacts(imageSchemaIssues, descriptors, parameters, model), ...imageConstraintIssues.map(issue => issue.message)])]
    : emptyMiaowuChat ? [...new Set(parameterIssues.map(issue => issue.message))]
      : parameterIssueFacts(parameterIssues, descriptors, parameters, model);
  const missingImageKeys = new Set(parameterIssues.filter(issue => issue.code === "required").map(issue => issue.path.replace(/^parameters\./u, "")));
  const missingImageHint = missingParameterHint(descriptors.filter(field => missingImageKeys.has(field.key)));
  const conciseImageFacts = [...new Set(parameterIssues.map(issue => issue.path.replace(/^parameters\./u, "").split(/[.[]/u)[0]!))]
    .filter(key => !missingImageKeys.has(key))
    .map(key => {
      const descriptor = descriptors.find(item => item.key === key);
      return `${descriptor?.label ?? key} · 当前值：${parameterDataValue(parameterValueForModel(model, parameters, key) ?? descriptor?.default)}`;
    });
  const savedImageFields = undeclaredSavedImageFields.length > 0 && <div className="parameter-help" role="group" aria-label="已保存的其它图片字段">
        {undeclaredSavedImageFields.map(key => <div className="parameter-field" key={key}>
          <span>{key}（已保存）：{String(parameters[key])}</span>
          <button type="button" className="button nodrag nopan" onClick={() => {
            const next = { ...parameters }; delete next[key]; onChange(next);
          }}>清除 {key}</button>
        </div>)}
        <small>这些原值继续保存；当前完整型号资料未声明其请求映射，提交前可在此逐项清除。</small>
      </div>;
  const parameterSources = <NodeParameterSources model={model} descriptors={nativeResolution ? [...descriptors, nativeResolution.resolution] : descriptors} nodeType={nodeType}
        transparencyNote={imageTransparencyEvidenceNote(transparency)}
        nativeSources={nativeSourceNotes.length || fixedSizeTierRestriction || imagePanel && parameterFacts.length ? <>
          {nativeSourceProps && nativeSourceNotes.length > 0 && <NativeImageResolutionSources {...nativeSourceProps} />}
          {fixedSizeTierRestriction && <p>{fixedSizeTierRestriction}</p>}
          {imagePanel && parameterFacts.length > 0 && <div aria-label="当前参数与目录数据明细">{parameterFacts.map(fact => <p key={fact}>{fact}</p>)}</div>}
        </> : undefined} />;
  const renderImageLayout = (resolutionCommon: ReactNode, resolutionAdvanced: ReactNode) => {
    const remaining = visibleDescriptors.filter(descriptor => descriptor !== exactSize);
    const common = remaining.filter(descriptor => isCommonImageParameter(descriptor.key, model));
    const advanced = remaining.filter(descriptor => !isCommonImageParameter(descriptor.key, model));
    const complete = (sizeCommon: ReactNode, sizeAdvanced: ReactNode) => <ImageFields model={model} models={models}
      connectionIdentity={connectionIdentity} provider={provider} operation={operation ?? "image.generate"} parameters={parameters}
      descriptors={descriptors} issues={parameterIssues.filter(issue =>
        issue.code !== "required" || !common.some(field => issue.path === "parameters." + field.key))}
      customSize={customSize} advancedRequest={advancedRequest}
      onResolutionModelChange={onResolutionModelChange}
      common={<>{resolutionCommon}{sizeCommon}{common.map(descriptor => renderControl(descriptor))}</>}
      advanced={<>{resolutionAdvanced}{sizeAdvanced}{advanced.map(descriptor => renderControl(descriptor))}{imageOutputMode}{advancedChildren}{savedImageFields}</>} />;
    return exactSize ? renderControl(exactSize, {
      renderDimensionsLayout: separateRatioControl ? (sizeCommon, sizeAdvanced) => complete(null, <>{sizeCommon}{sizeAdvanced}</>) : complete,
      dimensionsPresetLabel: separateRatioControl ? "精确尺寸预设" : undefined,
      hideResolutionShortcuts: externallyOwnedTier || Boolean(nativeResolution),
    }) : complete(null, null);
  };
  const imageLayout = nativeResolution ? <NativeImageResolutionFields
    id={`${controlId(nodeId, nativeResolution.resolution.key)}-${resolutionControlId}`} model={model}
    resolution={nativeResolution.resolution} ratio={nativeResolution.ratio} parameters={parameters} onChange={onChange}
    hasExactSizeControl={sizeAspectRatioContext.hasSizeControl} panelPresentation renderLayout={renderImageLayout}
    showResolutionShortcuts={!externallyOwnedTier} unitPrice={model ? candidate => imageTierUnitPrice(model, candidate, operation) : undefined} />
    : tk1688Resolution ? <DimensionsControl id={`${controlId(nodeId, "size")}-${resolutionControlId}`}
      descriptor={tk1688Resolution.descriptor} value={tk1688Resolution.value} savedTier={tk1688Resolution.savedTier}
      readOnlyDimensions showAllResolutionTiers useSavedResolutionTier automaticOptions={tk1688Resolution.automaticOptions}
      panelPresentation showResolutionShortcuts={!externallyOwnedTier} renderLayout={renderImageLayout}
      allowSingleOptionDisplay={!["resolution", "aspect_ratio", "size_tier"].some(key => parameters[key] !== undefined)}
      unitPrice={model ? () => imageTierUnitPrice(model, tk1688ParametersForResolutionChange(tk1688Resolution, parameters), operation) : undefined}
      update={() => onChange(tk1688ParametersForResolutionChange(tk1688Resolution, parameters))} />
      : renderImageLayout(null, null);

  return (
    <>
      {provider === "cli" && !model && <p className="parameter-group-note">请先在“个人 AI 网站”中接入并同步模型与参数。</p>}
      {emptyMiaowuChat && <div className="parameter-group-note" role="status" aria-label="当前Chat调用字段">
        <p>当前型号按Chat合同发送提示词和适用的参考素材，没有独立的时长、画面比例、分辨率或数量字段。</p>
        {savedChatKeys.length > 0 && <>
          <p>已保存的旧值：{savedChatKeys.map(key => `${key}=${parameterDataValue(parameters[key])}`).join(" · ")}。原值尚未修改，请清除后提交。</p>
          {savedChatKeys.map(key => <button key={key} type="button" className="button nodrag nopan" onClick={() => {
            const next = { ...parameters };delete next[key];onChange(next);
          }}>清除旧参数 {key}</button>)}
        </>}
      </div>}
      {Boolean(model?.metadata?.weaiCurrentImageContract) && typeof model?.metadata?.imageParameterContractNote === "string" && <div className="parameter-group-note" role="status">
        <p>{model.metadata.imageParameterContractNote}</p>
        {model.metadata.imageSizePresetsForbidden === true && <>
          <p>当前模式：自动尺寸 · 自动质量 · 每次 1 张。</p>
          {Object.keys(parameters).some(key => ["size", "quality", "size_tier", "resolution", "image_size", "imageSize", "width", "height", "aspect_ratio", "aspectRatio", "ratio", "n"].includes(key) && parameters[key] !== "auto" && parameters[key] !== "" && (key !== "n" || parameters.n !== 1)) && <>
            <p>已保存：{Object.entries(parameters).filter(([key]) => ["size", "quality", "size_tier", "resolution", "image_size", "imageSize", "width", "height", "aspect_ratio", "aspectRatio", "ratio", "n"].includes(key)).map(([key, value]) => `${key}=${String(value)}`).join(" · ")}</p>
            <button type="button" onClick={() => { const next = { ...parameters }; for (const key of ["size", "quality", "size_tier", "resolution", "image_size", "imageSize", "width", "height", "aspect_ratio", "aspectRatio", "ratio"]) delete next[key]; next.n = 1; onChange(next); }}>使用供应商自动尺寸和质量</button>
          </>}
        </>}
      </div>}
      {parameterIssues.length > 0 && (imagePanel
        ? <Banner tone="warning" ariaLabel="当前参数与目录数据">
            {missingImageHint && missingImageHint + "。"}
            {conciseImageFacts.length > 0 && <>{conciseImageFacts.join("；")}。原值已保留，请核对。完整范围见「参数与来源」。</>}
          </Banner>
        : <div role="status" className="parameter-group-note" aria-label="当前参数与目录数据">{parameterFacts.map(fact => <p key={fact}>{fact}</p>)}</div>)}
      {imagePanel ? imageLayout : <VideoFields groups={presentationGroups} renderFields={group => {
        const hasResolution = group.key === "image-size" && Boolean(nativeResolution || tk1688Resolution);
        const hasOutputMode = group.key === "output" && hasImageOutputMode;
        if (!group.descriptors.length && !hasResolution && !hasOutputMode) return null;
        const fields = <div className="parameter-grid">
        {hasResolution && nativeResolution && <NativeImageResolutionFields
          id={`${controlId(nodeId, nativeResolution.resolution.key)}-${resolutionControlId}`}
          model={model}
          resolution={nativeResolution.resolution}
          ratio={nativeResolution.ratio}
          parameters={parameters}
          onChange={onChange}
          hasExactSizeControl={sizeAspectRatioContext.hasSizeControl}
          panelPresentation={panelPresentation}
        />}
        {hasResolution && tk1688Resolution && (
          <DimensionsControl
            id={`${controlId(nodeId, "size")}-${resolutionControlId}`}
            descriptor={tk1688Resolution.descriptor}
            value={tk1688Resolution.value}
            savedTier={tk1688Resolution.savedTier}
            readOnlyDimensions
            showAllResolutionTiers
            useSavedResolutionTier
            automaticOptions={tk1688Resolution.automaticOptions}
            panelPresentation={panelPresentation}
            allowSingleOptionDisplay={!["resolution", "aspect_ratio", "size_tier"].some(key => parameters[key] !== undefined)}
            update={() => onChange(
              tk1688ParametersForResolutionChange(tk1688Resolution, parameters),
            )}
          />
        )}
        {hasOutputMode && (
          <div className="image-output-mode">
            <span>生成模式</span>
            <Segmented animated={panelPresentation} label="生成模式" className={panelPresentation && !transparentSupported && parameters.background !== "transparent" ? undefined : "image-output-mode-options"} value={parameters.background === "transparent" ? "transparent" : "normal"}
              singleOptionDisplay={panelPresentation ? "static" : undefined}
              singleOptionDescription={panelPresentation && !transparentSupported ? "此型号只提供普通模式" : undefined}
              options={[{ value: "normal", label: panelPresentation && !transparentSupported && parameters.background !== "transparent" ? "普通" : "普通模式" }, ...(transparentSupported ? [{ value: "transparent", label: "透明模式" }] : [])]}
              onChange={mode => onChange(imageModeParameters(parameters, transparentSupported, mode === "transparent" ? "transparent" : "normal", model))} />
            {transparentSupported && parameters.background === "transparent" && <small>透明背景 · PNG 原图</small>}
            {!transparentSupported && parameters.background === "transparent" && <small role="status">已保存透明模式参数；原值继续保留，可选择普通模式。</small>}
          </div>
        )}
        {group.descriptors.map(descriptor => renderControl(descriptor))}
        </div>;
        return fields;
      }} /> }
      {!imagePanel && savedImageFields}
      {parameterSources}
      {showAdvanced ? (
        <AdvancedParametersEditor
          key={`${nodeId}:${parameterJson}`}
          initialJson={parameterJson}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

function AdvancedParametersEditor({
  initialJson,
  onChange,
}: {
  initialJson: string;
  onChange: (parameters: Record<string, unknown>) => void;
}) {
  const [draft, setDraft] = useState(initialJson);
  const [draftError, setDraftError] = useState<string | null>(null);

  function applyDraft() {
    try {
      const parsed = JSON.parse(draft) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("参数必须是 JSON 对象");
      }
      onChange(parsed as Record<string, unknown>);
      setDraftError(null);
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "JSON 无效");
    }
  }

  return (
    <details className="advanced-parameters">
      <summary>高级参数 JSON</summary>
      <textarea
        aria-label="高级参数 JSON"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        spellCheck={false}
      />
      <div className="advanced-parameters-actions">
        <span role="status">{draftError}</span>
        <button className="button small" type="button" onClick={applyDraft}>
          应用 JSON
        </button>
      </div>
    </details>
  );
}
