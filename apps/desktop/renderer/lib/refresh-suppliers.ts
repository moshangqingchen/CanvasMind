import { fetchConnections, invalidateConnections, invalidateModelCache } from "./client-api";
import { fetchSuppliers, readSupplierRefreshSnapshot, scanSupplier, supplierOwnsConnection, type SupplierRecord } from "./client-suppliers";
import { refreshSupplierAccount, seedSupplierBilling } from "./client-supplier-billing";
import { buildSupplierRefreshResult, type SupplierRefreshResult } from "./supplier-refresh-report";
import { supplierRequestFailure, type SupplierRequestFailure } from "./supplier-request-error";
export { buildSupplierRefreshResult, supplierRefreshStatus } from "./supplier-refresh-report";
export type { SupplierRefreshResult, SupplierConnectionRefreshResult } from "./supplier-refresh-report";

export interface SupplierRefreshProgress {
  running: boolean;
  runningIds: string[];
  total: number;
  completed: number;
  current: string;
  results: Array<SupplierRefreshResult & { failure?: SupplierRequestFailure; billingPending?: boolean }>;
}
let snapshot: SupplierRefreshProgress = { running: false, runningIds: [], total: 0, completed: 0, current: "", results: [] };
let pending: Promise<void> | undefined;
let batch: Promise<void> | undefined;
let scope = new Set<string>();
const queuedSingles = new Map<string, Promise<void>>();
const listeners = new Set<(state: SupplierRefreshProgress) => void>();
function publish(update: Partial<SupplierRefreshProgress>) {
  snapshot = { ...snapshot, ...update };
  for (const listener of listeners) listener(snapshot);
}
export function subscribeSupplierRefresh(listener: (state: SupplierRefreshProgress) => void) {
  listeners.add(listener);
  listener(snapshot);
  return () => { listeners.delete(listener); };
}
function publishResult(result: SupplierRefreshResult & { failure?: SupplierRequestFailure; billingPending?: boolean }) {
  result = { ...result };
  const exists = snapshot.results.some(item => item.id === result.id);
  publish({ results: exists ? snapshot.results.map(item => item.id === result.id ? result : item) : [...snapshot.results, result] });
}
/** Saves a before/after report from the explicit Save and scan flow without issuing another request. */
export function recordSupplierRefreshResult(result: SupplierRefreshResult): void {
  if (!snapshot.running) publish({ total: 1, completed: 1, current: "", runningIds: [] });
  publishResult(result);
}

/** The shared operation survives closing Settings. One supplier is never scanned twice concurrently. */
function begin(ids?: readonly string[]): Promise<void> {
  const all = ids === undefined;
  scope = new Set(ids ?? []);
  publish({ running: true, runningIds: [...scope], total: 0, completed: 0,
    current: "正在读取已保存供应商", ...(all ? { results: [] } : {}) });
  pending = (async () => {
    const allSuppliers = (await fetchSuppliers()).filter(supplier => supplier.state?.visibility !== "deleted");
    const suppliers = allSuppliers.filter(supplier => all || scope.has(supplier.id));
    scope = new Set(suppliers.map(supplier => supplier.id));
    publish({ total: suppliers.length });
    if (!suppliers.length) {
      publishResult({ id: all ? "empty" : ids![0]!, name: all ? "尚未配置供应商" : "供应商已变更", status: all ? "updated" : "failed",
        message: all ? "请先添加供应商地址或保存一个连接，再刷新模型列表。" : "当前供应商已删除或尚未保存，请重新打开配置。" });
      return;
    }
    const priorConnections = await fetchConnections();
    const previousConnections = new Map(priorConnections.map(connection => [connection.id, connection]));
    // Billing has its own bounded queue: a slow account must not occupy a catalog slot.
    let billingActive = 0;
    const billingQueue: Array<() => Promise<void>> = [];
    const billingPending = new Set<Promise<void>>();
    const pumpBilling = () => {
      while (billingActive < 2 && billingQueue.length) {
        billingActive++;
        const work = billingQueue.shift()!;
        const task = work().finally(() => { billingActive--; billingPending.delete(task); pumpBilling(); });
        billingPending.add(task);
      }
    };
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(2, suppliers.length) }, async () => {
      while (cursor < suppliers.length) {
        const before = suppliers[cursor++]!;
        publish({ current: before.name, runningIds: [...new Set([...snapshot.runningIds, before.id])] });
        let after: SupplierRecord | undefined;
        let failure: SupplierRequestFailure | undefined;
        try { after = await scanSupplier(before.id, undefined, before.state?.revision ?? 0, { verifyCapabilities: false }); }
        catch (error) { failure = supplierRequestFailure(error, "scan"); }
        // Even a failed response can follow a durable Key denial. Late global
        // reads must join a fresh snapshot before a canvas consumes our event.
        invalidateConnections();
        try {
          // Reconcile this supplier immediately, including a persisted denial followed
          // by a failed request. Shared readers coalesce overlapping local reads.
          const local = await readSupplierRefreshSnapshot(before.id);
          const finalConnections = local.connections;
          const current = local.supplier?.state?.visibility === "deleted" ? undefined : local.supplier;
          const sameSource = current && current.state?.sourceId === before.state?.sourceId &&
            (!after || current.state?.sourceId === after.state?.sourceId);
          if (!sameSource) {
            const changed = supplierRequestFailure(new Error(), "scan");
            publishResult({ id: before.id, name: before.name, status: "failed", checkedAt: new Date().toISOString(),
              message: "供应商已删除或地址已变化，本次旧结果未应用；请重新读取配置。", failure: { ...changed, code: "conflict" } });
            continue;
          }
          const directoryChanged = JSON.stringify([before.catalog, before.scanStatus, before.scanComplete, before.scannedAt, before.scanLastSuccessAt, before.scanError]) !==
            JSON.stringify([current.catalog, current.scanStatus, current.scanComplete, current.scannedAt, current.scanLastSuccessAt, current.scanError]);
          const updatedConnectionIds: string[] = [];
          for (const connection of finalConnections.filter(connection => supplierOwnsConnection(current, connection))) {
            invalidateModelCache(connection.id);
            if (directoryChanged || JSON.stringify(previousConnections.get(connection.id)) !== JSON.stringify(connection)) updatedConnectionIds.push(connection.id);
          }
          const result: SupplierRefreshResult & { failure?: SupplierRequestFailure; billingPending?: boolean } = after
            ? buildSupplierRefreshResult(before, after, priorConnections, finalConnections)
            : { ...buildSupplierRefreshResult(before, current, priorConnections, finalConnections), status: "failed",
              message: failure!.message, failure, directory: { status: "failed", message: failure!.message } };
          result.checkedAt = new Date().toISOString();
          result.billingPending = Boolean(after?.siteLogin?.configured);
          publishResult(result);
          if (updatedConnectionIds.length && typeof window !== "undefined")
            window.dispatchEvent(new CustomEvent("supplier-catalog-upgraded", { detail: { updatedConnectionIds } }));
          if (after?.siteLogin?.configured) {
            const scanned = after;
            billingQueue.push(async () => {
              try {
                const billing = await refreshSupplierAccount(scanned.id);
                // Also check the current source after network IO, even if billing
                // returned the expected old source ID.
                const latest = (await fetchSuppliers()).find(item => item.id === scanned.id && item.state?.visibility !== "deleted");
                if (latest?.state?.sourceId !== scanned.state?.sourceId || billing.sourceId !== scanned.state?.sourceId) {
                  result.billing = undefined;
                  if (result.status === "updated") result.status = "partial";
                  result.message += "；账务来源已改变，请重新刷新";
                } else {
                  result.billing = billing;
                  if (["failed", "partial"].includes(billing.status) || billing.todayStatus === "failed") {
                    if (result.status === "updated") result.status = "partial";
                    result.message += `；${billing.status === "live" ? "今日消耗读取失败" : `账务${billing.status === "failed" ? "读取失败" : "部分未读取"}`}`;
                  }
                }
              } catch (error) {
                const diagnostic = supplierRequestFailure(error, "billing");
                if (result.status === "updated") result.status = "partial";
                result.failure = diagnostic;
                result.billing = { ...result.billing, sourceId: scanned.state?.sourceId ?? "", status: "failed", checkedAt: new Date().toISOString(),
                  unit: result.billing?.unit ?? "未确认", sourceUrl: result.billing?.sourceUrl ?? "", error: diagnostic.message };
                result.message += `；账务读取失败：${diagnostic.message}`;
              } finally {
                result.billingPending = false;
                // A replacement/deletion must not receive the old account's result.
                const latest = (await fetchSuppliers().catch(() => [])).find(item => item.id === before.id && item.state?.visibility !== "deleted");
                if (latest?.state?.sourceId === before.state?.sourceId) publishResult({ ...result, checkedAt: new Date().toISOString() });
                publish({ runningIds: snapshot.runningIds.filter(id => id !== before.id) });
              }
            });
            pumpBilling();
          } else publish({ runningIds: snapshot.runningIds.filter(id => id !== before.id) });
        } catch (error) {
          const diagnostic = supplierRequestFailure(error, "read");
          publishResult({ id: before.id, name: before.name, status: "failed", checkedAt: new Date().toISOString(),
            message: diagnostic.message, failure: diagnostic });
        } finally {
          // Catalog completion is visible before billing and before slower peers.
          publish({ completed: snapshot.completed + 1 });
        }
      }
    }));
    while (billingPending.size) await Promise.all([...billingPending]);
    // Refresh the shared overview once; per-supplier snapshots above never seed
    // it with a partial list or overwrite unrelated concurrent account edits.
    seedSupplierBilling(await fetchSuppliers());
    // Restore input order after concurrent completion so rows do not jump.
    const byId = new Map(snapshot.results.map(result => [result.id, result]));
    if (all) publish({ results: suppliers.map(supplier => byId.get(supplier.id)!) });
  })().catch(() => {
    publishResult({ id: ids?.[0] ?? "batch", name: ids ? "供应商刷新" : "读取供应商", status: "failed", checkedAt: new Date().toISOString(),
      message: "无法核对供应商更新结果，请检查本地服务后重试。" });
  }).finally(() => {
    pending = undefined;
    scope = new Set();
    publish({ running: false, runningIds: [], current: "" });
  });
  return pending;
}
function whenIdle(ids?: readonly string[]): Promise<void> {
  return pending ? pending.then(() => whenIdle(ids)) : begin(ids);
}
export function refreshAllSuppliers(): Promise<void> {
  if (batch) return batch;
  batch = whenIdle().finally(() => { batch = undefined; });
  return batch;
}
export function refreshSupplier(id: string): Promise<void> {
  const queued = queuedSingles.get(id);
  if (queued) return queued;
  if (pending && scope.has(id)) return pending;
  // A supplier created while a batch is running may not be in that batch's
  // captured list. Join its result if present, otherwise perform its own scan.
  const task = (batch ? batch.then(() => snapshot.results.some(result => result.id === id)
    ? undefined : whenIdle([id])) : whenIdle([id])).finally(() => { queuedSingles.delete(id); });
  queuedSingles.set(id, task);
  return task;
}
