import type { CanvasDocument } from "../../../components/types";
import { applyFieldPatch, type FieldPatchEntry } from "./transactions";

export interface LegacySnapshotEntry { kind: "legacy"; snapshot: CanvasDocument }
export type HistoryEntry = LegacySnapshotEntry | FieldPatchEntry;
export interface DocumentHistory { past: HistoryEntry[]; future: HistoryEntry[]; lastAt: number }
export const emptyHistory = (): DocumentHistory => ({ past: [], future: [], lastAt: 0 });

export function recordHistory(history: DocumentHistory, entry: HistoryEntry, now: number): DocumentHistory {
  return { past: [...history.past, entry].slice(-50), future: [], lastAt: now };
}

/** Both migrated commands and legacy snapshots occupy this one chronological timeline. */
export function stepHistory(history: DocumentHistory, current: CanvasDocument, direction: "undo" | "redo", snapshot: (document: CanvasDocument) => CanvasDocument = value => value) {
  const from = direction === "undo" ? history.past : history.future;
  const entry = from.at(-1);
  if (!entry) return { history, document: current, restored: false };
  const opposite: HistoryEntry = entry.kind === "legacy" ? { kind: "legacy", snapshot: snapshot(current) } : entry;
  const document = entry.kind === "legacy" ? entry.snapshot : applyFieldPatch(current, entry, direction === "undo" ? "before" : "after");
  return { history: direction === "undo"
    ? { past: from.slice(0, -1), future: [...history.future, opposite], lastAt: 0 }
    : { past: [...history.past, opposite].slice(-50), future: from.slice(0, -1), lastAt: 0 }, document, restored: true };
}

/** Deleted originals must not be resurrected by either kind of history entry. */
export function sanitizeHistory(history: DocumentHistory, sanitize: (document: CanvasDocument) => CanvasDocument,
  deletedAssetIds: ReadonlySet<string>): DocumentHistory {
  const containsDeleted = (value: unknown): boolean => typeof value === "string" ? deletedAssetIds.has(value)
    : Array.isArray(value) ? value.some(containsDeleted)
      : value !== null && typeof value === "object" && Object.values(value).some(containsDeleted);
  const clean = (entry: HistoryEntry): HistoryEntry => entry.kind === "legacy" ? { ...entry, snapshot: sanitize(entry.snapshot) }
    : { ...entry, fields: entry.fields.filter(field => !containsDeleted(field.before.value) && !containsDeleted(field.after.value)),
      edges: entry.edges.filter(edge => !containsDeleted(edge.before) && !containsDeleted(edge.after)) };
  return { ...history, past: history.past.map(clean), future: history.future.map(clean) };
}
