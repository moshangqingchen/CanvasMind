import { runFingerprint, type WorkflowGraph } from "@super-canvas/core";
import type { CreativeDraft } from "../components/creative-composer";
import type { RunSnapshot } from "../components/types";
import { createRun, fetchVisibleRuns } from "./client-api";
import { forgetSubmission, readSubmissions, rememberSubmission } from "./submission-journal";
import { prepareCreativeWorkflow } from "./creative-workflow";
import { creativeIntentDigest } from "./creative-duplicate";
import type { CreativeThread, CreativeThreadSummary } from "./creative-thread";

const endpoint = "/api/creative/threads";
async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "无法读取生成对话");
  return data as T;
}

export async function listThreads() {
  return (await read<{ threads: CreativeThreadSummary[] }>(endpoint)).threads;
}

export async function readThread(id: string, query: Record<string, string> = { limit: "24" }) {
  const thread = await read<CreativeThread>(endpoint + "?" + new URLSearchParams({ id, ...query }));
  if (thread.id !== id) throw new Error("对话已切换，请重新打开。");
  // Lost responses are reconciled by original request identity only.
  const seen = new Set(thread.turns.map(turn => turn.snapshot.run.clientRequestId));
  for (const item of readSubmissions(id)) if (seen.has(item.requestId)) forgetSubmission(id, item.requestId);
  return thread;
}

export async function readThreadChanges(thread: CreativeThread) {
  const after = thread.turns.at(-1)?.snapshot.run.id;
  const active = thread.turns.filter(({snapshot}) => activeStatus(snapshot.run.status))
    .map(({snapshot}) => snapshot.run.id);
  // Unusual legacy IDs and very large active sets use the complete read.
  if (!after || active.length > 40 || active.some(id => id.includes(","))) return readThread(thread.id, {});
  const changes = await readThread(thread.id, { after, watch: active.join(",") });
  if (changes.revision < thread.revision) return changes;
  const delta = new Map(changes.turns.map(t => [t.snapshot.run.id, t]));
  if (active.some(id => !delta.has(id))) throw new Error("运行状态暂未同步，正在重新读取。");
  const turns = thread.turns.map(old => {
    const next = delta.get(old.snapshot.run.id);
    delta.delete(old.snapshot.run.id);
    return next ?? old;
  });
  return { ...thread, title: changes.title, revision: changes.revision, turns: [...turns, ...delta.values()] };
}

export function activeStatus(status: string) {
  return !["succeeded", "failed", "cancelled", "needs_attention"].includes(status);
}

export function threadHasActiveRuns(thread: CreativeThread) {
  return thread.turns.some(({ snapshot }) => activeStatus(snapshot.run.status));
}

export async function submitCreativeTurn(draft: CreativeDraft, thread: CreativeThread, onSaved: (revision: number) => void) {
  if (!draft.connectionId || !draft.modelId) throw new Error("请选择生成模型。");
  const { id, title, revision } = thread;
  const { graph } = await prepareCreativeWorkflow(draft, "generate");
  const fingerprint = runFingerprint(graph as unknown as WorkflowGraph, { scope: "all" });
  const saved = await read<{ id: string; revision: number }>(endpoint, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, title, graph, expectedRevision: revision }),
  });
  if (saved.id !== id || !(saved.revision > revision)) throw new Error("对话保存失败，尚未提交生成。");
  onSaved(saved.revision);
  const clientRequestId = crypto.randomUUID();
  // If the app closes mid-submit, the next launch can find this exact request.
  rememberSubmission(id, clientRequestId, [], await creativeIntentDigest(draft));
  let snapshot: RunSnapshot | undefined;
  try {
    snapshot = await createRun({ canvasId: id, clientRequestId, expectedRevision: saved.revision,
      scope: "all", runFingerprint: fingerprint });
    if (!snapshot?.run?.id || snapshot.run.canvasId !== id || snapshot.run.clientRequestId !== clientRequestId)
      throw new TypeError("没有取得原任务");
  } catch (error) {
    if (!(error instanceof TypeError)) {
      forgetSubmission(id, clientRequestId);
      throw error;
    }
    const matches = await fetchVisibleRuns(id, [], [clientRequestId]).catch(() => []);
    snapshot = matches.find(value => value.run.canvasId === id && value.run.clientRequestId === clientRequestId);
    if (!snapshot) throw new Error("提交结果暂时未知。请核对原任务和扣费记录，避免重复生成。");
  }
  try { forgetSubmission(id, clientRequestId); } catch { /* A subsequent history read reconciles it. */ }
  return snapshot;
}
