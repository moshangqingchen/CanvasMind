import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssetView, CanvasDocument } from "../components/types";
import type { CreativeTurn } from "./creative-thread";
import { CanvasGraphSchema, validateCanvasGraphSemantics } from "./api-validation";
import { appendCreativeGraph, conversionProblem, transferCreativeTurn } from "./creative-turn-canvas";
import * as drafts from "./canvas-drafts";
import { zoomPicture } from "../components/creative-result-viewer";

const at = "2026-12-12T00:00:00Z";
const image = (id: string): AssetView => ({ id, name: id + ".png", kind: "image", mimeType: "image/png",
  createdAt: at, storageKey: id, size: 1024, metadata: { width: 2048, height: 1024 } });
const inputs = [image("two"), image("one")];
const results = [image("east"), image("west")];
const parameters = { quality: "high", size: "2048x1024", n: 2 };
const turn: CreativeTurn = {
  draft: { mode: "image", prompt: "  雾里的湖面。\n  ", connectionId: "fake-default", modelId: "fake-image-v1",
    parameters, qualityMode: "custom", files: [], assets: inputs, references: inputs.map(asset => ({ asset, key: asset.id, kind: "asset" })) },
  outputs: [...results].reverse(),
  snapshot: {
    run: { id: "run-1", scope: "all", canvasId: "creative-thread-1", status: "succeeded", createdAt: at },
    nodes: [{ id: "input", nodeId: "source", outputAssetIds: ["one"], status: "succeeded" },
      { id: "gen", nodeId: "gen-1", outputAssetIds: ["east", "west"], status: "succeeded",
        request: { provider: "fake", model: "fake-image-v1", supplier: "离线", modelGroup: "分组甲", parameters,
          inputAssetIds: ["two","one"], prompt: "雾里的湖面。" }, taskEvidence: { taskId: "task-1", status: "succeeded" } }],
  },
};
const current: CanvasDocument = { schemaVersion: 1, viewport: { x: 22, y: 103, zoom: .75 },
  nodes: [{ id: "existing", position: { x: 520, y: 70 }, data: { nodeType: "prompt", label: "未修改" } }],
  edges: [], drawings: [{ id: "line", color: "#123456", width: 5, points: [{ x: 1640, y: 30 }] }] };

function local(options: { conflict?: boolean; missing?: boolean; wrongOwner?: boolean } = {}) {
  const calls: string[] = [];
  const writes: { graph: CanvasDocument; expectedRevision?: number; title: string }[] = [];
  const models = [{ id: "fake-image-v1", name: "离线", operations: ["image.generate","image.edit"],
    inputKinds: ["image","text"], outputKinds: ["image"] }];
  const saved = { id: "other", title: "我的画布", revision: 5, graph: current };
  vi.spyOn(drafts, "readCanvasDraft").mockResolvedValue(undefined);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    calls.push(url);
    if (url.startsWith("/api/assets?paged=1")) {
      const items = options.missing ? results : [...inputs, ...results].reverse();
      if (options.wrongOwner) items[0] = { ...items[0]!, metadata: { runId: "another-run" } };
      return Response.json({ items, total: items.length, nextCursor: null });
    }
    if (url.split("?")[0] === "/api/providers") return Response.json([{ id: "fake-default", name: "本机", provider: "fake",
      apiKeySet: false, config: { usage: "canvas", modelScanStatus: "live", modelScanComplete: true, modelCatalogModels: models,
        connector: { auth: { type: "none" }, models } } }]);
    if (url === "/api/projects") return Response.json({ projects: [] });
    if (url === "/api/canvas" && init.method === "POST") {
      const body = JSON.parse(String(init.body));
      writes.push(body);
      return Response.json({ ...body, revision: 1 });
    }
    if (url === "/api/canvas/other" && init.method === "PUT") {
      const body = JSON.parse(String(init.body));
      writes.push(body);
      if (options.conflict) return Response.json({ code: "CANVAS_REVISION_CONFLICT", currentRevision: 6 }, { status: 409 });
      return Response.json({ ...saved, ...body, revision: 6 });
    }
    if (url === "/api/canvas/other") return Response.json(saved);
    throw new Error("unexpected API " + url);
  });
  return { calls, writes };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("对话转为画布", () => {
  it("完整保留原稿、原始引用顺序、成品及真实来源，不创建运行或上传素材", async () => {
    const { calls, writes } = local();
    const id = await transferCreativeTurn(turn);
    expect(id).not.toBe(turn.snapshot.run.canvasId);
    expect(calls.filter(url => url.includes("/runs") || url.includes("/upload"))).toEqual([]);
    expect(writes).toHaveLength(1);
    const graph = writes[0]!.graph;
    expect(validateCanvasGraphSemantics(CanvasGraphSchema.parse(graph))).toEqual([]);
    expect(graph.nodes.map(node => node.data.assetId).filter(Boolean)).toEqual(["two", "one", "east", "west"]);
    expect(graph.nodes[0]?.data.parts).toEqual([{ type: "text", text: turn.draft.prompt }]);
    const source = graph.nodes[1]!;
    expect(source.data).toMatchObject({ model: "fake-image-v1", connectionId: "fake-default", parameters, qualityMode: "custom" });
    expect(graph.nodes.at(-1)!.data).toMatchObject({ generatedResult: true, generatedFromNodeId: source.id, assetId: "west",
      generatedFromRunId: "run-1", generatedGroup: "分组甲", generatedDetails: { inputAssetIds: ["two", "one"], taskEvidence: { taskId: "task-1" } } });
    expect(graph.edges.filter(edge => edge.source === source.id && edge.targetHandle === "generated")).toHaveLength(2);
  });
  it("已有画布保留所有原节点、视角与涂鸦并且写入时核对读取版本", async () => {
    const { writes } = local();
    await expect(transferCreativeTurn(turn, "other")).resolves.toBe("other");
    expect(writes[0]).toMatchObject({ title: "我的画布", expectedRevision: 5, graph: { viewport: current.viewport, drawings: current.drawings } });
    expect(writes[0]?.graph.nodes[0]).toEqual(current.nodes[0]);
    expect(writes[0]?.graph.nodes.slice(1).every(node => node.position.x > 1645)).toBe(true);
  });
  it("未保存草稿和并发修改不会被覆盖", async () => {
    const { writes } = local({ conflict: true });
    vi.mocked(drafts.readCanvasDraft).mockResolvedValueOnce({ canvasId: "other", title: "正在编辑", version: 7, graph: current, baseRevision: 5 });
    await expect(transferCreativeTurn(turn, "other")).rejects.toThrow("草稿");
    expect(writes).toHaveLength(0);
    await expect(transferCreativeTurn(turn, "other")).rejects.toMatchObject({ code: "CANVAS_REVISION_CONFLICT" });
    expect(writes).toHaveLength(1);
    expect(() => appendCreativeGraph(current, current)).toThrow("标识冲突");
  });
  it.each([{ missing: true }, { wrongOwner: true }])("阻止转入丢失素材或原始记录不匹配的成品 %o", async options => {
    const { writes } = local(options);
    await expect(transferCreativeTurn(turn)).rejects.toThrow(/未保存画布/);
    expect(writes).toHaveLength(0);
    expect(conversionProblem({ ...turn, missingReferenceCount: 1 })).toContain("缺失");
    expect(conversionProblem({ ...turn, outputs: [results[0]!] })).toContain("不完整");
  });
  it("同步缩放使用归一化的锚点并限制拖动边界", () => {
    const fit = { x: 0, y: 0, zoom: 1 };
    const view = zoomPicture(fit, 2, .25, -.25);
    expect(view).toEqual({ x: -.25, y: .25, zoom: 2 });
    expect(zoomPicture(view, .2)).toEqual(fit);
    expect(zoomPicture(view, 12, 5, -5)).toEqual({ x: -3.5, y: 3.5, zoom: 8 });
  });
});
