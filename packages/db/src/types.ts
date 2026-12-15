import type { SupplierVerificationRecord, SupplierVerificationStateSummary } from "./supplier-verification.js";
import type { CatalogObservationCommit, CatalogObservationReservation, CatalogObservationReserve, CatalogPipelineState, CatalogPipelineUpdate } from "./catalog-observation.js";
export type JsonObject = Record<string, unknown>;

export function isCreativeThreadId(id: string): boolean {
  return /^creative-thread-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(id);
}

export interface CanvasRecord {
  id: string;
  /** Set only on internal workflows. Legacy IDs alone never change ownership. */
  creativeThread?: true;
  title: string;
  graph: JsonObject;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface CanvasRevisionRecord {
  id: string;
  canvasId: string;
  graph: JsonObject;
  reason: string;
  createdAt: string;
}

/** Navigation is stored independently of the immutable content revisions. */
export interface CanvasViewportUpdate {
  id: string;
  expectedRevision: number;
  /** Monotonic capture time within the renderer, in microseconds since epoch. */
  capturedAt?: number;
  viewport: { x: number; y: number; zoom: number };
}

/** Raised when an optimistic canvas save targets an outdated revision. */
export class CanvasRevisionConflictError extends Error {
  readonly code = "CANVAS_REVISION_CONFLICT";

  constructor(
    readonly expectedRevision: number,
    readonly currentRevision: number,
  ) {
    super(
      `Canvas revision conflict: expected ${expectedRevision}, current ${currentRevision}`,
    );
    this.name = "CanvasRevisionConflictError";
  }
}

/** The requested graph was rejected before any canvas mutation. */
export class CanvasAssetReferenceError extends Error {
  readonly code = "CANVAS_ASSET_ROLLBACK_CLEANED";
  constructor(readonly assetId: string) {
    super(`素材 ${assetId} 已由未引用回滚清理，无法保存；请重新导入原素材后再保存，或重新加载已保存画布`);
    this.name = "CanvasAssetReferenceError";
  }
}

export interface AssetRecord {
  id: string;
  name: string;
  kind: "image" | "video" | "audio" | "text";
  mimeType: string;
  size: number;
  storageKey: string;
  metadata: JsonObject;
  deleted: boolean;
  createdAt: string;
}

/** Structurally matches the public core contract without coupling storage to it. */
export interface AssetImageDesignReviewInput {
  status: "unreviewed" | "candidate" | "approved" | "rejected";
  note: string;
  expectedRevision: number;
}

export class ImageDesignReviewConflictError extends Error {
  readonly code = "IMAGE_DESIGN_REVIEW_CONFLICT";

  constructor(readonly asset: AssetRecord) {
    super("图片评审已被其他操作更新，请检查最新内容后重试");
    this.name = "ImageDesignReviewConflictError";
  }
}

export class ImageDesignReviewValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageDesignReviewValidationError";
  }
}

export interface ProviderConnectionRecord {
  id: string;
  name: string;
  provider: string;
  encryptedSecret?: string | null;
  config: JsonObject;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierCatalogModel {
  id: string;
  name?: string;
  capability: "image" | "video" | "music" | "chat" | "other";
  protocol?:
    | "openai-images"
    | "openai-videos"
    | "chat-completions"
    | "responses"
    | "gemini"
    | "rest"
    | "unknown";
  priceLabel?: string;
  /** Model declarations do not grant a saved Key access to the public directory. */
  inputKinds?: readonly ("text" | "image" | "image[]" | "video" | "video[]" | "audio" | "audio[]")[];
  outputKinds?: readonly ("text" | "image" | "image[]" | "video" | "video[]" | "audio" | "audio[]")[];
  metadata?: Readonly<Record<string, unknown>>;
  limits?: {
    maxPromptCharacters?: number;
    maxInputImages?: number;
    maxInputVideos?: number;
    maxInputAudios?: number;
    maxInputAssets?: number;
    maxOutputImages?: number;
    maxInputVideoDurationSeconds?: number;
    maxTotalInputVideoDurationSeconds?: number;
    maxInputAudioDurationSeconds?: number;
    requiresInputImage?: boolean;
    requiresInputVideo?: boolean;
    supportedMimeTypes?: readonly string[];
  };
}

/** A scoped observed charge, never a universal advertised model tariff. */
export interface SupplierLedgerPriceRecord {
  amount: number;
  currency: string;
  unit: "image" | "request";
  checkedAt: string;
  observedAt: string;
  sourceUrl: string;
  supplierGroupId: string;
  modelId: string;
  resolution: string;
  parameters: { n: number; resolution: string };
  sample: true;
  billingMode: string;
  notificationAt?: string;
  notificationSourceUrl?: string;
}
export interface SupplierRecord {
  id: string;
  name: string;
  /** Credential and preset namespace, independent of the editable label. */
  supplierKey: string;
  siteUrl: string;
  apiUrl: string;
  kind: "auto" | "newapi" | "sub2api" | "langframe" | "openai-compatible";
  catalog: {
    groups: Array<{
      id: string;
      label: string;
      /** Stable official identity survives a supplier renaming the group. */
      supplierGroupId?: string;
      source?: "manual" | "catalog";
      status?: "available" | "missing";
      models: SupplierCatalogModel[];
      details?: {
        source: "model-plaza" | "key-groups";
        accountGroupName?: { id: string; label: string };
        description?: string;
        referencePrice?: string;
        supportedResolutions?: string[];
        unsupportedResolutions?: string[];
        nativeResolutions?: string[];
        upscaledResolutions?: string[];
        exclusiveResolutions?: boolean;
        imagePrices?: Array<{ resolution: string; amount: number }>;
        ledgerPrices?: SupplierLedgerPriceRecord[];
        rateMultiplier?: number;
        imageRateMultiplier?: number;
        concurrencyLimit?: number;
        rpmLimit?: number;
        stale?: boolean;
      };
    }>;
  };
  scanStatus: "unscanned" | "live" | "empty" | "failed" | "unauthorized";
  /** Only a complete directory response can establish that a group disappeared. */
  scanComplete?: boolean;
  scannedAt?: string;
  /** Last confirmed directory result; failed attempts never advance this timestamp. */
  scanLastSuccessAt?: string;
  scanError?: string;
  scanErrorCode?: "invalid_credentials" | "invalid_token" | "permission_denied" | "user_id_required" | "verification_required" | "unsupported_platform" | "invalid_configuration" | "rate_limited" | "network" | "directory_unavailable";
  scanRetryable?: boolean;
  state?: SupplierState;
  createdAt: string;
  updatedAt: string;
}

/** Historical agent records are retained for lossless snapshot compatibility only. */
export interface DirectorProfileRecord {
  id: string;
  brainConnectionId: string;
  brainModelId: string;
  researchConnectionId?: string | null;
  config: JsonObject;
  createdAt: string;
  updatedAt: string;
}

export interface DirectorSessionRecord {
  id: string;
  canvasId: string;
  profileId?: string | null;
  title: string;
  metadata: JsonObject;
  createdAt: string;
  updatedAt: string;
}

export type DirectorMessageRole = "user" | "assistant" | "system";

export interface DirectorMessageRecord {
  id: string;
  sessionId: string;
  role: DirectorMessageRole;
  content: string;
  metadata: JsonObject;
  createdAt: string;
}

export type DirectorProposalStatus =
  | "materializing"
  | "awaiting_execution"
  | "draft"
  | "awaiting_approval"
  | "approved"
  | "cancelled"
  | "expired"
  | "running"
  | "succeeded"
  | "failed";

export interface DirectorProposalRecord {
  id: string;
  sessionId: string;
  canvasId: string;
  version: number;
  status: DirectorProposalStatus;
  baseCanvasRevision: number;
  plan: JsonObject;
  quote: JsonObject;
  knowledgeVersion: string;
  catalogFingerprint: string;
  expiresAt: string;
  workflowRunId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierSourceArchive {
  id: string;
  siteUrl: string;
  apiUrl: string;
  kind: SupplierRecord["kind"];
  catalog: SupplierRecord["catalog"];
  connectionIds: string[];
  connections?: Array<{
    id: string;
    name: string;
    group: string;
    modelIds: string[];
    usage: string;
    keyConfigured: boolean;
  }>;
  archivedAt: string;
  reason: "address-change" | "legacy-unverified" | "restored";
}
/** Missing authMode is the persisted legacy password format. Never store both secrets. */
export type SupplierSiteLogin =
  | { authMode?: "password"; username: string; encryptedPassword: string; siteUrl: string; encryptedAccessToken?: never; userId?: never }
  | { authMode: "access-token"; encryptedAccessToken: string; siteUrl: string; userId?: string; username?: never; encryptedPassword?: never };

export interface SupplierState {
  version: 1;
  revision: number;
  visibility: "visible" | "hidden" | "deleted";
  sourceId: string;
  fingerprint: string;
  scanId?: string;
  /** One-time local agent-media supplementation. Retain across deletion/edit so
   * later scans respect the user's consumer choice; never stores credentials. */
  agentMediaImports?: Array<{
    sourceId: string;
    groupId: string;
    supplierGroupId?: string;
    sourceConnectionId: string;
    connectionId: string;
    createdAt: string;
  }>;
  generationTransport?: "local" | "cloudflare";
  billing?: SupplierBillingSnapshot;
  /** Server-only website login, encrypted with MASTER_KEY and scoped to this source. */
  siteLogin?: SupplierSiteLogin;
  keySync?: {
    status: "live" | "partial" | "failed";
    imported: number;
    preserved: number;
    skipped: number;
    multipleGroups: number;
    checkedAt: string;
    error?: string;
  };
  history: SupplierSourceArchive[];
}

/** Account totals returned by this supplier, never summed across currencies or Keys. */
export interface SupplierBillingSnapshot {
  sourceId: string;
  status: "live" | "partial" | "failed" | "unconfigured";
  checkedAt: string;
  lastSuccessAt?: string;
  balance?: number;
  used?: number;
  todayUsed?: number;
  todayStatus?: "live" | "missing" | "unsupported" | "failed";
  todayError?: string;
  /** Explicit query range for sites that accept a local-day usage window. */
  todayWindow?: { startAt: string; endAt: string; timeZone: string };
  requests?: number;
  unit: string;
  /** Field-specific units when account and usage endpoints declare different currencies. */
  balanceUnit?: string;
  usedUnit?: string;
  todayUnit?: string;
  unitBasis?: "site-conversion" | "raw-quota" | "declared-currency" | "unspecified";
  unitNote?: string;
  sourceUrl: string;
  usedSourceUrl?: string;
  todaySourceUrl?: string;
  error?: string;
}
export interface SupplierCommit {
  supplier: Omit<SupplierRecord, "createdAt" | "updatedAt">;
  expectedRevision: number;
  expectedConnections: ProviderConnectionRecord[];
  connections: ProviderConnectionRecord[];
  deleteConnectionIds?: string[];
}
export interface ConnectionSaveOptions {
  expected?: ProviderConnectionRecord;
}
export class SupplierConflictError extends Error {
  constructor(message = "供应商配置已改变，请刷新后重试") {
    super(message);
    this.name = "SupplierConflictError";
  }
}

export type WorkflowStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "needs_attention";

export interface WorkflowRunRecord {
  id: string;
  canvasId: string;
  clientRequestId: string;
  scope: "node" | "downstream" | "selection" | "all";
  nodeId?: string | null;
  nodeIds?: string[] | null;
  status: WorkflowStatus;
  revisionGraph: JsonObject;
  createdAt: string;
  updatedAt: string;
}

export type NodeRunStatus =
  | "blocked"
  | "queued"
  | "submitting"
  | "running"
  | "archiving"
  | "succeeded"
  | "failed"
  | "cancel_requested"
  | "cancelled"
  | "needs_attention";

export interface NodeRunRecord {
  id: string;
  workflowRunId: string;
  nodeId: string;
  status: NodeRunStatus;
  attempt: number;
  providerTaskId?: string | null;
  inputJson: JsonObject;
  outputAssetIds: string[];
  errorJson?: JsonObject | null;
  createdAt: string;
  updatedAt: string;
}

/** The repository owns timestamps, initial status and the parent run ID. */
export type InitialNodeRun = Pick<NodeRunRecord, "id" | "nodeId" | "inputJson">;

/** Optional optimistic-concurrency guards for node-run mutations. */
export interface NodeRunUpdateOptions {
  expectedStatus?: NodeRunStatus;
  expectedUpdatedAt?: string;
}

export interface WebhookEventRecord {
  id: string;
  provider: string;
  connectionId?: string | null;
  externalId: string;
  payload: JsonObject;
  createdAt: string;
}

export interface Repository {
  getApplicationSetting(key: string): Promise<unknown>;
  /** Detached catalog header/sources plus selected entries. Omitted selection
   * reads all entries; explicit keys/prefixes form a union, [] selects none. */
  getCatalogPipelineState(supplierId: string, entryKeys?: readonly string[], entryPrefixes?: readonly string[]): Promise<CatalogPipelineState | undefined>;
  setApplicationSetting(key: string, value: unknown): Promise<void>;
  /** Compare the complete source records, then publish one catalog snapshot. */
  commitCatalogSnapshot(input: CatalogSnapshotCommit): Promise<void>;
  /** Reserve an ordered read before dispatch; never performs upstream I/O. */
  reserveCatalogObservation(input: CatalogObservationReserve): Promise<CatalogObservationReservation>;
  /** Atomically apply owned catalog fields and the same observation's state. */
  commitCatalogObservation(input: CatalogObservationCommit): Promise<CatalogPipelineState>;
  /** Atomic queue/lease CAS without publishing catalog data or accepting a read. */
  updateCatalogPipelineState(input: CatalogPipelineUpdate): Promise<CatalogPipelineState>;
  /** Confirm all current changes are durable before acknowledging a retried save. */
  flush?(): Promise<void>;
  listSupplierVerifications(): Promise<SupplierVerificationRecord[]>;
  getSupplierVerification(id: string): Promise<SupplierVerificationRecord | null>;
  /** Validated small projection for revision polling and desktop drain. */
  getSupplierVerificationStatus?(id: string): Promise<SupplierVerificationStateSummary | null>;
  listSupplierVerificationStatuses?(): Promise<SupplierVerificationStateSummary[]>;
  saveSupplierVerification(record: SupplierVerificationRecord, expectedRevision: number): Promise<SupplierVerificationRecord>;
  listSuppliers(): Promise<SupplierRecord[]>;
  getSupplier(id: string): Promise<SupplierRecord | null>;
  saveSupplier(
    input: Omit<SupplierRecord, "createdAt" | "updatedAt">,
  ): Promise<SupplierRecord>;
  commitSupplier(input: SupplierCommit): Promise<SupplierRecord>;
  ensureDefaultCanvas(): Promise<CanvasRecord>;
  listCanvases(scope?: "projects" | "creative-threads"): Promise<CanvasRecord[]>;
  /** Directory/name checks need identities, without cloning any canvas graph. */
  listCanvasTitles(): Promise<Array<Pick<CanvasRecord, "id" | "title">>>;
  /** The synchronous predicate inspects the same isolated record returned by this read. */
  getCanvas(id: string, expectedRevision?: number, acceptChangedRevision?: (canvas: CanvasRecord) => boolean): Promise<CanvasRecord | null>;
  saveCanvasViewport(input: CanvasViewportUpdate): Promise<boolean>;
  deleteCanvas(id: string): Promise<void>;
  saveCanvas(input: {
    id: string;
    creativeThread?: true;
    title?: string;
    graph: JsonObject;
    reason?: string;
    expectedRevision?: number;
  }): Promise<CanvasRecord>;
  listRevisions(canvasId: string): Promise<CanvasRevisionRecord[]>;
  listAssets(): Promise<AssetRecord[]>;
  /** One exact project-scoped association per requested file, in input order. */
  projectFileAssets(canvasId: string, files: readonly import("./project-file-assets.js").ProjectFileLookup[]): Promise<(AssetRecord | null)[]>;
  queryAssets(options: import("./asset-query.js").AssetQuery): Promise<import("./asset-query.js").AssetPage>;
  listTaskHistoryPage(options: import("./task-history.js").TaskHistoryQuery): Promise<import("./task-history.js").TaskHistoryPageRecords>;
  getAsset(id: string): Promise<AssetRecord | null>;
  saveAsset(
    input: Omit<AssetRecord, "createdAt" | "deleted"> & {
      createdAt?: string;
      deleted?: boolean;
    },
  ): Promise<AssetRecord>;
  /** Updates only review metadata; never creates or revives an asset. */
  updateImageDesignReview(
    id: string,
    input: AssetImageDesignReviewInput,
  ): Promise<AssetRecord | null>;
  deleteAsset(id: string): Promise<void>;
  deleteAssets(ids: readonly string[]): Promise<void>;
  /** Atomic rollback cleanup; graph inspection must be synchronous and fail closed. */
  deleteUnreferencedAssets(ids: readonly string[]): Promise<{ deletedIds: string[]; referencedIds: string[] }>;
  listConnections(): Promise<ProviderConnectionRecord[]>;
  getConnection(id: string): Promise<ProviderConnectionRecord | null>;
  saveConnection(
    input: Omit<ProviderConnectionRecord, "createdAt" | "updatedAt">,
    options?: ConnectionSaveOptions,
  ): Promise<ProviderConnectionRecord>;
  deleteConnection(id: string): Promise<void>;
  /** Read-only access to historical agent records; agent creation and execution were removed. */
  getDirectorProfile(id: string): Promise<DirectorProfileRecord | null>;
  getDirectorSession(id: string): Promise<DirectorSessionRecord | null>;
  listDirectorSessions(canvasId?: string): Promise<DirectorSessionRecord[]>;
  getDirectorMessage(id: string): Promise<DirectorMessageRecord | null>;
  listDirectorMessages(sessionId: string): Promise<DirectorMessageRecord[]>;
  getDirectorProposal(id: string): Promise<DirectorProposalRecord | null>;
  listDirectorProposals(sessionId: string): Promise<DirectorProposalRecord[]>;
  getRunByClientRequest(
    canvasId: string,
    clientRequestId: string,
  ): Promise<WorkflowRunRecord | null>;
  createRun(
    input: Omit<WorkflowRunRecord, "createdAt" | "updatedAt">,
    initialNodes?: readonly InitialNodeRun[],
  ): Promise<WorkflowRunRecord>;
  getRun(id: string): Promise<WorkflowRunRecord | null>;
  listRuns(canvasId?: string): Promise<WorkflowRunRecord[]>;
  /** Metadata only, in insertion order. No private graph or frozen connection copies. */
  listRunHeaders(canvasId: string): Promise<Pick<WorkflowRunRecord, "id" | "status" | "createdAt" | "clientRequestId">[]>;
  listActivityHeaders(): Promise<Array<Pick<CanvasRecord, "id" | "title" | "creativeThread"> & {
    runs: Pick<WorkflowRunRecord, "id" | "status" | "createdAt">[];
  }>>;
  listCreativeThreadHeaders(): Promise<Array<Pick<CanvasRecord, "id" | "title" | "updatedAt" | "revision"> &
    { coverAssetId?: string }>>;
  /** Unbounded status query used by recovery/cancellation workers. */
  listRunsByStatus(
    statuses: readonly WorkflowStatus[],
  ): Promise<WorkflowRunRecord[]>;
  listRecoverableRuns(): Promise<WorkflowRunRecord[]>;
  updateRun(
    id: string,
    patch: Partial<Pick<WorkflowRunRecord, "status" | "updatedAt">>,
  ): Promise<WorkflowRunRecord | null>;
  transitionRunStatus(
    id: string,
    fromStatuses: readonly WorkflowStatus[],
    status: WorkflowStatus,
  ): Promise<WorkflowRunRecord | null>;
  listNodeRuns(runId: string): Promise<NodeRunRecord[]>;
  createNodeRun(
    input: Omit<NodeRunRecord, "createdAt" | "updatedAt">,
  ): Promise<NodeRunRecord>;
  updateNodeRun(
    id: string,
    patch: Partial<Omit<NodeRunRecord, "id" | "createdAt" | "updatedAt">>,
    options?: NodeRunUpdateOptions,
  ): Promise<NodeRunRecord | null>;
  getNodeRun(id: string): Promise<NodeRunRecord | null>;
  findNodeRunByProviderTaskId(
    providerTaskId: string,
    connectionId?: string,
  ): Promise<NodeRunRecord | null>;
  findLatestSucceededNodeRun(
    canvasId: string,
    nodeId: string,
  ): Promise<NodeRunRecord | null>;
  saveWebhookEvent(input: WebhookEventRecord): Promise<boolean>;
}

export interface CatalogSnapshotCommit {
  expectedApplicationSettings?: Record<string, unknown>;
  expectedSupplier?: SupplierRecord;
  supplier?: SupplierRecord;
  expectedConnections: ProviderConnectionRecord[];
  connections: ProviderConnectionRecord[];
}
