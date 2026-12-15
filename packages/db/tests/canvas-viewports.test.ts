import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileRepository } from "../src/file.js";
import { CanvasRevisionConflictError } from "../src/types.js";

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });

async function project() {
  const root = await mkdtemp(join(tmpdir(), "viewport-save-"));
  roots.push(root);
  const path = join(root, "state.json");
  let mainWrites = 0, failNavigation = false;
  const repository = new FileRepository(path, async (from, to) => {
    if (to === path) mainWrites++;
    if (failNavigation && to === path + ".viewports.json") throw new Error("simulated view disk error");
    await rename(from, to);
  });
  const graph = { nodes: [{ id: "p", text: "保留原有内容" }], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };
  const first = await repository.saveCanvas({ id: "navigation", graph });
  return { repository, path, first, mainWrites: () => mainWrites, fail: (value: boolean) => { failNavigation = value; } };
}

describe("navigation writes independent of canvas content", () => {
  it("ignores a delayed earlier view of the same content revision", async () => {
    const { repository, path, first } = await project();
    const move = (x: number) => repository.saveCanvasViewport({ id: first.id, expectedRevision: first.revision,
      viewport: { x, y: 1, zoom: 2 }, capturedAt: x });
    await move(300);
    await move(200);
    expect((await repository.getCanvas(first.id))?.graph.viewport).toEqual({ x: 300, y: 1, zoom: 2 });
    expect((await new FileRepository(path).getCanvas(first.id))?.graph.viewport).toEqual({ x: 300, y: 1, zoom: 2 });
  });

  it("restores views next to a v3 file without expanding frozen references on disk", async () => {
    const { repository, path, first, mainWrites } = await project();
    const connection = { id: "historical", name: "Fixture", provider: "openai", config: { model: "fixture" } };
    await repository.saveConnection(connection);
    const graph = { nodes: ["a", "b"].map(id => ({ id, data: { connectionId: connection.id, __runtimeConnection: connection } })), edges: [] };
    await repository.createRun({ id: "frozen", clientRequestId: "request", canvasId: first.id,
      scope: "all", status: "queued", revisionGraph: graph });
    const before = await readFile(path, "utf8"), count = mainWrites();
    expect(JSON.parse(before).version).toBe(3);
    const viewport = { x: 81, y: 207, zoom: .85 };
    await repository.saveCanvasViewport({ id: first.id, expectedRevision: first.revision, viewport });
    const reopened = new FileRepository(path);
    expect((await reopened.getCanvas(first.id))?.graph.viewport).toEqual(viewport);
    expect((await reopened.getRun("frozen"))?.revisionGraph).toEqual(graph);
    expect(mainWrites()).toBe(count);
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("rejects a late navigation commit if the graph changed during durable replacement", async () => {
    const { path, first } = await project();
    let entered!: () => void, proceed!: () => void;
    const writing = new Promise<void>(resolve => { entered = resolve; });
    const release = new Promise<void>(resolve => { proceed = resolve; });
    const repo = new FileRepository(path, async (from, to) => {
      if (to === path + ".viewports.json") { entered(); await release; }
      return rename(from, to);
    });
    const pending = repo.saveCanvasViewport({ id: first.id, expectedRevision: first.revision, viewport: { x: 401, y: 555, zoom: .6 } });
    await writing;
    const edited = await repo.saveCanvas({ id: first.id, expectedRevision: first.revision,
      graph: { ...first.graph, nodes: [], viewport: { x: 24, y: 13, zoom: .8 } }, reason: "autosave" });
    proceed();
    await expect(pending).rejects.toBeInstanceOf(CanvasRevisionConflictError);
    expect(await repo.getCanvas(first.id)).toEqual(edited);
    expect(await new FileRepository(path).getCanvas(first.id)).toEqual(edited);
  });
  it("restores 30 successive view changes without advancing the revision, pruning history or rewriting the DB", async () => {
    const { repository, path, first, mainWrites } = await project();
    const initial = await readFile(path), count = mainWrites();
    for (let x = 1; x <= 30; x++)
      expect(await repository.saveCanvasViewport({ id: first.id, expectedRevision: first.revision, viewport: { x, y: -x, zoom: 1.2 } })).toBe(true);
    const final = { ...first, graph: { ...first.graph, viewport: { x: 30, y: -30, zoom: 1.2 } } };
    await repository.flush();
    expect(await new FileRepository(path).getCanvas(first.id)).toEqual(final);
    const nextView = { x: 1, y: 1, zoom: .5 };
    const autosave = await repository.saveCanvas({ id: first.id, expectedRevision: first.revision,
      graph: { ...first.graph, viewport: nextView }, reason: "autosave" });
    expect(autosave.revision).toBe(first.revision);
    expect(mainWrites()).toBe(count);
    expect(await readFile(path)).toEqual(initial);
    const restored = new FileRepository(path);
    expect((await restored.getCanvas(first.id))?.graph.viewport).toEqual(nextView);
    expect(await restored.listRevisions(first.id)).toMatchObject([{ graph: first.graph }]);
  });

  it("does not restore a stale view after a content change or accept stale patches", async () => {
    const { repository, path, first } = await project();
    const update = { id: first.id, expectedRevision: first.revision, viewport: { x: 4, y: 3, zoom: 2 } };
    await repository.saveCanvasViewport(update);
    const edited = await repository.saveCanvas({ id: first.id, graph: { ...first.graph, nodes: [] }, expectedRevision: first.revision, reason: "autosave" });
    expect(edited.revision).toBe(first.revision + 1);
    await expect(repository.saveCanvasViewport(update)).rejects.toBeInstanceOf(CanvasRevisionConflictError);
    expect(await new FileRepository(path).getCanvas(first.id)).toEqual(edited);
    await writeFile(path + ".viewports.json", "{");
    expect(await new FileRepository(path).getCanvas(first.id)).toEqual(edited);
    await repository.deleteCanvas(first.id);
    expect(await repository.saveCanvasViewport(update)).toBe(false);
  });

  it("does not publish failed writes and preserves the newest queued navigation after retry", async () => {
    const { repository, path, first, fail } = await project();
    const move = (x: number) => repository.saveCanvasViewport({ id: first.id, expectedRevision: first.revision, viewport: { x, y: 1, zoom: 2 } });
    fail(true);
    await expect(move(1)).rejects.toThrow("simulated view disk error");
    expect(await repository.getCanvas(first.id)).toEqual(first);
    fail(false);
    await Promise.all([move(2), move(3), move(4)]);
    expect((await new FileRepository(path).getCanvas(first.id))?.graph.viewport).toEqual({ x: 4, y: 1, zoom: 2 });
  });
});
