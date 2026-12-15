import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  FileRepository,
  LOCAL_CANVAS_REVISION_LIMIT,
  LOCAL_RETRYABLE_RUN_LIMIT,
  isRunRecoveryExpired,
} from "../src/file.js";
import { CanvasRevisionConflictError } from "../src/types.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("FileRepository", () => {
  it("streams large rows and small chunks without changing Unicode or JSON array semantics", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-stream-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json"), repository = new FileRepository(path);
    const holey = new Array(3);
    holey[1] = "中文🪷";
    const graph = {
      nodes: Array.from({ length: 60 }, (_, index) => ({ id: `${index}`, text: `${"😀中文".repeat(1000)}\\\"\n\ud800` })),
      edges: [], holey, absent: undefined, numbers: [NaN, Infinity, -Infinity, -0],
    };
    await repository.saveCanvas({ id: "stream", graph });
    const parsed = JSON.parse(await readFile(path, "utf8"));
    const expected = JSON.parse(JSON.stringify(graph));
    expect(parsed.canvases[0].graph).toEqual(expected);
    expect(parsed.revisions[0].graph).toEqual(expected);
    expect((await new FileRepository(path).getCanvas("stream"))!.graph).toEqual(expected);
  });

  it("keeps the durable file and revisions unchanged on an equivalent autosave", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-noop-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let writes = 0;
    const repository = new FileRepository(path, async (oldPath, newPath) => { writes++; return rename(oldPath, newPath); });
    const canvas = await repository.saveCanvas({ id: "view-only", title: "查看画布", graph: { nodes: [], edges: [], viewport: { x: 1, y: 2, zoom: 1 } }, reason: "manual" });
    const before = await readFile(path);
    const writeCount = writes;
    expect(await repository.saveCanvas({ id: canvas.id, title: canvas.title, reason: "autosave", expectedRevision: canvas.revision,
      graph: { viewport: { zoom: 1, y: 2, x: 1 }, edges: [], nodes: [] } })).toEqual(canvas);
    expect(writes).toBe(writeCount);
    expect(await readFile(path)).toEqual(before);
    expect(await new FileRepository(path).listRevisions(canvas.id)).toHaveLength(1);
  });

  it("does not acknowledge an equal autosave until a failed earlier write becomes durable", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-noop-retry-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let unavailable = false;
    const repository = new FileRepository(path, async (oldPath, newPath) => {
      if (unavailable) throw new Error("disk unavailable");
      return rename(oldPath, newPath);
    });
    const first = await repository.saveCanvas({ id: "retry", graph: { content: "before" }, reason: "manual" });
    unavailable = true;
    await expect(repository.saveCanvas({ id: first.id, graph: { content: "after" }, reason: "autosave", expectedRevision: first.revision })).rejects.toThrow("disk unavailable");
    const pending = (await repository.getCanvas(first.id))!;
    await expect(repository.saveCanvas({ id: first.id, graph: pending.graph, reason: "autosave", expectedRevision: pending.revision })).rejects.toThrow("disk unavailable");
    expect((await new FileRepository(path).getCanvas(first.id))!.revision).toBe(first.revision);
    unavailable = false;
    expect(await repository.saveCanvas({ id: first.id, graph: pending.graph, reason: "autosave", expectedRevision: pending.revision })).toEqual(pending);
    const restored = new FileRepository(path);
    expect(await restored.getCanvas(first.id)).toEqual(pending);
    expect(await restored.listRevisions(first.id)).toHaveLength(2);
  });

  it("waits for an in-flight write before acknowledging the same autosave", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-noop-pending-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let hold = false;
    let entered!: () => void;
    const writing = new Promise<void>(resolve => { entered = resolve; });
    let resume!: () => void;
    const pendingWrite = new Promise<void>(resolve => { resume = resolve; });
    const repository = new FileRepository(path, async (oldPath, newPath) => {
      if (hold) { entered(); await pendingWrite; }
      return rename(oldPath, newPath);
    });
    const first = await repository.saveCanvas({ id: "pending", graph: { version: 1 }, reason: "manual" });
    hold = true;
    const saving = repository.saveCanvas({ id: first.id, graph: { version: 2 }, reason: "autosave", expectedRevision: first.revision });
    await writing;
    let acknowledged = false;
    const equal = repository.saveCanvas({ id: first.id, graph: { version: 2 }, reason: "autosave", expectedRevision: first.revision + 1 }).then(value => { acknowledged = true; return value; });
    await new Promise(resolve => setTimeout(resolve, 10));
    const acknowledgedBeforeWrite = acknowledged;
    resume();
    const [saved, same] = await Promise.all([saving, equal]);
    expect(acknowledgedBeforeWrite).toBe(false);
    expect(same).toEqual(saved);
    expect(await new FileRepository(path).listRevisions(first.id)).toHaveLength(2);
  });

  it("waits for the initial snapshot when concurrent callers see the cached default canvas", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    let entered!: () => void;
    const writing = new Promise<void>((resolve) => { entered = resolve; });
    let resume!: () => void;
    const held = new Promise<void>((resolve) => { resume = resolve; });
    const repository = new FileRepository(join(directory, "state.json"), async (oldPath, newPath) => {
      entered();
      await held;
      return rename(oldPath, newPath);
    });
    const initial = repository.ensureDefaultCanvas();
    await writing;
    let settled = false;
    const cached = repository.ensureDefaultCanvas().finally(() => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const acknowledgedBeforeWrite = settled;
    resume();
    const [first, second] = await Promise.all([initial, cached]);
    expect(acknowledgedBeforeWrite).toBe(false);
    expect(second).toEqual(first);
  });

  it("requires a successful durability barrier before confirming a previously failed canvas save", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let diskUnavailable = false;
    const repository = new FileRepository(path, async (oldPath, newPath) => {
      if (diskUnavailable) throw Object.assign(new Error("disk unavailable"), { code: "EIO" });
      return rename(oldPath, newPath);
    });
    const canvas = await repository.ensureDefaultCanvas();
    diskUnavailable = true;
    await expect(repository.saveCanvas({ id: canvas.id, graph: { saved: true }, expectedRevision: 0 })).rejects.toThrow("disk unavailable");
    expect(await repository.getCanvas(canvas.id)).toMatchObject({ revision: 1, graph: { saved: true } });
    expect(await new FileRepository(path).getCanvas(canvas.id)).toMatchObject({ revision: 0 });
    await expect(repository.flush()).rejects.toThrow("disk unavailable");
    diskUnavailable = false;
    await repository.flush();
    const restored = new FileRepository(path);
    expect(await restored.getCanvas(canvas.id)).toMatchObject({ revision: 1, graph: { saved: true } });
    expect(await restored.listRevisions(canvas.id)).toHaveLength(1);
  });

  it("does not acknowledge a cached default canvas while its initial snapshot still cannot be saved", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const repository = new FileRepository(join(directory, "state.json"), async () => {
      throw Object.assign(new Error("disk unavailable"), { code: "EIO" });
    });
    await expect(repository.ensureDefaultCanvas()).rejects.toThrow("disk unavailable");
    await expect(repository.ensureDefaultCanvas()).rejects.toThrow("disk unavailable");
  });

  it("opens imported UTF-8 snapshots with a byte order mark", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const repository = new FileRepository(path);
    const canvas = await repository.ensureDefaultCanvas();
    await writeFile(path, `\uFEFF${await readFile(path, "utf8")}`, "utf8");
    const restored = new FileRepository(path);
    expect(await restored.getCanvas(canvas.id)).toEqual(canvas);
  });

  it("persists canvas deletion across restarts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const repository = new FileRepository(path);
    const canvas = await repository.ensureDefaultCanvas();
    await repository.saveCanvas({ id: canvas.id, graph: { saved: true } });

    await repository.deleteCanvas(canvas.id);

    const restored = new FileRepository(path);
    await expect(restored.getCanvas(canvas.id)).resolves.toBeNull();
    await expect(restored.listRevisions(canvas.id)).resolves.toEqual([]);
  });

  it("does not persist a stale canvas save or revision", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const repository = new FileRepository(path);
    const canvas = await repository.ensureDefaultCanvas();

    await repository.saveCanvas({
      id: canvas.id,
      graph: { version: "accepted" },
      expectedRevision: canvas.revision,
    });
    await expect(
      repository.saveCanvas({
        id: canvas.id,
        graph: { version: "stale" },
        expectedRevision: canvas.revision,
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<CanvasRevisionConflictError>>({
        code: "CANVAS_REVISION_CONFLICT",
        currentRevision: 1,
      }),
    );

    const restored = new FileRepository(path);
    await expect(restored.getCanvas(canvas.id)).resolves.toMatchObject({
      revision: 1,
      graph: { version: "accepted" },
    });
    await expect(restored.listRevisions(canvas.id)).resolves.toHaveLength(1);
  });

  it("caps local canvas revisions across restarts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const first = new FileRepository(path);
    const canvas = await first.ensureDefaultCanvas();

    for (let index = 0; index < LOCAL_CANVAS_REVISION_LIMIT + 5; index += 1) {
      await first.saveCanvas({
        id: canvas.id,
        graph: {
          schemaVersion: 1,
          nodes: [{ id: `node-${index}` }],
          edges: [],
        },
      });
    }

    await expect(first.listRevisions(canvas.id)).resolves.toHaveLength(
      LOCAL_CANVAS_REVISION_LIMIT,
    );
    const restored = new FileRepository(path);
    const revisions = await restored.listRevisions(canvas.id);
    expect(revisions).toHaveLength(LOCAL_CANVAS_REVISION_LIMIT);
    expect(revisions.at(-1)?.graph).toMatchObject({
      nodes: [{ id: `node-${LOCAL_CANVAS_REVISION_LIMIT + 4}` }],
    });
  });

  it("compacts an oversized snapshot when opening the local database", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const first = new FileRepository(path);
    const canvas = await first.ensureDefaultCanvas();
    const snapshot = first.exportSnapshot();
    snapshot.revisions = Array.from(
      { length: LOCAL_CANVAS_REVISION_LIMIT + 5 },
      (_, index) => ({
        id: `revision-${index}`,
        canvasId: canvas.id,
        graph: { index },
        reason: "autosave",
        createdAt: new Date(1_700_000_000_000 + index).toISOString(),
      }),
    );
    await writeFile(path, JSON.stringify(snapshot), "utf8");

    const restored = new FileRepository(path);
    await expect(restored.listRevisions(canvas.id)).resolves.toHaveLength(
      LOCAL_CANVAS_REVISION_LIMIT,
    );
    await restored.ensureDefaultCanvas();
    const persisted = JSON.parse(await readFile(path, "utf8")) as {
      revisions: unknown[];
    };
    expect(persisted.revisions).toHaveLength(LOCAL_CANVAS_REVISION_LIMIT);
  });

  it("removes bulky recovery payloads from succeeded local runs", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const first = new FileRepository(path);
    const canvas = await first.ensureDefaultCanvas();
    const run = await first.createRun({
      id: "successful-run",
      canvasId: canvas.id,
      clientRequestId: "successful-request",
      scope: "all",
      status: "succeeded",
      revisionGraph: {
        schemaVersion: 1,
        nodes: [{ id: "large-node", data: { value: "x".repeat(10_000) } }],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    });
    await first.createNodeRun({
      id: "successful-node-run",
      workflowRunId: run.id,
      nodeId: "large-node",
      status: "succeeded",
      attempt: 1,
      providerTaskId: "provider-task",
      inputJson: {
        provider: "rest",
        model: "image-model",
        providerTask: { result: "x".repeat(10_000) },
        historicalInputs: { source: { value: "x".repeat(10_000) } },
      },
      outputAssetIds: ["asset-1"],
      errorJson: null,
    });

    const restored = new FileRepository(path);
    await restored.ensureDefaultCanvas();
    const restoredRun = await restored.getRun(run.id);
    const [restoredNodeRun] = await restored.listNodeRuns(run.id);

    expect(restoredRun?.revisionGraph).toMatchObject({ nodes: [], edges: [] });
    expect(restoredNodeRun?.inputJson).toEqual({
      provider: "rest",
      model: "image-model",
    });
    expect(restoredNodeRun?.outputAssetIds).toEqual(["asset-1"]);
  });

  it("persists thread inputs across restarts and revision pruning without retaining terminal credentials", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-thread-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json"), repository = new FileRepository(path);
    const id = "creative-thread-e1ed12e7-6ae6-46c3-96ab-5a6e88cec134";
    const input = { nodeType: "asset-input", assetId: "original" };
    const graph = { nodes: [{ id: "asset", data: input }], edges: [] };
    await repository.saveCanvas({ id, graph, title: "原话", creativeThread: true, expectedRevision: 0 });
    const frozen = { nodes: [{ id: "asset", data: { ...input, __runtimeConnection: { encryptedSecret: "private" } } }], edges: [] };
    for (const status of ["succeeded", "cancelled"] as const) {
      await repository.createRun({ id: status, canvasId: id, clientRequestId: status, scope: "all", status, revisionGraph: frozen });
    }
    await repository.createNodeRun({ id: "node", workflowRunId: "succeeded", nodeId: "generation", status: "succeeded",
      inputJson: {}, outputAssetIds: ["output"], attempt: 1 });
    for (let index = 0; index < LOCAL_CANVAS_REVISION_LIMIT; index++) {
      await repository.saveCanvas({ id, graph: { nodes: [], edges: [] }, creativeThread: true, expectedRevision: index + 1 });
    }
    for (let index = 0; index <= LOCAL_RETRYABLE_RUN_LIMIT; index++) {
      await repository.createRun({ id: "retry-" + index, canvasId: id, clientRequestId: "retry-" + index,
        scope: "all", status: "failed", revisionGraph: frozen });
    }
    const restored = new FileRepository(path);
    expect(await restored.listCanvasTitles()).toEqual([]);
    expect((await restored.ensureDefaultCanvas()).id).not.toBe(id);
    expect((await restored.getRun("succeeded"))?.revisionGraph).toEqual(graph);
    expect((await restored.getRun("cancelled"))?.revisionGraph).toEqual(graph);
    expect((await restored.getRun("retry-0"))?.revisionGraph).toEqual({ ...graph, localRecoveryExpired: true });
    expect((await restored.getRun("retry-1"))?.revisionGraph).toEqual(frozen);
    expect(await restored.deleteUnreferencedAssets(["original", "output"])).toEqual({ referencedIds: ["original", "output"], deletedIds: [] });
  });

  it("bounds retryable local run snapshots while retaining history rows", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const repository = new FileRepository(path);
    const canvas = await repository.ensureDefaultCanvas();

    for (let index = 0; index < LOCAL_RETRYABLE_RUN_LIMIT + 2; index += 1) {
      await repository.createRun({
        id: `failed-run-${index}`,
        canvasId: canvas.id,
        clientRequestId: `failed-request-${index}`,
        scope: "all",
        status: "failed",
        revisionGraph: {
          schemaVersion: 1,
          nodes: [{ id: `node-${index}`, data: { value: "x".repeat(1_000) } }],
          edges: [],
          viewport: { x: 0, y: 0, zoom: 1 },
        },
      });
    }

    const restored = new FileRepository(path);
    const runs = await restored.listRuns(canvas.id);
    expect(runs).toHaveLength(LOCAL_RETRYABLE_RUN_LIMIT + 2);
    expect(isRunRecoveryExpired((await restored.getRun("failed-run-0"))!)).toBe(
      true,
    );
    expect(
      isRunRecoveryExpired(
        (await restored.getRun(`failed-run-${LOCAL_RETRYABLE_RUN_LIMIT + 1}`))!,
      ),
    ).toBe(false);
  });

  it("coalesces concurrent snapshot writes without losing durability", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let releaseFirstWrite: (() => void) | undefined;
    const firstWriteBlocked = new Promise<void>((resolve) => {
      releaseFirstWrite = resolve;
    });
    let replacementCount = 0;
    const replaceFile: typeof rename = async (oldPath, newPath) => {
      replacementCount += 1;
      if (replacementCount === 1) await firstWriteBlocked;
      return rename(oldPath, newPath);
    };
    const repository = new FileRepository(path, replaceFile);

    const saves = ["one", "two", "three"].map((id) =>
      repository.saveAsset({
        id,
        name: `${id}.png`,
        kind: "image",
        mimeType: "image/png",
        size: 10,
        storageKey: `assets/${id}/original.png`,
        metadata: {},
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    releaseFirstWrite?.();
    await Promise.all(saves);

    expect(replacementCount).toBe(2);
    const restored = new FileRepository(path);
    await expect(restored.listAssets()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "one" }),
        expect.objectContaining({ id: "two" }),
        expect.objectContaining({ id: "three" }),
      ]),
    );
  });

  it("persists a bulk asset deletion with one snapshot write", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let replacementCount = 0;
    const replaceFile: typeof rename = async (oldPath, newPath) => {
      replacementCount += 1;
      return rename(oldPath, newPath);
    };
    const repository = new FileRepository(path, replaceFile);
    for (const id of ["one", "two", "keep"]) {
      await repository.saveAsset({
        id,
        name: `${id}.png`,
        kind: "image",
        mimeType: "image/png",
        size: 10,
        storageKey: `assets/${id}/original.png`,
        metadata: {},
      });
    }
    const writesBeforeDelete = replacementCount;

    await repository.deleteAssets(["one", "two"]);

    expect(replacementCount).toBe(writesBeforeDelete + 1);
    await expect(repository.listAssets()).resolves.toEqual([
      expect.objectContaining({ id: "keep" }),
    ]);
    const restored = new FileRepository(path);
    await expect(restored.listAssets()).resolves.toEqual([
      expect.objectContaining({ id: "keep" }),
    ]);
  });

  it("restores canvases and assets after creating a new instance", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const first = new FileRepository(path);
    const canvas = await first.ensureDefaultCanvas();
    await first.saveCanvas({
      id: canvas.id,
      title: "持久画布",
      graph: {
        schemaVersion: 1,
        nodes: [{ id: "image-1" }],
        edges: [],
      },
    });
    await first.saveAsset({
      id: "asset-1",
      name: "result.png",
      kind: "image",
      mimeType: "image/png",
      size: 123,
      storageKey: "assets/asset-1/original.png",
      metadata: {},
    });

    const restored = new FileRepository(path);
    await expect(restored.ensureDefaultCanvas()).resolves.toMatchObject({
      id: canvas.id,
      title: "持久画布",
      revision: 1,
    });
    await expect(restored.listAssets()).resolves.toEqual([
      expect.objectContaining({ id: "asset-1", name: "result.png" }),
    ]);
  });

  it("migrates version 1 files without creating agent records", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    await writeFile(path, JSON.stringify({ version: 1, canvases: [], revisions: [], assets: [], connections: [], runs: [], nodeRuns: [], webhookKeys: [] }), "utf8");
    const repository = new FileRepository(path);
    await repository.ensureDefaultCanvas();
    const persisted = JSON.parse(await readFile(path, "utf8"));
    expect(persisted.version).toBe(2);
    for (const field of ["directorProfiles", "directorSessions", "directorMessages", "directorProposals"])
      expect(persisted[field]).toEqual([]);
    await expect(new FileRepository(path).listDirectorSessions()).resolves.toEqual([]);
  });

  it("preserves historical director field bytes through normal saves and read-only access", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    const historicalFields = {
      directorProfiles: String.raw`[
  { "id": "old-profile", "brainConnectionId": "brain", "brainModelId": "model", "config": {"escaped":"\u4f60\u597d","nested":["},]", "quoted \"value\""],"rate":1e+02,"zero":-0}, "createdAt":"before", "updatedAt":"before", "unknown":true }
]`.replaceAll("\n", "\r\n"),
      directorSessions: String.raw`[
  { "id":"old-session", "canvasId":"canvas", "profileId":"old-profile", "title":"旧对话", "metadata":{"unknown":{"b":2,"a":1}}, "createdAt":"before", "updatedAt":"before" }
]`,
      directorMessages: String.raw`[
  { "id":"old-message", "sessionId":"old-session", "role":"assistant", "content":"历史\n内容 \\ 保留", "metadata":{"provider":{"unrecognized":[null,true,0,1.00]}}, "createdAt":"before" }
]`,
      directorProposals: String.raw`[
  { "id":"old-proposal", "sessionId":"old-session", "canvasId":"canvas", "version":1, "status":"draft", "baseCanvasRevision":0, "plan":{"nodes":[],"futureField":{"original":"\u753b布"}}, "quote":{}, "knowledgeVersion":"old", "catalogFingerprint":"old", "expiresAt":"later", "createdAt":"before", "updatedAt":"before" }
]`,
    };
    const original = `{
      "version":2, "canvases":[], "revisions":[], "assets":[], "connections":[],
      ${Object.entries(historicalFields).map(([key, value]) => `${JSON.stringify(key)}:${value}`).join(",\n")},
      "runs":[], "nodeRuns":[], "webhookKeys":[]
    }`;
    await writeFile(path, original, "utf8");

    const repository = new FileRepository(path);
    const canvas = await repository.ensureDefaultCanvas();
    await repository.saveCanvas({ id: canvas.id, title: "正常保存", graph: { nodes: [] } });
    const saved = await readFile(path);
    for (const [key, value] of Object.entries(historicalFields)) {
      const prefix = Buffer.from(`${JSON.stringify(key)}:`);
      const start = saved.indexOf(prefix) + prefix.length;
      expect(saved.indexOf(prefix)).toBeGreaterThanOrEqual(0);
      expect(saved.subarray(start, start + Buffer.byteLength(value))).toEqual(Buffer.from(value));
    }
    expect(JSON.parse(saved.toString("utf8")).canvases[0].title).toBe("正常保存");

    const restored = new FileRepository(path);
    const message = await restored.getDirectorMessage("old-message");
    expect(message).toEqual(JSON.parse(historicalFields.directorMessages)[0]);
    message!.content = "caller mutation";
    await expect(restored.getDirectorMessage("old-message")).resolves.toEqual(JSON.parse(historicalFields.directorMessages)[0]);
    await expect(restored.getDirectorProfile("old-profile")).resolves.toEqual(JSON.parse(historicalFields.directorProfiles)[0]);
    await expect(restored.listDirectorSessions("canvas")).resolves.toEqual(JSON.parse(historicalFields.directorSessions));
    await expect(restored.listDirectorProposals("old-session")).resolves.toEqual(JSON.parse(historicalFields.directorProposals));
    await restored.saveCanvas({ id: canvas.id, title: "再次保存", graph: { nodes: [] } });
    const savedAgain = await readFile(path, "utf8");
    for (const [key, value] of Object.entries(historicalFields))
      expect(savedAgain).toContain(`${JSON.stringify(key)}:${value}`);
  });

  it("continues saving after one persistence failure", async () => {
    const directory = await mkdtemp(join(tmpdir(), "super-canvas-db-"));
    temporaryDirectories.push(directory);
    const path = join(directory, "state.json");
    let failNextRename = true;
    const replaceFile: typeof rename = async (oldPath, newPath) => {
      if (!failNextRename) return rename(oldPath, newPath);
      failNextRename = false;
      const error = new Error(
        "simulated persistence failure",
      ) as NodeJS.ErrnoException;
      error.code = "EIO";
      throw error;
    };

    const repository = new FileRepository(path, replaceFile);
    await expect(repository.ensureDefaultCanvas()).rejects.toThrow(
      "simulated persistence failure",
    );
    const canvas = await repository.ensureDefaultCanvas();
    await expect(
      repository.saveCanvas({
        id: canvas.id,
        graph: { schemaVersion: 1, nodes: [], edges: [] },
      }),
    ).resolves.toMatchObject({ revision: 1 });
  });
});
