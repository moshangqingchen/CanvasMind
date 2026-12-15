import { beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasAssetReferenceError, CanvasRevisionConflictError } from "@super-canvas/db";

const mocks = vi.hoisted(() => ({
  repository: {
    getCanvas: vi.fn(),
    listCanvases: vi.fn(),
    listCanvasTitles: vi.fn(),
    saveCanvas: vi.fn(),
    saveCanvasViewport: vi.fn(),
    flush: vi.fn(),
  },
}));

vi.mock("../../../../lib/server", () => ({
  repository: mocks.repository,
  jsonError(message: string, status = 400) {
    return Response.json({ error: message }, { status });
  },
  safeJsonObject(value: unknown) {
    return value as Record<string, unknown>;
  },
}));

import { PATCH, PUT } from "./route";
import { ProjectMutationError } from "../../../../lib/project-coordinator";

const graph = {
  schemaVersion: 1,
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
};

function request(expectedRevision?: number) {
  return new Request("http://localhost/api/canvas/canvas-1", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ graph, expectedRevision }),
  });
}

const context = { params: Promise.resolve({ id: "canvas-1" }) };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.repository.listCanvases.mockResolvedValue([{ id: "canvas-1", title: "Canvas", graph, revision: 8 }]);
  mocks.repository.listCanvasTitles.mockResolvedValue([{ id: "canvas-1", title: "Canvas" }]);
  mocks.repository.getCanvas.mockResolvedValue({ id: "canvas-1", title: "Canvas", graph, revision: 8 });
});

describe("PATCH /api/canvas/[id]", () => {
  const patch = (body: unknown) => PATCH(new Request("http://localhost/api/canvas/canvas-1", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }), context);
  const payload = { viewport: graph.viewport, expectedRevision: 8 };
  it("writes only a checked position with no graph reads or edits", async () => {
    mocks.repository.saveCanvasViewport.mockResolvedValue(true);
    const response = await patch(payload);
    expect(await response.json()).toEqual({ id: "canvas-1", revision: 8 });
    expect(mocks.repository.saveCanvasViewport).toHaveBeenCalledWith({ id: "canvas-1", ...payload });
    expect(mocks.repository.getCanvas).not.toHaveBeenCalled();
    expect(mocks.repository.saveCanvas).not.toHaveBeenCalled();
  });
  it("rejects stale positions, missing projects and malformed patches", async () => {
    mocks.repository.saveCanvasViewport.mockRejectedValueOnce(new CanvasRevisionConflictError(8, 9)).mockResolvedValue(false);
    expect((await patch(payload)).status).toBe(409);
    expect((await patch(payload)).status).toBe(404);
    for (const invalid of [{ ...payload, graph }, { viewport: graph.viewport }, { ...payload, viewport: { ...graph.viewport, zoom: 0 } }])
      expect((await patch(invalid)).ok).toBe(false);
    expect(mocks.repository.saveCanvasViewport).toHaveBeenCalledTimes(2);
  });
});

describe("PUT /api/canvas/[id]", () => {
  it("returns a non-retryable typed rejection for rollback-cleaned asset references", async () => {
    mocks.repository.saveCanvas.mockRejectedValue(new CanvasAssetReferenceError("removed"));
    const response = await PUT(request(8), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "CANVAS_ASSET_ROLLBACK_CLEANED", error: expect.stringContaining("请重新导入原素材") });
    expect(mocks.repository.saveCanvas).toHaveBeenCalledOnce();
  });
  it("returns a typed name conflict before saving an import", async () => {
    mocks.repository.listCanvasTitles.mockResolvedValue([{ id: "canvas-1", title: "Canvas" }, { id: "other", title: "Occupied" }]);
    const response = await PUT(new Request("http://localhost/api/canvas/canvas-1", { method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Occupied", graph, expectedRevision: 8 }) }), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PROJECT_NAME_CONFLICT" });
    expect(mocks.repository.saveCanvas).not.toHaveBeenCalled();
  });
  it("preserves the unknown rename-pending code", async () => {
    mocks.repository.saveCanvas.mockRejectedValue(new ProjectMutationError("待恢复", 409, "PROJECT_RENAME_PENDING"));
    const response = await PUT(request(8), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "待恢复", code: "PROJECT_RENAME_PENDING" });
  });
  it("acknowledges a repeated save after its first response was lost without incrementing revision", async () => {
    const saved = { id: "canvas-1", title: "Canvas", graph: {
      viewport: { zoom: 1, y: 0, x: 0 }, edges: [], nodes: [], schemaVersion: 1,
    }, revision: 8 };
    mocks.repository.saveCanvas.mockRejectedValue(new CanvasRevisionConflictError(7, 8));
    mocks.repository.getCanvas.mockResolvedValue(saved);
    mocks.repository.flush.mockResolvedValue(undefined);

    const response = await PUT(request(7), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(saved);
    expect(mocks.repository.flush).toHaveBeenCalledOnce();
    expect(mocks.repository.saveCanvas).toHaveBeenCalledOnce();
  });

  it("never acknowledges a matching in-memory graph when the durability check fails", async () => {
    mocks.repository.saveCanvas.mockRejectedValue(new CanvasRevisionConflictError(7, 8));
    mocks.repository.getCanvas.mockResolvedValue({ id: "canvas-1", title: "Canvas", graph, revision: 8 });
    mocks.repository.flush.mockRejectedValue(new Error("disk full"));
    expect((await PUT(request(7), context)).status).toBe(500);
  });

  it("preserves a genuine conflict if the graph changes during the durability check", async () => {
    mocks.repository.saveCanvas.mockRejectedValue(new CanvasRevisionConflictError(7, 8));
    mocks.repository.getCanvas
      .mockResolvedValueOnce({ id: "canvas-1", title: "Canvas", graph, revision: 8 })
      .mockResolvedValueOnce({ id: "canvas-1", title: "Canvas", graph, revision: 8 })
      .mockResolvedValueOnce({ id: "canvas-1", title: "Canvas", graph: { ...graph, viewport: { x: 20, y: 0, zoom: 1 } }, revision: 9 });
    const response = await PUT(request(7), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ currentRevision: 9 });
  });

  it("does not acknowledge a different title or a future expected revision", async () => {
    mocks.repository.saveCanvas.mockRejectedValue(new CanvasRevisionConflictError(7, 8));
    mocks.repository.getCanvas.mockResolvedValue({ id: "canvas-1", title: "Renamed elsewhere", graph, revision: 8 });
    const renamed = new Request("http://localhost/api/canvas/canvas-1", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ graph, expectedRevision: 7, title: "Original title" }),
    });
    expect((await PUT(renamed, context)).status).toBe(409);
    expect((await PUT(request(9), context)).status).toBe(409);
    expect(mocks.repository.flush).not.toHaveBeenCalled();
  });

  it("forwards an optional expected revision to the repository", async () => {
    mocks.repository.saveCanvas.mockResolvedValue({
      id: "canvas-1",
      title: "Canvas",
      graph,
      revision: 8,
    });

    const response = await PUT(request(7), context);

    expect(response.status).toBe(200);
    expect(mocks.repository.saveCanvas).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "canvas-1",
        expectedRevision: 7,
      }),
    );
    await expect(response.json()).resolves.toMatchObject({ revision: 8 });
  });

  it("returns a typed 409 response for a stale revision", async () => {
    mocks.repository.getCanvas.mockResolvedValue({ id: "canvas-1", title: "Canvas", graph: { ...graph, viewport: { x: 42, y: 0, zoom: 1 } }, revision: 5 });
    mocks.repository.saveCanvas.mockRejectedValue(
      new CanvasRevisionConflictError(3, 5),
    );

    const response = await PUT(request(3), context);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "画布已在其他位置更新，请先处理版本冲突",
      code: "CANVAS_REVISION_CONFLICT",
      currentRevision: 5,
    });
  });

  it("keeps unguarded saves backward compatible", async () => {
    mocks.repository.saveCanvas.mockResolvedValue({
      id: "canvas-1",
      title: "Canvas",
      graph,
      revision: 2,
    });

    const response = await PUT(request(), context);

    expect(response.status).toBe(200);
    expect(mocks.repository.saveCanvas).toHaveBeenCalledWith(
      expect.objectContaining({ expectedRevision: 8, title: undefined }),
    );
  });

  it("recognizes a conflict from a repository surviving a module reload", async () => {
    mocks.repository.getCanvas.mockResolvedValue({ id: "canvas-1", title: "Canvas", graph: { ...graph, viewport: { x: 42, y: 0, zoom: 1 } }, revision: 5 });
    mocks.repository.saveCanvas.mockRejectedValue(Object.assign(new Error("conflict"), {
      code: "CANVAS_REVISION_CONFLICT", expectedRevision: 3, currentRevision: 5,
    }));
    const response = await PUT(request(3), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ currentRevision: 5 });
  });

  it("does not mistake malformed errors for version conflicts", async () => {
    mocks.repository.saveCanvas.mockRejectedValue(Object.assign(new Error("failure"), {
      code: "CANVAS_REVISION_CONFLICT", expectedRevision: "3", currentRevision: null,
    }));
    expect((await PUT(request(3), context)).status).toBe(500);
  });
});
