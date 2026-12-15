import { z } from "zod";
import { parseRouteIdentifier, searchParamsToObject, validationError } from "../../../../lib/api-validation";
import { inlineRecoveryReady, publicRunSnapshot, repository } from "../../../../lib/server";
import { taskSummary } from "../../../../lib/task-center-summary";

const schema = z.object({ canvasId: z.string(), limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().max(2048).optional(), filter: z.enum(["all", "active", "attention", "succeeded"]).optional(),
  q: z.string().max(200).optional(), runIds: z.string().max(6500).optional() }).strict();

/** Local saved history only. No run recovery, supplier polling or other writes. */
export async function GET(request: Request) {
  const parsed = schema.safeParse(searchParamsToObject(new URL(request.url).searchParams));
  if (!parsed.success) return validationError(parsed.error, "任务历史查询参数无效");
  const id = parseRouteIdentifier(parsed.data.canvasId, "画布 ID"); if (!id.success) return id.response;
  const runIds = parsed.data.runIds === undefined ? undefined : [...new Set(parsed.data.runIds.split(",").filter(Boolean))];
  if (runIds && (!runIds.length || runIds.length > 50 || runIds.some(value => !parseRouteIdentifier(value, "运行 ID").success)) || runIds && parsed.data.cursor)
    return Response.json({ error: "任务历史查询参数无效" }, { status: 400 });
  try {
    await inlineRecoveryReady;
    const page = await repository.listTaskHistoryPage({ canvasId: id.data, limit: parsed.data.limit,
      cursor: parsed.data.cursor, filter: parsed.data.filter, query: parsed.data.q, runIds });
    return Response.json({ ...page, items: page.items.flatMap(item => {
      const snapshot = publicRunSnapshot(item); return snapshot ? [taskSummary(snapshot)] : [];
    }) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    // Cursor failures are user-recoverable and must never restart a task.
    if (error instanceof Error && "code" in error && error.code === "INVALID_TASK_HISTORY_QUERY") return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
