import type { RunSnapshot } from "../../components/types";
import { TASK_ACTIVE_STATUSES } from "../../lib/task-center-data";
import { taskSummary } from "../../lib/task-center-summary";

/** Adapt only explicitly synthetic presentation fixtures to the summary API. */
export function taskHistoryFixture(values: readonly unknown[], params: URLSearchParams) {
  const snapshots = values as readonly RunSnapshot[];
  const ids = params.get("runIds")?.split(","), filter = params.get("filter") ?? "all", needle = params.get("q")?.toLocaleLowerCase();
  const filtered = snapshots.filter(item => (!ids || ids.includes(item.run.id)) &&
    (filter === "all" || filter === "active" && TASK_ACTIVE_STATUSES.has(item.run.status) || filter === "attention" && ["failed", "needs_attention"].includes(item.run.status) || item.run.status === filter) &&
    (!needle || `${item.run.id} ${item.nodes.map(node => `${node.nodeId} ${node.request?.model ?? ""} ${node.errorJson?.message ?? ""}`).join(" ")}`.toLocaleLowerCase().includes(needle)));
  const start = Number(params.get("cursor") ?? 0), limit = Number(params.get("limit") ?? 30), page = filtered.slice(start, start + limit);
  return { items: page.map(taskSummary), nextCursor: !ids && start + page.length < filtered.length ? String(start + page.length) : null, total: filtered.length,
    counts: { all: snapshots.length, active: snapshots.filter(item => TASK_ACTIVE_STATUSES.has(item.run.status)).length,
      attention: snapshots.filter(item => ["failed", "needs_attention"].includes(item.run.status)).length, succeeded: snapshots.filter(item => item.run.status === "succeeded").length },
    activeRunIds: snapshots.filter(item => TASK_ACTIVE_STATUSES.has(item.run.status)).map(item => item.run.id) };
}
