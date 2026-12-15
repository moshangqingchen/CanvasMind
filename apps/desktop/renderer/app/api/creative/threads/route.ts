import { z } from "zod";
import { CanvasAssetReferenceError, CanvasRevisionConflictError, isCreativeThreadId } from "@super-canvas/db";
import {
  CanvasGraphSchema, SafeJsonObjectSchema, graphValidationError, parseJsonRequest,
  searchParamsToObject, validateCanvasGraphSemantics,
} from "../../../../lib/api-validation";
import { creativeGraph, creativeThreadSummaries, creativeTurn } from "../../../../lib/creative-thread-history";
import { inlineRecoveryReady, jsonError, redactPublicText, repository } from "../../../../lib/server";

const threadId = z.string().refine(isCreativeThreadId);
const key = z.string().min(1).max(160);
const query = z.object({
  id: threadId.optional(), limit: z.coerce.number().int().min(1).max(80).optional(),
  before: key.optional(), after: key.optional(), turn: key.optional(),
  watch: z.string().max(8000).optional(),
}).strict().refine(q => (q.id || Object.keys(q).length === 0) &&
  [q.before, q.after, q.turn].filter(Boolean).length <= 1 && (!q.watch || q.after));
const save = z.object({
  id: threadId,
  title: z.string().min(1).max(160),
  graph: CanvasGraphSchema,
  expectedRevision: z.number().int().nonnegative().safe(),
}).strict();
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const parsed = query.safeParse(searchParamsToObject(new URL(request.url).searchParams));
  if (!parsed.success) return jsonError("对话查询参数无效", 400);
  try {
    const { id } = parsed.data;
    if (!id) return Response.json({ threads: await creativeThreadSummaries() }, { headers });
    await inlineRecoveryReady;
    const canvas = await repository.getCanvas(id);
    if (!canvas?.creativeThread) return jsonError("对话不存在", 404);
    const { limit, before, after, turn, watch } = parsed.data;
    // A stable sort preserves insertion order for simultaneous runs. Never
    // clone the private graphs of old turns merely to find a cursor.
    const rows = (await repository.listRunHeaders(id)).sort((a,b) => a.createdAt.localeCompare(b.createdAt));
    const cursor = before ?? after ?? turn;
    const offset = cursor ? rows.findIndex(row => row.id === cursor) : rows.length;
    if (offset < 0) return jsonError("这条生成记录已不可用，请重新读取对话", 404);
    const start = Math.max(0, offset - (limit ?? offset));
    const watched = new Set(watch?.split(",") ?? []);
    const selected = turn ? rows.slice(offset, offset + 1)
      : after ? rows.filter((row, index) => index > offset || watched.has(row.id))
      : rows.slice(start, offset);
    const turns = await Promise.all(selected.map(async row => {
      const run = await repository.getRun(row.id);
      return run?.canvasId === id ? creativeTurn(run) : null;
    }));
    if (turns.includes(null)) return jsonError("对话中的生成记录无法读取", 500);
    const more = !turn && !after && start > 0;
    return Response.json({ id, title: redactPublicText(canvas.title), revision: canvas.revision, turns,
      ...(more ? { before: rows[start]!.id, hasEarlierAttention: rows.slice(0,start).some(row =>
        !["succeeded", "failed", "cancelled"].includes(row.status)) } : {}) }, { headers });
  } catch {
    return jsonError("生成对话读取失败", 500);
  }
}

export async function POST(request: Request) {
  const parsed = await parseJsonRequest(request, save);
  if (!parsed.success) return parsed.response;
  const { id, graph, title, expectedRevision } = parsed.data;
  const issues = validateCanvasGraphSemantics(graph);
  if (issues.length) return graphValidationError(issues);
  if (graph.nodes.some(node => node.data?.__runtimeConnection !== undefined) || !SafeJsonObjectSchema.safeParse(graph).success)
    return jsonError("对话工作流包含无效配置", 422);
  const input = creativeGraph(graph);
  if (!input) return jsonError("每轮对话需要一个图片或视频生成节点及对应的提示词或参考素材", 422);
  try {
    const current = await repository.getCanvas(id);
    if (current && !current.creativeThread || !current && expectedRevision !== 0) return jsonError("对话不存在", 404);
    if (current && (expectedRevision === 0 || current.revision !== expectedRevision))
      throw new CanvasRevisionConflictError(expectedRevision, current.revision);
    const assets = await Promise.all(input.assetIds.map(assetId => repository.getAsset(assetId)));
    if (assets.some(asset => !asset || asset.deleted || asset.kind === "text" || asset.metadata.purpose === "supplier-verification"))
      return jsonError("参考素材不可用，请重新选择", 422);
    // No project directory or provider call here. The existing /api/runs
    // preflight consumes this exact revision in a separate, explicit request.
    const saved = await repository.saveCanvas({ id, creativeThread: true, graph, expectedRevision,
      title: current?.title ?? title, reason: "creative-thread" });
    return Response.json({ id: saved.id, revision: saved.revision }, { headers });
  } catch (error) {
    if (error instanceof CanvasRevisionConflictError || error instanceof Error && "code" in error &&
        error.code === "CANVAS_REVISION_CONFLICT" && "currentRevision" in error) {
      return Response.json({ error: "对话已更新，请重新打开后再生成", code: error.code, currentRevision: error.currentRevision }, { status: 409 });
    }
    if (error instanceof CanvasAssetReferenceError || error instanceof Error && "code" in error && error.code === "CANVAS_ASSET_ROLLBACK_CLEANED")
      return jsonError("参考素材已被清理，请重新导入", 409);
    return jsonError("对话保存失败，尚未提交生成", 500);
  }
}
