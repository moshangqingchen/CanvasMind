import { applyCatalogPriceSources } from "./catalog-price-sources";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { catalogConnectionIdentity, catalogSupplierIdentity, catalogLegacyObservationOwner, catalogObservationIdentity,
  SupplierConflictError, type CatalogObservationCommit, type CatalogObservationReservation,
  type CatalogPipelineState, type JsonObject, type ProviderConnectionRecord, type Repository, type SupplierRecord } from "@super-canvas/db";
import { isTk1688ApiUrl, type ModelDescriptor } from "@super-canvas/providers";
import { catalogConnectionScopes, catalogReadPipelineEnabled, catalogSourcePlan } from "./catalog-source-plan";
import { readCatalogObservationStore, catalogLegacyConnectionEntryKey } from "./catalog-observation-store";
import { catalogMode, CATALOG_MODE_SETTING } from "./supplier-catalog-policy";
import { collectCatalogReadTask, discoverCatalogModelTasks, type CatalogReadTask } from "./catalog-read-task";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { reduceCatalogInventory, type CatalogInventoryState } from "./catalog-inventory-policy";
import { applyCatalogContractDiagnostics, catalogContractFromDocumented, emptyCatalogContractState, reduceCatalogContracts,
  type CatalogContractObservation, type CatalogContractState } from "./catalog-contract-policy";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { compileCatalogInterfaceDocuments } from "./catalog-interface-document-compile";
import { applicablePriceObservation, reduceCatalogPrices, type CatalogPriceState } from "./catalog-price-observations";
import { cangyuanMidjourneyOffer } from "./cangyuan-price-scopes";
import { catalogChanges, CATALOG_HISTORY_RETENTION_MS } from "./supplier-catalog-policy";
import type { CatalogChangeRecord } from "./supplier-catalog-contracts";
import type { CatalogPipelineChanges, CatalogPipelineConnectionDiagnostic } from "./catalog-pipeline-diagnostics";
import { projectCatalogOffers } from "./catalog-offer-projection";
import { inventoryChanges } from "./model-availability";
import { modelInventoryFailure, modelInventoryFailureConfig, ModelInventoryReadError } from "./model-inventory-failure";
import { modelInventoryLastSuccessAt } from "./model-inventory-status";
import { applyCatalogMikotoGroupPrice } from "./catalog-mikoto-group-price";
import { collectCatalogDedicatedContracts, normalizeCatalogDedicatedPriceFacts } from "./catalog-dedicated-contracts";
import { applyCatalogTk1688Descriptors, projectCatalogTk1688Membership } from "./catalog-tk1688-membership";
import { compactCatalogTk1688Inventory, hydrateCatalogTk1688Inventory } from "./catalog-tk1688-state-storage";
import { catalogModelInScope, catalogModelNeedsEnrichment, connectionModelScopeIdentity, preserveExcludedModelRows, preserveHiddenModelRows, retainScopeReviewRows } from "./model-product-scope";
import { catalogScopeComparison } from "./catalog-scope-comparison";
import { currentInventoryModels, modelScopeCurrentFields, modelScopeCurrentModels } from "./model-scope-current-inventory";
import { catalogManualRefreshFenceKey, catalogManualRefreshPatches, catalogManualRefreshReady, readCatalogManualRefreshFence } from "./catalog-manual-refresh-fence";
import { createCatalogPublisher } from "./catalog-publisher";
import { createCatalogHttpDispatcher, createCatalogSchedulerStore, createCatalogTransportCoordinator,
  type CatalogSchedulerClock, type CatalogSchedulerPersistence } from "./catalog-scheduler-store";
import { catalogSourceDue, compactCatalogSchedulerState, emptyCatalogSchedulerState, enqueueCatalogReadJobs, finishCatalogReadJob,
  recoverCatalogReadJobs, type CatalogScheduledMode, type CatalogSchedulerState } from "./catalog-read-scheduler";

export const CATALOG_SCHEDULER_ENTRY = "scheduler:v1";
const taskKey = (source: string) => `task:${source}`;
const factKey = (source: string) => `fact:${source}`;
const inventoryKey = (connection: string) => `membership:${connection}`;
const guardKey = (connection: string) => `identity:${connection}`;
const projectionKey = (connection: string) => `projection:${connection}`;
const contractKey = (connection: string) => `contracts:${connection}`;
const contractEpochKey = (connection: string) => `contractEpoch:${connection}`;
const pricesKey = (connection: string) => `prices:${connection}`;
const json = (value: unknown): JsonObject => value as JsonObject;
const historicalModelsOf = (connection: ProviderConnectionRecord): ModelDescriptor[] => Array.isArray(connection.config.modelCatalogModels)
  ? structuredClone(connection.config.modelCatalogModels) as ModelDescriptor[] : [];
const modelsOf = (connection: ProviderConnectionRecord): ModelDescriptor[] => structuredClone(currentInventoryModels(connection));
/** Rejoin untouched rows without changing the binder's visible order. */
function retainUnenrichedRows(current: readonly ModelDescriptor[], enriched: readonly ModelDescriptor[], connection: ProviderConnectionRecord): ModelDescriptor[] {
  const positions = new Map(enriched.map((model, index) => [model.id, index])), slots = new Map<number, ModelDescriptor[]>();
  let anchor = 0;
  for (const model of current) {
    if (catalogModelNeedsEnrichment(model, connectionModelScopeIdentity(connection, model.id))) {
      const index = positions.get(model.id); if (index !== undefined) anchor = Math.max(anchor, index + 1);
    } else slots.set(anchor, [...slots.get(anchor) ?? [], model]);
  }
  return Array.from({ length: enriched.length + 1 }, (_, index) => [...slots.get(index) ?? [], ...(index < enriched.length ? [enriched[index]!] : [])]).flat();
}
const identityFingerprint = (connection: ProviderConnectionRecord, owner: SupplierRecord) => createHash("sha256")
  .update(JSON.stringify([catalogSupplierIdentity(owner), catalogConnectionIdentity(connection)])).digest("hex");
const sourceFingerprint = (connection: ProviderConnectionRecord, supplier?: SupplierRecord) => createHash("sha256")
  .update(JSON.stringify([catalogConnectionScopes(connection, supplier), supplier?.siteUrl, supplier?.apiUrl])).digest("hex");
const manualScanMarker = (connection: ProviderConnectionRecord) => createHash("sha256")
  .update(JSON.stringify([connection.config.modelScanRequestId, connection.config.catalogCheckManualRequired === false])).digest("hex");
const guardValue = (connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined, owner: SupplierRecord) => ({
  fingerprint: identityFingerprint(connection, owner), sourceFingerprint: sourceFingerprint(connection, supplier),
  manualScanMarker: manualScanMarker(connection),
  scanCheckedAt: typeof connection.config.modelScanCheckedAt === "string" ? connection.config.modelScanCheckedAt : null,
});
function namespaceSourceCursor(pipeline: CatalogPipelineState, accepted?: { sourceKey: string; dispatchSeq: number }): string {
  return JSON.stringify(Object.entries(pipeline.sources).filter(([key]) => /^[a-f0-9]{64}$/u.test(key)).map(([key, source]) =>
    [key, accepted?.sourceKey === key ? accepted.dispatchSeq : source.lastAcceptedSeq]).filter(([, seq]) => Number(seq) > 0)
    .sort(([a], [b]) => String(a).localeCompare(String(b))));
}
const systemClock: CatalogSchedulerClock = { now: Date.now, setTimeout: (fn, delay) => setTimeout(fn, delay),
  clearTimeout: id => clearTimeout(id as ReturnType<typeof setTimeout>) };

function applicableFact(row: { receipt: Pick<CatalogReadObservation["receipt"], "spec">;
  facts: Pick<CatalogReadObservation["facts"], "contracts" | "contractDiagnostics" | "contractOrigin" | "interfaceDocuments"> }, connection: ProviderConnectionRecord, supplier?: SupplierRecord): boolean {
  const spec = row.receipt.spec, scopes = catalogConnectionScopes(connection, supplier);
  const scope = spec.authScope.kind === "anonymous" ? scopes.anonymous : spec.authScope.kind === "site-account" ? scopes.account : scopes.key;
  if ((row.facts.contracts?.length || row.facts.contractDiagnostics?.length) && spec.authScope.kind !== "connection-key" &&
    row.facts.contractOrigin !== new URL(String(connection.config.baseUrl)).origin) return false;
  const sharedDocument = spec.authScope.kind === "anonymous" && Boolean(row.facts.interfaceDocuments?.some(document =>
    document.apiOrigin === new URL(String(connection.config.baseUrl)).origin));
  return spec.applyScope.supplierSourceId === scopes.apply.supplierSourceId &&
    (spec.applyScope.groupIdentity === scopes.apply.groupIdentity || sharedDocument) && isDeepStrictEqual(spec.authScope, scope) &&
    (spec.authScope.kind !== "connection-key" || spec.authScope.principalRef === connection.id);
}
function projectionFingerprint(rows: readonly CatalogReadObservation[], epoch: string, connection: ProviderConnectionRecord, supplier?: SupplierRecord): string {
  const identity = catalogConnectionScopes(connection, supplier).apply.groupIdentity ?? "name:";
  return createHash("sha256").update(JSON.stringify([epoch, rows.filter(row => row.receipt.context.identityEpoch === epoch &&
    (applicableFact(row, connection, supplier) || applicablePriceObservation(row, connection, supplier, identity)))
    .map(row => [row.receipt.spec.sourceKey, row.receipt.context.dispatchSeq]).sort(([a], [b]) => String(a).localeCompare(String(b)))])).digest("hex");
}
function savedOfferPriceRevision(connection: ProviderConnectionRecord, supplier?: SupplierRecord): string | undefined {
  const identity = `name:${connection.config.accountKeyGroup ?? connection.config.modelGroup ?? ""}`;
  const offer = connection.config.accountKeyGroupId === undefined && cangyuanMidjourneyOffer(connection, supplier, identity);
  return offer ? createHash("sha256").update(JSON.stringify(offer.pricing)).digest("hex") : undefined;
}

export interface CatalogPipelineDependencies {
  environment: Record<string, string | undefined>;
  repository: Repository;
  /** Explicit read transports only; no production/global fetch fallback. */
  readers(connection: ProviderConnectionRecord, supplier?: SupplierRecord): Promise<{ apiKey: string; fetchFor(scope: CatalogReadTask["spec"]): typeof fetch | undefined;
    /** Authentication itself must use this scheduled transport, never an implicit fetch. */
    wrapTransport?(scope: CatalogReadTask["spec"], scheduled: typeof fetch): typeof fetch }>;
  clock?: CatalogSchedulerClock;
  random?: () => number;
  sessionStartedAt?: number;
  canContinue?(): boolean;
  trackWrite?<T>(work: () => Promise<T>): Promise<T>;
}
export interface CatalogPipelineRunOptions {
  observationCycleId: string;
  revision: string;
  mode?: CatalogScheduledMode;
  budget?: number;
  manualConfirmation?: { sourceKey: string; candidateVersion: string };
}
export interface CatalogPipelineRunResult { enabled: boolean; published: number; pending: number; superseded: number; nextWakeAt?: number }

/** Repository-owned production pipeline; all reads remain explicit and scheduled. */
export function createCatalogPipelineService(deps: CatalogPipelineDependencies) {
  const repository = deps.repository, clock = deps.clock ?? systemClock, coordinator = createCatalogTransportCoordinator();
  const sessionStartedAt = deps.sessionStartedAt ?? clock.now();
  let closed = false;
  const active = new Map<string, Promise<CatalogPipelineRunResult>>();
  const controllers = new Set<AbortController>();
  let restoredHosts: Promise<void> | undefined;
  const enabled = () => !closed && catalogReadPipelineEnabled(deps.environment) && deps.canContinue?.() !== false;
  const write = async <T>(work: () => Promise<T>): Promise<T> => {
    const start = () => {
      if (!enabled()) throw new SupplierConflictError("目录读取已停止，不能开始新的写入");
      return work();
    };
    // Reads may resume after close/drain while no write lease is held. Check
    // before acquiring a lease and again if its owner defers the callback.
    // A write already started keeps that lease through its real completion.
    if (!enabled()) throw new SupplierConflictError("目录读取已停止，不能开始新的写入");
    return deps.trackWrite ? deps.trackWrite(start) : start();
  };
  const publisher = createCatalogPublisher(repository, () => enabled());
  async function loadState(owner: SupplierRecord, entryKeys?: readonly string[], entryPrefixes?: readonly string[]): Promise<CatalogPipelineState | undefined> {
    return repository.getCatalogPipelineState(owner.id, entryKeys, entryPrefixes);
  }
  const targetEntries = (connectionId: string) => [CATALOG_SCHEDULER_ENTRY, inventoryKey(connectionId), guardKey(connectionId),
    projectionKey(connectionId), contractKey(connectionId), contractEpochKey(connectionId), pricesKey(connectionId),
    `diagnostics:${connectionId}`, `changes:${connectionId}`, catalogManualRefreshFenceKey(connectionId), catalogLegacyConnectionEntryKey(connectionId)];
  const loadTargetState = (owner: SupplierRecord, connectionId: string) => loadState(owner, targetEntries(connectionId),
    ["fact:", "task:", "offers:", "offer-prices:"]);
  function restoreHosts(): Promise<void> {
    return restoredHosts ??= (async () => {
      const suppliers = await repository.listSuppliers();
      for (const connection of await repository.listConnections()) if (typeof connection.config.supplierId !== "string" && connection.config.supplierArchived !== true) {
        try { suppliers.push(catalogLegacyObservationOwner(connection)); } catch { /* Invalid legacy sources never dispatch. */ }
      }
      for (const owner of suppliers) {
        const saved = await loadState(owner, [CATALOG_SCHEDULER_ENTRY]);
        const scheduler = saved?.entries[CATALOG_SCHEDULER_ENTRY] as unknown as CatalogSchedulerState | undefined;
        if (scheduler) coordinator.absorb(scheduler.hosts);
      }
    })();
  }
  async function currentOwner(connectionId: string) {
    const connection = await repository.getConnection(connectionId);
    if (!connection || connection.config.supplierArchived === true) throw new SupplierConflictError("连接已经移除");
    const supplierId = connection.config.supplierId;
    const supplier = typeof supplierId === "string" ? await repository.getSupplier(supplierId) ?? undefined : undefined;
    if (typeof supplierId === "string" && (!supplier || supplier.state?.visibility === "deleted") || supplier?.state && supplier.state.sourceId !== connection.config.supplierSourceId)
      throw new SupplierConflictError("连接来源已经变化");
    return { connection, supplier, owner: supplier ?? catalogLegacyObservationOwner(connection) };
  }
  async function run(connectionId: string, options: CatalogPipelineRunOptions): Promise<CatalogPipelineRunResult> {
    const result: CatalogPipelineRunResult = { enabled: enabled(), published: 0, pending: 0, superseded: 0 };
    if (!result.enabled) return result;
    let snapshot = await currentOwner(connectionId);
    const mode = catalogMode(await repository.getApplicationSetting(CATALOG_MODE_SETTING));
    if (mode === "off" && options.mode !== "manual" && !options.manualConfirmation) return result;
    // Manual is an explicit call. It bypasses frequency policy, never host limits.
    const scheduledMode = options.mode ?? (mode === "off" ? "daily" : mode);
    const plan = catalogSourcePlan(snapshot.connection, snapshot.supplier);
    const requiredKeys = new Set(plan.filter(spec => spec.requiredForMembership).map(spec => spec.sourceKey));
    const retiredKeySource = (spec: CatalogReadTask["spec"]) => spec.role === "key-membership" &&
      spec.authScope.principalRef === connectionId && !requiredKeys.has(spec.sourceKey);
    const upcoming = (queue: CatalogSchedulerState) => {
      if (scheduledMode !== "daily" && scheduledMode !== "live") return [];
      const now = clock.now();
      return plan.flatMap(spec => {
        const source = queue.sources[spec.sourceKey];
        const due = catalogSourceDue(source, spec, scheduledMode);
        return source && !source.paused && due > now ? [due] : [];
      });
    };
    let state = await loadState(snapshot.owner, [CATALOG_SCHEDULER_ENTRY, guardKey(connectionId), projectionKey(connectionId), catalogLegacyConnectionEntryKey(connectionId)]);
    const initialGuard = state?.entries[guardKey(connectionId)];
    const existingQueue = state?.entries[CATALOG_SCHEDULER_ENTRY] as unknown as CatalogSchedulerState | undefined;
    if (state && existingQueue && !options.manualConfirmation && options.mode !== "manual" &&
      initialGuard?.fingerprint === identityFingerprint(snapshot.connection, snapshot.owner)) {
      const planKeys = new Set(plan.map(spec => spec.sourceKey)), jobs = Object.values(existingQueue.jobs);
      const pending = jobs.filter(job => ["queued", "deferred", "running"].includes(job.status) && job.identityEpoch === state!.identityEpoch &&
        (job.spec.applyScope.connectionIds.includes(connectionId) || planKeys.has(job.sourceKey)));
      const ready = pending.some(job => job.status === "running" ? (job.lease?.expiresAt ?? 0) <= clock.now() :
        Math.max(job.nextAttemptEligibleAt, existingQueue.hosts[new URL(job.spec.sourceUrl).host]?.cooldownUntil ?? 0,
          existingQueue.hosts[new URL(job.spec.sourceUrl).host]?.nextStartAt ?? 0) <= clock.now());
      const eligible = plan.some(spec => {
        const source = existingQueue.sources[spec.sourceKey];
        return !source || !source.paused && catalogSourceDue(source, spec, scheduledMode) <= clock.now() &&
          (scheduledMode !== "upgrade" || source.lastAttemptRevision !== options.revision) && !pending.some(job => job.sourceKey === spec.sourceKey);
      });
      const cursor = namespaceSourceCursor(state);
      const unchangedProjection = state.entries[projectionKey(connectionId)]?.sourceCursor === cursor || cursor === "[]" && !state.entries[projectionKey(connectionId)];
      if (!ready && !eligible && unchangedProjection &&
          state.entries[projectionKey(connectionId)]?.offerPriceRevision === savedOfferPriceRevision(snapshot.connection, snapshot.supplier)) {
        result.pending = pending.filter(job => job.status !== "running").length;
        const times = pending.map(job => job.status === "running" ? job.lease?.expiresAt ?? clock.now() + 1500 :
          Math.max(job.nextAttemptEligibleAt, existingQueue.hosts[new URL(job.spec.sourceUrl).host]?.cooldownUntil ?? 0,
            existingQueue.hosts[new URL(job.spec.sourceUrl).host]?.nextStartAt ?? 0));
        times.push(...upcoming(existingQueue));
        if (times.length) result.nextWakeAt = Math.min(...times); return result;
      }
    }
    state = await loadTargetState(snapshot.owner, connectionId);
    const migration = state?.entries[catalogLegacyConnectionEntryKey(connectionId)] ? { initialEntries: {} } :
      await readCatalogObservationStore(repository, snapshot.owner, state ? [snapshot.connection] : await repository.listConnections(), clock.now());
    const identity = () => catalogObservationIdentity(snapshot.owner, [snapshot.connection]);
    const fingerprint = identityFingerprint(snapshot.connection, snapshot.owner);
    const previousGuard = state?.entries[guardKey(connectionId)];
    const oldGuard = previousGuard?.fingerprint;
    const sameSource = previousGuard?.sourceFingerprint === sourceFingerprint(snapshot.connection, snapshot.supplier);
    const manuallyRefreshed = typeof snapshot.connection.config.modelScanCheckedAt === "string" &&
      Number.isFinite(Date.parse(snapshot.connection.config.modelScanCheckedAt)) &&
      (snapshot.connection.config.modelScanCheckedAt !== previousGuard?.scanCheckedAt ||
        previousGuard?.manualScanMarker !== undefined && previousGuard.manualScanMarker !== manualScanMarker(snapshot.connection)) &&
      snapshot.connection.config.modelScanComplete === true &&
      ["live", "empty"].includes(String(snapshot.connection.config.modelScanStatus)) && snapshot.connection.config.catalogCheckManualRequired === false;
    if (options.manualConfirmation && (!state || oldGuard !== fingerprint)) return { ...result, superseded: 1 };
    if (state && oldGuard !== undefined && oldGuard !== fingerprint && options.mode !== "manual" && !manuallyRefreshed && !sameSource)
      return { ...result, superseded: 1 };
    // Invalidate old reservations on external config/manual refresh changes. The
    // namespace survives; no accepted baseline is fabricated from legacy data.
    if (state && oldGuard !== undefined && oldGuard !== fingerprint && !sameSource) {
      await write(() => repository.reserveCatalogObservation({ identity: identity(), sourceKey: `invalidate:${connectionId}`,
        observationCycleId: options.observationCycleId, expectedMode: mode, manual: options.mode === "manual", invalidatePrevious: true }));
      state = await loadTargetState(snapshot.owner, connectionId);
    }
    if (!state || oldGuard !== fingerprint) for (let retry = 0; retry < 4; retry++) {
      const saved = state;
      try {
        state = await write(() => repository.updateCatalogPipelineState({ identity: identity(), expectedMode: mode,
          expectedIdentityEpoch: saved?.identityEpoch, initialEntries: migration.initialEntries,
          state: [{ key: guardKey(connectionId), expected: saved?.entries[guardKey(connectionId)],
            value: guardValue(snapshot.connection, snapshot.supplier, snapshot.owner) },
            ...(saved && previousGuard && manuallyRefreshed && sameSource
              ? catalogManualRefreshPatches(saved, snapshot.connection, plan, options.revision, clock.now()) : [])] })); break;
      } catch (error) { if (!(error instanceof SupplierConflictError) || retry === 3) throw error; state = await loadState(snapshot.owner); }
    }
    if (!state) throw new SupplierConflictError("目录状态未初始化");
    const epoch = state.identityEpoch;
    const store: CatalogSchedulerPersistence = createCatalogSchedulerStore({
      load: async () => (await loadState(snapshot.owner, [CATALOG_SCHEDULER_ENTRY]))?.entries[CATALOG_SCHEDULER_ENTRY] as unknown as CatalogSchedulerState | undefined,
      compareAndSwap: async (expected, next) => {
        try {
          const fresh = await currentOwner(connectionId);
          if (catalogConnectionIdentity(fresh.connection) !== catalogConnectionIdentity(snapshot.connection)) return false;
          await repository.updateCatalogPipelineState({ identity: identity(), expectedMode: mode, expectedIdentityEpoch: epoch,
            resultEntryKeys: [], state: [{ key: CATALOG_SCHEDULER_ENTRY, expected: expected && json(expected), value: json(next) }] }); return true;
        } catch (error) { if (error instanceof SupplierConflictError) return false; throw error; }
      }, trackWrite: write,
    });
    // Restore all durable host cooldowns before starting any request, including
    // cooldowns recorded by another supplier in the previous backend session.
    await restoreHosts();
    const previousQueue = await store.read();
    const requiredJobs = Object.values(previousQueue.jobs).filter(job => requiredKeys.has(job.sourceKey) && job.identityEpoch === epoch)
      .sort((a, b) => b.order - a.order);
    const pendingCycle = requiredJobs.find(job => ["queued", "deferred", "running"].includes(job.status))?.observationCycleId;
    const allDue = plan.filter(spec => spec.requiredForMembership).every(spec =>
      catalogSourceDue(previousQueue.sources[spec.sourceKey], spec, scheduledMode) <= clock.now());
    // A deferred required source retains its cohort over midnight. Completed
    // siblings cannot overwrite the cohort's receipts with a newer daily run.
    const cycleId = scheduledMode === "manual" ? options.observationCycleId : pendingCycle ??
      (!allDue && requiredJobs.length ? requiredJobs[0]!.observationCycleId : options.observationCycleId);
    if (options.manualConfirmation) {
      const latest = await loadTargetState(snapshot.owner, connectionId), confirmation = options.manualConfirmation;
      const inventory = latest?.entries[inventoryKey(connectionId)] as unknown as CatalogInventoryState | undefined;
      const source = inventory?.sources[confirmation.sourceKey];
      const candidate = source?.candidate;
      const receipt = latest?.entries[factKey(confirmation.sourceKey)] as unknown as CatalogReadObservation | undefined;
      if (!requiredKeys.has(confirmation.sourceKey) || !latest || !source || !candidate || inventory?.identityEpoch !== epoch || candidate.version !== confirmation.candidateVersion ||
        source.lastOutcome !== "candidate" || !receipt || receipt.receipt.context.identityEpoch !== epoch) return { ...result, superseded: 1 };
      const laterUnsettled = (latest.sources[confirmation.sourceKey]?.lastDispatchedSeq ?? 0) > source.lastDispatchSeq &&
        Object.values(previousQueue.jobs).some(job => job.sourceKey === confirmation.sourceKey && job.attemptConsumedAt !== undefined &&
          ["running", "unknown"].includes(job.status));
      if (laterUnsettled) return { ...result, superseded: 1 };
      const token = await write(() => repository.reserveCatalogObservation({ identity: identity(), sourceKey: `confirmation:${connectionId}`,
        observationCycleId: candidate.observationCycleId, expectedMode: mode, manual: true }));
      await write(() => publisher.publish(preparePublication(latest, snapshot.connection, token, receipt, previousQueue, "", clock.now(), "manual",
        [...requiredKeys], confirmation, { discovered: [], supplier: snapshot.supplier, sessionStartedAt, revision: options.revision })));
      return { ...result, published: 1, pending: Object.values(previousQueue.jobs).filter(job => ["queued", "deferred"].includes(job.status)).length };
    }
    const staticTasks = plan.map(spec => ({ spec, ...(spec.entryId.startsWith("supplement:") ? { supplement: {
      entryId: spec.entryId.slice(11), sourceUrl: spec.sourceUrl, role: spec.role as "price" | "schema" | "catalog-offer",
      authKind: spec.authScope.kind as "anonymous" | "site-account" } } : {}) } as CatalogReadTask));
    const persistedTasks = Object.entries(state.entries).filter(([key]) => key.startsWith("task:")).map(([, value]) => value as unknown as CatalogReadTask)
      .filter(task => !retiredKeySource(task.spec) && task.spec.applyScope.connectionIds.includes(connectionId) && applicableFact({ receipt: { spec: task.spec }, facts: {} },
        snapshot.connection, snapshot.supplier));
    const tasks = [...new Map([...persistedTasks, ...staticTasks]
      .map(task => [task.spec.sourceKey, task])).values()];
    const enqueue = async (next: readonly CatalogReadTask[]) => {
      for (let retry = 0; retry < 4; retry++) {
        const saved = await loadState(snapshot.owner, [CATALOG_SCHEDULER_ENTRY, inventoryKey(connectionId), catalogLegacyConnectionEntryKey(connectionId),
          ...next.map(task => taskKey(task.spec.sourceKey))], ["interrupted:"]);
        if (!saved || saved.identityEpoch !== epoch) throw new SupplierConflictError("目录代次已改变");
        const scheduler = saved.entries[CATALOG_SCHEDULER_ENTRY] as unknown as CatalogSchedulerState | undefined;
        const legacy = saved.entries[catalogLegacyConnectionEntryKey(connectionId)];
        const due = legacy?.nextEligibleAt ? Date.parse(String(legacy.nextEligibleAt)) : 0;
        const legacyValues = legacy?.legacy as JsonObject | undefined;
        const paused = legacyValues?.catalogCheckPaused === true;
        const attemptedAt = Date.parse(String(legacyValues?.catalogCheckAttemptedAt ?? legacyValues?.catalogUpgradeAttemptedAt ?? ""));
        const manualAt = manuallyRefreshed ? Date.parse(String(snapshot.connection.config.modelScanCheckedAt)) : NaN;
        const initialEligibility = { nextEligibleAt: Number.isFinite(manualAt) ? Math.max(Number.isFinite(due) ? due : 0, manualAt + 24 * 60 * 60_000)
          : Number.isFinite(due) ? due : 0, paused: manuallyRefreshed ? false : paused,
          // The legacy counter belongs to a whole connection scan, not this
          // newly identified source. Keep it in history, never distribute it.
          failureStreak: 0,
          ...(Number.isFinite(manualAt) ? { lastAttemptAt: manualAt } : Number.isFinite(attemptedAt) ? { lastAttemptAt: attemptedAt } : {}),
          ...(legacy?.modeAtMigration === "upgrade" && legacy.nextEligibleAt === null && !paused ? { lastAttemptRevision: options.revision }
            : typeof (legacyValues?.catalogCheckAttemptRevision ?? legacyValues?.catalogUpgradeAttemptRevision ?? legacyValues?.catalogUpgradeRevision) === "string"
              ? { lastAttemptRevision: String(legacyValues?.catalogCheckAttemptRevision ?? legacyValues?.catalogUpgradeAttemptRevision ?? legacyValues?.catalogUpgradeRevision) } : {}) };
        // An endpoint may have changed between versions while an unstarted
        // job was waiting for a host budget. Never replay its obsolete URL.
        const recovered = recoverCatalogReadJobs(scheduler ?? emptyCatalogSchedulerState(), clock.now());
        for (const job of Object.values(recovered.jobs)) {
          if (retiredKeySource(job.spec) && ["queued", "deferred"].includes(job.status)) {
            job.status = "superseded";
            job.reason = "cancelled"; job.completedAt = clock.now();
          }
        }
        const queued = enqueueCatalogReadJobs(recovered, next.map(task => task.spec), {
          now: clock.now(), mode: scheduledMode, identityEpoch: epoch, observationCycleId: cycleId, revision: options.revision,
          sessionStartedAt, initialEligibility: Object.fromEntries(next.map(task => [task.spec.sourceKey, initialEligibility])) });
        // A shared read keeps its immutable first discovery/auth identity. Its
        // facts are projected to further targets locally, never fetched twice.
        const patches = next.filter(task => !saved.entries[taskKey(task.spec.sourceKey)]).map(task =>
          ({ key: taskKey(task.spec.sourceKey), expected: saved.entries[taskKey(task.spec.sourceKey)], value: json(task) }));
        const priorInventory = saved.entries[inventoryKey(connectionId)] as unknown as CatalogInventoryState | undefined;
        if (priorInventory) {
          const interrupted = structuredClone(priorInventory);
          const unknown = new Map(Object.values(queued.state.jobs).filter(job => job.status === "unknown" && job.spec.applyScope.connectionIds.includes(connectionId))
            .sort((a, b) => a.order - b.order).map(job => [job.sourceKey, job]));
          for (const job of unknown.values()) if (Number(saved.entries[`interrupted:${job.sourceKey}`]?.order ?? -1) < job.order) {
            const source = interrupted.sources[job.sourceKey];
            if (source?.candidate && Date.parse(source.candidate.lastCountedAt ?? source.candidate.checkedAt) <= (job.attemptConsumedAt ?? job.queuedAt)) {
              delete source.candidate; source.lastOutcome = "incomplete";
            }
            patches.push({ key: `interrupted:${job.sourceKey}`, expected: saved.entries[`interrupted:${job.sourceKey}`], value: { order: job.order, cycleId: job.observationCycleId } });
          }
          if (!isDeepStrictEqual(priorInventory, interrupted)) patches.push({ key: inventoryKey(connectionId), expected: json(priorInventory), value: json(interrupted) });
        }
        if (!patches.length && isDeepStrictEqual(scheduler ?? emptyCatalogSchedulerState(), queued.state)) return;
        try {
          await write(() => repository.updateCatalogPipelineState({ identity: identity(), expectedMode: mode, expectedIdentityEpoch: epoch, resultEntryKeys: [],
            state: [...patches, { key: CATALOG_SCHEDULER_ENTRY, expected: scheduler && json(scheduler), value: json(queued.state) }] })); return;
        } catch (error) { if (!(error instanceof SupplierConflictError) || retry === 3) throw error; }
      }
    };
    await enqueue(tasks);
    const readers = await deps.readers(snapshot.connection, snapshot.supplier);
    const abort = new AbortController(); controllers.add(abort);
    let currentTransport: typeof fetch | undefined;
    const dispatcher = createCatalogHttpDispatcher({ store, coordinator, clock, random: deps.random,
      fetch: (input, init) => { if (!currentTransport) throw new Error("目录读取凭据不可用"); return currentTransport(input, init); },
      guards: () => ({ mode, draining: !enabled(), identityEpoch: () => epoch }) });
    try {
      let spent = 0;
      while (enabled() && spent < (options.budget ?? 32)) {
        if (mode !== catalogMode(await repository.getApplicationSetting(CATALOG_MODE_SETTING))) break;
        const scheduler = await store.read();
        const job = Object.values(scheduler.jobs).filter(job => job.spec.applyScope.connectionIds.includes(connectionId) &&
          ["queued", "deferred"].includes(job.status) && job.identityEpoch === epoch && job.nextAttemptEligibleAt <= clock.now() &&
          Math.max(scheduler.hosts[new URL(job.spec.sourceUrl).host]?.cooldownUntil ?? 0, scheduler.hosts[new URL(job.spec.sourceUrl).host]?.nextStartAt ?? 0,
            coordinator.nextEligibleAt(new URL(job.spec.sourceUrl).host)) <= clock.now())
          .sort((a, b) => Number(b.spec.role === "key-membership") - Number(a.spec.role === "key-membership") || a.order - b.order)[0];
        if (!job) break;
        const saved = await loadState(snapshot.owner, [taskKey(job.sourceKey), inventoryKey(connectionId)]);
        if (!saved || saved.identityEpoch !== epoch) break;
        const task = saved.entries[taskKey(job.sourceKey)] as unknown as CatalogReadTask | undefined;
        if (!task) throw new Error("目录任务缺少持久化读取输入");
        currentTransport = readers.fetchFor(job.spec);
        if (!currentTransport) {
          await store.mutate(state => { const pending = state.jobs[job.id]!; pending.status = "deferred";
            pending.nextAttemptEligibleAt = clock.now() + 24 * 60 * 60_000; pending.reason = "authentication"; return { state, result: undefined }; });
          continue; // Unread, never an empty list or a consumed HTTP attempt.
        }
        const fresh = await currentOwner(connectionId);
        if (catalogConnectionIdentity(fresh.connection) !== catalogConnectionIdentity(snapshot.connection)) { result.superseded++; break; }
        const reservation = await write(() => repository.reserveCatalogObservation({ identity: identity(), sourceKey: job.sourceKey,
          observationCycleId: job.observationCycleId, expectedMode: mode, manual: scheduledMode === "manual" }));
        const inventory = hydrateCatalogTk1688Inventory(saved.entries[inventoryKey(connectionId)] as unknown as CatalogInventoryState | undefined);
        const collected = await collectCatalogReadTask(task, snapshot.connection, snapshot.supplier, inventory?.visibleModels ?? modelsOf(snapshot.connection), {
          enabled: true, apiKey: readers.apiKey, fetchFor: spec => readers.wrapTransport?.(spec, dispatcher.fetchFor(job.id, abort.signal)) ??
            dispatcher.fetchFor(job.id, abort.signal), now: () => new Date(clock.now()).toISOString(),
          signal: abort.signal, context: { runId: randomUUID(), observationCycleId: job.observationCycleId, identityEpoch: epoch, dispatchSeq: reservation.dispatchSeq } });
        spent++;
        const returnedJob = (await store.read()).jobs[job.id];
        if (collected.skipped === "hidden-model" && returnedJob && returnedJob.attemptConsumedAt === undefined) {
          // Local scope cancellation is neither a provider success nor a new
          // source fact. Leave old receipts/source counters intact. A future
          // cycle can discover the same task after a media signal appears.
          await store.mutate(queue => {
            const pending = queue.jobs[job.id];
            if (pending && pending.attemptConsumedAt === undefined && ["queued", "deferred"].includes(pending.status)) {
              pending.status = "superseded"; pending.reason = "cancelled"; pending.completedAt = clock.now(); delete pending.lease;
            }
            return { state: queue, result: undefined };
          });
          result.superseded++;
          continue;
        }
        if (returnedJob && returnedJob.attemptConsumedAt === undefined) {
          // Credential decoding, safety rejection or a durable host cooldown
          // may stop before the first HTTP. Do not label an undispatched read
          // as a failed/accepted observation or spin on it every wake.
          if (returnedJob.status === "queued") await store.mutate(queue => {
            const pending = queue.jobs[job.id];
            if (pending && pending.attemptConsumedAt === undefined && pending.status === "queued") {
              pending.status = "deferred"; pending.reason = collected.observation.receipt.reason === "budget" ? "budget" : "authentication";
              pending.nextAttemptEligibleAt = clock.now() + (pending.reason === "budget" ? 60_000 : 86_400_000);
            }
            return { state: queue, result: undefined };
          });
          continue;
        }
        // CAS rebase uses the same immutable facts, never a second upstream request.
        let committed = false;
        for (let rebase = 0; rebase < 4 && !committed; rebase++) {
          const latest = await loadTargetState(snapshot.owner, connectionId); if (!latest || latest.identityEpoch !== epoch) break;
          const live = await store.read(), liveJob = live.jobs[job.id];
          if (!liveJob || liveJob.status !== "running" || liveJob.lease?.owner !== dispatcher.owner || liveJob.lease.expiresAt <= clock.now()) break;
          const ownerNow = await currentOwner(connectionId);
          if (catalogConnectionIdentity(ownerNow.connection) !== catalogConnectionIdentity(snapshot.connection)) break;
          const commit = preparePublication(latest, ownerNow.connection, reservation, collected.observation, live, dispatcher.owner,
            clock.now(), scheduledMode, plan.filter(spec => spec.requiredForMembership).map(spec => spec.sourceKey), options.manualConfirmation,
            { jobId: job.id, discovered: collected.discovered, supplier: ownerNow.supplier, sessionStartedAt, revision: options.revision });
          try { await write(() => publisher.publish(commit)); committed = true; result.published++; snapshot = ownerNow;
            snapshot.connection = (await repository.getConnection(connectionId))!;
          } catch (error) {
            if (!(error instanceof SupplierConflictError)) throw error;
            // Only unrelated state entries may be rebased. A newer owned value
            // is not overwritten; token/identity/lease are checked on each pass.
            const current = await repository.getConnection(connectionId);
            if (!current || !isDeepStrictEqual(current.config.modelCatalogModels, ownerNow.connection.config.modelCatalogModels) ||
              !isDeepStrictEqual(current.config.modelScopeCurrentModels, ownerNow.connection.config.modelScopeCurrentModels) ||
              catalogConnectionIdentity(current) !== catalogConnectionIdentity(ownerNow.connection)) break;
          }
        }
        if (!committed) { result.superseded++; break; }
      }
      // A shared public/document read may already have completed for a sibling.
      // Apply saved facts to this target with a fresh local CAS token, without
      // pretending that a cache read is a new HTTP observation or daily cycle.
      const latest = await loadTargetState(snapshot.owner, connectionId);
      const cached = latest && Object.entries(latest.entries).filter(([key]) => key.startsWith("fact:")).map(([, row]) => row as unknown as CatalogReadObservation)
        .filter(row => requiredKeys.has(row.receipt.spec.sourceKey) && row.receipt.spec.authScope.principalRef === connectionId && row.receipt.context.identityEpoch === epoch)
        .sort((a, b) => b.receipt.context.dispatchSeq - a.receipt.context.dispatchSeq)[0];
      const latestFacts = latest ? Object.entries(latest.entries).filter(([key]) => key.startsWith("fact:")).map(([, row]) => row as unknown as CatalogReadObservation) : [];
      if (latest && cached && enabled() && (options.manualConfirmation ||
        latest.entries[projectionKey(connectionId)]?.offerPriceRevision !== savedOfferPriceRevision(snapshot.connection, snapshot.supplier) ||
        latest.entries[projectionKey(connectionId)]?.fingerprint !==
        projectionFingerprint(latestFacts, epoch, snapshot.connection, snapshot.supplier))) {
        const token = await write(() => repository.reserveCatalogObservation({ identity: identity(), sourceKey: `projection:${connectionId}`,
          observationCycleId: cached.receipt.context.observationCycleId, expectedMode: mode, manual: scheduledMode === "manual" }));
        const local = preparePublication(latest, snapshot.connection, token, cached, await store.read(), dispatcher.owner, clock.now(), scheduledMode,
          plan.filter(spec => spec.requiredForMembership).map(spec => spec.sourceKey), options.manualConfirmation,
          { discovered: [], supplier: snapshot.supplier, sessionStartedAt, revision: options.revision });
        await write(() => publisher.publish(local));
      }
    } finally {
      controllers.delete(abort);
      try { await dispatcher.close("cancelled"); }
      catch (error) {
        const latestMode = catalogMode(await repository.getApplicationSetting(CATALOG_MODE_SETTING));
        const latestState = await loadState(snapshot.owner, []);
        let changedIdentity = false;
        try { const fresh = await currentOwner(connectionId); changedIdentity = catalogConnectionIdentity(fresh.connection) !== catalogConnectionIdentity(snapshot.connection)
          || catalogSupplierIdentity(fresh.owner) !== catalogSupplierIdentity(snapshot.owner); }
        catch (identityError) { if (!(identityError instanceof SupplierConflictError)) throw identityError; changedIdentity = true; }
        if (!changedIdentity && latestState?.identityEpoch === epoch && latestMode === mode && enabled()) throw error;
        // The old owner must not bypass a new identity/mode just to tidy a job.
        // Its consumed attempt stays durable and recovery treats it as unknown.
        result.superseded++;
      }
    }
    const terminal = await store.read();
    const pending = Object.values(terminal.jobs).filter(job => ["queued", "deferred"].includes(job.status)); result.pending = pending.length;
    // A deferred account login can be due tomorrow while the Key list is due
    // in minutes. Never let the longest-lived pending job mask an earlier read.
    const wakeTimes = pending.map(job => Math.max(job.nextAttemptEligibleAt,
      terminal.hosts[new URL(job.spec.sourceUrl).host]?.cooldownUntil ?? 0, terminal.hosts[new URL(job.spec.sourceUrl).host]?.nextStartAt ?? 0,
      coordinator.nextEligibleAt(new URL(job.spec.sourceUrl).host)));
    wakeTimes.push(...upcoming(terminal));
    if (wakeTimes.length) result.nextWakeAt = Math.min(...wakeTimes);
    return result;
  }
  return {
    run(connectionId: string, options: CatalogPipelineRunOptions): Promise<CatalogPipelineRunResult> {
      const existing = active.get(connectionId);
      if (existing && (options.manualConfirmation || options.mode === "manual"))
        return Promise.resolve({ enabled: enabled(), published: 0, pending: 0, superseded: 1 });
      if (existing) return existing;
      // Only duplicate calls for this exact target share work. Supplier mutexes
      // belong to the short publisher transaction, never network or cooldown.
      const work = run(connectionId, options); active.set(connectionId, work);
      void work.finally(() => { if (active.get(connectionId) === work) active.delete(connectionId); }).catch(() => undefined);
      return work;
    },
    close() { closed = true; for (const controller of controllers) controller.abort(); },
  };
}

function keyReadFailure(row: CatalogReadObservation) {
  const { reason, failureCode, httpStatus } = row.receipt;
  const code = failureCode ?? (reason === "authentication" ? httpStatus === 403 ? "permission_denied" : "invalid_credentials"
    : reason === "balance" ? "insufficient_balance" : httpStatus === 429 ? "rate_limited"
    : reason === "network" ? "network" : reason === "invalid-response" ? "invalid_response"
    : reason === "upstream" || reason === "unsupported" ? "directory_unavailable" : "incomplete_directory");
  return modelInventoryFailureConfig(modelInventoryFailure(new ModelInventoryReadError(code, httpStatus)));
}

function preparePublication(pipeline: CatalogPipelineState, connection: ProviderConnectionRecord, reservation: CatalogObservationReservation,
  observation: CatalogReadObservation, scheduler: CatalogSchedulerState, owner: string, now: number, mode: CatalogScheduledMode,
  requiredSourceKeys: string[], manualConfirmation: CatalogPipelineRunOptions["manualConfirmation"],
  work: { jobId?: string; discovered: CatalogReadTask[]; supplier?: SupplierRecord; sessionStartedAt: number; revision: string }): CatalogObservationCommit {
  const priorInventory = hydrateCatalogTk1688Inventory(pipeline.entries[inventoryKey(connection.id)] as unknown as CatalogInventoryState | undefined);
  const activeSources = new Set(requiredSourceKeys);
  const observations = Object.entries(pipeline.entries).filter(([key]) => key.startsWith("fact:")).map(([, value]) => value as unknown as CatalogReadObservation)
    .filter(row => row.receipt.context.observationCycleId === observation.receipt.context.observationCycleId && row.receipt.spec.sourceKey !== observation.receipt.spec.sourceKey &&
      row.receipt.context.identityEpoch === pipeline.identityEpoch && applicableFact(row, connection, work.supplier));
  observations.push(observation);
  const manualFence = readCatalogManualRefreshFence(pipeline, connection.id);
  // Raw facts stay unchanged in fact:* below. Only this projection can expand
  // a Tk1688 bare Key family through authenticated account + active market.
  const tk1688 = projectCatalogTk1688Membership(connection, work.supplier, observations,
    { identityEpoch: pipeline.identityEpoch, observationCycleId: observation.receipt.context.observationCycleId,
      localProjectionDispatchSeq: reservation.dispatchSeq, ...(manualFence ? { keyFence: manualFence } : {}) });
  // A retained task for an obsolete Key endpoint may finish after a new
  // scan plan is installed. It is a receipt, not another membership source.
  const membershipObservations = tk1688.observations.filter(row => row.receipt.spec.role !== "key-membership" ||
    activeSources.has(row.receipt.spec.sourceKey));
  const reduction = reduceCatalogInventory(priorInventory, { connectionId: connection.id, identityEpoch: pipeline.identityEpoch,
    observationCycleId: observation.receipt.context.observationCycleId, observedAt: new Date(now).toISOString(), mode, requiredSourceKeys, observations: membershipObservations,
    initialModels: modelsOf(connection), manualConfirmation, validatedPartialModelIds: Object.fromEntries(membershipObservations.filter(row => row.facts.validatedMembershipModelIds)
      .map(row => [row.receipt.spec.sourceKey, row.facts.validatedMembershipModelIds!])) });
  reduction.visibleModels = applyCatalogTk1688Descriptors(reduction.visibleModels, tk1688.descriptors);
  const holdManualDisplay = !catalogManualRefreshReady(manualFence, reduction.state, requiredSourceKeys, reduction.manifestComplete);
  if (holdManualDisplay) {
    // Real source baselines/counters still advance independently. Their old
    // cohort cannot replace the successful manual scan's visible descriptors.
    reduction.visibleModels = modelsOf(connection); reduction.state.visibleModels = modelsOf(connection);
  }
  const acceptedModels = [...activeSources].sort().flatMap(key => reduction.state.sources[key]?.acceptedModels ?? []);
  const provenMembers = new Set(acceptedModels.map(model => model.id));
  if (!holdManualDisplay) {
    // The reducer deliberately retains prior visible rows by ID. Historical
    // text rows cannot mask a newly accepted media fact for that exact member.
    // This changes the current projection only; the stored history stays raw.
    const replacements = new Map<string, ModelDescriptor>();
    for (const model of modelScopeCurrentModels(connection, acceptedModels, [...provenMembers]))
      if (!replacements.has(model.id)) replacements.set(model.id, model);
    const previousById = new Map(reduction.visibleModels.map(model => [model.id, model]));
    for (const model of acceptedModels) {
      const old = previousById.get(model.id), identity = connectionModelScopeIdentity(connection, model.id);
      if (old && !catalogModelNeedsEnrichment(old, identity) && catalogModelNeedsEnrichment(model, identity) && !replacements.has(model.id))
        replacements.set(model.id, model);
    }
    reduction.visibleModels = reduction.visibleModels.map(model => replacements.get(model.id) ?? model);
  }
  // The raw Key list can contain native media IDs with no generic name/output
  // signal. Resolve only those hidden candidates through pure exact adapters
  // before deciding whether any per-model price/document work is allowed.
  const hiddenCandidates = reduction.visibleModels.filter(model => !catalogModelNeedsEnrichment(model, connectionModelScopeIdentity(connection, model.id)));
  const nativeEvidence = hiddenCandidates.length ? collectCatalogDedicatedContracts(connection, work.supplier, hiddenCandidates, membershipObservations,
    { identityEpoch: pipeline.identityEpoch, observationCycleId: observation.receipt.context.observationCycleId, membershipModelIds: [...provenMembers] }).nativeModels : [];
  const nativeMedia = new Map(nativeEvidence.filter(model => catalogModelNeedsEnrichment(model, connectionModelScopeIdentity(connection, model.id))).map(model => [model.id, model]));
  const currentRows = reduction.visibleModels.map(model => nativeMedia.get(model.id) ?? model);
  // Newly discovered pure-text rows remain in raw receipts/member IDs only;
  // historical text archives are restored separately when fields are published.
  const currentProductModels = preserveHiddenModelRows(modelsOf(connection), currentRows.filter(model =>
    catalogModelInScope(model, connectionModelScopeIdentity(connection, model.id), { audioVisible: true })),
    id => connectionModelScopeIdentity(connection, id));
  const enrichmentModels = currentProductModels.filter(model => catalogModelNeedsEnrichment(model, connectionModelScopeIdentity(connection, model.id)));
  const enrichmentIds = new Set(enrichmentModels.map(model => model.id));
  let contracts = pipeline.entries[contractKey(connection.id)] as unknown as CatalogContractState | undefined ?? emptyCatalogContractState();
  if (pipeline.entries[contractEpochKey(connection.id)]?.identityEpoch !== pipeline.identityEpoch) {
    contracts = structuredClone(contracts);
    for (const slot of Object.values(contracts.slots)) if (slot.accepted?.owner === "automatic") {
      if (!slot.history.some(item => isDeepStrictEqual(item.identity, slot.accepted!.identity))) slot.history.push(slot.accepted);
      delete slot.accepted; slot.blocked = true; slot.reason = "incomplete";
    }
  }
  const knownFacts = Object.entries(pipeline.entries).filter(([key]) => key.startsWith("fact:")).map(([, value]) => value as unknown as CatalogReadObservation)
    .filter(row => row.receipt.spec.sourceKey !== observation.receipt.spec.sourceKey);
  knownFacts.push(observation);
  const contractModelIdentity = createHash("sha256").update(JSON.stringify(enrichmentModels.map(model => [model.id, model.operations,
    model.inputKinds, model.outputKinds, model.parameters, model.limits]))).digest("hex");
  const priorContractProjection = pipeline.entries[contractEpochKey(connection.id)];
  const contractFingerprints = priorContractProjection?.identityEpoch === pipeline.identityEpoch
    ? { ...(priorContractProjection.fingerprints as Record<string, string> | undefined) } : {};
  const contractFacts = knownFacts.filter(fact => applicableFact(fact, connection, work.supplier) &&
    (fact.facts.interfaceDocuments?.length || fact.facts.contracts?.length || fact.facts.contractDiagnostics?.length)).filter(fact => {
    const key = fact.receipt.spec.sourceKey, fingerprint = `${fact.receipt.context.identityEpoch}:${fact.receipt.context.dispatchSeq}:${contractModelIdentity}`;
    if (contractFingerprints[key] === fingerprint) return false;
    contractFingerprints[key] = fingerprint; return true;
  }).map(fact => {
    if (!fact.facts.interfaceDocuments?.length) return fact;
    const compiled = compileCatalogInterfaceDocuments(fact.facts.interfaceDocuments, enrichmentModels,
      { baseUrl: String(connection.config.baseUrl), groupIdentity: catalogConnectionScopes(connection, work.supplier).apply.groupIdentity ?? "name:" });
    return { ...fact, facts: { ...fact.facts, contracts: compiled.contracts, contractDiagnostics: compiled.contractDiagnostics,
      contractOrigin: new URL(String(connection.config.baseUrl)).origin } };
  });
  for (const fact of contractFacts) if (fact.receipt.context.identityEpoch === pipeline.identityEpoch)
    contracts = applyCatalogContractDiagnostics(contracts, (fact.facts.contractDiagnostics ?? []).filter(row => enrichmentIds.has(row.modelId)), { origin: new URL(String(connection.config.baseUrl)).origin,
      sourceId: fact.receipt.spec.applyScope.supplierSourceId, groupIdentity: catalogConnectionScopes(connection).apply.groupIdentity ?? "name:",
      sourceKey: fact.receipt.spec.sourceKey, checkedAt: fact.receipt.checkedAt });
  const contractObservations: CatalogContractObservation[] = [];
  for (const fact of contractFacts) if (fact.receipt.status === "succeeded" && fact.receipt.context.identityEpoch === pipeline.identityEpoch)
  for (const binding of fact.facts.contracts ?? []) if (enrichmentIds.has(binding.model.id)) for (const operation of binding.model.operations) {
    const scope = catalogConnectionScopes(connection);
    try {
      const contract = catalogContractFromDocumented({ origin: new URL(String(connection.config.baseUrl)).origin,
        sourceId: fact.receipt.spec.applyScope.supplierSourceId, groupIdentity: scope.apply.groupIdentity ?? "name:", modelId: binding.model.id, operation }, "rest", binding);
      contractObservations.push({ ...contract, sourceKey: fact.receipt.spec.sourceKey, owner: "automatic", presence: "present",
        complete: fact.receipt.complete, checkedAt: fact.receipt.checkedAt });
    } catch { /* Invalid or incomplete contracts never borrow an old transport. */ }
  }
  const prices = reduceCatalogPrices(pipeline.entries[pricesKey(connection.id)] as unknown as CatalogPriceState | undefined,
    { connection, supplier: work.supplier, models: enrichmentModels,
      observations: normalizeCatalogDedicatedPriceFacts(connection, work.supplier, knownFacts).filter(fact =>
      fact.receipt.context.identityEpoch === pipeline.identityEpoch), identityEpoch: pipeline.identityEpoch, mode,
      observedAt: new Date(now).toISOString() });
  // Only newly reduced membership facts can move the Key's attempt time or
  // completeness. A later public price/schema read can belong to another cycle.
  const progressed = new Set(reduction.sourceResults.filter(row => row.outcome !== "ignored" && activeSources.has(row.sourceKey))
    .map(row => row.sourceKey));
  const keyFacts = membershipObservations.filter(row => activeSources.has(row.receipt.spec.sourceKey) &&
    row.receipt.spec.authScope.principalRef === connection.id && row.receipt.freshness === "live" &&
    (!manualFence || row.receipt.context.dispatchSeq > manualFence.dispatchedThrough));
  const updated = keyFacts.filter(row => progressed.has(row.receipt.spec.sourceKey));
  const denied = keyFacts.find(row => row.receipt.reason === "authentication");
  const failed = denied ?? keyFacts.find(row => row.receipt.status === "failed" || !row.receipt.complete);
  const previousStatus = connection.config.modelScanStatus ?? "unscanned";
  const modelScanStatus = !updated.length ? previousStatus : denied ? "unauthorized"
    : reduction.manifestComplete ? provenMembers.size ? "live" : "empty"
    : failed && !keyFacts.some(row => row.receipt.status === "succeeded") &&
      !["unauthorized", "empty"].includes(String(previousStatus)) ? "failed" : previousStatus;
  const effectiveFacts = { ...connection, config: { ...connection.config, modelScanStatus,
    scannedModelIds: [...provenMembers],
    modelScopeCurrentModels: modelScopeCurrentModels(connection, currentProductModels, [...provenMembers]) as unknown as typeof connection.config.modelCatalogModels } };
  const effective = { ...effectiveFacts, config: { ...effectiveFacts.config,
    modelCatalogModels: currentInventoryModels(effectiveFacts) as unknown as typeof connection.config.modelCatalogModels } };
  const freshKeyModels = [...observations, ...membershipObservations].filter(row => activeSources.has(row.receipt.spec.sourceKey) &&
    row.receipt.spec.role === "key-membership" && row.receipt.spec.authScope.principalRef === connection.id &&
    row.receipt.status === "succeeded" && row.receipt.complete && row.receipt.freshness === "live" &&
    (!manualFence || row.receipt.context.dispatchSeq > manualFence.dispatchedThrough)).flatMap(row => row.facts.models);
  const freshDerivedMembers = new Set(membershipObservations.filter(row => row.facts.membershipDerivation?.complete)
    .flatMap(row => row.facts.models.map(model => model.id)));
  const reconciled = prices.models.map(model => {
    const current = freshKeyModels.filter(fresh => fresh.id === model.id), rejection = current.find(fresh => fresh.metadata?.canvasRunnable === false);
    if (rejection) return { ...model, metadata: { ...model.metadata, canvasRunnable: false,
      canvasUnavailableReason: rejection.metadata?.canvasUnavailableReason ?? "当前 Key 没有此型号的可用权限" } };
    if (modelScanStatus !== "live" || !current.length || connection.config.manualProtocol === true ||
      ["manual", "paid-test"].includes(String(model.metadata?.source)) || model.metadata?.protocolEvidence === "paid-test") return model;
    const metadata = { ...model.metadata }; delete metadata.canvasRunnable; delete metadata.canvasUnavailableReason;
    if (freshDerivedMembers.has(model.id))
      metadata.catalogMembershipVerified = provenMembers.has(model.id);
    return { ...model, metadata };
  });
  // Native predicates consult scan status and exact current refusals. Reconcile
  // a new successful Key result before selecting an adapter, not afterwards.
  const dedicatedFacts = knownFacts.flatMap(row => {
    const derived = membershipObservations.find(projected => projected.facts.membershipDerivation &&
      projected.receipt.spec.sourceKey === row.receipt.spec.sourceKey &&
      projected.receipt.context.observationCycleId === row.receipt.context.observationCycleId &&
      projected.receipt.context.identityEpoch === row.receipt.context.identityEpoch);
    // Missing account/market evidence does not invalidate exact raw Key rows.
    // Only the complete three-way projection can supply fresh derived aliases.
    return derived ? derived.facts.membershipDerivation?.complete ? [derived] : [derived, row] : [row];
  });
  const dedicated = collectCatalogDedicatedContracts(effective, work.supplier, reconciled, dedicatedFacts,
    { identityEpoch: pipeline.identityEpoch, observationCycleId: observation.receipt.context.observationCycleId, membershipModelIds: [...provenMembers] });
  contracts = reduceCatalogContracts(contracts, [...contractObservations, ...dedicated.contracts]);
  const scope = observation.receipt.spec.applyScope;
  const membership = dedicated.models.map(model => ({ ...model, metadata: { ...model.metadata, catalogMembershipVerified: provenMembers.has(model.id) } }));
  const projected = bindScannedModelProtocols(effective, membership, effective, { catalogContracts: contracts,
    sourceId: scope.supplierSourceId, groupIdentity: catalogConnectionScopes(connection).apply.groupIdentity ?? "name:",
    nativeModels: dedicated.nativeModels, nativeBindings: dedicated.nativeBindings });
  projected.models = retainScopeReviewRows(membership, projected.models, connectionModelScopeIdentity(connection, ""));
  projected.models = applyCatalogMikotoGroupPrice(connection, work.supplier, projected.models, knownFacts,
    { identityEpoch: pipeline.identityEpoch, observationCycleId: observation.receipt.context.observationCycleId, observedAt: new Date(now).toISOString() });
  projected.models = retainUnenrichedRows(currentProductModels, projected.models, connection);
  projected.models = applyCatalogPriceSources(connection, work.supplier, projected.models, knownFacts,
    { identityEpoch: pipeline.identityEpoch, observationCycleId: observation.receipt.context.observationCycleId, observedAt: new Date(now).toISOString() });
  if (!holdManualDisplay) reduction.state.visibleModels = structuredClone(projected.models);
  const complete = observation.receipt.status === "succeeded" && observation.receipt.complete;
  let nextScheduler = work.jobId ? compactCatalogSchedulerState(finishCatalogReadJob(scheduler, work.jobId, owner, now,
    complete ? { status: "completed", resultRef: factKey(reservation.sourceKey) } : { status: "failed",
      reason: observation.receipt.reason === "credentials-unavailable" ? "authentication" : observation.receipt.reason ?? "incomplete", resultRef: factKey(reservation.sourceKey) })) : scheduler;
  const discovered = [...work.discovered, ...(work.jobId && observation.receipt.spec.role === "key-membership" ? discoverCatalogModelTasks(connection, work.supplier,
    reduction.visibleModels, requiredSourceKeys.some(key => scheduler.jobs[work.jobId ?? ""]?.spec.entryId === "miaowu-media" && key === reservation.sourceKey)) : [])];
  if (discovered.length) nextScheduler = enqueueCatalogReadJobs(nextScheduler, discovered.map(task => task.spec), { now, mode,
    identityEpoch: pipeline.identityEpoch, observationCycleId: observation.receipt.context.observationCycleId, revision: work.revision,
    sessionStartedAt: work.sessionStartedAt }).state;
  const checkedAt = updated.map(row => row.receipt.checkedAt).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const scanFields = !checkedAt || holdManualDisplay && !denied ? {} : {
    modelScanStatus, modelScanCheckedAt: checkedAt,
    ...(reduction.manifestComplete && !denied ? {
      modelScanComplete: true, modelScanAttemptStatus: modelScanStatus, modelScanLastSuccessAt: checkedAt,
      modelScanError: null, modelScanErrorCode: null, modelScanHttpStatus: null, modelScanUpstreamErrorCode: null, modelCatalogSource: "live",
    } : {
      modelScanComplete: false, modelScanLastSuccessAt: modelInventoryLastSuccessAt(connection.config) ?? null,
      ...(failed ? { ...keyReadFailure(failed), modelScanAttemptStatus: denied ? "unauthorized" : "failed", modelCatalogSource: "saved" } : {}),
    }),
    ...(!holdManualDisplay ? inventoryChanges(connection.config, projected.models, reduction.manifestComplete) : {}),
  };
  const fields = holdManualDisplay ? scanFields : {
    modelCatalogModels: preserveExcludedModelRows(historicalModelsOf(connection), projected.models, connectionModelScopeIdentity(connection, "")),
    ...modelScopeCurrentFields(connection, projected.models, [...provenMembers]),
    scannedModelIds: [...provenMembers], ...scanFields };
  const connectionConnector = !holdManualDisplay ? projected.connector : undefined;
  const nextConnection = { ...connection, config: { ...connection.config, ...fields, ...(connectionConnector ? { connector: connectionConnector } : {}) } };
  // Sampling markers and provenance are excluded by catalogChanges. Prices
  // come from the dedicated reducer, including the third explicit withdrawal.
  const offers = projectCatalogOffers(pipeline, work.supplier, observation, mode, new Date(now).toISOString(), knownFacts);
  const priceDisplayScope = catalogScopeComparison(currentInventoryModels(connection), currentInventoryModels(nextConnection),
    id => connectionModelScopeIdentity(connection, id));
  const priceChanges = prices.changes.filter(change => change.modelId === undefined ||
    priceDisplayScope.before.has(change.modelId) || priceDisplayScope.after.has(change.modelId));
  const changes = [...catalogChanges(connection, nextConnection).filter(change => change.kind !== "price"), ...(!holdManualDisplay ? priceChanges : []), ...offers.changes];
  const changesEntry = `changes:${connection.id}`, diagnosticEntry = `diagnostics:${connection.id}`;
  const priorChanges = pipeline.entries[changesEntry] as unknown as CatalogPipelineChanges | undefined;
  const records: CatalogChangeRecord[] = (priorChanges?.records ?? []).filter(record => Date.parse(record.checkedAt) >= now - CATALOG_HISTORY_RETENTION_MS);
  if (changes.length) records.push({ id: `${pipeline.identityEpoch}:${reservation.dispatchSeq}`, checkedAt: new Date(now).toISOString(),
    connectionId: connection.id, connectionName: connection.name, ...(work.supplier ? { supplierId: work.supplier.id, supplierName: work.supplier.name } : {}), changes });
  const applicable = knownFacts.filter(fact => fact.receipt.context.identityEpoch === pipeline.identityEpoch &&
    (fact.receipt.spec.role !== "key-membership" || activeSources.has(fact.receipt.spec.sourceKey)) && applicableFact(fact, connection, work.supplier));
  const failures = applicable.filter(fact => (!manualFence || fact.receipt.context.dispatchSeq > manualFence.dispatchedThrough) &&
    (fact.receipt.status === "failed" || !fact.receipt.complete && fact.receipt.freshness === "live"));
  const candidate = Object.values(reduction.state.sources).some(source => activeSources.has(source.sourceKey) && source.lastOutcome === "candidate");
  const priorDiagnostic = pipeline.entries[diagnosticEntry] as unknown as CatalogPipelineConnectionDiagnostic | undefined;
  const nextDiagnostic: CatalogPipelineConnectionDiagnostic = { schemaVersion: 1, cursor: priorDiagnostic?.cursor ?? 0,
    checkedAt: new Date(now).toISOString(), outcome: candidate ? "pending" : reduction.manifestComplete ? failures.length ? "partial" : "complete"
      : failures.length ? "failed" : "pending", manualRequired: candidate || failures.length > 0,
    retainedPriceModelCount: holdManualDisplay ? priorDiagnostic?.retainedPriceModelCount ?? 0 : prices.retainedPriceModelCount,
    ...(failures[0]?.receipt.reason ? { reason: failures[0].receipt.reason === "credentials-unavailable" ? "authentication"
      : failures[0].receipt.reason === "invalid-response" ? "incomplete" : failures[0].receipt.reason === "budget" ||
        failures[0].receipt.reason === "cancelled" ? "network" : failures[0].receipt.reason } : {}) };
  const attentionChanged = !isDeepStrictEqual(priorDiagnostic && { outcome: priorDiagnostic.outcome, reason: priorDiagnostic.reason,
    manualRequired: priorDiagnostic.manualRequired, retainedPriceModelCount: priorDiagnostic.retainedPriceModelCount },
    { outcome: nextDiagnostic.outcome, reason: nextDiagnostic.reason, manualRequired: nextDiagnostic.manualRequired,
      retainedPriceModelCount: nextDiagnostic.retainedPriceModelCount });
  // Initial success and an unstarted pending queue are silent. Only committed
  // changes or changed attention metadata advance a durable notification cursor.
  if (attentionChanged && (nextDiagnostic.manualRequired || nextDiagnostic.retainedPriceModelCount > 0 || priorDiagnostic?.manualRequired))
    nextDiagnostic.cursor = reservation.dispatchSeq;
  const offerPriceRevision = savedOfferPriceRevision(connection, work.supplier);
  const patches: CatalogObservationCommit["state"] = [
    ...offers.state,
    ...(work.jobId ? [{ key: factKey(observation.receipt.spec.sourceKey), expected: pipeline.entries[factKey(observation.receipt.spec.sourceKey)], value: json(observation) }] : []),
    { key: inventoryKey(connection.id), expected: pipeline.entries[inventoryKey(connection.id)], value: json(isTk1688ApiUrl(String(connection.config.baseUrl))
      ? compactCatalogTk1688Inventory(reduction.state) : reduction.state) },
    ...(!holdManualDisplay ? [{ key: contractKey(connection.id), expected: pipeline.entries[contractKey(connection.id)], value: json(contracts) },
      { key: contractEpochKey(connection.id), expected: pipeline.entries[contractEpochKey(connection.id)], value: { identityEpoch: pipeline.identityEpoch,
        fingerprints: contractFingerprints } },
      { key: pricesKey(connection.id), expected: pipeline.entries[pricesKey(connection.id)], value: json(prices.state) }] : []),
    ...(manualFence ? [{ key: catalogManualRefreshFenceKey(connection.id), expected: pipeline.entries[catalogManualRefreshFenceKey(connection.id)],
      ...(holdManualDisplay ? { value: pipeline.entries[catalogManualRefreshFenceKey(connection.id)] } : {}) }] : []),
    { key: diagnosticEntry, expected: pipeline.entries[diagnosticEntry], value: json(nextDiagnostic) },
    { key: changesEntry, expected: pipeline.entries[changesEntry], value: json({ schemaVersion: 1,
      cursor: changes.length ? reservation.dispatchSeq : priorChanges?.cursor ?? 0, records }) },
    { key: CATALOG_SCHEDULER_ENTRY, expected: json(scheduler), value: json(nextScheduler) },
    { key: guardKey(connection.id), expected: pipeline.entries[guardKey(connection.id)], value: {
      ...guardValue(nextConnection, work.supplier, work.supplier ?? catalogLegacyObservationOwner(nextConnection)) } },
    { key: projectionKey(connection.id), expected: pipeline.entries[projectionKey(connection.id)], value: {
      fingerprint: projectionFingerprint(knownFacts, pipeline.identityEpoch, connection, work.supplier),
      ...(offerPriceRevision ? { offerPriceRevision } : {}),
      sourceCursor: namespaceSourceCursor(pipeline, work.jobId ? { sourceKey: observation.receipt.spec.sourceKey, dispatchSeq: reservation.dispatchSeq } : undefined) } },
    ...[...new Map(discovered.filter(task => !pipeline.entries[taskKey(task.spec.sourceKey)]).map(task => [task.spec.sourceKey, task])).values()]
      .map(task => ({ key: taskKey(task.spec.sourceKey), value: json(task) })),
  ];
  return { reservation, resultEntryKeys: [], ...(offers.groups.length ? { groups: offers.groups } : {}),
    ...(work.jobId ? { leaseDeadline: Date.now() + Math.max(0, (scheduler.jobs[work.jobId]?.lease?.expiresAt ?? now) - now) } : {}),
    connections: Object.keys(fields).length || connectionConnector ? [{ connectionId: connection.id, fields: {
    expected: Object.fromEntries(Object.keys(fields).map(key => [key, connection.config[key]])), set: fields },
    ...(connectionConnector ? { connectorContract: { expected: connection.config.connector, value: connectionConnector } } : {}) }] : [], state: patches };
}
