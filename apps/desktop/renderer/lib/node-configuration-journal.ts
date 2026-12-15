import type { CanvasNode, CanvasNodeData } from "../components/types";
import { canvasDraftSessionId } from "./canvas-drafts";

const STORAGE_KEY = "super-canvas:node-configuration-journal:v1";
const ENTRY_PREFIX = `${STORAGE_KEY}:entry:`;
const DISCARDED_PREFIX = `${STORAGE_KEY}:discarded:`;

export interface PendingNodeConfiguration {
  version: 1;
  token: string;
  canvasId: string;
  nodeId: string;
  savedAt: number;
  /** Missing identity denotes a legacy entry; it must never auto-save. */
  baseRevision?: number;
  sessionId?: string;
  data: Pick<
    CanvasNodeData,
    "provider" | "connectionId" | "model" | "inputs" | "parameters" | "qualityMode"
  > & { modelParameterSelections?: unknown };
}

function storageOrNull(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPendingNodeConfiguration(
  value: unknown,
): value is PendingNodeConfiguration {
  if (!isRecord(value) || !isRecord(value.data)) return false;
  return (
    value.version === 1 &&
    typeof value.token === "string" &&
    typeof value.canvasId === "string" &&
    typeof value.nodeId === "string" &&
    typeof value.savedAt === "number"
  );
}

function writeEntries(
  entries: readonly PendingNodeConfiguration[],
  previous: readonly PendingNodeConfiguration[],
  storage = storageOrNull(),
): void {
  if (!storage) return;
  try {
    const previousByToken = new Map(previous.map(entry => [entry.token, entry]));
    const nextTokens = new Set(entries.map(entry => entry.token));
    // Each record has its own atomic key. Never rewrite another tab's array
    // from a stale read. Persist replacements before removing any fallback.
    for (const entry of entries) {
      if (JSON.stringify(previousByToken.get(entry.token)) === JSON.stringify(entry)) continue;
      storage.setItem(`${ENTRY_PREFIX}${entry.token}`, JSON.stringify(entry));
    }
    const legacy: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    const legacyTokens = new Set(Array.isArray(legacy) ? legacy.filter(isPendingNodeConfiguration).map(entry => entry.token) : []);
    for (const entry of previous) {
      if (nextTokens.has(entry.token)) continue;
      // The old shared array is read-only compatibility data. A token marker
      // retires only this acknowledged/discarded entry, without racing other tabs.
      if (legacyTokens.has(entry.token)) storage.setItem(`${DISCARDED_PREFIX}${entry.token}`, "1");
      storage.removeItem(`${ENTRY_PREFIX}${entry.token}`);
    }
  } catch {
    // Local storage is only a refresh-safety journal; normal server saves still
    // work when storage is unavailable or full.
  }
}

export function readPendingNodeConfigurations(
  storage = storageOrNull(),
): PendingNodeConfiguration[] {
  if (!storage) return [];
  try {
    let parsed: unknown;
    try { parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]"); } catch { parsed = []; }
    const entries = new Map<string, PendingNodeConfiguration>();
    for (const entry of Array.isArray(parsed) ? parsed : [])
      if (isPendingNodeConfiguration(entry) && Number.isFinite(entry.savedAt)) entries.set(entry.token, entry);
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (!key?.startsWith(ENTRY_PREFIX)) continue;
      try {
        const entry: unknown = JSON.parse(storage.getItem(key) ?? "null");
        if (isPendingNodeConfiguration(entry) && Number.isFinite(entry.savedAt)) entries.set(entry.token, entry);
      } catch { /* One malformed record must not hide other recoverable edits. */ }
    }
    // Reading must not erase an old recoverable edit, including legacy data.
    return [...entries.values()].filter(entry => storage.getItem(`${DISCARDED_PREFIX}${entry.token}`) !== "1");
  } catch {
    return [];
  }
}

function configurationData(
  data: PendingNodeConfiguration["data"],
): PendingNodeConfiguration["data"] {
  return {
    provider: data.provider,
    connectionId: data.connectionId,
    // An empty model is meaningful: it is the explicit "automatic" choice.
    model: data.model ?? "",
    inputs: data.inputs,
    parameters: data.parameters,
    qualityMode: data.qualityMode,
    modelParameterSelections: data.modelParameterSelections,
  };
}

/** Exact saved content is sufficient evidence even when an old journal lacks a revision. */
export function nodeConfigurationMatches(node: CanvasNode | undefined, entry: PendingNodeConfiguration): boolean {
  if (!node || node.id !== entry.nodeId) return false;
  const canonical = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => {
    if (!isRecord(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
  return canonical(configurationData(node.data)) === canonical(configurationData(entry.data));
}

function configurationEntry(
  canvasId: string,
  node: CanvasNode,
  now: number,
  baseRevision?: number,
): PendingNodeConfiguration {
  return {
    version: 1,
    token:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${now}-${Math.random().toString(36).slice(2)}`,
    canvasId,
    nodeId: node.id,
    savedAt: now,
    baseRevision,
    sessionId: canvasDraftSessionId(),
    data: configurationData(node.data),
  };
}

export function journalNodeConfiguration(
  canvasId: string,
  node: CanvasNode,
  storage = storageOrNull(),
  baseRevision?: number,
): PendingNodeConfiguration[] {
  const now = Date.now();
  const previous = readPendingNodeConfigurations(storage);
  const entry = configurationEntry(canvasId, node, Math.max(now, ...previous.filter(candidate =>
    candidate.canvasId === canvasId && candidate.sessionId === canvasDraftSessionId()).map(candidate => candidate.savedAt + 1)), baseRevision);
  const entries = previous.filter(
    (candidate) =>
      candidate.canvasId !== canvasId || candidate.nodeId !== node.id ||
      candidate.sessionId !== entry.sessionId,
  );
  entries.push(entry);
  writeEntries(entries, previous, storage);
  return entries.filter((candidate) => candidate.canvasId === canvasId && candidate.sessionId === entry.sessionId);
}

/** Capture the journal superseded by a full graph, including undo/redo snapshots. */
export function synchronizePendingNodeConfigurations(
  canvasId: string,
  nodes: readonly CanvasNode[],
  storage = storageOrNull(),
  baseRevision?: number,
): PendingNodeConfiguration[] {
  const now = Date.now();
  const pending = readPendingNodeConfigurations(storage);
  const owner = canvasDraftSessionId();
  if (!pending.some((entry) => entry.canvasId === canvasId && entry.sessionId === owner)) return [];
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  let changed = false;
  const entries = pending.flatMap((entry) => {
    if (entry.canvasId !== canvasId || entry.sessionId !== owner) return [entry];
    const node = nodesById.get(entry.nodeId);
    if (!node) {
      changed = true;
      return [];
    }
    if (JSON.stringify(configurationData(entry.data)) === JSON.stringify(configurationData(node.data)))
      return [entry];
    changed = true;
    // A late acknowledgement of the replaced configuration must not clear
    // the undo/redo choice before that newer snapshot is itself persisted.
    return [configurationEntry(canvasId, node, Math.max(now, entry.savedAt + 1), baseRevision)];
  });
  if (changed) writeEntries(entries, pending, storage);
  return entries.filter((entry) => entry.canvasId === canvasId && entry.sessionId === owner);
}

export function applyPendingNodeConfigurations(
  nodes: CanvasNode[],
  canvasId: string,
  entries: readonly PendingNodeConfiguration[],
  baseRevision: number,
  allowConflictingRecovery = false,
): CanvasNode[] {
  const patches = new Map(
    entries
      .filter((entry) => entry.canvasId === canvasId &&
        (allowConflictingRecovery || entry.baseRevision === baseRevision))
      .sort((a, b) => a.savedAt - b.savedAt)
      .map((entry) => [entry.nodeId, entry.data] as const),
  );
  let changed = false;
  const next = nodes.map((node) => {
    const patch = patches.get(node.id);
    if (!patch) return node;
    changed = true;
    // JSON omits undefined fields. Restore them explicitly so undo can also
    // remove a previous quality mode, connection, or parameter collection.
    return { ...node, data: { ...node.data, ...configurationData(patch) } };
  });
  return changed ? next : nodes;
}

/** Call only while holding the source session's draft lease. Empty owner is legacy. */
export function adoptPendingNodeConfigurations(canvasId: string, owner: string, storage = storageOrNull()): void {
  const entries = readPendingNodeConfigurations(storage);
  writeEntries(entries.map(entry => entry.canvasId === canvasId && (entry.sessionId ?? "") === owner
    ? { ...entry, sessionId: canvasDraftSessionId() } : entry), entries, storage);
}

export function nodeConfigurationRecoveryConflicts(entries: readonly PendingNodeConfiguration[], revision: number): boolean {
  return entries.some(entry => !Number.isSafeInteger(entry.baseRevision) || entry.baseRevision !== revision);
}

/** Advance only edits from this saving session; a newer edit keeps its token. */
export function acknowledgeNodeConfigurations(
  persistedEntries: readonly PendingNodeConfiguration[] | undefined,
  canvasId: string,
  previousRevision: number,
  revision: number,
  storage = storageOrNull(),
): void {
  const tokens = new Set(persistedEntries?.map(entry => entry.token));
  const owner = canvasDraftSessionId();
  const previous = readPendingNodeConfigurations(storage);
  const entries = previous.flatMap(entry => {
    if (tokens.has(entry.token)) return [];
    return [entry.canvasId === canvasId && entry.sessionId === owner && entry.baseRevision === previousRevision
      ? { ...entry, baseRevision: revision } : entry];
  });
  writeEntries(entries, previous, storage);
}

export function clearPersistedNodeConfigurations(
  persistedEntries: readonly PendingNodeConfiguration[] | undefined,
  storage = storageOrNull(),
): void {
  if (!persistedEntries?.length || !storage) return;
  const persistedTokens = new Set(
    persistedEntries.map((entry) => entry.token),
  );
  const previous = readPendingNodeConfigurations(storage);
  const remaining = previous.filter(
    (entry) => !persistedTokens.has(entry.token),
  );
  writeEntries(remaining, previous, storage);
}
