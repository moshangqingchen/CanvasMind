import { nodeVisualStatus } from "../../../lib/node-state-presentation";

export interface GenerationFeedback {
  phase: "running" | "done" | "failed" | "attention";
  message: string;
}

/** Read-only projection of the current task. A ready panel needs no extra row. */
export function generationFeedback(status?: string, disabled = false,
  evidence: Parameters<typeof nodeVisualStatus>[1] = {}): GenerationFeedback | null {
  const visual = nodeVisualStatus(status, evidence);
  if (visual === "queued") return { phase: "running", message: "任务已排队，等待开始" };
  if (visual === "running") return { phase: "running", message: status === "cancel_requested"
    ? "正在请求取消，等待原任务确认" : "正在处理任务" };
  if (visual === "awaiting_result" || status === "awaiting_result")
    return { phase: "attention", message: "结果待确认，请查看原任务" };
  if (visual === "needs_attention") return { phase: "attention", message: "任务需要处理，请查看任务提示" };
  if (visual === "succeeded") return { phase: "done", message: "生成完成" };
  if (visual === "failed") return { phase: "failed", message: "生成失败，请查看错误提示" };
  if (status === "cancelled") return { phase: "attention", message: "任务已取消，可查看原任务记录" };
  return disabled ? { phase: "attention", message: "请先检查运行条件" } : null;
}
