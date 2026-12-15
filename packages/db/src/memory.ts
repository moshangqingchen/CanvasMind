import {
  SupplierVerificationConflictError,
  supplierVerificationStateSummary,
  type SupplierVerificationRecord,
  type SupplierVerificationStateSummary,
} from "./supplier-verification.js";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { validViewport } from "./canvas-viewport.js";
import { SupplierConflictError } from "./types.js";
import type {
  AssetRecord,
  AssetImageDesignReviewInput,
  CanvasRecord,
  CanvasRevisionRecord,
  CanvasViewportUpdate,
  DirectorMessageRecord,
  DirectorProfileRecord,
  DirectorProposalRecord,
  DirectorSessionRecord,
  InitialNodeRun,
  JsonObject,
  NodeRunRecord,
  ProviderConnectionRecord,
  SupplierRecord,
  SupplierCommit,
  ConnectionSaveOptions,
  Repository,
  NodeRunUpdateOptions,
  WebhookEventRecord,
  CatalogSnapshotCommit,
  WorkflowRunRecord,
} from "./types.js";
import { CanvasAssetReferenceError, CanvasRevisionConflictError, isCreativeThreadId } from "./types.js";
import { applyImageDesignReview } from "./image-design-review.js";
import { collectReferencedAssetIds } from "./asset-references.js";
import { restoreRunConnections } from "./frozen-run-connections.js";
import { ProjectFileAssetIndex, type ProjectFileLookup } from "./project-file-assets.js";
import { queryAssetPage, type AssetQuery, type AssetPage } from "./asset-query.js";
import { queryTaskHistoryPage, type TaskHistoryQuery, type TaskHistoryPageRecords } from "./task-history.js";
import {
  catalogObservationModeSetting,
  assertCatalogPipelineState,
  catalogPipelineSettingKey,
  prepareCatalogObservation,
  prepareCatalogReservation,
  prepareCatalogPipelineUpdate,
  type CatalogPipelineUpdate,
  type CatalogObservationCommit,
  type CatalogObservationPrepared,
  type CatalogObservationReservation,
  type CatalogObservationReserve,
  type CatalogObservationView,
  type CatalogPipelineState,
} from "./catalog-observation.js";
import {
  assertRunConnections,
  assertSupplierCommit,
  assertConnectionSave,
  scrubConnectionSecrets,
  referencesConnections,
} from "./supplier-state.js";

const now = (): string => new Date().toISOString();
const clone = <T>(value: T): T => structuredClone(value);

export interface MemoryRepositorySnapshot {
  version: 2;
  applicationSettings?: Record<string, unknown>;
  verificationSchemaVersion?: 1;
  supplierVerifications?: SupplierVerificationRecord[];
  /** Optional for snapshots created before supplier management existed. */
  suppliers?: SupplierRecord[];
  canvases: CanvasRecord[];
  revisions: CanvasRevisionRecord[];
  assets: AssetRecord[];
  connections: ProviderConnectionRecord[];
  directorProfiles: DirectorProfileRecord[];
  directorSessions: DirectorSessionRecord[];
  directorMessages: DirectorMessageRecord[];
  directorProposals: DirectorProposalRecord[];
  runs: WorkflowRunRecord[];
  nodeRuns: NodeRunRecord[];
  webhookKeys: string[];
}

export interface LegacyMemoryRepositorySnapshot {
  version: 1;
  canvases: CanvasRecord[];
  revisions: CanvasRevisionRecord[];
  assets: AssetRecord[];
  connections: ProviderConnectionRecord[];
  runs: WorkflowRunRecord[];
  nodeRuns: NodeRunRecord[];
  webhookKeys: string[];
}

export type MemoryRepositorySnapshotInput =
  MemoryRepositorySnapshot | LegacyMemoryRepositorySnapshot |
  (Omit<MemoryRepositorySnapshot, "version"> & { version: 3 });

export function migrateMemoryRepositorySnapshot(
  snapshot: MemoryRepositorySnapshotInput,
): MemoryRepositorySnapshot {
  if (snapshot.version === 3)
    return { ...snapshot, version: 2, runs: restoreRunConnections(snapshot.runs) };
  if (snapshot.version === 2) return snapshot;
  return {
    ...snapshot,
    version: 2,
    directorProfiles: [],
    directorSessions: [],
    directorMessages: [],
    directorProposals: [],
  };
}

export class MemoryRepository implements Repository {
  private readonly applicationSettings = new Map<string, unknown>();
  private readonly validatedCatalogStates = new WeakMap<object, string>();
  private readonly supplierVerifications = new Map<
    string,
    SupplierVerificationRecord
  >();
  private readonly suppliers = new Map<string, SupplierRecord>();
  private readonly canvases = new Map<string, CanvasRecord>();
  private readonly lastViewCapture = new WeakMap<CanvasRecord, number>();
  private readonly revisions = new Map<string, CanvasRevisionRecord>();
  private readonly assets = new Map<string, AssetRecord>();
  private readonly fileAssets = new ProjectFileAssetIndex();
  private readonly connections = new Map<string, ProviderConnectionRecord>();
  private readonly directorProfiles = new Map<string, DirectorProfileRecord>();
  private readonly directorSessions = new Map<string, DirectorSessionRecord>();
  private readonly directorMessages = new Map<string, DirectorMessageRecord>();
  private readonly directorProposals = new Map<
    string,
    DirectorProposalRecord
  >();
  private readonly runs = new Map<string, WorkflowRunRecord>();
  private readonly nodeRuns = new Map<string, NodeRunRecord>();
  private readonly nodeRunIdsByRun = new Map<string, Set<string>>();
  private readonly nodeRunIdsByCanvasNode = new Map<string, Set<string>>();
  private readonly latestSucceededByCanvasNode = new Map<
    string,
    string | null
  >();
  private readonly webhookKeys = new Set<string>();

  constructor(snapshotInput?: MemoryRepositorySnapshotInput) {
    const snapshot = snapshotInput
      ? migrateMemoryRepositorySnapshot(snapshotInput)
      : undefined;
    if (!snapshot) return;
    for (const [key, value] of Object.entries(snapshot.applicationSettings ?? {}))
      this.applicationSettings.set(key, clone(value));
    for (const record of snapshot.supplierVerifications ?? [])
      this.supplierVerifications.set(record.id, clone(record));
    for (const record of snapshot.suppliers ?? [])
      this.suppliers.set(record.id, clone(record));
    for (const record of snapshot.canvases)
      this.canvases.set(record.id, clone(record));
    for (const record of snapshot.revisions)
      this.revisions.set(record.id, clone(record));
    for (const record of snapshot.assets) {
      const owned = clone(record);
      this.fileAssets.index(owned, this.assets.get(record.id));
      this.assets.set(record.id, owned);
    }
    for (const record of snapshot.connections)
      this.connections.set(record.id, clone(record));
    for (const record of snapshot.directorProfiles)
      this.directorProfiles.set(record.id, clone(record));
    for (const record of snapshot.directorSessions)
      this.directorSessions.set(record.id, clone(record));
    for (const record of snapshot.directorMessages)
      this.directorMessages.set(record.id, clone(record));
    for (const record of snapshot.directorProposals)
      this.directorProposals.set(record.id, clone(record));
    for (const record of snapshot.runs) this.runs.set(record.id, clone(record));
    for (const record of snapshot.nodeRuns) {
      this.nodeRuns.set(record.id, clone(record));
      this.indexNodeRun(record);
    }
    for (const key of snapshot.webhookKeys) this.webhookKeys.add(key);
  }

  /**
   * Return a synchronous view for trusted storage adapters. JSON
   * serialization is synchronous, so callers do not need to clone the entire
   * database before every durable write.
   */
  protected exportSnapshotView(): MemoryRepositorySnapshot {
    return {
      version: 2,
      applicationSettings: Object.fromEntries(this.applicationSettings),
      verificationSchemaVersion: 1,
      supplierVerifications: [...this.supplierVerifications.values()],
      suppliers: [...this.suppliers.values()],
      canvases: [...this.canvases.values()],
      revisions: [...this.revisions.values()],
      assets: [...this.assets.values()],
      connections: [...this.connections.values()],
      directorProfiles: [...this.directorProfiles.values()],
      directorSessions: [...this.directorSessions.values()],
      directorMessages: [...this.directorMessages.values()],
      directorProposals: [...this.directorProposals.values()],
      runs: [...this.runs.values()],
      nodeRuns: [...this.nodeRuns.values()],
      webhookKeys: [...this.webhookKeys],
    };
  }

  /** Apply storage-only compaction without cloning every unchanged record. */
  protected applyCompactedRecords(snapshot: MemoryRepositorySnapshot): void {
    for (const record of snapshot.runs) this.runs.set(record.id, record);
    for (const record of snapshot.nodeRuns)
      this.nodeRuns.set(record.id, record);
  }

  public exportSnapshot(): MemoryRepositorySnapshot {
    return clone(this.exportSnapshotView());
  }

  async getApplicationSetting(key: string): Promise<unknown> {
    return clone(this.applicationSettings.get(key));
  }

  /** Only owned storage references are memoized. Public assertions and caller
   * snapshots remain mutable and are always validated by their ordinary path. */
  protected assertStoredCatalogPipelineState(value: unknown, supplierId: string): asserts value is CatalogPipelineState {
    if (value && typeof value === "object" && this.validatedCatalogStates.get(value) === supplierId) return;
    assertCatalogPipelineState(value, supplierId);
    this.validatedCatalogStates.set(value, supplierId);
  }

  async getCatalogPipelineState(supplierId: string, entryKeys?: readonly string[], entryPrefixes?: readonly string[]): Promise<CatalogPipelineState | undefined> {
    const state = this.applicationSettings.get(catalogPipelineSettingKey(supplierId));
    if (state === undefined) return undefined;
    this.assertStoredCatalogPipelineState(state, supplierId);
    return this.catalogPipelineResult(state, entryKeys, entryPrefixes);
  }

  protected catalogPipelineResult(state: CatalogPipelineState, entryKeys?: readonly string[], entryPrefixes?: readonly string[]): CatalogPipelineState {
    if (entryKeys === undefined && entryPrefixes === undefined) return clone(state);
    const keys = new Set(entryKeys ?? []), prefixes = entryPrefixes ?? [];
    const entries = Object.fromEntries(Object.entries(state.entries).filter(([key]) => keys.has(key) || prefixes.some(prefix => key.startsWith(prefix))));
    return clone({ ...state, entries });
  }

  async setApplicationSetting(key: string, value: unknown): Promise<void> {
    this.applicationSettings.set(key, clone(value));
  }

  protected assertCatalogSnapshot(input: CatalogSnapshotCommit): void {
    if (Object.entries(input.expectedApplicationSettings ?? {}).some(([key, value]) => !isDeepStrictEqual(this.applicationSettings.get(key), value)))
      throw new SupplierConflictError("自动检查设置已改变，旧结果已丢弃");
    if (Boolean(input.expectedSupplier) !== Boolean(input.supplier) || input.supplier && input.supplier.id !== input.expectedSupplier?.id)
      throw new SupplierConflictError("目录快照的供应商身份不一致");
    if (input.expectedSupplier && !isDeepStrictEqual(this.suppliers.get(input.expectedSupplier.id), input.expectedSupplier))
      throw new SupplierConflictError("目录读取期间供应商已改变，旧结果已丢弃");
    const expected = new Map(input.expectedConnections.map(row => [row.id, row]));
    if (input.connections.some(row => !expected.has(row.id)) ||
      input.expectedConnections.some(row => !isDeepStrictEqual(this.connections.get(row.id), row)))
      throw new SupplierConflictError("目录读取期间连接已改变，旧结果已丢弃");
    if (input.expectedSupplier && [...this.connections.values()].some(row =>
      row.config.supplierId === input.expectedSupplier!.id && !expected.has(row.id)))
      throw new SupplierConflictError("目录读取期间新增了连接，旧结果已丢弃");
  }

  async commitCatalogSnapshot(input: CatalogSnapshotCommit): Promise<void> {
    this.assertCatalogSnapshot(input);
    // Clone/validate every row before a synchronous publication. No await or
    // observable partially updated supplier/connection set exists here.
    const supplier = input.supplier ? clone(input.supplier) : undefined;
    const rows = input.connections.map(row => clone(row));
    if (supplier) this.suppliers.set(supplier.id, supplier);
    for (const row of rows) this.connections.set(row.id, row);
  }

  protected catalogObservationView(supplierId: string): CatalogObservationView {
    return { supplier: this.suppliers.get(supplierId), connections: this.connections,
      pipeline: this.applicationSettings.get(catalogPipelineSettingKey(supplierId)),
      mode: this.applicationSettings.get(catalogObservationModeSetting) };
  }

  protected publishCatalogObservation(prepared: CatalogObservationPrepared): void {
    if (prepared.supplier) this.suppliers.set(prepared.supplier.id, prepared.supplier);
    for (const row of prepared.connections) this.connections.set(row.id, row);
    this.applicationSettings.set(catalogPipelineSettingKey(prepared.pipeline.supplierId), prepared.pipeline);
    // All typed prepare paths performed the final full validation and size check.
    this.validatedCatalogStates.set(prepared.pipeline, prepared.pipeline.supplierId);
  }

  async reserveCatalogObservation(input: CatalogObservationReserve): Promise<CatalogObservationReservation> {
    const prepared = prepareCatalogReservation(this.catalogObservationView(input.identity.supplierId), input,
      (value, supplierId) => this.assertStoredCatalogPipelineState(value, supplierId));
    const reservation = clone(prepared.reservation);
    this.publishCatalogObservation({ connections: [], pipeline: prepared.pipeline });
    return reservation;
  }

  protected prepareCatalogObservation(input: CatalogObservationCommit): CatalogObservationPrepared {
    const prepared = prepareCatalogObservation(this.catalogObservationView(input.reservation.identity.supplierId), input,
      (value, supplierId) => this.assertStoredCatalogPipelineState(value, supplierId));
    const timestamp = now();
    if (prepared.supplier) prepared.supplier.updatedAt = timestamp;
    for (const row of prepared.connections) row.updatedAt = timestamp;
    return prepared;
  }

  async commitCatalogObservation(input: CatalogObservationCommit): Promise<CatalogPipelineState> {
    const prepared = this.prepareCatalogObservation(input);
    const result = this.catalogPipelineResult(prepared.pipeline, input.resultEntryKeys, input.resultEntryPrefixes);
    this.publishCatalogObservation(prepared);
    return result;
  }

  async updateCatalogPipelineState(input: CatalogPipelineUpdate): Promise<CatalogPipelineState> {
    const pipeline = prepareCatalogPipelineUpdate(this.catalogObservationView(input.identity.supplierId), input,
      (value, supplierId) => this.assertStoredCatalogPipelineState(value, supplierId));
    this.publishCatalogObservation({ connections: [], pipeline });
    return this.catalogPipelineResult(pipeline, input.resultEntryKeys, input.resultEntryPrefixes);
  }

  private canvasNodeKey(record: NodeRunRecord): string | undefined {
    const run = this.runs.get(record.workflowRunId);
    return run ? JSON.stringify([run.canvasId, record.nodeId]) : undefined;
  }

  private indexNodeRun(record: NodeRunRecord, previous?: NodeRunRecord): void {
    const key = this.canvasNodeKey(record);
    const previousKey = previous && this.canvasNodeKey(previous);
    if (previous && previous.workflowRunId !== record.workflowRunId) {
      this.removeIndexEntry(
        this.nodeRunIdsByRun,
        previous.workflowRunId,
        record.id,
      );
    }
    if (previousKey && previousKey !== key) {
      this.removeIndexEntry(
        this.nodeRunIdsByCanvasNode,
        previousKey,
        record.id,
      );
      this.latestSucceededByCanvasNode.delete(previousKey);
    }
    const byRun =
      this.nodeRunIdsByRun.get(record.workflowRunId) ?? new Set<string>();
    byRun.add(record.id);
    this.nodeRunIdsByRun.set(record.workflowRunId, byRun);
    if (key) {
      const byNode = this.nodeRunIdsByCanvasNode.get(key) ?? new Set<string>();
      byNode.add(record.id);
      this.nodeRunIdsByCanvasNode.set(key, byNode);
      this.latestSucceededByCanvasNode.delete(key);
    }
  }

  private removeIndexEntry(
    index: Map<string, Set<string>>,
    key: string,
    id: string,
  ): void {
    const ids = index.get(key);
    ids?.delete(id);
    if (ids?.size === 0) index.delete(key);
  }

  private removeNodeRun(record: NodeRunRecord): void {
    this.nodeRuns.delete(record.id);
    this.removeIndexEntry(
      this.nodeRunIdsByRun,
      record.workflowRunId,
      record.id,
    );
    const key = this.canvasNodeKey(record);
    if (key) {
      this.removeIndexEntry(this.nodeRunIdsByCanvasNode, key, record.id);
      this.latestSucceededByCanvasNode.delete(key);
    }
  }

  async listSupplierVerifications(): Promise<SupplierVerificationRecord[]> {
    return [...this.supplierVerifications.values()].map(clone);
  }

  /** Storage adapters may retain a small row after its immutable evidence is
   * durable. Identity comparison protects a concurrently saved newer revision. */
  protected storedSupplierVerification(id: string): SupplierVerificationRecord | undefined {
    return this.supplierVerifications.get(id);
  }

  protected replaceStoredSupplierVerification(expected: SupplierVerificationRecord, replacement: SupplierVerificationRecord): void {
    if (this.supplierVerifications.get(expected.id) === expected)
      this.supplierVerifications.set(expected.id, replacement);
  }

  async getSupplierVerificationStatus(id: string): Promise<SupplierVerificationStateSummary | null> {
    const record = this.supplierVerifications.get(id);
    return record ? supplierVerificationStateSummary(record) : null;
  }

  async listSupplierVerificationStatuses(): Promise<SupplierVerificationStateSummary[]> {
    return [...this.supplierVerifications.values()].map(supplierVerificationStateSummary);
  }
  async getSupplierVerification(
    id: string,
  ): Promise<SupplierVerificationRecord | null> {
    const record = this.supplierVerifications.get(id);
    return record ? clone(record) : null;
  }
  async saveSupplierVerification(
    input: SupplierVerificationRecord,
    expectedRevision: number,
  ): Promise<SupplierVerificationRecord> {
    const current = this.supplierVerifications.get(input.id);
    if ((current?.revision ?? 0) !== expectedRevision)
      throw new SupplierVerificationConflictError();
    const queued = input.cases.filter(
      (test) => test.status === "queued",
    ).length;
    if (
      !Number.isSafeInteger(input.used) ||
      !Number.isSafeInteger(input.limit) ||
      input.used < (current?.used ?? 0) ||
      input.used > input.limit ||
      (input.policyVersion === 1
        ? input.limit !== input.round * 6
        : input.policyVersion !== 2 || input.limit !== input.used + queued)
    )
      throw new Error("Invalid verification budget");
    const record = {
      ...clone(input),
      revision: expectedRevision + 1,
      updatedAt: now(),
    };
    this.supplierVerifications.set(input.id, record);
    return clone(record);
  }

  async listSuppliers(): Promise<SupplierRecord[]> {
    return [...this.suppliers.values()].map(clone);
  }

  async getSupplier(id: string): Promise<SupplierRecord | null> {
    const record = this.suppliers.get(id);
    return record ? clone(record) : null;
  }

  async saveSupplier(
    input: Omit<SupplierRecord, "createdAt" | "updatedAt">,
  ): Promise<SupplierRecord> {
    const timestamp = now();
    const record = {
      ...clone(input),
      createdAt: this.suppliers.get(input.id)?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    this.suppliers.set(record.id, record);
    return clone(record);
  }

  async commitSupplier(input: SupplierCommit): Promise<SupplierRecord> {
    assertSupplierCommit(
      input,
      this.suppliers.get(input.supplier.id) ?? null,
      [...this.connections.values()],
      [...this.runs.values()],
    );
    const timestamp = now();
    const supplier = {
      ...clone(input.supplier),
      createdAt: this.suppliers.get(input.supplier.id)?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const deleted = new Set(input.deleteConnectionIds ?? []);
    // One synchronous mutation; FileRepository durably writes it once.
    this.suppliers.set(supplier.id, supplier);
    for (const connection of input.connections)
      this.connections.set(connection.id, {
        ...clone(connection),
        updatedAt: timestamp,
      });
    for (const id of deleted) this.connections.delete(id);
    if (deleted.size) {
      for (const [id, canvas] of this.canvases)
        this.canvases.set(id, {
          ...canvas,
          graph: scrubConnectionSecrets(canvas.graph, deleted) as JsonObject,
        });
      for (const [id, revision] of this.revisions)
        this.revisions.set(id, {
          ...revision,
          graph: scrubConnectionSecrets(revision.graph, deleted) as JsonObject,
        });

      for (const [id, profile] of this.directorProfiles) {
        if (deleted.has(profile.brainConnectionId)) {
          this.directorProfiles.delete(id);
          for (const [sid, session] of this.directorSessions)
            if (session.profileId === id)
              this.directorSessions.set(sid, { ...session, profileId: null });
        } else if (
          profile.researchConnectionId &&
          deleted.has(profile.researchConnectionId)
        )
          this.directorProfiles.set(id, {
            ...profile,
            researchConnectionId: null,
          });
      }
      for (const [id, run] of this.runs)
        this.runs.set(id, {
          ...run,
          revisionGraph: scrubConnectionSecrets(
            run.revisionGraph,
            deleted,
          ) as JsonObject,
        });
      for (const [id, run] of this.nodeRuns)
        this.nodeRuns.set(id, {
          ...run,
          inputJson: scrubConnectionSecrets(
            run.inputJson,
            deleted,
          ) as JsonObject,
        });
      for (const [id, proposal] of this.directorProposals) {
        if (!referencesConnections(proposal.plan, deleted)) continue;
        const plan = scrubConnectionSecrets(
          proposal.plan,
          deleted,
        ) as JsonObject;
        delete plan.preflight;
        delete plan.prepared;
        plan.error = "引用的供应商已删除，请重新选择连接";
        this.directorProposals.set(id, {
          ...proposal,
          plan,
          quote: scrubConnectionSecrets(proposal.quote, deleted) as JsonObject,
          status: [
            "draft",
            "awaiting_approval",
            "materializing",
            "awaiting_execution",
            "approved",
          ].includes(proposal.status)
            ? "cancelled"
            : proposal.status,
        });
      }
    }
    return clone(supplier);
  }

  async ensureDefaultCanvas(): Promise<CanvasRecord> {
    const existing = [...this.canvases.values()].find(canvas => !canvas.creativeThread);
    if (existing) return clone(existing);
    const timestamp = now();
    const record: CanvasRecord = {
      id: randomUUID(),
      title: "我的第一个工作流",
      graph: {
        schemaVersion: 1,
        nodes: [],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
      revision: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.canvases.set(record.id, record);
    return clone(record);
  }

  async listCanvases(scope: "projects" | "creative-threads" = "projects"): Promise<CanvasRecord[]> {
    return [...this.canvases.values()].filter(canvas => Boolean(canvas.creativeThread) === (scope === "creative-threads")).map(clone);
  }

  async listCanvasTitles(): Promise<Array<Pick<CanvasRecord, "id" | "title">>> {
    return [...this.canvases.values()].filter(canvas => !canvas.creativeThread).map(({ id, title }) => ({ id, title }));
  }

  async getCanvas(id: string, expectedRevision?: number, acceptChangedRevision?: (canvas: CanvasRecord) => boolean): Promise<CanvasRecord | null> {
    const record = this.canvases.get(id);
    if (!record) return null;
    const snapshot = clone(record);
    // Check the very record being cloned; a separate revision read followed by
    // another graph read could execute a newer, unapproved paid request.
    if (expectedRevision !== undefined && snapshot.revision !== expectedRevision && !acceptChangedRevision?.(snapshot))
      throw new CanvasRevisionConflictError(expectedRevision, record.revision);
    return snapshot;
  }

  /** File persistence can detect a no-op without cloning a large canvas. */
  protected savedCanvasRevision(id: string): number | undefined {
    return this.canvases.get(id)?.revision;
  }

  protected viewportOwner(input: CanvasViewportUpdate): CanvasRecord | undefined {
    const owner = this.canvases.get(input.id);
    if (!owner || owner.creativeThread) return undefined;
    if (input.expectedRevision !== owner.revision)
      throw new CanvasRevisionConflictError(input.expectedRevision, owner.revision);
    if (!validViewport(input.viewport)) throw new TypeError("画布位置无效");
    return owner;
  }

  protected isOlderView(owner: CanvasRecord, input: CanvasViewportUpdate): boolean {
    return input.capturedAt !== undefined && input.capturedAt <= (this.lastViewCapture.get(owner) ?? -1);
  }

  /** Serialize only the small amount of navigation state, never graph nodes or drawings. */
  protected viewportRows(input: CanvasViewportUpdate) {
    const rows = [];
    for (const { id, revision, graph, createdAt, updatedAt, creativeThread } of this.canvases.values()) {
      if (creativeThread) continue;
      const viewport = id === input.id ? input.viewport : graph.viewport;
      if (!validViewport(viewport)) continue;
      const { x, y, zoom } = viewport;
      rows.push({ id, revision, createdAt, updatedAt, viewport: { x, y, zoom } });
    }
    return rows;
  }

  async saveCanvasViewport(input: CanvasViewportUpdate): Promise<boolean> {
    const owner = this.viewportOwner(input);
    if (!owner) return false;
    if (this.isOlderView(owner, input)) return true;
    const { x, y, zoom } = input.viewport;
    const next = { ...owner, graph: { ...owner.graph, viewport: { x, y, zoom } } };
    this.canvases.set(owner.id, next);
    // The ordering fence concerns in-flight requests only. A process restart
    // has no old client requests to replay and must tolerate a clock reset.
    this.lastViewCapture.set(next, input.capturedAt ?? Math.max(Date.now() * 1000, this.lastViewCapture.get(owner) ?? 0));
    return true;
  }

  async deleteCanvas(id: string): Promise<void> {
    const sessionIds = new Set(
      [...this.directorSessions.values()]
        .filter((session) => session.canvasId === id)
        .map((session) => session.id),
    );
    const runIds = new Set(
      [...this.runs.values()]
        .filter((run) => run.canvasId === id)
        .map((run) => run.id),
    );
    this.canvases.delete(id);
    for (const [revisionId, revision] of this.revisions)
      if (revision.canvasId === id) this.revisions.delete(revisionId);
    for (const [messageId, message] of this.directorMessages)
      if (sessionIds.has(message.sessionId))
        this.directorMessages.delete(messageId);
    for (const [proposalId, proposal] of this.directorProposals)
      if (proposal.canvasId === id || sessionIds.has(proposal.sessionId))
        this.directorProposals.delete(proposalId);
    for (const runId of runIds) {
      for (const nodeRunId of this.nodeRunIdsByRun.get(runId) ?? []) {
        const nodeRun = this.nodeRuns.get(nodeRunId);
        if (nodeRun) this.removeNodeRun(nodeRun);
      }
    }
    for (const runId of runIds) this.runs.delete(runId);
    for (const sessionId of sessionIds) this.directorSessions.delete(sessionId);
  }

  async saveCanvas(input: {
    id: string;
    creativeThread?: true;
    title?: string;
    graph: JsonObject;
    reason?: string;
    expectedRevision?: number;
  }): Promise<CanvasRecord> {
    const previous = this.canvases.get(input.id);
    const currentRevision = previous?.revision ?? 0;
    // Check ownership inside the same synchronous section as revision CAS.
    // A legacy project can have a caller-selected ID, even one matching the new namespace.
    if (previous && previous.creativeThread !== input.creativeThread ||
        input.creativeThread && (!isCreativeThreadId(input.id) || input.expectedRevision === undefined))
      throw new CanvasRevisionConflictError(input.expectedRevision ?? 0, currentRevision);
    if (
      input.expectedRevision !== undefined &&
      input.expectedRevision !== currentRevision
    ) {
      throw new CanvasRevisionConflictError(
        input.expectedRevision,
        currentRevision,
      );
    }
    const previousReferences = new Set(collectReferencedAssetIds(previous?.graph));
    for (const id of collectReferencedAssetIds(input.graph)) {
      const asset = this.assets.get(id);
      if (!previousReferences.has(id) && asset?.deleted && asset.metadata.rollbackCleanup === true) {
        throw new CanvasAssetReferenceError(id);
      }
    }
    // Leaving a canvas flushes the full snapshot even when no edit occurred.
    // Keep that durability/CAS path, without creating an identical autosave.
    if (previous && input.reason === "autosave" &&
        (input.title === undefined || input.title === previous.title)) {
      if (isDeepStrictEqual(input.graph, previous.graph)) return clone(previous);
      // A full flush (exit, pagehide or an older client) can race a navigation
      // patch. A position-only autosave still must not evict undoable content.
      const viewport = input.graph.viewport;
      if (!previous.creativeThread && validViewport(viewport) &&
          !isDeepStrictEqual(viewport, previous.graph.viewport) &&
          isDeepStrictEqual(input.graph, { ...previous.graph, viewport })) {
        if (!await this.saveCanvasViewport({ id: input.id, expectedRevision: currentRevision, viewport }))
          throw new CanvasRevisionConflictError(currentRevision, this.savedCanvasRevision(input.id) ?? 0);
        return clone({ ...previous, graph: { ...previous.graph, viewport } });
      }
    }
    const timestamp = now();
    const record: CanvasRecord = previous
      ? {
          ...previous,
          title: input.title ?? previous.title,
          graph: clone(input.graph),
          revision: previous.revision + 1,
          updatedAt: timestamp,
        }
      : {
          id: input.id,
          ...(input.creativeThread ? { creativeThread: true as const } : {}),
          title: input.title ?? "未命名画布",
          graph: clone(input.graph),
          revision: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
    this.canvases.set(record.id, record);
    const revision: CanvasRevisionRecord = {
      id: randomUUID(),
      canvasId: record.id,
      graph: clone(record.graph),
      reason: input.reason ?? "autosave",
      createdAt: timestamp,
    };
    this.revisions.set(revision.id, revision);
    return clone(record);
  }

  /**
   * Keep the newest revisions for one canvas. File-backed repositories use
   * this to prevent frequent autosaves from copying the complete graph into
   * an ever-growing local JSON database.
   */
  protected pruneCanvasRevisions(canvasId: string, limit: number): number {
    const matchingIds = [...this.revisions.values()]
      .filter((item) => item.canvasId === canvasId)
      .map((item) => item.id);
    const excess = Math.max(0, matchingIds.length - limit);
    for (const id of matchingIds.slice(0, excess)) this.revisions.delete(id);
    return excess;
  }

  async listRevisions(canvasId: string): Promise<CanvasRevisionRecord[]> {
    return [...this.revisions.values()]
      .filter((item) => item.canvasId === canvasId)
      .map(clone);
  }

  async projectFileAssets(canvasId: string, files: readonly ProjectFileLookup[]): Promise<(AssetRecord | null)[]> {
    const canvas = this.canvases.get(canvasId);
    if (!canvas || canvas.creativeThread) return files.map(() => null);
    return files.map(file => this.fileAssets.match(file, canvas, this.assets, this.runs));
  }

  async listAssets(): Promise<AssetRecord[]> {
    return [...this.assets.values()]
      .filter((item) => !item.deleted)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async listTaskHistoryPage(options: TaskHistoryQuery): Promise<TaskHistoryPageRecords> {
    return queryTaskHistoryPage(this.runs.values(), this.nodeRuns.values(), options);
  }

  async queryAssets(options: AssetQuery): Promise<AssetPage> {
    const projectIds = options.canvasId ? new Set<string>() : undefined;
    if (projectIds && options.canvasId) {
      for (const node of this.nodeRuns.values()) {
        const run = this.runs.get(node.workflowRunId);
        if (run?.canvasId !== options.canvasId) continue;
        for (const id of node.outputAssetIds) {
          const asset = this.assets.get(id);
          if (asset?.metadata.runId === run.id && asset.metadata.nodeId === node.nodeId) projectIds.add(id);
        }
      }
      const canvas = this.canvases.get(options.canvasId);
      if (canvas) for (const id of collectReferencedAssetIds(canvas.graph)) {
        const asset = this.assets.get(id);
        if (asset?.kind === "image" && asset.metadata.imageDesignReview) projectIds.add(id);
      }
    }
    const records = options.ids === undefined ? this.assets.values() : options.ids.flatMap(id => {
      const asset = this.assets.get(id); return asset ? [asset] : [];
    });
    return queryAssetPage(records, options, projectIds);
  }

  async getAsset(id: string): Promise<AssetRecord | null> {
    const record = this.assets.get(id);
    return record && !record.deleted ? clone(record) : null;
  }

  async saveAsset(
    input: Omit<AssetRecord, "createdAt" | "deleted"> & {
      createdAt?: string;
      deleted?: boolean;
    },
  ): Promise<AssetRecord> {
    const metadata = clone(input.metadata);
    const existing = this.assets.get(input.id);
    // Archival retries upsert the same deterministic ID with fresh generation
    // metadata. A generic upsert must never erase or replace a saved review.
    if (
      existing &&
      Object.prototype.hasOwnProperty.call(
        existing.metadata,
        "imageDesignReview",
      )
    ) {
      metadata.imageDesignReview = clone(existing.metadata.imageDesignReview);
    }
    const record: AssetRecord = {
      ...input,
      createdAt: input.createdAt ?? now(),
      deleted: input.deleted ?? false,
      metadata,
    };
    this.fileAssets.index(record, existing);
    this.assets.set(record.id, record);
    return clone(record);
  }

  async updateImageDesignReview(
    id: string,
    input: AssetImageDesignReviewInput,
  ): Promise<AssetRecord | null> {
    const existing = this.assets.get(id);
    if (!existing || existing.deleted) return null;
    // No await between reading and storing: concurrent requests compare against
    // the same authoritative record and only one expected revision can win.
    const record = applyImageDesignReview(existing, input);
    this.assets.set(id, record);
    return clone(record);
  }

  async deleteAsset(id: string): Promise<void> {
    const existing = this.assets.get(id);
    if (existing) this.assets.set(id, { ...existing, deleted: true });
  }

  async deleteAssets(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      const existing = this.assets.get(id);
      if (existing) this.assets.set(id, { ...existing, deleted: true });
    }
  }

  async deleteUnreferencedAssets(ids: readonly string[]): Promise<{ deletedIds: string[]; referencedIds: string[] }> {
    const referenced = new Set<string>();
    // No await between inspection and tombstones. Retained revisions also own originals.
    for (const record of [...this.canvases.values(), ...this.revisions.values()])
      for (const id of collectReferencedAssetIds(record.graph)) referenced.add(id);
    // Thread turns outlive the rolling list of editable canvas revisions.
    for (const run of this.runs.values()) {
      if (!this.canvases.get(run.canvasId)?.creativeThread) continue;
      for (const id of collectReferencedAssetIds(run.revisionGraph)) referenced.add(id);
      for (const nodeId of this.nodeRunIdsByRun.get(run.id) ?? [])
        for (const id of this.nodeRuns.get(nodeId)?.outputAssetIds ?? []) referenced.add(id);
    }
    const unique = [...new Set(ids)];
    const deletedIds = unique.filter(id => !referenced.has(id));
    for (const id of deletedIds) {
      const asset = this.assets.get(id);
      if (asset) this.assets.set(id, { ...asset, deleted: true, metadata: { ...asset.metadata, rollbackCleanup: true } });
    }
    return { deletedIds, referencedIds: unique.filter(id => referenced.has(id)) };
  }

  async listConnections(): Promise<ProviderConnectionRecord[]> {
    return [...this.connections.values()].map(clone);
  }

  async getConnection(id: string): Promise<ProviderConnectionRecord | null> {
    const record = this.connections.get(id);
    return record ? clone(record) : null;
  }

  async saveConnection(
    input: Omit<ProviderConnectionRecord, "createdAt" | "updatedAt">,
    options: ConnectionSaveOptions = {},
  ): Promise<ProviderConnectionRecord> {
    const previous = this.connections.get(input.id);
    assertConnectionSave(
      input,
      previous ?? null,
      this.suppliers.get(String(input.config.supplierId ?? "")) ?? null,
      options,
    );
    const timestamp = now();
    const record: ProviderConnectionRecord = {
      ...input,
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
      config: clone(input.config),
    };
    this.connections.set(record.id, record);
    return clone(record);
  }

  async deleteConnection(id: string): Promise<void> {
    this.connections.delete(id);
  }

  async getDirectorProfile(id: string): Promise<DirectorProfileRecord | null> {
    const record = this.directorProfiles.get(id);
    return record ? clone(record) : null;
  }

  async getDirectorSession(id: string): Promise<DirectorSessionRecord | null> {
    const record = this.directorSessions.get(id);
    return record ? clone(record) : null;
  }

  async listDirectorSessions(
    canvasId?: string,
  ): Promise<DirectorSessionRecord[]> {
    return [...this.directorSessions.values()]
      .filter((session) => !canvasId || session.canvasId === canvasId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .map(clone);
  }

  async getDirectorMessage(id: string): Promise<DirectorMessageRecord | null> {
    const record = this.directorMessages.get(id);
    return record ? clone(record) : null;
  }

  async listDirectorMessages(
    sessionId: string,
  ): Promise<DirectorMessageRecord[]> {
    return [...this.directorMessages.values()]
      .filter((message) => message.sessionId === sessionId)
      .sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) ||
          left.id.localeCompare(right.id),
      )
      .map(clone);
  }

  async getDirectorProposal(
    id: string,
  ): Promise<DirectorProposalRecord | null> {
    const record = this.directorProposals.get(id);
    return record ? clone(record) : null;
  }

  async listDirectorProposals(
    sessionId: string,
  ): Promise<DirectorProposalRecord[]> {
    return [...this.directorProposals.values()]
      .filter((proposal) => proposal.sessionId === sessionId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map(clone);
  }

  async getRunByClientRequest(
    canvasId: string,
    clientRequestId: string,
  ): Promise<WorkflowRunRecord | null> {
    const record = [...this.runs.values()].find(
      (item) =>
        item.canvasId === canvasId && item.clientRequestId === clientRequestId,
    );
    return record ? clone(record) : null;
  }

  /** Validate the entire owned batch before exposing even its request ID.
   * FileRepository uses the same candidate for the durable and memory commits. */
  protected prepareRunCreation(
    input: Omit<WorkflowRunRecord, "createdAt" | "updatedAt">,
    initialNodes: readonly InitialNodeRun[],
  ): { run: WorkflowRunRecord; nodes: NodeRunRecord[]; existing: boolean } {
    const existing = [...this.runs.values()].find(
      (run) =>
        run.canvasId === input.canvasId &&
        run.clientRequestId === input.clientRequestId,
    );
    if (existing) return { run: existing, nodes: [], existing: true };
    assertRunConnections(
      input,
      [...this.connections.values()],
      [...this.suppliers.values()],
    );
    if (this.runs.has(input.id))
      throw new Error(`Run already exists: ${input.id}`);
    const timestamp = now();
    const run = {
      ...input,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const ids = new Set<string>();
    const nodeIds = new Set<string>();
    for (const id of this.nodeRunIdsByRun.get(input.id) ?? []) {
      const prior = this.nodeRuns.get(id);
      if (prior) nodeIds.add(prior.nodeId);
    }
    const nodes = initialNodes.map(({ id, nodeId, inputJson }): NodeRunRecord => {
      if (ids.has(id) || this.nodeRuns.has(id) || nodeIds.has(nodeId))
        throw new Error("Duplicate node in initial run batch");
      ids.add(id);
      nodeIds.add(nodeId);
      return {
        id, nodeId, workflowRunId: input.id, inputJson,
        status: "queued", attempt: 0, providerTaskId: null,
        outputAssetIds: [], errorJson: null, createdAt: timestamp, updatedAt: timestamp,
      };
    });
    return { run, nodes, existing: false };
  }

  protected publishRunCreation({ run, nodes, existing }: ReturnType<MemoryRepository["prepareRunCreation"]>): void {
    if (existing) return;
    this.runs.set(run.id, run);
    // Imported/custom repositories may create a run after its node records.
    for (const id of this.nodeRunIdsByRun.get(run.id) ?? []) {
      const nodeRun = this.nodeRuns.get(id);
      if (nodeRun) this.indexNodeRun(nodeRun);
    }
    for (const node of nodes) {
      this.nodeRuns.set(node.id, node);
      this.indexNodeRun(node);
    }
  }

  async createRun(
    input: Omit<WorkflowRunRecord, "createdAt" | "updatedAt">,
    initialNodes: readonly InitialNodeRun[] = [],
  ): Promise<WorkflowRunRecord> {
    const prepared = this.prepareRunCreation(clone(input), clone(initialNodes));
    this.publishRunCreation(prepared);
    return clone(prepared.run);
  }

  async getRun(id: string): Promise<WorkflowRunRecord | null> {
    const record = this.runs.get(id);
    return record ? clone(record) : null;
  }

  async listActivityHeaders() {
    // Keep project-first, then thread insertion order for identical timestamps.
    type Header = Awaited<ReturnType<Repository["listActivityHeaders"]>>[number];
    const owners = new Map<string, Header>();
    const projects: Header[] = [], threads: Header[] = [];
    for (const { id, title, creativeThread } of this.canvases.values()) {
      const header: Header = { id, title, ...(creativeThread ? { creativeThread: true } : {}), runs: [] };
      owners.set(id, header);
      (creativeThread ? threads : projects).push(header);
    }
    for (const { id, canvasId, status, createdAt } of this.runs.values()) {
      owners.get(canvasId)?.runs.push({ id, status, createdAt });
    }
    return [...projects, ...threads].filter(owner => owner.runs.length);
  }

  async listCreativeThreadHeaders() {
    const candidates = new Map<string, Set<string>>();
    for (const canvas of this.canvases.values()) {
      if (!canvas.creativeThread) continue;
      const ids = new Set<string>();
      for (const id of collectReferencedAssetIds(canvas.graph)) {
        const asset = this.assets.get(id);
        if (asset?.kind === "image" && asset.metadata.imageDesignReview) ids.add(id);
      }
      candidates.set(canvas.id, ids);
    }
    if (!candidates.size) return [];
    // Match queryAssets' two ownership paths without scanning every run and
    // every asset per thread. Generated legacy outputs may lack canvasId.
    for (const run of this.runs.values()) {
      const ids = candidates.get(run.canvasId);
      if (!ids) continue;
      for (const key of this.nodeRunIdsByRun.get(run.id) ?? []) {
        const node = this.nodeRuns.get(key)!;
        for (const id of node.outputAssetIds) {
          const asset = this.assets.get(id);
          if (asset?.kind === "image" && asset.metadata.runId === run.id && asset.metadata.nodeId === node.nodeId) ids.add(id);
        }
      }
    }
    for (const asset of this.assets.values()) {
      if (asset.kind === "image" && typeof asset.metadata.runId === "string" && typeof asset.metadata.canvasId === "string")
        candidates.get(asset.metadata.canvasId)?.add(asset.id);
    }
    return Array.from(candidates, ([id, ids]) => {
      const { title, updatedAt, revision } = this.canvases.get(id)!;
      const cover = queryAssetPage(Array.from(ids, key => this.assets.get(key)!),
        { canvasId: id, kind: "image", historicalOnly: true, limit: 1 }, ids).items[0];
      return { id, title, updatedAt, revision, ...(cover?.metadata.runId ? { coverAssetId: cover.id } : {}) };
    });
  }

  async listRunHeaders(canvasId: string) {
    const result: Pick<WorkflowRunRecord, "id" | "status" | "createdAt" | "clientRequestId">[] = [];
    for (const { id, canvasId: owner, clientRequestId, status, createdAt } of this.runs.values()) {
      if (owner === canvasId) result.push({ id, clientRequestId, status, createdAt });
    }
    return result;
  }

  async listRuns(canvasId?: string): Promise<WorkflowRunRecord[]> {
    return [...this.runs.values()]
      .filter((run) => !canvasId || run.canvasId === canvasId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async listRunsByStatus(
    statuses: readonly WorkflowRunRecord["status"][],
  ): Promise<WorkflowRunRecord[]> {
    const allowed = new Set(statuses);
    return [...this.runs.values()]
      .filter((run) => allowed.has(run.status))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(clone);
  }

  async listRecoverableRuns(): Promise<WorkflowRunRecord[]> {
    return [...this.runs.values()]
      .filter((run) => run.status === "queued" || run.status === "running")
      .map(clone);
  }

  async updateRun(
    id: string,
    patch: Partial<Pick<WorkflowRunRecord, "status" | "updatedAt">>,
  ): Promise<WorkflowRunRecord | null> {
    const existing = this.runs.get(id);
    if (!existing) return null;
    if (
      existing.status === "cancelled" &&
      patch.status !== undefined &&
      patch.status !== "cancelled"
    ) {
      return clone(existing);
    }
    const record = {
      ...existing,
      ...patch,
      updatedAt: patch.updatedAt ?? now(),
    };
    this.runs.set(id, record);
    return clone(record);
  }

  async transitionRunStatus(
    id: string,
    fromStatuses: readonly WorkflowRunRecord["status"][],
    status: WorkflowRunRecord["status"],
  ): Promise<WorkflowRunRecord | null> {
    const existing = this.runs.get(id);
    if (!existing || !fromStatuses.includes(existing.status)) return null;
    const record = { ...existing, status, updatedAt: now() };
    this.runs.set(id, record);
    return clone(record);
  }

  async listNodeRuns(runId: string): Promise<NodeRunRecord[]> {
    return [...(this.nodeRunIdsByRun.get(runId) ?? [])].map((id) =>
      clone(this.nodeRuns.get(id)!),
    );
  }

  async createNodeRun(
    input: Omit<NodeRunRecord, "createdAt" | "updatedAt">,
  ): Promise<NodeRunRecord> {
    const existing = [...(this.nodeRunIdsByRun.get(input.workflowRunId) ?? [])]
      .map((id) => this.nodeRuns.get(id)!)
      .find(
        (nodeRun) =>
          nodeRun.workflowRunId === input.workflowRunId &&
          nodeRun.nodeId === input.nodeId,
      );
    if (existing) return clone(existing);
    if (this.nodeRuns.has(input.id))
      throw new Error(`Node run already exists: ${input.id}`);
    const timestamp = now();
    const record = {
      ...input,
      createdAt: timestamp,
      updatedAt: timestamp,
      inputJson: clone(input.inputJson),
      outputAssetIds: [...input.outputAssetIds],
    };
    this.nodeRuns.set(record.id, record);
    this.indexNodeRun(record);
    return clone(record);
  }

  async updateNodeRun(
    id: string,
    patch: Partial<Omit<NodeRunRecord, "id" | "createdAt" | "updatedAt">>,
    options: NodeRunUpdateOptions = {},
  ): Promise<NodeRunRecord | null> {
    const existing = this.nodeRuns.get(id);
    if (!existing) return null;
    if (
      (options.expectedStatus !== undefined &&
        existing.status !== options.expectedStatus) ||
      (options.expectedUpdatedAt !== undefined &&
        existing.updatedAt !== options.expectedUpdatedAt)
    ) {
      return null;
    }
    if (
      (existing.status === "cancelled" ||
        existing.status === "cancel_requested") &&
      patch.status !== undefined &&
      patch.status !== "cancelled" &&
      (existing.status === "cancelled" || patch.status !== "cancel_requested")
    ) {
      return null;
    }
    const record: NodeRunRecord = {
      ...existing,
      ...patch,
      updatedAt: now(),
      inputJson: patch.inputJson ? clone(patch.inputJson) : existing.inputJson,
      outputAssetIds: patch.outputAssetIds
        ? [...patch.outputAssetIds]
        : existing.outputAssetIds,
    };
    this.nodeRuns.set(id, record);
    this.indexNodeRun(record, existing);
    return clone(record);
  }

  async getNodeRun(id: string): Promise<NodeRunRecord | null> {
    const record = this.nodeRuns.get(id);
    return record ? clone(record) : null;
  }

  async findNodeRunByProviderTaskId(
    providerTaskId: string,
    connectionId?: string,
  ): Promise<NodeRunRecord | null> {
    const record = [...this.nodeRuns.values()].find(
      (item) =>
        item.providerTaskId === providerTaskId &&
        (connectionId === undefined ||
          item.inputJson.connectionId === connectionId),
    );
    return record ? clone(record) : null;
  }

  async findLatestSucceededNodeRun(
    canvasId: string,
    nodeId: string,
  ): Promise<NodeRunRecord | null> {
    const key = JSON.stringify([canvasId, nodeId]);
    if (!this.latestSucceededByCanvasNode.has(key)) {
      let latest: NodeRunRecord | undefined;
      for (const id of this.nodeRunIdsByCanvasNode.get(key) ?? []) {
        const candidate = this.nodeRuns.get(id)!;
        if (
          candidate.status !== "succeeded" ||
          !candidate.outputAssetIds.length
        )
          continue;
        if (
          !latest ||
          (candidate.updatedAt.localeCompare(latest.updatedAt) ||
            candidate.createdAt.localeCompare(latest.createdAt) ||
            candidate.id.localeCompare(latest.id)) > 0
        )
          latest = candidate;
      }
      this.latestSucceededByCanvasNode.set(key, latest?.id ?? null);
    }
    const id = this.latestSucceededByCanvasNode.get(key);
    const record = id ? this.nodeRuns.get(id) : undefined;
    return record ? clone(record) : null;
  }

  async saveWebhookEvent(input: WebhookEventRecord): Promise<boolean> {
    const key = `${input.provider}:${input.connectionId ?? ""}:${input.externalId}`;
    if (this.webhookKeys.has(key)) return false;
    this.webhookKeys.add(key);
    return true;
  }
}
