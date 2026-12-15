import { afterEach, expect, it, vi } from "vitest";
import { MemoryRepository, type JsonObject } from "@super-canvas/db";
import type { AssetView, CanvasDocument } from "../../../../components/types";
import type { CreativeThread } from "../../../../lib/creative-thread";
import type { CanvasResponse } from "../../../../lib/client-api-canvas";

const fixture = vi.hoisted(() => {
  vi.stubEnv("USE_MEMORY_STORE", "ephemeral");
  return { repo: null as unknown as MemoryRepository, submit: vi.fn(), ensure: vi.fn() };
});
vi.mock("@super-canvas/runtime", () => ({ getRunService: () => ({ createRun: fixture.submit }) }));
vi.mock("@super-canvas/storage", async original => ({
  ...await original<typeof import("@super-canvas/storage")>(),
  getObjectStorage: () => ({}),
  getProjectFileStore: () => ({ root: process.cwd() + "/.codex-temp/unused-turn-transfer", ensureProject: fixture.ensure }),
}));
vi.mock("../../../../lib/master-key", () => ({ serverMasterKey: () => "isolated" }));
vi.mock("../../../../lib/server", async original => ({
  ...await original<typeof import("../../../../lib/server")>(), get repository() { return fixture.repo; },
}));
vi.mock("../../../../lib/canvas-drafts", () => ({ readCanvasDraft: async () => undefined, canvasDraftRecovery: () => "none" }));

import { GET as thread, POST as saveThread } from "./route";
import { GET as projects } from "../../projects/route";
import { POST as create } from "../../canvas/route";
import { GET as read, PUT as change } from "../../canvas/[id]/route";
import { GET as assets } from "../../assets/route";
import { prepareCreativeWorkflow } from "../../../../lib/creative-workflow";
import { transferCreativeTurn } from "../../../../lib/creative-turn-canvas";
import { syncGeneratedResultEdges } from "../../../../features/canvas/document/result-graph";
import { serializableGraph } from "../../../../features/canvas/document/serialization";

const base = "http://localhost";
const threadId = "creative-thread-b19c57fa-881b-47bc-9316-06c29f89b905";
const input = (id: string): AssetView => ({ id, name: id + ".png", kind: "image", storageKey: id + ".png", size: 256,
  createdAt: "2026-12-10T12:00:00Z", metadata: { width: 1400, height: 850 }, mimeType: "image/png" });
const context = (id: string) => ({ params: Promise.resolve({ id }) });

async function readBack(id: string): Promise<CanvasResponse> {
  const response = await read(new Request(base + "/api/canvas/" + id), context(id));
  expect(response.status).toBe(200);
  return response.json();
}
function jsonRequest(path: string, body: object) {
  return new Request(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

afterEach(() => {
  expect(fixture.submit).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("从本地对话读回并转入普通画布，经过 POST、PUT、GET 和编辑器序列化后成品与连线完整", async () => {
  const repo = fixture.repo = new MemoryRepository();
  const models = [{ id: "fake-image-v1", name: "离线图", operations: ["image.generate","image.edit"],
    inputKinds: ["image","text"], outputKinds: ["image"] },
    { id: "fake-video-v1", name: "离线视频", operations: ["video.generate","video.image-to-video"],
      inputKinds: ["image","text"], outputKinds: ["video"] }];
  const writes: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const req = new Request(base + url, init);
    const path = new URL(req.url).pathname;
    if (req.method !== "GET") writes.push(req.method + " " + path);
    if (path === "/api/providers") return Response.json([{ id: "fake-default", provider: "fake", name: "离线",
      apiKeySet: false, config: { usage: "canvas", modelScanStatus: "live", modelScanComplete: true, modelCatalogModels: models,
        connector: { auth: { type: "none" }, models } } }]);
    if (path === "/api/projects") return projects();
    if (path === "/api/assets") return assets(req);
    if (path === "/api/canvas" && req.method === "POST") return create(req);
    if (path.startsWith("/api/canvas/")) {
      const ctx = context(path.split("/").at(-1)!);
      return req.method === "PUT" ? change(req, ctx) : read(req, ctx);
    }
    throw new Error("未授权的接口 " + path);
  });

  const refs = [input("ref-b"), input("ref-a")];
  for (const ref of refs) await repo.saveAsset(ref as Parameters<MemoryRepository["saveAsset"]>[0]);
  const sourceRunIds: string[] = [];
  const text = "  滨海公园\n树影。  ";
  let target: string | undefined;
  let previous: CanvasDocument | undefined;
  for (const [i, mode] of (["image", "video"] as const).entries()) {
    const modelId = "fake-" + mode + "-v1";
    const parameters = mode === "image" ? { size: "1400x850", n: 1 } : { duration: 5, ratio: "16:9" };
    const { graph } = await prepareCreativeWorkflow({ mode, prompt: text, files: [], assets: refs, parameters,
      modelId, connectionId: "fake-default", qualityMode: "custom", references: refs.map(asset => ({ kind: "asset", key: asset.id, asset })) });
    const savedThread = await saveThread(jsonRequest("/api/creative/threads", { graph, id: threadId, title: "原始对话", expectedRevision: i }));
    expect(savedThread.status, await savedThread.text()).toBe(200);
    const original = graph.nodes.find(node => node.data.nodeType === mode + "-generation")!;
    original.data.__runtimeConnection = { encryptedSecret: "PRIVATE" };
    const runId = "run-" + mode;
    const outputId = "out-" + mode;
    sourceRunIds.push(runId);
    await repo.createRun({ canvasId: threadId, id: runId, clientRequestId: "request-" + mode, scope: "all", status: "succeeded",
      revisionGraph: graph as unknown as JsonObject });
    await repo.saveAsset({ ...input(outputId), kind: mode, mimeType: mode === "image" ? "image/png" : "video/mp4",
      metadata: { runId, nodeId: original.id, providerTask: "PRIVATE", width: 1400, height: 850 } });
    await repo.createNodeRun({ id: "input-" + mode, nodeId: "input", status: "succeeded", attempt: 1,
      workflowRunId: runId, outputAssetIds: ["ref-b"], inputJson: {} });
    await repo.createNodeRun({ id: "target-" + mode, nodeId: original.id, status: "succeeded", attempt: 1,
      workflowRunId: runId, outputAssetIds: [outputId], inputJson: { prompt: text, model: modelId, modelGroup: "分组",
        connectionId: "fake-default", provider: "fake", apiKey: "PRIVATE", assetIds: refs.map(ref => ref.id), parameters } });
    const history: CreativeThread = await (await thread(new Request(base + "/api/creative/threads?id=" + threadId))).json();
    const turn = history.turns.find(entry => entry.snapshot.run.id === runId)!;
    const id = await transferCreativeTurn(turn, target);
    expect(id).not.toEqual(threadId);
    if (target) expect(id).toEqual(target);
    target = id;
    const restored = await readBack(target);
    expect(restored.revision).toBe(i + 1);
    expect(JSON.stringify(restored)).not.toContain("PRIVATE");
    const { nodes, edges, viewport, drawings } = restored.graph;
    if (previous) {
      expect(nodes.slice(0, previous.nodes.length)).toEqual(previous.nodes);
      expect(edges.slice(0, previous.edges.length)).toEqual(previous.edges);
      expect(viewport).toEqual(previous.viewport);
    }
    const editor = serializableGraph(nodes, syncGeneratedResultEdges(nodes, edges), viewport, drawings);
    expect(editor.edges).toHaveLength((i + 1) * 4);
    expect(editor.nodes.filter(item => item.data.generatedResult).map(item => item.data.generatedFromRunId)).toEqual(sourceRunIds);
    const source = editor.nodes.find(item => item.data.model === modelId)!;
    expect(source.data).toMatchObject({ connectionId: "fake-default", parameters });
    const inputs = editor.edges.filter(item => item.target === source.id).map(edge => editor.nodes.find(n => n.id === edge.source)!.data);
    expect(inputs[0]?.parts).toEqual([{ type: "text", text }]);
    expect(inputs.slice(1).map(item => item.assetId)).toEqual(["ref-b", "ref-a"]);
    const result = editor.nodes.find(item => item.data.assetId === outputId)!;
    expect(result.data).toMatchObject({ generatedFromRunId: runId, generatedFromNodeId: source.id,
      generatedGroup: "分组", generatedModel: modelId, generatedStatus: "succeeded", generatedParameters: parameters });
    expect(editor.edges).toContainEqual(expect.objectContaining({ source: source.id, target: result.id, targetHandle: "generated" }));
    previous = restored.graph;
    expect(await repo.listRuns(target)).toHaveLength(0);
  }
  expect(writes).toEqual(["POST /api/canvas", "PUT /api/canvas/" + target]);
  expect((await repo.getCanvas(threadId))?.revision).toBe(2);
  expect((await repo.listRuns(threadId))).toHaveLength(2);
});
