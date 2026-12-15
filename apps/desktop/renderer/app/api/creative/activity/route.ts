import { getProviderTransfer } from "@super-canvas/providers";
import { taskProgress } from "../../../../lib/response-progress";
import { inlineRecoveryReady, jsonError, publicProviderProgress, publicTaskEvidence, redactPublicText, repository } from "../../../../lib/server";

// Read only the indexed nodes for active tasks. Keep the graph, task IDs and
// other request fields off this list, including on the live polling path.
async function readProgress(runId: string) {
  const nodes = await repository.listNodeRuns(runId);
  return taskProgress(nodes.map(node => {
    const phase = node.inputJson.submissionPhase;
    const receiving = phase === "receiving" && (node.status === "running" || node.status === "submitting");
    return {
      status: node.status,
      ...publicProviderProgress(node),
      taskEvidence: publicTaskEvidence(node),
      request: {
        submissionPhase: typeof phase === "string" ? phase : undefined,
        transfer: receiving ? getProviderTransfer(node.id) : undefined,
      },
    };
  }));
}

/** The activity list needs no prompts, connection data or provider payloads. */
export async function GET() {
  try {
    await inlineRecoveryReady;
    const rows = await repository.listActivityHeaders();
    const tasks = rows.flatMap(owner => {
      const type = owner.creativeThread ? "thread" : "canvas";
      const title = redactPublicText(owner.title);
      return owner.runs.map(({ id, status, createdAt }) =>
        ({ id, owner: owner.id, type, title, status, createdAt }));
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    await Promise.all(tasks.filter(task => task.status === "running" || task.status === "queued").map(async task => {
      const progress = await readProgress(task.id);
      if (progress) Object.assign(task, { progress });
    }));
    return Response.json({ tasks }, { headers: { "Cache-Control": "no-store" } });
  } catch { return jsonError("任务列表读取失败", 500); }
}
