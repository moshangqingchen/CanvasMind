import type { CreativeDraft, CreativeReference } from "../components/creative-composer";
import type { CreativeThread, CreativeTurn } from "./creative-thread";
import type { SubmissionRecord } from "./submission-journal";

// Generated graph node IDs and UI selection state change on every edit. Compare
// the actual destination and inputs instead, without changing what gets sent.
function intent(draft: CreativeDraft) {
  return JSON.stringify([draft.mode, draft.connectionId, draft.modelId, draft.prompt.trim(),
    draft.parameters ?? {}, draft.references.length], (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value);
}

// Only a digest is journaled. A file has no asset ID until it is imported;
// count it conservatively while the request itself is still unaccounted for.
export async function creativeIntentDigest(draft: CreativeDraft) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(intent(draft)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function referenceId(ref: CreativeReference, archived: (file: File) => string | undefined) {
  return ref.kind === "asset" ? ref.asset.id : archived(ref.file);
}

function unresolved(turn: CreativeTurn) {
  const { run, nodes } = turn.snapshot;
  if (run.status !== "needs_attention" || turn.outputs.length) return false;
  const generator = nodes.find(n => n.request?.model || n.status === "needs_attention");
  return generator?.taskEvidence?.status !== "failed" &&
    generator?.taskEvidence?.status !== "cancelled" && generator?.errorJson?.submissionMayHaveOccurred !== false;
}

export function possibleDuplicate(thread: CreativeThread, draft: CreativeDraft,
  archived: (file: File) => string | undefined = () => undefined) {
  if (!thread.turns.some(unresolved)) return;
  const key = intent(draft);
  for (let i = thread.turns.length - 1; i >= 0; i--) {
    const turn = thread.turns[i]!;
    if (turn.missingReferenceCount || intent(turn.draft) !== key) continue;
    let exact = true;
    const compatible = draft.references.every((ref, index) => {
      const a = referenceId(ref, archived), b = referenceId(turn.draft.references[index]!, archived);
      if (a && b) return a === b;
      if (ref.kind === "file" && turn.draft.references[index]?.kind === "file" &&
          ref.file === turn.draft.references[index].file) return true;
      exact = false;
      return true;
    });
    if (!compatible) continue;
    // A newer success for these exact inputs supersedes only the reminder,
    // not the original request or its still-unknown billing evidence.
    if (exact && turn.snapshot.run.status === "succeeded") return;
    if (unresolved(turn)) return turn;
  }
}

export async function unaccountedSubmission(thread: CreativeThread, draft: CreativeDraft, records: SubmissionRecord[]) {
  if (!records.length) return false;
  const known = new Set(thread.turns.map(turn => turn.snapshot.run.clientRequestId));
  const pending = records.filter(item => !known.has(item.requestId));
  if (!pending.length) return false;
  const digest = await creativeIntentDigest(draft);
  return pending.some(item => !item.creativeIntent || item.creativeIntent === digest);
}
