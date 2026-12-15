import { describe, expect, it } from "vitest";
import type { AssetView, CanvasEdge, CanvasNode, CanvasNodeData } from "../components/types";
import { createOperationInputs, generationOperationHasImageInput, topazSourceProblem } from "./generation-operation-inputs";
import { indexCanvasGraph, indexLinkedAssets } from "../features/canvas/document/graph-index";
import { operationProblem } from "./generation-operation-presentation";

const node = (id: string, nodeType: CanvasNodeData["nodeType"], data: Partial<CanvasNodeData> = {}): CanvasNode => ({
  id, type: "workflow", position: { x: 0, y: 0 }, data: { nodeType, label: id, ...data },
});
const edge = (source: string, target: string, targetHandle = "references"): CanvasEdge => ({ id: `${source}-${target}`, source, target, targetHandle });
const assets: AssetView[] = [
  { id: "image", name: "Synthetic image", kind: "image", mimeType: "image/png", size: 1, storageKey: "image", metadata: {}, createdAt: "2026-01-01" },
  { id: "video", name: "Synthetic video", kind: "video", mimeType: "video/mp4", size: 1, storageKey: "video", metadata: {}, createdAt: "2026-01-01" },
];
const reference = { type: "asset" as const, assetId: "image", role: "reference" as const };

describe("operation input facts", () => {
  it("uses only incoming edges after indexing a 500-node graph and isolates run scope from the preview", () => {
    const source = node("source", "video-generation", { lastOutputAssetIds: ["image"] });
    const targets = Array.from({ length: 499 }, (_, i) => node(String(i), "image-generation"));
    const nodes = [source, ...targets], edges = targets.map(target => edge(source.id, target.id));
    const index = indexCanvasGraph(nodes, edges);
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    const preview = createOperationInputs(index, byId);
    const planned = createOperationInputs(index, byId, new Set([source.id]));
    const linked = indexLinkedAssets(index, byId);
    // An accidental second scan of the source arrays must fail deterministically.
    const noScan = () => { throw new Error("unnecessary graph traversal"); };
    Object.defineProperty(nodes, "map", { value: noScan });
    Object.defineProperty(edges, "filter", { value: noScan });
    for (const target of targets) {
      expect(preview.hasImage(target)).toBe(true);
      expect(planned.hasImage(target)).toBe(false);
      expect(linked(target.id)).toEqual([assets[0]]);
      expect(linked(target.id)).toBe(linked(target.id));
      expect(index.portCounts.get(target.id)?.input.references).toBe(1);
    }
  });
  it("requires the exact Topaz source kind, including future output of a selected predecessor", () => {
    const current = node("target", "video-generation", { parts: [] });
    const upstream = node("upstream", "video-generation");
    const model = { id: "topaz-video-upscale", name: "Topaz", operations: ["video.generate"] as const, metadata: { topazPostProcessing: true } };
    const graph = { nodes: [current, upstream], edges: [edge("upstream", "target", "referenceVideos")] };
    expect(topazSourceProblem(model, current, graph, assets)).toContain("原视频");
    expect(topazSourceProblem(model, current, graph, assets, new Set(["upstream", "target"]))).toBeNull();
    for (const asset of assets) {
      const target = node("target", "video-generation", { parts: [{ type: "asset", assetId: asset.id, role: "reference" }] });
      const issue = topazSourceProblem(model, target, { nodes: [target], edges: [] }, assets);
      if (asset.kind === "video") expect(issue).toBeNull();
      else expect(issue).toContain("原视频");
    }
    expect(topazSourceProblem({ ...model, id: "topaz-denoise" }, current, graph, assets, new Set(["upstream"]))).toContain("原图");
    expect(topazSourceProblem({ ...model, metadata: {} }, current, graph, [])).toBeNull();
  });
  it("includes an inline reference without any media edge and excludes mask-only parameters", () => {
    const generation = node("target", "image-generation", { parts: [{ type: "text", text: "Edit fixture" }, reference] });
    const graph = { nodes: [generation], edges: [] };
    expect(generationOperationHasImageInput(generation, graph, assets)).toBe(true);
    const maskOnly = { ...generation, data: { ...generation.data, parts: [], parameters: { maskAssetId: "image" } } };
    expect(generationOperationHasImageInput(maskOnly, { nodes: [maskOnly], edges: [] }, assets)).toBe(false);
  });

  it("uses directly connected Prompt references only when inline text does not override them", () => {
    const prompt = node("prompt", "prompt", { parts: [{ type: "text", text: "Prompt fixture" }, reference] });
    const target = node("target", "image-generation", { parts: [] });
    const graph = { nodes: [prompt, target], edges: [edge(prompt.id, target.id, "prompt")] };
    expect(generationOperationHasImageInput(target, graph, assets)).toBe(true);
    const inline = { ...target, data: { ...target.data, parts: [{ type: "text" as const, text: "Own text" }] } };
    expect(generationOperationHasImageInput(inline, graph, assets)).toBe(false);
  });

  it("matches the separate historical and executed Prompt fallback rules for legacy data", () => {
    const prompt = node("prompt", "prompt", { text: "Legacy text", prompt: [reference] });
    // Legacy/imported string parts are handled differently by the existing
    // historical-input reader and the selected Prompt execution path.
    Object.assign(prompt.data, { parts: "Legacy inline string" });
    const target = node("target", "image-generation", { parts: [] });
    const graph = { nodes: [prompt, target], edges: [edge(prompt.id, target.id, "prompt")] };
    expect(generationOperationHasImageInput(target, graph, assets, new Set([target.id]))).toBe(true);
    expect(generationOperationHasImageInput(target, graph, assets, new Set([prompt.id, target.id]))).toBe(false);
    const legacyInline = node("legacy", "image-generation", { prompt: [reference] });
    expect(generationOperationHasImageInput(legacyInline, { nodes: [legacyInline], edges: [] }, assets)).toBe(true);
  });

  it("does not count overridden inline mentions, but keeps direct media independently of Prompt precedence", () => {
    const prompt = node("prompt", "prompt", { parts: [{ type: "text", text: "Text only" }] });
    const target = node("target", "video-generation", { parts: [reference] });
    const source = node("media", "asset-input", { assetId: "image", assetKind: "image" });
    const graph = { nodes: [prompt, target, source], edges: [edge(prompt.id, target.id, "prompt")] };
    expect(generationOperationHasImageInput(target, graph, assets)).toBe(false);
    expect(generationOperationHasImageInput(target, { ...graph, edges: [...graph.edges, edge(source.id, target.id, "firstFrame")] }, assets)).toBe(true);
  });

  it("recognizes a future direct image output only inside the requested run scope", () => {
    const source = node("source", "image-generation"), target = node("target", "video-generation");
    const graph = { nodes: [source, target], edges: [edge(source.id, target.id, "firstFrame")] };
    expect(generationOperationHasImageInput(target, graph, assets, new Set([target.id]))).toBe(false);
    const hasImage = generationOperationHasImageInput(target, graph, assets, new Set([source.id, target.id]));
    expect(hasImage).toBe(true);
    expect(operationProblem("video-generation", hasImage, { operations: ["video.image-to-video"] })).toBeNull();
    expect(operationProblem("video-generation", hasImage, { operations: ["video.generate"] })).toContain("图生视频");
  });

  it("uses saved output outside scope and never borrows an old image from a future video run", () => {
    const source = node("source", "video-generation", { lastOutputAssetIds: ["image"] }), target = node("target", "video-generation");
    const graph = { nodes: [source, target], edges: [edge(source.id, target.id)] };
    expect(generationOperationHasImageInput(target, graph, assets, new Set([target.id]))).toBe(true);
    expect(generationOperationHasImageInput(target, graph, assets, new Set([source.id, target.id]))).toBe(false);
  });

  it("does not collect a video predecessor's image input, unrelated nodes or stale missing assets", () => {
    const image = node("image-source", "asset-input", { assetId: "image", assetKind: "image" });
    const video = node("video-source", "video-generation", { lastOutputAssetIds: ["video"], parts: [reference] });
    const target = node("target", "image-generation");
    const graph = { nodes: [image, video, target], edges: [edge(image.id, video.id), edge(video.id, target.id)] };
    const before = structuredClone(graph);
    expect(generationOperationHasImageInput(target, graph, assets, new Set([video.id, target.id]))).toBe(false);
    expect(generationOperationHasImageInput(target, { ...graph, edges: [edge(image.id, target.id)] }, [])).toBe(false);
    expect(graph).toEqual(before);
  });

  it("does not invent an output for a standard preview node with no output port", () => {
    const source = node("source", "asset-input", { assetId: "image", assetKind: "image" });
    const preview = node("preview", "preview", { inputs: [{ id: "image", kind: "image[]", label: "图片" }], outputs: [] });
    const target = node("target", "image-generation");
    const graph = { nodes: [source, preview, target], edges: [edge(source.id, preview.id), edge(preview.id, target.id)] };
    expect(generationOperationHasImageInput(target, graph, assets, new Set(graph.nodes.map(item => item.id)))).toBe(false);
  });
});
