import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";

const fixture = vi.hoisted(() => {
  vi.stubEnv("USE_MEMORY_STORE", "ephemeral");
  return { repo: null as unknown as MemoryRepository, submit: vi.fn(), project: vi.fn() };
});
vi.mock("@super-canvas/runtime", () => ({ getRunService: () => ({ createRun: fixture.submit }) }));
vi.mock("@super-canvas/storage", async original => ({
  ...await original<typeof import("@super-canvas/storage")>(),
  getObjectStorage: () => ({}), getProjectFileStore: () => ({
    root: process.cwd() + "/.codex-temp/unused-creative-fixture", ensureProject: fixture.project, renameProject: fixture.project,
    clearDraft: fixture.project, archiveDraft: fixture.project, archiveFinished: fixture.project, projectDirectory: fixture.project,
    readFile: fixture.project, listFiles: fixture.project, fileMetadata: fixture.project, deleteFiles: fixture.project,
    deleteProject: vi.fn(),
  }),
}));
vi.mock("../../../../lib/master-key", () => ({ serverMasterKey: () => "isolated" }));
vi.mock("../../../../lib/server", async original => ({
  ...await original<typeof import("../../../../lib/server")>(), get repository() { return fixture.repo; },
}));
import { GET, POST } from "./route";
import { GET as projects } from "../../projects/route";
import { POST as createProjectGraph } from "../../canvas/route";
import { GET as projectGraph, PUT as changeGraph } from "../../canvas/[id]/route";
import { DELETE as removeProject, PATCH as renameProject } from "../../projects/[id]/route";
import { POST as openFolder } from "../../projects/[id]/open-folder/route";
import { POST as archive } from "../../projects/[id]/archive/route";
import { POST as cleanup } from "../../projects/[id]/cleanup/route";
import { GET as results } from "../../projects/[id]/results/route";
import { GET as listFiles } from "../../projects/[id]/files/route";
import { GET as fileContent } from "../../projects/[id]/files/content/route";
import { POST as deleteFiles } from "../../projects/[id]/files/delete/route";
import { POST as importFiles } from "../../projects/[id]/files/import/route";
import { createAssetInputNode, createNode } from "../../../../lib/canvas-node-factory";
import type { CreativeThread } from "../../../../lib/creative-thread";

const id = "creative-thread-94a5aa2c-cfc3-4b4c-97de-aa82ca046bd5";
const url = "http://localhost/api/creative/threads";
const get = (threadId = id) => GET(new Request(url + "?id=" + threadId));
const point = { x: 0, y: 0 };
const image = (key: string, metadata = {}) => ({ id: key, name: key, kind: "image" as const, storageKey: key, mimeType: "image/png",
  size: 45, createdAt: "2026-12-11T00:00:00Z", metadata });
function graph(prompt = "首句", references: string[] = []) {
  const writer = createNode("prompt", point), target = createNode("image-generation", point);
  writer.data.parts = [{ type: "text", text: prompt }];
  target.id = "target";
  Object.assign(target.data, { model: "image-model-v2", connectionId: "fake-default", qualityMode: "custom",
    parameters: { quality: "high", variants: ["exact"], nested: { strength: 0.6 } } });
  const inputs = references.map(key => createAssetInputNode(image(key), point));
  const handle = target.data.inputs!.find(port => port.kind === "image[]")!.id;
  return { schemaVersion: 1, nodes: [target, ...[...inputs].reverse(), writer],
    edges: [{ id: "text", source: writer.id, target: target.id, sourceHandle: "prompt", targetHandle: "prompt" },
      ...inputs.map(node => ({ id: node.id, source: node.id, target: target.id, sourceHandle: "asset", targetHandle: handle }))],
    viewport: { x: 0, y: 0, zoom: 1 } };
}
const post = (expectedRevision: number, input = graph(), title = "首句", key = id) => POST(new Request(url, { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify({ id: key, title, graph: input, expectedRevision }) }));
beforeEach(() => {
  fixture.repo = new MemoryRepository();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("network forbidden"); }));
});
afterEach(() => {
  expect(fixture.submit).not.toHaveBeenCalled();
  expect(fixture.project).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("isolated creative workflows", () => {
  it("does not expose or delete a thread as a project, choose it as the default or submit a generation", async () => {
    const response = await post(0);
    expect(await response.json()).toEqual({ id, revision: 1 });
    expect(await (await projects()).json()).toEqual({ projects: [] });
    expect(await fixture.repo.listCanvasTitles()).toEqual([]);
    const context = { params: Promise.resolve({ id }) };
    expect((await projectGraph(new Request(url), context)).status).toBe(404);
    expect((await removeProject(new Request(url), context)).status).toBe(404);
    const first = await fixture.repo.ensureDefaultCanvas();
    expect(first.id).not.toBe(id);
    expect(await fixture.repo.listCanvases()).toEqual([first]);
    const deletion = await removeProject(new Request(url), { params: Promise.resolve({ id: first.id }) });
    expect(await deletion.json()).toMatchObject({ deleted: true, nextProjectId: null });
    expect(await fixture.repo.listCanvases()).toEqual([]);
    expect((await get()).status).toBe(200);
  });
  it("does not use prompt-derived titles as ordinary project paths or accept canvas mutations", async () => {
    const input = graph(), title = "相同的项目名称";
    await fixture.repo.saveCanvas({ id: "ordinary", title, graph: input });
    expect((await post(0, input, title)).status).toBe(200);
    const context = { params: Promise.resolve({ id }) };
    const request = (body: object) => new Request(url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(body) });
    expect((await createProjectGraph(request({ id, title, graph: input }))).status).toBe(404);
    expect((await changeGraph(request({ graph: input, expectedRevision: 1 }), context)).status).toBe(404);
    expect((await renameProject(request({ title: "新名称" }), context)).status).toBe(404);
    for (const operation of [openFolder, cleanup, results, listFiles, removeProject]) {
      expect((await operation(new Request(url), context)).status).toBe(404);
    }
    expect((await archive(request({ assetIds: ["original"] }), context)).status).toBe(404);
    const fileId = "a".repeat(64);
    expect((await fileContent(new Request(url + "?fileId=" + fileId), context)).status).toBe(404);
    for (const operation of [deleteFiles, importFiles])
      expect((await operation(request({ fileIds: [fileId] }), context)).status).toBe(404);
    expect(await fixture.repo.listCanvasTitles()).toEqual([{ id: "ordinary", title }]);
    expect(await (await get()).json()).toMatchObject({ title, revision: 1, turns: [] });
  });
  it("rejects ordinary and unmarked legacy IDs even if they have the new prefix", async () => {
    expect((await post(0, graph(), "新", "ordinary")).status).toBe(400);
    expect((await post(1)).status).toBe(404);
    await fixture.repo.saveCanvas({ id, graph: graph(), title: "ordinary" });
    expect((await get()).status).toBe(404);
    expect((await post(1)).status).toBe(404);
    expect((await fixture.repo.ensureDefaultCanvas()).title).toBe("ordinary");
    expect(await (await GET(new Request(url))).json()).toEqual({ threads: [] });
  });
  it("applies CAS on both first and subsequent saves and rejects malformed graphs", async () => {
    const bad = graph(); bad.edges[0]!.target = "absent";
    expect((await post(0, bad)).status).toBe(422);
    expect((await post(0, graph(" "))).status).toBe(422);
    expect((await post(0, graph("text", ["missing"]))).status).toBe(422);
    expect((await get()).status).toBe(404);
    for (const revision of [0, 1]) {
      const responses = await Promise.all([post(revision), post(revision)]);
      expect(responses.map(row => row.status).sort()).toEqual([200, 409]);
      expect(await responses.find(row => row.status === 409)!.json()).toMatchObject({ currentRevision: revision + 1 });
    }
    await expect(fixture.repo.saveCanvas({ id, graph: graph(), expectedRevision: 2 })).rejects.toMatchObject({ code: "CANVAS_REVISION_CONFLICT" });
    expect(await (await get()).json()).toMatchObject({ title: "首句", revision: 2, turns: [] });
  });
  it("paginates tied timestamps, keeps earlier charge warnings and reads only live/new turns", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    expect((await post(0)).status).toBe(200);
    const repo = fixture.repo;
    for (let i=1; i<=5; i++) {
      await repo.createRun({ id: "r"+i, clientRequestId:"q"+i, canvasId:id, scope:"all",
        status:i===1 ? "needs_attention" : i===4 ? "running" : "succeeded", revisionGraph:graph("原文 "+i) });
    }
    const reads = vi.spyOn(repo, "getRun");
    const page = async (params:string): Promise<CreativeThread> => (await GET(new Request(url+"?id="+id+"&"+params))).json();
    const latest = await page("limit=2");
    expect(latest.before).toBe("r4");
    expect(latest.hasEarlierAttention).toBe(true);
    expect(latest.turns.map(t=>t.draft.prompt)).toEqual(["原文 4","原文 5"]);
    expect(reads).toHaveBeenCalledTimes(2);
    expect((await page("limit=2&before=r4")).turns.map(t=>t.draft.prompt)).toEqual(["原文 2","原文 3"]);
    reads.mockClear();
    await repo.createRun({ id:"r6", clientRequestId:"q6", canvasId:id, scope:"all", status:"succeeded", revisionGraph:graph("新作品") });
    expect((await page("after=r5&watch=r4")).turns.map(t=>t.draft.prompt)).toEqual(["原文 4","新作品"]);
    expect(reads).toHaveBeenCalledTimes(2);
    expect((await page("turn=r2")).turns.map(t=>t.draft.prompt)).toEqual(["原文 2"]);
    expect((await GET(new Request(url+"?id="+id+"&turn=another-thread"))).status).toBe(404);
    expect((await GET(new Request(url+"?id="+id+"&limit=1000"))).status).toBe(400);
  });
  it("reads each frozen run independently with the original request, prompt, asset order and actual outputs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const repo = fixture.repo;
    for (const key of ["a", "b"]) await repo.saveAsset(image(key, { apiKey: "PRIVATE" }));
    for (const [i, prompt] of ["  首句\n下一句。 ", "替换"].entries()) {
      const workflow = graph(prompt, i ? [] : ["b", "a"]);
      expect((await post(i, workflow, i ? "后续" : "首句")).status).toBe(200);
      const runId = "run-" + i, output = "output-" + i;
      workflow.nodes[0]!.data.__runtimeConnection = { encryptedSecret: "PRIVATE" };
      await repo.createRun({ id: runId, clientRequestId: "request-" + i, canvasId: id, scope: "all", status: "succeeded", revisionGraph: workflow });
      await repo.saveAsset(image(output, { runId, nodeId: "target", providerTask: "PRIVATE" }));
      const record = { workflowRunId: runId, status: "succeeded" as const, attempt: 1, inputJson: { apiKey: "PRIVATE" } };
      await repo.createNodeRun({ ...record, id: runId + "-source", nodeId: "source", outputAssetIds: ["a"] });
      await repo.createNodeRun({ ...record, id: runId + "-target", nodeId: "target", outputAssetIds: i ? [output, "output-0"] : [output] });
    }
    const thread: CreativeThread = await (await get()).json();
    expect(JSON.stringify(thread)).not.toMatch(/PRIVATE|revisionGraph|__runtimeConnection/u);
    expect(thread.title).toBe("首句");
    expect(thread.turns.map(t => t.snapshot.run.clientRequestId)).toEqual(["request-0", "request-1"]);
    expect(thread.turns.map(t => t.outputs.map(asset => asset.id))).toEqual([["output-0"], ["output-1"]]);
    expect(thread.turns[0]!.draft).toMatchObject({ prompt: "  首句\n下一句。 ", qualityMode: "custom", mode: "image",
      modelId: "image-model-v2", connectionId: "fake-default", parameters: { variants: ["exact"], nested: { strength: 0.6 } }, files: [],
      references: [{ kind: "asset", asset: { id: "b" } }, { kind: "asset", asset: { id: "a" } }] });
    expect(thread.turns[1]!.draft).toMatchObject({ prompt: "替换", references: [] });
    expect(await (await GET(new Request(url))).json()).toMatchObject({ threads: [{ id, title: "首句", revision: 2, coverAssetId: expect.any(String) }] });
    await repo.deleteAsset("b");
    const history: CreativeThread = await (await get()).json();
    expect(history.turns[0]).toMatchObject({ missingReferenceCount: 1, draft: { references: [{ asset: { id: "a" } }] } });
  });
});
