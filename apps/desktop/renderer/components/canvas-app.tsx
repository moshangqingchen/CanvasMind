"use client";

import {
  port,
  createNode,
  createAssetInputNode,
  verifiedWeAiModelDescriptorsForConnection,
  modelDescriptorsForConnection,
  modelForConnectionAndNode,
  connectionIsConfigured,
  configureNewGenerationNode,
  generationInputsForModel,
} from "../lib/canvas-node-factory";
import { savedModelAvailabilityError } from "../lib/model-availability";
import { fetchAssetPage, fetchAssetsByIds, mergeAssetPage } from "../lib/asset-pages";
import { createUpstreamAssetIndexCache } from "../lib/upstream-assets";
import { resolveGenerationSchemeForApply, type GenerationScheme } from "../lib/generation-schemes";
import { mergeGenerationSchemeParameters } from "../lib/generation-scheme-parameters";
import { getImageEditingCapabilities } from "@super-canvas/providers/image-editing-capabilities";
import { createModelImageCapabilityCache } from "../lib/model-image-capability-cache";
import { findOperationAlternatives, operationProblem } from "../lib/generation-operation-presentation";
import { createOperationInputs, generationOperationHasImageInput, indexOperationInputs } from "../lib/generation-operation-inputs";
import { generationParameterProblem } from "../lib/generation-node-actions";
import { indexCanvasGraph, indexLinkedAssets } from "../features/canvas/document/graph-index";
import { modelInventoryIdentity } from "../features/models/inventory-identity";
import { applyImageResolutionModelSelection } from "../features/canvas/parameters/image-resolution-action";
import { type ImageResolutionModelSelection } from "../features/canvas/parameters/image-tier-selection";
import { createPresentationModelCache } from "../lib/presentation-model-cache";
import { selectMaskEditModel } from "../lib/mask-edit-model-selection";
import { retainedImageModelForDisplay } from "../lib/image-model-presentation";
import { ensureMaskNodeSize, hasImageMask, MASK_EDIT_NODE_DEFAULT_HEIGHT } from "../lib/generation-node-layout";
import { imageModeParameters, preserveImageMaskParameters } from "../lib/image-editing";
import { assetDownloadPath } from "../lib/asset-download";
import { downloadBlob } from "../lib/blob-download";
import { ImageMaskEditor } from "./image-mask-editor";
import { ProjectFilesModal, type ProjectFileItem } from "./project-files-modal";
import { resultGenerationConfiguration, resultPrompt } from "../lib/result-provenance";
import { reconcileRunSnapshot } from "../lib/run-snapshot-version";
import { updateCanvasReadings, type CanvasReadings } from "../lib/response-progress";
import { cliConnectionReady, cliStatusLabel } from "../lib/cli-connections";
import { resolveModelParameters, validateModelParameters } from "@super-canvas/providers/cli-contracts";
import { withoutLocalExecutionConfig } from "../lib/project-local-config";
import {
  decodeNodeClipboard,
  encodeNodeClipboard,
  NODE_CLIPBOARD_TEXT_PREFIX,
  readNodeClipboard,
  rememberedNodeClipboard,
  rememberNodeClipboard,
  writeNodeClipboard,
  type CanvasNodeClipboard,
} from "../lib/node-clipboard";
import { cliOperationForNode } from "../lib/cli-input-ports";
import { useContextMenu } from "./use-context-menu";
import { CanvasLoading } from "./canvas-loading";
import { CanvasViewportControls } from "../features/canvas/shell/canvas-viewport-controls";
import { LiuguangOverlay } from "../features/canvas/effects/liuguang-overlay";
import { LiuguangEffectsProvider } from "../features/canvas/effects/liuguang-provider";
import { CanvasBottomToolbar } from "../features/canvas/shell/canvas-bottom-toolbar";
import { CanvasShellFrame } from "../features/canvas/shell/canvas-shell-frame";
import { CanvasLeftRail } from "../features/canvas/shell/canvas-left-rail";
import { CanvasAssetSidebar } from "../features/canvas/shell/canvas-asset-sidebar";
import { CanvasParameterDeck } from "../features/canvas/shell/canvas-parameter-deck";
import { buildCanvasModelSearchCandidates, type CanvasModelSearchCandidate } from "../lib/canvas-model-search";
import { restoreHistoryWithTransientNodes } from "../lib/history-transient-graph";
import { CanvasChrome, isDraggableNodeType, NODE_CARD_DRAG_TYPE } from "../features/canvas/shell/canvas-chrome";
import { DynamicIsland } from "../features/canvas/shell/dynamic-island";
import { sourceFailureResult } from "../features/canvas/nodes/source-failure";
import { ThemeControl } from "./theme-control";
import { collectIslandTasks, failedIslandStatuses, islandCanvasBounds, type IslandTask } from "../lib/dynamic-island";
import { useRouter } from "next/navigation";
import { CanvasInteractionFeedback, canvasMotionEnabled, useCanvasMotion } from "./canvas-motion";
import { CanvasPortLabels } from "./canvas-port-labels";
import { CanvasBatchOutput } from "./canvas-batch-output";
import {
  batchOutputPresentation,
  batchConnectionSummary,
  createCanvasConnectionChecker,
  planBatchConnections,
  type BatchConnectionSource,
} from "../lib/batch-connections";
import { readCanvasArrangementOrder, type CanvasArrangementOrder } from "../lib/canvas-arrangement";
import { createNodePresentationCache, useStableNodeContent, useStableNodeDefinitions } from "../lib/stable-node-content";
import { useStableNodePresentationData } from "../lib/stable-node-presentation";
import { createLazySnapshot } from "../lib/lazy-snapshot";
import { CanvasCheckpointBuffer } from "../lib/canvas-checkpoint-buffer";
import { reduceEdit, configurationFields, type EditSession, type FieldPatchEntry } from "../features/canvas/document/transactions";
import { dispatchEdit } from "../features/canvas/document/edit-adapter";
import {
  CANCEL_PARAMETER_EDIT,
  parameterFocus,
  sameParameterFocus,
  ownsParameterPortal,
  type ParameterFocus,
} from "../features/canvas/document/parameter-session";
import { emptyHistory, recordHistory, stepHistory, sanitizeHistory } from "../features/canvas/document/history";
import { projectRunSnapshot, restoreRunFacts } from "../features/canvas/document/run-facts";
import { createNodePortLayoutCache } from "../lib/node-port-layout-cache";
import { canvasUsableArea } from "../lib/canvas-usable-area";
import { createCanvasViewportHydration } from "../lib/canvas-viewport-hydration";
import { newNodePlacement } from "../lib/new-node-placement";
import { placeCanvasBatch } from "../lib/canvas-placement";
import { sortCanvasArrangementItems } from "../lib/canvas-arrangement";
import {
  acknowledgeSubmissions,
  forgetSubmission,
  hideRemovedResults,
  readSubmissions,
  linkSubmission,
  needsTaskReconciliation,
  rememberSubmission,
  restoreSubmissions,
} from "../lib/submission-journal";
import {
  acknowledgeCanvasDraft,
  acquireCanvasDraftLease,
  canvasDraftRecovery,
  canvasDraftSessionId,
  discardCanvasDraft,
  discardRejectedCanvasDraft,
  recoverCanvasDraft,
  writeCanvasDraft,
} from "../lib/canvas-drafts";
import { afterCurrentCanvasSaves, trackCanvasSave, waitForCanvasSaves } from "../lib/canvas-save-barrier";
import { captureViewportTime, persistCanvasSaveRequest, persistCanvasViewport } from "../lib/client-api-canvas";
import { flushPendingEditorEdits } from "../lib/pending-editor-edits";
import { isNodeConfigRunChord, nodeConfigOwnerElement, nodeConfigChildLayerOpen } from "../lib/node-config-interaction";
import { registerDesktopSave } from "../lib/desktop-client";
import { useSupplierVerificationRevision } from "../lib/use-supplier-verification-revision";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent as ReactDragEvent,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  ViewportPortal,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  getViewportForBounds,
  useStoreApi,
  useUpdateNodeInternals,
  type Connection,
  type OnConnectStart,
  type OnConnect,
  type OnConnectEnd,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  Archive,
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Combine,
  Copy,
  CopyPlus,
  Download,
  FolderOpen,
  History,
  Info,
  Image as ImageIcon,
  Keyboard,
  KeyRound,
  LayoutGrid,
  Maximize,
  Palette,
  MoreHorizontal,
  Play,
  RefreshCw,
  Search,
  ScanLine,
  Trash2,
  Type,
  Undo2,
  Upload,
  Redo2,
  Video,
  X,
} from "lucide-react";
import {
  arePortKindsCompatible,
  renderPromptParts,
  runFingerprint,
  selectRunNodeIds,
  readImageDesignReview,
  type NodeRunStatus,
  type PortKind,
  type PromptPart,
  type ImageDesignReviewInput,
  type WorkflowGraph,
} from "@super-canvas/core";
import { createImageEditDraft, imageDesignSourceForAsset, mergeDesignReviewAssets } from "../lib/image-design";
import { ImageReviewConflictError, saveImageDesignReview } from "../lib/image-design-client";
import { GraphicDesignStudio } from "./graphic-design-studio";
import {
  createDefaultGraphicDesignBrief,
  createGraphicDesignDraft,
  graphicDesignModelAllowed,
  type GraphicDesignBrief,
} from "../lib/graphic-design";
import { type ModelDescriptor } from "@super-canvas/providers";
import {
  createRun,
  notifyTaskHistoryChanged,
  cleanupProjectDraft,
  openProjectFolder,
  renameProject,
  claimMaterialDrop,
  deleteAssets,
  deleteProject,
  fetchProjects,
  createProject,
  archiveProjectAssets,
  discardMaterialDrop,
  fetchAsset,
  fetchCanvas,
  fetchConnections,
  getCachedModels,
  getCachedModelInventoryStatus,
  invalidateModelCache,
  fetchModels,
  prepareModelsForRun,
  fetchMaterialDrops,
  fetchRun,
  fetchVisibleRuns,
  importDroppedMediaSources,
  resumeRun,
  recoverRunOutputs,
  uploadAsset,
  CanvasSaveConflictError,
  CanvasSaveRejectedError,
  type CanvasResponse,
  type ProviderConnectionView,
  type ProjectSummaryView,
  type RenameProjectResult,
} from "../lib/client-api";
import { fetchSuppliers, type SupplierRecord } from "../lib/client-suppliers";
import { catalogPickerDirectory } from "../lib/supplier-model-directory-diff";
import { ProjectActionDialog, type ProjectActionDialogState } from "./project-action-dialog";
import { CHENTU_PRESET_ID } from "../lib/chentu-presets";
import { FRIMODEL_PRESET_ID } from "../lib/frimodel-presets";
import {
  providerConnectionGroup,
  providerConnectionGroupDisplayLabel,
  providerConnectionSupplierKey,
  providerConnectionUsage,
  providerSupplierLabel,
} from "../lib/provider-connection-options";
import { LatestTaskQueue } from "../lib/latest-task-queue";
import { canvasChangedBeforeRunMessage, saveCanvasForRun } from "../lib/canvas-run-save";
import { confirmImportedCanvasSave, importSaveDefinitelyRejected } from "../lib/project-import-save";
import { projectImportTitle } from "../lib/project-import-title";
import {
  applyPendingNodeConfigurations,
  acknowledgeNodeConfigurations,
  adoptPendingNodeConfigurations,
  clearPersistedNodeConfigurations,
  journalNodeConfiguration,
  nodeConfigurationRecoveryConflicts,
  nodeConfigurationMatches,
  readPendingNodeConfigurations,
  synchronizePendingNodeConfigurations,
  type PendingNodeConfiguration,
} from "../lib/node-configuration-journal";
import {
  droppedMediaUrlsFromStrings,
  filesFromClipboard,
  filesFromDroppedMediaUrls,
  mapWithConcurrency,
  normalizeClipboardImageFile,
  prepareImportableMediaFile,
  preferNamedClipboardImages,
} from "../lib/dropped-media";
import { filterEdgesToKnownPorts, hasEdgeForNodePair, keepLatestEdgePerNodePair } from "../lib/canvas-connections";
import { canvasPickerConnections } from "../lib/canvas-provider-picker";
import {
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_ZOOM,
  drawingBounds,
  drawingShapePoints,
  drawingStrokeIntersectsRect,
  hitTestDrawingStrokes,
  normalizeDrawingRect,
  renderDrawingStrokesToPng,
  translateDrawingStrokes,
  type DrawingTool,
  zoomViewportAtPoint,
} from "../lib/drawing";
import { withCurrentImageRequestParameters } from "../lib/image-request-parameters";
import { rememberModelParameters, savedModelParameters } from "../lib/saved-model-parameters";
import { nodeConnectionSelection, preferredConnectionModel, runnableConnectionModels } from "../lib/node-connection-selection";
import {
  collectReferencedAssetIds,
  createPortableProjectPackage,
  prepareProjectImport,
  PROJECT_JSON_FORMAT,
  PROJECT_PACKAGE_EXTENSION,
  uploadPreparedPackageAssets,
  type PreparedProjectImport,
} from "../lib/project-transfer";
import { removeDeletedAssetsFromGraph } from "../lib/generation-history";
import { isPendingGeneratedResultStatus, shouldMarkPendingRunMissing } from "../lib/pending-run-reconciliation";
import {
  directLinkedAssetsForNode,
  linkedMediaLimitText,
  removeDirectLinkedAssetEdges,
  removeUnavailableAssetMentions,
  validateLinkedMediaInputs,
} from "../lib/linked-media";
import {
  alignedCanvasRectPositions,
  closestAvailableVerticalPosition,
  getAutoConnectionOptions,
  getAutoConnectionTargetHandle,
  hasSelectedBrowserText,
  isCanvasHistoryShortcutAllowed,
  isCanvasShortcutAllowed,
  modelCanvasUnavailableReason,
  modelSupportsNodeType,
  connectionSupportsNodeType,
  shouldPersistNodeChanges,
  tidyCanvasRectPositions,
  type AutoConnectNodeType,
  type NodeAlignmentAction,
} from "../lib/graph-ui";
import { fallbackNodePortY } from "../lib/node-port-layout";
import {
  modelDescriptorForSavedSelection,
  modelDescriptorForSavedSelectionOrDefault,
  normalizedParametersForModel,
  parameterDescriptorsFor,
  parametersWithDefaults,
} from "../lib/model-parameters";
import {
  connectionModelItemsForDisplay,
  connectionModelInventoryConfirmed,
  pendingConnectionModelScan,
  settledConnectionModelScan,
  type ConnectionModelSnapshot,
} from "../lib/connection-model-snapshot";
import { weAiCanvasModelDescriptorsFromSavedScan } from "../lib/weai-catalog";
import { CanvasSaveConflictModal } from "./canvas-save-conflict-modal";
import { CanvasCommandMenu, type CanvasCommand } from "./canvas-command-menu";
import { DrawingLayer, type DrawingPreviewHandle } from "./drawing-layer";
import { parametersForResolutionModelChange } from "../lib/model-resolution-family";
import { refreshSupplierAccountAfterRun } from "../lib/client-supplier-billing";
import { createModelPickerPriceDataCache } from "../lib/model-picker-price-cache";
import { ProjectImportModal } from "./project-import-modal";
import { ShortcutsModal } from "./shortcuts-modal";
import { appUpdates } from "../lib/app-update-session";
import { useCanvasStore } from "./canvas-store";
import { WorkflowNode } from "./workflow-node";
import { ReadableName } from "./result-information";
import { StudioEdge } from "./studio-edge";
import { CanvasDotGrid } from "./canvas-background";
import { CanvasLevelOfDetail } from "./canvas-level-of-detail";
import { legacyCanvasCullingRequested, shouldCullCanvasNodes } from "../lib/canvas-render-policy";
import { animateLayout, type LayoutAnimation } from "../lib/layout-animation";
import { reflectedPendingSourceStatus } from "../lib/node-state-presentation";
import { presentCanvasEdges } from "../lib/canvas-edge-presentation";
import { AssetPreviewModal, GenerationHistoryModal, RunHistoryModal, SettingsModal } from "./workspace-modals";
import {
  type AssetView,
  type CanvasDocument,
  type CanvasDrawingPoint,
  type CanvasDrawingStroke,
  type CanvasEdge,
  type CanvasNode,
  type CanvasNodeData,
  type RunErrorDetails,
  type RunSnapshot,
} from "./types";
import {
  ensureGeneratedResultInputs,
  syncGeneratedResultEdges,
  createGeneratedResultNode,
  generationPromptParts,
  indexedGenerationPromptParts,
  nodeDimensions,
  GENERATED_RESULT_EDGE_PREFIX,
  nodeGroupBounds,
  generationNodesForRun,
  type RunScope,
  type RunRequestKey,
  pendingAssetReferencesForRun,
  runRequestKey,
  createPendingGeneratedResults,
  generatedResultPosition,
} from "../features/canvas/document/result-graph";
import {
  ensureGenerationNodeInputs,
  migrateSavedWeAiAdobeNodes,
  modelOptionsForNode,
  connectionRequiresAuthoritativeModelScan,
  normalizeGenerationNodeForRun,
  modelDiscoveryMigrationPatch,
} from "../features/canvas/parameters/model-resolution";
import {
  type PendingNativeDrop,
  type CanvasImportBatch,
  placeImportedNodeBatch,
  repairImportedNodes,
  importFileAspectRatios,
  type PendingAssetImport,
  createPendingAssetInputNode,
  nativeDropContentKey,
  NATIVE_DROP_DEDUPE_WINDOW_MS,
  availablePendingNativeDrop,
  filesFromNativeDrop,
} from "../features/canvas/document/asset-import";
import { serializableGraph, copyableCanvasNode, serializableNode } from "../features/canvas/document/serialization";
import { ProjectSidebar } from "../features/canvas/shell/project-sidebar";

export { createNode, createAssetInputNode, creativeModelChoices, configureNewGenerationNode } from "../lib/canvas-node-factory";
export { persistCanvasSaveRequest } from "../lib/client-api-canvas";
export {
  type PendingNativeDrop,
  nativeDropContentKey,
  filesForNativeDrop,
  filesFromNativeDrop,
  availablePendingNativeDrop,
} from "../features/canvas/document/asset-import";
export { modelDiscoveryMigrationPatch, normalizeGenerationNodeForRun } from "../features/canvas/parameters/model-resolution";

const reactFlowProOptions = { hideAttribution: true };
const selectionPanButtons = [1];
const emptyIslandRunSnapshots = new Map<string, RunSnapshot>();

type ToastTone = "info" | "success" | "error";

interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
  action?: { label: string; onClick: () => void };
}

/** Reflects the autosave pipeline so the top bar can stop guessing. */
type SaveState = "saved" | "pending" | "saving" | "error" | "conflict";

type CanvasInitializationState =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "error"; message: string };

const SAVE_STATE_LABEL: Record<SaveState, string> = {
  saved: "已保存",
  pending: "待保存",
  saving: "保存中",
  error: "保存失败",
  conflict: "保存冲突",
};

const nodeTypes = { workflow: WorkflowNode };
const edgeTypes = { studio: StudioEdge };
const connectionLineStyle = { stroke: "var(--connection-color, var(--accent))", strokeWidth: 1.5 };
const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? "超级画布";
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.1.0";
const ASSET_DRAG_TYPE = "application/x-super-canvas-asset";
const CANVAS_INITIALIZATION_TIMEOUT_MS = 20_000;
const terminalRunStatuses = new Set([
  "succeeded",
  "failed",
  "cancelled",
  "needs_attention",
]);
const MATERIAL_DROP_LEASE_STORAGE_KEY = "super-canvas:material-drop-consumer";

type CanvasInteractionMode = "pan" | "select" | "draw" | "select-drawing";

const DRAWING_TOOL_LABEL: Record<DrawingTool, string> = {
  freehand: "画笔自由涂鸦",
  rectangle: "矩形绘制",
  ellipse: "椭圆绘制",
  line: "直线绘制",
  arrow: "箭头绘制",
};

interface ConnectionMenuState {
  x: number;
  y: number;
  sources: BatchConnectionSource[];
  sourceKind: PortKind;
}

interface CanvasMenuState {
  x: number;
  y: number;
  position: { x: number; y: number };
}

interface NodeMenuState {
  x: number;
  y: number;
  nodeId: string;
  label: string;
  runnable: boolean;
}

interface CanvasSaveRequest {
  canvasId: string;
  graph: CanvasDocument;
  title: string;
  keepalive?: boolean;
  expectedRevision?: number;
  pendingNodeConfigurations?: PendingNodeConfiguration[];
  draftVersion?: number;
}

interface CanvasGeometryCheckpoint {
  canvasId: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  viewport: CanvasViewport;
  drawings: CanvasDrawingStroke[];
  title: string;
}

interface CanvasSaveConflictState {
  expectedRevision: number;
  currentRevision: number;
  message: string;
}

interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export function canvasViewportsEqual(
  left: CanvasViewport,
  right: CanvasViewport,
  epsilon = 0.000_001,
): boolean {
  return (
    Math.abs(left.x - right.x) <= epsilon &&
    Math.abs(left.y - right.y) <= epsilon &&
    Math.abs(left.zoom - right.zoom) <= epsilon
  );
}

const runProjectionRules = { ensureGeneratedResultInputs, ensureGenerationNodeInputs, syncGeneratedResultEdges,
  createGeneratedResultNode, generationPromptParts };

function safeDownloadBaseName(value: string): string {
  return (
    value
      .trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "_")
      .replace(/[. ]+$/gu, "")
      .slice(0, 120) || "super-canvas"
  );
}

function nodePortKind(
  node: CanvasNode,
  handle: string | null | undefined,
  direction: "source" | "target",
): PortKind | undefined {
  const ports =
    direction === "source"
      ? (node.data.outputs ?? [])
      : (node.data.inputs ?? []);
  return ports.find((port) => port.id === handle)?.kind as PortKind | undefined;
}

interface CanvasShellProps {
  projectId: string;
  projects: ProjectSummaryView[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (title: string) => Promise<void>;
  onCleanupProject: (projectId: string) => Promise<void>;
  onOpenProjectFolder: (projectId: string) => Promise<void>;
  onRenameProject: (
    projectId: string,
    title: string,
  ) => Promise<RenameProjectResult>;
  onDeleteProject: (projectId: string) => Promise<string | undefined>;
}

function CanvasShell({
  projectId,
  projects,
  onSelectProject,
  onCreateProject,
  onCleanupProject,
  onOpenProjectFolder,
  onRenameProject,
  onDeleteProject,
}: CanvasShellProps) {
  const router = useRouter();
  const flowStore = useStoreApi();
  useEffect(() => {
    // React Flow leaves its active marquee behind when pointer capture is
    // cancelled. Recover without clearing the nodes the user already selected.
    let selectionPointer: { target: Element; id: number; type: string } | null = null;
    const finishInterruptedSelection = () => {
      const state = flowStore.getState();
      if (!state.userSelectionActive && !state.userSelectionRect) return;
      if (state.userSelectionActive) {
        // Consume the gesture's final click while the pane still handles
        // selection events. This also resets its private selection-in-progress
        // flag, so it cannot swallow the next model-picker button click.
        state.domNode?.querySelector(".react-flow__pane")?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
      }
      flowStore.setState({
        userSelectionActive: false,
        userSelectionRect: null,
        nodesSelectionActive: [...state.nodeLookup.values()].some(node => node.selected),
      });
      selectionPointer = null;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.isPrimary && event.button === 0 && event.target instanceof Element &&
          flowStore.getState().domNode?.contains(event.target))
        selectionPointer = { target: event.target, id: event.pointerId, type: event.pointerType };
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (event.target instanceof Node && flowStore.getState().domNode?.contains(event.target))
        finishInterruptedSelection();
    };
    const cancelPointerSelection = () => {
      const state = flowStore.getState();
      if (!state.userSelectionActive && !state.userSelectionRect) return;
      // Forward cancellation through the gesture target, even if capture was
      // already lost, so React Flow also stops its private edge auto-pan loop.
      if (selectionPointer?.target.isConnected)
        selectionPointer.target.dispatchEvent(new PointerEvent("pointercancel", {
          bubbles: true, pointerId: selectionPointer.id,
          pointerType: selectionPointer.type, isPrimary: true,
        }));
      finishInterruptedSelection();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId !== selectionPointer?.id) return;
      // An ordinary pane pointerup has already finished selection. If capture
      // was lost and release happened elsewhere, finish that gesture here.
      cancelPointerSelection();
      selectionPointer = null;
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerUp);
    // Bubble after React Flow's cancellation handler has stopped auto-pan.
    document.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", cancelPointerSelection);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", cancelPointerSelection);
    };
  }, [flowStore]);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const [draftStorageError, setDraftStorageError] = useState(false);
  const [canvasId, setCanvasId] = useState<string | null>(projectId);
  const [initialization, setInitialization] =
    useState<CanvasInitializationState>({ status: "loading" });
  const editableCanvasProjectRef = useRef<string | null>(null);
  const {
    title,
    nodes,
    edges,
    drawings,
    selectedId,
    viewport,
    setTitle,
    setNodes,
    setEdges,
    setDrawings,
    setSelectedId,
    setViewport,
  } = useCanvasStore();
  const contentNodes = useStableNodeContent(nodes);
  const nodeDefinitions = useStableNodeDefinitions(nodes);
  const [assets, setAssets] = useState<AssetView[]>([]);
  const canvasImportInput = useRef<HTMLInputElement>(null);
  const [assetNextCursor, setAssetNextCursor] = useState<string | null>(null);
  const [assetTotal, setAssetTotal] = useState(0);
  const [loadingAssetPage, setLoadingAssetPage] = useState(false);
  const receiveAssets = useCallback((incoming: AssetView[]) => setAssets(current => mergeAssetPage(current, incoming)), []);
  const [linkedAssetDurations, setLinkedAssetDurations] = useState<
    Record<string, number>
  >({});
  const [durationReadFailures, setDurationReadFailures] = useState<
    Record<string, boolean>
  >({});
  const [connections, setConnections] = useState<ProviderConnectionView[]>([]);
  const [connectionsSettled, setConnectionsSettled] = useState(false);
  const [supplierDirectories, setSupplierDirectories] = useState<SupplierRecord[]>([]);
  const [supplierDirectoryReadFailed, setSupplierDirectoryReadFailed] = useState(false);
  const connectionsSettledRef = useRef(false);
  const [modelEditorNodeId, setModelEditorNodeId] = useState<string | null>(null);
  const [openConfigurationNodeIds, setOpenConfigurationNodeIds] = useState<Set<string>>(() => new Set());
  const onConfigurationOpenChange = useCallback((nodeId: string, open: boolean) => {
    setOpenConfigurationNodeIds(current => {
      if (current.has(nodeId) === open) return current;
      const next = new Set(current);
      if (open) next.add(nodeId);
      else next.delete(nodeId);
      return next;
    });
  }, []);
  const [openParameterIds, setOpenParameterIds] = useState<string[]>([]);
  const [activeParameterId, setActiveParameterId] = useState<string | null>(null);
  const [parameterDockCollapsed, setParameterDockCollapsed] = useState(false);

  const parameterElements = useRef(new Map<string, HTMLElement>());
  const parameterTriggers = useRef(new Map<string, WeakRef<HTMLElement>>());
  const finishEditRef = useRef<(cancel?: boolean) => void>(() => undefined);
  const blurParameterInput = useCallback((exceptNodeId?: string) => {
    const input = document.activeElement;
    const card = input instanceof HTMLElement ? input.closest<HTMLElement>(".canvas-parameter-dock") : null;
    if (input instanceof HTMLElement && card && card.dataset.parameterNodeId !== exceptNodeId) input.blur();
    flushPendingEditorEdits();
    finishEditRef.current();
  }, []);
  const registerParameterElement = useCallback((id: string, element: HTMLElement | null) => {
    if (element) parameterElements.current.set(id, element);
    else parameterElements.current.delete(id);
  }, []);
  const focusParameter = useCallback((id: string) => {
    blurParameterInput(id);
    setActiveParameterId(id);
    setParameterDockCollapsed(false);
    setModelEditorNodeId(id);
  }, [blurParameterInput]);
  const collapseParameterDock = useCallback((collapsed: boolean) => {
    blurParameterInput();
    setParameterDockCollapsed(collapsed);
  }, [blurParameterInput]);
  const closeParameter = useCallback((id: string) => {
    blurParameterInput();
    setOpenParameterIds(current => current.filter(value => value !== id));
    setActiveParameterId(current => current === id ? null : current);
    const trigger = parameterTriggers.current.get(id)?.deref();
    parameterTriggers.current.delete(id);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, [blurParameterInput]);
  const [modelEditorSelectionId, setModelEditorSelectionId] = useState(selectedId);
  if (modelEditorSelectionId !== selectedId) {
    setModelEditorSelectionId(selectedId);
    setModelEditorNodeId(null);
  }
  const [connectionModels, setConnectionModels] = useState<ConnectionModelSnapshot>({
    connectionId: "",
    items: [],
    authoritative: false,
    loading: false,
  });
  const [modelScanRevision, setModelScanRevision] = useState(0);
  const supplierDirectoryRevision = useRef(modelScanRevision);
  useEffect(() => {
    if (!connectionsSettled) return;
    let active = true;
    const fresh = supplierDirectoryRevision.current !== modelScanRevision;
    supplierDirectoryRevision.current = modelScanRevision;
    void fetchSuppliers({ fresh }).then(records => {
      if (active) { setSupplierDirectories(records); setSupplierDirectoryReadFailed(false); }
    }).catch(() => { if (active) setSupplierDirectoryReadFailed(true); });
    return () => { active = false; };
  }, [connectionsSettled, connections, modelScanRevision]);
  useEffect(() => {
    let active = true;
    const upgraded = () => { void fetchConnections().then(next => {
      if (!active) return;
      setConnections(next);
      setModelScanRevision(value => value + 1);
    }).catch(() => {}); };
    window.addEventListener("supplier-catalog-upgraded", upgraded);
    return () => { active = false; window.removeEventListener("supplier-catalog-upgraded", upgraded); };
  }, []);
  const [nodeRunStatuses, setNodeRunStatuses] = useState<
    Map<string, NodeRunStatus>
  >(new Map());
  const [nodeRunPresentation, setNodeRunPresentation] = useState(new Map<string, { startedAt: string; error?: RunErrorDetails;
    identity: { runId: string; requestId?: string }; evidence: { taskId?: string; providerTaskStatus?: string; recoveryAction?: string } }>());
  const latestNodeRunAt = useRef(new Map<string, string>());
  const [runReadings, setRunReadings] = useState<CanvasReadings>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [runSyncError, setRunSyncError] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastMessages = useRef<ToastMessage[]>([]);
  const availableVersion = useSyncExternalStore(appUpdates.subscribe, appUpdates.getLatestVersion, () => undefined);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveConflict, setSaveConflict] =
    useState<CanvasSaveConflictState | null>(null);
  const [saveConflictOpen, setSaveConflictOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialCangyuanGroup, setSettingsInitialCangyuanGroup] =
    useState<string | null>(null);
  const [settingsTargetSupplierId, setSettingsTargetSupplierId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [graphicDesignSession, setGraphicDesignSession] = useState<{
    id: string;
    draftKey: string;
    initialBrief?: GraphicDesignBrief;
    initialModelKey?: string;
  } | null>(null);
  const preparingGraphicDesign = useRef(false);
  const preparingImageEdit = useRef(false);
  const preparingPromptReuse = useRef(false);
  const [runHistoryOpen, setRunHistoryOpen] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<AssetView | null>(null);
  const [maskSession, setMaskSession] = useState<{
    asset: AssetView; canvasId: string; editNodeId?: string; initialMaskAssetId?: string;
  } | null>(null);
  const maskSessionEpoch = useRef(0);
  const [projectFilesOpen, setProjectFilesOpen] = useState(false);
  const projectFilesEpoch = useRef(0);
  const projectFilesImport = useRef<AbortController | null>(null);
  const openProjectFiles = useCallback(() => {
    projectFilesEpoch.current += 1;
    setProjectFilesOpen(true);
  }, []);
  const closeProjectFiles = useCallback(() => {
    projectFilesEpoch.current += 1;
    projectFilesImport.current?.abort();
    setProjectFilesOpen(false);
  }, []);
  const previewRequest = useRef<AbortController | null>(null);
  const cancelPendingPreview = useCallback(() => {
    previewRequest.current?.abort();
    previewRequest.current = null;
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelPendingPreview();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cancelPendingPreview();
    };
  }, [projectId, cancelPendingPreview]);
  const [previewReturnsToHistory, setPreviewReturnsToHistory] = useState(false);
  const [previewSequence, setPreviewSequence] = useState<readonly AssetView[]>([]);

  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);
  const [mobileProjectsOpen, setMobileProjectsOpen] = useState(false);
  const closeSidePanel = useCallback(() => {
    document.querySelector<HTMLButtonElement>('.editor-rail [aria-pressed="true"]')?.focus({ preventScroll: true });
    setMobileLibraryOpen(false);
    setMobileProjectsOpen(false);
  }, []);

  const requestParameter = useCallback((id: string, trigger: HTMLElement | null) => {
    blurParameterInput();
    setParameterDockCollapsed(false);
    if (trigger) parameterTriggers.current.set(id, new WeakRef(trigger));
    setOpenParameterIds(current => current.includes(id) ? current : [...current, id]);
    setActiveParameterId(id);
    // Selection and opening are one click; do not clear its explicit model editor on this render.
    setModelEditorSelectionId(useCanvasStore.getState().selectedId);
    setModelEditorNodeId(id);
  }, [blurParameterInput]);
  const [showMinimap, setShowMinimap] = useState(false);
  const [showConnections, setShowConnections] = useState(true);
  const [showEffects, toggleEffects] = useCanvasMotion();

  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [pendingProjectImport, setPendingProjectImport] =
    useState<PreparedProjectImport | null>(null);
  const [projectImportBusy, setProjectImportBusy] = useState(false);
  const [projectImportBackup, setProjectImportBackup] = useState(true);
  const [projectImportProgress, setProjectImportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [projectImportError, setProjectImportError] = useState<string | null>(
    null,
  );
  const [portableExportProgress, setPortableExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [connectionMenu, setConnectionMenu] =
    useState<ConnectionMenuState | null>(null);
  const [canvasMenu, setCanvasMenu] = useState<CanvasMenuState | null>(null);
  const [nodeMenu, setNodeMenu] = useState<NodeMenuState | null>(null);
  const contextMenuRef = useContextMenu(canvasMenu ?? nodeMenu ?? connectionMenu, () => {
    setCanvasMenu(null);
    setNodeMenu(null);
    setConnectionMenu(null);
  }, nodeMenu?.nodeId);
  const [dropActive, setDropActive] = useState(false);
  const [canvasMode, setCanvasMode] = useState<CanvasInteractionMode>("pan");
  const [drawingTool, setDrawingTool] = useState<DrawingTool>("freehand");
  const [brushColor, setBrushColor] = useState("#4f46e5");
  const [brushSize, setBrushSize] = useState(8);
  const drawingPreview = useRef<DrawingPreviewHandle>(null);
  const [selectedDrawingIds, setSelectedDrawingIds] = useState<Set<string>>(
    new Set(),
  );
  const [mergingDrawings, setMergingDrawings] = useState(false);
  const [connectingFrom, setConnectingFrom] = useState<{
    nodeId: string;
    handleId: string;
    kind: PortKind;
    sources?: BatchConnectionSource[];
  } | null>(null);
  const connectionStartRef = useRef<{
    nodeId: string;
    handleId: string;
    handleType: "source" | "target";
    edgeIds: Set<string>;
  } | null>(null);
  const [modelLoadError, setModelLoadError] = useState<{
    connectionId: string;
    message: string;
  } | null>(null);
  const reactFlowRef = useRef<ReactFlowInstance<CanvasNode, CanvasEdge> | null>(
    null,
  );
  const layoutAnimationRef = useRef<LayoutAnimation | null>(null);
  const tidyCanvasLayoutRef = useRef<(() => void) | null>(null);
  const [layoutAnimating, setLayoutAnimating] = useState(false);
  const [arrangementOrder, setArrangementOrder] = useState<CanvasArrangementOrder>(readCanvasArrangementOrder);
  const arrangementOrderRef = useRef(arrangementOrder);
  useEffect(() => { arrangementOrderRef.current = arrangementOrder; }, [arrangementOrder]);
  const updateNodeInternals = useUpdateNodeInternals();
  const portLayoutSignatureRef = useRef<ReadonlyMap<string, string>>(new Map());
  const [getPortLayoutSignature] = useState(createNodePortLayoutCache);
  const [presentNodes] = useState(createNodePresentationCache);
  const canvasWrapRef = useRef<HTMLElement | null>(null);
  const recentNativeDropsRef = useRef(new Map<string, number>());
  const pendingNativeDropsRef = useRef(new Map<string, PendingNativeDrop[]>());
  const bridgeHandledNativeDropsRef = useRef(new Map<string, number>());
  const pendingPreviewUrlsRef = useRef(new Map<string, string>());
  const importBatchesRef = useRef(new Map<string, CanvasImportBatch>());
  const bridgeImportBatchRef = useRef<CanvasImportBatch | null>(null);
  useEffect(() => {
    importBatchesRef.current.clear();
    bridgeImportBatchRef.current = null;
  }, [canvasId]);
  const nativeUploadInProgressRef = useRef(new Set<string>());
  const activeBridgeDropsRef = useRef(new Set<string>());
  const materialDropPollRef = useRef<(() => Promise<void>) | null>(null);
  const materialDropConsumerIdRef = useRef(crypto.randomUUID());
  const [viewportHydration] = useState(createCanvasViewportHydration);
  const toastTimers = useRef(new Map<number, number>());
  const toastSeq = useRef(0);
  const historyUndoToastId = useRef<number | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [geometryCheckpoints] = useState(() => new CanvasCheckpointBuffer<CanvasGeometryCheckpoint>());
  const pendingSave = useRef<CanvasSaveRequest | null>(null);
  const conflictedSave = useRef<CanvasSaveRequest | null>(null);
  const canvasRevision = useRef<number | null>(null);
  const saveConflictRef = useRef<CanvasSaveConflictState | null>(null);
  const latestSaveAttempt = useRef(0);
  const eventSources = useRef<Map<string, EventSource>>(new Map());
  const latestRunSnapshots = useRef(new Map<string, RunSnapshot>());
  const activeRunKeys = useRef(new Set<string>());
  const pendingSubmissionKeys = useRef(new Set<string>());
  const submittingRequestIds = useRef(new Set<string>());
  const activeRunSources = useRef(new Map<string, Set<string>>());
  const runSubmissionKeys = useRef(new Map<string, string>());

  const drawingInteractionRef = useRef<{
    pointerId: number;
    mode: "draw" | "select-drawing" | "move-drawing";
    start: CanvasDrawingPoint;
    additive: boolean;
    tool?: DrawingTool;
    selectionEnd?: CanvasDrawingPoint;
    movingIds?: Set<string>;
    offset?: CanvasDrawingPoint;
  } | null>(null);
  const activeStrokeRef = useRef<CanvasDrawingStroke | null>(null);
  const linkedAssetDurationsRef = useRef<Record<string, number>>({});
  const durationLoadPromises = useRef(
    new Map<string, Promise<number | undefined>>(),
  );
  const importInput = useRef<HTMLInputElement | null>(null);
  const graphRef = useRef<{ nodes: CanvasNode[]; edges: CanvasEdge[] }>({
    nodes: [],
    edges: [],
  });
  const groupSelectedNodesRef = useRef<(() => void) | null>(null);
  const ungroupSelectedNodesRef = useRef<(() => void) | null>(null);
  const historyRef = useRef(emptyHistory());
  const editSession = useRef<EditSession | null>(null);
  const editEpoch = useRef(0);
  const editSequence = useRef(0);
  const parameterFocusRef = useRef<ParameterFocus | null>(null);
  const suppressedDrag = useRef(false);
  const deletedHistoryAssets = useRef(new Set<string>());
  const [historyAvailability, setHistoryAvailability] = useState({ undo: false, redo: false });
  const saveQueue = useRef<LatestTaskQueue<CanvasSaveRequest, CanvasResponse | undefined> | null>(null);
  const instanceActive = useRef(true);
  const drawingWheelFlushRef = useRef<((savingContent?: boolean) => void) | null>(null);
  const saveSuspended = useRef(false);

  const draftVersion = useRef(0);
  const activeProjectIdRef = useRef(projectId);
  const canvasProjectIsReady = useCallback(() => (
    instanceActive.current && !saveSuspended.current &&
    editableCanvasProjectRef.current === projectId && activeProjectIdRef.current === projectId
  ), [projectId]);
  const canEditCanvas = useCallback(() => (
    canvasProjectIsReady() && !leavingRef.current
  ), [canvasProjectIsReady]);
  useEffect(() => {
    instanceActive.current = true;
    return () => {
      layoutAnimationRef.current?.finish();
      drawingWheelFlushRef.current?.();
      // Prompt editors buffer keystrokes briefly. Flush while their callbacks
      // still belong to this canvas, before allowing another instance to load.
      flushPendingEditorEdits();
      finishEditRef.current();
      instanceActive.current = false;
    };
  }, []);
  const rememberDraft = useCallback((request: CanvasSaveRequest): CanvasSaveRequest => {
    if (canvasRevision.current === null) return request;
    const version = request.draftVersion ?? Math.max(Date.now(), draftVersion.current + 1);
    draftVersion.current = version;
    const next = {
      ...request,
      draftVersion: version,
      // Every full snapshot supersedes its captured configuration journal,
      // even when it is an undo/redo or a retry after an earlier save failed.
      pendingNodeConfigurations: synchronizePendingNodeConfigurations(
        request.canvasId,
        request.graph.nodes,
        undefined,
        canvasRevision.current,
      ),
    };
    void writeCanvasDraft({
      canvasId: request.canvasId,
      title: request.title,
      graph: request.graph,
      baseRevision: canvasRevision.current,
      version,
      recoveryConflict: Boolean(saveConflictRef.current),
    }).catch(() => setDraftStorageError(true));
    return next;
  }, []);
  const persistQueuedCanvasSave = useCallback(
    async (request: CanvasSaveRequest) => {
      if (saveSuspended.current) return;
      const existingConflict = saveConflictRef.current;
      if (existingConflict) {
        conflictedSave.current = request;
        throw new CanvasSaveConflictError(
          existingConflict.currentRevision,
          existingConflict.message,
        );
      }

      const expectedRevision = canvasRevision.current;
      if (expectedRevision === null)
        throw new Error("画布尚未完成初始化，无法保存");

      try {
        const saved = await persistCanvasSaveRequest({
          ...request,
          expectedRevision,
        });
        if (request.canvasId === activeProjectIdRef.current) {
          // Edits created while IDB acknowledgement is in progress must use
          // the revision the server has already committed.
          canvasRevision.current = saved.revision;
        }
        if (request.draftVersion !== undefined) {
          await acknowledgeCanvasDraft(request.canvasId, request.draftVersion, saved.revision)
            .catch(() => setDraftStorageError(true));
        }
        acknowledgeNodeConfigurations(request.pendingNodeConfigurations, request.canvasId, expectedRevision, saved.revision);
        return saved;
      } catch (error) {
        if (error instanceof CanvasSaveRejectedError && error.code === "CANVAS_ASSET_ROLLBACK_CLEANED" && request.draftVersion !== undefined) {
          await discardRejectedCanvasDraft(request.canvasId, request.draftVersion).catch(() => setDraftStorageError(true));
        }
        if (error instanceof CanvasSaveConflictError) {
          const conflict: CanvasSaveConflictState = {
            expectedRevision,
            currentRevision: error.currentRevision,
            message: error.message,
          };
          saveConflictRef.current = conflict;
          conflictedSave.current = request;
          pendingSave.current = null;
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = null;
          setSaveConflict(conflict);
          // Open the modal only for the first conflict. Once the user closes
          // it, background reconciliation must not keep interrupting them;
          // the save-status button remains available for manual reopening.
          if (!existingConflict) setSaveConflictOpen(true);
          setSaveState("conflict");
        }
        throw error;
      }
    },
    [],
  );

  useEffect(() => {
    saveQueue.current = new LatestTaskQueue(persistQueuedCanvasSave);
  }, [persistQueuedCanvasSave]);

  useEffect(() => {
    graphRef.current = { nodes, edges };
  }, [nodes, edges]);

  useEffect(() => {
    const canvas = canvasWrapRef.current;
    if (!canvas) return;
    // A sidebar can make the canvas narrow even on a wide desktop window.
    // Use its measured width without introducing CSS containment, which would
    // change the coordinate system of the fixed context menus inside it.
    const toolbar = canvas.querySelector<HTMLElement>(".canvas-toolbar");
    const controls = canvas.querySelector<HTMLElement>(".react-flow__controls");
    const updateTools = () => {
      const canvasBounds = canvas.getBoundingClientRect();
      const controlRight = controls ? controls.getBoundingClientRect().right - canvasBounds.left : 236;
      const toolbarWidth = toolbar ? Math.max(toolbar.offsetWidth, toolbar.scrollWidth) : 0;
      // The dock occupies a real grid column; this is the actual canvas width.
      const centeredSpace = canvas.clientWidth;
      canvas.toggleAttribute("data-compact-tools", centeredSpace < toolbarWidth + 2 * (controlRight + 8));
    };
    updateTools();
    const observer = new ResizeObserver(updateTools);
    observer.observe(canvas);
    if (toolbar) observer.observe(toolbar);
    if (controls) observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      for (const previewUrl of pendingPreviewUrlsRef.current.values())
        URL.revokeObjectURL(previewUrl);
      pendingPreviewUrlsRef.current.clear();
    },
    [],
  );

  // A new React Flow instance can initialize while the shared store still
  // contains the preceding graph or its reset viewport. Only apply the target
  // staged from this project's fetched snapshot, never a render's placeholder.
  const applyInitialViewport = useCallback((instance: ReactFlowInstance<CanvasNode, CanvasEdge>) => {
    const owner = activeProjectIdRef.current;
    if (!instanceActive.current || editableCanvasProjectRef.current !== owner) return;
    void viewportHydration.apply(owner, target => instance.setViewport(target, { duration: 0 }));
  }, [viewportHydration]);
  const onFlowInit = useCallback((instance: ReactFlowInstance<CanvasNode, CanvasEdge>) => {
    reactFlowRef.current = instance;
    applyInitialViewport(instance);
  }, [applyInitialViewport]);
  const onCanvasPaneClick = useCallback(() => {
    useCanvasStore.setState((state) => {
      const hasSelectedNodes = state.nodes.some(node => node.selected);
      if (!hasSelectedNodes && state.selectedId === null) return {};
      return { selectedId: null, nodes: state.nodes.map(node => node.selected ? { ...node, selected: false } : node) };
    });
    setConnectionMenu(null);
    setCanvasMenu(null);
    setNodeMenu(null);
  }, []);
  useEffect(() => {
    if (!canvasId || initialization.status !== "ready" || !reactFlowRef.current) return;
    applyInitialViewport(reactFlowRef.current);
  }, [applyInitialViewport, canvasId, initialization.status, nodes.length]);

  const selectedNode = useMemo(() => selectedId
    ? (contentNodes.find((node) => node.id === selectedId) ?? null)
    : null, [contentNodes, selectedId]);
  const statuses = useMemo(() => {
    const current = new Map(nodeRunStatuses);
    // Finishing one run must not hide another active run on the same source.
    for (const node of nodeDefinitions) {
      if (node.data.generatedResult === true && node.data.generatedFromNodeId &&
          isPendingGeneratedResultStatus(node.data.generatedStatus)) {
        current.set(node.data.generatedFromNodeId, reflectedPendingSourceStatus(current.get(node.data.generatedFromNodeId), node.data.generatedStatus));
      }
    }
    return current;
  }, [nodeRunStatuses, nodeDefinitions]);

  const dismissToast = useCallback((id?: number) => {
    if (id === undefined || historyUndoToastId.current === id) historyUndoToastId.current = null;
    for (const [key, timer] of toastTimers.current) if (id === undefined || key === id) {
      window.clearTimeout(timer);
      toastTimers.current.delete(key);
    }
    toastMessages.current = id === undefined ? [] : toastMessages.current.filter(toast => toast.id !== id);
    setToasts(toastMessages.current);
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = "info", action?: ToastMessage["action"]) => {
    const toast = { message, tone, action, id: ++toastSeq.current };
    const next = [...toastMessages.current, toast].slice(-2);
    for (const previous of toastMessages.current) if (!next.includes(previous)) {
      if (historyUndoToastId.current === previous.id) historyUndoToastId.current = null;
      window.clearTimeout(toastTimers.current.get(previous.id));
      toastTimers.current.delete(previous.id);
    }
    toastMessages.current = next;
    setToasts(next);
    toastTimers.current.set(toast.id, window.setTimeout(() => dismissToast(toast.id), 4000));
    return toast.id;
  }, [dismissToast]);

  const invalidateHistoryUndoToast = useCallback(() => {
    if (historyUndoToastId.current !== null) dismissToast(historyUndoToastId.current);
  }, [dismissToast]);

  useEffect(
    () => () => {
      for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
    },
    [],
  );

  const recordLinkedAssetDuration = useCallback(
    (assetId: string, seconds: number) => {
      if (!Number.isFinite(seconds) || seconds <= 0) return;
      const normalized = Number(seconds.toFixed(2));
      if (linkedAssetDurationsRef.current[assetId] === normalized) return;
      linkedAssetDurationsRef.current = {
        ...linkedAssetDurationsRef.current,
        [assetId]: normalized,
      };
      setLinkedAssetDurations(linkedAssetDurationsRef.current);
      setDurationReadFailures((current) => {
        if (!current[assetId]) return current;
        const next = { ...current };
        delete next[assetId];
        return next;
      });
    },
    [],
  );

  const loadLinkedAssetDuration = useCallback(
    (asset: AssetView): Promise<number | undefined> => {
      const cached = linkedAssetDurationsRef.current[asset.id];
      if (cached !== undefined) return Promise.resolve(cached);
      const pending = durationLoadPromises.current.get(asset.id);
      if (pending) return pending;
      if (asset.kind !== "video" && asset.kind !== "audio")
        return Promise.resolve(undefined);

      const promise = new Promise<number | undefined>((resolve) => {
        const media = document.createElement(asset.kind) as HTMLMediaElement;
        let settled = false;
        const finish = (seconds?: number) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          media.removeAttribute("src");
          media.load();
          if (seconds !== undefined)
            recordLinkedAssetDuration(asset.id, seconds);
          else
            setDurationReadFailures((current) => ({
              ...current,
              [asset.id]: true,
            }));
          resolve(seconds);
        };
        const timeout = window.setTimeout(() => finish(), 10_000);
        media.preload = "metadata";
        media.onloadedmetadata = () => {
          const seconds = media.duration;
          finish(Number.isFinite(seconds) && seconds > 0 ? seconds : undefined);
        };
        media.onerror = () => finish();
        media.src = `/api/assets/${encodeURIComponent(asset.id)}/content`;
        media.load();
      }).finally(() => durationLoadPromises.current.delete(asset.id));
      durationLoadPromises.current.set(asset.id, promise);
      return promise;
    },
    [recordLinkedAssetDuration],
  );

  const refreshAssets = useCallback(async (ids?: readonly string[]) => {
    const owner = activeProjectIdRef.current;
    try {
      const refreshed = await fetchAssetsByIds(ids ?? collectReferencedAssetIds(graphRef.current));
      if (instanceActive.current && activeProjectIdRef.current === owner) receiveAssets(refreshed);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "素材库读取失败",
        "error",
      );
    }
  }, [showToast, receiveAssets]);

  const loadMoreAssets = useCallback(async () => {
    if (loadingAssetPage || !assetNextCursor) return;
    const owner = activeProjectIdRef.current;
    setLoadingAssetPage(true);
    try {
      const page = await fetchAssetPage({ limit: 80, cursor: assetNextCursor });
      if (!instanceActive.current || owner !== activeProjectIdRef.current) return;
      receiveAssets(page.items); setAssetNextCursor(page.nextCursor); setAssetTotal(page.total);
    } catch { if (owner === activeProjectIdRef.current) showToast("素材读取失败，请重试", "error"); }
    finally { if (owner === activeProjectIdRef.current) setLoadingAssetPage(false); }
  }, [assetNextCursor, loadingAssetPage, receiveAssets, showToast]);

  const openAssetPreview = useCallback(async (assetId: string) => {
    cancelPendingPreview();
    setPreviewReturnsToHistory(false);
    const cached = assets.find((asset) => asset.id === assetId);
    if (cached) {
      setPreviewAsset(cached);
      return;
    }
    // A result can render before the background asset-list refresh finishes.
    // Resolve this asset directly instead of silently dropping the double-click.
    const controller = new AbortController();
    const targetProjectId = activeProjectIdRef.current;
    previewRequest.current = controller;
    showToast("正在读取原图…");
    try {
      const asset = await fetchAsset(assetId, controller.signal);
      if (controller.signal.aborted || previewRequest.current !== controller ||
        !instanceActive.current || activeProjectIdRef.current !== targetProjectId) return;
      setAssets((current) => mergeDesignReviewAssets(current, [
        ...current.filter((item) => item.id !== asset.id), asset,
      ]));
      setPreviewAsset(asset);
    } catch (error) {
      if (!controller.signal.aborted && previewRequest.current === controller &&
        instanceActive.current && activeProjectIdRef.current === targetProjectId)
        showToast(error instanceof Error && error.name === "Error"
          ? error.message : "素材读取失败，请再次双击重试", "error");
    } finally {
      if (previewRequest.current === controller) previewRequest.current = null;
    }
  }, [assets, cancelPendingPreview, showToast]);

  const projectTitle = projects.find((project) => project.id === projectId)?.title;

  useEffect(() => {
    const streams = eventSources.current;
    let active = true;
    let initializationSettled = false;
    let releaseDraftLease: (() => void) | undefined;
    const releaseLeaseAfterSaves = () => {
      // Other cleanup/pagehide handlers enqueue their final save synchronously.
      queueMicrotask(() => { void waitForCanvasSaves(projectId).finally(() => {
        releaseDraftLease?.();
        releaseDraftLease = undefined;
      }); });
    };
    window.addEventListener("pagehide", releaseLeaseAfterSaves);
    editableCanvasProjectRef.current = null;
    connectionsSettledRef.current = false;
    // Switching projects keeps the page shell mounted, so clear only the
    // canvas-scoped state before the next snapshot arrives.
    /* eslint-disable react-hooks/set-state-in-effect */
    activeProjectIdRef.current = projectId;
    setGraphicDesignSession(null);
    maskSessionEpoch.current += 1;
    setMaskSession(null);
    projectFilesEpoch.current += 1;
    projectFilesImport.current?.abort();
    setProjectFilesOpen(false);
    latestSaveAttempt.current += 1;
    setInitialization({ status: "loading" });
    setConnectionsSettled(false);
    setCanvasId(projectId);
    setAssets([]);
    setAssetNextCursor(null);
    setAssetTotal(0);
    setLoadingAssetPage(false);
    setNodes([]);
    setEdges([]);
    setDrawings([]);
    setSelectedId(null);
    setCanvasMenu(null);
    setNodeMenu(null);
    setConnectionMenu(null);
    setDropActive(false);
    setViewport({ x: 0, y: 0, zoom: 0.85 });
    graphRef.current = { nodes: [], edges: [] };
    viewportHydration.reset();
    setNodeRunStatuses(new Map());
    setNodeRunPresentation(new Map());
    setRunReadings(new Map());
    latestNodeRunAt.current.clear();
    latestRunSnapshots.current.clear();
    editEpoch.current += 1;
    editSession.current = null;
    parameterFocusRef.current = null;
    suppressedDrag.current = false;
    deletedHistoryAssets.current.clear();
    historyRef.current = emptyHistory();
    setHistoryAvailability({ undo: false, redo: false });
    setBusy(false);
    setSaveState("saved");
    canvasRevision.current = null;
    saveConflictRef.current = null;
    conflictedSave.current = null;
    setSaveConflict(null);
    setSaveConflictOpen(false);
    if (projectTitle) setTitle(projectTitle);
    activeRunKeys.current.clear();
    pendingSubmissionKeys.current.clear();
    activeRunSources.current.clear();
    runSubmissionKeys.current.clear();
    /* eslint-enable react-hooks/set-state-in-effect */
    const failInitialization = (error: unknown) => {
      if (!active || initializationSettled) return;
      initializationSettled = true;
      window.clearTimeout(initializationTimeout);
      editableCanvasProjectRef.current = null;
      const message =
        error instanceof Error && error.message
          ? error.message
          : "无法读取画布";
      setInitialization({ status: "error", message });
      showToast(message, "error");
    };
    const initializationTimeout = window.setTimeout(
      () => failInitialization(new Error("画布加载超时，请重新加载页面")),
      CANVAS_INITIALIZATION_TIMEOUT_MS,
    );

    void (async () => {
      try {
        // Loading optional catalogs must not hold the canvas behind a permanent
        // loading screen when one provider or the asset store is unavailable.
        const assetsPromise = fetchAssetPage({ limit: 80 });
        const connectionsPromise = fetchConnections();
        // Attach rejection handlers before waiting for the critical canvas
        // request so an unavailable optional endpoint cannot become an
        // unhandled rejection while the canvas is loading.
        void assetsPromise.catch(() => undefined);
        void connectionsPromise.catch(() => undefined);
        // A previous instance of this canvas may still be finishing its
        // pagehide save. Read both server and draft only after that settles.
        await waitForCanvasSaves(projectId);
        if (!active || initializationSettled) return;
        releaseDraftLease = await acquireCanvasDraftLease(projectId).catch(() => () => undefined);
        if (!active || initializationSettled) { releaseDraftLease(); return; }
        const canvasResult = await Promise.allSettled([fetchCanvas(projectId)]);
        if (!active || initializationSettled) return;

        const canvasOutcome = canvasResult[0];
        if (canvasOutcome?.status === "rejected") {
          throw canvasOutcome.reason instanceof Error
            ? canvasOutcome.reason
            : new Error("无法读取画布");
        }

        const canvas = canvasOutcome?.value;
        if (!canvas) {
          throw new Error("无法读取画布");
        }
        const serverNodesById = new Map(canvas.graph.nodes.map(node => [node.id, node]));
        const journalBeforeRecovery = readPendingNodeConfigurations().filter(entry => entry.canvasId === canvas.id);
        const discovered = await recoverCanvasDraft(canvas.id,
          [...new Set(journalBeforeRecovery.sort((a, b) => b.savedAt - a.savedAt).map(entry => entry.sessionId ?? ""))],
          owner => adoptPendingNodeConfigurations(canvas.id, owner),
          canvas,
          [...new Set(journalBeforeRecovery.filter(entry => !nodeConfigurationMatches(serverNodesById.get(entry.nodeId), entry)).map(entry => entry.sessionId ?? ""))],
        ).catch(() => {
          if (active) setDraftStorageError(true);
          throw new Error("无法读取浏览器中的画布草稿。为保护未保存内容，已暂停加载，请重新加载后重试。");
        });
        const localDraft = discovered.draft;
        if (!active || initializationSettled) return;
        const recovery = canvasDraftRecovery(localDraft, canvas);
        const recoveredDraft = recovery === "recover" || recovery === "conflict" ? localDraft : undefined;
        if (localDraft) draftVersion.current = localDraft.version;
        if (recovery === "already-saved") void discardCanvasDraft(canvas.id).catch(() => undefined);

        // Provider connections are optional during the first paint. The
        // migration only affects legacy model IDs and can run when the catalog
        // arrives without preventing the saved graph from becoming interactive.
        const providerConnections: ProviderConnectionView[] = [];
        canvasRevision.current = canvas.revision;
        saveConflictRef.current = null;
        conflictedSave.current = null;
        setSaveConflict(null);
        setSaveConflictOpen(false);
        setCanvasId(canvas.id);
        setTitle(recoveredDraft?.title ?? canvas.title);
        setAssets([]);
        setConnections([]);
        const graph = recoveredDraft?.graph ?? canvas.graph;
        const typedNodes = restoreSubmissions(canvas.id, graph.nodes).map((node) => ({
          ...node,
          type: "workflow" as const,
        }));
        const migratedNodes = migrateSavedWeAiAdobeNodes(
          typedNodes,
          providerConnections,
        );
        const ownedNodeConfigurations =
          readPendingNodeConfigurations().filter(
            (entry) => entry.canvasId === canvas.id && entry.sessionId === canvasDraftSessionId(),
          );
        const alreadyPersistedConfigurations = ownedNodeConfigurations.filter(entry => nodeConfigurationMatches(serverNodesById.get(entry.nodeId), entry));
        clearPersistedNodeConfigurations(alreadyPersistedConfigurations);
        const persistedTokens = new Set(alreadyPersistedConfigurations.map(entry => entry.token));
        const pendingNodeConfigurations = ownedNodeConfigurations.filter(entry => !persistedTokens.has(entry.token));
        // A complete draft includes earlier configuration edits and undo/redo.
        // Only a newer synchronous journal can supersede that full snapshot.
        const configurationsToRecover = recoveredDraft
          ? pendingNodeConfigurations.filter(entry => entry.savedAt > recoveredDraft.version)
          : pendingNodeConfigurations;
        const configurationRevision = recoveredDraft?.baseRevision ?? canvas.revision;
        const configurationConflict = nodeConfigurationRecoveryConflicts(configurationsToRecover, configurationRevision);
        const recoveryConflict = recovery === "conflict" || discovered.conflict || configurationConflict;
        const journaledNodes = applyPendingNodeConfigurations(
          migratedNodes,
          canvas.id,
          configurationsToRecover,
          configurationRevision,
          configurationConflict,
        );
        const graphNodes = ensureGeneratedResultInputs(
          ensureGenerationNodeInputs(journaledNodes),
        );
        const syncedGraphEdges = syncGeneratedResultEdges(
          graphNodes,
          graph.edges,
        );
        const graphEdges = filterEdgesToKnownPorts(
          graphNodes,
          keepLatestEdgePerNodePair(syncedGraphEdges),
        );
        const graphDrawings = graph.drawings ?? [];
        const graphViewport = graph.viewport ?? { x: 0, y: 0, zoom: 0.85 };
        const graphWasReconciled =
          graphNodes !== typedNodes ||
          journaledNodes !== migratedNodes ||
          graphEdges !== graph.edges;
        viewportHydration.stage(canvas.id, graphViewport);
        setNodes(graphNodes);
        setEdges(graphEdges);
        setDrawings(graphDrawings);
        setViewport(graphViewport);
        initializationSettled = true;
        window.clearTimeout(initializationTimeout);
        editableCanvasProjectRef.current = canvas.id;
        setInitialization({ status: "ready" });
        if (recoveryConflict) {
          const conflict = {
            expectedRevision: configurationRevision,
            currentRevision: canvas.revision,
            message: "已找回本地编辑，但存在其他版本或无法确认保存版本，请先导出副本并处理保存冲突",
          };
          canvasRevision.current = configurationRevision;
          saveConflictRef.current = conflict;
          setSaveConflict(conflict);
          setSaveConflictOpen(true);
          setSaveState("conflict");
        } else if (recovery === "recover") {
          showToast("已恢复上次未完成保存的画布草稿", "success");
        } else if (discovered.otherSessionActive) {
          showToast("另一个窗口正在编辑此画布，其未保存草稿已保留，未在本窗口接管");
        } else if (discovered.recoveryUnavailable && journalBeforeRecovery.length > 0) {
          showToast("浏览器未允许安全检查其他会话，本地恢复记录已保留，请在原窗口继续处理", "error");
        }

        void assetsPromise
          .then((page) => {
            if (active) { receiveAssets(page.items); setAssetNextCursor(page.nextCursor); setAssetTotal(page.total); }
          })
          .catch((error: unknown) => {
            if (active)
              showToast(
                `${error instanceof Error ? error.message : "素材库读取失败"}，画布仍可继续编辑`,
                "error",
              );
          });
        void fetchAssetsByIds(collectReferencedAssetIds({ nodes: graphNodes, edges: graphEdges })).then(items => {
          if (active) receiveAssets(items);
        }).catch(() => { if (active) showToast("画布引用素材读取失败，可重开画布重试", "error"); });
        void connectionsPromise
          .then((loadedConnections) => {
            if (!active) return;
            connectionsSettledRef.current = true;
            setConnectionsSettled(true);
            setConnections(loadedConnections);
            setNodes((current) => {
              const migrated = migrateSavedWeAiAdobeNodes(
                current,
                loadedConnections,
              );
              const next =
                migrated === current
                  ? current
                  : ensureGeneratedResultInputs(
                      ensureGenerationNodeInputs(migrated),
                    );
              if (next !== current) {
                const state = useCanvasStore.getState();
                const nextEdges = filterEdgesToKnownPorts(next, state.edges);
                if (nextEdges.length !== state.edges.length)
                  useCanvasStore.setState({ edges: nextEdges });
              }
              return next;
            });
          })
          .catch((error: unknown) => {
            if (active) {
              connectionsSettledRef.current = true;
              setConnectionsSettled(true);
              showToast(
                `${error instanceof Error ? error.message : "API 连接读取失败"}，画布仍可继续编辑`,
                "error",
              );
            }
          });

        if (!recoveryConflict && (recoveredDraft || graphWasReconciled)) {
          const initialSaveAttempt = (latestSaveAttempt.current += 1);
          pendingSave.current = rememberDraft({
            canvasId: canvas.id,
            title: recoveredDraft?.title ?? canvas.title,
            graph: serializableGraph(
              graphNodes,
              graphEdges,
              graphViewport,
              graphDrawings,
            ),
            pendingNodeConfigurations,
          });
          setSaveState("pending");
          saveTimer.current = setTimeout(() => {
            saveTimer.current = null;
            if (!active) return;
            const request = pendingSave.current;
            pendingSave.current = null;
            if (!request) return;
            setSaveState("saving");
            void trackCanvasSave(request.canvasId, saveQueue.current!.enqueue(request))
              .then(() => {
                if (active && initialSaveAttempt === latestSaveAttempt.current)
                  setSaveState((current) =>
                    current === "saving" ? "saved" : current,
                  );
              })
              .catch((error: unknown) => {
                if (!active || initialSaveAttempt !== latestSaveAttempt.current)
                  return;
                setSaveState(
                  error instanceof CanvasSaveConflictError
                    ? "conflict"
                    : "error",
                );
                showToast(
                  error instanceof Error ? error.message : "画布保存失败",
                  "error",
                );
              });
          }, 200);
        }
      } catch (error) {
        failInitialization(error);
      } finally {
        // Every path through initialization must clear the deadline. If a
        // future refactor returns without settling, fail closed instead of
        // leaving the page's loading state forever.
        window.clearTimeout(initializationTimeout);
        if (active && !initializationSettled)
          failInitialization(new Error("画布初始化未完成，请重新加载页面"));
      }
    })();
    return () => {
      active = false;
      window.removeEventListener("pagehide", releaseLeaseAfterSaves);
      releaseLeaseAfterSaves();
      viewportHydration.reset();
      editableCanvasProjectRef.current = null;
      window.clearTimeout(initializationTimeout);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
      // The pagehide/unmount flush owns pendingSave. Clearing it here would
      // lose edits made within the autosave debounce before navigation.
      for (const stream of streams.values()) stream.close();
      streams.clear();
      setBusy(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, showToast, viewportHydration]);

  const saveRequest = useCallback(
    async (request: CanvasSaveRequest, reportError = true) => {
      if (saveSuspended.current) return;
      const durableRequest = request.draftVersion === undefined ? rememberDraft(request) : request;
      const attempt = (latestSaveAttempt.current += 1);
      setSaveState("saving");
      try {
        const saved = await trackCanvasSave(request.canvasId, saveQueue.current!.enqueue(durableRequest));
        try { if (saved) acknowledgeSubmissions(saved.id, saved.graph.nodes); } catch { /* Keep the journal if local storage is unavailable. */ }
        // Only the newest request may publish completion. An older in-flight
        // save can finish after a manual flush has already queued newer data.
        if (attempt === latestSaveAttempt.current)
          setSaveState((current) => (current === "saving" ? "saved" : current));
        return saved;
      } catch (error) {
        if (attempt === latestSaveAttempt.current) {
          const conflict = error instanceof CanvasSaveConflictError;
          setSaveState(conflict ? "conflict" : "error");
          if (reportError)
            showToast(
              conflict
                ? "检测到其他窗口更新，自动保存已暂停"
                : error instanceof Error
                  ? error.message
                  : "画布保存失败",
              "error",
            );
        }
        throw error;
      }
    },
    [showToast, rememberDraft],
  );

  const viewSequence = useRef(0);
  const saveViewport = useCallback((viewport: CanvasViewport) => {
    if (!canvasProjectIsReady() || saveConflictRef.current) return;
    const sequence = viewSequence.current = captureViewportTime();
    const pending = pendingSave.current;
    if (pending?.canvasId === projectId) {
      // Fold the position into the existing edit without delaying its timer,
      // copying its nodes or writing a second content draft.
      pendingSave.current = { ...pending, graph: { ...pending.graph, viewport } };
      return;
    }
    void afterCurrentCanvasSaves(projectId, async () => {
      // Earlier content saves own the next revision. Wait for their receipt
      // before issuing a lightweight, revision-guarded position patch.
      if (sequence !== viewSequence.current || activeProjectIdRef.current !== projectId ||
          saveConflictRef.current || saveSuspended.current || canvasRevision.current === null) return;
      await persistCanvasViewport(projectId, viewport, canvasRevision.current, sequence);
    }).catch(() => {
      if (sequence === viewSequence.current && canvasProjectIsReady())
        showToast("未能保存画布视图位置，请按 Ctrl+S 再试", "error");
    });
  }, [canvasProjectIsReady, projectId, showToast]);

  const saveGraph = useCallback(
    async (
      id: string,
      nextNodes: CanvasNode[],
      nextEdges: CanvasEdge[],
      nextViewport = useCanvasStore.getState().viewport,
      nextDrawings = useCanvasStore.getState().drawings,
      pendingNodeConfigurations?: PendingNodeConfiguration[],
    ) => {
      if (!instanceActive.current || saveSuspended.current) return;
      geometryCheckpoints.take();
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      pendingSave.current = null;
      const request: CanvasSaveRequest = {
        canvasId: id,
        graph: serializableGraph(
          nextNodes,
          nextEdges,
          nextViewport,
          nextDrawings,
        ),
        title: useCanvasStore.getState().title,
        pendingNodeConfigurations,
      };
      const durableRequest = rememberDraft(request);
      const conflict = saveConflictRef.current;
      if (conflict) {
        conflictedSave.current = durableRequest;
        latestSaveAttempt.current += 1;
        setSaveState("conflict");
        throw new CanvasSaveConflictError(
          conflict.currentRevision,
          conflict.message,
        );
      }
      await saveRequest(durableRequest);
    },
    [saveRequest, rememberDraft, geometryCheckpoints],
  );

  const scheduleSave = useCallback(
    (
      nextNodes: CanvasNode[],
      nextEdges: CanvasEdge[],
      nextViewport = useCanvasStore.getState().viewport,
      nextDrawings = useCanvasStore.getState().drawings,
    ) => {
      if (!instanceActive.current || !canvasId || saveSuspended.current || editableCanvasProjectRef.current !== canvasId) return;
      if (layoutAnimationRef.current) return;
      geometryCheckpoints.take();
      if (saveTimer.current) clearTimeout(saveTimer.current);
      latestSaveAttempt.current += 1;
      const request: CanvasSaveRequest = {
        canvasId,
        graph: serializableGraph(
          nextNodes,
          nextEdges,
          nextViewport,
          nextDrawings,
        ),
        title: useCanvasStore.getState().title,
      };
      const durableRequest = rememberDraft(request);
      if (saveConflictRef.current) {
        pendingSave.current = null;
        conflictedSave.current = durableRequest;
        setSaveState("conflict");
        return;
      }
      pendingSave.current = durableRequest;
      setSaveState("pending");
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null;
        const request = pendingSave.current;
        pendingSave.current = null;
        if (request) void saveRequest(request).catch(() => undefined);
      }, 650);
    },
    [canvasId, saveRequest, rememberDraft, geometryCheckpoints],
  );

  /** Flushes the debounced autosave immediately (Ctrl/Cmd+S, project menu). */
  const saveNow = useCallback(async () => {
    drawingWheelFlushRef.current?.(true);
    const field = document.activeElement;
    if (field instanceof HTMLElement && field.closest(".canvas-parameter-dock")) field.blur();
    layoutAnimationRef.current?.finish();
    if (!canvasId) return;
    flushPendingEditorEdits();
    finishEditRef.current();
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    pendingSave.current = null;
    const state = useCanvasStore.getState();
    await saveGraph(
      canvasId,
      state.nodes,
      state.edges,
      state.viewport,
      state.drawings,
    );
  }, [canvasId, saveGraph]);

  const leaveCanvas = useCallback(async (destination: () => void | Promise<void>) => {
    if (leavingRef.current || initialization.status === "loading") return;
    leavingRef.current = true;
    setLeaving(true);
    try {
      if (initialization.status === "ready") await saveNow();
      await destination();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "画布尚未保存，请重试", "error");
    } finally {
      leavingRef.current = false;
      setLeaving(false);
    }
  }, [initialization.status, saveNow, showToast]);

  useEffect(() => {
    const save = async () => {
      if (initialization.status !== "ready" || saveConflictRef.current || saveSuspended.current || !instanceActive.current)
        throw new Error("画布尚未就绪或存在保存冲突，请先处理再退出");
      await saveNow();
    };
    const unregister = registerDesktopSave(save);
    const detach = appUpdates.attachCanvas({ save, notify: showToast });
    return () => { unregister(); detach(); };
  }, [initialization.status, saveNow, showToast]);

  useEffect(() => {
    const flushPendingSave = () => {
      drawingWheelFlushRef.current?.();
      layoutAnimationRef.current?.finish();
      if (instanceActive.current) flushPendingEditorEdits();
      // Unmount can run after instanceActive becomes false. Materialize the
      // buffered gesture here, without relying on scheduleSave's active guard.
      const geometry = geometryCheckpoints.take();
      if (geometry && !saveSuspended.current) {
        const request = rememberDraft({
          canvasId: geometry.canvasId,
          title: geometry.title,
          graph: serializableGraph(geometry.nodes, geometry.edges, geometry.viewport, geometry.drawings),
        });
        if (saveConflictRef.current) conflictedSave.current = request;
        else pendingSave.current = request;
      }
      if (saveConflictRef.current) {
        pendingSave.current = null;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = null;
        return;
      }
      const request = pendingSave.current;
      if (!request) return;
      pendingSave.current = null;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      // keepalive gives the request a chance to complete while the page is
      // being hidden. The same serialized queue preserves write order.
      void saveRequest({ ...request, keepalive: true }, false).catch(
        () => undefined,
      );
    };
    window.addEventListener("pagehide", flushPendingSave);
    return () => {
      window.removeEventListener("pagehide", flushPendingSave);
      flushPendingSave();
    };
  }, [saveRequest, rememberDraft, geometryCheckpoints]);

  const currentDocument = useCallback((): CanvasDocument => {
    const state = useCanvasStore.getState();
    return { schemaVersion: 1, nodes: state.nodes, edges: state.edges, viewport: state.viewport, drawings: state.drawings };
  }, []);
  const refreshHistoryAvailability = useCallback(() => {
    setHistoryAvailability({ undo: historyRef.current.past.length > 0, redo: historyRef.current.future.length > 0 });
  }, []);
  const recordEdit = useCallback((entry: FieldPatchEntry) => {
    invalidateHistoryUndoToast();
    historyRef.current = recordHistory(historyRef.current, entry, Date.now());
    refreshHistoryAvailability();
  }, [invalidateHistoryUndoToast, refreshHistoryAvailability]);
  const finishEdit = useCallback((cancel = false) => {
    const session = editSession.current;
    if (!session || session.epoch !== editEpoch.current || session.canvasId !== activeProjectIdRef.current) {
      editSession.current = null;
      return;
    }
    editSession.current = dispatchEdit(session, { ...session, type: cancel ? "cancel" : "commit" }, currentDocument(), {
      write: graph => {
        useCanvasStore.setState({ nodes: graph.nodes, edges: graph.edges });
        graphRef.current = { nodes: graph.nodes, edges: graph.edges };
      },
      persist: graph => scheduleSave(graph.nodes, graph.edges, graph.viewport, graph.drawings),
      record: recordEdit,
    });
  }, [currentDocument, recordEdit, scheduleSave]);
  useLayoutEffect(() => { finishEditRef.current = finishEdit; }, [finishEdit]);
  const beginEdit = useCallback((operation: FieldPatchEntry["operation"], nodeIds: readonly string[]) => {
    finishEdit();
    editSession.current = reduceEdit(null, { type: "begin", operation, nodeIds, canvasId: activeProjectIdRef.current,
      epoch: editEpoch.current, transactionId: `${editEpoch.current}:${++editSequence.current}` }, currentDocument()).session;
  }, [currentDocument, finishEdit]);

  useEffect(() => {
    const focus = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const next = parameterFocus(target);
      if (sameParameterFocus(parameterFocusRef.current, next) || ownsParameterPortal(parameterFocusRef.current, target)) return;
      finishEdit();
      parameterFocusRef.current = next;
      if (next) beginEdit("EditNodeConfiguration", [next.nodeId]);
    };
    const blur = () => {
      const epoch = editEpoch.current;
      queueMicrotask(() => {
        if (epoch !== editEpoch.current) return;
        const target = document.activeElement;
        if (sameParameterFocus(parameterFocusRef.current, parameterFocus(target)) || ownsParameterPortal(parameterFocusRef.current, target)) return;
        finishEdit(); parameterFocusRef.current = null;
      });
    };
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || !parameterFocusRef.current || nodeConfigChildLayerOpen(event.target instanceof Element ? event.target : null)) return;
      if (event.key === "Escape") {
        // Buffered controls also receive Escape so they can discard local text.
        // The card's existing defaultPrevented guard prevents closing it.
        event.preventDefault();
        finishEdit(true); parameterFocusRef.current = null;
      } else if (event.key === "Enter") {
        const epoch = editEpoch.current;
        queueMicrotask(() => { if (epoch === editEpoch.current) { flushPendingEditorEdits(); finishEdit(); parameterFocusRef.current = null; } });
      }
    };
    const cancel = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      const focus = parameterFocusRef.current;
      if (!focus || editSession.current?.operation !== "EditNodeConfiguration" ||
          nodeConfigOwnerElement(target)?.getAttribute("data-config-node-id") !== focus.nodeId) return;
      event.preventDefault();
      finishEdit(true); parameterFocusRef.current = null;
    };
    document.addEventListener(CANCEL_PARAMETER_EDIT, cancel);
    document.addEventListener("focusin", focus, true);
    document.addEventListener("focusout", blur, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener(CANCEL_PARAMETER_EDIT, cancel); document.removeEventListener("focusin", focus, true); document.removeEventListener("focusout", blur, true); document.removeEventListener("keydown", key, true); };
  }, [beginEdit, finishEdit]);

  const checkpoint = useCallback(
    (force = false) => {
      finishEdit();
      const followsUndoableAction = historyUndoToastId.current !== null;
      invalidateHistoryUndoToast();
      const history = historyRef.current;
      const now = Date.now();
      // Coalescing applies only to adjacent legacy edits, never across a command.
      if (!force && !followsUndoableAction && history.past.at(-1)?.kind === "legacy" && history.future.length === 0 && now - history.lastAt < 450) return;
      const state = useCanvasStore.getState();
      historyRef.current = recordHistory(history, { kind: "legacy", snapshot: serializableGraph(
        state.nodes, state.edges, state.viewport, state.drawings) }, now);
      refreshHistoryAvailability();
    }, [finishEdit, invalidateHistoryUndoToast, refreshHistoryAvailability],
  );

  const restoreSnapshot = useCallback(
    (snapshot: CanvasDocument) => {
      const restoredTransient = restoreHistoryWithTransientNodes(snapshot, useCanvasStore.getState());
      const restored = restoreRunFacts({ ...snapshot, ...restoredTransient }, currentDocument(), latestRunSnapshots.current.values(),
        connections, runProjectionRules, deletedHistoryAssets.current);
      const nextNodes = ensureGeneratedResultInputs(
        ensureGenerationNodeInputs(
          restored.nodes.map((node) => ({
            ...node,
            type: "workflow" as const,
            dragging: false,
          })),
        ),
      );
      const nextEdges = filterEdgesToKnownPorts(
        nextNodes,
        syncGeneratedResultEdges(nextNodes, restored.edges),
      );
      const nextDrawings = snapshot.drawings ?? [];
      const nextViewport = snapshot.viewport ?? viewport;
      useCanvasStore.setState({ nodes: nextNodes, edges: nextEdges, drawings: nextDrawings, viewport: nextViewport, selectedId: null });
      graphRef.current = { nodes: nextNodes, edges: nextEdges };
      // Flow owns the live transform; updating the saved store alone leaves
      // history at a different view until the user reloads the canvas.
      void reactFlowRef.current?.setViewport(nextViewport, { duration: 0 });
      setSelectedId(null);
      setSelectedDrawingIds(new Set());
      scheduleSave(
        nextNodes,
        nextEdges,
        nextViewport,
        nextDrawings,
      );
    },
    [
      currentDocument, connections,
      scheduleSave,
      setSelectedId,
      viewport,
    ],
  );

  const undo = useCallback(() => {
    layoutAnimationRef.current?.finish();
    flushPendingEditorEdits();
    if (editSession.current?.operation === "MoveNodes") suppressedDrag.current = true;
    finishEdit();
    invalidateHistoryUndoToast();
    const next = stepHistory(historyRef.current, currentDocument(), "undo", graph => serializableGraph(graph.nodes, graph.edges, graph.viewport, graph.drawings));
    if (!next.restored) return;
    historyRef.current = next.history;
    refreshHistoryAvailability();
    restoreSnapshot(next.document);
  }, [currentDocument, finishEdit, invalidateHistoryUndoToast, refreshHistoryAvailability, restoreSnapshot]);

  const undoFromToast = useRef(undo);
  useEffect(() => { undoFromToast.current = undo; }, [undo]);
  const showUndoToast = useCallback((message: string) => {
    const id = showToast(message, "success", { label: "撤销", onClick: () => {
      if (historyUndoToastId.current === id) undoFromToast.current();
    } });
    historyUndoToastId.current = id;
  }, [showToast]);

  const redo = useCallback(() => {
    layoutAnimationRef.current?.finish();
    flushPendingEditorEdits();
    if (editSession.current?.operation === "MoveNodes") suppressedDrag.current = true;
    finishEdit();
    invalidateHistoryUndoToast();
    const next = stepHistory(historyRef.current, currentDocument(), "redo", graph => serializableGraph(graph.nodes, graph.edges, graph.viewport, graph.drawings));
    if (!next.restored) return;
    historyRef.current = next.history;
    refreshHistoryAvailability();
    restoreSnapshot(next.document);
  }, [currentDocument, finishEdit, invalidateHistoryUndoToast, refreshHistoryAvailability, restoreSnapshot]);

  const changeCanvasMode = useCallback((mode: CanvasInteractionMode) => {
    drawingInteractionRef.current = null;
    activeStrokeRef.current = null;
    drawingPreview.current?.update(null);
    if (mode !== "select-drawing") setSelectedDrawingIds(current => current.size ? new Set() : current);
    setCanvasMode(mode);
    if (mode !== "pan") {
      useCanvasStore.setState((state) => ({
        selectedId: null,
        nodes: state.nodes.map((node) =>
          node.selected ? { ...node, selected: false } : node,
        ),
        edges: mode === "select" ? state.edges : state.edges.map(edge => edge.selected ? { ...edge, selected: false } : edge),
      }));
    }
  }, []);

  const activateDrawingTool = useCallback(
    (tool: DrawingTool) => {
      setDrawingTool(tool);
      changeCanvasMode("draw");
    },
    [changeCanvasMode],
  );

  const drawingPointForEvent = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): CanvasDrawingPoint | null =>
      reactFlowRef.current?.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      }) ?? null,
    [],
  );

  const drawingLayerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (canvasMode !== "draw" && canvasMode !== "select-drawing") return;
    const layer = drawingLayerRef.current;
    if (!layer) return;
    let frame = 0;
    let timer = 0;
    let changed = false;
    let bounds = layer.getBoundingClientRect();
    let pending: Array<Pick<WheelEvent, "clientX" | "clientY" | "deltaY" | "deltaMode">> = [];
    const currentProject = () => Boolean(canvasId && canvasId === projectId && instanceActive.current &&
      !saveSuspended.current && activeProjectIdRef.current === canvasId && editableCanvasProjectRef.current === canvasId);
    const applyPending = () => {
      frame = 0;
      const batch = pending;
      pending = [];
      if (!currentProject()) { changed = false; return; }
      const instance = reactFlowRef.current;
      if (!instance || batch.length === 0) return;
      if (layer.isConnected) bounds = layer.getBoundingClientRect();
      const current = instance.getViewport();
      let nextViewport = current;
      for (const event of batch) {
        const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        const deltaScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
        nextViewport = zoomViewportAtPoint(nextViewport, point,
          nextViewport.zoom * Math.exp(-event.deltaY * deltaScale * 0.0015));
      }
      if (nextViewport === current) return;
      // Set the public viewport first, so the synchronous React Flow move-end
      // callback sees the same value and does not persist each animation frame.
      setViewport(nextViewport);
      void instance.setViewport(nextViewport, { duration: 0 });
      changed = true;
    };
    const flush = (savingContent?: boolean | Event) => {
      window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      applyPending();
      if (!changed) return;
      changed = false;
      if (savingContent !== true) saveViewport(useCanvasStore.getState().viewport);
    };
    const onDrawingWheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || !currentProject()) return;
      event.preventDefault();
      event.stopPropagation();
      if (drawingInteractionRef.current) return;
      pending.push({ clientX: event.clientX, clientY: event.clientY, deltaY: event.deltaY, deltaMode: event.deltaMode });
      if (!frame) frame = window.requestAnimationFrame(applyPending);
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 160);
    };
    const hidden = () => { if (document.hidden) flush(); };
    drawingWheelFlushRef.current = flush;
    // React delegates wheel passively. This layer owns drawing zoom and must
    // suppress browser/D3 zoom without a passive-listener preventDefault warning.
    layer.addEventListener("wheel", onDrawingWheel, { passive: false });
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      layer.removeEventListener("wheel", onDrawingWheel);
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
      if (drawingWheelFlushRef.current === flush) drawingWheelFlushRef.current = null;
      flush();
    };
  }, [canvasId, canvasMode, projectId, saveViewport, setViewport]);

  const onDrawingPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!canEditCanvas() || event.button !== 0 || canvasMode === "pan" || canvasMode === "select") return;
      drawingWheelFlushRef.current?.();
      const point = drawingPointForEvent(event);
      if (!point) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      const additive = event.ctrlKey || event.metaKey || event.shiftKey;
      drawingInteractionRef.current = {
        pointerId: event.pointerId,
        mode: canvasMode,
        start: point,
        additive,
        ...(canvasMode === "draw" ? { tool: drawingTool } : {}),
      };
      if (canvasMode === "draw") {
        const stroke: CanvasDrawingStroke = {
          id: `drawing-${crypto.randomUUID().slice(0, 12)}`,
          color: brushColor,
          width: brushSize,
          points: [point],
        };
        activeStrokeRef.current = stroke;
        drawingPreview.current?.update({ stroke });
        setSelectedDrawingIds(current => current.size ? new Set() : current);
        return;
      }
      const zoom = reactFlowRef.current?.getViewport().zoom ?? 1;
      const hit = hitTestDrawingStrokes(
        useCanvasStore.getState().drawings,
        point,
        8 / zoom,
      );
      if (hit) {
        const nextSelection = new Set(selectedDrawingIds);
        if (additive) {
          if (nextSelection.has(hit.id)) nextSelection.delete(hit.id);
          else nextSelection.add(hit.id);
        } else if (!nextSelection.has(hit.id)) {
          nextSelection.clear();
          nextSelection.add(hit.id);
        }
        setSelectedDrawingIds(nextSelection);
        if (!nextSelection.has(hit.id)) {
          drawingInteractionRef.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
          return;
        }
        drawingInteractionRef.current = {
          pointerId: event.pointerId,
          mode: "move-drawing",
          start: point,
          additive,
          movingIds: nextSelection,
        };
        return;
      }
      if (!additive) setSelectedDrawingIds(current => current.size ? new Set() : current);
      drawingPreview.current?.update({ start: point, end: point });
    },
    [
      brushColor,
      brushSize,
      canvasMode,
      canEditCanvas,
      drawingTool,
      drawingPointForEvent,
      selectedDrawingIds,
    ],
  );

  const onDrawingPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const interaction = drawingInteractionRef.current;
      if (!interaction || interaction.pointerId !== event.pointerId) return;
      const point = drawingPointForEvent(event);
      if (!point) return;
      event.preventDefault();
      if (interaction.mode === "move-drawing") {
        const deltaX = point.x - interaction.start.x;
        const deltaY = point.y - interaction.start.y;
        const zoom = reactFlowRef.current?.getViewport().zoom ?? 1;
        if (!interaction.offset && Math.hypot(deltaX, deltaY) < 2 / zoom) return;
        interaction.offset = { x: deltaX, y: deltaY };
        drawingPreview.current?.update({ offset: interaction.offset });
        return;
      }
      if (interaction.mode === "select-drawing") {
        interaction.selectionEnd = point;
        drawingPreview.current?.update({ start: interaction.start, end: point });
        return;
      }
      const current = activeStrokeRef.current;
      if (!current) return;
      if (interaction.tool && interaction.tool !== "freehand") {
        const next = {
          ...current,
          points: drawingShapePoints(
            interaction.tool,
            interaction.start,
            point,
          ),
        };
        activeStrokeRef.current = next;
        drawingPreview.current?.update({ stroke: next });
        return;
      }
      if (current.points.length >= 4_000) return;
      const previous = current.points.at(-1)!;
      const zoom = reactFlowRef.current?.getViewport().zoom ?? 1;
      if (Math.hypot(point.x - previous.x, point.y - previous.y) < 1.2 / zoom)
        return;
      const next = { ...current, points: [...current.points, point] };
      activeStrokeRef.current = next;
      drawingPreview.current?.update({ stroke: next });
    },
    [drawingPointForEvent],
  );

  const finishDrawingInteraction = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
      const interaction = drawingInteractionRef.current;
      if (!interaction || interaction.pointerId !== event.pointerId) return;
      drawingInteractionRef.current = null;
      drawingPreview.current?.update(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
      if (interaction.mode === "move-drawing") {
        const { offset, movingIds } = interaction;
        if (cancelled || !movingIds || !offset || (offset.x === 0 && offset.y === 0)) return;
        const state = useCanvasStore.getState();
        if (!state.drawings.some(stroke => movingIds.has(stroke.id))) return;
        // Commit once. Autosave and undo never see a transient drag preview.
        checkpoint(true);
        const next = translateDrawingStrokes(state.drawings, movingIds, offset.x, offset.y);
        setDrawings(next);
        scheduleSave(state.nodes, state.edges, state.viewport, next);
        return;
      }
      if (interaction.mode === "draw") {
        const stroke = activeStrokeRef.current;
        activeStrokeRef.current = null;
        const end = drawingPointForEvent(event) ?? interaction.start;
        const zoom = reactFlowRef.current?.getViewport().zoom ?? 1;
        const shapeTooSmall =
          interaction.tool !== undefined &&
          interaction.tool !== "freehand" &&
          Math.hypot(end.x - interaction.start.x, end.y - interaction.start.y) <
            3 / zoom;
        if (!cancelled && !shapeTooSmall && stroke) {
          checkpoint(true);
          const state = useCanvasStore.getState();
          const nextDrawings = [...state.drawings, stroke];
          setDrawings(nextDrawings);
          scheduleSave(state.nodes, state.edges, state.viewport, nextDrawings);
        }
        return;
      }
      const end =
        drawingPointForEvent(event) ?? interaction.selectionEnd ?? interaction.start;
      if (cancelled) return;
      const zoom = reactFlowRef.current?.getViewport().zoom ?? 1;
      if (
        Math.hypot(end.x - interaction.start.x, end.y - interaction.start.y) <
        3 / zoom
      )
        return;
      const rect = normalizeDrawingRect(interaction.start, end);
      const matched = useCanvasStore
        .getState()
        .drawings.filter((stroke) => drawingStrokeIntersectsRect(stroke, rect))
        .map((stroke) => stroke.id);
      setSelectedDrawingIds((current) =>
        interaction.additive
          ? new Set([...current, ...matched])
          : new Set(matched),
      );
    },
    [checkpoint, drawingPointForEvent, scheduleSave, setDrawings],
  );

  const deleteSelectedDrawings = useCallback(() => {
    if (selectedDrawingIds.size === 0) return false;
    checkpoint(true);
    const state = useCanvasStore.getState();
    const nextDrawings = state.drawings.filter(
      (stroke) => !selectedDrawingIds.has(stroke.id),
    );
    setDrawings(nextDrawings);
    setSelectedDrawingIds(new Set());
    scheduleSave(state.nodes, state.edges, state.viewport, nextDrawings);
    showUndoToast(`已删除 ${state.drawings.length - nextDrawings.length} 条涂鸦`);
    return true;
  }, [checkpoint, scheduleSave, selectedDrawingIds, setDrawings, showUndoToast]);

  const effectiveInputsForNode = useCallback(
    (node: CanvasNode): CanvasNodeData["inputs"] => {
      const nodeType = node.data.nodeType;
      if (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
        return node.data.inputs;
      const options = modelOptionsForNode(node, connections, connectionModels);
      const model =
        modelDescriptorForSavedSelectionOrDefault(
          options,
          node.data.model,
          node.data.parameters as Readonly<Record<string, unknown>> | undefined,
        ) ?? null;
      return generationInputsForModel(nodeType, model, node.data.inputs);
    },
    [connectionModels, connections],
  );

  const graphIndex = useMemo(() => indexCanvasGraph(nodeDefinitions, edges), [nodeDefinitions, edges]);
  const assetById = useMemo(() => new Map(assets.map(asset => [asset.id, asset])), [assets]);
  const directAssetsForNode = useMemo(() => indexLinkedAssets(graphIndex, assetById), [graphIndex, assetById]);
  const operationInputs = useMemo(() => createOperationInputs(graphIndex, assetById), [graphIndex, assetById]);
  const { check: connectionCheck, inputs: previewInputs } = useMemo(
    () => createCanvasConnectionChecker(graphIndex, effectiveInputsForNode), [graphIndex, effectiveInputsForNode],
  );

  const onConnect: OnConnect = useCallback(
    (connection: Connection) => {
      const check = connectionCheck(connection);
      setConnectingFrom(null);
      if (!check.valid || !connection.source || !connection.target) {
        showToast(check.reason);
        return;
      }
      const current = useCanvasStore.getState();
      if (
        hasEdgeForNodePair(current.edges, connection.source, connection.target)
      ) {
        showToast("同一图片只能连接目标节点的一个接口");
        return;
      }
      checkpoint(true);
      const nextEdges = keepLatestEdgePerNodePair(
        addEdge(
          {
            ...connection,
            id: `edge-${crypto.randomUUID().slice(0, 8)}`,
            type: "smoothstep",
          },
          current.edges,
        ),
      );
      setEdges(nextEdges);
      scheduleSave(current.nodes, nextEdges);
    },
    [checkpoint, connectionCheck, scheduleSave, setEdges, showToast],
  );

  const onConnectStart: OnConnectStart = useCallback(
    (_event, params) => {
      if (params.nodeId && params.handleId && params.handleType) {
        const edgeIds = new Set(
          edges
            .filter((edge) =>
              params.handleType === "source"
                ? edge.source === params.nodeId &&
                  edge.sourceHandle === params.handleId
                : edge.target === params.nodeId &&
                  edge.targetHandle === params.handleId,
            )
            .map((edge) => edge.id),
        );
        connectionStartRef.current = {
          nodeId: params.nodeId,
          handleId: params.handleId,
          handleType: params.handleType,
          edgeIds,
        };
      } else {
        connectionStartRef.current = null;
      }
      if (
        params.handleType !== "source" ||
        !params.nodeId ||
        !params.handleId
      ) {
        setConnectingFrom(null);
        return;
      }
      const source = nodes.find((node) => node.id === params.nodeId);
      const kind = source
        ? nodePortKind(source, params.handleId, "source")
        : undefined;
      if (!kind) {
        setConnectingFrom(null);
        return;
      }
      setConnectingFrom({
        nodeId: params.nodeId,
        handleId: params.handleId,
        kind,
      });
    },
    [edges, nodes],
  );

  const onConnectEnd: OnConnectEnd = useCallback((event, state) => {
    const connectionStart = connectionStartRef.current;
    connectionStartRef.current = null;
    setConnectingFrom(null);
    if (!state.fromNode || !state.fromHandle || state.toNode) return;

    if (connectionStart && connectionStart.edgeIds.size > 0) {
      // Releasing a drag from a connected handle on empty canvas is a
      // cancelled connection attempt, not an explicit disconnect action.
      // Deletion remains available through edge selection + Delete.
      setConnectionMenu(null);
      return;
    }

    if (state.fromHandle.type !== "source") return;
    const source = state.fromNode as unknown as CanvasNode;
    const kind = nodePortKind(source, state.fromHandle.id, "source");
    if (!kind) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    const rawX = point?.clientX ?? state.pointer?.x ?? 0;
    const rawY = point?.clientY ?? state.pointer?.y ?? 0;
    setConnectionMenu({
      x: Math.min(Math.max(12, rawX), Math.max(12, window.innerWidth - 188)),
      y: Math.min(Math.max(70, rawY), Math.max(70, window.innerHeight - 170)),
      sources: [{ nodeId: source.id, handleId: state.fromHandle.id ?? "output", kind }],
      sourceKind: kind,
    });
  }, []);

  const isValidConnection = useCallback(
    (connection: CanvasEdge | Connection) =>
      connectionCheck({
        source: connection.source,
        sourceHandle: connection.sourceHandle ?? null,
        target: connection.target,
        targetHandle: connection.targetHandle ?? null,
      }).valid,
    [connectionCheck],
  );

  const batchPlanForTarget = useCallback((sources: BatchConnectionSource[], target: CanvasNode, targetHandle: string, allNodes: CanvasNode[], currentEdges: CanvasEdge[]) => {
    const options = modelOptionsForNode(target, connections, connectionModels);
    const model = modelDescriptorForSavedSelectionOrDefault(options, target.data.model, target.data.parameters);
    const maxInputImages = model?.limits?.maxInputImages;
    const effectiveTarget = { ...target, data: { ...target.data, inputs: effectiveInputsForNode(target) } };
    const plan = planBatchConnections({ sources, targetId: target.id, targetHandle,
      nodes: allNodes.map(node => node.id === target.id ? effectiveTarget : node), edges: currentEdges, maxInputImages });
    return { ...plan, edges: plan.edges.map(edge => ({ ...edge, id: `edge-${crypto.randomUUID().slice(0, 8)}` })), maxInputImages };
  }, [connectionModels, connections, effectiveInputsForNode]);

  const onBatchConnectEnd = useCallback((point: { x: number; y: number } | null, sources: BatchConnectionSource[]) => {
    setConnectingFrom(null);
    if (!point || !canEditCanvas()) return;
    const element = document.elementFromPoint(point.x, point.y);
    const targetId = element?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
    if (targetId) {
      const state = useCanvasStore.getState();
      const target = state.nodes.find(node => node.id === targetId);
      if (!target) return;
      const inputs = effectiveInputsForNode(target) ?? [];
      const portId = element?.closest<HTMLElement>(".react-flow__handle.target")?.dataset.handleid;
      const compatible = (port: typeof inputs[number]) => arePortKindsCompatible(sources[0]!.kind, port.kind as PortKind);
      const port = inputs.find(port => port.id === portId && compatible(port)) ?? inputs.find(port => port.multiple && compatible(port));
      if (!port) { showToast("此节点没有兼容的多素材输入端口，请拖到兼容的输入端口"); return; }
      const plan = batchPlanForTarget(sources, target, port.id, state.nodes, state.edges);
      if (plan.edges.length) {
        checkpoint(true);
        const nextEdges = [...state.edges, ...plan.edges];
        setEdges(nextEdges); scheduleSave(state.nodes, nextEdges);
      }
      showToast(batchConnectionSummary(plan.edges.length, target.data.label, plan.skipped, plan.maxInputImages));
    } else if (element?.closest(".react-flow__pane")) {
      setConnectionMenu({ x: Math.min(Math.max(12, point.x), Math.max(12, window.innerWidth - 188)),
        y: Math.min(Math.max(70, point.y), Math.max(70, window.innerHeight - 170)), sources, sourceKind: sources[0]!.kind });
    } else showToast("请拖到节点输入或空白画布");
  }, [batchPlanForTarget, canEditCanvas, checkpoint, effectiveInputsForNode, scheduleSave, setEdges, showToast]);

  // Commands use the selected flags first, then selectedId. Publish both in
  // the same update so copy/delete cannot act on the previous selection.
  const appendSelectedNode = useCallback((node: CanvasNode, connections: CanvasEdge[] = []) => {
    checkpoint(true);
    const state = useCanvasStore.getState();
    const nextNodes = [
      ...state.nodes.map(previous => previous.selected ? { ...previous, selected: false } : previous),
      { ...node, selected: true },
    ];
    const nextEdges = [
      ...state.edges.map(edge => edge.selected ? { ...edge, selected: false } : edge),
      ...connections,
    ];
    setSelectedDrawingIds(current => current.size ? new Set() : current);
    useCanvasStore.setState({ nodes: nextNodes, edges: nextEdges, selectedId: node.id });
    scheduleSave(nextNodes, nextEdges);
  }, [checkpoint, scheduleSave]);

  const addConnectedNode = useCallback(
    (targetType: AutoConnectNodeType) => {
      if (!connectionMenu || !canEditCanvas()) return;
      const state = useCanvasStore.getState();
      const position = reactFlowRef.current?.screenToFlowPosition({ x: connectionMenu.x, y: connectionMenu.y }) ?? { x: 400, y: 240 };
      const node = configureNewGenerationNode(createNode(targetType, position), connections);
      if (!node) {
        showToast("没有可用的 API 连接，请先配置并测试 API"); setSettingsOpen(true); setConnectionMenu(null); return;
      }
      const inputs = effectiveInputsForNode(node) ?? [];
      const preferred = getAutoConnectionTargetHandle(connectionMenu.sourceKind, targetType);
      const targetPort = connectionMenu.sources.length > 1
        ? inputs.find(port => port.multiple && arePortKindsCompatible(connectionMenu.sourceKind, port.kind as PortKind))
        : inputs.find(port => port.id === preferred && arePortKindsCompatible(connectionMenu.sourceKind, port.kind as PortKind));
      if (!targetPort) { showToast("没有兼容此输出类型的节点输入"); setConnectionMenu(null); return; }
      const nextNodes = [...state.nodes, node];
      const plan = batchPlanForTarget(connectionMenu.sources, node, targetPort.id, nextNodes, state.edges);
      if (!plan.edges.length) { showToast(batchConnectionSummary(0, node.data.label, plan.skipped, plan.maxInputImages)); setConnectionMenu(null); return; }
      appendSelectedNode(node, plan.edges);
      setConnectionMenu(null);
      if (connectionMenu.sources.length > 1) showToast(batchConnectionSummary(plan.edges.length, node.data.label, plan.skipped, plan.maxInputImages));
    },
    [appendSelectedNode, batchPlanForTarget, canEditCanvas, connectionMenu, connections, effectiveInputsForNode, showToast],
  );

  const insertNodeAt = useCallback(
    (type: string, position: { x: number; y: number }, selection?: CanvasModelSearchCandidate) => {
      if (!canEditCanvas() || type === "music-generation") return null;
      if (!connectionsSettledRef.current && ["image-generation", "video-generation", "music-generation"].includes(type)) return null;
      const node = configureNewGenerationNode(
        createNode(type, position),
        connections,
        selection,
      );
      if (!node) {
        showToast("没有可用的 API 连接，请先配置并测试 API");
        setSettingsOpen(true);
        setCanvasMenu(null);
        return null;
      }
      appendSelectedNode(node);
      setCanvasMenu(null);
      setConnectionMenu(null);
      return node;
    },
    [appendSelectedNode, canEditCanvas, connections, showToast],
  );

  const getGraphicDesignModels = useMemo(
    () => createLazySnapshot(() => connections.flatMap((connection) => {
      if (
        providerConnectionUsage(connection) === "disabled" ||
        !connectionIsConfigured(connection) ||
        connection.config.supplierArchived === true
      ) return [];
      const models = connectionModels.connectionId === connection.id && connectionModels.authoritative
        ? connectionModels.items
        : modelDescriptorsForConnection(connection);
      return models.filter((model) => graphicDesignModelAllowed(model, connection.provider)).map((model) => ({
        key: `${connection.id}::${model.id}`,
        label: `${connection.name} · ${model.name}`,
        model,
        provider: connection.provider,
        connectionId: connection.id,
      }));
    })),
    [connectionModels, connections],
  );

  const openGraphicDesign = useCallback(() => {
    if (initialization.status !== "ready") return;
    flushPendingEditorEdits();
    finishEditRef.current();
    const state = useCanvasStore.getState();
    const selected = state.nodes.find((node) => node.id === state.selectedId);
    let initialBrief: GraphicDesignBrief | undefined;
    if (selected?.data.graphicDesignBrief && typeof selected.data.graphicDesignBrief === "object") {
      initialBrief = structuredClone(selected.data.graphicDesignBrief) as GraphicDesignBrief;
    } else {
      const asset = assets.find((item) => item.id === selected?.data.assetId && item.kind === "image");
      if (asset) {
        initialBrief = { ...createDefaultGraphicDesignBrief(), mode: "revise", references: [{ assetId: asset.id, role: "source" }] };
      }
    }
    const connectionId = selected?.data.connectionId ?? selected?.data.generatedConnectionId;
    const modelId = selected?.data.model ?? selected?.data.generatedModel;
    const preferred = getGraphicDesignModels().find((option) => option.connectionId === connectionId && option.model.id === modelId);
    setGraphicDesignSession({
      id: crypto.randomUUID(),
      draftKey: initialBrief && selected ? `${canvasId}:${selected.id}` : canvasId ?? projectId,
      initialBrief,
      initialModelKey: preferred?.key,
    });
  }, [assets, canvasId, getGraphicDesignModels, initialization.status, projectId]);

  const consumedDesignEntry = useRef(false);

  useEffect(() => {
    if (initialization.status !== "ready" || consumedDesignEntry.current) return;
    const url = new URL(window.location.href);
    const entry = url.searchParams.get("design");
    if (!["event-poster", "revise", "event-material"].includes(entry ?? "")) return;
    const frame = requestAnimationFrame(() => {
      consumedDesignEntry.current = true;
      const brief = createDefaultGraphicDesignBrief();
      if (entry === "revise") brief.mode = "revise";
      else brief.templateId = entry!;
      setGraphicDesignSession({ id: crypto.randomUUID(), draftKey: canvasId ?? projectId, initialBrief: brief });
      url.searchParams.delete("design");
      window.history.replaceState(window.history.state, "", url.toString());
    });
    return () => cancelAnimationFrame(frame);
  }, [initialization.status, canvasId, projectId]);

  const readUsableCanvas = useCallback(() => {
    const canvas = canvasWrapRef.current;
    const bounds = canvas?.getBoundingClientRect() ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const chrome = canvas?.closest(".canvas-editor");
    const obstacles = [...(chrome?.querySelectorAll<HTMLElement>('[data-canvas-island], .editor-rail, .canvas-parameter-deck, .canvas-toolbar, .react-flow__controls, .workspace > .inspector.mobile-open') ?? [])]
      .map(element => { const rect = element.getBoundingClientRect(); return element.hasAttribute("data-dynamic-island") ? islandCanvasBounds(rect) : rect; });
    return canvasUsableArea(bounds, obstacles);
  }, []);

  const addNewNode = useCallback(
    (type: string, selection?: CanvasModelSearchCandidate) => {
      if (!canEditCanvas()) return;
      const instance = reactFlowRef.current;
      if (!instance) return;
      const bounds = canvasWrapRef.current?.getBoundingClientRect();
      const screen = bounds ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      const area = readUsableCanvas();
      const topLeft = instance.screenToFlowPosition({ x: screen.left + area.x, y: screen.top + area.y });
      const bottomRight = instance.screenToFlowPosition({ x: screen.left + area.x + area.width, y: screen.top + area.y + area.height });
      const state = useCanvasStore.getState();
      const size = nodeDimensions(createNode(type, { x: 0, y: 0 }));
      const placement = newNodePlacement(size, {
        x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y,
      }, state.nodes.filter(node => !node.hidden).map(node => ({ id: node.id, position: node.position, ...nodeDimensions(node) })), state.selectedId);
      const node = insertNodeAt(type, placement.position, selection);
      if (node && placement.requiresReveal) void instance.setCenter(
        placement.position.x + size.width / 2, placement.position.y + size.height / 2,
        { zoom: instance.getViewport().zoom, duration: 0 },
      );
    },
    [canEditCanvas, insertNodeAt, readUsableCanvas],
  );

  const reuseHistoricalAsset = useCallback(
    (assetId: string, offset = 0) => {
      if (!canEditCanvas()) return;
      const asset = assets.find((item) => item.id === assetId);
      if (!asset || asset.kind === "text") {
        showToast("历史输出素材不存在或类型不受支持");
        return;
      }
      const position = reactFlowRef.current?.screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      }) ?? { x: 360, y: 220 };
      const node = createAssetInputNode(asset, { x: position.x + offset * 280, y: position.y });
      node.data = {
        ...node.data,
        label: `固定输出 · ${asset.name}`,
        description: "固定引用某次历史运行的不可变素材 ID",
        outputs: [port("asset", asset.kind, "固定素材")],
      };
      appendSelectedNode(node);
      setHistoryOpen(false);
    },
    [
      assets,
      canEditCanvas,
      appendSelectedNode,
      showToast,
    ],
  );

  const saveDesignReview = useCallback(
    async (assetId: string, input: ImageDesignReviewInput) => {
      const updateAsset = (asset: AssetView) => {
        if (!instanceActive.current) return;
        setAssets((current) =>
          mergeDesignReviewAssets(
            current,
            current.map((item) => (item.id === asset.id ? asset : item)),
          ),
        );
        setPreviewAsset((current) =>
          current?.id === asset.id ? asset : current,
        );
      };
      try {
        const asset = await saveImageDesignReview(assetId, input);
        updateAsset(asset);
        return asset;
      } catch (error) {
        if (error instanceof ImageReviewConflictError) updateAsset(error.asset);
        throw error;
      }
    },
    [],
  );

  const continueEditingImage = useCallback(
    async (assetId: string) => {
      if (preparingImageEdit.current) return;
      const asset = assets.find((item) => item.id === assetId);
      if (asset?.kind === "image" && typeof asset.metadata.runId !== "string" && readImageDesignReview(asset.metadata).revision > 0) {
        if (saveConflictRef.current || saveSuspended.current) { showToast("请先处理画布保存状态", "error"); return; }
        setGraphicDesignSession({ id: crypto.randomUUID(), draftKey: `${activeProjectIdRef.current}:imported:${asset.id}`, initialBrief: {
          ...createDefaultGraphicDesignBrief(), mode: "revise", references: [{ assetId: asset.id, role: "source" }], revisionInstruction: readImageDesignReview(asset.metadata).note,
        } });
        setHistoryOpen(false);
        return;
      }
      if (
        !asset ||
        asset.kind !== "image" ||
        typeof asset.metadata.runId !== "string"
      ) {
        showToast("无法读取图片的生成来源，请刷新后重试", "error");
        return;
      }
      if (saveConflictRef.current || saveSuspended.current) {
        showToast("请先处理画布保存状态，再继续修改图片", "error");
        return;
      }
      preparingImageEdit.current = true;
      const targetCanvasId = activeProjectIdRef.current;
      try {
        const snapshot = await fetchRun(asset.metadata.runId);
        if (
          !instanceActive.current ||
          saveSuspended.current ||
          saveConflictRef.current ||
          activeProjectIdRef.current !== targetCanvasId
        )
          return;
        const source = imageDesignSourceForAsset(asset, snapshot);
        const connection = connections.find(
          (item) => item.id === source.connectionId,
        );
        if (
          !connection ||
          connection.provider !== source.provider ||
          providerConnectionUsage(connection) === "disabled"
        )
          throw new Error(
            "原图片的生成连接已不存在或已改变，请将图片放入画布后手动选择编辑模型",
          );
        if (
          source.modelGroup &&
          source.modelGroup !== providerConnectionGroup(connection)
        )
          throw new Error(
            "原图片的供应商分组已改变，请将图片放入画布后重新选择编辑连接",
          );
        const model = modelDescriptorsForConnection(connection).find(
          (item) => item.id === source.model,
        );
        if (
          model &&
          (!modelSupportsNodeType(model, "image-generation") ||
            !generationInputsForModel("image-generation", model, [])?.some(
              (input) => input.id === "references",
            ))
        )
          throw new Error(
            "原模型不支持参考图编辑，请将图片放入画布后选择支持改图的模型",
          );
        flushPendingEditorEdits();
        finishEditRef.current();
        const state = useCanvasStore.getState();
        const center = reactFlowRef.current?.screenToFlowPosition({
          x: window.innerWidth / 2 - 300,
          y: window.innerHeight / 2 - 110,
        }) ?? { x: 360, y: 220 };
        const position = closestAvailableVerticalPosition(
          {
            id: "image-edit-placement",
            position: center,
            width: 800,
            height: 0,
          },
          { width: 800, height: 250 },
          state.nodes.map((node) => ({
            id: node.id,
            position: node.position,
            ...nodeDimensions(node),
          })),
        );
        const draft = createImageEditDraft({ asset, source, position });
        checkpoint(true);
        const nextNodes = [
          ...state.nodes.map((node) => ({ ...node, selected: false })),
          ...draft.nodes.map((node) => ({
            ...node,
            selected: node.id === draft.editNodeId,
          })),
        ];
        const nextEdges = [...state.edges, ...draft.edges];
        setNodes(nextNodes);
        setEdges(nextEdges);
        scheduleSave(nextNodes, nextEdges);
        setSelectedId(draft.editNodeId);
        setHistoryOpen(false);
        requestAnimationFrame(() => {
          if (
            instanceActive.current &&
            activeProjectIdRef.current === targetCanvasId
          )
            void reactFlowRef.current?.fitView({
              nodes: draft.nodes.map(({ id }) => ({ id })),
              padding: 0.25,
              maxZoom: 1,
            });
        });
        showToast("已保留原图并带入保存的评审意见，请核对修改要求后生成", "success");
      } catch (error) {
        if (instanceActive.current)
          showToast(
            error instanceof Error ? error.message : "无法创建图片编辑节点",
            "error",
          );
      } finally {
        preparingImageEdit.current = false;
      }
    },
    [
      assets,
      checkpoint,
      connections,
      scheduleSave,
      setEdges,
      setNodes,
      setSelectedId,
      showToast,
    ],
  );

  const placeProjectFiles = useCallback(async (files: ProjectFileItem[]) => {
    if (!files.length) return;
    if (projectFilesImport.current) throw new Error("正在将文件放入画布，请稍候");
    if (saveConflictRef.current || saveSuspended.current) throw new Error("请先处理画布保存状态，再放入项目文件");
    const controller = new AbortController();
    projectFilesImport.current = controller;
    const targetProjectId = activeProjectIdRef.current;
    const epoch = projectFilesEpoch.current;
    const current = () => instanceActive.current && !controller.signal.aborted && projectFilesEpoch.current === epoch && activeProjectIdRef.current === targetProjectId;
    try {
      const imported: AssetView[] = [];
      let failed = 0;
      for (let start = 0; start < files.length; start += 100) {
        if (!current()) throw new Error("项目已切换，文件未放入其他画布");
        const response = await fetch(`/api/projects/${encodeURIComponent(targetProjectId)}/files/import`, {
          method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]),
          body: JSON.stringify({ fileIds: files.slice(start, start + 100).map(file => file.fileId) }),
        });
        const payload = await response.json().catch(() => null) as { assets?: AssetView[]; failed?: Array<{ fileId: string; error: string }>; error?: string } | null;
        if (!response.ok || !Array.isArray(payload?.assets)) throw new Error(payload?.error ?? "项目文件读取失败，请刷新后重试");
        imported.push(...payload.assets.filter(asset => asset.kind !== "text"));
        failed += payload.failed?.length ?? 0;
      }
      if (!current() || saveConflictRef.current || saveSuspended.current) throw new Error("画布状态已改变，文件已读取但未放入画布，请处理保存状态后重试");
      const prepared = [...new Map(imported.map(asset => [asset.id, asset])).values()];
      if (!prepared.length) throw new Error("所选文件已移动或无法读取，请刷新文件列表后重试");
      flushPendingEditorEdits();
      finishEditRef.current();
      const state = useCanvasStore.getState();
      const center = reactFlowRef.current?.screenToFlowPosition({ x: window.innerWidth / 2 - 180, y: window.innerHeight / 2 - 120 }) ?? { x: 360, y: 220 };
      const ordered = sortCanvasArrangementItems(prepared, arrangementOrder, asset => asset.name, asset => asset.id);
      const added = placeImportedNodeBatch(ordered.map(asset => createAssetInputNode(asset, center)),
        state.nodes, center, importBatchesRef.current, targetProjectId);
      checkpoint(true);
      setAssets(existing => [...prepared, ...existing.filter(asset => !prepared.some(item => item.id === asset.id))]);
      const nextNodes = [...state.nodes.map(node => ({ ...node, selected: false })), ...added];
      setNodes(nextNodes);
      setSelectedId(added[0]!.id);
      scheduleSave(nextNodes, state.edges);
      closeProjectFiles();
      requestAnimationFrame(() => {
        if (instanceActive.current && activeProjectIdRef.current === targetProjectId)
          void reactFlowRef.current?.fitView({ nodes: added.map(({ id }) => ({ id })), padding: .25, maxZoom: 1 });
      });
      showToast(failed ? `已放入 ${prepared.length} 个文件，${failed} 个文件无法读取，请刷新后重试` : `已将 ${prepared.length} 个项目文件放入画布`, failed ? "error" : "success");
    } finally {
      if (projectFilesImport.current === controller) projectFilesImport.current = null;
    }
  }, [arrangementOrder, checkpoint, closeProjectFiles, scheduleSave, setNodes, setSelectedId, showToast]);

  const openImageMask = useCallback((assetId: string, editNodeId?: string) => {
    const asset = assets.find(item => item.id === assetId);
    if (!asset || asset.kind !== "image") { showToast("图片尚未就绪，请稍后重试", "error"); return; }
    if (saveConflictRef.current || saveSuspended.current) { showToast("请先处理画布保存状态", "error"); return; }
    const node = editNodeId ? useCanvasStore.getState().nodes.find(item => item.id === editNodeId) : undefined;
    const parameters = node?.data.parameters;
    maskSessionEpoch.current += 1;
    setMaskSession({ asset, canvasId: activeProjectIdRef.current, editNodeId,
      initialMaskAssetId: parameters?.maskSourceAssetId === asset.id && typeof parameters?.maskAssetId === "string" ? parameters.maskAssetId : undefined });
    setPreviewAsset(null);
    setHistoryOpen(false);
  }, [assets, showToast]);

  const deleteHistoricalAssets = useCallback(
    async (assetIds: string[]) => {
      const result = await deleteAssets(assetIds);
      if (!instanceActive.current || saveSuspended.current) return result;
      if (result.deletedIds.length > 0) {
        const deletedIds = new Set(result.deletedIds);
        const sanitize = (graph: CanvasDocument): CanvasDocument => {
          const removed = new Set(graph.nodes.filter((node) => node.data.assetId && deletedIds.has(node.data.assetId)).map((node) => node.id));
          const cleaned = removeDeletedAssetsFromGraph(hideRemovedResults(graph.nodes, removed), graph.edges, deletedIds);
          return {...graph, nodes: cleaned.nodes, edges: cleaned.edges};
        };
        finishEditRef.current();
        for (const id of deletedIds) deletedHistoryAssets.current.add(id);
        historyRef.current = sanitizeHistory(historyRef.current, sanitize, deletedIds);
        const state = useCanvasStore.getState();
        const removed = new Set(state.nodes.filter((node) => node.data.assetId && deletedIds.has(node.data.assetId)).map((node) => node.id));
        const cleaned = removeDeletedAssetsFromGraph(hideRemovedResults(state.nodes, removed), state.edges, deletedIds);
        setAssets((current) =>
          current.filter((asset) => !deletedIds.has(asset.id)),
        );
        setNodes(cleaned.nodes);
        setEdges(cleaned.edges);
        setSelectedId((current) =>
          current && cleaned.removedNodeIds.has(current) ? null : current,
        );
        setPreviewAsset((current) =>
          current && deletedIds.has(current.id) ? null : current,
        );
        scheduleSave(cleaned.nodes, cleaned.edges);
      }
      if (result.failedIds.length > 0) {
        showToast(
          `${result.failedIds.length} 张历史图片删除失败，请重试`,
          "error",
        );
      } else if (result.deletedIds.length > 0) {
        showToast(`已删除 ${result.deletedIds.length} 张历史图片`, "success");
      }
      return result;
    },
    [scheduleSave, setEdges, setNodes, setSelectedId, showToast],
  );

  const deleteNode = useCallback(
    (ids: string | readonly string[], edgeIds: readonly string[] = []) => {
      const removedIds = new Set(Array.isArray(ids) ? ids : [ids]);
      const removedEdgeIds = new Set(edgeIds);
      if (removedIds.size === 0 && removedEdgeIds.size === 0) return;
      checkpoint(true);
      const state = useCanvasStore.getState();
      const remainingNodes = hideRemovedResults(state.nodes, removedIds).filter((node) => !removedIds.has(node.id));
      const nextEdges = state.edges.filter(
        (edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target) && !removedEdgeIds.has(edge.id),
      );
      const nextNodes = removeUnavailableAssetMentions(
        remainingNodes,
        nextEdges,
        state,
      );
      setNodes(nextNodes);
      setEdges(nextEdges);
      scheduleSave(nextNodes, nextEdges);
      setSelectedId((current) =>
        current && removedIds.has(current) ? null : current,
      );
      showUndoToast(removedIds.size > 0
        ? `已删除 ${state.nodes.length - nextNodes.length} 个节点`
        : `已断开 ${state.edges.length - nextEdges.length} 条连线`);
    },
    [scheduleSave, setEdges, setNodes, setSelectedId, checkpoint, showUndoToast],
  );

  const copySelectedNodes = useCallback((writeToSystemClipboard = false): boolean => {
    if (!canEditCanvas()) return false;
    flushPendingEditorEdits();
    finishEditRef.current();
    const state = useCanvasStore.getState();
    const explicitlySelected = state.nodes.filter((node) => node.selected);
    const selected =
      explicitlySelected.length > 0
        ? explicitlySelected
        : state.selectedId
          ? state.nodes.filter((node) => node.id === state.selectedId)
          : [];
    if (selected.length === 0) return false;
    const copyable = selected
      .map(copyableCanvasNode)
      .filter((node): node is CanvasNode => node !== null);
    if (copyable.length === 0) {
      showToast("未完成的生成结果不能复制，请先核对或删除该结果", "error");
      return false;
    }
    const selectedIds = new Set(copyable.map((node) => node.id));
    const detachedResultIds = new Set(
      selected
        .filter((node) => node.data.generatedResult === true)
        .map((node) => node.id),
    );
    const payload = encodeNodeClipboard({
      nodes: structuredClone(copyable),
      edges: structuredClone(
        state.edges.filter(
          (edge) =>
            selectedIds.has(edge.source) &&
            selectedIds.has(edge.target) &&
            !detachedResultIds.has(edge.target) &&
            !edge.id.startsWith(GENERATED_RESULT_EDGE_PREFIX),
        ),
      ),
    });
    const clipboard = payload ? decodeNodeClipboard(payload) : null;
    if (!clipboard || !payload) {
      showToast("节点内容无法复制，请减少所选节点后重试", "error");
      return false;
    }
    rememberNodeClipboard(clipboard);
    if (writeToSystemClipboard) {
      const unavailable = () => {
        showToast("系统剪贴板写入失败，请选中节点后按 Ctrl+C 重试", "error");
      };
      if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(NODE_CLIPBOARD_TEXT_PREFIX + payload).catch(unavailable);
      else unavailable();
    }
    const fixedCount = detachedResultIds.size;
    showToast(
      fixedCount > 0
        ? `已复制 ${copyable.length} 个节点，生成结果已转为固定素材`
        : `已复制 ${copyable.length} 个节点`,
      "success",
    );
    return true;
  }, [canEditCanvas, showToast]);

  const pasteCopiedNodes = useCallback((options?: {
    clipboard: CanvasNodeClipboard;
    targetNodeId?: string;
    incomingEdges?: CanvasEdge[];
  }): boolean => {
    if (!canEditCanvas()) return false;
    const clipboard = options?.clipboard ?? rememberedNodeClipboard();
    if (!clipboard || clipboard.nodes.length === 0) return false;
    flushPendingEditorEdits();
    finishEditRef.current();
    const state = useCanvasStore.getState();
    const targetNodes = state.nodes.filter((node) => options?.targetNodeId
      ? node.id === options.targetNodeId
      : node.selected);
    // Editor flushes update the store before React can refresh graphRef.
    // Undo must retain those edits and remove only the new copy.
    graphRef.current = { nodes: state.nodes, edges: state.edges };
    checkpoint(true);
    const copiedBounds = nodeGroupBounds(clipboard.nodes);
    const occupied = state.nodes.map(node => ({ id: node.id, position: node.position, ...nodeDimensions(node) }));
    const area = readUsableCanvas();
    const screen = canvasWrapRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const center = reactFlowRef.current?.screenToFlowPosition({ x: screen.left + area.x + area.width / 2, y: screen.top + area.y + area.height / 2 }) ?? {
      x: (area.x + area.width / 2 - state.viewport.x) / state.viewport.zoom,
      y: (area.y + area.height / 2 - state.viewport.y) / state.viewport.zoom,
    };
    const anchor = { x: center.x - copiedBounds.width / 2, y: center.y - copiedBounds.height / 2 };
    const pastePosition = targetNodes.length > 0
      ? closestAvailableVerticalPosition({ id: "clipboard-target-group", ...nodeGroupBounds(targetNodes) },
        { width: copiedBounds.width, height: copiedBounds.height }, occupied)
      : placeCanvasBatch([{ id: "clipboard-group", width: copiedBounds.width, height: copiedBounds.height }], anchor, occupied).get("clipboard-group")!;
    const offset = {
      x: pastePosition.x - copiedBounds.position.x,
      y: pastePosition.y - copiedBounds.position.y,
    };
    const idMap = new Map(
      clipboard.nodes.map((node) => [node.id, crypto.randomUUID()] as const),
    );
    const groupIdMap = new Map(
      Array.from(
        new Set(
          clipboard.nodes
            .map((node) => node.data.canvasGroupId)
            .filter((groupId): groupId is string => Boolean(groupId)),
        ),
      ).map((groupId) => [groupId, `canvas-group-${crypto.randomUUID().slice(0, 8)}`] as const),
    );
    const pastedNodes = structuredClone(clipboard.nodes).map((node) => {
      const id = idMap.get(node.id)!;
      const generatedFromNodeId =
        typeof node.data.generatedFromNodeId === "string"
          ? (idMap.get(node.data.generatedFromNodeId) ??
            node.data.generatedFromNodeId)
          : undefined;
      return {
        ...node,
        id,
        selected: true,
        dragging: false,
        position: {
          x: node.position.x + offset.x,
          y: node.position.y + offset.y,
        },
        data: {
          ...node.data,
          ...(generatedFromNodeId ? { generatedFromNodeId } : {}),
          ...(node.data.canvasGroupId
            ? {
                canvasGroupId:
                  groupIdMap.get(node.data.canvasGroupId) ??
                  node.data.canvasGroupId,
              }
            : {}),
        },
      } satisfies CanvasNode;
    });
    const pastedEdges = structuredClone(clipboard.edges).map((edge) => ({
      ...edge,
      id: `edge-${crypto.randomUUID()}`,
      source: idMap.get(edge.source)!,
      target: idMap.get(edge.target)!,
      selected: false,
    }));
    const nextNodes = [
      ...state.nodes.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
      ...pastedNodes,
    ];
    const copiedInputEdges = filterEdgesToKnownPorts(nextNodes,
      structuredClone(options?.incomingEdges ?? []).map((edge) => ({
        ...edge,
        id: `edge-${crypto.randomUUID()}`,
        target: idMap.get(edge.target)!,
        selected: false,
      })),
    );
    const nextEdges = syncGeneratedResultEdges(nextNodes, [
      ...state.edges,
      ...pastedEdges,
      ...copiedInputEdges,
    ]);
    useCanvasStore.setState({
      nodes: nextNodes,
      edges: nextEdges,
      selectedId: pastedNodes.at(-1)?.id ?? null,
    });
    graphRef.current = { nodes: nextNodes, edges: nextEdges };
    scheduleSave(nextNodes, nextEdges, state.viewport);
    const assetIds = collectReferencedAssetIds({ nodes: pastedNodes, edges: pastedEdges });
    if (assetIds.length) void refreshAssets(assetIds);
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(".react-flow")
        ?.focus({ preventScroll: true });
    });
    showToast(`已粘贴 ${pastedNodes.length} 个节点`, "success");
    return true;
  }, [canEditCanvas, checkpoint, readUsableCanvas, refreshAssets, scheduleSave, showToast]);

  /** Ctrl/Cmd+D — copy and paste in one step, keeping the clipboard untouched. */
  const duplicateSelectedNodes = useCallback((): boolean => {
    const preserved = rememberedNodeClipboard();
    if (!copySelectedNodes()) return false;
    const duplicated = pasteCopiedNodes();
    rememberNodeClipboard(preserved);
    return duplicated;
  }, [copySelectedNodes, pasteCopiedNodes]);

  const duplicateNodeWithMaterials = useCallback((nodeId: string): boolean => {
    flushPendingEditorEdits();
    finishEditRef.current();
    const state = useCanvasStore.getState();
    const source = state.nodes.find((node) => node.id === nodeId);
    if (!source) return false;
    const copy = copyableCanvasNode(source);
    if (!copy) {
      showToast("未完成的生成结果不能复制，请先核对或删除该结果", "error");
      return false;
    }
    return pasteCopiedNodes({
      clipboard: { nodes: [copy], edges: [] },
      targetNodeId: nodeId,
      incomingEdges: source.data.generatedResult ? [] : state.edges.filter((edge) => {
        const ports = edge as CanvasEdge & { targetPort?: string | null; targetInput?: string | null };
        return edge.target === nodeId && edge.source !== nodeId &&
          (edge.targetHandle ?? ports.targetPort ?? ports.targetInput) !== "generated" &&
          !edge.id.startsWith(GENERATED_RESULT_EDGE_PREFIX);
      }),
    });
  }, [pasteCopiedNodes, showToast]);

  const selectAllNodes = useCallback((): boolean => {
    const state = useCanvasStore.getState();
    if (state.nodes.length === 0) return false;
    useCanvasStore.setState({
      nodes: state.nodes.map((node) =>
        node.selected ? node : { ...node, selected: true },
      ),
      selectedId: state.selectedId ?? state.nodes.at(-1)?.id ?? null,
    });
    showToast(`已选中 ${state.nodes.length} 个节点`);
    return true;
  }, [showToast]);

  const fitViewToCanvas = useCallback(() => {
    const instance = reactFlowRef.current;
    if (!instance) return;
    const state = useCanvasStore.getState();
    const visible = state.nodes.filter(node => !node.hidden);
    const ink = drawingBounds(state.drawings);
    let bounds = visible.length ? instance.getNodesBounds(visible) : null;
    if (ink) {
      const x = Math.min(bounds?.x ?? ink.minX, ink.minX);
      const y = Math.min(bounds?.y ?? ink.minY, ink.minY);
      const right = bounds ? Math.max(bounds.x + bounds.width, ink.maxX) : ink.maxX;
      const bottom = bounds ? Math.max(bounds.y + bounds.height, ink.maxY) : ink.maxY;
      bounds = { x, y, width: right - x, height: bottom - y };
    }
    if (!bounds) { showToast("画布还没有内容"); return; }
    const area = readUsableCanvas();
    const fitted = getViewportForBounds(bounds, area.width, area.height, CANVAS_MIN_ZOOM, CANVAS_MAX_ZOOM, .08);
    void instance.setViewport({ ...fitted, x: fitted.x + area.x, y: fitted.y + area.y }, { duration: canvasMotionEnabled() ? 300 : 0 });
  }, [readUsableCanvas, showToast]);

  const locateCanvasNode = useCallback((id: string) => {
    flushPendingEditorEdits();
    finishEditRef.current();
    const state = useCanvasStore.getState();
    const node = state.nodes.find(item => item.id === id);
    if (!node) return;
    useCanvasStore.setState({
      nodes: state.nodes.map(item => {
        const selected = item.id === id;
        return Boolean(item.selected) === selected ? item : { ...item, selected };
      }),
      selectedId: id,
    });
    setMobileLibraryOpen(false);
    setMobileProjectsOpen(false);
    const instance = reactFlowRef.current;
    if (instance) {
      const area = readUsableCanvas();
      const fitted = getViewportForBounds(instance.getNodesBounds([node]), area.width, area.height, CANVAS_MIN_ZOOM, 1, .18);
      void instance.setViewport({ ...fitted, x: fitted.x + area.x, y: fitted.y + area.y }, { duration: canvasMotionEnabled() ? 300 : 0 });
    }
  }, [readUsableCanvas]);

  const updateNodeData = useCallback(
    (
      id: string,
      patch: Partial<CanvasNodeData>,
      options?: { persistImmediately?: boolean; origin?: "user" | "metadata" },
    ) => {
      if (!canvasProjectIsReady()) return;
      const configuration = Object.keys(patch).some(key => configurationFields.includes(key as typeof configurationFields[number]));
      const userConfiguration = configuration && options?.origin !== "metadata";
      // Enter/Escape ends a transaction without necessarily moving DOM focus.
      if (!parameterFocusRef.current) parameterFocusRef.current = parameterFocus(document.activeElement);
      const continuous = userConfiguration && !options?.persistImmediately && parameterFocusRef.current?.nodeId === id;
      if (userConfiguration) {
        if (!continuous || editSession.current?.operation !== "EditNodeConfiguration" || !editSession.current.nodeIds.includes(id))
          beginEdit("EditNodeConfiguration", [id]);
      } else if (options?.origin !== "metadata") checkpoint();
      const state = useCanvasStore.getState();
      const next = state.nodes.map((node) =>
        node.id === id ? ensureMaskNodeSize({ ...node, data: { ...node.data, ...patch } }) : node,
      );
      const nextEdges = filterEdgesToKnownPorts(next, state.edges);
      if (userConfiguration && editSession.current) {
        const before = currentDocument();
        editSession.current = reduceEdit(editSession.current, { ...editSession.current, type: "update",
          next: { ...before, nodes: next, edges: nextEdges } }, before).session;
      }
      useCanvasStore.setState({ nodes: next, edges: nextEdges });
      graphRef.current = { nodes: next, edges: nextEdges };
      if (userConfiguration && !continuous) finishEdit();
      // Async model discovery can finish after an edge was added. Always pair
      // the node patch with the store's latest edges so that save cannot erase
      // a newer connection through a stale React closure.
      // Explicit connection/model choices also bypass the debounce. They are
      // small, atomic configuration changes and must survive an immediate
      // refresh together with the parameters derived from the chosen model.
      if (options?.persistImmediately && canvasId) {
        const updatedNode = next.find((node) => node.id === id);
        const pendingNodeConfigurations = updatedNode
          ? journalNodeConfiguration(canvasId, updatedNode, undefined, canvasRevision.current ?? undefined)
          : undefined;
        void saveGraph(
          canvasId,
          next,
          nextEdges,
          state.viewport,
          state.drawings,
          pendingNodeConfigurations,
        ).catch(() => undefined);
        return;
      }
      scheduleSave(next, nextEdges);
    },
    [canvasId, canvasProjectIsReady, beginEdit, checkpoint, currentDocument, finishEdit, saveGraph, scheduleSave],
  );

  const changeNodeConnection = useCallback(
    (nodeId: string, connectionId: string) => {
      const node = useCanvasStore
        .getState()
        .nodes.find((candidate) => candidate.id === nodeId);
      const nodeType = node?.data.nodeType;
      if (
        !node ||
        (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
      )
        return;
      if (connectionId === node.data.connectionId) return;
      const modelParameterSelections = rememberModelParameters(node.data);
      if (connectionId === "fake-default") {
        updateNodeData(
          nodeId,
          {
            provider: "fake",
            connectionId,
            modelParameterSelections,
            qualityMode: "highest",
            model:
              nodeType === "video-generation"
                ? "fake-video-v1"
                : nodeType === "music-generation" ? "fake-music-v1" : "fake-image-v1",
            parameters: preserveImageMaskParameters(parametersWithDefaults(
              parameterDescriptorsFor(nodeType, "fake", null),
            ), node.data.parameters ?? {}),
          },
          { persistImmediately: true },
        );
        return;
      }
      const connection = connections.find((item) => item.id === connectionId);
      if (!connection) return;
      const { configuredModel, restoredSelection } = nodeConnectionSelection(
        node.data, nodeType, connections.find(item => item.id === node.data.connectionId), connection,
        preferredId => modelForConnectionAndNode(connection, nodeType, preferredId), modelParameterSelections,
      );
      const nextParameters = connection.provider === "cli" && configuredModel
        ? resolveModelParameters(configuredModel, {}, cliOperationForNode(nodeType, directLinkedAssetsForNode(node.id, useCanvasStore.getState().nodes, useCanvasStore.getState().edges, assets).some(asset => asset.kind === "image"))).parameters
        : restoredSelection
          ? { ...normalizedParametersForModel(nodeType, connection.provider, configuredModel, restoredSelection.parameters), ...restoredSelection.parameters }
          : parametersWithDefaults(parameterDescriptorsFor(nodeType, connection.provider, configuredModel));
      const imageOperation = directLinkedAssetsForNode(node.id, useCanvasStore.getState().nodes, useCanvasStore.getState().edges, assets).some(asset => asset.kind === "image") ? "image.edit" : "image.generate";
      const transparentSupported = nodeType === "image-generation" && connection.provider !== "cli" &&
        getImageEditingCapabilities(connection, configuredModel?.id ?? "", nextParameters, imageOperation).transparent;
      const selectedParameters = nodeType === "image-generation" && connection.provider !== "cli"
        ? imageModeParameters(nextParameters, transparentSupported,
          restoredSelection ? undefined : transparentSupported && nextParameters.background === "transparent" ? "transparent" : "normal", configuredModel)
        : nextParameters;
      updateNodeData(
        nodeId,
        {
          provider: connection.provider,
          connectionId: connection.id,
          modelParameterSelections,
          qualityMode: connection.provider === "cli" ? undefined : restoredSelection ? restoredSelection.qualityMode : "highest",
          model: configuredModel?.id,
          inputs: generationInputsForModel(
            nodeType,
            configuredModel,
            node.data.inputs,
          ),
          parameters: preserveImageMaskParameters(selectedParameters, node.data.parameters ?? {}),
        },
        { persistImmediately: true },
      );
    },
    [connections, updateNodeData, assets],
  );

  const changeOperationAlternative = useCallback((nodeId: string, connectionId: string, modelId: string) => {
    const state = useCanvasStore.getState();
    const node = state.nodes.find(candidate => candidate.id === nodeId);
    const nodeType = node?.data.nodeType;
    if (!node || (nodeType !== "image-generation" && nodeType !== "video-generation")) return;
    const connection = connections.find(candidate => candidate.id === connectionId);
    const currentConnection = connections.find(candidate => candidate.id === node.data.connectionId);
    if (!connection || !currentConnection) return;
    const models = connectionModels.connectionId === connectionId
      ? connectionModelItemsForDisplay(connectionModels) : modelDescriptorsForConnection(connection);
    const selected = models.find(model => model.id === modelId);
    const alternatives = findOperationAlternatives({ nodeType,
      hasImageInput: generationOperationHasImageInput(node, state, assets),
      currentConnection, currentModelId: node.data.model,
      candidates: [{ connection, models: selected ? [selected] : [] }],
    });
    if (!selected || alternatives.length === 0) {
      showToast("素材或目录已变化，请重新选择型号或线路", "error");
      return;
    }
    // One explicit document edit. Keep every saved parameter, including mask
    // identity; the existing parameter/adapter checks still validate the result.
    updateNodeData(nodeId, { provider: connection.provider, connectionId, model: modelId,
      modelParameterSelections: rememberModelParameters(node.data),
      inputs: [...(node.data.inputs ?? []), ...(generationInputsForModel(nodeType, selected, node.data.inputs) ?? [])
        .filter(input => !node.data.inputs?.some(existing => existing.id === input.id))],
    }, { persistImmediately: true });
    showToast("已切换型号或线路，原参数已保留");
  }, [assets, connectionModels, connections, showToast, updateNodeData]);

  const changeImageResolutionModel = useCallback((nodeId: string, selection: ImageResolutionModelSelection) => {
    let sourceNode: CanvasNode | undefined;
    let targetModel: ModelDescriptor | undefined;
    applyImageResolutionModelSelection(selection, {
      finishEdits: blurParameterInput,
      readCurrent: () => {
        const state = useCanvasStore.getState();
        sourceNode = state.nodes.find(node => node.id === nodeId);
        if (!sourceNode || sourceNode.data.nodeType !== "image-generation") return null;
        const connection = connections.find(item => item.id === sourceNode?.data.connectionId);
        if (!connection) return null;
        const identity = modelInventoryIdentity(connection);
        // A pending directory from an earlier credential/group cannot supply the target contract.
        const listed = connectionModels.identity && connectionModels.identity !== identity
          ? { connectionId: "", items: [] }
          : { ...connectionModels, items: connectionModelItemsForDisplay(connectionModels) };
        const models = modelOptionsForNode(sourceNode, connections, listed);
        targetModel = models.find(model => model.id === selection.targetModelId);
        return { connectionIdentity: identity, provider: connection.provider,
          models,
          currentModelId: sourceNode.data.model ?? "", parameters: sourceNode.data.parameters ?? {},
          operation: generationOperationHasImageInput(sourceNode, state, assets) ? "image.edit" : "image.generate" };
      },
      commit: patch => {
        if (!sourceNode || !targetModel) return;
        updateNodeData(nodeId, { ...patch, modelParameterSelections: rememberModelParameters(sourceNode.data),
          inputs: generationInputsForModel("image-generation", targetModel, sourceNode.data.inputs),
        }, { persistImmediately: true });
      },
    });
  }, [assets, blurParameterInput, connectionModels, connections, updateNodeData]);

  const changeNodeModel = useCallback(
    (nodeId: string, modelId: string) => {
      const node = useCanvasStore
        .getState()
        .nodes.find((candidate) => candidate.id === nodeId);
      const nodeType = node?.data.nodeType;
      if (
        !node ||
        (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
      )
        return;
      // Reselecting the current row is not a new model choice.
      if (modelId === node.data.model) return;
      const modelParameterSelections = rememberModelParameters(node.data);
      const connection = connections.find(
        (item) => item.id === node.data.connectionId,
      );
      const listedModel =
        connectionModels.connectionId === node.data.connectionId
          ? connectionModelItemsForDisplay(connectionModels).find((model) => model.id === modelId)
          : undefined;
      const configuredModel = connection
        ? modelDescriptorsForConnection(connection).find(
            (model) => model.id === modelId,
          )
        : null;
      const nextModel = listedModel ?? configuredModel;
      const restoredSelection = nodeType === "image-generation" && node.data.connectionId
        ? savedModelParameters(modelParameterSelections, node.data.connectionId, modelId) : undefined;
      if (connection?.provider === "cli" && nextModel) {
        const hasImage = directLinkedAssetsForNode(node.id, useCanvasStore.getState().nodes, useCanvasStore.getState().edges, assets).some(asset => asset.kind === "image");
        const resolved = resolveModelParameters(nextModel, node.data.parameters ?? {}, cliOperationForNode(nodeType, hasImage));
        updateNodeData(nodeId, { model: modelId, inputs: generationInputsForModel(nodeType, nextModel, node.data.inputs), parameters: preserveImageMaskParameters(resolved.parameters, node.data.parameters ?? {}) }, { persistImmediately: true });
        if (resolved.removedKeys.length) showToast(`已按新模型清理不支持的参数：${resolved.removedKeys.join("、")}`);
        return;
      }
      const currentModel = (connectionModels.connectionId === node.data.connectionId
        ? connectionModelItemsForDisplay(connectionModels).find(model => model.id === node.data.model)
        : undefined) ?? (connection
        ? modelDescriptorsForConnection(connection).find(
            (model) => model.id === node.data.model,
          )
        : undefined);
      const currentParameters = {
        ...((node.data.parameters as Record<string, unknown> | undefined) ??
          {}),
      };
      const resolutionParameters = parametersForResolutionModelChange(currentModel, nextModel, currentParameters);
      const keepsWeAiGroupParameters =
        connection?.provider === "weai" &&
        typeof currentModel?.metadata?.modelGroup === "string" &&
        currentModel.metadata.modelGroup === nextModel?.metadata?.modelGroup;
      // A newly selected model starts at its own highest supported quality.
      // Saved/user-selected values on the current model are retained on reload.
      if (modelId !== node.data.model) {
        delete currentParameters.quality;
        delete currentParameters.image_quality;
        delete currentParameters.output_quality;
      }
      if (nodeType === "image-generation" && !keepsWeAiGroupParameters) {
        delete currentParameters.size;
        delete currentParameters.size_tier;
        delete currentParameters.aspect_ratio;
        delete currentParameters.n;
      }
      if (resolutionParameters) Object.assign(currentParameters, resolutionParameters);
      const nextParameters = restoredSelection
        ? { ...normalizedParametersForModel(nodeType, node.data.provider ?? "fake", nextModel, restoredSelection.parameters), ...restoredSelection.parameters }
        : parametersWithDefaults(parameterDescriptorsFor(nodeType, node.data.provider ?? "fake", nextModel), currentParameters);
      const imageOperation = directLinkedAssetsForNode(node.id, useCanvasStore.getState().nodes, useCanvasStore.getState().edges, assets).some(asset => asset.kind === "image") ? "image.edit" : "image.generate";
      const transparentSupported = nodeType === "image-generation" && connection &&
        getImageEditingCapabilities(connection, modelId, nextParameters, imageOperation).transparent;
      const selectedParameters = nodeType === "image-generation" && connection
        ? imageModeParameters(nextParameters, Boolean(transparentSupported),
          restoredSelection ? undefined : transparentSupported && nextParameters.background === "transparent" ? "transparent" : "normal", nextModel)
        : nextParameters;
      updateNodeData(
        nodeId,
        {
          model: modelId,
          modelParameterSelections,
          qualityMode: restoredSelection ? restoredSelection.qualityMode : "highest",
          inputs: generationInputsForModel(
            nodeType,
            nextModel,
            node.data.inputs,
          ),
          parameters: preserveImageMaskParameters(selectedParameters, node.data.parameters ?? {}),
        },
        { persistImmediately: true },
      );
    },
    [connectionModels, connections, updateNodeData, showToast, assets],
  );

  const applyGenerationScheme = useCallback(async (nodeId: string, scheme: GenerationScheme) => {
    const owner = activeProjectIdRef.current;
    const node = useCanvasStore.getState().nodes.find(item => item.id === nodeId);
    const nodeType = node?.data.nodeType;
    if (!node || !canvasId || owner !== canvasId || saveSuspended.current || saveConflictRef.current ||
      !["image-generation", "video-generation", "music-generation"].includes(nodeType ?? "")) throw new Error("当前节点尚未就绪，请先处理画布保存状态");
    flushPendingEditorEdits();
    finishEditRef.current();
    const lease = JSON.stringify(serializableNode(useCanvasStore.getState().nodes.find(item => item.id === nodeId)!));
    const originalState = useCanvasStore.getState();
    const inputLease = JSON.stringify(originalState.edges.filter(edge => edge.target === nodeId));
    const imageOperation = directLinkedAssetsForNode(nodeId, originalState.nodes, originalState.edges, assets).some(asset => asset.kind === "image") ? "image.edit" : "image.generate";
    const resolved = await resolveGenerationSchemeForApply(scheme, nodeType as "image-generation" | "video-generation" | "music-generation", nodeType === "image-generation" ? imageOperation : undefined);
    const state = useCanvasStore.getState();
    const current = state.nodes.find(item => item.id === nodeId);
    if (!instanceActive.current || activeProjectIdRef.current !== owner || !current ||
      JSON.stringify(serializableNode(current)) !== lease || JSON.stringify(state.edges.filter(edge => edge.target === nodeId)) !== inputLease || saveSuspended.current || saveConflictRef.current)
      throw new Error("核对期间画布或节点已变化，请重新应用方案");
    const inputs = generationInputsForModel(resolved.scheme.nodeType, resolved.model, current.data.inputs);
    const data: CanvasNodeData = { ...current.data,
      connectionId: resolved.connection.id, provider: resolved.connection.provider, model: resolved.scheme.model,
      qualityMode: resolved.scheme.qualityMode, inputs,
      parameters: mergeGenerationSchemeParameters(resolved.scheme.parameters, current.data.parameters ?? {}),
      modelParameterSelections: rememberModelParameters(current.data),
    };
    if (nodeType === "image-generation" && hasImageMask(data.parameters ?? {}) &&
      !getImageEditingCapabilities(resolved.connection, resolved.scheme.model, data.parameters, imageOperation).mask)
      throw new Error("方案型号不支持当前蒙版操作，蒙版和原参数已保留");
    const next = state.nodes.map(item => item.id === nodeId ? ensureMaskNodeSize({ ...item, data }) : item);
    if (filterEdgesToKnownPorts(next, state.edges).length !== state.edges.length)
      throw new Error("方案与当前素材连线不兼容，请先核对素材；现有连线和参数已保留");
    beginEdit("EditNodeConfiguration", [nodeId]);
    const before = currentDocument();
    editSession.current = reduceEdit(editSession.current, { ...editSession.current!, type: "update", next: { ...before, nodes: next } }, before).session;
    setConnections(items => items.map(item => item.id === resolved.connection.id ? resolved.connection : item));
    setNodes(next); graphRef.current = { nodes: next, edges: state.edges };
    finishEdit();
    const updated = next.find(item => item.id === nodeId)!;
    await saveGraph(canvasId, next, state.edges, state.viewport, state.drawings, journalNodeConfiguration(canvasId, updated, undefined, canvasRevision.current ?? undefined));
  }, [canvasId, beginEdit, currentDocument, finishEdit, saveGraph, setNodes, assets]);

  const saveImageMask = useCallback(async (file: File) => {
    const session = maskSession;
    const epoch = maskSessionEpoch.current;
    if (!session || session.canvasId !== activeProjectIdRef.current || saveSuspended.current || saveConflictRef.current)
      throw new Error("画布已切换或尚未保存，请关闭后重新打开蒙版");
    const currentNode = session.editNodeId ? useCanvasStore.getState().nodes.find(node => node.id === session.editNodeId) : undefined;
    if (session.editNodeId && !currentNode) throw new Error("编辑节点已删除，请重新打开图片");
    const maskAsset = await uploadAsset(file);
    if (!instanceActive.current || maskSessionEpoch.current !== epoch || activeProjectIdRef.current !== session.canvasId || saveSuspended.current || saveConflictRef.current)
      throw new Error("蒙版已保存为素材，但画布状态已改变，请重新打开图片后设置");
    setAssets(current => [maskAsset, ...current.filter(asset => asset.id !== maskAsset.id)]);
    if (session.editNodeId) {
      const live = useCanvasStore.getState().nodes.find(node => node.id === session.editNodeId);
      if (!live) throw new Error("编辑节点已删除，蒙版已保存为素材");
      const references = directLinkedAssetsForNode(live.id, useCanvasStore.getState().nodes, useCanvasStore.getState().edges, assets).filter(asset => asset.kind === "image");
      if (references[0]?.id !== session.asset.id) throw new Error("原图连线已改变，请重新打开蒙版，避免修改错位");
      const parameters = { ...live.data.parameters, maskAssetId: maskAsset.id, maskSourceAssetId: session.asset.id };
      delete (parameters as Record<string, unknown>).mask;
      updateNodeData(live.id, { parameters }, { persistImmediately: true });
    } else {
      flushPendingEditorEdits();
      finishEditRef.current();
      const state = useCanvasStore.getState();
      const original = state.nodes.find(node => node.data.assetId === session.asset.id);
      const preferredId = original?.data.generatedConnectionId;
      const eligible = connections.filter(connection => connectionIsConfigured(connection) && providerConnectionUsage(connection) === "canvas");
      const choice = selectMaskEditModel(eligible.flatMap(connection => modelDescriptorsForConnection(connection)
        .map(model => ({ connection, model }))), {
        connectionId: preferredId, modelId: original?.data.generatedModel, parameters: original?.data.generatedParameters,
      });
      const parameters = { ...imageModeParameters(choice?.parameters ?? {}, choice?.capabilities.transparent ?? false, "normal"), maskAssetId: maskAsset.id, maskSourceAssetId: session.asset.id };
      const center = reactFlowRef.current?.screenToFlowPosition({ x: window.innerWidth / 2 - 300, y: window.innerHeight / 2 - 110 }) ?? { x: 360, y: 220 };
      const position = closestAvailableVerticalPosition({ id: "mask-edit-placement", position: center, width: 800, height: 0 },
        { width: 800, height: MASK_EDIT_NODE_DEFAULT_HEIGHT }, state.nodes.map(node => ({ id: node.id, position: node.position, ...nodeDimensions(node) })));
      const draft = createImageEditDraft({ asset: session.asset, source: choice ? {
        provider: choice.connection.provider, connectionId: choice.connection.id, model: choice.model.id,
      } : null, parameters: parameters as Record<string, string | number | boolean>, position });
      const draftNodes = draft.nodes.map(node => node.id === draft.editNodeId ? { ...node, selected: true, data: {
        ...node.data, label: "局部重绘", description: "已保存蒙版，请填写涂抹区域的修改要求", parts: [{ type: "text" as const, text: "" }],
      } } : node);
      checkpoint(true);
      const nextNodes = [...state.nodes.map(node => ({ ...node, selected: false })), ...draftNodes];
      const nextEdges = [...state.edges, ...draft.edges];
      setNodes(nextNodes); setEdges(nextEdges); scheduleSave(nextNodes, nextEdges); setSelectedId(draft.editNodeId);
      requestAnimationFrame(() => {
        if (instanceActive.current && activeProjectIdRef.current === session.canvasId)
          void reactFlowRef.current?.fitView({ nodes: draft.nodes.map(({ id }) => ({ id })), padding: 0.25, maxZoom: 1 });
      });
    }
    showToast("蒙版已保存，请核对模型并填写修改要求后生成", "success");
  }, [maskSession, assets, connections, updateNodeData, checkpoint, setNodes, setEdges, scheduleSave, setSelectedId, showToast]);

  const updateMediaAspectRatio = useCallback(
    (nodeId: string, ratio: number) => {
      if (!instanceActive.current || saveSuspended.current) return;
      if (!Number.isFinite(ratio) || ratio <= 0) return;
      setNodes((current) => {
        let changed = false;
        let next = current.map((node) => {
          if (node.id !== nodeId) return node;
          const previous = node.data.mediaAspectRatio;
          const width = nodeDimensions(node).width;
          const nextHeight =
            node.data.generatedResult === true
              ? width / ratio
              : node.data.nodeType === "asset-input"
                ? Math.min(760, Math.max(230, width / ratio + 82))
                : nodeDimensions(node).height;
          const ratioChanged =
            typeof previous !== "number" || Math.abs(previous - ratio) >= 0.001;
          const heightChanged =
            Math.abs(nodeDimensions(node).height - nextHeight) >= 0.5;
          if (!ratioChanged && !heightChanged) return node;
          changed = true;
          return {
            ...node,
            ...(node.data.generatedResult === true ||
            node.data.nodeType === "asset-input"
              ? { style: { ...node.style, width, height: nextHeight } }
              : {}),
            data: { ...node.data, mediaAspectRatio: ratio },
          };
        });
        if (changed) {
          next = repairImportedNodes(next, importBatchesRef.current, nodeId);
          scheduleSave(next, useCanvasStore.getState().edges);
        }
        return changed ? next : current;
      });
    },
    [scheduleSave, setNodes],
  );

  const applyRunSnapshot = useCallback(
    (snapshot: RunSnapshot, pendingRequestId?: string) => {
      if (!instanceActive.current || saveSuspended.current || snapshot.run.canvasId !== activeProjectIdRef.current) return;
      snapshot = reconcileRunSnapshot(latestRunSnapshots.current.get(snapshot.run.id), snapshot);
      latestRunSnapshots.current.set(snapshot.run.id, snapshot);
      setRunReadings(current => updateCanvasReadings(current, snapshot));
      if (terminalRunStatuses.has(snapshot.run.status)) {
        const supplierIds = new Set(snapshot.nodes.flatMap(node => {
          const connection = connections.find(item => item.id === node.request?.connectionId);
          return typeof connection?.config.supplierId === "string" ? [connection.config.supplierId] : [];
        }));
        supplierIds.forEach(id => refreshSupplierAccountAfterRun(id, snapshot.run.id));
      }
      try { linkSubmission(snapshot.run.canvasId, pendingRequestId ?? snapshot.run.clientRequestId, snapshot.run.id); } catch { /* Existing journal remains recoverable. */ }
      const rejectedConnections = new Set(
        snapshot.nodes.flatMap((node) =>
          node.request?.provider === "weai" &&
          typeof node.request.connectionId === "string" &&
          /Unknown model:/iu.test(node.errorJson?.providerMessage ?? "")
            ? [node.request.connectionId]
            : [],
        ),
      );
      if (rejectedConnections.size > 0) {
        for (const connectionId of rejectedConnections)
          invalidateModelCache(connectionId);
        setModelScanRevision((current) => current + 1);
      }
      setNodeRunStatuses((current) => {
        const next = new Map(current);
        for (const node of snapshot.nodes) {
          const latestAt = latestNodeRunAt.current.get(node.nodeId);
          if (latestAt && latestAt > snapshot.run.createdAt) continue;
          latestNodeRunAt.current.set(node.nodeId, snapshot.run.createdAt);
          next.set(node.nodeId, node.status as NodeRunStatus);
        }
        return next;
      });
      setNodeRunPresentation(current => {
        const next = new Map(current);
        for (const node of snapshot.nodes) {
          if ((current.get(node.nodeId)?.startedAt ?? "") > snapshot.run.createdAt) continue;
          next.set(node.nodeId, { startedAt: snapshot.run.createdAt, error: node.errorJson ?? undefined,
            identity: { runId: snapshot.run.id, requestId: snapshot.run.clientRequestId ?? pendingRequestId },
            evidence: { taskId: node.taskEvidence?.taskId, providerTaskStatus: node.taskEvidence?.status, recoveryAction: node.recoveryAction } });
        }
        return next;
      });
      const state = useCanvasStore.getState();
      const projected = projectRunSnapshot({ schemaVersion: 1, nodes: state.nodes, edges: state.edges, viewport: state.viewport, drawings: state.drawings }, snapshot, connections, runProjectionRules, pendingRequestId);
      const nextNodes = projected.nodes, nextEdges = projected.edges;
      const changed = nextNodes !== state.nodes || nextEdges !== state.edges;
      if (!changed) return;
      useCanvasStore.setState({ nodes: nextNodes, edges: nextEdges });
      graphRef.current = { nodes: nextNodes, edges: nextEdges };
      scheduleSave(nextNodes, nextEdges, state.viewport);
    },
    [connections, scheduleSave],
  );

  const stopRunSubscription = useCallback((runId?: string) => {
    if (runId) {
      eventSources.current.get(runId)?.close();
      eventSources.current.delete(runId);
      const submissionKey = runSubmissionKeys.current.get(runId);
      if (submissionKey) {
        runSubmissionKeys.current.delete(runId);
        activeRunKeys.current.delete(submissionKey);
        activeRunSources.current.delete(submissionKey);
      }
    } else {
      for (const stream of eventSources.current.values()) stream.close();
      eventSources.current.clear();
      for (const submissionKey of runSubmissionKeys.current.values()) {
        activeRunKeys.current.delete(submissionKey);
        activeRunSources.current.delete(submissionKey);
      }
      runSubmissionKeys.current.clear();
    }
    setBusy(activeRunKeys.current.size > 0 || eventSources.current.size > 0);
  }, []);

  const subscribeToRun = useCallback(
    (runId: string, submissionKey?: string) => {
      if (!instanceActive.current) return;
      stopRunSubscription(runId);
      setBusy(true);
      const stream = new EventSource(
        `/api/runs/${encodeURIComponent(runId)}/events`,
      );
      eventSources.current.set(runId, stream);
      if (submissionKey) runSubmissionKeys.current.set(runId, submissionKey);
      let refreshing = false;
      let refreshAgain = false;
      const isActive = () => eventSources.current.get(runId) === stream;
      const refresh = () => {
        if (!isActive()) return;
        if (refreshing) {
          refreshAgain = true;
          return;
        }
        refreshing = true;
        void fetchRun(runId)
          .then((snapshot) => {
            if (!isActive()) return;
            applyRunSnapshot(snapshot, snapshot.run.clientRequestId);
            const current = latestRunSnapshots.current.get(snapshot.run.id) ?? snapshot;
            if (terminalRunStatuses.has(current.run.status)) {
              stopRunSubscription(runId);
              void refreshAssets(current.nodes.flatMap(node => node.outputAssetIds));
            }
          })
          .catch(() => undefined)
          .finally(() => {
            refreshing = false;
            if (refreshAgain && isActive()) {
              refreshAgain = false;
              refresh();
            }
          });
      };
      stream.onmessage = refresh;
      // EventSource reconnects itself; polling the snapshot here also catches a
      // terminal state when the final event was lost during a network change.
      stream.onerror = refresh;
    },
    [applyRunSnapshot, refreshAssets, stopRunSubscription],
  );

  useEffect(() => {
    if (!canvasId) return;
    let cancelled = false;
    let reconciling = false;
    let reconcileAgain = false;
    let lastReconcileFailed = false;
    const reconcileRuns = () => {
      if (reconciling) {
        reconcileAgain = true;
        return;
      }
      reconciling = true;
      const stateBeforeFetch = useCanvasStore.getState();
      const visibleRunIdsBeforeFetch = stateBeforeFetch.nodes.flatMap((node) =>
        node.data.generatedResult === true &&
        typeof node.data.generatedFromRunId === "string"
          ? [node.data.generatedFromRunId]
          : [],
      );
      const visibleRequestIdsBeforeFetch = stateBeforeFetch.nodes.flatMap(
        (node) => {
          if (
            node.data.generatedResult !== true ||
            !needsTaskReconciliation(node.data) ||
            typeof node.data.generatedPendingRequestId !== "string"
          )
            return [];
          return [node.data.generatedPendingRequestId];
        },
      );
      const submittingAtFetchStart = new Set(submittingRequestIds.current);
      // An empty graph has no run state to reconcile. Calling `/api/runs`
      // without identifiers falls back to the complete run history, which can
      // be very large and used to make a fresh canvas look frozen on startup.
      if (
        visibleRunIdsBeforeFetch.length === 0 &&
        visibleRequestIdsBeforeFetch.length === 0 &&
        eventSources.current.size === 0
      ) {
        reconciling = false;
        reconcileAgain = false;
        lastReconcileFailed = false;
        setRunSyncError(false);
        return;
      }
      void fetchVisibleRuns(
        canvasId,
        [...visibleRunIdsBeforeFetch, ...eventSources.current.keys()],
        visibleRequestIdsBeforeFetch,
      )
        .then((runs) => {
          if (cancelled) return;
          lastReconcileFailed = false;
          setRunSyncError(false);
          const state = useCanvasStore.getState();
          const visibleRunIds = new Set(
            state.nodes.flatMap((node) =>
              node.data.generatedResult === true &&
              typeof node.data.generatedFromRunId === "string"
                ? [node.data.generatedFromRunId]
                : [],
            ),
          );
          const visibleRequestIds = new Set(
            state.nodes.flatMap((node) =>
              node.data.generatedResult === true &&
              needsTaskReconciliation(node.data) &&
              typeof node.data.generatedPendingRequestId === "string"
                ? [node.data.generatedPendingRequestId]
                : [],
            ),
          );
          const visibleSnapshots = runs.filter(
            (snapshot) =>
              visibleRunIds.has(snapshot.run.id) ||
              visibleRequestIds.has(snapshot.run.clientRequestId ?? ""),
          );
          const matchedRequestIds = new Set(
            runs.flatMap((snapshot) =>
              typeof snapshot.run.clientRequestId === "string"
                ? [snapshot.run.clientRequestId]
                : [],
            ),
          );
          const orphanedRequestIds = new Set(
            [...visibleRequestIds].filter((requestId) => {
              // A placeholder added while this lookup was in flight has not
              // been queried yet; absence is not an authoritative result.
              if (!visibleRequestIdsBeforeFetch.includes(requestId)) return false;
              const pendingNode = state.nodes.find(
                (node) =>
                  node.data.generatedResult === true &&
                  node.data.generatedPendingRequestId === requestId,
              );
              if (readSubmissions(canvasId).some((record) => record.requestId === requestId)) return false;
              if (pendingNode?.data.generatedError && typeof pendingNode.data.generatedError === "object" && pendingNode.data.generatedError.code === "SUBMISSION_RESULT_UNKNOWN") return false;
              return shouldMarkPendingRunMissing({
                requestId,
                generatedCreatedAt: pendingNode?.data.generatedCreatedAt,
                matchedRequestIds,
                submittingAtFetchStart,
                submittingNow: submittingRequestIds.current,
              });
            }),
          );
          if (orphanedRequestIds.size > 0) {
            let orphanedChanged = false;
            const recoveredNodes = state.nodes.map((node) => {
              const requestId = node.data.generatedPendingRequestId;
              if (
                typeof requestId !== "string" ||
                !orphanedRequestIds.has(requestId)
              ) {
                return node;
              }
              orphanedChanged = true;
              return {
                ...node,
                data: {
                  ...node.data,
                  generatedStatus: "failed" as const,
                  // A missing local submission is terminal. Keeping the
                  // request id makes the five-second reconciliation loop
                  // treat the same failed placeholder as pending forever and
                  // schedule an identical autosave on every pass.
                  generatedPendingRequestId: undefined,
                  generatedError: {
                    message:
                      "本地没有找到对应运行，任务未提交到供应商，不会继续生成或扣费。可以点击再次运行。",
                    type: "local_submission_missing",
                    code: "LOCAL_RUN_NOT_CREATED",
                  },
                },
              };
            });
            if (orphanedChanged) {
              const recoveredEdges = syncGeneratedResultEdges(
                recoveredNodes,
                state.edges,
              );
              useCanvasStore.setState({
                nodes: recoveredNodes,
                edges: recoveredEdges,
              });
              graphRef.current = {
                nodes: recoveredNodes,
                edges: recoveredEdges,
              };
              scheduleSave(recoveredNodes, recoveredEdges, state.viewport);
            }
          }
          // Only reconcile runs that already have a materialized result or a
          // live placeholder in this graph. Historical runs are kept in the
          // history modal; materializing the newest historical run here would
          // resurrect stale results after a reset or a concurrent edit.
          // Apply oldest first so every visible placeholder is reconciled while
          // the newest run remains the status shown in the bottom bar. Passing
          // the client request id is essential after a reload: placeholders do
          // not have a provider run id until the first snapshot is reconciled.
          for (const snapshot of [...visibleSnapshots].reverse()) {
            applyRunSnapshot(snapshot, snapshot.run.clientRequestId);
          }

          for (const snapshot of runs) {
            const current = latestRunSnapshots.current.get(snapshot.run.id) ?? snapshot;
            if (terminalRunStatuses.has(current.run.status)) {
              if (eventSources.current.has(snapshot.run.id))
                stopRunSubscription(snapshot.run.id);
              continue;
            }
            if ((visibleRunIds.has(snapshot.run.id) || visibleRequestIds.has(snapshot.run.clientRequestId ?? "")) &&
              !eventSources.current.has(snapshot.run.id))
              subscribeToRun(snapshot.run.id);
          }
          // Missing responses (or runs created during this lookup) do not
          // prove completion. Only a terminal snapshot closes a subscription.
        })
        .catch(() => {
          if (cancelled) return;
          lastReconcileFailed = true;
          setRunSyncError(true);
        })
        .finally(() => {
          reconciling = false;
          if (reconcileAgain && !cancelled) {
            reconcileAgain = false;
            reconcileRuns();
          }
        });
    };
    const reconcileIfVisible = () => {
      if (document.visibilityState === "visible") reconcileRuns();
    };
    const reconcilePending = window.setInterval(() => {
      const hasPendingResult = useCanvasStore
        .getState()
          .nodes.some(
            (node) =>
              node.data.generatedResult === true &&
              (needsTaskReconciliation(node.data) ||
                (typeof node.data.generatedFromRunId === "string" &&
                  isPendingGeneratedResultStatus(node.data.generatedStatus))),
          );
      if (hasPendingResult || eventSources.current.size > 0 || lastReconcileFailed) reconcileRuns();
    }, 5_000);

    reconcileRuns();
    window.addEventListener("focus", reconcileRuns);
    window.addEventListener("canvas-reconcile-tasks", reconcileRuns);
    document.addEventListener("visibilitychange", reconcileIfVisible);
    return () => {
      cancelled = true;
      window.clearInterval(reconcilePending);
      window.removeEventListener("focus", reconcileRuns);
      window.removeEventListener("canvas-reconcile-tasks", reconcileRuns);
      document.removeEventListener("visibilitychange", reconcileIfVisible);
      stopRunSubscription();
    };
  }, [
    applyRunSnapshot,
    canvasId,
    scheduleSave,
    stopRunSubscription,
    subscribeToRun,
  ]);

  const validateRunMediaInputs = useCallback(
    async (
      nodeId: string | undefined,
      scope: "node" | "downstream" | "all",
      state: { nodes: CanvasNode[]; edges: CanvasEdge[] },
    ): Promise<string | null> => {
      const candidates = generationNodesForRun(
        state.nodes,
        state.edges,
        nodeId,
        scope,
      );
      const cyberScans = new Map<string, Promise<ModelDescriptor[]>>();
      const runCandidateIds = new Set(selectRunNodeIds(state as unknown as WorkflowGraph, scope, nodeId));
      const plannedInputs = indexOperationInputs(state, assets, runCandidateIds);
      // Check the complete requested scope before any inventory refresh or run
      // submission. Connecting a reference must not turn a known mismatch into
      // a supplier request, even when "run all" contains another valid node.
      for (const node of candidates) {
        const connection = connections.find(item => item.id === node.data.connectionId);
        const knownModel = modelDescriptorForSavedSelectionOrDefault(
          modelOptionsForNode(node, connections, connectionModels), node.data.model, node.data.parameters,
        ) ?? (connection ? modelDescriptorForSavedSelection(modelDescriptorsForConnection(connection), node.data.model) : null);
        const problem = plannedInputs.topazSourceProblem(knownModel, node) ??
          operationProblem(node.data.nodeType ?? "", plannedInputs.hasImage(node), knownModel) ??
          generationParameterProblem(node, knownModel, plannedInputs);
        if (problem) return `${node.data.label}：${problem}`;
      }
      for (const node of candidates) {
        let freshlyScannedModels: ModelDescriptor[] | null = null;
        if (node.data.provider !== "fake") {
          const connectionId =
            typeof node.data.connectionId === "string"
              ? node.data.connectionId
              : "";
          const connection = connections.find(
            (item) => item.id === connectionId,
          );
          if (
            !connection ||
            providerConnectionUsage(connection) === "disabled" ||
            !connectionIsConfigured(connection)
          ) {
            if (connection?.provider === "cli") return `${node.data.label}：${cliStatusLabel(connection)}，请在“个人 AI 网站”中检测连接并同步模型与参数`;
            const group = connection
              ? providerConnectionGroup(connection)
              : "当前";
            return `${node.data.label}：${group} 群组的 API Key 未配置或不可用，请先在 API 设置中填写该群组自己的 Key`;
          }
          if (connection.config.preset === "cyberafei-api") {
            let scan = cyberScans.get(connection.id);
            if (!scan) {
              scan = prepareModelsForRun(connection.id);
              cyberScans.set(connection.id, scan);
            }
            try {
              freshlyScannedModels = await scan;
            } catch (error) {
              return `${node.data.label}：赛博阿飞分组模型扫描失败，已停止本次付费提交（${
                error instanceof Error ? error.message : "请稍后重试"
              }）`;
            }
            if (freshlyScannedModels.length === 0)
              return `${node.data.label}：当前赛博阿飞分组 Key 未扫描到可运行模型，已停止本次付费提交`;
            if (
              typeof node.data.model === "string" &&
              node.data.model.trim() &&
              !freshlyScannedModels.some(
                (model) => model.id === node.data.model,
              )
            )
              return `${node.data.label}：模型 ${node.data.model} 不在当前分组 Key 的最新扫描结果中，已停止本次付费提交`;
          }
          if (connectionModels.connectionId === connection.id && connectionModels.failed)
            return `${node.data.label}：模型列表读取失败，请刷新模型后重试`;
          const inventory = connectionModels.connectionId === connection.id &&
            connectionModels.authoritative && !connectionModels.loading
            ? { ...connection.config, modelScanStatus: connectionModels.scanStatus === "stale" ? "failed" : connectionModels.scanStatus ?? "live",
              modelScanComplete: connectionModels.complete, modelCatalogModels: connectionModels.items,
              scannedModelIds: connectionModels.items.map(item => item.id) }
            : connection.config;
          const unavailable = connection.provider === "cli" ? null : savedModelAvailabilityError(inventory, node.data.model);
          if (unavailable) return `${node.data.label}：${unavailable}`;
        }
        const options =
          freshlyScannedModels ??
          modelOptionsForNode(node, connections, connectionModels);
        const savedConnection = connections.find((item) => item.id === node.data.connectionId);
        // A pending inventory request must not erase known media restrictions.
        // This fallback only validates inputs; it never authorizes a model for execution.
        const model =
          modelDescriptorForSavedSelectionOrDefault(
            options,
            node.data.model,
            node.data.parameters as
              Readonly<Record<string, unknown>> | undefined,
          ) ?? (savedConnection
            ? modelDescriptorForSavedSelection(modelDescriptorsForConnection(savedConnection), node.data.model)
            : null);
        const linked = directLinkedAssetsForNode(
          node.id,
          state.nodes,
          state.edges,
          assets,
        );
        const imageOperation = linked.some(asset => asset.kind === "image") ? "image.edit" : "image.generate";
        const operationMismatch = plannedInputs.topazSourceProblem(model, node) ??
          operationProblem(node.data.nodeType ?? "", plannedInputs.hasImage(node), model) ??
          (freshlyScannedModels && generationParameterProblem(node, model, plannedInputs));
        if (operationMismatch) return `${node.data.label}：${operationMismatch}`;
        const imageCapabilities = savedConnection && node.data.nodeType === "image-generation"
          ? getImageEditingCapabilities(savedConnection, node.data.model ?? "", node.data.parameters, imageOperation) : undefined;
        if (node.data.nodeType === "image-generation" && savedConnection?.provider !== "cli" &&
            node.data.parameters?.background === "transparent" && !imageCapabilities?.transparent)
          return `${node.data.label}：${imageCapabilities?.transparency?.note ?? "当前连接、分组及完整型号的透明请求资料尚未确认。"} 可选择普通模式；已保存参数继续保留。`;
        if (typeof node.data.parameters?.maskAssetId === "string") {
          if (!savedConnection || !getImageEditingCapabilities(savedConnection, node.data.model ?? "", node.data.parameters, "image.edit").mask)
            return `${node.data.label}：当前模型不支持蒙版编辑，请选择支持局部重绘的模型，或手动移除蒙版`;
          if (linked.filter(asset => asset.kind === "image")[0]?.id !== node.data.parameters.maskSourceAssetId)
            return `${node.data.label}：蒙版对应的原图已改变，请重新绘制蒙版`;
        }
        if (savedConnection?.provider === "cli") {
          if (!model || !options.some(option => option.id === node.data.model)) return `${node.data.label}：所选模型不在当前 CLI 目录中，请同步模型或重新选择`;
          const validation = validateModelParameters(model, node.data.parameters ?? {}, cliOperationForNode(node.data.nodeType as "image-generation" | "video-generation" | "music-generation", linked.some(asset => asset.kind === "image")));
          if (!validation.valid) return `${node.data.label}：${validation.issues.map(issue => issue.message).join("；")}`;
        }
        const immediate = validateLinkedMediaInputs(
          model,
          linked,
          linkedAssetDurationsRef.current,
        );
        if (immediate.length > 0) return `${node.data.label}：${immediate[0]}`;
        if (savedConnection && connectionRequiresAuthoritativeModelScan(savedConnection) && options.length === 0)
          return `${node.data.label}：当前连接尚未确认可用模型，请等待扫描完成或刷新模型后重试`;

        const needsDuration = linked.filter(
          (asset) =>
            (asset.kind === "video" &&
              (model?.limits?.maxInputVideoDurationSeconds !== undefined ||
                model?.limits?.maxTotalInputVideoDurationSeconds !==
                  undefined)) ||
            (asset.kind === "audio" &&
              model?.limits?.maxInputAudioDurationSeconds !== undefined),
        );
        const results = await Promise.all(
          needsDuration.map(async (asset) => ({
            asset,
            seconds: await loadLinkedAssetDuration(asset),
          })),
        );
        const failures = { ...durationReadFailures };
        for (const result of results) {
          if (result.seconds === undefined) failures[result.asset.id] = true;
          else delete failures[result.asset.id];
        }
        const warnings = validateLinkedMediaInputs(
          model,
          linked,
          linkedAssetDurationsRef.current,
          failures,
        );
        if (warnings.length > 0) return `${node.data.label}：${warnings[0]}`;
      }
      return null;
    },
    [
      assets,
      connectionModels,
      connections,
      durationReadFailures,
      loadLinkedAssetDuration,
    ],
  );

  const runNode = useCallback(
    async (
      nodeId: string | undefined,
      scope: RunScope = "node",
      retryResultNodeId?: string,
    ) => {
      if (!canvasId) return;
      flushPendingEditorEdits();
      finishEditRef.current();
      const runRequest: RunRequestKey = {
        nodeId,
        scope,
      };
      const currentState = useCanvasStore.getState();
      const sourceIds = new Set(
        generationNodesForRun(
          currentState.nodes,
          currentState.edges,
          nodeId,
          scope,
        ).map((source) => source.id),
      );
      const prepareGraph = (state: typeof currentState) => {
        const normalizedNodes = state.nodes.map((node) => sourceIds.has(node.id)
          ? normalizeGenerationNodeForRun(node, connections, connectionModels) : node);
        const normalizedEdges = filterEdgesToKnownPorts(normalizedNodes, state.edges);
        return { nodes: normalizedNodes, edges: normalizedEdges,
          graph: serializableGraph(normalizedNodes, normalizedEdges, state.viewport, state.drawings) };
      };
      let clickedFingerprint: string;
      try { clickedFingerprint = runFingerprint(prepareGraph(currentState).graph as unknown as WorkflowGraph, runRequest); }
      catch { showToast("无法确认运行范围，请检查节点和连线，本次未提交、未产生费用"); return; }
      const pendingReferences = pendingAssetReferencesForRun(
        currentState.nodes,
        currentState.edges,
        nodeId,
        scope,
      );
      if (pendingReferences.length > 0) {
        showToast("参考素材仍在导入，请等待素材导入完成后再运行");
        return;
      }
      const requestKey = runRequestKey(runRequest);
      const independentGeneration = scope === "node" && currentState.nodes.some(
        node => node.id === nodeId && ["image-generation", "video-generation", "music-generation"].includes(String(node.data.nodeType)),
      );
      // Each accepted click has its own subscription/lock, even on one source.
      const requestId = crypto.randomUUID();
      const submissionKey = `${requestKey}:${requestId}`;
      const overlapsActiveSubmission = [
        ...activeRunSources.current.values(),
      ].some((activeSources) =>
        [...sourceIds].some((sourceId) => activeSources.has(sourceId)),
      );
      const hasVisibleActiveRun = currentState.nodes.some(
        (node) =>
          node.data.generatedResult === true &&
          typeof node.data.generatedFromNodeId === "string" &&
          sourceIds.has(node.data.generatedFromNodeId) &&
          [
            "blocked",
            "queued",
            "submitting",
            "running",
            "archiving",
            "cancel_requested",
          ].includes(String(node.data.generatedStatus)),
      );
      if (
        pendingSubmissionKeys.current.has(requestKey) ||
        (!independentGeneration && (overlapsActiveSubmission || hasVisibleActiveRun))
      ) {
        showToast(pendingSubmissionKeys.current.has(requestKey)
          ? "任务正在提交，提交完成后可继续生成"
          : "所选范围已有任务在运行，可点击单个生成节点再创建独立任务");
        return;
      }
      const unresolvedCount = currentState.nodes.filter(
        (node) =>
          node.data.generatedResult === true &&
          node.data.generatedStatus === "needs_attention" &&
          typeof node.data.generatedFromNodeId === "string" &&
          sourceIds.has(node.data.generatedFromNodeId),
      ).length;
      if (
        unresolvedCount > 0 &&
        !window.confirm(
          `当前范围还有 ${unresolvedCount} 个“提交结果未知”的付费任务，供应商可能已经接单或扣费。\n\n请先在供应商后台核对。只有确认不需要追回这些任务时，才继续创建新的付费运行。\n\n确认已经核对并继续吗？`,
        )
      ) {
        showToast("已取消提交，请先核对供应商任务与扣费记录");
        return;
      }
      activeRunKeys.current.add(submissionKey);
      pendingSubmissionKeys.current.add(requestKey);
      activeRunSources.current.set(submissionKey, sourceIds);
      setBusy(true);
      let holdSubmissionUntilTerminal = false;
      let submissionAccepted = false;
      try {
        const mediaValidationError = await validateRunMediaInputs(
          nodeId,
          scope,
          currentState,
        );
        if (!instanceActive.current) return;
        flushPendingEditorEdits();
        finishEditRef.current();
        const latestState = useCanvasStore.getState();
        const prepared = prepareGraph(latestState);
        let latestFingerprint: string | undefined;
        try { latestFingerprint = runFingerprint(prepared.graph as unknown as WorkflowGraph, runRequest); }
        catch { /* Removing a dependency or introducing an invalid graph rejects the run. */ }
        if (clickedFingerprint !== latestFingerprint) {
          showToast(canvasChangedBeforeRunMessage);
          return;
        }
        if (mediaValidationError) {
          showToast(mediaValidationError);
          return;
        }
        submittingRequestIds.current.add(requestId);
        let submissionAttempted = false;
        try {
          if (saveTimer.current) {
            clearTimeout(saveTimer.current);
            saveTimer.current = null;
          }
          pendingSave.current = null;
          geometryCheckpoints.take();
          const state = useCanvasStore.getState();
          const normalizedNodes = prepared.nodes;
          const normalizedEdges = prepared.edges;
          const savePromise = saveCanvasForRun(() => saveRequest(
            {
              canvasId,
              graph: prepared.graph,
              title: state.title,
            },
            false,
          ), runRequest, clickedFingerprint);
          const pendingNodes = createPendingGeneratedResults(
            normalizedNodes,
            normalizedEdges,
            nodeId,
            scope,
            requestId,
            retryResultNodeId,
          );
          const pendingEdges = syncGeneratedResultEdges(
            pendingNodes,
            normalizedEdges,
          );
          if (pendingNodes !== state.nodes || pendingEdges !== state.edges) {
            useCanvasStore.setState({
              nodes: pendingNodes,
              edges: pendingEdges,
            });
            graphRef.current = { nodes: pendingNodes, edges: pendingEdges };
          }
          const expectedRevision = await savePromise;
          if (!instanceActive.current) return;
          rememberSubmission(canvasId, requestId, pendingNodes.map(serializableNode));
          submissionAttempted = true;
          const snapshot = await createRun({
            canvasId,
            expectedRevision,
            runFingerprint: clickedFingerprint,
            clientRequestId: requestId,
            ...(nodeId ? { nodeId } : {}),
            scope,
          });
          submissionAccepted = true;
          if (!instanceActive.current) return;
          applyRunSnapshot(snapshot, requestId);
          if (terminalRunStatuses.has(snapshot.run.status)) {
            void refreshAssets(snapshot.nodes.flatMap(node => node.outputAssetIds));
          } else {
            subscribeToRun(snapshot.run.id, submissionKey);
            holdSubmissionUntilTerminal = true;
          }
        } catch (error) {
          if (!instanceActive.current) return;
          const message = error instanceof Error ? error.message : "运行失败";
          const submissionUnknown =
            submissionAttempted &&
            (error instanceof TypeError ||
              (error instanceof DOMException && error.name === "AbortError"));
          if (!submissionUnknown) { try { forgetSubmission(canvasId, requestId); } catch { /* Retain a conservative recovery record. */ } }
          const state = useCanvasStore.getState();
          let pendingChanged = false;
          const failedNodes = state.nodes.map((node) => {
            if (node.data.generatedPendingRequestId !== requestId) return node;
            pendingChanged = true;
            return {
              ...node,
              data: {
                ...node.data,
                generatedStatus: submissionUnknown
                  ? ("needs_attention" as const)
                  : ("failed" as const),
                generatedError: submissionUnknown
                  ? {
                      message:
                        "提交运行时连接中断，无法确认服务端是否已创建任务。请先在运行记录或供应商后台核对，避免重复扣费。",
                      type: "network_connection_error",
                      code: "SUBMISSION_RESULT_UNKNOWN",
                      providerMessage: message,
                    }
                  : message,
                ...(submissionUnknown
                  ? {}
                  : { generatedPendingRequestId: undefined }),
              },
            };
          });
          if (pendingChanged) {
            const failedEdges = syncGeneratedResultEdges(
              failedNodes,
              state.edges,
            );
            useCanvasStore.setState({
              nodes: failedNodes,
              edges: failedEdges,
            });
            graphRef.current = { nodes: failedNodes, edges: failedEdges };
            scheduleSave(failedNodes, failedEdges, state.viewport);
          }
          showToast(
            submissionUnknown
              ? "提交结果未知，请先核对运行记录，暂勿重复生成"
              : message,
          );
        } finally {
          submittingRequestIds.current.delete(requestId);
        }
      } finally {
        pendingSubmissionKeys.current.delete(requestKey);
        if (!holdSubmissionUntilTerminal) {
          activeRunKeys.current.delete(submissionKey);
          activeRunSources.current.delete(submissionKey);
        }
        setBusy(
          activeRunKeys.current.size > 0 || eventSources.current.size > 0,
        );
      }
      return submissionAccepted;
    },
    [
      canvasId,
      refreshAssets,
      showToast,
      applyRunSnapshot,
      subscribeToRun,
      saveRequest,
      scheduleSave,
      validateRunMediaInputs,
      geometryCheckpoints,
      connectionModels,
      connections,
    ],
  );

  const runAll = useCallback(() => {
    void runNode(undefined, "all");
  }, [runNode]);

  const createGraphicDesign = useCallback(async (input: {
    brief: GraphicDesignBrief;
    modelKey: string;
    generate: boolean;
  }) => {
    if (preparingGraphicDesign.current) throw new Error("设计任务正在准备，请稍候");
    if (!canvasId || initialization.status !== "ready") throw new Error("画布尚未加载完成");
    if (saveConflictRef.current || saveSuspended.current) throw new Error("请先处理画布保存冲突，再创建设计");
    const option = getGraphicDesignModels().find((item) => item.key === input.modelKey);
    if (!option) throw new Error("所选图片模型当前不可用，请重新选择或检查 API 设置");
    const targetCanvasId = canvasId;
    preparingGraphicDesign.current = true;
    try {
      const usesAssets = input.brief.references.length > 0 || (input.brief.customerImageAssetIds?.length ?? 0) > 0;
      const designAssets = usesAssets ? await fetchAssetsByIds(collectReferencedAssetIds({ nodes: [{ data: { graphicDesignBrief: input.brief } }] })) : assets;
      if (!instanceActive.current || activeProjectIdRef.current !== targetCanvasId) throw new Error("画布已切换，请在当前画布重新创建设计");
      if (saveConflictRef.current || saveSuspended.current) throw new Error("请先处理画布保存冲突，再创建设计");
      if (usesAssets) receiveAssets(designAssets);
      flushPendingEditorEdits();
      finishEditRef.current();
      const state = useCanvasStore.getState();
      const draft = createGraphicDesignDraft({
        brief: input.brief,
        connection: { id: option.connectionId, provider: option.provider },
        model: option.model,
        assets: designAssets,
        position: { x: 0, y: 0 },
      });
      const width = Math.max(...draft.nodes.map((node) => node.position.x + nodeDimensions(node).width));
      const height = Math.max(...draft.nodes.map((node) => node.position.y + nodeDimensions(node).height));
      const center = reactFlowRef.current?.screenToFlowPosition({ x: window.innerWidth / 2 - 300, y: window.innerHeight / 2 - 150 }) ?? { x: 360, y: 220 };
      const position = closestAvailableVerticalPosition(
        { id: "graphic-design-placement", position: center, width, height: 0 },
        { width, height },
        state.nodes.map((node) => ({ id: node.id, position: node.position, ...nodeDimensions(node) })),
      );
      const generationId = draft.generationNodeIds[0]!;
      const placedNodes = draft.nodes.map((node) => ({
        ...node,
        position: { x: node.position.x + position.x, y: node.position.y + position.y },
        selected: node.id === generationId,
      }));
      checkpoint(true);
      const nextNodes = [...state.nodes.map((node) => ({ ...node, selected: false })), ...placedNodes];
      const nextEdges = [...state.edges, ...draft.edges];
      setNodes(nextNodes);
      setEdges(nextEdges);
      graphRef.current = { nodes: nextNodes, edges: nextEdges };
      scheduleSave(nextNodes, nextEdges);
      setSelectedId(generationId);
      if (input.generate) {
        // Submit only this batch; existing image and video nodes remain outside its run scopes.
        let accepted = 0;
        for (const id of draft.generationNodeIds) {
          if (!instanceActive.current || activeProjectIdRef.current !== targetCanvasId) break;
          if (await runNode(id, "node")) accepted += 1;
        }
        if (accepted < draft.generationNodeIds.length && instanceActive.current && activeProjectIdRef.current === targetCanvasId) {
          showToast(`本次 ${draft.generationNodeIds.length} 个方案中 ${accepted} 个已提交，其余请查看画布提示；提交结果未知时先核对运行记录`, "error");
        }
      } else {
        showToast(`已放入 ${draft.generationNodeIds.length} 个设计方案，可在画布中修改后生成`, "success");
      }
      if (instanceActive.current && activeProjectIdRef.current === targetCanvasId) {
        setGraphicDesignSession(null);
        requestAnimationFrame(() => {
          if (instanceActive.current && activeProjectIdRef.current === targetCanvasId) {
            void reactFlowRef.current?.fitView({ nodes: placedNodes.map(({ id }) => ({ id })), padding: 0.25, maxZoom: 1 });
          }
        });
      }
    } finally {
      preparingGraphicDesign.current = false;
    }
  }, [assets, canvasId, checkpoint, getGraphicDesignModels, initialization.status, runNode, scheduleSave, setEdges, setNodes, setSelectedId, showToast, receiveAssets]);

  const uploadGraphicDesignAsset = useCallback(async (file: File) => {
    const asset = await uploadAsset(file);
    if (asset.kind !== "image") throw new Error("平面设计参考素材需要是图片");
    setAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
    return asset;
  }, []);

  const reuseResultPrompt = useCallback(async (resultNodeId: string) => {
    if (preparingPromptReuse.current || !instanceActive.current || saveSuspended.current) return;
    const result = useCanvasStore.getState().nodes.find((node) => node.id === resultNodeId);
    if (!result?.data.generatedResult || (result.data.assetKind !== "image" && result.data.assetKind !== "video")) return;
    if (saveConflictRef.current) {
      showToast("请先处理画布保存冲突，再复用提示词", "error");
      return;
    }
    preparingPromptReuse.current = true;
    const targetCanvasId = activeProjectIdRef.current;
    try {
      let prompt = resultPrompt({ ...result.data, assets }, result.data.generatedDetails ?? {});
      let configuration = resultGenerationConfiguration(result.data);
      // Older canvas snapshots omitted some parameters. Prefer the actual run,
      // while allowing saved results to work when that run is no longer available.
      if (result.data.generatedFromRunId) {
        try {
          const snapshot = await fetchRun(result.data.generatedFromRunId, {
            details: true, signal: AbortSignal.timeout(12_000),
          });
          const source = snapshot.nodes.find((node) =>
            result.data.assetId ? node.outputAssetIds.includes(result.data.assetId)
              : node.nodeId === result.data.generatedFromNodeId,
          );
          prompt = source?.request?.prompt ?? prompt;
          configuration = resultGenerationConfiguration(result.data, source?.request);
        } catch (error) {
          if (prompt === undefined || !configuration) throw error;
        }
      }
      if (!instanceActive.current || saveSuspended.current || saveConflictRef.current ||
        activeProjectIdRef.current !== targetCanvasId) return;
      if (!prompt?.trim()) {
        showToast("这张结果没有保存可复用的提示词", "error");
        return;
      }
      if (!configuration) {
        showToast("这张结果缺少原供应商、模型或生成参数，无法完整复用", "error");
        return;
      }
      flushPendingEditorEdits();
      finishEditRef.current();
      const state = useCanvasStore.getState();
      const currentResult = state.nodes.find((node) => node.id === resultNodeId);
      if (!currentResult) return;
      const kind = result.data.assetKind === "video" ? "video-generation" : "image-generation";
      const base = createNode(kind, generatedResultPosition(currentResult, 420, 210, state.nodes));
      const node: CanvasNode = {
        ...base,
        data: { ...base.data, ...configuration, parts: [{ type: "text", text: prompt }] },
      };
      const model = modelDescriptorForSavedSelection(
        modelOptionsForNode(node, connections, connectionModels),
        node.data.model,
        node.data.parameters,
      );
      node.data.inputs = generationInputsForModel(kind, model, node.data.inputs);
      node.selected = true;
      const maskSourceId = configuration.parameters?.maskSourceAssetId;
      const maskSource = typeof configuration.parameters?.maskAssetId === "string" && typeof maskSourceId === "string"
        ? assets.find((asset) => asset.id === maskSourceId && asset.kind === "image") : undefined;
      if (typeof configuration.parameters?.maskAssetId === "string" && !maskSource) {
        showToast("这次局部重绘的原图已不可用，无法完整复用蒙版", "error");
        return;
      }
      const sourceNode = maskSource ? createAssetInputNode(maskSource, { x: base.position.x - 380, y: base.position.y }) : undefined;
      const nextEdges = sourceNode ? [...state.edges, {
        id: crypto.randomUUID(), source: sourceNode.id, sourceHandle: "asset", target: node.id, targetHandle: "references",
      }] : state.edges;
      checkpoint(true);
      const nextNodes = [...state.nodes.map((item) => item.selected ? { ...item, selected: false } : item), ...(sourceNode ? [sourceNode] : []), node];
      setNodes(nextNodes);
      if (sourceNode) setEdges(nextEdges);
      setSelectedId(node.id);
      scheduleSave(nextNodes, nextEdges);
      requestAnimationFrame(() => {
        if (instanceActive.current && activeProjectIdRef.current === targetCanvasId)
          void reactFlowRef.current?.fitView({ nodes: [{ id: node.id }], padding: 0.3, maxZoom: 1 });
      });
      showToast("已复用提示词、供应商、模型和生成参数", "success");
    } catch {
      if (instanceActive.current && activeProjectIdRef.current === targetCanvasId)
        showToast("读取原提示词或生成配置失败，请重试", "error");
    } finally {
      preparingPromptReuse.current = false;
    }
  }, [assets, checkpoint, connectionModels, connections, scheduleSave, setEdges, setNodes, setSelectedId, showToast]);

  const regenerateResult = useCallback(
    (resultNodeId: string) => {
      const result = useCanvasStore
        .getState()
        .nodes.find((node) => node.id === resultNodeId);
      const sourceNodeId = result?.data.generatedFromNodeId;
      if (!sourceNodeId) {
        showToast("找不到该结果对应的生成节点，无法重新生成");
        return;
      }
      void runNode(sourceNodeId, "node", resultNodeId);
    },
    [runNode, showToast],
  );

  useEffect(() => {
    if (initialization.status !== "ready") return;
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([data-canvas-command-menu])')) return;
        event.preventDefault();
        event.stopPropagation();
        flushPendingEditorEdits();
        finishEditRef.current();
        setProjectMenuOpen(false);
        setCanvasMenu(null);
        setNodeMenu(null);
        setConnectionMenu(null);
        setCommandMenuOpen((open) => !open);
        return;
      }
      // The search dialog owns every key while open, including canvas modes.
      if (document.querySelector('[data-canvas-command-menu]')) return;
      if (event.key === "Escape") {
        if (event.defaultPrevented || event.keyCode === 229) return;
        // This listener runs in window capture. Let the visible dialog or
        // parameter panel dismiss itself without changing the canvas below it.
        if ([...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"], [role="alertdialog"]')]
          .some(dialog => dialog.getClientRects().length > 0)) return;
        if (event.target instanceof Element && event.target.closest(".connection-menu")) return;
        if (document.querySelector("[data-canvas-add-node-menu], .canvas-arrangement-menu")) return;
        if (document.querySelector('[data-dynamic-island][data-open="true"]')) return;
        if (document.querySelector(".project-context-menu")) return;
        if (projectMenuOpen || connectionMenu || canvasMenu || nodeMenu) {
          event.preventDefault();
          setProjectMenuOpen(false);
          setConnectionMenu(null);
          setCanvasMenu(null);
          setNodeMenu(null);
          if (projectMenuOpen) document.querySelector<HTMLElement>(".project-menu-toggle")?.focus({ preventScroll: true });
          return;
        }
        if (mobileLibraryOpen || mobileProjectsOpen) {
          event.preventDefault();
          closeSidePanel();
          return;
        }
        setShortcutsOpen(false);
        setProjectMenuOpen(false);
        setConnectionMenu(null);
        setCanvasMenu(null);
        setNodeMenu(null);
        setDropActive(false);
        if (canvasMode !== "pan") changeCanvasMode("pan");
        return;
      }
      if (event.isComposing) return;
      // A keydown can be retargeted to a non-Element (window/document); calling
      // closest() on that throws and would disable every shortcut below.
      const target =
        event.target instanceof Element ? (event.target as HTMLElement) : null;
      const editing = Boolean(
        target?.closest("input, textarea, select, [contenteditable='true']"),
      );
      const inPromptEditor = Boolean(target?.closest(".tiptap-prompt"));
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && !event.altKey &&
          !target?.closest('[role="dialog"]:not(.node-config-popover)')) {
        event.preventDefault();
        event.stopPropagation();
        void saveNow().then(() => showToast("画布已保存", "success")).catch(() => undefined);
        return;
      }
      if (inPromptEditor) return;
      // A retained parameter card owns its node independently of selectedId.
      // Let its local handler run (or reject IME/repeated/child-popup chords)
      // before this capture listener can submit the canvas selection instead.
      if (isNodeConfigRunChord(event) && nodeConfigOwnerElement(target)) return;
      const modalOpen = mobileLibraryOpen || mobileProjectsOpen || Boolean(
        document.querySelector(
          '[role="dialog"]:not(.node-config-popover), .connection-menu, .canvas-create-menu, .project-menu, .project-context-menu, [data-canvas-add-node-menu], .canvas-arrangement-menu',
        ),
      );
      const interactiveControl = Boolean(
        target?.closest(
          "button, a, [role='menuitem'], .project-menu-backdrop, .project-context-menu-backdrop, .mobile-backdrop",
        ),
      );
      const shortcutAllowed = isCanvasShortcutAllowed({
        selectedId,
        editing,
        inPromptEditor,
        modalOpen,
        interactiveControl,
      });
      const plainHelpKey =
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        (event.key === "?" ||
          (event.key === "/" && event.shiftKey) ||
          event.key === "F1");
      // The help dialog is the only modal that may handle its own plain-key
      // shortcut. Other dialogs keep exclusive keyboard focus.
      if (plainHelpKey && !editing && (!modalOpen || shortcutsOpen)) {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }

      // Plain-key canvas shortcuts must never fire while typing or in a dialog.
      // A focused button is fine: digits and "F" are not activation keys, and
      // clicking any node control would otherwise disable these shortcuts.
      const bareKeyAllowed =
        !editing &&
        !modalOpen &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey;

      if (bareKeyAllowed && !event.shiftKey) {
        const modeKey = { "1": "pan", "2": "draw", "3": "select-drawing", v: "select" }[
          event.key.toLowerCase()
        ] as CanvasInteractionMode | undefined;
        if (modeKey) {
          event.preventDefault();
          if (modeKey === "draw") activateDrawingTool("freehand");
          else changeCanvasMode(modeKey);
          return;
        }
        if (event.key === "f" || event.key === "F") {
          event.preventDefault();
          fitViewToCanvas();
          return;
        }
        if (event.key.toLowerCase() === "l") {
          const id = useCanvasStore.getState().selectedId;
          if (id) { event.preventDefault(); locateCanvasNode(id); }
          return;
        }
        if (event.key.toLowerCase() === "o") {
          event.preventDefault(); tidyCanvasLayoutRef.current?.(); return;
        }
      }
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !editing &&
        !modalOpen &&
        !interactiveControl &&
        canvasMode === "select-drawing" &&
        selectedDrawingIds.size > 0
      ) {
        event.preventDefault();
        deleteSelectedDrawings();
        return;
      }
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !editing &&
        !modalOpen &&
        !interactiveControl
      ) {
        const state = useCanvasStore.getState();
        const selectedEdges = state.edges.filter((edge) => edge.selected);
        const selectedNodeIds = state.nodes.filter(node => node.selected).map(node => node.id);
        // A box selection owns both nodes and edges. Delete it atomically;
        // an edge-only selection must not fall back to a stale primary node.
        if (selectedNodeIds.length === 0 && selectedEdges.length === 0 && shortcutAllowed && selectedId)
          selectedNodeIds.push(selectedId);
        if (selectedNodeIds.length > 0 || selectedEdges.length > 0) {
          event.preventDefault();
          deleteNode(selectedNodeIds, selectedEdges.map(edge => edge.id));
          return;
        }
      }
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "g" && !editing && !modalOpen && !interactiveControl) {
        event.preventDefault();
        const state = useCanvasStore.getState();
        const selected = state.nodes.filter((node) => node.selected);
        const groupId = selected[0]?.data.canvasGroupId;
        const fullGroupSelected = Boolean(
          groupId &&
            selected.every((node) => node.data.canvasGroupId === groupId) &&
            state.nodes.filter((node) => node.data.canvasGroupId === groupId)
              .length === selected.length,
        );
        if (event.shiftKey) ungroupSelectedNodesRef.current?.();
        else if (fullGroupSelected) showToast("所选节点已经在同一分组中");
        else groupSelectedNodesRef.current?.();
        return;
      }
      // Ordinary canvas buttons keep focus after a click. They do not own an
      // editing history; native fields, local widgets and overlays still do.
      const historyButton = target?.closest<HTMLButtonElement>("button");
      const localHistoryControl = Boolean(target?.closest(
        'input, textarea, select, [contenteditable="true"], summary, [role="slider"], [role="spinbutton"], [role="combobox"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="dialog"], [role="alertdialog"], .node-model-select[data-open]',
      ));
      const plainCanvasButton = Boolean(historyButton &&
        (!historyButton.hasAttribute("role") || historyButton.getAttribute("role") === "button") &&
        historyButton.closest(".topbar, [data-canvas-island], .editor-rail, .canvas-toolbar, .react-flow__controls, .react-flow__node") &&
        !localHistoryControl);
      const historyShortcutAllowed = isCanvasHistoryShortcutAllowed({
        editing,
        modalOpen: modalOpen || Boolean(document.querySelector('dialog[open], [role="alertdialog"][aria-modal="true"]')),
        interactiveControl: interactiveControl || localHistoryControl,
        plainCanvasButton,
      });
      const duplicateShortcutAllowed =
        !editing &&
        !inPromptEditor &&
        !modalOpen &&
        !interactiveControl &&
        Boolean(useCanvasStore.getState().selectedId);
      if (key === "d" && duplicateShortcutAllowed) {
        // Overrides the browser bookmark shortcut only when a node is selected.
        if (duplicateSelectedNodes()) event.preventDefault();
        return;
      }
      if (key === "s" && !editing && !modalOpen) {
        event.preventDefault();
        void saveNow()
          .then(() => showToast("画布已保存", "success"))
          .catch(() => undefined);
        return;
      }
      if (key === "a" && !editing && !modalOpen && !interactiveControl) {
        if (selectAllNodes()) event.preventDefault();
        return;
      }
      if (
        (key === "/" || key === "?") &&
        !editing &&
        (!modalOpen || shortcutsOpen)
      ) {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }
      if ((key === "z" || key === "y") && historyShortcutAllowed) {
        if (event.keyCode === 229) return;
        event.preventDefault();
        // inert cannot stop window capture shortcuts dispatched at a button.
        if (key === "y" || event.shiftKey) redo();
        else undo();
        return;
      }
      if (key === "enter") {
        if (!shortcutAllowed) {
          if (!modalOpen && !interactiveControl && !editing && !selectedId) {
            event.preventDefault();
            showToast("请先选择一个节点");
          }
          return;
        }
        event.preventDefault();
        void runNode(
          selectedId ?? undefined,
          event.shiftKey ? "downstream" : "node",
        );
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [
    activateDrawingTool,
    canvasMode,
    mobileLibraryOpen,
    mobileProjectsOpen,
    closeSidePanel,
    changeCanvasMode,
    checkpoint,
    deleteNode,
    deleteSelectedDrawings,
    duplicateSelectedNodes,
    fitViewToCanvas,
    locateCanvasNode,
    initialization.status,
    nodes,
    projectMenuOpen,
    connectionMenu,
    canvasMenu,
    nodeMenu,
    redo,
    runNode,
    saveNow,
    scheduleSave,
    selectAllNodes,
    selectedDrawingIds,
    selectedId,
    shortcutsOpen,
    setEdges,
    setNodes,
    showToast,
    showUndoToast,
    undo,
  ]);

  useEffect(() => {
    const handler = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return;
      const target =
        event.target instanceof Element ? (event.target as HTMLElement) : null;
      const editing = Boolean(
        target?.closest("input, textarea, select, [contenteditable='true']"),
      );
      const modalOpen = Boolean(
        document.querySelector(
          '[role="dialog"]:not(.node-config-popover), .connection-menu, .canvas-create-menu, .project-menu, .project-context-menu',
        ),
      );
      const interactiveControl = Boolean(
        target?.closest(
          "button, a, [role='menuitem'], .project-menu-backdrop, .project-context-menu-backdrop, .mobile-backdrop",
        ),
      );
      if (editing || modalOpen || interactiveControl) return;
      if (hasSelectedBrowserText(window.getSelection())) return;
      if (!copySelectedNodes()) return;
      const clipboard = rememberedNodeClipboard();
      if (clipboard && writeNodeClipboard(event.clipboardData, clipboard)) event.preventDefault();
    };
    window.addEventListener("copy", handler, true);
    return () => window.removeEventListener("copy", handler, true);
  }, [copySelectedNodes]);

  const selectCanvasNode = useCallback((nodeId: string, additive = false) => {
    setSelectedDrawingIds(current => current.size ? new Set() : current);
    useCanvasStore.setState((state) => {
      const target = state.nodes.find((node) => node.id === nodeId);
      if (!target) return {};

      if (!additive) {
        let changed = state.selectedId !== nodeId;
        const nextNodes = state.nodes.map((node) => {
          const selected = node.id === nodeId;
          if (node.selected === selected) return node;
          changed = true;
          return { ...node, selected };
        });
        // Pointer events from controls inside a selected node must not publish
        // the same selection again. Doing so re-renders the React Flow node
        // between pointerdown and click, which closes native select popups and
        // makes the model panel appear to flicker.
        return changed ? { nodes: nextNodes, selectedId: nodeId } : state;
      }

      const willSelect = target.selected !== true;
      const nextNodes = state.nodes.map((node) =>
        node.id === nodeId ? { ...node, selected: willSelect } : node,
      );
      let fallbackId: string | null = null;
      for (let index = nextNodes.length - 1; index >= 0; index -= 1) {
        if (!nextNodes[index]?.selected) continue;
        fallbackId = nextNodes[index]!.id;
        break;
      }
      const currentPrimaryStillSelected = nextNodes.some(
        (node) => node.id === state.selectedId && node.selected,
      );
      const nextSelectedId = willSelect
        ? nodeId
        : currentPrimaryStillSelected
          ? state.selectedId
          : fallbackId;
      return { nodes: nextNodes, selectedId: nextSelectedId };
    });
  }, []);

  const selectedCanvasNodes = useMemo(
    () => nodes.filter((node) => node.selected),
    [nodes],
  );
  const batchInteracting = nodes.some(node => node.dragging);
  const { sources: batchSources, bounds: batchBounds } = useMemo(
    () => batchOutputPresentation(selectedCanvasNodes, batchInteracting, nodeDimensions),
    [selectedCanvasNodes, batchInteracting],
  );
  const canvasGroups = useMemo(() => {
    const grouped = new Map<string, CanvasNode[]>();
    for (const node of nodes) {
      const groupId = node.data.canvasGroupId;
      if (!groupId) continue;
      const members = grouped.get(groupId) ?? [];
      members.push(node);
      grouped.set(groupId, members);
    }
    return Array.from(grouped, ([id, members]) => {
      const bounds = nodeGroupBounds(members);
      const padding = 26;
      return {
        id,
        label: members[0]?.data.canvasGroupLabel ?? "节点组",
        color: members[0]?.data.canvasGroupColor ?? "#9b8cff",
        count: members.length,
        position: {
          x: bounds.position.x - padding,
          y: bounds.position.y - padding - 26,
        },
        width: bounds.width + padding * 2,
        height: bounds.height + padding * 2 + 26,
      };
    });
  }, [nodes]);
  const selectedHasGroup = selectedCanvasNodes.some(
    (node) => Boolean(node.data.canvasGroupId),
  );
  const displayedEdges = useMemo(
    () => presentCanvasEdges(edges, contentNodes, statuses),
    [edges, contentNodes, statuses],
  );
  const selectionToolbarAnchorId =
    selectedCanvasNodes.length >= 2
      ? selectedCanvasNodes.some((node) => node.id === selectedId)
        ? selectedId
        : (selectedCanvasNodes.at(-1)?.id ?? null)
      : null;

  const alignSelectedNodes = useCallback(
    (action: NodeAlignmentAction) => {
      const state = useCanvasStore.getState();
      const selected = state.nodes.filter((node) => node.selected);
      if (selected.length < 2) return;
      if (
        (action === "distribute-x" || action === "distribute-y") &&
        selected.length < 3
      )
        return;

      checkpoint(true);
      const positions = alignedCanvasRectPositions(
        selected.map((node) => ({
          id: node.id,
          position: node.position,
          ...nodeDimensions(node),
        })),
        action,
      );
      const nextNodes = state.nodes.map((node) => {
        const position = positions.get(node.id);
        return position ? { ...node, position } : node;
      });
      useCanvasStore.setState({ nodes: nextNodes });
      graphRef.current = { nodes: nextNodes, edges: state.edges };
      scheduleSave(nextNodes, state.edges, state.viewport);
      const labels: Record<NodeAlignmentAction, string> = {
        left: "左对齐",
        "center-x": "水平居中",
        right: "右对齐",
        top: "上对齐",
        "center-y": "垂直居中",
        bottom: "下对齐",
        "distribute-x": "水平等距分布",
        "distribute-y": "垂直等距分布",
      };
      showToast(`已${labels[action]} ${selected.length} 个节点`, "success");
    },
    [checkpoint, scheduleSave, showToast],
  );

  const groupSelectedNodes = useCallback(() => {
    const state = useCanvasStore.getState();
    const selected = state.nodes.filter((node) => node.selected);
    if (selected.length < 2) {
      showToast("至少选择两个节点才能打组");
      return;
    }
    const existingLabels = new Set(
      state.nodes
        .map((node) => node.data.canvasGroupLabel)
        .filter((label): label is string => Boolean(label)),
    );
    let groupNumber = existingLabels.size + 1;
    while (existingLabels.has(`分组 ${groupNumber}`)) groupNumber += 1;
    const colors = ["#9b8cff", "#5de2c2", "#74b8ff", "#f2c66d", "#ff7f98"];
    const groupId = `canvas-group-${crypto.randomUUID().slice(0, 8)}`;
    const groupLabel = `分组 ${groupNumber}`;
    const groupColor = colors[(groupNumber - 1) % colors.length] ?? colors[0];
    const selectedIds = new Set(selected.map((node) => node.id));
    const nextNodes = state.nodes.map((node) =>
      selectedIds.has(node.id)
        ? {
            ...node,
            data: { ...node.data, canvasGroupId: groupId, canvasGroupLabel: groupLabel, canvasGroupColor: groupColor },
          }
        : node,
    );
    checkpoint(true);
    setNodes(nextNodes);
    graphRef.current = { nodes: nextNodes, edges: state.edges };
    scheduleSave(nextNodes, state.edges, state.viewport);
    showToast(`已将 ${selected.length} 个节点放入${groupLabel}`, "success");
  }, [checkpoint, scheduleSave, setNodes, showToast]);

  const ungroupSelectedNodes = useCallback(() => {
    const state = useCanvasStore.getState();
    const groupIds = new Set(
      state.nodes
        .filter((node) => node.selected && node.data.canvasGroupId)
        .map((node) => node.data.canvasGroupId),
    );
    if (groupIds.size === 0) {
      showToast("请选择一个已打组的节点");
      return;
    }
    const nextNodes = state.nodes.map((node) => {
      if (!node.data.canvasGroupId || !groupIds.has(node.data.canvasGroupId))
        return node;
      const nextData = { ...node.data };
      delete nextData.canvasGroupId;
      delete nextData.canvasGroupLabel;
      delete nextData.canvasGroupColor;
      return { ...node, data: nextData };
    });
    checkpoint(true);
    setNodes(nextNodes);
    graphRef.current = { nodes: nextNodes, edges: state.edges };
    scheduleSave(nextNodes, state.edges, state.viewport);
    showToast(`已解组 ${groupIds.size} 个节点组`, "success");
  }, [checkpoint, scheduleSave, setNodes, showToast]);

  const selectCanvasGroup = useCallback(
    (groupId: string) => {
      const state = useCanvasStore.getState();
      const members = state.nodes.filter(
        (node) => node.data.canvasGroupId === groupId,
      );
      if (members.length === 0) return;
      const selectedId = members.at(-1)?.id ?? null;
      useCanvasStore.setState({
        selectedId,
        nodes: state.nodes.map((node) => ({
          ...node,
          selected: node.data.canvasGroupId === groupId,
        })),
      });
    },
    [],
  );
  useEffect(() => {
    groupSelectedNodesRef.current = groupSelectedNodes;
    ungroupSelectedNodesRef.current = ungroupSelectedNodes;
  }, [groupSelectedNodes, ungroupSelectedNodes]);

  const tidyCanvasLayout = useCallback(() => {
    if (!canEditCanvas() || layoutAnimationRef.current) return;
    flushPendingEditorEdits();
    finishEditRef.current();
    const state = useCanvasStore.getState();
    if (state.nodes.length < 2) {
      showToast("至少需要两个节点才能整理");
      return;
    }
    const mountedCard = canvasWrapRef.current?.querySelector<HTMLElement>(".node-card, .generated-result-node");
    const structuralBorder = mountedCard ? parseFloat(getComputedStyle(mountedCard).borderTopWidth) || 1 : 1;
    const layoutNodes = state.nodes.map((node) => {
      const dimensions = nodeDimensions(node);
      const internalNode = reactFlowRef.current?.getInternalNode(node.id);
      const measuredHandles = internalNode?.internals.handleBounds;
      // Internal nodes retain the currently presented model/mode ports even
      // when visibility culling has unmounted their DOM. Raw saved inputs can
      // differ from these effective inputs.
      const portData = internalNode?.data ?? node.data;
      const portCenters = (direction: "input" | "output") => {
        const ports = (direction === "input" ? portData.inputs : portData.outputs) ?? [];
        const bounds = direction === "input" ? measuredHandles?.target : measuredHandles?.source;
        return ports.map((port, index) => {
          const measured = bounds?.find(handle => handle.id === port.id);
          return { id: port.id, y: measured ? measured.y + measured.height / 2 :
            fallbackNodePortY(node.data.nodeType, direction, index, ports.length, dimensions.height, structuralBorder) };
        });
      };
      return {
        id: node.id,
        nodeType: node.data.nodeType,
        fileName: assets.find(asset => asset.id === node.data.assetId)?.name,
        label: node.data.label,
        position: node.position,
        ...dimensions,
        portCenters: { source: portCenters("output"), target: portCenters("input") },
        ...(node.data.generatedResult === true &&
        typeof node.data.generatedFromNodeId === "string"
          ? { generatedFromNodeId: node.data.generatedFromNodeId }
          : {}),
        ...(node.data.canvasGroupId
          ? { canvasGroupId: node.data.canvasGroupId }
          : {}),
      };
    });
    const layoutEdges = state.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
    }));
    const selectedIds = state.nodes.filter(node => node.selected).map(node => node.id);
    const scope = selectedIds.length >= 2 ? new Set(selectedIds) : new Set(state.nodes.map(node => node.id));
    const usable = readUsableCanvas();
    const positions = tidyCanvasRectPositions(
      layoutNodes,
      layoutEdges,
      { selectedIds, viewportWidth: usable.width, viewportHeight: usable.height, arrangementOrder },
    );
    let changed = false;
    const nextNodes = state.nodes.map((node) => {
      const position = positions.get(node.id);
      if (
        !position ||
        (Math.abs(position.x - node.position.x) < 0.5 &&
          Math.abs(position.y - node.position.y) < 0.5)
      )
        return node;
      changed = true;
      return { ...node, position };
    });
    const scoped = nextNodes.filter(node => scope.has(node.id));
    const left = Math.min(...scoped.map(node => node.position.x)), top = Math.min(...scoped.map(node => node.position.y));
    const right = Math.max(...scoped.map(node => node.position.x + nodeDimensions(node).width));
    const bottom = Math.max(...scoped.map(node => node.position.y + nodeDimensions(node).height));
    const initialViewport = reactFlowRef.current?.getViewport() ?? state.viewport;
    const fittedViewport = getViewportForBounds({ x: left, y: top, width: right - left, height: bottom - top },
      usable.width, usable.height, CANVAS_MIN_ZOOM, CANVAS_MAX_ZOOM, .08);
    const targetViewport = { ...fittedViewport, x: fittedViewport.x + usable.x, y: fittedViewport.y + usable.y };
    if (!changed) {
      if (Math.abs(initialViewport.x - targetViewport.x) > .01 || Math.abs(initialViewport.y - targetViewport.y) > .01 || Math.abs(initialViewport.zoom - targetViewport.zoom) > .00001)
        void reactFlowRef.current?.setViewport(targetViewport, { duration: canvasMotionEnabled() ? 300 : 0 });
      showToast("画布已经很整齐了");
      return;
    }

    checkpoint(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    geometryCheckpoints.take();
    const start = new Map(state.nodes.map(node => [node.id, node.position]));
    const frame = (progress: number) => {
      const current = useCanvasStore.getState();
      const framed = current.nodes.map(node => {
        const origin = start.get(node.id), target = positions.get(node.id);
        if (!origin || !target || !scope.has(node.id)) return node;
        const position = { x: origin.x + (target.x - origin.x) * progress, y: origin.y + (target.y - origin.y) * progress };
        return { ...node, position };
      });
      useCanvasStore.setState({ nodes: framed });
      graphRef.current = { nodes: framed, edges: current.edges };
      void reactFlowRef.current?.setViewport({
        x: initialViewport.x + (targetViewport.x - initialViewport.x) * progress,
        y: initialViewport.y + (targetViewport.y - initialViewport.y) * progress,
        zoom: initialViewport.zoom + (targetViewport.zoom - initialViewport.zoom) * progress,
      });
    };
    const complete = () => {
      layoutAnimationRef.current = null;
      setLayoutAnimating(false);
      const current = useCanvasStore.getState();
      useCanvasStore.setState({ viewport: targetViewport });
      scheduleSave(current.nodes, current.edges, targetViewport, current.drawings);
      const toastId: number = showToast(`已整理 ${scope.size} 个节点`, "success", {
        label: "撤销",
        onClick: () => { if (historyUndoToastId.current === toastId) undo(); },
      });
      historyUndoToastId.current = toastId;
    };
    if (canvasMotionEnabled()) {
      setLayoutAnimating(true);
      layoutAnimationRef.current = animateLayout({ duration: 300, frame, complete });
    } else {
      layoutAnimationRef.current = { finish: () => {}, cancel: () => {} };
      frame(1);
      complete();
    }
  }, [arrangementOrder, assets, readUsableCanvas, canEditCanvas, checkpoint, geometryCheckpoints, scheduleSave, showToast, undo]);
  useEffect(() => { tidyCanvasLayoutRef.current = tidyCanvasLayout; }, [tidyCanvasLayout]);

  // Card ownership depends only on live node identities, not their expensive presentation.
  const liveParameterIds = useMemo(() => openParameterIds.filter(id => nodeDefinitions.some(node => node.id === id)), [openParameterIds, nodeDefinitions]);
  const effectiveParameterId = liveParameterIds.includes(activeParameterId ?? "") ? activeParameterId : liveParameterIds.at(-1) ?? null;
  const modelOwnerId = modelEditorNodeId ?? effectiveParameterId;
  const modelScanNode = nodes.find((node) => node.id === modelOwnerId) ?? selectedNode;
  const modelScanNodeId = modelScanNode?.id;
  const modelScanConnectionId = typeof modelScanNode?.data.connectionId === "string"
    ? modelScanNode.data.connectionId : "";
  const modelScanConnectionRecord = connections.find((connection) => connection.id === modelScanConnectionId);
  const verificationSupplierId = typeof modelScanConnectionRecord?.config.supplierId === "string"
    ? modelScanConnectionRecord.config.supplierId : undefined;
  const verificationRevision = useSupplierVerificationRevision(verificationSupplierId);
  const [presentationModelCache] = useState(() => createPresentationModelCache(modelDescriptorsForConnection));
  // Panel focus changes do not change 149 immutable connection contracts. A
  // replacement record (including credential changes) is a new WeakMap key;
  // ledger updates invalidate only records owned by that exact supplier.
  const resolveModelsForPresentation = useCallback((connection: ProviderConnectionView) => presentationModelCache(connection,
    verificationSupplierId && connection.config.supplierId === verificationSupplierId && verificationRevision
      ? verificationRevision : undefined), [presentationModelCache, verificationRevision, verificationSupplierId]);

  const [resolveUpstreamAssets] = useState(createUpstreamAssetIndexCache);
  const upstreamAssets = useMemo(() => resolveUpstreamAssets(nodeDefinitions, edges), [resolveUpstreamAssets, nodeDefinitions, edges]);
  const mentionAssetsByNode = useMemo(() => {
    const byId = new Map(assets.map((asset, index) => [asset.id, { asset, index }]));
    return new Map(upstreamAssets.nodeIds.map(nodeId => {
      const resolved = upstreamAssets.get(nodeId).flatMap(id => { const item = byId.get(id); return item ? [item] : []; })
        .sort((a, b) => a.index - b.index).map(item => item.asset);
      return [nodeId, resolved] as const;
    }));
  }, [assets, upstreamAssets]);

  const presentedNodes = useMemo(() => {
    const imageCapabilitiesForPresentation = createModelImageCapabilityCache();
    const priceDataForPresentation = createModelPickerPriceDataCache();
    const modelOptionsBySelection = new Map<string, ModelDescriptor[]>();
    const routePreviewOwners = new Set(liveParameterIds);
    const noRouteSelections: ReturnType<typeof rememberModelParameters> = [];
    const routeModelsByConnection = new WeakMap<ProviderConnectionView, Map<string, ModelDescriptor[]>>();
    const routeModelsForConnection = (connection: ProviderConnectionView, nodeType: "image-generation" | "video-generation" | "music-generation") => {
      let byType = routeModelsByConnection.get(connection);
      if (!byType) { byType = new Map(); routeModelsByConnection.set(connection, byType); }
      let models = byType.get(nodeType);
      if (!models) { models = runnableConnectionModels(resolveModelsForPresentation(connection), nodeType); byType.set(nodeType, models); }
      return models;
    };
    const listedModelsForPresentation = { ...connectionModels, items: connectionModelItemsForDisplay(connectionModels) };
    const { nodeById, portCounts } = graphIndex;
    const connectionById = new Map(connections.map(connection => [connection.id, connection]));
    const catalogDirectories = new Map<string, ReturnType<typeof catalogPickerDirectory>>();
    return nodeDefinitions.map((node): CanvasNode => {
      const nodeType = node.data.nodeType;
      const runId = node.data.generatedResult ? node.data.generatedFromRunId : nodeRunPresentation.get(node.id)?.identity.runId;
      const sourceId = node.data.generatedResult ? node.data.generatedFromNodeId : node.id;
      const reading = runId && sourceId ? runReadings.get(runId)?.get(sourceId) : undefined;
      const generationType =
        nodeType === "image-generation" || nodeType === "video-generation"
          ? nodeType
          : null;
      const nodeConnectionCandidates = generationType
        ? canvasPickerConnections(connections.filter(
            (connection) =>
              providerConnectionUsage(connection) !== "disabled" &&
              (connection.id === node.data.connectionId || connectionSupportsNodeType(connection, generationType, resolveModelsForPresentation(connection))),
          ), node.data.connectionId, connection => connectionIsConfigured(connection) &&
            connectionSupportsNodeType(connection, generationType, resolveModelsForPresentation(connection)))
        : [];
      // These are all node fields read by modelOptionsForNode. Share its source
      // descriptors for this connection snapshot so identical nodes also share
      // capability derivation. Scan facts invalidate the resolver above.
      const optionsKey = JSON.stringify([nodeType, node.data.provider, node.data.connectionId, node.data.model]);
      let modelOptions = modelOptionsBySelection.get(optionsKey);
      if (!modelOptions) {
        modelOptions = modelOptionsForNode(node, connections, listedModelsForPresentation, resolveModelsForPresentation);
        modelOptionsBySelection.set(optionsKey, modelOptions);
      }
      const effectiveModel =
        modelDescriptorForSavedSelectionOrDefault(
          modelOptions,
          node.data.model,
          node.data.parameters as Readonly<Record<string, unknown>> | undefined,
        ) ?? null;
      const editingConnection = node.data.connectionId ? connectionById.get(node.data.connectionId) : undefined;
      const hasRoutePreview = routePreviewOwners.has(node.id);
      const routeSelections = hasRoutePreview && generationType === "image-generation" ? rememberModelParameters(node.data) : noRouteSelections;
      const directoryKey = `${node.data.connectionId ?? ""}:${generationType ?? ""}`;
      if (!catalogDirectories.has(directoryKey)) catalogDirectories.set(directoryKey,
        catalogPickerDirectory(editingConnection, supplierDirectories, modelOptions, generationType,
          connectionModels.connectionId === node.data.connectionId
            ? connectionModelInventoryConfirmed(connectionModels)
            : ["live", "empty"].includes(String(editingConnection?.config.modelScanStatus)) &&
              editingConnection?.config.modelScanAttemptStatus !== "failed", supplierDirectoryReadFailed));
      const editingModel = effectiveModel ?? retainedImageModelForDisplay(editingConnection, node.data.model, connectionModels);
      const linkedAssets = generationType ? directAssetsForNode(node.id) : [];
      const operationModel = editingModel ?? (editingConnection
        ? modelDescriptorForSavedSelection(modelDescriptorsForConnection(editingConnection), node.data.model) : null);
      const operationHasImage = Boolean(generationType && operationInputs.hasImage(node));
      const sourceProblem = generationType ? operationInputs.topazSourceProblem(operationModel, node) : null;
      const currentOperationProblem = generationType ? sourceProblem ?? operationProblem(generationType, operationHasImage, operationModel) : null;
      const operationAlternatives = currentOperationProblem && !sourceProblem && hasRoutePreview
        ? findOperationAlternatives({ nodeType: nodeType ?? "", hasImageInput: operationHasImage,
          currentConnection: editingConnection, currentModelId: node.data.model,
          candidates: nodeConnectionCandidates.map(connection => ({ connection,
            models: connectionModels.connectionId === connection.id
              ? connectionModelItemsForDisplay(connectionModels) : resolveModelsForPresentation(connection),
          })),
        }) : [];
      const imageOperation = linkedAssets.some(asset => asset.kind === "image") ? "image.edit" : "image.generate";
      const imageEditingCapabilities = generationType === "image-generation" && editingModel
        ? imageCapabilitiesForPresentation(editingConnection, editingModel, node.data.parameters, imageOperation)
        : { transparent: false, mask: null };
      const compatibleInputIds =
        connectingFrom && node.id !== connectingFrom.nodeId
          ? (previewInputs(node) ?? [])
              .filter(
                (input) =>
                  (connectingFrom.sources ?? [{ nodeId: connectingFrom.nodeId, handleId: connectingFrom.handleId, kind: connectingFrom.kind }]).some(source => connectionCheck({
                    source: source.nodeId,
                    sourceHandle: source.handleId,
                    target: node.id,
                    targetHandle: input.id,
                  }).valid),
              )
              .map((input) => input.id)
          : [];
      const generatedPromptText =
        node.data.generatedResult === true
          ? renderPromptParts(
              node.data.generatedPromptParts ??
                (() => {
                  const source = node.data.generatedFromNodeId
                    ? nodeById.get(node.data.generatedFromNodeId)
                    : undefined;
                  return source
                    ? indexedGenerationPromptParts(source, graphIndex)
                    : [];
                })(),
              {
                resolveAsset: (assetId) => {
                  const asset = assetById.get(assetId);
                  return asset ? `@${asset.name}` : `@${assetId}`;
                },
              },
            ).trim()
          : undefined;
      return {
        ...node,
        data: {
          ...node.data,
          ...(generationType
            ? {
                inputs: generationInputsForModel(
                  generationType,
                  effectiveModel,
                  node.data.inputs,
                ),
              }
            : {}),
          assets,
          mentionAssets: mentionAssetsByNode.get(node.id) ?? [],
          linkedAssets,
          operationProblem: currentOperationProblem,
          operationAlternatives,
          onOperationAlternative: (connectionId: string, modelId: string) => changeOperationAlternative(node.id, connectionId, modelId),
          imageEditingCapabilities,
          modelImageCapabilities: generationType === "image-generation" ? Object.fromEntries(modelOptions.map(model => [model.id,
            imageCapabilitiesForPresentation(editingConnection, model, model.id === effectiveModel?.id ? node.data.parameters : undefined, imageOperation),
          ])) : undefined,
          linkedAssetDurations,
          linkedAssetWarnings: validateLinkedMediaInputs(
            effectiveModel,
            linkedAssets,
            linkedAssetDurations,
            durationReadFailures,
          ),
          linkedAssetLimitText: linkedMediaLimitText(
            effectiveModel,
            linkedAssets,
          ),
          connectionPreviewActive: Boolean(connectingFrom),
          connectionHighlight:
            (connectingFrom?.nodeId === node.id || connectingFrom?.sources?.some(source => source.nodeId === node.id))
              ? "source"
              : compatibleInputIds.length > 0
                ? "compatible"
                : undefined,
          compatibleInputIds,
          connectionOptions: [
            ...(node.data.provider === "fake"
              ? [
                  {
                    id: "fake-default",
                    name: "Fake（离线演示）",
                    provider: "fake",
                    supplier: "fake",
                    supplierLabel: "Fake（离线演示）",
                    group: "默认群组",
                    switchModelId: hasRoutePreview ? node.data.model : undefined,
                  },
                ]
              : []),
            ...nodeConnectionCandidates.map((connection) => {
              const models = resolveModelsForPresentation(connection);
              const compatibleModels = generationType
                ? models.filter(model => modelSupportsNodeType(model, generationType))
                : [];
              const switchModel = hasRoutePreview
                ? generationType && connection.id !== node.data.connectionId
                  ? nodeConnectionSelection(node.data, generationType, editingConnection, connection,
                    preferredId => preferredConnectionModel(routeModelsForConnection(connection, generationType), preferredId), routeSelections).configuredModel
                  : compatibleModels.find(model => model.id === node.data.model)
                : undefined;
              return {
                id: connection.id,
                name: connection.name,
                provider: connection.provider,
                supplier: providerConnectionSupplierKey(connection),
                supplierLabel: providerSupplierLabel(
                  providerConnectionSupplierKey(connection),
                  connections,
                ),
                group: providerConnectionGroup(connection),
                groupLabel: providerConnectionGroupDisplayLabel(connection),
                available: connectionIsConfigured(connection) && Boolean(generationType && connectionSupportsNodeType(connection, generationType, models)),
                supplierId: typeof connection.config.supplierId === "string" ? connection.config.supplierId : undefined,
                modelQuote: priceDataForPresentation(compatibleModels.find(model => model.id === node.data.model)),
                modelDescriptor: compatibleModels.find(model => model.id === node.data.model),
                modelMatch: compatibleModels.some(model => model.id === node.data.model && !modelCanvasUnavailableReason(model)),
                switchModelId: hasRoutePreview ? connection.id === node.data.connectionId ? node.data.model : switchModel?.id : undefined,
                switchModelName: switchModel?.name,
                unavailableReason: connection.provider === "cli" && !cliConnectionReady(connection) ? `${cliStatusLabel(connection)}，请在个人 AI 网站设置中接入` : generationType && !connectionSupportsNodeType(connection, generationType, models) ? `当前分组未声明${generationType === "image-generation" ? "图片" : "视频"}型号` : undefined,
              };
            }),
          ],
          modelOptions,
          modelPickerContext: editingConnection ? { connection: editingConnection,
            inventory: hasRoutePreview ? getCachedModelInventoryStatus(editingConnection.id) : undefined,
            hasImageInput: operationHasImage } : undefined,
          catalogPickerDirectory: catalogDirectories.get(directoryKey),
          modelOptionsAuthoritative: Boolean(
            generationType &&
            ((connectionModels.connectionId === node.data.connectionId &&
              connectionModels.authoritative) ||
              connections.some(
                (connection) =>
                  connection.id === node.data.connectionId &&
                  connectionRequiresAuthoritativeModelScan(connection),
              )),
          ),
          modelOptionsLoading: Boolean(
            generationType &&
            connections.some(
              (connection) =>
                connection.id === node.data.connectionId &&
                connectionRequiresAuthoritativeModelScan(connection) &&
                !(
                  connection.provider === "weai" &&
                  weAiCanvasModelDescriptorsFromSavedScan(connection.config) !==
                    null
                ),
            ) &&
            connectionModels.connectionId === node.data.connectionId &&
            connectionModels.loading,
          ),
          modelOptionsError: Boolean(
            generationType &&
            modelLoadError?.connectionId === node.data.connectionId &&
            !connectionModels.loading,
          ),
          generatedPromptText,
          status: statuses.get(node.id),
          runTransfer: reading?.runTransfer,
          runProgress: reading?.runProgress,
          runStartedAt: nodeRunPresentation.get(node.id)?.startedAt,
          runError: nodeRunPresentation.get(node.id)?.error,
          runFailureIdentity: nodeRunPresentation.get(node.id)?.identity,
          runFailureEvidence: nodeRunPresentation.get(node.id)?.evidence,
          onLocateFailureResult: identity => {
            const resultId = sourceFailureResult(useCanvasStore.getState().nodes, node.id, identity);
            if (!resultId) return false;
            locateCanvasNode(resultId);
            return true;
          },
          portConnectionCounts: portCounts.get(node.id),
          onSelect: (additive = false) => selectCanvasNode(node.id, additive),
          onOpenPreview: (assetId: string) => void openAssetPreview(assetId),
          onEditMask: openImageMask,
          onReusePrompt: node.data.generatedResult === true && (node.data.assetKind === "image" || node.data.assetKind === "video")
            ? () => reuseResultPrompt(node.id)
            : undefined,

          onRun: () => void runNode(node.id),
          onRunDownstream: () => void runNode(node.id, "downstream"),
          onReconcileTask: () => { window.dispatchEvent(new Event("canvas-reconcile-tasks")); showToast("正在核对原任务，不会重新提交生成"); },
          onRegenerate:
            node.data.generatedResult === true && node.data.assetKind !== "audio"
              ? () => regenerateResult(node.id)
              : undefined,
          cancelTaskLabel: node.data.generatedProvider === "cli" && node.data.generatedCliCancelSupported !== true ? "停止跟踪" : "取消任务",
          onCancelTask: node.data.generatedFromRunId ? async () => {
            try {
              const response = await fetch(`/api/runs/${encodeURIComponent(node.data.generatedFromRunId!)}`, {method:"DELETE"});
              if (!response.ok) throw new Error("任务已结束或无法取消，请核对任务状态");
              applyRunSnapshot(await response.json() as RunSnapshot);
              notifyTaskHistoryChanged();
              showToast(node.data.generatedProvider === "cli" && node.data.generatedCliCancelSupported !== true ? "已停止本地跟踪，请到网站核对任务，网站任务可能仍在执行" : "已请求取消任务");
            } catch (error) { showToast(error instanceof Error ? error.message : "取消失败", "error"); }
          } : undefined,
          onRecoverResult:
            node.data.generatedResult === true &&
            (node.data.generatedRecoveryAction === "resume_poll" ||
              node.data.generatedRecoveryAction === "resume_archive") &&
            typeof node.data.generatedFromRunId === "string"
              ? async () => {
                  const runId = node.data.generatedFromRunId!;
                  showToast(
                    node.data.generatedRecoveryAction === "resume_poll"
                      ? "正在恢复查询现有供应商任务，不会重新提交生成…"
                      : "正在下载和保存已有结果，不会重新提交生成…",
                  );
                  try {
                    const snapshot = node.data.generatedRecoveryAction === "resume_archive"
                      ? await recoverRunOutputs(runId)
                      : await resumeRun(runId);
                    applyRunSnapshot(snapshot, snapshot.run.clientRequestId);
                    if (terminalRunStatuses.has(snapshot.run.status)) {
                      await refreshAssets();
                    } else {
                      subscribeToRun(snapshot.run.id);
                    }
                  } catch (error) {
                    showToast(
                      error instanceof Error
                        ? error.message
                        : "结果取回失败，请稍后重试",
                      "error",
                    );
                    throw error;
                  }
                }
              : undefined,
          onDelete: () => deleteNode(node.id),
          onResizeStart: () => checkpoint(true),
          onPromptPartsChange: (parts: PromptPart[]) =>
            updateNodeData(node.id, { parts }),

          onConnectionChange: (connectionId: string) =>
            changeNodeConnection(node.id, connectionId),
          onApplyGenerationScheme: scheme => applyGenerationScheme(node.id, scheme),
          onConfigurationFocus: () => setModelEditorNodeId(node.id),
          onConfigurationOpenChange,
          onRequestConfiguration: (trigger: HTMLElement | null) => requestParameter(node.id, trigger),
          onModelChange: (model: string) => changeNodeModel(node.id, model),
          onResolutionModelChange: (selection: ImageResolutionModelSelection) => changeImageResolutionModel(node.id, selection),
          onParametersChange: (parameters: Record<string, unknown>) => {
            const current = useCanvasStore.getState().nodes.find(item => item.id === node.id)?.data;
            const qualityChanged = ["quality", "image_quality", "output_quality"].some(key =>
              parameters[key] !== current?.parameters?.[key]);
            const next = generationType === "image-generation" && node.data.provider !== "cli"
              ? imageModeParameters(parameters, imageEditingCapabilities.transparent, undefined, editingModel) : parameters;
            updateNodeData(node.id, { parameters: next, ...(qualityChanged ? { qualityMode: "custom" as const } : {}) });
          },
          onMediaAspectRatio: (ratio: number) =>
            updateMediaAspectRatio(node.id, ratio),
          onLinkedAssetDuration: recordLinkedAssetDuration,
          onRemoveLinkedAsset: (assetId: string) => {
            const state = useCanvasStore.getState();
            const nextEdges = removeDirectLinkedAssetEdges(
              node.id,
              assetId,
              state.nodes,
              state.edges,
            );
            if (nextEdges.length === state.edges.length) return;
            const nextNodes = removeUnavailableAssetMentions(
              state.nodes,
              nextEdges,
              state,
            );
            checkpoint(true);
            setNodes(nextNodes);
            setEdges(nextEdges);
            scheduleSave(nextNodes, nextEdges);
          },
          onOpenApiSettings: () => setSettingsOpen(true),
        },
      };
    });
  }, [
    assets,
    nodeRunPresentation,
    runReadings,
    locateCanvasNode,
    mentionAssetsByNode,
    changeNodeConnection,
    changeOperationAlternative,
    applyGenerationScheme,
    changeNodeModel,
    changeImageResolutionModel,
    checkpoint,
    connectionCheck,
    connectingFrom,
    previewInputs,
    graphIndex,
    assetById,
    directAssetsForNode,
    operationInputs,
    connectionModels,
    resolveModelsForPresentation,
    connections,
    supplierDirectories,
    supplierDirectoryReadFailed,
    deleteNode,
    durationReadFailures,
    nodeDefinitions,
    liveParameterIds,
    linkedAssetDurations,
    modelLoadError,
    onConfigurationOpenChange,
    requestParameter,
    recordLinkedAssetDuration,
    openAssetPreview,
    openImageMask,
    applyRunSnapshot,
    refreshAssets,
    regenerateResult,
    reuseResultPrompt,
    runNode,
    scheduleSave,
    setEdges,
    setNodes,
    showToast,
    subscribeToRun,
    selectCanvasNode,
    statuses,
    updateNodeData,
    updateMediaAspectRatio,
  ]);

  const stablePresentedNodes = useStableNodePresentationData(presentedNodes);
  const presentedData = useMemo(() => new Map(stablePresentedNodes.map((node) => [node.id, node.data])), [stablePresentedNodes]);
  // This cache stores the event callback by identity; it never invokes it during render.
  // eslint-disable-next-line react-hooks/refs -- alignSelectedNodes reads graph refs only when the user chooses an alignment.
  const renderedNodes = useMemo(() => presentNodes(nodes, presentedData, {
    size: selectedCanvasNodes.length, anchorId: selectionToolbarAnchorId, onAlignSelection: alignSelectedNodes,
  }), [nodes, presentedData, presentNodes, selectedCanvasNodes.length, selectionToolbarAnchorId, alignSelectedNodes]);

  const parameterCards = useMemo(() => openParameterIds.flatMap(id => {
    const data = presentedData.get(id);
    return data && (data.nodeType === "image-generation" || data.nodeType === "video-generation") ? [{ id, data }] : [];
  }), [openParameterIds, presentedData]);
  if (openParameterIds.some(id => !presentedData.has(id))) {
    setOpenParameterIds(openParameterIds.filter(id => presentedData.has(id)));
  }
  useEffect(() => {
    const live = new Set(parameterCards.map(card => card.id));
    for (const id of parameterTriggers.current.keys()) if (!live.has(id)) parameterTriggers.current.delete(id);
  }, [parameterCards]);

  const portLayoutSignature = useMemo(
    () => getPortLayoutSignature(renderedNodes),
    [getPortLayoutSignature, renderedNodes],
  );

  useEffect(() => {
    const changed = [...portLayoutSignature].filter(([id, layout]) =>
      portLayoutSignatureRef.current.get(id) !== layout,
    ).map(([id]) => id);
    portLayoutSignatureRef.current = portLayoutSignature;
    // One measurement batch avoids a store update and edge pass per node.
    if (changed.length) updateNodeInternals(changed);
  }, [portLayoutSignature, updateNodeInternals]);

  const onNodeDragStop = useCallback(() => {
    if (suppressedDrag.current) { suppressedDrag.current = false; return; }
    if (editSession.current?.operation === "MoveNodes") finishEdit();
  }, [finishEdit]);
  const onNodesChangeWrapped = useCallback(
    (changes: Parameters<typeof applyNodeChanges<CanvasNode>>[0]) => {
      if (!canvasProjectIsReady()) return;
      if (suppressedDrag.current) {
        const terminal = changes.some(change => change.type === "position" && change.dragging === false);
        changes = changes.filter(change => change.type !== "position");
        if (terminal) suppressedDrag.current = false;
      }
      const previousNodes = useCanvasStore.getState().nodes;
      const positions = changes.flatMap(change => change.type === "position" && change.position && previousNodes.some(node =>
        node.id === change.id && (node.position.x !== change.position!.x || node.position.y !== change.position!.y)) ? [change] : []);
      const keyboardMove = positions.length > 0 && editSession.current?.operation !== "MoveNodes" &&
        !previousNodes.some(node => node.dragging) && !changes.some(change => change.type === "position" && change.dragging === true);
      if (keyboardMove) beginEdit("MoveNodes", positions.map(change => change.id));
      const selected = changes.find(
        (change) => change.type === "select" && change.selected,
      );
      const selectionMayChange = changes.some(
        (change) => change.type === "select" || change.type === "remove",
      );
      let nodesToPersist: CanvasNode[] | null = null;
      useCanvasStore.setState((state) => {
        let next = applyNodeChanges(changes, state.nodes);
        if (editSession.current?.operation === "MoveNodes") {
          const before: CanvasDocument = { schemaVersion: 1, nodes: state.nodes, edges: state.edges, viewport: state.viewport, drawings: state.drawings };
          const reduced = reduceEdit(editSession.current, { ...editSession.current, type: "update", next: { ...before, nodes: next } }, before);
          editSession.current = reduced.session; next = reduced.document.nodes;
        }
        if (shouldPersistNodeChanges(changes)) nodesToPersist = next;
        if (!selectionMayChange) return { nodes: next };

        const primaryStillSelected = next.some(
          (node) => node.id === state.selectedId && node.selected,
        );
        const fallbackSelectedId = [...next]
          .reverse()
          .find((node) => node.selected)?.id;
        const nextSelectedId =
          selected?.type === "select"
            ? selected.id
            : primaryStillSelected
              ? state.selectedId
              : (fallbackSelectedId ?? null);
        return { nodes: next, selectedId: nextSelectedId };
      });
      // Flow also sends this terminal update when aborting a drag. Consume the
      // transaction once; the normal onNodeDragStop callback then becomes a no-op.
      if (editSession.current?.operation === "MoveNodes" && (keyboardMove || changes.some(change => change.type === "position" && change.dragging === false)) &&
          !useCanvasStore.getState().nodes.some(node => node.dragging)) onNodeDragStop();
      if (nodesToPersist) {
        const state = useCanvasStore.getState();
        const gestureInProgress = changes.some((change) =>
          (change.type === "position" && change.dragging === true) ||
          (change.type === "dimensions" && change.resizing === true),
        ) && !changes.some((change) => change.type === "remove");
        if (gestureInProgress && canvasId && instanceActive.current && !saveSuspended.current) {
          // Retain only graph references on pointer frames; clone/write the
          // latest graph at most every 400ms even during a long continuous drag.
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = null;
          latestSaveAttempt.current += 1;
          setSaveState(saveConflictRef.current ? "conflict" : "pending");
          geometryCheckpoints.queue({
            canvasId,
            nodes: nodesToPersist,
            edges: state.edges,
            viewport: state.viewport,
            drawings: state.drawings,
            title: state.title,
          }, (snapshot) => scheduleSave(snapshot.nodes, snapshot.edges, snapshot.viewport, snapshot.drawings));
        } else {
          // Pointer-up/resize-end takes a final durable checkpoint immediately.
          scheduleSave(nodesToPersist, state.edges);
        }
      }
    },
    [canvasId, canvasProjectIsReady, beginEdit, geometryCheckpoints, onNodeDragStop, scheduleSave],
  );
  const onEdgesChangeWrapped = useCallback(
    (changes: Parameters<typeof applyEdgeChanges<CanvasEdge>>[0]) => {
      const removesEdge = changes.some((change) => change.type === "remove");
      if (!removesEdge) {
        setEdges((current) => applyEdgeChanges(changes, current));
        return;
      }
      checkpoint(true);
      const state = useCanvasStore.getState();
      const nextEdges = applyEdgeChanges(changes, state.edges);
      const nextNodes = removeUnavailableAssetMentions(state.nodes, nextEdges, state);
      setNodes(nextNodes);
      setEdges(nextEdges);
      scheduleSave(nextNodes, nextEdges);
    },
    [checkpoint, scheduleSave, setEdges, setNodes],
  );
  const onMoveEnd = useCallback(
    (event: unknown, nextViewport: { x: number; y: number; zoom: number }) => {
      if (layoutAnimationRef.current || !instanceActive.current ||
          !viewportHydration.ready(activeProjectIdRef.current)) return;
      // A queued initialization callback can arrive after the restored target.
      // Fit/tidy callbacks still persist when they match the live Flow viewport.
      const actual = reactFlowRef.current?.getViewport();
      if ((event === null || event === undefined) && actual && !canvasViewportsEqual(actual, nextViewport)) return;
      const state = useCanvasStore.getState();
      if (canvasViewportsEqual(state.viewport, nextViewport)) return;
      setViewport(nextViewport);
      saveViewport(nextViewport);
    },
    [saveViewport, setViewport, viewportHydration],
  );
  // React Flow memoizes its node wrappers. Keep their event props stable when
  // viewport/save state changes so a wheel gesture does not render every node.
  const dismissNodeMenu = useCallback(() => setNodeMenu(null), []);
  const onNodeDragStart = useCallback((_event: unknown, _node: CanvasNode, draggedNodes: CanvasNode[]) => {
    if (!canvasProjectIsReady()) return;
    suppressedDrag.current = false;
    beginEdit("MoveNodes", draggedNodes.map(node => node.id));
  }, [beginEdit, canvasProjectIsReady]);

  // Marketplace prices are supplier-owned data. Keep the canvas selector in
  // sync when the tab regains focus (for example after refreshing a supplier's
  // model-plaza page) and at the same cadence as the client model cache.
  useEffect(() => {
    if (!modelScanConnectionRecord || !modelScanConnectionId) return;
    const supplier = providerConnectionSupplierKey(modelScanConnectionRecord);
    const marketplaceSuppliers = new Set([
      "cangyuan",
      "cyberafei",
      "chentu",
      "miaowu",
      "weai",
    ]);
    if (!marketplaceSuppliers.has(supplier)) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      invalidateModelCache(modelScanConnectionId);
      setModelScanRevision((current) => current + 1);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [modelScanConnectionId, modelScanConnectionRecord]);

  useEffect(() => {
    if (!modelScanConnectionId || modelScanConnectionId === "fake-default")
      return;
    const selectedConnection = connections.find(
      (connection) => connection.id === modelScanConnectionId,
    );
    if (!selectedConnection) return;
    // A changed local ledger must replace an earlier 1K-only model cache.
    if (verificationRevision) invalidateModelCache(modelScanConnectionId);
    let cancelled = false;
    if (selectedConnection.provider === "cli") {
      void Promise.resolve().then(() => {
        if (cancelled) return;
        const items = modelDescriptorsForConnection(selectedConnection);
        setConnectionModels({ connectionId: selectedConnection.id, items, authoritative: true, loading: false });
        setModelLoadError(null);
        const state = useCanvasStore.getState();
        const current = state.nodes.find(node => node.id === modelScanNodeId);
        const model = items.find(item => item.id === current?.data.model);
        const nodeType = current?.data.nodeType;
        if (current && model && (nodeType === "image-generation" || nodeType === "video-generation" || nodeType === "music-generation")) {
          const patch = modelDiscoveryMigrationPatch(nodeType, current.data, "cli", model, new Set(state.edges.flatMap(edge => edge.target === current.id && edge.targetHandle ? [edge.targetHandle] : [])));
          if (patch) updateNodeData(current.id, patch, { origin: "metadata" });
        }
      });
      return () => { cancelled = true; };
    }
    const requiresLiveWeAiScan =
      verifiedWeAiModelDescriptorsForConnection(selectedConnection).length > 0;
    const requiresLiveCyberAfeiScan =
      selectedConnection.config.preset === "cyberafei-api";
    const requiresLiveChentuScan =
      selectedConnection.config.preset === CHENTU_PRESET_ID;
    const requiresLiveFriModelScan =
      selectedConnection.config.preset === FRIMODEL_PRESET_ID;
    const requiresAuthoritativeScan =
      connectionRequiresAuthoritativeModelScan(selectedConnection);
    const savedWeAiItems = requiresLiveWeAiScan
      ? weAiCanvasModelDescriptorsFromSavedScan(selectedConnection.config)
      : null;
    const cachedItems = requiresAuthoritativeScan
      ? getCachedModels(modelScanConnectionId)
      : undefined;
    if (
      requiresAuthoritativeScan &&
      cachedItems === undefined &&
      savedWeAiItems === null
    ) {
      void Promise.resolve().then(() => {
        if (cancelled) return;
        // Keep the route trigger in place when focus moves between parameter cards.
        const savedDisplayItems = selectedConnection.config.modelScanStatus === "live" && Array.isArray(selectedConnection.config.modelCatalogModels)
          ? resolveModelsForPresentation(selectedConnection) : [];
        setConnectionModels((current) =>
          pendingConnectionModelScan(current, modelScanConnectionId, savedDisplayItems),
        );
        setModelLoadError(null);
      });
    }
    const localItems =
      cachedItems ??
      savedWeAiItems ??
      (requiresAuthoritativeScan
        ? []
        // Reuse this owner/evidence snapshot's local projection. Live responses
        // still pass through the full parameter derivation below.
        : resolveModelsForPresentation(selectedConnection));
    const applyModels = (received: readonly ModelDescriptor[]) => {
      if (cancelled) return;
      const items = withCurrentImageRequestParameters(selectedConnection, received);
      const inventoryStatus = getCachedModelInventoryStatus(modelScanConnectionId);
      setConnectionModels((current) => settledConnectionModelScan(current,
        modelScanConnectionId, items, requiresAuthoritativeScan, inventoryStatus));
      const currentNode = useCanvasStore
        .getState()
        .nodes.find((node) => node.id === modelScanNodeId);
      const nodeType = currentNode?.data.nodeType;
      if (
        !currentNode ||
        (nodeType !== "image-generation" && nodeType !== "video-generation" && nodeType !== "music-generation")
      )
        return;
      const compatible = items.filter((model) =>
        modelSupportsNodeType(model, nodeType),
      );
      if (compatible.length === 0) {
        setModelLoadError(
          requiresLiveCyberAfeiScan
            ? {
                connectionId: modelScanConnectionId,
                message:
                  "赛博阿飞分组扫描完成：当前 Key 没有可运行的图片或视频模型，已隐藏旧模型",
              }
            : requiresLiveWeAiScan
              ? {
                  connectionId: modelScanConnectionId,
                  message:
                    "We-AI 实时扫描完成：当前群组没有可用图片模型，已隐藏本地旧模型",
                }
              : requiresLiveChentuScan
                ? {
                    connectionId: modelScanConnectionId,
                    message:
                      "辰途实时扫描完成：当前 Key 没有可运行的图片或视频模型，已隐藏本地旧模型",
                  }
                : requiresLiveFriModelScan
                  ? {
                      connectionId: modelScanConnectionId,
                      message:
                        "FriModel 实时扫描完成：当前 Key 没有可运行的图片模型，已隐藏本地旧模型",
                    }
                : null,
        );
        return;
      }
      setModelLoadError(null);
      const runnableCompatible = compatible.filter(
        (model) => modelCanvasUnavailableReason(model) === null,
      );
      if (runnableCompatible.length === 0) {
        setModelLoadError({
          connectionId: modelScanConnectionId,
          message: requiresLiveCyberAfeiScan
            ? "赛博阿飞已扫描到相关模型，但当前都没有已验证的画布协议；模型会显示为禁用且不会提交扣费"
            : requiresLiveChentuScan
              ? "辰途已扫描到相关模型，但当前都没有已验证的画布协议；模型会显示为禁用且不会提交扣费"
              : requiresLiveFriModelScan
                ? "FriModel 已扫描到相关模型，但当前都没有可运行的图片协议；模型会显示为禁用且不会提交扣费"
              : "当前连接没有可运行的模型",
        });
        return;
      }
      const selectedUnavailable = compatible.find(
        (model) =>
          model.id === currentNode.data.model &&
          modelCanvasUnavailableReason(model) !== null,
      );
      if (selectedUnavailable) {
        setModelLoadError({
          connectionId: modelScanConnectionId,
          message: `${selectedUnavailable.id} 已由当前 Key 扫描到，但${modelCanvasUnavailableReason(selectedUnavailable)}，不会自动提交`,
        });
        return;
      }
      const hasExactModel = runnableCompatible.some(
        (model) => model.id === currentNode.data.model,
      );
      if (
        (requiresLiveCyberAfeiScan ||
          requiresLiveChentuScan ||
          requiresLiveFriModelScan) &&
        typeof currentNode.data.model === "string" &&
        currentNode.data.model.trim() &&
        !hasExactModel
      ) {
        setModelLoadError({
          connectionId: modelScanConnectionId,
          message: `${currentNode.data.model} 不在当前 Key 的最新扫描结果中，已禁止自动换模`,
        });
        return;
      }
      const currentParameters =
        (currentNode.data.parameters as
          Readonly<Record<string, unknown>> | undefined) ?? {};
      const model = modelDescriptorForSavedSelectionOrDefault(
        runnableCompatible,
        currentNode.data.model,
        currentParameters,
      );
      if (!model) {
        if (requiresAuthoritativeScan) {
          setModelLoadError({
            connectionId: modelScanConnectionId,
            message: `${currentNode.data.model} 不在最新模型目录中，已保留当前选择，不会自动换模`,
          });
        }
        return;
      }
      const migration = modelDiscoveryMigrationPatch(
        nodeType,
        currentNode.data,
        selectedConnection.provider,
        model,
        new Set(useCanvasStore.getState().edges.flatMap((edge) => edge.target === currentNode.id && edge.targetHandle ? [edge.targetHandle] : [])),
      );
      if (migration) updateNodeData(currentNode.id, migration, { origin: "metadata" });
    };
    if (
      localItems.length > 0 ||
      cachedItems !== undefined ||
      savedWeAiItems !== null
    )
      applyModels(localItems);
    // Opening/selecting a card reads the current inventory; only its explicit
    // refresh action is allowed to initiate a scan.
    const modelRequest = fetchModels(modelScanConnectionId);
    void modelRequest
      .then((items) => {
        applyModels(items);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (!requiresAuthoritativeScan && localItems.length > 0) {
          // Preserve the last useful rows while publishing this failed read's
          // provenance; a metadata Map update alone cannot notify React.
          setConnectionModels(current => settledConnectionModelScan(current, modelScanConnectionId,
            localItems, false, getCachedModelInventoryStatus(modelScanConnectionId)));
          return;
        }
        setConnectionModels({
          connectionId: modelScanConnectionId,
          items: [],
          authoritative: requiresAuthoritativeScan,
          loading: false,
          failed: true,
        });
        setModelLoadError({
          connectionId: modelScanConnectionId,
          message:
            error instanceof Error
              ? error.message
              : requiresLiveCyberAfeiScan
                ? "赛博阿飞实时模型扫描失败，已隐藏本地旧模型"
                : requiresLiveWeAiScan
                  ? "We-AI 实时模型扫描失败"
                : requiresLiveChentuScan
                  ? "辰途实时模型扫描失败，已隐藏本地旧模型"
                  : requiresLiveFriModelScan
                    ? "FriModel 实时模型扫描失败，已隐藏本地旧模型"
                  : "模型列表读取失败",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [
    connections,
    modelScanRevision,
    verificationRevision,
    modelScanConnectionId,
    modelScanNodeId,
    resolveModelsForPresentation,
    updateNodeData,
  ]);

  const connectionSourceKind = connectionMenu?.sourceKind;
  const connectionOptions = useMemo(
    () =>
      connectionSourceKind
        ? getAutoConnectionOptions(connectionSourceKind)
        : [],
    [connectionSourceKind],
  );
  const placeAssetsOnCanvas = useCallback(
    (items: AssetView[], position: { x: number; y: number }, shouldCheckpoint = true) => {
      if (!canEditCanvas()) return;
      const media = items.filter(
        (asset): asset is AssetView & { kind: "image" | "video" | "audio" } =>
          asset.kind === "image" ||
          asset.kind === "video" ||
          asset.kind === "audio",
      );
      if (media.length === 0) return;
      if (shouldCheckpoint) checkpoint(true);
      const state = useCanvasStore.getState();
      const ordered = sortCanvasArrangementItems(media, arrangementOrder, asset => asset.name, asset => asset.id);
      const added = placeImportedNodeBatch(ordered.map(asset => createAssetInputNode(asset, position)),
        state.nodes, position, importBatchesRef.current, activeProjectIdRef.current);
      const nextNodes = [...state.nodes.map(node => ({ ...node, selected: false })), ...added];
      setNodes(nextNodes);
      setSelectedId(added.at(-1)?.id ?? null);
      scheduleSave(nextNodes, state.edges);
    },
    [arrangementOrder, canEditCanvas, checkpoint, scheduleSave, setNodes, setSelectedId],
  );

  const handleUpload = useCallback(
    async (file: File, announceSuccess = true) => {
      try {
        const importable = await prepareImportableMediaFile(file);
        if (!importable) throw new Error("图片、视频或音频格式不受支持");
        if (importable !== file)
          showToast(`已自动转换为可导入格式：${importable.name}`, "success");
        const asset = await uploadAsset(importable);
        setAssets((current) => [
          asset,
          ...current.filter((item) => item.id !== asset.id),
        ]);
        void archiveProjectAssets(canvasId ?? "", [asset.id]).catch(() => undefined);
        if (announceSuccess) showToast("素材已加入素材库", "success");
        return asset;
      } catch (error) {
        showToast(error instanceof Error ? error.message : "上传失败", "error");
        return null;
      }
    },
    [canvasId, showToast],
  );

  const prepareFilesForImport = useCallback(
    async (files: readonly File[]) => {
      const prepared = await mapWithConcurrency(files, 2, async (file) => {
        try {
          const importable = await prepareImportableMediaFile(file);
          if (!importable) {
            showToast(`不支持的素材格式：${file.name}`, "error");
            return null;
          }
          if (importable !== file)
            showToast(`已自动转换为可导入格式：${importable.name}`, "success");
          if (importable.type.startsWith("image/") && typeof createImageBitmap === "function") {
            try {
              const bitmap = await createImageBitmap(importable);
              if (bitmap.width > 0 && bitmap.height > 0) importFileAspectRatios.set(importable, bitmap.width / bitmap.height);
              bitmap.close();
            } catch {
              // The preview load will supply dimensions for unsupported bitmap codecs.
            }
          }
          return importable;
        } catch (error) {
          showToast(
            error instanceof Error ? error.message : `${file.name} 转换失败`,
            "error",
          );
          return null;
        }
      });
      return prepared.filter((file): file is File => Boolean(file));
    },
    [showToast],
  );

  const revokePendingPreview = useCallback((nodeId: string) => {
    const previewUrl = pendingPreviewUrlsRef.current.get(nodeId);
    if (!previewUrl) return;
    pendingPreviewUrlsRef.current.delete(nodeId);
    URL.revokeObjectURL(previewUrl);
  }, []);

  const unregisterPendingNativeDrop = useCallback(
    (contentKey: string, nodeId: string) => {
      const entries = pendingNativeDropsRef.current.get(contentKey);
      if (!entries) return;
      const remaining = entries.filter((entry) => entry.nodeId !== nodeId);
      if (remaining.length > 0)
        pendingNativeDropsRef.current.set(contentKey, remaining);
      else pendingNativeDropsRef.current.delete(contentKey);
    },
    [],
  );

  const beginPendingAssetImports = useCallback(
    (files: readonly File[], position: { x: number; y: number }, importedAssets: readonly AssetView[] = []) => {
      if (!canEditCanvas()) return [];
      if (files.length === 0 && importedAssets.length === 0) return [];
      checkpoint(true);
      const state = useCanvasStore.getState();
      const pending = sortCanvasArrangementItems(files, arrangementOrder, file => file.name).map((file): PendingAssetImport => {
        const created = createPendingAssetInputNode(
          file,
          position,
        );
        if (created.previewUrl)
          pendingPreviewUrlsRef.current.set(
            created.node.id,
            created.previewUrl,
          );
        return {
          file,
          node: created.node,
          nodeId: created.node.id,
          ...(created.previewUrl ? { previewUrl: created.previewUrl } : {}),
        };
      });
      const imported = importedAssets.map(asset => createAssetInputNode(asset, position));
      const ordered = sortCanvasArrangementItems([...imported, ...pending.map(item => item.node)], arrangementOrder, node => node.data.label, node => node.id);
      const additions = placeImportedNodeBatch(ordered, state.nodes, position, importBatchesRef.current, activeProjectIdRef.current);
      const nextNodes = [...state.nodes.map(node => ({ ...node, selected: false })), ...additions];
      useCanvasStore.setState({
        nodes: nextNodes,
        selectedId: additions.at(-1)?.id ?? null,
      });
      graphRef.current = { nodes: nextNodes, edges: state.edges };
      if (imported.length > 0) scheduleSave(nextNodes, state.edges);
      return pending;
    },
    [arrangementOrder, canEditCanvas, checkpoint, scheduleSave],
  );

  const completePendingAssetImport = useCallback(
    (nodeId: string, asset: AssetView) => {
      if (!canvasProjectIsReady()) return false;
      const state = useCanvasStore.getState();
      const pendingNode = state.nodes.find((node) => node.id === nodeId);
      if (!pendingNode) {
        revokePendingPreview(nodeId);
        return false;
      }
      const completed = createAssetInputNode(
        asset,
        pendingNode.position,
      );
      if (typeof completed.data.mediaAspectRatio === "number") {
        const width = nodeDimensions(pendingNode).width;
        completed.style = { ...pendingNode.style, width, height: Math.min(760, Math.max(230, width / completed.data.mediaAspectRatio + 82)) };
      }
      const nextNodes = repairImportedNodes(state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...completed,
              id: nodeId,
              position: node.position,
              selected: node.selected,
              ...(node.style && !completed.data.mediaAspectRatio ? { style: node.style } : {}),
            }
          : node,
      ), importBatchesRef.current, nodeId);
      useCanvasStore.setState({ nodes: nextNodes });
      graphRef.current = { nodes: nextNodes, edges: state.edges };
      revokePendingPreview(nodeId);
      scheduleSave(nextNodes, state.edges, state.viewport);
      return true;
    },
    [canvasProjectIsReady, revokePendingPreview, scheduleSave],
  );

  const failPendingAssetImport = useCallback(
    (nodeId: string) => {
      if (!canvasProjectIsReady()) return;
      const state = useCanvasStore.getState();
      const nextNodes = state.nodes.filter((node) => node.id !== nodeId);
      if (nextNodes.length !== state.nodes.length) {
        useCanvasStore.setState({
          nodes: nextNodes,
          selectedId: state.selectedId === nodeId ? null : state.selectedId,
        });
        graphRef.current = { nodes: nextNodes, edges: state.edges };
      }
      revokePendingPreview(nodeId);
    },
    [canvasProjectIsReady, revokePendingPreview],
  );

  const uploadPendingAssetImports = useCallback(
    async (pending: readonly PendingAssetImport[]) => {
      const results = await mapWithConcurrency(pending, 3, async (item) => {
        const asset = await handleUpload(item.file, false);
        if (!asset) {
          failPendingAssetImport(item.nodeId);
          return false;
        }
        return completePendingAssetImport(item.nodeId, asset);
      });
      return results.filter(Boolean).length;
    },
    [completePendingAssetImport, failPendingAssetImport, handleUpload],
  );

  useEffect(() => {
    if (!canvasId || initialization.status !== "ready") return;
    let disposed = false;
    let polling = false;
    const consumerId = materialDropConsumerIdRef.current;
    const acquireConsumerLease = () => {
      try {
        const now = Date.now();
        const current = JSON.parse(
          window.localStorage.getItem(MATERIAL_DROP_LEASE_STORAGE_KEY) ??
            "null",
        ) as { id?: string; expiresAt?: number } | null;
        if (
          current?.id &&
          current.id !== consumerId &&
          Number(current.expiresAt) > now
        )
          return false;
        window.localStorage.setItem(
          MATERIAL_DROP_LEASE_STORAGE_KEY,
          JSON.stringify({ id: consumerId, expiresAt: now + 15_000 }),
        );
        const verified = JSON.parse(
          window.localStorage.getItem(MATERIAL_DROP_LEASE_STORAGE_KEY) ??
            "null",
        ) as { id?: string } | null;
        return verified?.id === consumerId;
      } catch {
        return true;
      }
    };
    const pollMaterialDrops = async () => {
      if (polling || disposed) return;
      const canvasIsVisible =
        typeof document.visibilityState !== "string" ||
        document.visibilityState === "visible";
      const canvasIsFocused =
        typeof document.hasFocus !== "function" || document.hasFocus();
      if (!canvasIsVisible || !canvasIsFocused || !acquireConsumerLease())
        return;
      polling = true;
      try {
        const drops = await fetchMaterialDrops();
        let pollBatch: CanvasImportBatch | null = null;
        for (const drop of drops) {
          if (disposed) break;
          // Only the foreground canvas should consume a desktop drag. This also
          // prevents another open canvas tab from claiming the same bridge event.
          const contentKey = nativeDropContentKey(drop);
          const now = Date.now();
          const unavailableNodeIds = new Set([
            ...nativeUploadInProgressRef.current,
            ...activeBridgeDropsRef.current,
          ]);
          const registeredEntries =
            pendingNativeDropsRef.current.get(contentKey) ?? [];
          const currentNodeIds = new Set(
            useCanvasStore.getState().nodes.map((node) => node.id),
          );
          const liveEntries = registeredEntries.filter(
            (entry) =>
              currentNodeIds.has(entry.nodeId) &&
              (now - entry.createdAt < NATIVE_DROP_DEDUPE_WINDOW_MS ||
                unavailableNodeIds.has(entry.nodeId)),
          );
          if (liveEntries.length > 0)
            pendingNativeDropsRef.current.set(contentKey, liveEntries);
          else pendingNativeDropsRef.current.delete(contentKey);
          const pendingEntry = availablePendingNativeDrop(
            liveEntries,
            unavailableNodeIds,
            now,
          );
          if (
            !pendingEntry &&
            liveEntries.some((entry) => unavailableNodeIds.has(entry.nodeId))
          ) {
            await discardMaterialDrop(drop.id);
            continue;
          }
          const pendingNodeId = pendingEntry?.nodeId;
          const recentAt = recentNativeDropsRef.current.get(contentKey) ?? 0;
          if (!pendingEntry && now - recentAt < NATIVE_DROP_DEDUPE_WINDOW_MS) {
            await discardMaterialDrop(drop.id);
            continue;
          }
          const canvasElement = canvasWrapRef.current;
          const flow = reactFlowRef.current;
          if (!canvasElement || !flow) continue;
          const rect = canvasElement.getBoundingClientRect();
          const hasScreenOrigin =
            Number.isFinite(window.screenX) && Number.isFinite(window.screenY);
          const sideFrame = hasScreenOrigin
            ? Math.max(0, (window.outerWidth - window.innerWidth) / 2)
            : 0;
          const topFrame = hasScreenOrigin
            ? Math.max(0, window.outerHeight - window.innerHeight - sideFrame)
            : 0;
          let clientX = hasScreenOrigin
            ? drop.screenX - (window.screenX + sideFrame)
            : Number.NaN;
          let clientY = hasScreenOrigin
            ? drop.screenY - (window.screenY + topFrame)
            : Number.NaN;
          const canUseDropPoint =
            Number.isFinite(clientX) &&
            Number.isFinite(clientY) &&
            clientX >= rect.left &&
            clientX <= rect.right &&
            clientY >= rect.top &&
            clientY <= rect.bottom;
          if (!canUseDropPoint) {
            // Embedded browsers do not always expose their OS window origin.
            // Falling back to the visible canvas center keeps the imported node
            // reachable instead of creating it at NaN coordinates.
            clientX = rect.left + rect.width / 2;
            clientY = rect.top + rect.height / 2;
          }
          const existingPendingNode = pendingNodeId
            ? useCanvasStore
                .getState()
                .nodes.find((node) => node.id === pendingNodeId)
            : undefined;
          const position =
            existingPendingNode?.position ??
            flow.screenToFlowPosition({
              x: clientX,
              y: clientY,
            });
          const pendingKind = drop.mimeType.startsWith("video/")
            ? "video"
            : drop.mimeType.startsWith("audio/")
              ? "audio"
              : "image";
          const optimisticNode =
            existingPendingNode ??
            (() => {
              const node = createNode(
                "asset-input",
                position,
              );
              node.id = `material-drop-${drop.id}`;
              node.data = {
                ...node.data,
                label: drop.name,
                description: "素材已放入画布，正在从素材管理导入…",
                assetKind: pendingKind,
                pendingImport: true,
                pendingPreviewUrl:
                  drop.previewAvailable && pendingKind === "image"
                    ? `/api/integrations/material-drops?preview=${encodeURIComponent(drop.id)}`
                    : undefined,
                outputs: [
                  port(
                    "asset",
                    pendingKind,
                    pendingKind === "video"
                      ? "视频"
                      : pendingKind === "audio"
                        ? "音频"
                        : "图片",
                  ),
                ],
              };
              return node;
            })();
          if (!existingPendingNode) {
            const state = useCanvasStore.getState();
            const previousBatch = pollBatch ?? bridgeImportBatchRef.current;
            const continuesBatch = previousBatch && previousBatch.projectId === activeProjectIdRef.current &&
              (pollBatch === previousBatch || now - (previousBatch.lastAt ?? 0) <= 1_500) &&
              Math.abs(previousBatch.anchor.x - position.x) <= 24 && Math.abs(previousBatch.anchor.y - position.y) <= 24;
            const batch: CanvasImportBatch = continuesBatch ? previousBatch : {
              nodeIds: [], positions: new Map(), anchor: position, projectId: activeProjectIdRef.current,
            };
            if (!continuesBatch) checkpoint(true);
            batch.nodeIds.push(optimisticNode.id);
            batch.lastAt = Date.now();
            pollBatch = batch;
            bridgeImportBatchRef.current = batch;
            const ids = new Set(batch.nodeIds);
            const batchNodes = [...state.nodes.filter(node => {
              const expected = batch.positions.get(node.id);
              return ids.has(node.id) && expected && Math.abs(expected.x - node.position.x) < .5 && Math.abs(expected.y - node.position.y) < .5;
            }), optimisticNode];
            const movableIds = new Set(batchNodes.map(node => node.id));
            const ordered = sortCanvasArrangementItems(batchNodes, arrangementOrderRef.current, node => node.data.label, node => node.id);
            batch.positions = placeCanvasBatch(ordered.map(node => ({ id: node.id, ...nodeDimensions(node) })), batch.anchor,
              state.nodes.filter(node => !movableIds.has(node.id) && !node.hidden).map(node => ({ id: node.id, position: node.position, ...nodeDimensions(node) })));
            importBatchesRef.current.set(optimisticNode.id, batch);
            const nextNodes = [...state.nodes, optimisticNode].map(node => ({ ...node,
              selected: ids.has(node.id), position: batch.positions.get(node.id) ?? node.position }));
            useCanvasStore.setState({
              nodes: nextNodes,
              selectedId: optimisticNode.id,
            });
            graphRef.current = { nodes: nextNodes, edges: state.edges };
          }
          activeBridgeDropsRef.current.add(optimisticNode.id);
          showToast(`正在后台导入：${drop.name}`);

          try {
            const asset = await claimMaterialDrop(drop.id);
            if (disposed || !instanceActive.current) return;
            void archiveProjectAssets(canvasId, [asset.id]).catch(() => undefined);
            setAssets((current) => [
              asset,
              ...current.filter((item) => item.id !== asset.id),
            ]);
            const handledAt = Date.now();
            recentNativeDropsRef.current.set(contentKey, handledAt);
            if (pendingEntry) {
              bridgeHandledNativeDropsRef.current.set(
                optimisticNode.id,
                handledAt,
              );
              unregisterPendingNativeDrop(contentKey, optimisticNode.id);
            }
            const placed = completePendingAssetImport(optimisticNode.id, asset);
            if (placed) showToast(
              canUseDropPoint
                ? `已从素材管理拖入：${asset.name}`
                : `已从素材管理拖入：${asset.name}（已放到画布中央）`,
            );
          } catch (error) {
            if (disposed || !instanceActive.current) return;
            if (existingPendingNode) {
              useCanvasStore.setState((state) => ({
                nodes: state.nodes.map((node) =>
                  node.id === optimisticNode.id
                    ? {
                        ...node,
                        data: {
                          ...node.data,
                          description: "本地桥接未完成，正在改用浏览器上传…",
                        },
                      }
                    : node,
                ),
              }));
            } else {
              failPendingAssetImport(optimisticNode.id);
              showToast(
                error instanceof Error ? error.message : "素材管理拖入失败",
                "error",
              );
            }
          } finally {
            activeBridgeDropsRef.current.delete(optimisticNode.id);
          }
        }
        const cutoff = Date.now() - 12_000;
        for (const [key, createdAt] of recentNativeDropsRef.current) {
          if (createdAt < cutoff) recentNativeDropsRef.current.delete(key);
        }
      } catch (error) {
        if (!disposed)
          showToast(
            error instanceof Error ? error.message : "素材管理拖入失败",
            "error",
          );
      } finally {
        polling = false;
      }
    };
    materialDropPollRef.current = pollMaterialDrops;
    void pollMaterialDrops();
    // Desktop bridge drops do not need a four-requests-per-second idle loop.
    // A 750 ms foreground poll still feels immediate while cutting idle API
    // traffic by two thirds.
    const timer = window.setInterval(() => void pollMaterialDrops(), 750);
    window.addEventListener("focus", pollMaterialDrops);
    return () => {
      disposed = true;
      if (materialDropPollRef.current === pollMaterialDrops)
        materialDropPollRef.current = null;
      window.clearInterval(timer);
      window.removeEventListener("focus", pollMaterialDrops);
      try {
        const current = JSON.parse(
          window.localStorage.getItem(MATERIAL_DROP_LEASE_STORAGE_KEY) ??
            "null",
        ) as { id?: string } | null;
        if (current?.id === consumerId)
          window.localStorage.removeItem(MATERIAL_DROP_LEASE_STORAGE_KEY);
      } catch {
        // Ignore unavailable storage during teardown.
      }
    };
  }, [
    canvasId,
    checkpoint,
    completePendingAssetImport,
    failPendingAssetImport,
    initialization.status,
    showToast,
    unregisterPendingNativeDrop,
  ]);

  const importCanvasFiles = useCallback(
    async (files: File[], source: "clipboard" | "picker") => {
      const flow = reactFlowRef.current;
      if (!flow || !canEditCanvas() || files.length === 0) return;
      const importableFiles = await prepareFilesForImport(files);
      if (!canEditCanvas() || importableFiles.length === 0) return;
      const bounds = canvasWrapRef.current?.getBoundingClientRect();
      const position = flow.screenToFlowPosition({
        x: bounds ? bounds.left + bounds.width / 2 : window.innerWidth / 2,
        y: bounds ? bounds.top + bounds.height / 2 : window.innerHeight / 2,
      });
      const label = source === "clipboard" ? "张剪贴板图片" : "个素材";
      showToast(`已放入 ${importableFiles.length} ${label}，正在导入…`);
      const pending = beginPendingAssetImports(importableFiles, position);
      const completed = await uploadPendingAssetImports(pending);
      if (canEditCanvas() && completed === pending.length && completed > 0)
        showToast(`已完成 ${completed} ${label}导入`, "success");
    },
    [
      beginPendingAssetImports,
      canEditCanvas,
      prepareFilesForImport,
      showToast,
      uploadPendingAssetImports,
    ],
  );

  useEffect(() => {
    if (initialization.status !== "ready") return;
    const handler = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return;
      const target =
        event.target instanceof Element ? (event.target as HTMLElement) : null;
      const editing = Boolean(
        target?.closest("input, textarea, select, [contenteditable='true']"),
      );
      const modalOpen = Boolean(
        document.querySelector(
          '[role="dialog"]:not(.node-config-popover), .connection-menu, .canvas-create-menu, .project-menu, .project-context-menu',
        ),
      );
      const interactiveControl = Boolean(
        target?.closest(
          "button, a, [role='menuitem'], .project-menu-backdrop, .project-context-menu-backdrop, .mobile-backdrop",
        ),
      );
      if (editing || modalOpen || interactiveControl) return;

      const candidates = filesFromClipboard(event.clipboardData);
      const images = preferNamedClipboardImages(
        candidates
          .map((file, index) => normalizeClipboardImageFile(file, index))
          .filter((file): file is File => Boolean(file)),
      );

      if (images.length > 0) {
        event.preventDefault();
        void importCanvasFiles(images, "clipboard");
        return;
      }
      if (candidates.some((file) => file.type.startsWith("image/"))) {
        event.preventDefault();
        showToast("剪贴板中的图片格式不受支持，请复制 PNG、JPG、WebP 或 GIF");
        return;
      }
      const clipboard = readNodeClipboard(event.clipboardData);
      if (clipboard && pasteCopiedNodes({ clipboard })) event.preventDefault();
    };
    window.addEventListener("paste", handler, true);
    return () => window.removeEventListener("paste", handler, true);
  }, [initialization.status, pasteCopiedNodes, importCanvasFiles, showToast]);

  const mergeSelectedDrawings = useCallback(async () => {
    if (selectedDrawingIds.size === 0 || mergingDrawings) return;
    const selected = useCanvasStore
      .getState()
      .drawings.filter((stroke) => selectedDrawingIds.has(stroke.id));
    if (selected.length === 0) {
      setSelectedDrawingIds(new Set());
      return;
    }
    setMergingDrawings(true);
    try {
      const rendered = await renderDrawingStrokesToPng(selected);
      if (!instanceActive.current) return;
      const asset = await uploadAsset(rendered.file);
      if (!instanceActive.current || saveSuspended.current) return;
      void archiveProjectAssets(canvasId ?? "", [asset.id]).catch(() => undefined);
      checkpoint(true);
      const state = useCanvasStore.getState();
      const nextDrawings = state.drawings.filter(
        (stroke) => !selectedDrawingIds.has(stroke.id),
      );
      const node = createAssetInputNode(
        asset,
        { x: rendered.bounds.minX, y: rendered.bounds.minY },
      );
      const nodeWidth = 320;
      node.style = {
        width: nodeWidth,
        height: Math.max(140, Math.min(520, nodeWidth / rendered.aspectRatio)),
      };
      node.data = {
        ...node.data,
        label: `涂鸦图片 · ${selected.length} 笔`,
        description: "由画布中选中的涂鸦合并，可连接到图片模型的参考图输入",
        mediaAspectRatio: rendered.aspectRatio,
      };
      const nextNodes = [...state.nodes, node];
      setAssets((current) => [
        asset,
        ...current.filter((item) => item.id !== asset.id),
      ]);
      setDrawings(nextDrawings);
      setNodes(nextNodes);
      setSelectedId(node.id);
      setSelectedDrawingIds(new Set());
      changeCanvasMode("pan");
      scheduleSave(nextNodes, state.edges, state.viewport, nextDrawings);
      showToast(`已将 ${selected.length} 条涂鸦合并为图片素材节点`, "success");
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "涂鸦合并失败",
        "error",
      );
    } finally {
      setMergingDrawings(false);
    }
  }, [
    changeCanvasMode,
    canvasId,
    checkpoint,
    mergingDrawings,
    scheduleSave,
    selectedDrawingIds,
    setDrawings,
    setNodes,
    setSelectedId,
    showToast,
  ]);

  const onCanvasDragOver = useCallback((event: ReactDragEvent) => {
    // Native drags from Electron and Windows Explorer do not consistently
    // expose the `Files` type during dragover. Accept the drag at the canvas
    // boundary first, then validate its actual payload on drop.
    event.preventDefault();
    event.stopPropagation();
    if (!canEditCanvas()) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    setDropActive(true);
  }, [canEditCanvas]);

  const onCanvasDrop = useCallback(
    async (event: ReactDragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setDropActive(false);
      if (!canEditCanvas()) return;
      setCanvasMenu(null);
      setConnectionMenu(null);
      const position = reactFlowRef.current?.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      if (!position) return;

      const draggedNodeType = event.dataTransfer.getData(NODE_CARD_DRAG_TYPE);
      if (isDraggableNodeType(draggedNodeType)) { insertNodeAt(draggedNodeType, position); return; }

      const assetId = event.dataTransfer.getData(ASSET_DRAG_TYPE);
      if (assetId) {
        const asset = assets.find((item) => item.id === assetId);
        if (asset) placeAssetsOnCanvas([asset], position);
        return;
      }

      const stringPayloads = Array.from(event.dataTransfer.types).flatMap(
        (type) => {
          try {
            const data = event.dataTransfer.getData(type);
            return data ? [{ type, data }] : [];
          } catch {
            return [];
          }
        },
      );
      const droppedSources = droppedMediaUrlsFromStrings(stringPayloads);
      let files = await prepareFilesForImport(
        await filesFromNativeDrop(
          Array.from(event.dataTransfer.files),
          Array.from(event.dataTransfer.items),
        ),
      );
      if (!canEditCanvas()) return;
      let downloadedAssets: AssetView[] = [];
      let sourceFailures: Array<{ index: number; message: string }> = [];
      if (files.length === 0 && droppedSources.length > 0) {
        const inlineSources = droppedSources.filter((source) =>
          source.startsWith("data:"),
        );
        const downloadableSources = droppedSources.filter(
          (source) => !source.startsWith("data:"),
        );
        if (inlineSources.length > 0)
          files = await prepareFilesForImport(
            await filesFromDroppedMediaUrls(inlineSources),
          );
        if (!canEditCanvas()) return;
        if (downloadableSources.length > 0) {
          showToast("正在下载微信/网页拖入的素材…");
          try {
            const imported =
              await importDroppedMediaSources(downloadableSources);
            if (!canEditCanvas()) return;
            downloadedAssets = imported.assets;
            sourceFailures = imported.failures;
            void archiveProjectAssets(
              canvasId ?? "",
              imported.assets.map((asset) => asset.id),
            ).catch(() => undefined);
          } catch (error) {
            sourceFailures = [
              {
                index: 0,
                message:
                  error instanceof Error ? error.message : "拖入素材下载失败",
              },
            ];
          }
        }
      }
      if (!canEditCanvas()) return;
      if (files.length === 0 && downloadedAssets.length === 0) {
        showToast(
          sourceFailures[0]?.message ??
            "微信未提供可读取的文件或下载地址；请先点开原图再拖入",
          "error",
        );
        return;
      }
      if (downloadedAssets.length > 0) {
        setAssets((current) => [
          ...downloadedAssets,
          ...current.filter(
            (item) => !downloadedAssets.some((asset) => asset.id === item.id),
          ),
        ]);
        if (files.length === 0) placeAssetsOnCanvas(downloadedAssets, position);
      }
      if (files.length === 0) {
        showToast(
          sourceFailures.length > 0
            ? `已导入 ${downloadedAssets.length} 个素材，${sourceFailures.length} 个下载失败：${sourceFailures[0]?.message}`
            : `已下载并导入 ${downloadedAssets.length} 个素材`,
          "success",
        );
        return;
      }
      const pending = beginPendingAssetImports(files, position, downloadedAssets);
      const registeredAt = Date.now();
      for (const item of pending) {
        const contentKey = nativeDropContentKey(item.file);
        const entries = pendingNativeDropsRef.current.get(contentKey) ?? [];
        pendingNativeDropsRef.current.set(contentKey, [
          ...entries,
          { nodeId: item.nodeId, createdAt: registeredAt },
        ]);
      }
      showToast(
        files.length === 1
          ? "素材已放入画布，正在后台导入…"
          : `已放入 ${files.length} 个素材，正在并行导入…`,
      );

      // Ask the local material bridge immediately and once more after its
      // event has had a moment to arrive. This replaces the old unconditional
      // 550ms pause while still preventing duplicate imports from Electron.
      void materialDropPollRef.current?.();
      await new Promise<void>((resolve) => window.setTimeout(resolve, 80));
      await materialDropPollRef.current?.();
      if (!canvasProjectIsReady()) return;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
      await materialDropPollRef.current?.();

      const results = await mapWithConcurrency(pending, 3, async (item) => {
        if (!canvasProjectIsReady()) return false;
        const contentKey = nativeDropContentKey(item.file);
        const bridgeDeadline = Date.now() + 15_000;
        while (
          activeBridgeDropsRef.current.has(item.nodeId) &&
          Date.now() < bridgeDeadline
        )
          await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
        if (activeBridgeDropsRef.current.has(item.nodeId)) return false;
        if (!canvasProjectIsReady()) return false;
        const bridgeHandledAt =
          bridgeHandledNativeDropsRef.current.get(item.nodeId) ?? 0;
        if (Date.now() - bridgeHandledAt < NATIVE_DROP_DEDUPE_WINDOW_MS) {
          bridgeHandledNativeDropsRef.current.delete(item.nodeId);
          unregisterPendingNativeDrop(contentKey, item.nodeId);
          return true;
        }
        nativeUploadInProgressRef.current.add(item.nodeId);
        try {
          const asset = await handleUpload(item.file, false);
          if (!asset) {
            failPendingAssetImport(item.nodeId);
            return false;
          }
          recentNativeDropsRef.current.set(contentKey, Date.now());
          return completePendingAssetImport(item.nodeId, asset);
        } finally {
          nativeUploadInProgressRef.current.delete(item.nodeId);
          bridgeHandledNativeDropsRef.current.delete(item.nodeId);
          unregisterPendingNativeDrop(contentKey, item.nodeId);
        }
      });
      const completed = results.filter(Boolean).length;
      if (!canvasProjectIsReady()) return;
      // Some Electron/WeChat builds expose a non-empty virtual File whose
      // bytes cannot actually be read. If that upload failed, retry the text
      // URL/cache-path payload through the downloader instead of asking the
      // user to save the media manually.
      if (completed === 0 && downloadedAssets.length === 0) {
        const fallbackSources = droppedSources.filter(
          (source) => !source.startsWith("data:"),
        );
        if (fallbackSources.length > 0) {
          showToast("正在重试下载微信拖入的素材…");
          try {
            const imported = await importDroppedMediaSources(fallbackSources);
            if (!canEditCanvas()) return;
            downloadedAssets = imported.assets;
            sourceFailures = imported.failures;
            void archiveProjectAssets(
              canvasId ?? "",
              imported.assets.map((asset) => asset.id),
            ).catch(() => undefined);
            if (downloadedAssets.length > 0) {
              setAssets((current) => [
                ...downloadedAssets,
                ...current.filter(
                  (item) =>
                    !downloadedAssets.some((asset) => asset.id === item.id),
                ),
              ]);
              placeAssetsOnCanvas(downloadedAssets, position, false);
            }
          } catch (error) {
            sourceFailures = [
              {
                index: 0,
                message:
                  error instanceof Error
                    ? error.message
                    : "微信拖入素材下载失败",
              },
            ];
          }
        }
      }
      const totalCompleted = completed + downloadedAssets.length;
      if (totalCompleted > 0)
        showToast(
          sourceFailures.length > 0
            ? `已完成 ${totalCompleted} 个素材导入，${sourceFailures.length} 个下载失败`
            : `已完成 ${totalCompleted} 个素材导入`,
          "success",
        );
      else if (sourceFailures.length > 0)
        showToast(sourceFailures[0]?.message ?? "素材导入失败", "error");
    },
    [
      insertNodeAt,
      assets,
      canEditCanvas,
      canvasProjectIsReady,
      beginPendingAssetImports,
      completePendingAssetImport,
      failPendingAssetImport,
      handleUpload,
      placeAssetsOnCanvas,
      prepareFilesForImport,
      showToast,
      unregisterPendingNativeDrop,
      canvasId,
    ],
  );

  const openCanvasMenu = useCallback((event: MouseEvent | ReactMouseEvent) => {
    event.preventDefault();
    if (!canEditCanvas()) return;
    const position = reactFlowRef.current?.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    if (!position) return;
    setConnectionMenu(null);
    setNodeMenu(null);
    setCanvasMenu({
      x: Math.min(Math.max(12, event.clientX), window.innerWidth - 196),
      y: Math.min(Math.max(62, event.clientY), window.innerHeight - 272),
      position,
    });
  }, [canEditCanvas]);

  const openNodeMenu = useCallback(
    (event: MouseEvent | ReactMouseEvent, node: CanvasNode) => {
      event.preventDefault();
      if (event.target instanceof Element)
        event.target.closest<HTMLElement>(".react-flow__node")?.focus({ preventScroll: true });
      setConnectionMenu(null);
      setCanvasMenu(null);
      selectCanvasNode(node.id);
      const nodeType = node.data.nodeType;
      setNodeMenu({
        x: Math.min(Math.max(12, event.clientX), window.innerWidth - 200),
        y: Math.min(Math.max(62, event.clientY), window.innerHeight - 240),
        nodeId: node.id,
        label:
          typeof node.data.label === "string" && node.data.label
            ? node.data.label
            : "节点",
        runnable:
          nodeType === "image-generation" || nodeType === "video-generation" || nodeType === "music-generation",
      });
    },
    [selectCanvasNode],
  );

  function exportProject(useConflictedSnapshot = false) {
    const conflictSnapshot = useConflictedSnapshot
      ? conflictedSave.current
      : null;
    const projectTitle =
      conflictSnapshot?.title?.trim() || title.trim() || "超级画布项目";
    const payload = JSON.stringify(
      {
        format: PROJECT_JSON_FORMAT,
        version: 1,
        title: projectTitle,
        exportedAt: new Date().toISOString(),
        graph: withoutLocalExecutionConfig(
          conflictSnapshot?.graph ??
          serializableGraph(nodes, edges, viewport, drawings),
        ),
      },
      null,
      2,
    );
    downloadBlob(
      new Blob([payload], { type: "application/json" }),
      `${safeDownloadBaseName(projectTitle)}.canvas.json`,
    );
  }

  async function exportPortableProject() {
    if (portableExportProgress) return;
    const projectTitle = title.trim() || "超级画布项目";
    const graph = serializableGraph(nodes, edges, viewport, drawings);
    const total = collectReferencedAssetIds(graph).length;
    setPortableExportProgress({ completed: 0, total });
    try {
      const archive = await createPortableProjectPackage({
        title: projectTitle,
        graph,
        assets: await fetchAssetsByIds(collectReferencedAssetIds(graph)),
        onProgress: (completed, progressTotal) =>
          setPortableExportProgress({ completed, total: progressTotal }),
      });
      downloadBlob(
        archive,
        `${safeDownloadBaseName(projectTitle)}${PROJECT_PACKAGE_EXTENSION}`,
      );
      showToast(
        total > 0 ? `完整项目包已导出（${total} 个素材）` : "完整项目包已导出",
        "success",
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "完整项目包导出失败",
        "error",
      );
    } finally {
      setPortableExportProgress(null);
      setProjectMenuOpen(false);
    }
  }

  async function importProject(file: File) {
    if (busy) {
      showToast("有生成任务正在运行，请等待任务结束后再导入项目", "error");
      return;
    }
    setProjectImportBusy(true);
    setProjectImportError(null);
    try {
      const prepared = await prepareProjectImport({
        file,
        fallbackTitle: title || "超级画布项目",
        fallbackViewport: viewport,
        availableAssetIds: new Set(assets.map((asset) => asset.id)),
      });
      if (prepared.source === "json" && prepared.missingAssetIds.length) {
        const available = await fetchAssetsByIds(prepared.missingAssetIds);
        const found = new Set(available.map(asset => asset.id));
        prepared.missingAssetIds = prepared.missingAssetIds.filter(id => !found.has(id));
        if (instanceActive.current) receiveAssets(available);
      }
      if (!instanceActive.current) return;
      setPendingProjectImport(prepared);
      setProjectImportBackup(true);
      setProjectImportProgress(null);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "项目文件预检失败",
        "error",
      );
    } finally {
      setProjectImportBusy(false);
    }
  }

  async function confirmProjectImport() {
    const prepared = pendingProjectImport;
    if (!prepared || projectImportBusy) return;
    if (!canvasId) {
      setProjectImportError("画布尚未初始化，无法导入");
      return;
    }
    if (busy) {
      setProjectImportError("有生成任务正在运行，请等待任务结束后再导入项目");
      return;
    }

    const uploadedForRollback: AssetView[] = [];
    let importSaveStarted = false;
    let importSaveConfirmed = false;
    setProjectImportBusy(true);
    setProjectImportError(null);
    setProjectImportProgress(
      prepared.source === "package"
        ? { completed: 0, total: prepared.packageAssets.length }
        : null,
    );
    try {
      const importTitle = projectImportTitle(prepared.title, canvasId, await fetchProjects());
      if (projectImportBackup) exportProject();
      const materialized = await uploadPreparedPackageAssets({
        prepared,
        upload: async (assetFile, review) => {
          const uploaded = await uploadAsset(assetFile);
          void archiveProjectAssets(canvasId, [uploaded.id]).catch(() => undefined);
          uploadedForRollback.push(uploaded);
          const restored = review ? await saveImageDesignReview(uploaded.id, { ...review, expectedRevision: 0 }) : uploaded;
          setAssets((current) => [
            restored,
            ...current.filter((asset) => asset.id !== uploaded.id),
          ]);
          return restored;
        },
        onProgress: (completed, totalCount) =>
          setProjectImportProgress({ completed, total: totalCount }),
      });
      if (!instanceActive.current || saveSuspended.current) throw new Error("画布已关闭，已取消导入");
      const importedGraph = materialized.graph;
      const importedViewport = importedGraph.viewport ?? viewport;
      const importedDrawings = importedGraph.drawings ?? [];
      const nextNodes = ensureGeneratedResultInputs(
        ensureGenerationNodeInputs(
          (importedGraph.nodes as CanvasNode[]).map((node) => ({
            ...node,
            type: "workflow" as const,
          })),
        ),
      );
      const nextEdges = filterEdgesToKnownPorts(
        nextNodes,
        keepLatestEdgePerNodePair(
          syncGeneratedResultEdges(
            nextNodes,
            importedGraph.edges as CanvasEdge[],
          ),
        ),
      );

      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      pendingSave.current = null;
      geometryCheckpoints.take();
      const importRequest = {
          canvasId,
          graph: serializableGraph(
            nextNodes,
            nextEdges,
            importedViewport,
            importedDrawings,
          ),
          title: importTitle,
      };
      importSaveStarted = true;
      await confirmImportedCanvasSave({
        expected: { id: canvasId, title: importTitle, graph: importRequest.graph },
        save: () => saveRequest(importRequest, false),
        read: () => fetchCanvas(canvasId),
      });
      importSaveConfirmed = true;
      if (!instanceActive.current || saveSuspended.current) return;
      checkpoint(true);
      setNodes(nextNodes);
      setEdges(nextEdges);
      setDrawings(importedDrawings);
      setViewport(importedViewport);
      setTitle(importTitle);
      setSelectedId(null);
      setSelectedDrawingIds(new Set());
      graphRef.current = { nodes: nextNodes, edges: nextEdges };
      reactFlowRef.current?.setViewport(importedViewport);
      setPendingProjectImport(null);
      setProjectImportProgress(null);
      if (prepared.source === "package") void refreshAssets();
      showToast(
        prepared.source === "package"
          ? `完整项目已导入：“${importTitle}”（${materialized.uploadedAssets.length} 个素材）`
          : `项目结构已导入并保存：“${importTitle}”`,
        "success",
      );
    } catch (error) {
      let cleanupFailed = 0;
      let rollbackAllowed = !importSaveStarted;
      let draftRecoveryFailed = false;
      if (importSaveStarted && importSaveDefinitelyRejected(error)) {
        try {
          if (!instanceActive.current || activeProjectIdRef.current !== canvasId || canvasRevision.current === null)
            throw new Error("画布已关闭");
          // saveRequest recorded the import before sending it. Restore the
          // still-visible editor and its configuration journal durably before
          // removing any temporary original it might otherwise recover.
          flushPendingEditorEdits();
          finishEditRef.current();
          const current = useCanvasStore.getState();
          const graph = serializableGraph(current.nodes, current.edges, current.viewport, current.drawings);
          const version = Math.max(Date.now(), draftVersion.current + 1);
          draftVersion.current = version;
          const restored = { canvasId, graph, title: current.title, draftVersion: version,
            pendingNodeConfigurations: synchronizePendingNodeConfigurations(canvasId, graph.nodes, undefined, canvasRevision.current ?? undefined) };
          await writeCanvasDraft({ canvasId, graph, title: current.title, baseRevision: canvasRevision.current, version, recoveryConflict: Boolean(saveConflictRef.current) });
          if (!instanceActive.current || activeProjectIdRef.current !== canvasId || draftVersion.current !== version)
            throw new Error("草稿写入期间画布或编辑已变化");
          if (saveConflictRef.current) conflictedSave.current = restored;
          rollbackAllowed = true;
        } catch { draftRecoveryFailed = true; }
      }
      if (uploadedForRollback.length > 0 && rollbackAllowed) {
        const cleanup = await deleteAssets(
          uploadedForRollback.map((asset) => asset.id),
          { onlyUnreferenced: true },
        );
        cleanupFailed = cleanup.failedIds.length;
        const deleted = new Set(cleanup.deletedIds);
        if (deleted.size > 0)
          setAssets((current) =>
            current.filter((asset) => !deleted.has(asset.id)),
          );
      }
      const message = importSaveConfirmed ? "导入已保存，界面更新失败，请重新加载；素材已保留" :
        error instanceof Error ? error.message : "项目导入失败";
      setProjectImportError(
        draftRecoveryFailed ? `${message}；本地草稿未能确认，素材已保留，请先导出当前画布备份并重新加载确认` : cleanupFailed > 0
          ? `${message}；另有 ${cleanupFailed} 个临时上传素材清理失败，请在素材库中手动删除`
          : message,
      );
    } finally {
      setProjectImportBusy(false);
      setProjectImportProgress(null);
    }
  }

  // Build search contents only while the menu is open. Large graphs should not
  // parse every prompt again when the user pans or resizes the canvas.
  async function renameCanvasProject(nextId: string, nextTitle: string) {

            if (nextId === canvasId) {
              await saveNow();
              await waitForCanvasSaves(nextId);
              if (!instanceActive.current) throw new Error("画布已关闭，请在首页重命名");
              saveSuspended.current = true;
            }
            try {
              return await trackCanvasSave(nextId, (async () => {
                const result = await onRenameProject(nextId, nextTitle);
                if (instanceActive.current && nextId === canvasId) {
                  canvasRevision.current = result.revision;
                  setTitle(result.project.title);
                }
                if (instanceActive.current) showToast("项目与文件夹已同步重命名", "success");
                return result;
              })());
            } finally {
              if (nextId === canvasId) saveSuspended.current = false;
            }

  }

  const [renameAction, setRenameAction] = useState<ProjectActionDialogState | null>(null);

  const modelSearchCandidates = useMemo(() => {
    if (!commandMenuOpen || !connectionsSettled) return [];
    return buildCanvasModelSearchCandidates(connections, connectionIsConfigured, connection => {
      if (connection.id === modelScanConnectionId && connectionModels.connectionId === connection.id &&
          connectionModels.authoritative && (connectionModels.loading || connectionModels.failed)) return [];
      // fetchConnections invalidates this cache when a Key, group or inventory changes.
      const cached = getCachedModels(connection.id);
      return cached ? withCurrentImageRequestParameters(connection, cached) : resolveModelsForPresentation(connection);
    });
  }, [commandMenuOpen, connectionsSettled, connections, modelScanConnectionId, connectionModels, resolveModelsForPresentation]);

  const canvasCommands: CanvasCommand[] = commandMenuOpen ? [
    ...(connectionsSettled ? [{ id: "create-image", label: "新建图片节点", description: "从提示词或参考图生成图片", group: "开始创作", icon: <ImageIcon size={18} />, onSelect: () => addNewNode("image-generation") }] : []),
    { id: "create-prompt", label: "新建提示词节点", description: "编写文案与结构化 Prompt", group: "开始创作", icon: <Type size={18} />, onSelect: () => addNewNode("prompt") },
    ...(connectionsSettled ? [{ id: "create-video", label: "新建视频节点", description: "创建视频生成工作流", group: "开始创作", icon: <Video size={18} />, onSelect: () => addNewNode("video-generation") }] : []),

    { id: "graphic-design", label: "打开平面设计", description: "海报、宣传图与多尺寸物料", group: "开始创作", icon: <Palette size={18} />, onSelect: openGraphicDesign },
    { id: "fit-all", label: "适应全部节点", description: "缩放到整张工作流", shortcut: "F", group: "画布操作", icon: <Maximize size={18} />, onSelect: fitViewToCanvas },
    ...(selectedId ? [{ id: "locate-selected", label: "定位所选节点", description: selectedNode?.data.label, group: "画布操作", icon: <ScanLine size={18} />, onSelect: () => locateCanvasNode(selectedId) }] : []),
    { id: "tidy", label: "一键整理画布", description: "整理连线和节点位置", group: "画布操作", icon: <LayoutGrid size={18} />, onSelect: tidyCanvasLayout },
    { id: "library", label: "节点与素材库", description: "导入素材并放入画布", group: "工作台", icon: <FolderOpen size={18} />, onSelect: () => { setMobileLibraryOpen(true); setMobileProjectsOpen(false); } },
    { id: "history", label: "历史生成", description: "查看作品、比稿与继续修改", group: "工作台", icon: <History size={18} />, onSelect: () => setHistoryOpen(true) },
    { id: "tasks", label: "任务中心", description: "查看运行历史与任务进度", group: "工作台", icon: <Play size={18} />, onSelect: () => setRunHistoryOpen(true) },
    { id: "files", label: "项目文件", description: "查看当前项目成品和草稿", group: "工作台", icon: <FolderOpen size={18} />, onSelect: openProjectFiles },

    { id: "settings", label: "供应商与模型设置", description: "管理 API、密钥和可用模型", group: "工作台", icon: <KeyRound size={18} />, onSelect: () => setSettingsOpen(true) },
    { id: "shortcuts", label: "键盘快捷键", shortcut: "?", group: "工作台", icon: <Keyboard size={18} />, onSelect: () => setShortcutsOpen(true) },
    ...nodes.filter((node) => !node.hidden).map((node): CanvasCommand => ({
      id: `node:${node.id}`,
      label: node.data.label || "未命名节点",
      description: `${node.data.nodeType === "prompt" ? "提示词" : node.data.nodeType === "image-generation" ? "图片生成" : node.data.nodeType === "video-generation" ? "视频生成" : node.data.nodeType === "music-generation" ? "音乐生成" : node.data.generatedResult ? "生成结果" : "画布节点"} · ${renderPromptParts(node.data.parts ?? []) || node.data.generatedPromptText || node.data.description || "点击定位到画布"}`,
      group: "画布节点",
      icon: node.data.nodeType === "prompt" ? <Type size={18} /> : node.data.nodeType === "video-generation" ? <Video size={18} /> : <ScanLine size={18} />,
      onSelect: () => locateCanvasNode(node.id),
    })),
  ] : [];

  const editorRail = useMemo(() => (
    <CanvasLeftRail ready={initialization.status === "ready"} leaving={leaving} connectionsReady={connectionsSettled}
      projectsOpen={mobileProjectsOpen} libraryOpen={mobileLibraryOpen} onAdd={addNewNode}
      onProjects={() => { setMobileProjectsOpen(open => !open); setMobileLibraryOpen(false); }}
      onLibrary={() => { setMobileLibraryOpen(open => !open); setMobileProjectsOpen(false); }}
      onGraphicDesign={openGraphicDesign} onHistory={() => setHistoryOpen(true)}
      onTasks={() => setRunHistoryOpen(true)} onProjectFiles={openProjectFiles} />
  ), [initialization.status, leaving, connectionsSettled, mobileProjectsOpen, mobileLibraryOpen, addNewNode, openGraphicDesign, openProjectFiles]);
  const canvasToolbar = <CanvasBottomToolbar
    canvasMode={canvasMode} drawingTool={drawingTool} changeCanvasMode={changeCanvasMode}
    activateDrawingTool={activateDrawingTool} brushColor={brushColor} brushSize={brushSize}
    setBrushColor={setBrushColor} setBrushSize={setBrushSize} selectedDrawingCount={selectedDrawingIds.size}
    mergingDrawings={mergingDrawings} mergeSelectedDrawings={mergeSelectedDrawings} selectedId={selectedId}
    selectedNodeLabel={selectedNode?.data.label} locateCanvasNode={locateCanvasNode} tidyCanvasLayout={tidyCanvasLayout}
    nodeCount={nodes.length} layoutAnimating={layoutAnimating} selectedNodeCount={selectedCanvasNodes.length}
    arrangementOrder={arrangementOrder} setArrangementOrder={setArrangementOrder}
    selectedHasGroup={selectedHasGroup} groupSelectedNodes={groupSelectedNodes} ungroupSelectedNodes={ungroupSelectedNodes} />;
  const canvasControls = useMemo(() => (
    <CanvasViewportControls zoom={viewport.zoom} fitViewToCanvas={fitViewToCanvas} showMinimap={showMinimap} showConnections={showConnections}
      showEffects={showEffects} toggleEffects={toggleEffects}
      onZoomOut={() => void reactFlowRef.current?.zoomOut({ duration: canvasMotionEnabled() ? 120 : 0 })}
      onZoomIn={() => void reactFlowRef.current?.zoomIn({ duration: canvasMotionEnabled() ? 120 : 0 })}
      onToggleMinimap={() => setShowMinimap(shown => !shown)} onToggleConnections={() => setShowConnections(shown => !shown)} />
  ), [viewport.zoom, fitViewToCanvas, showMinimap, showConnections, showEffects, toggleEffects]);

  const islandTasks = useMemo(() => collectIslandTasks(stablePresentedNodes, nodeRunStatuses, nodeRunPresentation, emptyIslandRunSnapshots), [stablePresentedNodes, nodeRunStatuses, nodeRunPresentation]);
  const openIslandTask = useCallback((task: IslandTask) => {
    locateCanvasNode(task.nodeId);
    if (failedIslandStatuses.has(task.status)) setRunHistoryOpen(true);
  }, [locateCanvasNode]);
  const openIslandTaskCenter = useCallback(() => setRunHistoryOpen(true), []);
  const handleIslandSaveIssue = useCallback(() => {
    if (saveConflict) setSaveConflictOpen(true);
    else if (saveState === "error") void saveNow().catch(() => undefined);
  }, [saveConflict, saveState, saveNow]);

  const canvasChrome = useMemo(() => (
<CanvasChrome
        project={<>
<button className="icon-button editor-home" type="button" aria-label="返回主界面" title={initialization.status === "error" ? "返回主界面" : "保存并返回主界面"} disabled={leaving || initialization.status === "loading"} onClick={() => void leaveCanvas(() => router.push("/"))}>
          <ArrowLeft size={18} />
        </button>
        <div className="brand">
          <span className="brand-mark">✦</span>
          <button className="editor-project-title" type="button" title={`${title} · 点击重命名`} aria-label="重命名当前画布" onClick={event => { const project = projects.find(item => item.id === projectId); if (project) setRenameAction({ mode: "rename", project, returnFocus: event.currentTarget }); }}><ReadableName text={title} /></button>
          <span className="brand-version">节点 {nodes.length} <span aria-hidden="true">·</span> 连线 {edges.length}</span>
        </div>
          <button
            type="button"
            className={`pill save-state is-${saveState}`}
            disabled={!saveConflict && saveState !== "error"}
            onClick={() => {
              if (saveConflict) setSaveConflictOpen(true);
              else if (saveState === "error") void saveNow().catch(() => undefined);
            }}
            aria-label={saveConflict ? "处理画布保存冲突" : "画布自动保存状态"}
            title={
              saveState === "conflict"
                  ? "画布已在其他窗口更新；点击处理保存冲突"
                  : draftStorageError
                    ? "浏览器本地草稿不可用，请在离开前确认服务器保存成功"
                  : saveState === "error"
                    ? "上次保存失败，修改仍保留在浏览器中"
                    : SAVE_STATE_LABEL[saveState]
            }
          >
            <span
              className={`node-status ${
                saveState === "error" || saveState === "conflict"
                    ? "failed"
                    : saveState === "saved"
                      ? "succeeded"
                      : "running"
              }`}
            />
            <span className="save-state-text">{SAVE_STATE_LABEL[saveState]}{draftStorageError && saveState !== "saved" ? " · 本地草稿不可用" : ""}</span>
          </button>
        </>}
        command={<DynamicIsland tasks={islandTasks} ready={initialization.status === "ready"} saveState={saveState} submitting={busy} onTask={openIslandTask} onTaskCenter={openIslandTaskCenter} onSaveIssue={handleIslandSaveIssue} />}
        actions={<div className="top-actions">
          <button className="icon-button canvas-command-trigger" type="button" aria-label="搜索模型、节点与操作" title="搜索模型、节点与操作 (Ctrl+K)" disabled={initialization.status !== "ready" || leaving} onClick={() => { flushPendingEditorEdits(); setCommandMenuOpen(true); }}><Search size={15} /></button>

          {runSyncError ? (
            <button
              type="button"
              className="pill save-state is-error"
              aria-label="重试任务状态同步"
              title="暂时无法读取任务状态，已保留现有任务；点击重新查询"
              onClick={() => window.dispatchEvent(new Event("canvas-reconcile-tasks"))}
            >
              <CircleAlert size={14} /><span className="save-state-text">状态同步失败 · 重试</span>
            </button>
          ) : null}
          <button
            className="icon-button"
            type="button"
            onClick={undo}
            aria-label="撤销"
            disabled={!historyAvailability.undo}
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={redo}
            aria-label="重做"
            disabled={!historyAvailability.redo}
            title="重做 (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
          <button
            className="button api-settings-button small"
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="API 设置"
            title="配置生图与生视频 API"
          >
            <KeyRound size={13} /><span className="api-settings-label">API 设置</span>
          </button>
          <button className="button editor-run" type="button" title="运行全部" onClick={runAll} disabled={nodes.length === 0 || busy || leaving}>
            <Play size={14} /> 运行全部
          </button>
          <button
            className="icon-button project-menu-toggle"
            type="button"
            onClick={() => setProjectMenuOpen((open) => !open)}
            aria-label="打开项目菜单"
            aria-expanded={projectMenuOpen}
            title="项目菜单"
          >
            <MoreHorizontal size={16} />
          </button>

        </div>}
      />
  ), [title, nodes.length, edges.length, projects, projectId, initialization.status, leaving,
    saveState, saveConflict, draftStorageError, runSyncError, busy,
    historyAvailability.undo, historyAvailability.redo, projectMenuOpen,
    islandTasks, openIslandTask, openIslandTaskCenter, handleIslandSaveIssue,
    leaveCanvas, redo, router, runAll, saveNow, undo]);

  return (
    <>
    <CanvasShellFrame hasDock={parameterCards.length > 0} dockCollapsed={parameterDockCollapsed}
      minimap={showMinimap} motion={showEffects} leaving={leaving}>
      {canvasChrome}
      {projectMenuOpen ? (
        <>
          <button
            className="project-menu-backdrop"
            type="button"
            aria-label="关闭项目菜单"
            onClick={() => setProjectMenuOpen(false)}
          />
          <div className="project-menu" role="menu" aria-label="项目操作">
            <div className="project-menu-theme" role="none"><ThemeControl compact /></div>
            <div className="project-menu-divider" />
            <button type="button" role="menuitem" onClick={() => { setProjectMenuOpen(false); flushPendingEditorEdits(); setCommandMenuOpen(true); }}><Search size={14} />搜索模型、节点与操作<span className="project-menu-hint">Ctrl+K</span></button>

            <button type="button" role="menuitem" onClick={() => { setProjectMenuOpen(false); setSettingsOpen(true); }}><KeyRound size={14} />API 设置</button>
            <button type="button" role="menuitem" aria-label="打开项目文件" onClick={() => { setProjectMenuOpen(false); openProjectFiles(); }}><FolderOpen size={14} />项目文件</button>
            <button type="button" role="menuitem" aria-label="键盘快捷键" onClick={() => { setProjectMenuOpen(false); setShortcutsOpen(true); }}><Keyboard size={14} />键盘快捷键<span className="project-menu-hint">?</span></button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setProjectMenuOpen(false);
                void saveNow()
                  .then(() => showToast("画布已保存", "success"))
                  .catch(() => undefined);
              }}
            >
              <RefreshCw size={14} /> 保存画布
              <span className="project-menu-hint">Ctrl+S</span>
            </button>
            <button
              type="button"
              role="menuitem"
              aria-label="导出结构 JSON"
              onClick={() => {
                setProjectMenuOpen(false);
                exportProject();
              }}
            >
              <Download size={14} /> 导出结构 JSON
              <span className="project-menu-hint">JSON</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={portableExportProgress !== null}
              onClick={() => {
                void exportPortableProject();
              }}
            >
              <Archive size={14} />
              {portableExportProgress
                ? portableExportProgress.total > 0
                  ? `正在打包 ${portableExportProgress.completed}/${portableExportProgress.total}`
                  : "正在打包…"
                : "导出完整项目包（含素材）"}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={projectImportBusy || busy}
              onClick={() => {
                setProjectMenuOpen(false);
                importInput.current?.click();
              }}
            >
              <Upload size={14} /> 导入 JSON / 完整项目包
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setProjectMenuOpen(false);
                setRunHistoryOpen(true);
              }}
            >
              <History size={14} /> 运行历史
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setProjectMenuOpen(false);
                appUpdates.open();
              }}
            >
              <RefreshCw size={14} /> 检查更新
              <span className="project-menu-hint">
                {`v${availableVersion ?? APP_VERSION}`}
              </span>
            </button>
            <div className="project-menu-divider" />
            <button
              className="danger"
              type="button"
              role="menuitem"
              onClick={() => {
                setProjectMenuOpen(false);
                if (!window.confirm("确定清空当前画布？此操作可通过撤销恢复。"))
                  return;
                checkpoint(true);
                setNodes([]);
                setEdges([]);
                setDrawings([]);
                setSelectedId(null);
                setSelectedDrawingIds(new Set());
                if (canvasId)
                  void saveGraph(canvasId, [], [], viewport, []).catch(
                    () => undefined,
                  );
              }}
            >
              <Trash2 size={14} /> 清空画布
            </button>
          </div>
        </>
      ) : null}
      <main className="workspace">
        {mobileLibraryOpen || mobileProjectsOpen ? (
          <button
            className="mobile-backdrop"
            type="button"
            aria-label="关闭面板"
            onClick={closeSidePanel}
          />
        ) : null}
        {editorRail}
        {mobileProjectsOpen ? <ProjectSidebar
          projects={projects}
          activeProjectId={projectId}
          onClose={closeSidePanel}
          onSelectProject={(nextId) => {
            void leaveCanvas(() => onSelectProject(nextId));
          }}
          onCreateProject={async (nextTitle) => { await saveNow(); await onCreateProject(nextTitle); }}
          onCleanupProject={async (nextId) => {
            await onCleanupProject(nextId);
            showToast("项目草稿已清理，成品文件保持不变", "success");
          }}
          onOpenProjectFolder={async (nextId) => {
            await onOpenProjectFolder(nextId);
            showToast("已打开项目文件夹", "success");
          }}
          onRenameProject={renameCanvasProject}
          onDeleteProject={async (nextId) => {
            if (nextId === canvasId) {
              await saveNow();
              saveSuspended.current = true;
            }
            try {
              const warning = await onDeleteProject(nextId);
              showToast(warning ?? "项目已删除", warning ? "error" : "success");
              return warning;
            } catch (error) {
              saveSuspended.current = false;
              throw error;
            }
          }}
        /> : null}
        {mobileLibraryOpen && <CanvasAssetSidebar
          assets={assets} total={assetTotal} hasMore={Boolean(assetNextCursor)} loading={loadingAssetPage}
          disabled={initialization.status !== "ready" || leaving} generationDisabled={!connectionsSettled}
          onClose={closeSidePanel} onLoadMore={loadMoreAssets} onUpload={handleUpload}
          onAdd={type => { addNewNode(type); closeSidePanel(); }}
          onPlace={asset => {
            const flow = reactFlowRef.current;
            const bounds = canvasWrapRef.current?.getBoundingClientRect();
            if (!flow || !bounds || !canEditCanvas()) return;
            const area = readUsableCanvas();
            const position = flow.screenToFlowPosition({ x: bounds.left + area.x + area.width / 2, y: bounds.top + area.y + area.height / 2 });
            receiveAssets([asset]);
            placeAssetsOnCanvas([asset], position);
            closeSidePanel();
          }}
        />}
        <section
          ref={canvasWrapRef}
          className={`canvas-wrap ${layoutAnimating ? "is-layout-animating" : ""} ${dropActive ? "drop-active" : ""} ${showConnections ? "" : "connections-hidden"} ${showEffects ? "" : "effects-paused"} ${viewport.zoom < .55 ? "low-detail" : ""}`}
          style={{ "--connection-color": `var(--port-${connectingFrom?.kind.replace(/\[\]$/u, "") ?? "text"}, var(--accent))` } as CSSProperties}
          onPointerDownCapture={() => layoutAnimationRef.current?.finish()}
          onDragEnterCapture={onCanvasDragOver}
          onDragOverCapture={onCanvasDragOver}
          onDragLeaveCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node))
              setDropActive(false);
          }}
          onDropCapture={(event) => void onCanvasDrop(event)}
        >
          <CanvasInteractionFeedback />
          <CanvasPortLabels />
          {canvasToolbar}
          <ReactFlow
            nodes={renderedNodes}
            edges={displayedEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            connectionRadius={32}
            connectionLineStyle={connectionLineStyle}
            onNodesChange={onNodesChangeWrapped}
            onEdgesChange={onEdgesChangeWrapped}
            onNodeDragStart={onNodeDragStart}
            onNodeDragStop={onNodeDragStop}
            onConnect={onConnect}
            onConnectStart={onConnectStart}
            onConnectEnd={onConnectEnd}
            isValidConnection={isValidConnection}
            onPaneContextMenu={openCanvasMenu}
            onNodeContextMenu={openNodeMenu}
            onPaneClick={onCanvasPaneClick}
            onNodeClick={dismissNodeMenu}
            onMoveStart={dismissNodeMenu}
            onInit={onFlowInit}
            onMoveEnd={onMoveEnd}
            fitView={false}
            minZoom={CANVAS_MIN_ZOOM}
            maxZoom={CANVAS_MAX_ZOOM}
            panOnDrag={canvasMode === "pan" ? true : canvasMode === "select" ? selectionPanButtons : false}
            nodesDraggable={canvasMode === "pan" || canvasMode === "select"}
            nodesConnectable={canvasMode === "pan" || canvasMode === "select"}
            elementsSelectable={canvasMode === "pan" || canvasMode === "select"}
            selectionOnDrag={canvasMode === "select"}
            edgesFocusable
            // An open panel extends beyond the node's measured bounds. Keep it
            // mounted when panning its node offscreen to reach the lower fields.
            onlyRenderVisibleElements={shouldCullCanvasNodes(nodes.length, openConfigurationNodeIds.size, legacyCanvasCullingRequested())}
            selectionKeyCode={canvasMode === "select" ? null : "Control"}
            multiSelectionKeyCode="Control"
            selectionMode={SelectionMode.Partial}
            deleteKeyCode={null}
            proOptions={reactFlowProOptions}
          >
            <CanvasBatchOutput sources={batchSources} bounds={batchBounds} hidden={layoutAnimating || (canvasMode !== "pan" && canvasMode !== "select")}
              onStart={source => { setConnectionMenu(null); setConnectingFrom({ ...source, sources: batchSources }); }} onEnd={onBatchConnectEnd} />
            <ViewportPortal>
              <div className="canvas-group-layer" aria-label="节点分组">
                {canvasGroups.map((group) => (
                  <div
                    className="canvas-node-group"
                    key={group.id}
                    style={{
                      left: group.position.x,
                      top: group.position.y,
                      width: group.width,
                      height: group.height,
                      "--group-accent": group.color,
                    } as CSSProperties}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => selectCanvasGroup(group.id)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        selectCanvasGroup(group.id);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    title="点击选择整个节点组"
                  >
                    <span className="canvas-node-group-header">
                      <span className="canvas-node-group-title">
                        <Combine size={13} />
                        <strong>{group.label}</strong>
                        <small>{group.count} 个节点</small>
                      </span>
                      <button
                        type="button"
                        aria-label={`解组${group.label}`}
                        title="解组"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          selectCanvasGroup(group.id);
                          window.setTimeout(() => ungroupSelectedNodes(), 0);
                        }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </ViewportPortal>
            <CanvasDotGrid />
            <CanvasLevelOfDetail />
            <LiuguangOverlay motion={showEffects} ready={initialization.status === "ready"} connectionsVisible={showConnections} interactive={canvasMode === "pan" || canvasMode === "select"} />
            <DrawingLayer
              drawings={drawings}
              previewRef={drawingPreview}
              selectedIds={selectedDrawingIds}
            />
            {canvasControls}
            {showMinimap && <MiniMap
              nodeColor={(node) =>
                node.data?.generatedResult ? "var(--port-result)" : ({ prompt: "var(--port-text)", "asset-input": "var(--port-asset)", "image-generation": "var(--port-image)", "video-generation": "var(--port-video)", "music-generation": "var(--port-audio)" }[String(node.data?.nodeType)] ?? "var(--port-result)")
              }
            />}
          {/* Keep drawing below the controls in the same stacking context. */}
          {canvasMode === "draw" || canvasMode === "select-drawing" ? (
            <div
              ref={drawingLayerRef}
              className={`canvas-drawing-input-layer ${canvasMode}`}
              tabIndex={-1}
              aria-label={
                canvasMode === "draw"
                  ? `画布${DRAWING_TOOL_LABEL[drawingTool]}区域`
                  : "涂鸦选择区域"
              }
              onPointerDown={onDrawingPointerDown}
              onPointerMove={onDrawingPointerMove}
              onPointerUp={(event) => finishDrawingInteraction(event)}
              onPointerCancel={(event) => finishDrawingInteraction(event, true)}
              onContextMenu={(event) => event.preventDefault()}
            />
          ) : null}
          </ReactFlow>
          {dropActive ? (
            <div className="canvas-drop-overlay" aria-hidden="true">
              <Upload size={22} />
              <span>放入画布</span>
            </div>
          ) : null}
          {initialization.status === "error" ? (
            <div className="canvas-empty-state" role="alert" aria-live="polite">
              <h2>画布加载失败</h2>
              <p>{initialization.message}</p>
              <div className="canvas-empty-actions">
                <button
                  className="button primary small"
                  type="button"
                  onClick={() => window.location.reload()}
                >
                  <RefreshCw size={13} /> 重新加载
                </button>
                <button
                  className="button small"
                  type="button"
                  disabled={leaving}
                  onClick={() => void leaveCanvas(() => router.push("/"))}
                >
                  <ArrowLeft size={13} /> 返回主界面
                </button>
              </div>
            </div>
          ) : initialization.status === "ready" &&
            nodes.length === 0 &&
            drawings.length === 0 &&
            (canvasMode === "pan" || canvasMode === "select") &&
            !dropActive ? (
            <section className="canvas-empty-state canvas-start" aria-label="开始创作">
              <h2>新建你的画布</h2>
              <div className="canvas-start-actions">
                <button type="button" onClick={() => addNewNode("image-generation")} disabled={!connectionsSettled || leaving}>
                  <ImageIcon size={18} aria-hidden="true" />图片节点
                </button>
                <button type="button" onClick={() => addNewNode("video-generation")} disabled={!connectionsSettled || leaving}>
                  <Video size={18} aria-hidden="true" />视频节点
                </button>
                <button type="button" onClick={() => addNewNode("prompt")} disabled={leaving}>
                  <Type size={18} aria-hidden="true" />提示词
                </button>
              </div>
              <div className="canvas-start-import">
                <button type="button" disabled={leaving} onClick={() => canvasImportInput.current?.click()}>
                  <Upload size={15} aria-hidden="true" />导入素材
                </button>
                <span>也可拖入图片、视频或音频</span>
                <input ref={canvasImportInput} type="file" accept="image/*,video/*,audio/*" multiple hidden aria-label="选择画布素材" onChange={event => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  void importCanvasFiles(files, "picker");
                }} />
              </div>
            </section>
          ) : null}
          {canvasMenu ? (
            <div
              className="connection-menu canvas-create-menu"
              ref={contextMenuRef}
              tabIndex={-1}
              style={{ left: canvasMenu.x, top: canvasMenu.y }}
              role="menu"
              aria-label="新建节点"
            >
              <span>新建节点</span>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  insertNodeAt("image-generation", canvasMenu.position)
                }
                disabled={!connectionsSettled || leaving}
              >
                <ImageIcon size={13} /> 图片节点
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  insertNodeAt("video-generation", canvasMenu.position)
                }
                disabled={!connectionsSettled || leaving}
              >
                <Video size={13} /> 视频节点
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => insertNodeAt("prompt", canvasMenu.position)}
              >
                <Type size={13} /> Prompt
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => insertNodeAt("asset-input", canvasMenu.position)}
              >
                <Upload size={13} /> 素材输入
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => insertNodeAt("preview", canvasMenu.position)}
              >
                <FolderOpen size={13} /> 结果预览
              </button>
            </div>
          ) : null}
          {nodeMenu ? (
            <div
              className="connection-menu node-context-menu"
              ref={contextMenuRef}
              tabIndex={-1}
              style={{ left: nodeMenu.x, top: nodeMenu.y }}
              role="menu"
              aria-label={`${nodeMenu.label} 的操作`}
            >
              <span>{nodeMenu.label}</span>
              {nodeMenu.runnable ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setNodeMenu(null);
                      void runNode(nodeMenu.nodeId, "node");
                    }}
                  >
                    <Play size={13} /> 运行此节点
                    <span className="menu-hint">Ctrl+Enter</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setNodeMenu(null);
                      void runNode(nodeMenu.nodeId, "downstream");
                    }}
                  >
                    <Play size={13} /> 运行下游
                    <span className="menu-hint">Ctrl+Shift+Enter</span>
                  </button>
                  <div className="connection-menu-divider" />
                </>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setNodeMenu(null);
                  copySelectedNodes(true);
                }}
              >
                <Copy size={13} /> 复制
                <span className="menu-hint">Ctrl+C</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = nodeMenu.nodeId;
                  setNodeMenu(null);
                  duplicateNodeWithMaterials(id);
                }}
              >
                <CopyPlus size={13} /> 复制（包含素材）
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setNodeMenu(null);
                  duplicateSelectedNodes();
                }}
              >
                <CopyPlus size={13} /> 紧邻复制
                <span className="menu-hint">Ctrl+D</span>
              </button>
              <div className="connection-menu-divider" />
              <button
                className="danger"
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = nodeMenu.nodeId;
                  setNodeMenu(null);
                  deleteNode(id);
                }}
              >
                <Trash2 size={13} /> 删除节点
                <span className="menu-hint">Delete</span>
              </button>
            </div>
          ) : null}
          {connectionMenu ? (
            <div
              className="connection-menu"
              ref={contextMenuRef}
              tabIndex={-1}
              style={{ left: connectionMenu.x, top: connectionMenu.y }}
              role="menu"
              aria-label="创建兼容节点"
            >
              <span>创建兼容节点</span>
              {connectionOptions.length > 0 ? (
                connectionOptions.map((option) => (
                  <button
                    key={`${option.nodeType}-${option.targetHandle}`}
                    type="button"
                    role="menuitem"
                    onClick={() => addConnectedNode(option.nodeType)}
                  >
                    {option.nodeType === "image-generation" ? (
                      <ImageIcon size={13} />
                    ) : option.nodeType === "video-generation" ? (
                      <Video size={13} />
                    ) : (
                      <FolderOpen size={13} />
                    )}
                    {option.label}
                  </button>
                ))
              ) : (
                <span className="connection-menu-empty">没有兼容节点</span>
              )}
            </div>
          ) : null}
        </section>

      </main>
      <CanvasParameterDeck cards={parameterCards} activeId={effectiveParameterId}
        collapsed={parameterDockCollapsed} onCollapsedChange={collapseParameterDock}
        onClose={closeParameter} onFocus={focusParameter} register={registerParameterElement} />
      {renameAction ? <ProjectActionDialog action={renameAction} onClose={() => setRenameAction(null)} onRename={async (id, nextTitle) => { await renameCanvasProject(id, nextTitle); }} onDelete={async () => {}} onCleanup={async () => {}} /> : null}
          <input
            ref={importInput}
            type="file"
            accept={`application/json,application/zip,.json,${PROJECT_PACKAGE_EXTENSION}`}
            disabled={projectImportBusy || busy}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importProject(file);
              event.currentTarget.value = "";
            }}
          />

      <CanvasCommandMenu
        open={commandMenuOpen}
        onClose={() => setCommandMenuOpen(false)}
        commands={canvasCommands}
        modelCandidates={modelSearchCandidates}
        modelsLoading={!connectionsSettled}
        onSelectModel={candidate => addNewNode(candidate.nodeType, candidate)}
      />
      {saveConflict ? (
        <CanvasSaveConflictModal
          open={saveConflictOpen}
          currentRevision={saveConflict.currentRevision}
          message={saveConflict.message}
          onClose={() => setSaveConflictOpen(false)}
          onExport={() => exportProject(true)}
          onReload={() => {
            if (saveSuspended.current) return;
            saveSuspended.current = true;
            geometryCheckpoints.take();
            if (saveTimer.current) clearTimeout(saveTimer.current);
            saveTimer.current = null;
            pendingSave.current = null;
            latestSaveAttempt.current += 1;
            void (async () => {
              try {
                if (canvasId) {
                  await waitForCanvasSaves(canvasId);
                  await discardCanvasDraft(canvasId);
                  clearPersistedNodeConfigurations(readPendingNodeConfigurations().filter(
                    (entry) => entry.canvasId === canvasId && entry.sessionId === canvasDraftSessionId(),
                  ));
                }
                window.location.reload();
              } catch {
                saveSuspended.current = false;
                showToast("无法清除本地草稿，请重试", "error");
              }
            })();
          }}
        />
      ) : null}
      {pendingProjectImport ? (
        <ProjectImportModal
          prepared={pendingProjectImport}
          busy={projectImportBusy}
          backupCurrent={projectImportBackup}
          progress={projectImportProgress}
          error={projectImportError}
          onBackupCurrentChange={setProjectImportBackup}
          onCancel={() => {
            if (projectImportBusy) return;
            setPendingProjectImport(null);
            setProjectImportError(null);
            setProjectImportProgress(null);
          }}
          onConfirm={() => void confirmProjectImport()}
        />
      ) : null}
      {graphicDesignSession && canvasId ? (
        <GraphicDesignStudio
          key={`${canvasId}:${graphicDesignSession.id}`}
          draftKey={graphicDesignSession.draftKey}
          assets={assets}
          onAssetsLoaded={receiveAssets}
          onLoadMoreAssets={loadMoreAssets}
          hasMoreAssets={Boolean(assetNextCursor)}
          loadingAssets={loadingAssetPage}
          models={getGraphicDesignModels()}
          initialModelKey={graphicDesignSession.initialModelKey}
          initialBrief={graphicDesignSession.initialBrief}
          onClose={() => { if (!preparingGraphicDesign.current) setGraphicDesignSession(null); }}
          onManageModels={() => { setGraphicDesignSession(null); setSettingsOpen(true); }}
          onCreate={createGraphicDesign}
          onUpload={uploadGraphicDesignAsset}
        />
      ) : null}
      <GenerationHistoryModal
        key={canvasId ?? "image-library"}
        canvasId={canvasId}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        assets={assets}
        onAssetsLoaded={receiveAssets}
        onReuseAsset={reuseHistoricalAsset}
        onSaveReview={saveDesignReview}
        onContinueEditing={(assetId) => void continueEditingImage(assetId)}
        onDeleteAssets={deleteHistoricalAssets}
        onPreview={(asset, orderedAssets) => {
          cancelPendingPreview();
          setHistoryOpen(false);
          setPreviewReturnsToHistory(true);
          setPreviewSequence(orderedAssets ?? [asset]);
          setPreviewAsset(asset);
        }}
        onDropAsset={(assetId, screenPosition) => {
          const asset = assets.find((item) => item.id === assetId);
          const flowPosition =
            reactFlowRef.current?.screenToFlowPosition(screenPosition);
          if (!asset || !flowPosition) {
            showToast("图片无法放入画布，请重试");
            return;
          }
          placeAssetsOnCanvas([asset], flowPosition);
          setHistoryOpen(false);
        }}
        onDropAssets={(assetIds, screenPosition) => {
          const selectedIds = new Set(assetIds);
          const items = assets.filter((asset) => selectedIds.has(asset.id));
          const flowPosition = reactFlowRef.current?.screenToFlowPosition(screenPosition);
          if (!items.length || !flowPosition) {
            showToast("素材无法放入画布，请重试");
            return;
          }
          placeAssetsOnCanvas(items, flowPosition);
          setHistoryOpen(false);
        }}
      />
      <RunHistoryModal
        open={runHistoryOpen}
        onClose={() => setRunHistoryOpen(false)}
        canvasId={canvasId}
        onReuseAsset={reuseHistoricalAsset}
        onRecoverOutputs={async (runId) => {
          const snapshot = await recoverRunOutputs(runId);
          await refreshAssets();
          applyRunSnapshot(snapshot, snapshot.run.clientRequestId);
          showToast("已取回已有图片，可将输出固定到画布");
        }}
        onResumeRun={async (runId) => {
          const snapshot = await resumeRun(runId);
          applyRunSnapshot(snapshot, snapshot.run.clientRequestId);
          if (!terminalRunStatuses.has(snapshot.run.status))
            subscribeToRun(snapshot.run.id);
        }}
      />
      <AssetPreviewModal
        asset={previewAsset}
        orderedAssets={previewReturnsToHistory ? previewSequence : undefined}
        onSelectAsset={setPreviewAsset}
        onEditMask={openImageMask}
        onClose={() => {
          cancelPendingPreview();
          setPreviewAsset(null);
          if (previewReturnsToHistory) setHistoryOpen(true);
          setPreviewReturnsToHistory(false);
        }}
        onBack={
          previewReturnsToHistory
            ? () => {
                cancelPendingPreview();
                setPreviewAsset(null);
                setPreviewReturnsToHistory(false);
                setHistoryOpen(true);
              }
            : undefined
        }
      />
      {maskSession?.canvasId === projectId && <ImageMaskEditor
        key={`${maskSession.asset.id}:${maskSession.editNodeId ?? "new"}:${maskSession.initialMaskAssetId ?? "empty"}`}
        imageSrc={assetDownloadPath(maskSession.asset.id)} imageName={maskSession.asset.name}
        initialMaskSrc={maskSession.initialMaskAssetId ? assetDownloadPath(maskSession.initialMaskAssetId) : undefined}
        saveLabel={maskSession.editNodeId ? "保存蒙版" : "保存并创建局部重绘"}
        onSave={saveImageMask} onClose={() => { maskSessionEpoch.current += 1; setMaskSession(null); }} />}
      <ProjectFilesModal open={projectFilesOpen} projectId={projectId} projectName={title}
        onClose={closeProjectFiles} onPlaceOnCanvas={placeProjectFiles} />
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
      <div className="toast-stack">{toasts.map(toast => (
        <div
          key={toast.id}
          className={`toast toast-${toast.tone}`}
          role={toast.tone === "error" ? "alert" : "status"}
          aria-live={toast.tone === "error" ? "assertive" : "polite"}
        >
          {toast.tone === "success" ? (
            <CircleCheck aria-hidden="true" size={15} />
          ) : toast.tone === "error" ? (
            <CircleAlert aria-hidden="true" size={15} />
          ) : (
            <Info aria-hidden="true" size={15} />
          )}
          <span className="toast-text">{toast.message}</span>
          {toast.action && <button type="button" className="toast-action" onClick={() => { toast.action?.onClick(); dismissToast(toast.id); }}>{toast.action.label}</button>}
          <button
            className="toast-close"
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="关闭提示"
          >
            <X size={13} />
          </button>
        </div>
      ))}</div>
    </CanvasShellFrame>
      <SettingsModal
        open={settingsOpen}
        initialCangyuanGroup={settingsInitialCangyuanGroup}
        initialTab="suppliers"
        targetSupplierId={settingsTargetSupplierId}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsInitialCangyuanGroup(null);
          setSettingsTargetSupplierId(null);
          void fetchConnections()
            .then(setConnections)
            .catch(() => undefined);
        }}
      />
    </>
  );
}

export function CanvasApp({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummaryView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reloadProjects = useCallback(async () => {
    try {
      const next = await fetchProjects();
      setProjects(next);
      setError(next.some((project) => project.id === projectId) ? null : "画布不存在或已被删除");
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "项目列表读取失败");
    }
  }, [projectId]);

  useEffect(() => {
    // Initial project discovery synchronizes the shell with the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reloadProjects();
  }, [reloadProjects]);

  const handleCreateProject = useCallback(async (title: string) => {
    const project = await createProject(title);
    setProjects((current) =>
      current ? [project, ...current.filter((item) => item.id !== project.id)] : [project],
    );
    router.push(`/canvas/${encodeURIComponent(project.id)}`);
  }, [router]);

  const handleCleanupProject = useCallback(async (projectId: string) => {
    const result = await cleanupProjectDraft(projectId);
    if (result.failed.length > 0)
      throw new Error(`已清理 ${result.deleted} 项，另有 ${result.failed.length} 项失败`);
  }, []);

  const handleOpenProjectFolder = useCallback(async (projectId: string) => {
    await openProjectFolder(projectId);
  }, []);

  const handleRenameProject = useCallback(
    async (projectId: string, title: string) => {
      const result = await renameProject(projectId, title);
      setProjects((current) =>
        current?.map((project) =>
          project.id === projectId ? result.project : project,
        ) ?? null,
      );
      return result;
    },
    [],
  );

  const handleDeleteProject = useCallback(async (deletedProjectId: string) => {
    const result = await deleteProject(deletedProjectId);
    setProjects((current) =>
      current?.filter((project) => project.id !== deletedProjectId) ?? null,
    );
    await discardCanvasDraft(deletedProjectId).catch(() => undefined);
    if (deletedProjectId === projectId) router.push("/");
    return result.warning;
  }, [projectId, router]);

  if (!projects && !error) return <CanvasLoading />;

  if (!projects || error) {
    return (
      <div className="shell" aria-busy={!error}>
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">✦</span>
            <span>{APP_NAME}</span>
          </div>
        </header>
        <main className="workspace project-bootstrap">
          <div className="canvas-empty-state" role={error ? "alert" : "status"}>
            <h2>{error ? "项目加载失败" : "正在加载项目…"}</h2>
            <p>{error ?? "正在读取项目和画布，请稍候。"}</p>
            {error ? (
              <div className="empty-actions">
                <button className="button primary small" type="button" onClick={() => void reloadProjects()}><RefreshCw size={13} /> 重新加载</button>
                <button className="button ghost small" type="button" onClick={() => router.push("/")}>返回主界面</button>
              </div>
            ) : null}
          </div>
        </main>
      </div>
    );
  }

  return (
    <ReactFlowProvider key={projectId}>
      <LiuguangEffectsProvider>
      <CanvasShell
        key={projectId}
        projectId={projectId}
        projects={projects}
        onSelectProject={(id) => router.push(`/canvas/${encodeURIComponent(id)}`)}
        onCreateProject={handleCreateProject}
        onCleanupProject={handleCleanupProject}
        onOpenProjectFolder={handleOpenProjectFolder}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
      />
      </LiuguangEffectsProvider>
    </ReactFlowProvider>
  );
}
