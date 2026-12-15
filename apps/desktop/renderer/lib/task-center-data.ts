import type { RunSnapshot } from "../components/types";
import type { TaskProgress } from "./response-progress";

export type TaskHistoryFilter = "all" | "active" | "attention" | "succeeded";
export const TASK_ACTIVE_STATUSES = new Set(["blocked", "queued", "submitting", "running", "archiving", "cancel_requested"]);
export interface TaskSummary {
  run: RunSnapshot["run"];
  revision: string;
  nodeCount: number;
  completedCount: number;
  progress?: TaskProgress;
  models: string[];
  modelCount: number;
  outputCount: number;
  outputAssetIds: string[];
  previewAssetId?: string;
  errorCount: number;
  firstError?: {
    status: string;
    errorJson: RunSnapshot["nodes"][number]["errorJson"];
    provider?: string;
    supplier?: string;
    providerTaskStatus?: string;
  };
}
export interface TaskHistoryPage {
  items: TaskSummary[];
  nextCursor: string | null;
  total: number;
  counts: { all: number; active: number; attention: number; succeeded: number };
  activeRunIds: string[];
}
export const taskSummaryRevision = (item: TaskSummary) => item.revision;
export function mergeTaskSummaries(previous: readonly TaskSummary[], incoming: readonly TaskSummary[]): TaskSummary[] {
  const merged = new Map(previous.map(item => [item.run.id, item]));
  for (const item of incoming) merged.set(item.run.id, item);
  return [...merged.values()].sort((a, b) => b.run.createdAt.localeCompare(a.run.createdAt) || b.run.id.localeCompare(a.run.id));
}
