import { createHash } from "node:crypto";
import type { JsonObject, WorkflowRunRecord } from "./types.js";

// Only persisted run graphs use references. The first identical snapshot stays
// inline, so there's no second file or separate credential lifetime to manage.
const marker = "__storedFrozenConnectionV1";
const record = (value: unknown): value is JsonObject =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
const digest = (value: JsonObject) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function rewrite(run: WorkflowRunRecord, visit: (value: JsonObject) => JsonObject): WorkflowRunRecord {
  const source = run.revisionGraph.nodes;
  if (!Array.isArray(source)) return run;
  let nodes: unknown[] | undefined;
  for (let index = 0; index < source.length; index++) {
    const node = source[index];
    if (!record(node) || !record(node.data)) continue;
    const value = node.data.__runtimeConnection;
    if (!record(value)) continue;
    const next = visit(value);
    if (next === value) continue;
    nodes ??= source.slice();
    nodes[index] = { ...node, data: { ...node.data, __runtimeConnection: next } };
  }
  return nodes ? { ...run, revisionGraph: { ...run.revisionGraph, nodes } } : run;
}

/** Memoize only immutable, repository-owned inputs. Never retain a previous
 * snapshot's set of live credentials, including after expiry or secret erasure. */
export class FrozenRunConnections {
  private readonly hashes = new WeakMap<JsonObject, string>();
  private readonly identicalTo = new WeakMap<JsonObject, WeakRef<JsonObject>>();

  forSnapshot(): (run: WorkflowRunRecord) => WorkflowRunRecord {
    const owners = new Map<string, JsonObject>();
    return run => rewrite(run, value => {
      if (Object.hasOwn(value, marker)) throw new Error("Unresolved frozen connection in run");
      if (typeof value.id !== "string" || typeof value.provider !== "string" ||
          typeof value.name !== "string" || !record(value.config)) return value;
      let hash = this.hashes.get(value);
      if (!hash) {
        hash = digest(value);
        this.hashes.set(value, hash);
      }
      const prior = owners.get(hash);
      if (!prior) {
        owners.set(hash, value);
        return value;
      }
      // A group or connection ID alone is never sufficient. Include the entire
      // config, supplier identity, cloud transport and encrypted credentials.
      if (prior !== value && this.identicalTo.get(value)?.deref() !== prior) {
        if (JSON.stringify(prior) !== JSON.stringify(value))
          throw new Error("Ambiguous frozen connection digest");
        this.identicalTo.set(value, new WeakRef(prior));
      }
      // This compact representation is legal ONLY inside a v3 file. A v2
      // reader rejects the entire file before it can consult live credentials.
      return { [marker]: hash, id: value.id };
    });
  }
}

/** Expand before compaction, deletion, indexing or export. Invalid references
 * stop loading rather than silently substituting a live connection. */
export function restoreRunConnections(runs: WorkflowRunRecord[]): WorkflowRunRecord[] {
  const owners = new Map<string, JsonObject>();
  const restored = runs.map(run => rewrite(run, value => {
    if (!Object.hasOwn(value, marker)) {
      if (typeof value.id === "string" && typeof value.name === "string" &&
          typeof value.provider === "string" && record(value.config)) owners.set(digest(value), value);
      return value;
    }
    const hash = value[marker];
    const prior = typeof hash === "string" ? owners.get(hash) : undefined;
    if (!prior || prior.id !== value.id || Object.keys(value).length !== 2)
      throw new Error("Missing or invalid frozen connection in local database");
    return prior;
  }));
  if (!restored.some((row, index) => row !== runs[index]))
    throw new Error("Missing frozen connection references in v3 local database");
  return restored;
}
