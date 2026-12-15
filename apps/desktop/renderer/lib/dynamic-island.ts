import type { CanvasNode, RunSnapshot } from "../components/types";
import type { CanvasRect } from "./canvas-usable-area";
import { generationPercent } from "./response-progress";
import { hasCompletedProviderResult, MISSING_OUTPUT_SLOT_CODE, type ResultRecoveryEvidence } from "./result-recovery";

export type IslandSaveState = "saved" | "pending" | "saving" | "error" | "conflict";
export interface IslandTask {
  id: string;
  nodeId: string;
  title: string;
  status: string;
  startedAt?: string;
  /** Run facts only; never the currently edited model/parameter quotation. */
  model?: string;
  finishedAt?: string;
  progress?: number;
  cost?: { kind: "actual" | "estimate"; amount: number; currency: string };
}
export const activeIslandStatuses = new Set(["blocked", "queued", "submitting", "running", "archiving", "cancel_requested"]);
// Inspection targets include recovery work; only status=failed is a failed task.
export const failedIslandStatuses = new Set(["failed", "needs_attention", "awaiting_result"]);
export const islandTaskLabels: Record<string, string> = {
  blocked: "等待上游", queued: "排队中", submitting: "正在提交", running: "生成中", archiving: "保存结果",
  cancel_requested: "取消中", cancelled: "已取消", succeeded: "已完成", failed: "失败", needs_attention: "需要处理", awaiting_result: "结果待取回",
};

export function islandProblemSummary(tasks: readonly IslandTask[]): string | undefined {
  const count = (status: string) => tasks.filter(task => task.status === status).length;
  const parts = [
    count("failed") ? `${count("failed")} 个任务失败` : "",
    count("needs_attention") ? `${count("needs_attention")} 个任务待处理` : "",
    count("awaiting_result") ? `${count("awaiting_result")} 个结果待取回` : "",
  ].filter(Boolean);
  return parts.length ? `${parts.join("、")} · 查看` : undefined;
}

function resultTaskStatus(status: string, evidence: ResultRecoveryEvidence, hasOutput: boolean): string {
  if (evidence.errorCode === MISSING_OUTPUT_SLOT_CODE) return "failed";
  return ["failed", "needs_attention", "cancelled"].includes(status) && hasCompletedProviderResult(evidence)
    ? hasOutput ? "succeeded" : "awaiting_result"
    : status;
}

function taskPriority(status: string): number {
  return activeIslandStatuses.has(status) ? 4 : status === "failed" ? 3
    : status === "awaiting_result" ? 2 : status === "needs_attention" ? 1 : 0;
}

/** A temporary feedback popup must not shrink the canvas's persistent fit area. */
export function islandCanvasBounds(rect: CanvasRect): CanvasRect {
  return { left: rect.left, right: rect.right, top: rect.top, bottom: Math.min(rect.bottom, rect.top + 44) };
}

/** A small view of tasks already reconciled into this canvas. No requests or history cache. */
export function collectIslandTasks(
  nodes: readonly CanvasNode[],
  statuses: ReadonlyMap<string, string>,
  presentation: ReadonlyMap<string, { startedAt: string; error?: { code?: string } }>,
  snapshots: ReadonlyMap<string, RunSnapshot>,
): IslandTask[] {
  const byNode = new Map(nodes.map(node => [node.id, node]));
  const tasks = new Map<string, IslandTask>();
  const representedSources = new Set<string>();
  for (const node of nodes) {
    const data = node.data;
    if (!data.generatedResult || node.hidden) continue;
    const sourceId = data.generatedFromNodeId;
    const runId = data.generatedFromRunId ?? data.generatedPendingRequestId ?? node.id;
    const key = `${runId}:${sourceId ?? node.id}`;
    const source = sourceId ? byNode.get(sourceId) : undefined;
    const snapshot = data.generatedFromRunId ? snapshots.get(data.generatedFromRunId) : undefined;
    const runNode = snapshot?.nodes.find(item => item.nodeId === sourceId);
    const recordedStatus = runNode?.status ?? data.generatedStatus;
    if (!recordedStatus) continue;
    const errorCode = typeof data.generatedError === "object" ? data.generatedError?.code : undefined;
    const status = resultTaskStatus(recordedStatus, {
      errorCode: errorCode ?? runNode?.errorJson?.code,
      providerTaskStatus: runNode?.taskEvidence?.status ?? data.generatedDetails?.taskEvidence?.status,
      recoveryAction: runNode?.recoveryAction ?? data.generatedRecoveryAction,
    }, Boolean(data.assetId || runNode?.outputAssetIds[data.generatedOutputIndex ?? 0]));
    const startedAt = snapshot?.run.createdAt ?? data.generatedCreatedAt;
    if (sourceId && (!presentation.get(sourceId)?.startedAt || !startedAt || presentation.get(sourceId)!.startedAt <= startedAt)) representedSources.add(sourceId);
    const previous = tasks.get(key);
    // Output cards from one generation are one task. Preserve an active or failed sibling.
    if (!previous || taskPriority(status) > taskPriority(previous.status)) {
      const model = runNode?.request?.model ?? data.generatedModel;
      const finishedAt = data.generatedDetails?.finishedAt;
      const progress = generationPercent(runNode ?? { status, progress: data.runProgress });
      tasks.set(key, { id: key, nodeId: node.id, title: source?.data.label || data.label, status, startedAt,
        ...(progress !== undefined ? { progress } : {}),
        ...(model ? { model } : {}), ...(finishedAt ? { finishedAt } : {}) });
    }
  }
  for (const node of nodes) {
    if (node.hidden || node.data.generatedResult || !node.data.nodeType?.endsWith("-generation") || representedSources.has(node.id)) continue;
    const recordedStatus = statuses.get(node.id);
    if (!recordedStatus) continue;
    const startedAt = presentation.get(node.id)?.startedAt;
    const status = resultTaskStatus(recordedStatus, { errorCode: presentation.get(node.id)?.error?.code },
      Boolean(node.data.lastOutputAssetIds?.length && startedAt && node.data.lastOutputCreatedAt === startedAt));
    const progress = generationPercent({ status, progress: node.data.runProgress });
    tasks.set(`${node.id}:${startedAt ?? "current"}`, { id: `${node.id}:${startedAt ?? "current"}`, nodeId: node.id, title: node.data.label, status, startedAt,
      ...(progress !== undefined ? { progress } : {}) });
  }
  return [...tasks.values()];
}

export function islandTaskTransition(previous: readonly IslandTask[], current: readonly IslandTask[]) {
  const old = new Map(previous.map(task => [task.id, task.status]));
  return {
    started: current.some(task => activeIslandStatuses.has(task.status) && !activeIslandStatuses.has(old.get(task.id) ?? "")),
    completed: current.some(task => task.status === "succeeded" && (activeIslandStatuses.has(old.get(task.id) ?? "") || old.get(task.id) === "awaiting_result")),
  };
}

export function islandElapsed(tasks: readonly IslandTask[], now: number) {
  const times = tasks.filter(task => activeIslandStatuses.has(task.status)).map(task => Date.parse(task.startedAt ?? "")).filter(Number.isFinite);
  if (!times.length) return undefined;
  const seconds = Math.max(0, Math.floor((now - Math.min(...times)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function islandKnownProgress(tasks: readonly IslandTask[]): number | undefined {
  if (!tasks.length || tasks.some(task => typeof task.progress !== "number" || !Number.isFinite(task.progress) || task.progress < 0 || task.progress > 100)) return undefined;
  return tasks.reduce((total, task) => total + task.progress!, 0) / tasks.length;
}

export function islandCompletedDuration(tasks: readonly IslandTask[]): string | undefined {
  const dates = tasks.map(task => ({ start: Date.parse(task.startedAt ?? ""), end: Date.parse(task.finishedAt ?? "") }));
  if (!dates.length || dates.some(({ start, end }) => !Number.isFinite(start) || !Number.isFinite(end) || end < start)) return undefined;
  const seconds = (Math.max(...dates.map(date => date.end)) - Math.min(...dates.map(date => date.start))) / 1000;
  return seconds < 60 ? `${Number(seconds.toFixed(1))} 秒` : `${Math.floor(seconds / 60)} 分 ${Math.floor(seconds % 60)} 秒`;
}

export function islandCostText(tasks: readonly IslandTask[]): string | undefined {
  const first = tasks[0]?.cost;
  if (!first || tasks.some(task => !task.cost || task.cost.currency !== first.currency || task.cost.kind !== first.kind || !Number.isFinite(task.cost.amount) || task.cost.amount < 0)) return undefined;
  const amount = tasks.reduce((total, task) => total + task.cost!.amount, 0);
  const number = amount.toLocaleString("zh-CN", { maximumFractionDigits: 8 });
  const symbol = first.currency === "CNY" ? "¥" : first.currency === "USD" ? "$" : "";
  return `${first.kind === "actual" ? "实扣" : "预计"} ${symbol}${number}${symbol ? "" : ` ${first.currency}`}`;
}
