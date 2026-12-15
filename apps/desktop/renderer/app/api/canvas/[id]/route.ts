import { CanvasAssetReferenceError, CanvasRevisionConflictError } from "@super-canvas/db";
import { isDeepStrictEqual } from "node:util";
import {
  UpdateCanvasRequestSchema,
  UpdateCanvasViewportSchema,
  graphValidationError,
  parseJsonRequest,
  parseRouteIdentifier,
  validateCanvasGraphSemantics,
} from "../../../../lib/api-validation";
import { repository, jsonError, safeJsonObject } from "../../../../lib/server";
import { projectCoordinator, ProjectMutationError } from "../../../../lib/project-coordinator";

export async function GET(
  _: Request,
  context: { params: Promise<{ id: string }> },
) {
  const params = await context.params;
  const parsedId = parseRouteIdentifier(params.id, "画布 ID");
  if (!parsedId.success) return parsedId.response;
  const id = parsedId.data;
  const canvas = await repository.getCanvas(id);
  return canvas && !canvas.creativeThread ? Response.json(canvas) : jsonError("画布不存在", 404);
}

/** A viewport change never creates a canvas, saves a graph, or advances its revision. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = parseRouteIdentifier((await context.params).id, "画布 ID");
  if (!id.success) return id.response;
  const parsed = await parseJsonRequest(request, UpdateCanvasViewportSchema);
  if (!parsed.success) return parsed.response;
  try {
    if (!await repository.saveCanvasViewport({ id: id.data, ...parsed.data })) return jsonError("画布不存在", 404);
    return Response.json({ id: id.data, revision: parsed.data.expectedRevision });
  } catch (error) {
    if (error instanceof CanvasRevisionConflictError)
      return Response.json({ code: error.code, currentRevision: error.currentRevision }, { status: 409 });
    return jsonError("画布视图位置保存失败", 500);
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const params = await context.params;
  const parsedId = parseRouteIdentifier(params.id, "画布 ID");
  if (!parsedId.success) return parsedId.response;
  const parsed = await parseJsonRequest(request, UpdateCanvasRequestSchema);
  if (!parsed.success) return parsed.response;

  const graphIssues = validateCanvasGraphSemantics(parsed.data.graph);
  if (graphIssues.length > 0) return graphValidationError(graphIssues);

  try {
    const canvas = await projectCoordinator(repository).saveCanvas({
      id: parsedId.data,
      title: parsed.data.title,
      graph: safeJsonObject(parsed.data.graph),
      reason: "autosave",
      expectedRevision: parsed.data.expectedRevision,
    });
    return Response.json(canvas);
  } catch (error) {
    if (error instanceof CanvasAssetReferenceError || (error instanceof Error && "code" in error && error.code === "CANVAS_ASSET_ROLLBACK_CLEANED"))
      return Response.json({ error: error.message, code: "CANVAS_ASSET_ROLLBACK_CLEANED" }, { status: 409 });
    if (error instanceof ProjectMutationError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
    // The persistent development repository can outlive a hot-reloaded module.
    // Preserve the typed error contract even when its class identity changes.
    if (error instanceof CanvasRevisionConflictError || (
      error instanceof Error && "code" in error && error.code === "CANVAS_REVISION_CONFLICT" &&
      "expectedRevision" in error && Number.isSafeInteger(error.expectedRevision) &&
      "currentRevision" in error && Number.isSafeInteger(error.currentRevision)
    )) {
      let currentRevision = error.currentRevision;
      try {
        let current = await repository.getCanvas(parsedId.data);
        const matchesRequestedSave = (canvas: typeof current): boolean => Boolean(
          canvas && !canvas.creativeThread && parsed.data.expectedRevision !== undefined &&
          parsed.data.expectedRevision < canvas.revision &&
          (parsed.data.title === undefined || parsed.data.title === canvas.title) &&
          isDeepStrictEqual(parsed.data.graph, canvas.graph),
        );
        if (matchesRequestedSave(current)) {
          // A save may have committed before its response was lost. File-backed
          // repositories can also retain a failed disk write in memory, so a
          // matching graph alone is insufficient proof of a durable save.
          await repository.flush?.();
          current = await repository.getCanvas(parsedId.data);
          if (matchesRequestedSave(current)) return Response.json(current);
        }
        currentRevision = current?.revision ?? currentRevision;
      } catch {
        return jsonError("画布保存失败", 500);
      }
      return Response.json(
        {
          error: "画布已在其他位置更新，请先处理版本冲突",
          code: error.code,
          currentRevision,
        },
        { status: 409 },
      );
    }
    return jsonError("画布保存失败", 500);
  }
}
