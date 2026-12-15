import type { CanvasDocument } from "../../../components/types";
import { reduceEdit, type EditEvent, type EditSession, type FieldPatchEntry } from "./transactions";

/** The adapter owns no graph or queue. It writes through the existing store and save callback. */
export function dispatchEdit(session: EditSession | null, event: EditEvent, document: CanvasDocument, effects: {
  write(document: CanvasDocument): void;
  persist(document: CanvasDocument): void;
  record(entry: FieldPatchEntry): void;
}): EditSession | null {
  const reduced = reduceEdit(session, event, document);
  if (reduced.changed) {
    effects.write(reduced.document);
    effects.persist(reduced.document);
  }
  if (reduced.entry) effects.record(reduced.entry);
  return reduced.session;
}
