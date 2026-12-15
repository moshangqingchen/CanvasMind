import { Buffer } from "node:buffer";
import type { NodeRunRecord, WorkflowRunRecord } from "./types.js";

export type TaskHistoryFilter = "all" | "active" | "attention" | "succeeded";
export interface TaskHistoryQuery {
  canvasId: string;
  limit?: number;
  cursor?: string;
  filter?: TaskHistoryFilter;
  query?: string;
  runIds?: readonly string[];
}
export interface TaskHistoryCounts { all: number; active: number; attention: number; succeeded: number }
export interface TaskHistoryPageRecords {
  items: Array<{ run: WorkflowRunRecord; nodes: NodeRunRecord[] }>;
  nextCursor: string | null;
  total: number;
  counts: TaskHistoryCounts;
  activeRunIds: string[];
}
const active = new Set(["blocked", "queued", "submitting", "running", "archiving", "cancel_requested"]);
const attention = new Set(["failed", "needs_attention"]);
export class TaskHistoryQueryError extends Error { readonly code = "INVALID_TASK_HISTORY_QUERY"; }
const compare = (a: Pick<WorkflowRunRecord, "createdAt" | "id">, b: Pick<WorkflowRunRecord, "createdAt" | "id">) =>
  b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

/** Query raw in-memory records first. Only the selected page is cloned. */
export function queryTaskHistoryPage(
  runs: Iterable<WorkflowRunRecord>, nodeRuns: Iterable<NodeRunRecord>, options: TaskHistoryQuery,
): TaskHistoryPageRecords {
  const filter = options.filter ?? "all", query = (options.query ?? "").trim().toLocaleLowerCase();
  const limit = options.limit ?? 30;
  if (!options.canvasId || !Number.isInteger(limit) || limit < 1 || limit > 100 || query.length > 200 ||
    !["all", "active", "attention", "succeeded"].includes(filter) || (options.runIds?.length ?? 0) > 50 || options.runIds && options.cursor)
    throw new TaskHistoryQueryError("任务历史查询参数无效");
  const scope = JSON.stringify([options.canvasId, filter, query]);
  let before: { createdAt: string; id: string } | undefined;
  if (options.cursor) {
    try {
      if (options.cursor.length > 2048) throw Error();
      const decoded: unknown = JSON.parse(Buffer.from(options.cursor, "base64url").toString("utf8"));
      if (!Array.isArray(decoded) || decoded.length !== 3 || decoded[0] !== scope ||
        typeof decoded[1] !== "string" || !Number.isFinite(Date.parse(decoded[1])) || typeof decoded[2] !== "string") throw Error();
      before = { createdAt: decoded[1], id: decoded[2] };
    } catch { throw new TaskHistoryQueryError("任务历史分页已失效，请重新读取"); }
  }
  const scoped = [...runs].filter(run => run.canvasId === options.canvasId).sort(compare);
  const counts = { all: scoped.length, active: 0, attention: 0, succeeded: 0 };
  const activeRunIds: string[] = [];
  for (const run of scoped) {
    if (active.has(run.status)) { counts.active++; activeRunIds.push(run.id); }
    if (attention.has(run.status)) counts.attention++;
    if (run.status === "succeeded") counts.succeeded++;
  }
  const scopedIds = new Set(scoped.map(run => run.id));
  const nodesByRun = new Map<string, NodeRunRecord[]>();
  for (const node of nodeRuns) if (scopedIds.has(node.workflowRunId)) {
    const nodes = nodesByRun.get(node.workflowRunId); if (nodes) nodes.push(node); else nodesByRun.set(node.workflowRunId, [node]);
  }
  const selectedIds = options.runIds ? new Set(options.runIds) : null;
  const matches = scoped.filter(run => {
    if (selectedIds && !selectedIds.has(run.id)) return false;
    if (filter === "active" && !active.has(run.status) || filter === "attention" && !attention.has(run.status) || filter === "succeeded" && run.status !== "succeeded") return false;
    if (!query) return true;
    const nodes = nodesByRun.get(run.id) ?? [];
    return `${run.id} ${nodes.map(node => `${node.nodeId} ${typeof node.inputJson.model === "string" ? node.inputJson.model : ""} ${typeof node.errorJson?.message === "string" ? node.errorJson.message : ""}`).join(" ")}`.toLocaleLowerCase().includes(query);
  });
  const remaining = before ? matches.filter(run => compare(run, before!) > 0) : matches;
  const page = remaining.slice(0, selectedIds ? 50 : limit);
  const last = page.at(-1);
  return { items: page.map(run => ({ run: structuredClone(run), nodes: structuredClone(nodesByRun.get(run.id) ?? []) })),
    nextCursor: !selectedIds && remaining.length > page.length && last ? Buffer.from(JSON.stringify([scope, last.createdAt, last.id])).toString("base64url") : null,
    total: matches.length, counts, activeRunIds };
}
