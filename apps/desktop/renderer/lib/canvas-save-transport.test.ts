import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CanvasSaveConflictError,
  CanvasSaveRejectedError,
  persistCanvasSaveRequest,
  saveCanvas,
  type CanvasSaveTransportRequest,
} from "./client-api-canvas";
import { draftAfterAcknowledgement, type CanvasDraft } from "./canvas-drafts";
import { trackCanvasSave, waitForCanvasSaves } from "./canvas-save-barrier";
import { LatestTaskQueue } from "./latest-task-queue";

const request: CanvasSaveTransportRequest = {
  canvasId: "canvas-transport",
  title: "Canvas",
  graph: {
    schemaVersion: 1,
    nodes: [],
    edges: [],
    drawings: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  },
  expectedRevision: 7,
};

const receipt = {
  id: request.canvasId,
  title: request.title,
  graph: request.graph,
  revision: 8,
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([false, true])("canvas save acknowledgement (keepalive=%s)", keepalive => {
  const persist = () => keepalive
    ? persistCanvasSaveRequest({ ...request, keepalive })
    : saveCanvas(request.canvasId, request.graph, request.title, request.expectedRevision);

  it.each([
    ["empty object", {}],
    ["null", null],
    ["missing graph", { ...receipt, graph: undefined }],
    ["missing title", { ...receipt, title: undefined }],
    ["wrong canvas", { ...receipt, id: "other-canvas" }],
    ["missing revision", { ...receipt, revision: undefined }],
    ["fractional revision", { ...receipt, revision: 8.5 }],
    ["zero revision", { ...receipt, revision: 0 }],
    ["stale revision", { ...receipt, revision: 6 }],
    ["unsafe revision", { ...receipt, revision: Number.MAX_SAFE_INTEGER + 1 }],
    ["invalid graph version", { ...receipt, graph: { ...request.graph, schemaVersion: "1" } }],
    ["invalid nodes", { ...receipt, graph: { ...request.graph, nodes: {} } }],
    ["missing edges", { ...receipt, graph: { ...request.graph, edges: undefined } }],
  ])("does not acknowledge %s in a 2xx response", async (_label, payload) => {
    const fetch = vi.fn(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetch);
    const acknowledge = vi.fn();

    const error = await persist().then(acknowledge).catch(error => error);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CanvasSaveRejectedError);
    expect(error).toMatchObject({ message: "画布保存响应无效" });
    expect(acknowledge).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(["", "not-json"])("does not acknowledge an empty or malformed response (%j)", async body => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
    const acknowledge = vi.fn();
    const error = await persist().then(acknowledge).catch(error => error);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CanvasSaveRejectedError);
    expect(acknowledge).not.toHaveBeenCalled();
  });

  it("preserves the validated graph without rewriting compatible fields", async () => {
    const graph = { ...request.graph, futureCompatibleField: { saved: true } };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...receipt, graph })));
    await expect(persist()).resolves.toEqual({ ...receipt, graph });
  });

  it("accepts a durable no-op save at the existing revision", async () => {
    // MemoryRepository deliberately returns the current revision for identical
    // autosaves; FileRepository still flushes that save before the API ACK.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...receipt, revision: 7 })));
    await expect(persist()).resolves.toMatchObject({ revision: 7 });
  });

  it.each(["CANVAS_ASSET_ROLLBACK_CLEANED", "PROJECT_NAME_CONFLICT"])("retains the typed %s rejection without retry", async code => {
    const fetch = vi.fn(async () => Response.json({ error: "rejected", code }, { status: 409 }));
    vi.stubGlobal("fetch", fetch);
    const error = await persist().catch(error => error);
    expect(error).toBeInstanceOf(CanvasSaveRejectedError);
    expect(error).toMatchObject({ code, definitelyRejected: true });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("retains a first explicit revision conflict", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      code: "CANVAS_REVISION_CONFLICT", currentRevision: 9,
    }, { status: 409 })));
    const error = await persist().catch(error => error);
    expect(error).toBeInstanceOf(CanvasSaveConflictError);
    expect(error).toMatchObject({ currentRevision: 9, definitelyRejected: true });
  });

  it.each(["OTHER_CONFLICT", "PROJECT_RENAME_PENDING"])("does not turn %s into a definite rejection", async code => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code }, { status: 409 })));
    const error = await persist().catch(error => error);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CanvasSaveRejectedError);
    expect(error).not.toHaveProperty("definitelyRejected", true);
  });
});

describe("bounded pagehide saves", () => {
  it.each(["headers", "body"] as const)("ends a stalled %s attempt as uncertain without retrying", async stage => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(() => stage === "headers"
      ? new Promise<Response>(() => undefined)
      : Promise.resolve({ ok: true, status: 200, text: () => new Promise<string>(() => undefined) } as Response));
    vi.stubGlobal("fetch", fetch);
    const acknowledge = vi.fn();
    const result = persistCanvasSaveRequest({ ...request, keepalive: true }).then(acknowledge).catch(error => error);

    await vi.advanceTimersByTimeAsync(12_000);

    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CanvasSaveRejectedError);
    expect(error).not.toHaveProperty("definitelyRejected", true);
    expect(acknowledge).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("releases the save barrier and continues the queue while ignoring a late old response", async () => {
    vi.useFakeTimers();
    let finishOldBody!: (body: string) => void;
    const oldBody = new Promise<string>(resolve => { finishOldBody = resolve; });
    let finishNext!: (response: Response) => void;
    const nextResponse = new Promise<Response>(resolve => { finishNext = resolve; });
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: () => oldBody } as Response)
      .mockReturnValueOnce(nextResponse);
    vi.stubGlobal("fetch", fetch);
    let draft: CanvasDraft | undefined = {
      canvasId: request.canvasId,
      title: request.title!,
      graph: { ...request.graph, viewport: { x: 20, y: 0, zoom: 1 } },
      baseRevision: 7,
      version: 2,
    };
    const acknowledgements: number[] = [];
    const queue = new LatestTaskQueue<{ keepalive: boolean; version: number }, number>(async task => {
      const saved = await persistCanvasSaveRequest({ ...request, keepalive: task.keepalive });
      acknowledgements.push(task.version);
      draft = draftAfterAcknowledgement(draft, task.version, saved.revision);
      return saved.revision;
    });
    const first = trackCanvasSave(request.canvasId, queue.enqueue({ keepalive: true, version: 1 })).catch(error => error);
    const next = trackCanvasSave(request.canvasId, queue.enqueue({ keepalive: false, version: 2 }));
    let barrierSettled = false;
    const barrier = waitForCanvasSaves(request.canvasId).then(() => { barrierSettled = true; });

    await vi.advanceTimersByTimeAsync(12_000);

    expect(await first).not.toHaveProperty("definitelyRejected", true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(acknowledgements).toEqual([]);
    expect(draft?.version).toBe(2);
    expect(barrierSettled).toBe(false);

    // The old transport ignores AbortSignal and finishes after the deadline.
    // It must not advance a revision or delete a newer draft after settling.
    finishOldBody(JSON.stringify(receipt));
    await vi.advanceTimersByTimeAsync(0);
    expect(acknowledgements).toEqual([]);
    expect(draft?.version).toBe(2);

    finishNext(Response.json({ ...receipt, graph: draft!.graph }));
    await expect(next).resolves.toBe(8);
    await barrier;
    expect(acknowledgements).toEqual([2]);
    expect(draft).toBeUndefined();
    expect(barrierSettled).toBe(true);
  });

  it("keeps a newer draft after a valid acknowledgement for an older version", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(receipt)));
    const newer: CanvasDraft = {
      canvasId: request.canvasId,
      title: request.title!,
      graph: { ...request.graph, viewport: { x: 20, y: 0, zoom: 1 } },
      baseRevision: 7,
      version: 2,
    };
    const saved = await persistCanvasSaveRequest({ ...request, keepalive: true });
    expect(draftAfterAcknowledgement(newer, 1, saved.revision)).toEqual({ ...newer, baseRevision: 8 });
  });
});
