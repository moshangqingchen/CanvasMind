"use client";
import { useEffect, useSyncExternalStore } from "react";
import type { SupplierBillingSnapshot } from "@super-canvas/db";
import { fetchSuppliers, type AccountInfo } from "./client-suppliers";

import { createBalanceMonitor, balanceInterval, type BalanceRead } from "./balance-monitor";

type Live = SupplierBillingSnapshot & BalanceRead;
type Entry = { live?: Live; busy?: boolean; id: string; sourceId?: string; revision?: number; supplierKey: string; name: string; configured: boolean; billing?: SupplierBillingSnapshot };
const empty: readonly Entry[] = [];
let entries: readonly Entry[] = empty;
let loadedAt = 0;
let loading: Promise<void> | undefined;
let seedGeneration = 0;
const pending = new Map<string, Promise<SupplierBillingSnapshot>>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const noopSubscribe = () => () => {};
const emptySnapshot = () => empty;
const billingSnapshot = () => entries;
const publish = () => listeners.forEach(listener => listener());
export function seedSupplierBilling(suppliers: AccountInfo[]) {
  seedGeneration++;
  const prior = new Map(entries.map(e => [e.id, e]));
  entries = suppliers.filter(s => s.state?.visibility !== "deleted").map(s => {
    const old = prior.get(s.id);
    const billing = s.state?.billing?.sourceId === s.state?.sourceId ? s.state?.billing : undefined;
    const configured = s.siteLogin?.configured === true && s.state?.visibility !== "hidden";
    const keep = old && old.sourceId === s.state?.sourceId && old.revision === s.state?.revision && old.configured === configured;
    return { id: s.id, sourceId: s.state?.sourceId, revision: s.state?.revision, supplierKey: s.supplierKey,
      name: s.name, configured, billing, live: keep ? old.live : undefined, busy: keep && old.busy };
  });
  loadedAt = Date.now(); publish();
}
export async function loadSupplierBilling() {
  if (loadedAt && Date.now() - loadedAt < 60_000) return;
  if (!loading) {
    const generation = seedGeneration;
    loading = fetchSuppliers({ balancesOnly: true }).then(suppliers => {
      // An explicit scan/edit seed is newer than a list request that started before it.
      if (seedGeneration === generation) seedSupplierBilling(suppliers);
    }).finally(() => { loading = undefined; });
  }
  return loading;
}
export function useSupplierBillingOverview(subscribed = true) {
  const value = useSyncExternalStore(subscribed ? subscribe : noopSubscribe, subscribed ? billingSnapshot : emptySnapshot, emptySnapshot);
  useEffect(() => { if (subscribed) void loadSupplierBilling().catch(() => undefined); }, [subscribed]);
  return value;
}
function replaceAccount(account: Entry, patch: Partial<Entry>) {
  entries = entries.map(row => row === account ? { ...row, ...patch } : row);
  publish();
}
async function pollBalance(id: string, manual: boolean): Promise<BalanceRead> {
  const start = entries.find(row => row.id === id);
  if (!start?.configured || !start.sourceId) return { needsLogin: true };
  replaceAccount(start, { busy: true });
  let result: Live | undefined;
  let conflict = false;
  try {
    const url = "/api/suppliers/" + encodeURIComponent(id) + "/balance" + (manual ? "?refresh=1" : "");
    const response = await fetch(url, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(45_000) });
    conflict = response.status === 404 || response.status === 409;
    if (response.ok) result = await response.json() as Live;
  } catch { /* A failed observation never turns an old balance into zero. */ }
  const current = entries.find(row => row.id === id);
  if (!current || current.sourceId !== start.sourceId || current.revision !== start.revision || !current.configured) return { retryAfterMs: 500 };
  if (conflict || (result && result.sourceId !== current.sourceId)) {
    replaceAccount(current, { busy: false, live: undefined, billing: undefined });
    loadedAt = 0;
    await loadSupplierBilling();
    return { retryAfterMs: 3000 };
  }
  if (current.billing !== start.billing && current.billing && (!result || Date.parse(current.billing.checkedAt) >= Date.parse(result.checkedAt))) {
    replaceAccount(current, { busy: false });
    return {};
  }
  const old = current.live ?? current.billing;
  const live: Live = result?.status === "live" && Number.isFinite(result.balance) ? result : {
    ...old, sourceId: start.sourceId, unit: old?.unit ?? "credits", sourceUrl: old?.sourceUrl ?? "",
    checkedAt: result?.checkedAt ?? new Date().toISOString(), status: "failed",
    error: result?.error ?? "未能更新余额，稍后自动重试", needsLogin: result?.needsLogin,
    retryAfterMs: result?.retryAfterMs ?? 60_000,
  };
  replaceAccount(current, { busy: false, live });
  return live;
}
const monitor = createBalanceMonitor(pollBalance);
export const requestSupplierBalance = monitor.request;
function watch(account: Entry | undefined) {
  if (!account?.configured || !account.sourceId) return;
  const last = account.live;
  const next = last?.needsLogin ? Infinity : last ? Date.parse(last.checkedAt) + (last.retryAfterMs ?? balanceInterval) : 0;
  return monitor.subscribe(account.id, Number.isNaN(next) ? 0 : next, Boolean(last?.retryAfterMs || last?.needsLogin));
}

/** Subscribe to one identity, not the full inventory of connections or model rows. */
export function useSupplierBalance(id?: string) {
  const account = useSyncExternalStore(id ? subscribe : noopSubscribe,
    () => id ? entries.find(row => row.id === id) : undefined, () => undefined);
  useEffect(() => { if (id) void loadSupplierBilling().catch(() => undefined); }, [id]);
  const source = account?.sourceId, revision = account?.revision, configured = account?.configured;
  useEffect(() => {
    if (id && source && configured) return watch(entries.find(row => row.id === id));
  }, [id, source, revision, configured]);
  return account;
}
export function watchSupplierBalances(ids: readonly string[]) {
  const off = [...new Set(ids)].map(id => watch(entries.find(row => row.id === id)));
  return () => off.forEach(unsubscribe => unsubscribe?.());
}
export function refreshSupplierAccount(id: string): Promise<SupplierBillingSnapshot> {
  const active = pending.get(id);
  if (active) return active;
  const task = (async () => {
    const revision = entries.find(entry => entry.id === id)?.revision;
    const response = await fetch(`/api/suppliers/${encodeURIComponent(id)}/billing`, { method: "POST" });
    if (!response.ok) throw Error("账务刷新未完成，请重试");
    const billing = await response.json() as SupplierBillingSnapshot;
    let applied = false;
    entries = entries.map(entry => {
      if (entry.id !== id || entry.sourceId !== billing.sourceId || entry.revision !== revision) return entry;
      applied = true;
      const newer = entry.live && Date.parse(entry.live.checkedAt) > Date.parse(billing.checkedAt);
      return { ...entry, billing, live: newer ? entry.live : undefined };
    });
    if (applied) seedGeneration++;
    publish();
    window.dispatchEvent(new CustomEvent("supplier-billing-updated", { detail: { supplierId: id } }));
    return billing;
  })().finally(() => { pending.delete(id); });
  pending.set(id, task); return task;
}
export async function refreshAllSupplierAccounts() {
  await loadSupplierBilling();
  const queue = [...entries];
  const results: Array<{ id: string; status: string }> = [];
  await Promise.all(Array.from({ length: Math.min(2, queue.length) }, async () => {
    while (queue.length) {
      const entry = queue.shift()!;
      try { results.push({ id: entry.id, status: (await refreshSupplierAccount(entry.id)).status }); }
      catch { results.push({ id: entry.id, status: "failed" }); }
    }
  }));
  return results;
}
const recent = new Map<string, number>();
const completed = new Set<string>();
const scheduled = new Map<string, ReturnType<typeof setTimeout>>();
export function refreshSupplierAccountAfterRun(id: string, runId: string) {
  const key = `${id}:${runId}`;
  if (completed.has(key)) return;
  completed.add(key);
  if (completed.size > 2000) completed.delete(completed.values().next().value!);
  if (scheduled.has(id)) return;
  const delay = Math.max(1000, 15_000 - (Date.now() - (recent.get(id) ?? 0)));
  scheduled.set(id, setTimeout(() => {
    scheduled.delete(id);
    recent.set(id, Date.now());
    void refreshSupplierAccount(id).catch(() => undefined);
  }, delay));
}
