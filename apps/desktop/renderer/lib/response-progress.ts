import type { ProviderTransfer } from "@super-canvas/providers";
import type { CanvasNodeData, RunSnapshot } from "../components/types";
import { pendingQueue } from "./pending-run-reconciliation";
import { resultFileSize } from "./result-provenance";

export type TaskProgress =
  | { queue: NonNullable<ReturnType<typeof pendingQueue>> }
  | { percent: number; multiple?: boolean }
  | { phase: "archiving" | "downloading" | "cloud_saving" | "receiving" }
  | { transfer: ProviderTransfer; multiple?: boolean };

type ProgressNode = Pick<RunSnapshot["nodes"][number], "status" | "taskEvidence" | "request" | "progress">;

function resultPhase(node: ProgressNode) {
  if (node.status === "archiving") return "archiving";
  const phase = node.request?.submissionPhase;
  if (phase === "downloading" || phase === "cloud_saving" || phase === "receiving") return phase;
}

/** A percentage is a supplier reading, never evidence of a completed or saved result. */
export function generationPercent(node: ProgressNode, fallback?: number) {
  if (!["running", "submitting"].includes(node.status) || resultPhase(node) || node.request?.transfer ||
      pendingQueue(node.status, node.request?.submissionPhase, node.taskEvidence?.status) ||
      (node.taskEvidence?.status && node.taskEvidence.status !== "running")) return;
  const value = node.progress ?? fallback;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

export function taskProgressLabel(progress: TaskProgress | undefined) {
  if (!progress) return;
  if ("phase" in progress) return {
    archiving: "保存中", downloading: "取回中", cloud_saving: "云端保存", receiving: "接收中",
  }[progress.phase];
  return "queue" in progress ? "排队中" : "percent" in progress ? "生成中" : "接收中";
}

/** Show one response, never a sum of unrelated requests or an inferred generation percentage. */
export function taskProgress(nodes: readonly ProgressNode[], fallback?: number): TaskProgress | undefined {
  const active = nodes.filter(node => ["queued", "running", "submitting", "archiving"].includes(node.status));
  const receiving = active.filter(node => node.request?.transfer);
  const transfer = receiving[0]?.request?.transfer;
  if (transfer) return { transfer, ...(receiving.length > 1 ? { multiple: true } : {}) };
  for (const node of active) {
    const percent = generationPercent(node, active.length === 1 ? fallback : undefined);
    if (percent !== undefined) return { percent, ...(active.length > 1 ? { multiple: true } : {}) };
  }
  const phase = active[0] && resultPhase(active[0]);
  if (phase && active.every(node => resultPhase(node) === phase)) return { phase };
  const queues = active.map(node => pendingQueue(node.status, node.request?.submissionPhase, node.taskEvidence?.status));
  const queue = queues[0];
  return queue && queues.every(value => value === queue) ? { queue } : undefined;
}

export function responseProgress(transfer: ProviderTransfer) {
  const { receivedBytes, totalBytes, bytesPerSecond, sampledAt, lastByteAt, startedAt } = transfer;
  const knownTotal = totalBytes && totalBytes >= receivedBytes && Number.isFinite(totalBytes) ? totalBytes : undefined;
  // Use the reading's own clock. A slow UI refresh isn't evidence of a stalled response.
  const idleSeconds = Math.floor((Date.parse(sampledAt) - Date.parse(lastByteAt ?? startedAt)) / 1000);
  const percent = knownTotal ? Math.floor(receivedBytes * 100 / knownTotal) : undefined;
  return {
    amount: resultFileSize(receivedBytes) + (knownTotal ? " / " + resultFileSize(knownTotal) : ""),
    speed: resultFileSize(bytesPerSecond) + "/s",
    percent,
    idleSeconds: idleSeconds >= 30 && percent !== 100 ? idleSeconds : undefined,
  };
}

type Reading = Pick<CanvasNodeData, "runProgress" | "runTransfer">;
export type CanvasReadings = ReadonlyMap<string, ReadonlyMap<string, Reading>>;

/** A source can have multiple runs in flight. Keep meter ticks out of the saved graph. */
export function updateCanvasReadings(current: CanvasReadings, snapshot: RunSnapshot): CanvasReadings {
  const { id, status } = snapshot.run;
  const active = new Map<string, Reading>();
  if (status === "running" || status === "queued") {
    for (const node of snapshot.nodes) {
      if (node.status !== "running" && node.status !== "submitting") continue;
      if (node.request?.transfer) active.set(node.nodeId, { runTransfer: node.request.transfer });
      else {
        const percent = generationPercent(node);
        if (percent !== undefined) active.set(node.nodeId, { runProgress: percent });
      }
    }
  }
  if (!active.size && !current.has(id)) return current;
  const next = new Map(current);
  if (active.size) next.set(id, active); else next.delete(id);
  return next;
}
