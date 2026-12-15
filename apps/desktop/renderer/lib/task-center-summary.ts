import { createHash } from "node:crypto";
import type { RunSnapshot } from "../components/types";
import type { TaskSummary } from "./task-center-data";
import { taskProgress } from "./response-progress";

export function taskSummary(snapshot: RunSnapshot): TaskSummary {
  const errors = snapshot.nodes.filter(node => node.errorJson?.message || ["failed", "needs_attention"].includes(node.status));
  const first = errors[0];
  const models = [...new Set(snapshot.nodes.flatMap(node => node.request?.model ? [node.request.model] : []))];
  const outputs = [...new Set(snapshot.nodes.flatMap(node => node.outputAssetIds))];
  const progress = ["queued", "running"].includes(snapshot.run.status) ? taskProgress(snapshot.nodes, snapshot.run.progress) : undefined;
  // Node progress/evidence can change while the parent run stays "running".
  // This bounded cache token is not an identity, security or billing checksum.
  const version = JSON.stringify([snapshot.run.updatedAt, snapshot.run.status, snapshot.run.progress, snapshot.run.providerProgressAt,
    snapshot.nodes.map(node => [node.id, node.status, node.updatedAt, node.progress, node.providerProgressAt,
    node.outputAssetIds, node.recoveryAction, node.taskEvidence, node.errorJson, node.request?.model, node.request?.submissionPhase, node.request?.submissionTimeline, node.request?.transfer])]);
  return { run: snapshot.run, revision: createHash("sha256").update(version).digest("hex"), nodeCount: snapshot.nodes.length, completedCount: snapshot.nodes.filter(node => node.status === "succeeded").length,
    models: models.slice(0, 8), modelCount: models.length, outputCount: outputs.length, outputAssetIds: outputs.slice(0, 8),
    ...(progress ? { progress } : {}),
    previewAssetId: snapshot.nodes.find(node => node.request?.operation?.startsWith("image.") && node.outputAssetIds.length)?.outputAssetIds[0],
    errorCount: errors.length,
    ...(first ? { firstError: { status: first.status, errorJson: first.errorJson, provider: first.request?.provider,
      supplier: first.request?.supplier, providerTaskStatus: first.taskEvidence?.status } } : {}) };
}
