"use client";
import { requestParameterEditCancellation } from "../features/canvas/document/parameter-session";

import { cliOperationForNode } from "../lib/cli-input-ports";
import { miaowuPriceContext } from "../lib/miaowu-price-context";
import { secureOmni12PriceContext } from "../lib/secure-omni12-price-context";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import musicStyles from "./music-node.module.css";
import resultStyles from "./result-feedback.module.css";
import {
  Handle,
  NodeResizeControl,
  NodeToolbar,
  Position,
  useStoreApi,
  type NodeProps,
} from "@xyflow/react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  CircleAlert,
  Brush,
  Film,
  Image as ImageIcon,
  Music,
  Play,
  Send,
  Sparkles,
  Type,
  Upload,
  X,
} from "lucide-react";
import { renderPromptParts } from "@super-canvas/core";
import { localizeRunError } from "../lib/error-localization";
import { ResultActions } from "./result-actions";
import { SourceFailureSummary } from "../features/canvas/nodes/source-failure-summary";
import { ReadableName, ResultToolbar } from "./result-information";
import { cleanModelDisplayName, currentSupplierUnitPrice, modelPriceSummary } from "../lib/model-display";
import { modelPickerPriceCompact, modelPickerPriceLabelData } from "../lib/model-picker-data";
import { SupplierBillingSummary } from "./supplier-billing-summary";
import { useSupplierBillingOverview } from "../lib/client-supplier-billing";
import { ModelPicker } from "../features/models/model-picker";
import { ModelPriceDetails } from "./model-price-details";
import { useModelAvailability } from "../features/models/use-model-availability";
import { modelInventoryIdentity } from "../features/models/inventory-identity";
import { cangyuanAvailabilityForModel } from "../lib/cangyuan-availability-ui";
import { CangyuanAvailabilityBadge, CangyuanModelAvailability } from "./cangyuan-model-availability";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";
import { GenerationPanel } from "../features/canvas/parameters/generation-panel";
import { generationFeedback } from "../features/canvas/parameters/generation-feedback";
import { ImageGenerationCard } from "../features/canvas/nodes/image-generation";
import { ResultNode } from "../features/canvas/nodes/result/result-node";
import { resultNodeState } from "../features/canvas/nodes/result/result-state";
import { AssetInputCard } from "../features/canvas/nodes/asset-input";
import { handleAssetDragStart } from "../features/canvas/nodes/asset-drag";
import { Banner } from "../ui/Banner";
import "../features/canvas/parameters/parameters.css";
import "../features/canvas/nodes/nodes.css";
import { parameterDescriptorsForValues } from "../lib/model-parameters";
import { shouldReselectNodeFromConfigPointer } from "../lib/node-config-pointer";
import { placeNodeConfigPanel } from "../lib/node-config-placement";
import { PromptEditor } from "./prompt-editor";

import { AssetPreviewImage } from "./asset-preview-image";
import { useResultPreviewSize } from "../lib/use-result-preview-size";
import { hasImageMask, IMAGE_REFERENCE_NODE_MIN_HEIGHT, MASK_EDIT_NODE_MIN_HEIGHT } from "../lib/generation-node-layout";
import type { CanvasNode, CanvasNodeData } from "./types";
import { NodeStateLabel } from "./node-state-label";
import { nodeVisualStatus } from "../lib/node-state-presentation";
import { useLiuguangNodeFeedback } from "../features/canvas/effects/liuguang-node-feedback";
import { DeferredPanelContent } from "./deferred-panel-content";
import { nodePortTop } from "../lib/node-port-layout";
import { acquireNodeConfigSurfaceMarkers } from "../lib/node-config-surface-markers";
import { createGenerationNodeRunAction } from "../lib/generation-node-actions";
import { isNodeConfigRunChord, nodeConfigChildLayerOpen, nodeConfigRunShortcutScope } from "../lib/node-config-interaction";
import { createNodeParameterQuote, missingParameterHint, missingRequiredParameters } from "../lib/node-parameter-quote";
import { nodeParameterSummary } from "../lib/parameter-display";
import { NodeParameterFooter } from "./node-parameter-footer";
import { NodeParameterRoutePicker } from "../features/models/node-parameter-route-picker";
import { NodeGenerationSchemes } from "./node-generation-schemes";
import { NodeParameterRate } from "./node-parameter-rate";
import { Disclosure } from "./ui/Disclosure";

const icons: Record<string, React.ReactNode> = {
  "asset-input": <Upload size={14} />,
  prompt: <Type size={14} />,
  "image-generation": <ImageIcon size={14} />,
  "video-generation": <Film size={14} />,
  "music-generation": <Music size={14} />,
  preview: <Send size={14} />,
};

function portTop(
  node: CanvasNode,
  direction: "input" | "output",
  index: number,
  total: number,
): string {
  return nodePortTop(node.data.nodeType, direction, index, total);
}

function formatMediaDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds)) return null;
  return `${seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1)}s`;
}


function LinkedAssetStrip({ data }: { data: CanvasNodeData }) {
  const linked = data.linkedAssets ?? [];
  if (linked.length === 0) return null;
  const indexes = { image: 0, video: 0, audio: 0 };

  return (
    <div className="node-linked-assets nodrag nowheel nopan">
      <div className="node-linked-assets-list">
        {linked.map((asset) => {
          if (asset.kind === "text") return null;
          const index = ++indexes[asset.kind];
          const kindLabel =
            asset.kind === "image"
              ? "图片"
              : asset.kind === "video"
                ? "视频"
                : "音频";
          const duration = formatMediaDuration(
            data.linkedAssetDurations?.[asset.id],
          );
          const src =
            asset.kind === "image"
              ? `/api/assets/${encodeURIComponent(asset.id)}/preview?size=160`
              : `/api/assets/${encodeURIComponent(asset.id)}/content`;
          const recordDuration = (
            event: React.SyntheticEvent<HTMLMediaElement>,
          ) => {
            const seconds = event.currentTarget.duration;
            if (Number.isFinite(seconds) && seconds > 0) {
              data.onLinkedAssetDuration?.(asset.id, seconds);
            }
          };
          return (
            <div
              className={`node-linked-asset ${asset.kind}`}
              key={asset.id}
              title={asset.name}
              draggable
              onDragStart={(event) => handleAssetDragStart(event, asset.id)}
            >
              <button
                type="button"
                className="node-linked-asset-remove nodrag nopan"
                aria-label={`移除素材 ${asset.name} 并断开连线`}
                title="移除素材并断开连线"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  data.onRemoveLinkedAsset?.(asset.id);
                }}
              >
                <X size={10} strokeWidth={2.4} />
              </button>
              <div
                className={`node-linked-asset-preview ${asset.kind === "image" ? "previewable-image" : ""}`}
                onDoubleClick={(event) => {
                  if (asset.kind !== "image") return;
                  event.stopPropagation();
                  data.onOpenPreview?.(asset.id);
                }}
              >
                {asset.kind === "image" ? (
                  <AssetPreviewImage
                    key={asset.id}
                    assetId={asset.id}
                    compact
                    src={src}
                    alt={asset.name}
                    title="双击查看原图"
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                  />
                ) : asset.kind === "video" ? (
                  <video
                    src={src}
                    muted
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={recordDuration}
                  />
                ) : (
                  <>
                    <Music size={18} />
                    <audio
                      src={src}
                      preload="metadata"
                      onLoadedMetadata={recordDuration}
                    />
                  </>
                )}
              </div>
              <span className="node-linked-asset-copy">
                <strong>
                  {kindLabel} {index}
                  {duration ? ` · ${duration}` : ""}
                </strong>
                <small>{asset.name}</small>
              </span>
            </div>
          );
        })}
      </div>
      {data.linkedAssetLimitText ? (
        <small className="node-linked-limit">{data.linkedAssetLimitText}</small>
      ) : null}
      {(data.linkedAssetWarnings ?? []).map((warning) => (
        <div className="node-linked-warning" role="alert" key={warning}>
          <CircleAlert size={12} />
          <span>{warning}</span>
        </div>
      ))}
    </div>
  );
}

function PortHandles({
  node,
  direction,
}: {
  node: CanvasNode;
  direction: "input" | "output";
}) {
  const data = node.data as CanvasNodeData;
  const ports =
    direction === "input" ? (data.inputs ?? []) : (data.outputs ?? []);
  return (
    <>
      {ports.map((port, index) => (
        <span key={`${direction}-${port.id}`}>
          <Handle
            id={port.id}
            type={direction === "input" ? "target" : "source"}
            position={direction === "input" ? Position.Left : Position.Right}
            style={{ top: portTop(node, direction, index, ports.length), "--port-color": `var(--port-${port.kind.replace(/\[\]$/u, "")}, var(--port-asset))` } as React.CSSProperties}
            aria-label={`${direction === "input" ? "输入" : "输出"} ${port.label}（${port.kind}）`}
            title={`${port.label} · ${port.kind} · ${data.portConnectionCounts?.[direction][port.id] ?? 0} 个连接`}
            data-port-kind={port.kind}
            data-connection-active={
              data.connectionPreviewActive ? "true" : undefined
            }
            data-connection-compatible={
              direction === "input" &&
              data.compatibleInputIds?.includes(port.id)
                ? "true"
                : undefined
            }
          />
          <span
            className={`port-label node-port-title ${direction === "input" ? "left" : "right"}`}
            title={`${port.label} · ${port.kind} · ${data.portConnectionCounts?.[direction][port.id] ?? 0} 个连接`}
            style={{ top: portTop(node, direction, index, ports.length) }}
          >
            {port.label}
          </span>
        </span>
      ))}
    </>
  );
}

function CanvasPromptEditor({data, active}: {data: CanvasNodeData; active: boolean}) {
  const placeholder = data.nodeType === "image-generation" && hasImageMask(data.parameters)
    ? "描述涂抹区域要如何修改，例如：将衣服改成蓝色…"
    : data.nodeType === "music-generation" ? "描述曲风、乐器、人声和情绪…" : "输入提示词，描述你希望生成的内容…";
  // Selection, dragging and opening parameters are reading operations. Only
  // an explicit click/keyboard action on the prompt creates an editor.
  const [editing, setEditing] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setEditing(false);
  }
  const compact = !editing;
  const host = useRef<HTMLDivElement>(null);
  const focusRequested = useRef(false);
  useEffect(() => {
    if (!compact && focusRequested.current) {
      focusRequested.current = false;
      // Wait for the editor mount and the activating pointer event's default focus.
      const frame = requestAnimationFrame(() =>
        host.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus({preventScroll:true}),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, [compact]);
  const activate = () => { focusRequested.current = true; data.onSelect?.(); setEditing(true); };
  return <div ref={host} className="canvas-prompt-content">
    {compact ? <div className="prompt-overview" role="button" tabIndex={0} aria-label={`编辑 ${data.label} 提示词`}
      onPointerDownCapture={(event) => {if(!event.ctrlKey && !event.metaKey)focusRequested.current=true;}}
      onClick={(event) => {if(!event.ctrlKey && !event.metaKey)activate();}}
      onKeyDown={(event) => {if((event.key==="Enter" || event.key===" ") && !event.ctrlKey && !event.metaKey){event.preventDefault();activate();}}}>
      {renderPromptParts(data.parts ?? [], {resolveAsset:(id) => data.assets?.find(asset=>asset.id===id)?.name ?? "参考素材"}) || placeholder}
    </div> : <PromptEditor parts={data.parts ?? [{type:"text",text:""}]} assets={data.assets ?? []} mentionAssets={data.mentionAssets ?? []}
      onChange={(parts) => data.onPromptPartsChange?.(parts)} ariaLabel={`编辑 ${data.label} 提示词`} placeholder={placeholder} />}
  </div>;
}

export interface GenerationNodeBodyProps {
  nodeId: string;
  data: CanvasNodeData;
  active: boolean;
  /** Fixed for this instance's lifetime; parameter instances are owned by root. */
  presentation?: "node" | "parameters";
  onRequestClose?: () => void;
  onRequestFocus?: () => void;
  registerPanelElement?: (element: HTMLElement | null) => void;
}

export function GenerationNodeBody({
  nodeId,
  data,
  active,
  presentation = "node",
  onRequestClose,
  onRequestFocus,
  registerPanelElement,
}: GenerationNodeBodyProps) {
  const [localSettingsOpen, setLocalSettingsOpen] = useState(false);
  const settingsOpen = presentation === "parameters" || localSettingsOpen;
  const uiActive = settingsOpen && (presentation !== "parameters" || active);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const onConfigurationOpenChange = data.onConfigurationOpenChange;
  useLayoutEffect(() => {
    if (presentation === "parameters" || !settingsOpen) return;
    onConfigurationOpenChange?.(nodeId, true);
    return () => onConfigurationOpenChange?.(nodeId, false);
  }, [nodeId, onConfigurationOpenChange, settingsOpen, presentation]);
  // Only standalone legacy consumers attach their local panel to node space.
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const settingsPopoverRef = useRef<HTMLElement | null>(null);
  const settingsTrigger = useRef<HTMLButtonElement | null>(null);
  const settingsBody = useRef<HTMLDivElement | null>(null);
  const flowStore = useStoreApi<CanvasNode>();
  const attachSettingsPopover = useCallback((element: HTMLElement | null) => {
    settingsPopoverRef.current = element;
    registerPanelElement?.(element);
  }, [registerPanelElement]);
  const closeSettings = useCallback(() => {
    // Width/height drafts commit on native blur. React unmount alone does not
    // deliver that event; commit only this card's active field before closing.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && settingsPopoverRef.current?.contains(focused)) focused.blur();
    setModelMenuOpen(false);
    if (presentation === "parameters") onRequestClose?.();
    else setLocalSettingsOpen(false);
  }, [presentation, onRequestClose]);
  const attachSettingsTrigger = useCallback((trigger: HTMLButtonElement | null) => {
    settingsTrigger.current = trigger;
    setSettingsHost(trigger?.closest<HTMLElement>(".react-flow__node") ?? null);
  }, []);
  useLayoutEffect(() => {
    if (presentation === "parameters") return;
    const popover = settingsPopoverRef.current;
    if (!settingsOpen || !settingsHost || !popover) return;
    const releaseSurfaceMarkers = acquireNodeConfigSurfaceMarkers(settingsHost);
    const canvas = settingsHost.closest<HTMLElement>(".canvas-wrap");
    const rail = settingsHost.closest(".canvas-editor")?.querySelector<HTMLElement>(".editor-rail");
    if (!canvas) return releaseSurfaceMarkers;
    const toolSelector = ".canvas-toolbar, .react-flow__controls, .react-flow__minimap";
    let viewportTools = [...canvas.querySelectorAll<HTMLElement>(toolSelector)];
    let active = true;
    let placementFrame = 0;
    let environment: { canvasBounds: DOMRect; railBounds?: DOMRect; obstacles: DOMRect[] } | null = null;
    let previousPlacementGeometry: number[] | undefined;
    // Detached controls must not stay alive until the parameter panel closes.
    const observedSizes = new WeakMap<Element, readonly [number, number]>();
    const rememberSize = (element: Element, bounds: DOMRect, scale = 1) => {
      observedSizes.set(element, [bounds.width / scale, bounds.height / scale]);
    };
    const readEnvironment = () => {
      if (environment) return environment;
      const canvasBounds = canvas.getBoundingClientRect();
      const railBounds = rail?.getBoundingClientRect();
      rememberSize(canvas, canvasBounds);
      if (rail && railBounds) rememberSize(rail, railBounds);
      const obstacles = viewportTools.map(tool => {
        const bounds = tool.getBoundingClientRect();
        rememberSize(tool, bounds);
        return bounds;
      }).filter(bounds => bounds.width > 0 && bounds.height > 0);
      environment = { canvasBounds, railBounds, obstacles };
      return environment;
    };
    const place = () => {
      const settingsZoom = flowStore.getState().transform[2];
      if (!active || !Number.isFinite(settingsZoom) || settingsZoom <= 0) return;
      const hostBounds = settingsHost.getBoundingClientRect();
      rememberSize(settingsHost, hostBounds, settingsZoom);
      // Panning transforms the node, while viewport tools stay in screen space.
      // Reuse their rectangles until an actual size/layout change invalidates them.
      const { canvasBounds, railBounds, obstacles } = readEnvironment();
      const leftBoundary = Math.max(canvasBounds.left + 8,
        railBounds && railBounds.width > 0 && railBounds.height > 0 ? railBounds.right + 8 : 0);
      const rightBoundary = Math.min(canvasBounds.right, window.innerWidth) - 8;
      if (hostBounds.width <= 0 || rightBoundary <= leftBoundary) return;
      const geometry = [settingsZoom, window.innerWidth, window.innerHeight,
        hostBounds.left, hostBounds.top, hostBounds.right, hostBounds.bottom,
        canvasBounds.left, canvasBounds.top, canvasBounds.right, canvasBounds.bottom,
        railBounds?.left ?? 0, railBounds?.top ?? 0, railBounds?.right ?? 0, railBounds?.bottom ?? 0,
        ...obstacles.flatMap(bounds => [bounds.left, bounds.top, bounds.right, bounds.bottom])];
      if (previousPlacementGeometry?.length === geometry.length &&
        geometry.every((value, index) => value === previousPlacementGeometry![index])) return;
      previousPlacementGeometry = geometry;
      const placement = placeNodeConfigPanel({
        node: hostBounds,
        viewport: {
          left: leftBoundary, right: rightBoundary,
          top: Math.max(canvasBounds.top, 0) + 8,
          bottom: Math.min(canvasBounds.bottom, window.innerHeight) - 8,
        },
        obstacles,
        zoom: settingsZoom,
      });
      // The portal remains inside the transformed node. Convert only its
      // visual placement to local coordinates; never move or resize the node.
      const next = { left: (placement.left - hostBounds.left) / settingsZoom, width: placement.width / settingsZoom,
        top: (placement.top - hostBounds.top) / settingsZoom, maxHeight: placement.maxHeight / settingsZoom };
      // Placement belongs to the transformed DOM layer. Updating React state
      // here used to rerender all model/parameter controls on every pan frame.
      for (const key of ["left", "top", "width", "maxHeight"] as const) {
        const value = `${next[key]}px`;
        if (popover.style[key] !== value) popover.style[key] = value;
      }
      // The top-layer model menu follows this inspector without invalidating
      // either component's React content during canvas geometry changes.
      popover.dispatchEvent(new Event("canvas-node-config-position"));
    };
    const schedulePlacement = () => {
      if (!active || placementFrame) return;
      placementFrame = window.requestAnimationFrame(() => {
        placementFrame = 0;
        place();
      });
    };
    const invalidateEnvironment = () => {
      environment = null;
      schedulePlacement();
    };
    const readGeometry = () => {
      const state = flowStore.getState();
      const node = state.nodeLookup.get(nodeId);
      return [...state.transform, node?.internals.positionAbsolute.x,
        node?.internals.positionAbsolute.y, node?.measured.width, node?.measured.height];
    };
    // React Flow mutates nodeLookup in place. Compare scalar snapshots rather
    // than the previous map, which can already contain the current geometry.
    let previousGeometry = readGeometry();
    const unsubscribe = flowStore.subscribe(() => {
      const geometry = readGeometry();
      if (geometry.some((value, index) => value !== previousGeometry[index])) {
        previousGeometry = geometry;
        schedulePlacement();
      }
    });
    place();
    const observer = new ResizeObserver(entries => {
      const changed = entries.some(entry => {
        const size = entry.borderBoxSize[0];
        const previous = observedSizes.get(entry.target);
        return !size || !previous || Math.abs(previous[0] - size.inlineSize) > .01 || Math.abs(previous[1] - size.blockSize) > .01;
      });
      // ResizeObserver delivers initial entries even when the first synchronous
      // placement already measured the same boxes. Avoid a redundant first RAF.
      if (changed) invalidateEnvironment();
    });
    observer.observe(settingsHost);
    observer.observe(canvas);
    // Placement uses available viewport space, not the panel's content height.
    // The deferred body and its scroll height cannot change these inputs.
    if (rail) observer.observe(rail);
    for (const tool of viewportTools) observer.observe(tool);
    const toolPositionObserver = new MutationObserver(records => {
      const toolsChanged = records.some(record => record.type === "childList" &&
        [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
          (node.matches(toolSelector) || node.querySelector(toolSelector))));
      if (toolsChanged) {
        const nextTools = [...canvas.querySelectorAll<HTMLElement>(toolSelector)];
        for (const tool of viewportTools) if (!nextTools.includes(tool)) observer.unobserve(tool);
        for (const tool of nextTools) if (!viewportTools.includes(tool)) observer.observe(tool);
        viewportTools = nextTools;
      }
      if (toolsChanged || records.some(record => record.type === "attributes" && record.target === canvas)) invalidateEnvironment();
    });
    toolPositionObserver.observe(canvas, {
      attributes: true, attributeFilter: ["data-compact-tools"], childList: true, subtree: true,
    });
    window.addEventListener("resize", invalidateEnvironment);
    return () => {
      active = false;
      releaseSurfaceMarkers();
      window.cancelAnimationFrame(placementFrame);
      unsubscribe();
      observer.disconnect();
      toolPositionObserver.disconnect();
      window.removeEventListener("resize", invalidateEnvironment);
    };
  }, [flowStore, nodeId, settingsHost, settingsOpen, presentation]);
  useLayoutEffect(() => {
    if (!uiActive) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      // A modal opened from a keyboard shortcut owns Escape before this
      // nonmodal parameter panel; its useDialogFocus handler runs in bubble.
      if ([...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')]
        .some(dialog => dialog !== settingsPopoverRef.current && dialog.getClientRects().length > 0)) return;
      // Native popups own the first Escape. Once closed, a focused select in
      // the root card must not permanently block its ordinary close shortcut.
      if (event.target instanceof HTMLSelectElement &&
          (presentation !== "parameters" || event.target.matches(":open"))) return;
      if (nodeConfigChildLayerOpen(event.target instanceof Element ? event.target : null, settingsPopoverRef.current)) return;
      if (requestParameterEditCancellation(event.target instanceof Element ? event.target : null)) {
        event.preventDefault();
        return;
      }
      event.stopImmediatePropagation();
      closeSettings();
      if (presentation !== "parameters") settingsTrigger.current?.focus();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [uiActive, closeSettings, presentation]);
  const modelSelectRef = useRef<HTMLDivElement | null>(null);
  const nodeType =
    data.nodeType === "video-generation"
      ? "video-generation"
      : data.nodeType === "music-generation" ? "music-generation" : "image-generation";
  const parameters = useMemo(() => data.parameters ?? {}, [data.parameters]);
  const maskEnabled = nodeType === "image-generation" && hasImageMask(parameters);
  const maskSource = data.linkedAssets?.find(asset => asset.kind === "image");
  const maskSourceChanged = Boolean(maskEnabled && parameters.maskAssetId && maskSource && parameters.maskSourceAssetId !== maskSource.id);
  const maskProblem = !maskEnabled ? null
    : !maskSource ? "请连接蒙版对应的原图"
    : maskSourceChanged ? "原图已改变，请重新绘制蒙版"
    : !data.connectionId || !data.model ? "请选择可编辑模型后再生成"
    : data.modelOptionsLoading ? "正在核对模型能力…"
    : data.modelOptionsError ? "模型列表读取失败，请重试"
    : !data.imageEditingCapabilities?.mask ? "当前模型不支持蒙版，请更换模型"
    : null;
  const currentConnection =
    data.connectionId || (data.provider === "fake" ? "fake-default" : "");
  // A delayed catalog may resolve the default model after the user opens the
  // list. Keep that list usable; explicit option clicks close it themselves.
  const menuContext = JSON.stringify([settingsOpen, currentConnection]);
  const [previousMenuContext, setPreviousMenuContext] = useState(menuContext);
  if (previousMenuContext !== menuContext) {
    setPreviousMenuContext(menuContext);
    setModelMenuOpen(false);
  }
  // Only an active -> inactive transition closes a menu. The first click on
  // an inactive card may schedule its local open before its owner activates;
  // clearing every inactive render would swallow that same physical click.
  const [previousUiActive, setPreviousUiActive] = useState(uiActive);
  if (previousUiActive !== uiActive) {
    setPreviousUiActive(uiActive);
    if (!uiActive) setModelMenuOpen(false);
  }
  const previousScrollContext = useRef<readonly [boolean, string, string | undefined] | null>(null);
  useLayoutEffect(() => {
    const next = [settingsOpen, currentConnection, data.model] as const;
    const previous = previousScrollContext.current;
    previousScrollContext.current = next;
    // A new scroll container already starts at zero. Writing scrollTop on its
    // first layout effect forces the pending panel styles/layout synchronously.
    // Existing cards still reset after a real open/connection/model change.
    if (previous && next.some((value, index) => value !== previous[index]) && settingsBody.current)
      settingsBody.current.scrollTop = 0;
  }, [settingsOpen, currentConnection, data.model]);
  const connectionOptions = data.connectionOptions ?? [];
  const currentConnectionOption = connectionOptions.find(
    (connection) => connection.id === currentConnection,
  );
  const connectionAvailable = Boolean(
    currentConnectionOption && currentConnectionOption.available !== false,
  );
  const currentSupplier = currentConnectionOption?.supplier ?? "";
  const currentGroup = currentConnectionOption?.group ?? "";
  const currentGroupLabel = currentConnectionOption?.groupLabel ?? currentGroup;
  const connectionName = currentConnectionOption
    ? currentConnectionOption.provider === "langframe" && currentGroupLabel !== currentGroup
      ? `${currentConnectionOption.supplierLabel} · ${currentGroupLabel}`
      : `${currentConnectionOption.supplierLabel} · ${currentConnectionOption.group} · ${currentConnectionOption.name}`
    : currentConnection
      ? "当前 API"
      : "未配置 API";
  const modelOptions = useMemo<NonNullable<CanvasNodeData["modelOptions"]>>(() => {
    const options = data.modelOptions ?? [];
    if (data.model && options.length === 0 && !data.modelOptionsAuthoritative && !data.modelOptionsLoading) {
      return [{ id: data.model, name: data.model, operations: [], metadata: { selectionPlaceholder: true } }];
    }
    return options;
  }, [data.modelOptions, data.model, data.modelOptionsAuthoritative, data.modelOptionsLoading]);
  const billingAccounts = useSupplierBillingOverview(uiActive);
  const selectedModel = modelOptions.find((model) => model.id === data.model);
  const modelPriceCompactBase = useMemo(() => selectedModel?.metadata?.langframeCatalog === true ? "—" : modelPickerPriceCompact(selectedModel), [selectedModel]);
  const hasOperationImageInput = data.modelPickerContext?.hasImageInput ?? data.linkedAssets?.some(asset => asset.kind === "image") === true;
  const operation = cliOperationForNode(nodeType, hasOperationImageInput);
  const connectionIdentity = data.modelPickerContext ? modelInventoryIdentity(data.modelPickerContext.connection) : currentConnection;
  const hasReferenceVideo = data.linkedAssets?.some(asset => asset.kind === "video") === true;
  const cangyuanReferenceTariff = selectedModel?.pricing?.sourceUrl === "https://ai.cangyuansuanli.cn/api/pricing" &&
    (selectedModel.id === "sd21-seedance-2.5-2" || selectedModel.id === "sd23-seedance-2.5-slow");
  const linkedVideoCount = data.linkedAssets?.filter(asset => asset.kind === "video").length;
  const inlineVideos = Array.isArray(parameters.reference_videos) ? parameters.reference_videos.length : 0;
  const priceParameters = useMemo(() => ({ ...parameters,
    has_reference_video: selectedModel?.metadata?.langframeCatalog === true && data.linkedAssets === undefined
      ? parameters.has_reference_video : hasReferenceVideo,
    has_reference_image: data.linkedAssets?.some(asset => asset.kind === "image") === true,
    has_reference_audio: data.linkedAssets?.some(asset => asset.kind === "audio") === true,
    ...miaowuPriceContext(selectedModel, parameters, data.linkedAssets, data.linkedAssetDurations),
    ...secureOmni12PriceContext(selectedModel, data.linkedAssets, data.linkedAssetDurations),
    ...(cangyuanReferenceTariff ? {
      has_reference_video: inlineVideos > 0 || hasReferenceVideo ? true : linkedVideoCount === undefined ? undefined : false,
      // Inline and linked inputs can identify the same file. Only quote a per-clip fee when the count is known.
      reference_video_count: inlineVideos && linkedVideoCount ? undefined : inlineVideos || linkedVideoCount,
    } : {}),
  }), [parameters, selectedModel, data.linkedAssets, data.linkedAssetDurations, hasReferenceVideo, cangyuanReferenceTariff, inlineVideos, linkedVideoCount]);
  const priceModel = useMemo(() => selectedModel && nodeType === "video-generation" ? {
    ...selectedModel,
    parameters: parameterDescriptorsForValues(nodeType, data.provider ?? "fake", selectedModel, parameters, operation, { hasReferenceVideo }),
  } : selectedModel, [selectedModel, nodeType, data.provider, parameters, operation, hasReferenceVideo]);
  // Closed canvas nodes do not need a request estimate. The retained panel owns it.
  const parameterQuote = useMemo(() => settingsOpen ? createNodeParameterQuote(priceModel, {
    ...priceParameters, prompt: renderPromptParts(data.parts ?? []),
  }, operation) : undefined, [settingsOpen, priceModel, priceParameters, data.parts, operation]);
  const parameterProblem = useMemo(() => nodeType === "music-generation" ? "" : missingParameterHint(parameterQuote
    ? parameterQuote.missingParameters ?? []
    : missingRequiredParameters(priceModel, priceParameters, operation)), [nodeType, parameterQuote, priceModel, priceParameters, operation]);
  const currentUnitPrice = parameterQuote?.unitPriceRange ?? parameterQuote?.referencePrice ?? (nodeType === "image-generation" && settingsOpen
    ? parameterQuote?.estimate && parameterQuote.model
      ? modelPickerPriceLabelData(modelPriceSummary(parameterQuote.model, parameterQuote.estimate.parameters, operation))
      : parameterQuote?.historicalUnitPrice ?? "—"
    : selectedModel?.metadata?.langframeCatalog === true || settingsOpen && selectedModel?.metadata?.jijiuVideoContract === true
      ? currentSupplierUnitPrice(priceModel, priceParameters, operation) : modelPriceCompactBase);
  const modelPriceCompact = selectedModel?.metadata?.langframeCatalog === true ? currentUnitPrice : modelPriceCompactBase;
  const modelName = selectedModel ? cleanModelDisplayName(selectedModel.name, selectedModel.metadata?.priceLabel) : data.model ?? "自动模型";
  const cangyuanAvailabilityEnabled =
    currentSupplier === "cangyuan" && nodeType !== "music-generation" &&
    Boolean(currentConnection) &&
    connectionAvailable;
  const availabilitySnapshot = useModelAvailability(currentConnection, uiActive && cangyuanAvailabilityEnabled,
    data.modelPickerContext ? modelInventoryIdentity(data.modelPickerContext.connection) : currentConnection);
  const availabilityItems =
    availabilitySnapshot.connectionId === currentConnection
      ? availabilitySnapshot.items
      : [];
  const availabilityState =
    availabilitySnapshot.connectionId === currentConnection
      ? availabilitySnapshot.state
      : cangyuanAvailabilityEnabled
        ? "loading"
        : "idle";
  const availabilityOptions = { category: nodeType === "video-generation" ? "video" : "image", group: currentGroup };
  const selectedAvailability = selectedModel ? cangyuanAvailabilityForModel(selectedModel, availabilityItems, availabilityOptions) : undefined;
  const running = ["queued", "running"].includes(nodeVisualStatus(data.status));
  const hasGeneratedResult = Boolean(data.lastOutputAssetIds?.some(id => data.assets?.some(asset => asset.id === id)));
  const requestSummary = nodeParameterSummary(nodeType, selectedModel, parameters);

  const selectNode = (event?: { ctrlKey: boolean; metaKey: boolean }) =>
    data.onSelect?.(Boolean(event?.ctrlKey || event?.metaKey));
  const commitBeforeRun = useCallback(() => {
    // The editor batches updates briefly for smooth typing. Blur commits the
    // latest transaction; local W/H drafts also commit on native blur.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && (focused.closest(".tiptap-prompt") || settingsPopoverRef.current?.contains(focused))) {
      focused.blur();
    }
  }, []);
  const runAction = createGenerationNodeRunAction({
    connectionAvailable, maskProblem, parameterProblem, running, nodeType,
    operationProblem: data.operationProblem,
    onRun: data.onRun, onRunDownstream: data.onRunDownstream,
  });

  useEffect(() => {
    if (!uiActive || !modelMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !modelSelectRef.current?.contains(event.target)
      )
        setModelMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      // React's child handler may share document's native event target with
      // this fallback. Respect its consumed event and any still-open filter.
      if (event.target instanceof Element && event.target.closest('[data-node-config-layer-open="true"]')) return;
      setModelMenuOpen(false);
    };
    // Panel controls stop bubbling to the canvas. Observe outside presses in
    // capture so another field also dismisses the list before it handles input.
    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [uiActive, modelMenuOpen]);

  const settingsPopover = settingsOpen ? (
    <section
      // Portals still participate in React Flow's capture handlers. `nokey`
      // keeps its Ctrl-selection handler from swallowing these form events.
      className={`canvas-design node-config-popover node-config-popover-portal nodrag nowheel nopan nokey${presentation === "parameters" ? " node-config-docked" : ""}`}
      ref={attachSettingsPopover}
      id={`${presentation === "parameters" ? "canvas-parameters" : "node-parameters"}-${nodeId}`}
      data-config-node-id={nodeId}
      data-config-active={uiActive}
      role="dialog"
      tabIndex={-1}
      aria-label={`${data.label} 模型与参数`}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) {
          event.currentTarget.dispatchEvent(new Event("canvas-node-config-position"));
        }
      }}
      // A portal still bubbles through the owning React node. Native select
      // clicks must not select that node and reopen the inspector mid-popup.
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (!isNodeConfigRunChord(event.nativeEvent)) return;
        const scope = nodeConfigRunShortcutScope(event.nativeEvent);
        const childOwnsKey = nodeConfigChildLayerOpen(event.target instanceof Element ? event.target : null, settingsPopoverRef.current);
        event.preventDefault();
        event.stopPropagation();
        if (uiActive && scope && !childOwnsKey) runAction.run(scope, commitBeforeRun);
      }}
      onFocusCapture={() => {
        if (presentation === "parameters") { if (!active) onRequestFocus?.(); }
        else data.onConfigurationFocus?.();
      }}
      onPointerDownCapture={() => {
        if (presentation === "parameters" && !active) onRequestFocus?.();
      }}
      onPointerDown={(event) => {
        if (presentation === "parameters") { event.stopPropagation(); return; }
        const target = event.target instanceof Element ? event.target : null;
        if (!shouldReselectNodeFromConfigPointer(target)) {
          event.stopPropagation();
          return;
        }
        selectNode(event);
      }}
    >
      <GenerationPanel bodyRef={settingsBody} onClose={closeSettings} docked={presentation === "parameters"}
        feedback={uiActive ? generationFeedback(data.status, runAction.disabled && !runAction.blockedByParameters, {
          errorCode: localizeRunError(data.runError)?.code,
          hasArchivedResult: Boolean(data.lastOutputAssetIds?.length && data.runStartedAt && data.lastOutputCreatedAt === data.runStartedAt),
        }) : undefined}
        identity={
        <div className="node-config-model-field node-config-model-header">
          <div className="node-config-model-control" ref={modelSelectRef}>
            <ModelPicker key={currentConnection} id={`node-inline-model-${nodeId}`} label={`${data.label} 模型`}
              preferSidePlacement inlineChevron avatarLabel={currentConnectionOption?.supplierLabel ?? "模型"}
              selectedPrice={<NodeParameterRate label={currentUnitPrice} />}
              connectionId={currentConnection} models={modelOptions} value={data.model ?? ""}
              context={data.modelPickerContext} nodeType={nodeType}
              capabilities={connectionAvailable ? data.modelImageCapabilities : undefined}
              onChange={id => data.onModelChange?.(id)} open={uiActive && modelMenuOpen} onOpenChange={setModelMenuOpen}
              loading={data.modelOptionsLoading} failed={data.modelOptionsError}
              authoritative={data.modelOptionsAuthoritative} allowManual={!data.modelOptionsAuthoritative}
              catalogDirectory={data.catalogPickerDirectory}
              badge={cangyuanAvailabilityEnabled ? model => <CangyuanAvailabilityBadge
                availability={cangyuanAvailabilityForModel(model, availabilityItems, availabilityOptions)}
                loadState={availabilityState} checkedAt={availabilitySnapshot.checkedAt} /> : undefined} />
          </div>
        </div>
        }
        routes={<NodeParameterRoutePicker label={data.label} active={uiActive} connections={connectionOptions}
          currentConnection={currentConnection} currentModel={data.model} billingAccounts={billingAccounts}
          onChange={id => data.onConnectionChange?.(id)} onManage={() => { closeSettings(); data.onOpenApiSettings?.(); }} />}
        notice={data.operationProblem && <div id={`node-operation-notice-${presentation}-${nodeId}`}><Banner tone="warning" role="alert" ariaLabel="当前素材与操作">
          <span>{data.operationProblem}</span>
          {(data.operationAlternatives ?? []).map(alternative => <button type="button"
            key={`${alternative.connectionId}:${alternative.modelId}`}
            onClick={() => data.onOperationAlternative?.(alternative.connectionId, alternative.modelId)}>
            切换到 {alternative.label}
          </button>)}
        </Banner></div>}
        availability={cangyuanAvailabilityEnabled && <CangyuanModelAvailability availability={selectedAvailability}
          loadState={availabilityState} checkedAt={availabilitySnapshot.connectionId === currentConnection ? availabilitySnapshot.checkedAt : undefined} />}
        footer={<NodeParameterFooter label={data.label} quote={parameterQuote} summary={requestSummary} imageLayout={nodeType === "image-generation"} running={running} hasResult={hasGeneratedResult}
          runAction={runAction} beforeRun={commitBeforeRun} noticeId={data.operationProblem ? `node-operation-notice-${presentation}-${nodeId}` : undefined} reasonId={`node-run-reason-${presentation}-${nodeId}`} />}
      >
        {nodeType !== "image-generation" && <NodeGenerationSchemes active={uiActive} nodeType={nodeType as "image-generation" | "video-generation" | "music-generation"}
          operation={operation}
          connectionId={currentConnection} model={data.model} parameters={parameters} qualityMode={data.qualityMode} onApply={data.onApplyGenerationScheme} />}
        <DeferredPanelContent immediate={presentation === "parameters"}>
        <section className="node-config-parameter-section" aria-label="输出参数" key={`${currentConnection}:${data.model}`}>
          <NodeParameterFields
            panelPresentation
            normalizeAutomatically={nodeType !== "image-generation"}
            nodeId={nodeId}
            nodeType={nodeType}
            provider={data.provider ?? "fake"}
            operation={operation}
            models={modelOptions}
            connectionIdentity={connectionIdentity}
            onResolutionModelChange={data.onResolutionModelChange}
            advancedChildren={<NodeGenerationSchemes active={uiActive} nodeType={nodeType} operation={operation}
              connectionId={currentConnection} model={data.model} parameters={parameters} qualityMode={data.qualityMode} onApply={data.onApplyGenerationScheme} />}
            model={selectedModel ?? null}
            parameters={parameters}
            hasReferenceVideo={hasReferenceVideo}
            transparentSupported={data.imageEditingCapabilities?.transparent === true}
            transparency={data.imageEditingCapabilities?.transparency}
            showAdvanced={false}
            onChange={(nextParameters) =>
              data.onParametersChange?.(nextParameters)
            }
          />
        </section>
        <Disclosure className="node-config-detail-section" label="价格明细">
          <ModelPriceDetails quote={parameterQuote} />
        </Disclosure>
        
        </DeferredPanelContent>
        {currentConnectionOption?.supplierId && <DeferredPanelContent>
          <Disclosure className="node-config-detail-section" label="账号余额与消耗">
            <SupplierBillingSummary key={currentConnectionOption?.supplierId} compact supplierId={currentConnectionOption?.supplierId} />
          </Disclosure>
        </DeferredPanelContent>}
      </GenerationPanel>
    </section>
  ) : null;

  if (presentation === "parameters") return settingsPopover;

  const requestConfiguration = (trigger: HTMLElement | null) => {
    if (data.onRequestConfiguration) { data.onRequestConfiguration(trigger); return; }
    // Standalone node consumers retain the legacy surface until their root
    // supplies the callback; integrated canvas nodes never take this branch.
    setLocalSettingsOpen(open => {
      if (open) setModelMenuOpen(false);
      return !open;
    });
  };
  return <ImageGenerationCard data={data}
    legacyPanel={settingsHost && settingsPopover ? createPortal(settingsPopover, settingsHost) : null}
    linkedAssets={<LinkedAssetStrip data={data} />}
    materialAction={nodeType === "image-generation" && maskSource && !maskEnabled && <button type="button"
      className="node-material-action nodrag nopan nowheel" onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); data.onEditMask?.(maskSource.id, nodeId); }}><Brush size={13} />绘制蒙版</button>}
    mask={nodeType === "image-generation" && maskEnabled && (
        <div className="node-mask-summary nodrag nopan nowheel" data-state={maskProblem ? "needs-attention" : "ready"} onPointerDown={event => event.stopPropagation()}>
          {maskEnabled && <div className="node-mask-status" role="status">
            {maskProblem ? <CircleAlert size={13} /> : <Brush size={13} />}
            <span>{maskProblem ?? (parameters.maskAssetId ? "已设置局部修改区域" : "已设置外部蒙版")}</span>
          </div>}
          <div className="node-mask-actions">
            {maskSource && <button type="button" onClick={() => data.onEditMask?.(maskSource.id, nodeId)}>
              <Brush size={13} />{parameters.maskAssetId ? "编辑蒙版" : "绘制蒙版"}
            </button>}
            {maskEnabled && (!data.connectionId || !data.model || !data.imageEditingCapabilities?.mask || data.modelOptionsError) && <button type="button" className="node-mask-choose-model" onClick={(event) => {
              selectNode(); requestConfiguration(event.currentTarget);
            }}>选择可编辑模型</button>}
            {maskEnabled && <button type="button" className="node-mask-remove" aria-label="移除蒙版" title="移除蒙版" onClick={() => {
              const next = { ...parameters }; delete next.maskAssetId; delete next.maskSourceAssetId; delete next.mask;
              data.onParametersChange?.(next);
            }}><X size={12} /></button>}
          </div>
        </div>
      )}
    prompt={<CanvasPromptEditor data={data} active={active} />}
    runAction={runAction} beforeRun={commitBeforeRun} selectNode={selectNode}
    openConfiguration={requestConfiguration} triggerRef={attachSettingsTrigger}
    connectionName={connectionName} modelName={modelName} unitPrice={modelPriceCompact} summary={requestSummary} />;

}

function WorkflowNodeComponent({ id, data, selected }: NodeProps<CanvasNode>) {
  const resizeCheckpointTaken = useRef(false);
  const selectNode = (event?: { ctrlKey: boolean; metaKey: boolean }) =>
    data.onSelect?.(Boolean(event?.ctrlKey || event?.metaKey));
  const [mediaZoom, setMediaZoom] = useState(1);
  const completionFlash = useRef<HTMLSpanElement>(null);
  const node = { id, type: data.nodeType ?? "custom", data } as CanvasNode;
  const inputAsset = data.assets?.find((asset) => asset.id === data.assetId);
  const outputIds = data.lastOutputAssetIds ?? [];
  const firstOutput = outputIds[0];
  const outputAsset = data.assets?.find((asset) => asset.id === firstOutput);
  const outputKind = outputAsset?.kind ?? data.assetKind;
  const generatedPreviewSize = useResultPreviewSize(id, data.generatedResult === true || Boolean(firstOutput), mediaZoom);
  const previewUrl = firstOutput
    ? outputKind === "image"
      ? `/api/assets/${encodeURIComponent(firstOutput)}/preview?size=${generatedPreviewSize}`
      : `/api/assets/${encodeURIComponent(firstOutput)}/content`
    : null;
  const inputPreviewUrl =
    data.pendingPreviewUrl ??
    (data.assetId
      ? (inputAsset?.kind ?? data.assetKind) === "image"
        ? `/api/assets/${encodeURIComponent(data.assetId)}/preview?size=${data.generatedResult === true ? generatedPreviewSize : selected ? 640 : 160}`
        : `/api/assets/${encodeURIComponent(data.assetId)}/content`
      : null);
  const generationNode =
    data.nodeType === "image-generation" ||
    data.nodeType === "video-generation";
  const maskEdit = data.nodeType === "image-generation" && hasImageMask(data.parameters);
  const hasImageReference = data.nodeType === "image-generation" && Boolean(data.linkedAssets?.some(asset => asset.kind === "image"));
  const generatedResult =
    data.nodeType === "asset-input" && data.generatedResult === true;
  const resultState = resultNodeState(data, inputAsset, inputPreviewUrl);
  const { generatedPrompt, generatedStatus, generatedRecoveryEvidence, generatedPending, generatedCancelled,
    generatedProblem, hasArchivedGeneratedMedia } = resultState;
  const sourceErrorDetails = localizeRunError(data.runError);
  const sourceResultRecovered = Boolean(outputIds.length && data.runStartedAt && data.lastOutputCreatedAt === data.runStartedAt);
  const visualStatus = nodeVisualStatus(generatedResult ? generatedStatus : data.status, generatedResult
    ? { ...generatedRecoveryEvidence, hasArchivedResult: hasArchivedGeneratedMedia }
    : { errorCode: sourceErrorDetails?.code, hasArchivedResult: sourceResultRecovered });
  useLiuguangNodeFeedback({ nodeId: id, status: visualStatus,
    resultKey: generatedResult && hasArchivedGeneratedMedia ? data.assetId : undefined, anchorRef: completionFlash });
  const updateMediaZoom = (next: number) =>
    setMediaZoom(Math.min(3, Math.max(0.5, Number(next.toFixed(2)))));

  return (
    <>
      {selected && data.selectionAlignmentVisible === true ? <NodeToolbar
        isVisible
        position={Position.Right}
        offset={56}
      >
        <div
          className="selection-alignment-toolbar nodrag nopan nowheel"
          role="toolbar"
          aria-label="节点对齐工具"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span>{data.selectionCount ?? 0} 个节点</span>
          <div>
            <button
              type="button"
              aria-label="左对齐"
              title="左对齐"
              onClick={() => data.onAlignSelection?.("left")}
            >
              <AlignStartVertical size={14} />
            </button>
            <button
              type="button"
              aria-label="水平居中"
              title="水平居中"
              onClick={() => data.onAlignSelection?.("center-x")}
            >
              <AlignCenterVertical size={14} />
            </button>
            <button
              type="button"
              aria-label="右对齐"
              title="右对齐"
              onClick={() => data.onAlignSelection?.("right")}
            >
              <AlignEndVertical size={14} />
            </button>
            <button
              type="button"
              aria-label="水平等距分布"
              title={
                (data.selectionCount ?? 0) >= 3
                  ? "水平等距分布"
                  : "至少选择 3 个节点"
              }
              disabled={(data.selectionCount ?? 0) < 3}
              onClick={() => data.onAlignSelection?.("distribute-x")}
            >
              <AlignHorizontalSpaceBetween size={14} />
            </button>
          </div>
          <div>
            <button
              type="button"
              aria-label="上对齐"
              title="上对齐"
              onClick={() => data.onAlignSelection?.("top")}
            >
              <AlignStartHorizontal size={14} />
            </button>
            <button
              type="button"
              aria-label="垂直居中"
              title="垂直居中"
              onClick={() => data.onAlignSelection?.("center-y")}
            >
              <AlignCenterHorizontal size={14} />
            </button>
            <button
              type="button"
              aria-label="下对齐"
              title="下对齐"
              onClick={() => data.onAlignSelection?.("bottom")}
            >
              <AlignEndHorizontal size={14} />
            </button>
            <button
              type="button"
              aria-label="垂直等距分布"
              title={
                (data.selectionCount ?? 0) >= 3
                  ? "垂直等距分布"
                  : "至少选择 3 个节点"
              }
              disabled={(data.selectionCount ?? 0) < 3}
              onClick={() => data.onAlignSelection?.("distribute-y")}
            >
              <AlignVerticalSpaceBetween size={14} />
            </button>
          </div>
        </div>
      </NodeToolbar> : null}
      {selected && (data.selectionSize ?? 1) <= 1 && generatedResult && !generatedPending ? <ResultToolbar nodeId={id}>
        <ResultActions data={data} filename={inputAsset?.name} prompt={generatedPrompt}
          hasMedia={hasArchivedGeneratedMedia} zoom={mediaZoom} onZoom={updateMediaZoom} />
      </ResultToolbar> : null}
      {selected && (data.selectionSize ?? 1) <= 1 && <NodeResizeControl
        position="bottom-right" className="node-resize-corner" aria-label={`调整 ${data.label} 节点尺寸`}
        minWidth={
          generatedResult
            ? 120
            : generationNode
              ? 300
              : data.nodeType === "prompt"
                ? 260
                : 230
        }
        minHeight={generatedResult ? 72 : maskEdit ? MASK_EDIT_NODE_MIN_HEIGHT : hasImageReference ? IMAGE_REFERENCE_NODE_MIN_HEIGHT : generationNode ? 150 : 140}
        keepAspectRatio={
          generatedResult && !generatedProblem && !generatedCancelled
        }
        onResizeStart={() => { resizeCheckpointTaken.current = false; }}
        onResize={() => {
          // Flow calls onResize only for a changed size, before applying it.
          // Pressing/releasing the handle must preserve the redo branch.
          if (resizeCheckpointTaken.current) return;
          resizeCheckpointTaken.current = true;
          data.onResizeStart?.();
        }}
      ><span aria-hidden="true" /></NodeResizeControl>}
      <div
        className={`node-card ${selected ? "selected" : ""} ${generatedResult ? "generated-result-node" : ""} ${generatedProblem && !hasArchivedGeneratedMedia ? resultStyles.failureCard : ""}`}
        data-node-type={data.nodeType}
        data-node-status={visualStatus}
        data-mask-edit={maskEdit || undefined}
        data-has-image-reference={hasImageReference || undefined}
        data-pending-import={data.pendingImport || undefined}
        
        data-connection-highlight={data.connectionHighlight}
        data-connection-active={data.connectionPreviewActive || undefined}
        data-generated-result={generatedResult || undefined}
        data-result-kind={generatedResult ? data.assetKind : undefined}
        data-generated-status={generatedResult ? generatedStatus : undefined}
        data-result-problem={generatedResult && generatedProblem && !hasArchivedGeneratedMedia || undefined}
        data-media-zoom={generatedResult ? mediaZoom : undefined}
        onClick={(event) => {
          event.stopPropagation();
          selectNode(event);
        }}
      >
        <span ref={completionFlash} className="node-complete-flash" aria-hidden="true" />
        {visualStatus === "running" && <span className="node-running-light" aria-hidden="true" />}
        {visualStatus === "running" && <span className="node-progress-track" aria-hidden="true">
          <span className="node-progress-fill" style={data.runProgress === undefined ? undefined
            : { animation: "none", width: `${data.runProgress}%`, background: "var(--status-running)" }} />
        </span>}
        <PortHandles node={node} direction="input" />
        <PortHandles node={node} direction="output" />
        {!generatedResult ? (
          <div className="node-head"
            title={generationNode ? "双击打开模型与参数" : undefined}
            onDoubleClick={generationNode && data.onRequestConfiguration ? event => {
              event.preventDefault();
              event.stopPropagation();
              selectNode(event);
              data.onRequestConfiguration?.(event.currentTarget.closest<HTMLElement>(".react-flow__node") ?? event.currentTarget);
            } : undefined}>
            <div className="node-title">
              <span className="node-icon">
                {icons[data.nodeType ?? ""] ?? <Sparkles size={14} />}
              </span>
              <ReadableName text={data.label} allowNodeDrag />
            </div>
            {visualStatus !== "idle" && <NodeStateLabel key={`${visualStatus}:${data.runStartedAt}`} status={visualStatus} since={data.runStartedAt} progress={data.runProgress} />}
          </div>
        ) : <div className="node-head node-result-head">
          <div className="node-title node-result-title">
            <span className="node-icon">{icons[data.assetKind === "image" ? "image-generation" : data.assetKind === "video" ? "video-generation" : data.assetKind === "audio" ? "music-generation" : "preview"] ?? <Sparkles size={14} />}</span>
            <span title={data.label}>{data.label}</span>
          </div>
          <NodeStateLabel key={`${visualStatus}:${data.generatedCreatedAt}`} status={visualStatus} since={data.generatedCreatedAt} progress={data.runProgress} result />
        </div>}
        {["failed", "awaiting_result", "needs_attention"].includes(visualStatus) && !generatedResult && <SourceFailureSummary data={data} />}
        <div className="node-body">
          {data.nodeType === "prompt" ? (
            <div
              className="node-inline-editor prompt-node-editor nodrag nowheel nopan"
              onPointerDownCapture={selectNode}
              onPointerDown={(event) => {
                event.stopPropagation();
              }}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (!event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  (event.shiftKey ? data.onRunDownstream : data.onRun)?.();
                }
              }}
            >
              <CanvasPromptEditor data={data} active={Boolean(selected) && (data.selectionSize ?? 1) <= 1} />
            </div>
          ) : null}

          {data.nodeType === "asset-input" ? (
            generatedResult ? (
              <ResultNode id={id} data={data} inputAsset={inputAsset} inputPreviewUrl={inputPreviewUrl}
                mediaZoom={mediaZoom} selected={selected} state={resultState} />
            ) : <AssetInputCard data={data} asset={inputAsset} previewUrl={inputPreviewUrl} selected={selected} />
          ) : null}

          {generationNode ? (
            <GenerationNodeBody nodeId={id} data={data} active={Boolean(selected) && (data.selectionSize ?? 1) <= 1} />
          ) : null}

          {data.nodeType === "preview" ? (
            previewUrl && outputKind === "audio" ? <div className={`node-preview ${musicStyles.result} nodrag nopan nowheel`}><Music size={28} /><audio src={previewUrl} controls preload="metadata" aria-label="音乐结果预览" /></div> : previewUrl && outputKind !== "video" ? (
              <div
                className="node-preview previewable-image"
                draggable={Boolean(firstOutput)}
                onDragStart={(event) =>
                  handleAssetDragStart(event, firstOutput)
                }
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (firstOutput) data.onOpenPreview?.(firstOutput);
                }}
              >
                <img
                  src={previewUrl}
                  alt="生成结果"
                  title="双击查看原图"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            ) : previewUrl && outputAsset?.metadata.fake !== true ? (
              <div
                className={`node-preview video-cover ${selected ? "active" : ""}`}
                draggable={Boolean(firstOutput)}
                onDragStart={(event) =>
                  handleAssetDragStart(event, firstOutput)
                }
              >
                <video
                  src={previewUrl}
                  controls={selected}
                  muted={!selected}
                  playsInline
                  preload="metadata"
                />
              </div>
            ) : (
              <div className="node-preview">
                <span className="fake-video">
                  {firstOutput ? "结果已生成" : "等待生成结果"}
                </span>
              </div>
            )
          ) : null}

          {!generationNode &&
          !generatedResult &&
          data.nodeType !== "preview" ? (
            <div className="node-actions nodrag nopan">
              {data.assetKind === "image" && data.assetId && !data.pendingImport &&
                <button type="button" aria-label="绘制蒙版" onClick={event => {
                  event.stopPropagation(); data.onEditMask?.(data.assetId!);
                }} title="绘制蒙版"><Brush size={14} /></button>}
              {data.nodeType !== "music-generation" ? <button
                type="button"
                aria-label={`运行 ${data.label} 节点`}
                title="运行节点（Ctrl+Enter）"
                onPointerDown={() => {
                  const active = document.activeElement;
                  if (
                    active instanceof HTMLElement &&
                    active.closest(".tiptap-prompt")
                  )
                    active.blur();
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  data.onRun?.();
                }}
              >
                <Play size={14} />
              </button> : null}
              <button
                type="button"
                aria-label={`删除 ${data.label} 节点`}
                title="删除节点（Delete）"
                onClick={(event) => {
                  event.stopPropagation();
                  data.onDelete?.();
                }}
              >
                <X size={14} />
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

// Position and dragging belong to React Flow's wrapper. The node content only
// reads these three props; geometry-aware children subscribe to the store.
export const WorkflowNode = memo(WorkflowNodeComponent, (previous, next) =>
  previous.id === next.id && previous.data === next.data && previous.selected === next.selected,
);
