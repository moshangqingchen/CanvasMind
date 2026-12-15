import type { CanvasDocument } from "../components/types";

export interface CanvasDraft {
  canvasId: string;
  title: string;
  graph: CanvasDocument;
  baseRevision: number;
  version: number;
  /** Multiple abandoned edits require an explicit choice, even at one revision. */
  recoveryConflict?: boolean;
}

const DATABASE = "super-canvas-drafts";
const STORE = "drafts";
const SESSION_KEY = "super-canvas-draft-session";
let database: Promise<IDBDatabase> | undefined;
let session: string | undefined;
const activeLeases = new Set<string>();

export function canvasDraftSessionId(): string {
  if (session) return session;
  try {
    session = sessionStorage.getItem(SESSION_KEY) ?? crypto.randomUUID();
    sessionStorage.setItem(SESSION_KEY, session);
  } catch {
    session = crypto.randomUUID();
  }
  return session;
}

const lockName = (canvasId: string, owner: string) => `super-canvas-draft:${canvasId}:${owner}`;

function browserLocks(): LockManager | undefined {
  try { return typeof navigator === "undefined" ? undefined : navigator.locks; }
  catch { return undefined; }
}

async function tryLock(name: string, wait = false): Promise<(() => void) | undefined> {
  const locks = browserLocks();
  if (!locks) return undefined;
  return new Promise((resolve, reject) => {
    void locks.request(name, wait ? {} : { ifAvailable: true }, async (lock) => {
      if (!lock) { resolve(undefined); return; }
      await new Promise<void>((release) => resolve(release));
    }).catch(reject);
  });
}

/** A browser-owned lock expires on crashes as well as ordinary tab closure. */
export async function acquireCanvasDraftLease(canvasId: string): Promise<() => void> {
  if (!browserLocks()) return () => undefined;
  let release: (() => void) | undefined;
  try { release = await tryLock(lockName(canvasId, canvasDraftSessionId())); }
  catch { return () => undefined; }
  if (!release) {
    // Duplicating a tab may clone sessionStorage. Never share its draft slot.
    session = crypto.randomUUID();
    try { sessionStorage.setItem(SESSION_KEY, session); } catch { /* memory identity remains unique */ }
    release = await tryLock(lockName(canvasId, session)).catch(() => undefined);
  }
  if (!release) return () => undefined;
  const key = lockName(canvasId, canvasDraftSessionId());
  activeLeases.add(key);
  return () => { activeLeases.delete(key); release(); };
}

function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("浏览器不支持本地草稿存储"));
        return;
      }
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("本地草稿存储正在更新"));
    });
    void database.catch(() => { database = undefined; });
  }
  return database;
}

async function transact<T>(
  canvasId: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, key: string, done: (value: T) => void) => void,
): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    let result: T;
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("本地草稿未能保存"));
    operation(transaction.objectStore(STORE), `${canvasDraftSessionId()}:${canvasId}`, (value) => { result = value; });
  });
}

export function readCanvasDraft(canvasId: string): Promise<CanvasDraft | undefined> {
  return transact(canvasId, "readonly", (store, key, done) => {
    const request = store.get(key);
    request.onsuccess = () => done(request.result as CanvasDraft | undefined);
  });
}

export interface CanvasDraftRecoveryResult {
  draft?: CanvasDraft;
  conflict: boolean;
  otherSessionActive: boolean;
  recoveryUnavailable: boolean;
}

/** Recover only closed sessions. Other drafts remain intact for later recovery. */
export async function recoverCanvasDraft(
  canvasId: string,
  journalOwners: readonly string[] = [],
  adoptJournal: (owner: string) => void = () => undefined,
  server?: { title: string; revision: number; graph: CanvasDocument },
  conflictingJournalOwners: readonly string[] = journalOwners,
): Promise<CanvasDraftRecoveryResult> {
  const own = canvasDraftSessionId();
  const releases: (() => void)[] = [];
  const unavailable = async (): Promise<CanvasDraftRecoveryResult> => ({
    draft: await readCanvasDraft(canvasId), conflict: false,
    otherSessionActive: false, recoveryUnavailable: true,
  });
  if (!browserLocks() || !activeLeases.has(lockName(canvasId, own))) return unavailable();
  try {
    // Serialize discovery/adoption, not editing or server saving.
    const recoveryLock = await tryLock(lockName(canvasId, "recovery"), true);
    if (!recoveryLock) return unavailable();
    releases.push(recoveryLock);
    const records = await transact<{ key: string; draft: CanvasDraft }[]>(canvasId, "readonly", (store, _key, done) => {
      const found: { key: string; draft: CanvasDraft }[] = [];
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (!item) { done(found); return; }
        if (item.value?.canvasId === canvasId && typeof item.key === "string")
          found.push({ key: item.key, draft: item.value as CanvasDraft });
        item.continue();
      };
    });
    const ownerOf = (key: string) => key.slice(0, -(canvasId.length + 1));
    const owners = new Set([...records.map(record => ownerOf(record.key)), ...journalOwners]);
    const available = new Set([own]);
    let otherSessionActive = false;
    for (const owner of owners) {
      if (owner === own) continue;
      const release = await tryLock(lockName(canvasId, owner));
      if (release) { releases.push(release); available.add(owner); }
      else otherSessionActive = true;
    }
    const alreadySaved = records.filter(record => available.has(ownerOf(record.key)) && server &&
      canvasDraftRecovery({ ...record.draft, recoveryConflict: false }, server) === "already-saved");
    const savedKeys = new Set(alreadySaved.map(record => record.key));
    const eligible = records.filter(record => available.has(ownerOf(record.key)) && !savedKeys.has(record.key));
    const current = eligible.find(record => ownerOf(record.key) === own);
    const selected = current ?? eligible.sort((a, b) => b.draft.version - a.draft.version)[0];
    const owner = selected ? ownerOf(selected.key) :
      conflictingJournalOwners.includes(own) ? own : conflictingJournalOwners.find(candidate => available.has(candidate)) ??
      (journalOwners.includes(own) ? own : journalOwners.find(candidate => available.has(candidate)));
    const conflict = Boolean(selected?.draft.recoveryConflict) || conflictingJournalOwners.some(candidate =>
      candidate !== owner && available.has(candidate)) || Boolean(selected && eligible.some(record =>
      record !== selected && canvasDraftRecovery(record.draft, {
        title: selected.draft.title, graph: selected.draft.graph, revision: selected.draft.baseRevision,
      }) !== "already-saved"));
    let draft = selected?.draft;
    if (selected || savedKeys.size > 0) {
      if (selected && (conflict || (!current && otherSessionActive))) draft = { ...selected.draft, recoveryConflict: true };
      await transact<void>(canvasId, "readwrite", (store, key, done) => {
        for (const savedKey of savedKeys) store.delete(savedKey);
        if (selected) {
          store.put(draft, key);
          if (selected.key !== key) store.delete(selected.key);
        }
        done(undefined);
      });
    }
    if (owner !== undefined) adoptJournal(owner);
    if (owner !== "" && available.has("")) adoptJournal("");
    return { draft, conflict: conflict || Boolean(draft?.recoveryConflict), otherSessionActive, recoveryUnavailable: false };
  } catch {
    // Lock implementations may be disabled by browser policy. Own-session
    // drafts remain usable; foreign drafts must not be claimed without a lock.
    return unavailable();
  } finally {
    for (const release of releases.reverse()) release();
  }
}

export function writeCanvasDraft(draft: CanvasDraft): Promise<void> {
  return transact(draft.canvasId, "readwrite", (store, key, done) => {
    store.put(draft, key);
    done(undefined);
  });
}

/** An old server response must never erase a newer edit made while it was saving. */
export function draftAfterAcknowledgement(
  draft: CanvasDraft | undefined,
  savedVersion: number,
  revision: number,
): CanvasDraft | undefined {
  if (!draft || draft.version <= savedVersion) return undefined;
  return { ...draft, baseRevision: revision };
}

export function acknowledgeCanvasDraft(canvasId: string, version: number, revision: number): Promise<void> {
  return transact(canvasId, "readwrite", (store, key, done) => {
    const request = store.get(key);
    request.onsuccess = () => {
      const remaining = draftAfterAcknowledgement(request.result as CanvasDraft | undefined, version, revision);
      if (remaining) store.put(remaining, key);
      else store.delete(key);
      done(undefined);
    };
  });
}

export function discardCanvasDraft(canvasId: string): Promise<void> {
  return transact(canvasId, "readwrite", (store, key, done) => {
    store.delete(key);
    done(undefined);
  });
}

/** Delete only the rejected version; even an older draft may be a valid fallback after a failed put. */
export function draftAfterRejection(draft: CanvasDraft | undefined, rejectedVersion: number): CanvasDraft | undefined {
  return draft?.version === rejectedVersion ? undefined : draft;
}

export function discardRejectedCanvasDraft(canvasId: string, version: number): Promise<void> {
  return transact(canvasId, "readwrite", (store, key, done) => {
    const request = store.get(key);
    request.onsuccess = () => {
      if (!draftAfterRejection(request.result as CanvasDraft | undefined, version)) store.delete(key);
      done(undefined);
    };
  });
}

/** Compare JSON data independently of object insertion order; array order remains meaningful. */
function canonicalJson(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const object = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(object).sort().map((key) => [key, object[key]]));
  });
}

export function canvasDraftRecovery(draft: CanvasDraft | undefined, server: {
  title: string;
  revision: number;
  graph: CanvasDocument;
}): "none" | "already-saved" | "recover" | "conflict" {
  if (!draft) return "none";
  if (draft.recoveryConflict) return "conflict";
  // A navigation patch can arrive after a content PUT loses its response.
  // Do not resurrect saved edits or flag a conflict solely for the camera.
  if (draft.title === server.title &&
      canonicalJson({ ...draft.graph, viewport: undefined }) === canonicalJson({ ...server.graph, viewport: undefined })) return "already-saved";
  return draft.baseRevision === server.revision ? "recover" : "conflict";
}
