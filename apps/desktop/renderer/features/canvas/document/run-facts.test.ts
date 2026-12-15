import { describe, expect, it } from "vitest";
import type { CanvasDocument, CanvasNode, RunSnapshot } from "../../../components/types";
import { projectRunSnapshot, restoreRunFacts, type RunProjectionRules } from "./run-facts";

const node = (id: string, data: Partial<CanvasNode["data"]> = {}): CanvasNode => ({ id, type: "workflow", position: { x: 20, y: 80 }, data: { nodeType: "image-generation", label: id, ...data } });
const source = () => node("source", { parameters: { n: 1 } });
const result = (data: Partial<CanvasNode["data"]> = {}) => node("result", { nodeType: "asset-input", generatedResult: true,
  generatedFromNodeId: "source", generatedFromRunId: "run", generatedOutputIndex: 0, generatedStatus: "running", ...data });
const graph = (...nodes: CanvasNode[]): CanvasDocument => ({ schemaVersion: 1, nodes, edges: [] });
const rules: RunProjectionRules = {
  ensureGeneratedResultInputs: nodes => nodes, ensureGenerationNodeInputs: nodes => nodes,
  syncGeneratedResultEdges: (_, edges) => edges, generationPromptParts: () => [],
  createGeneratedResultNode: (source, runId, kind, index, status, assetId, error) => node(`generated-${runId}-${index}`, {
    nodeType: "asset-input", generatedResult: true, generatedFromNodeId: source.id, generatedFromRunId: runId,
    generatedOutputIndex: index, generatedStatus: status, assetId, assetKind: kind, generatedError: error,
  }),
};
const snapshot = (status = "succeeded", outputAssetIds = ["asset"]) => ({ run: { id: "run", canvasId: "canvas", clientRequestId: "request", createdAt: "2026-11-16T12:00:00Z", status },
  nodes: [{ nodeId: "source", status, outputAssetIds }] }) as RunSnapshot;

describe("external run facts across every history boundary", () => {
  it("immediately retains post-gesture completion and geometry through an old snapshot", () => {
    const old = graph(source(), result());
    const latest = projectRunSnapshot(graph(source(), { ...result(), position: { x: 500, y: 80 } }), snapshot(), [], rules);
    const restored = restoreRunFacts(old, latest, [snapshot()], [], rules);
    expect(restored.nodes[1]!.data).toMatchObject({ generatedStatus: "succeeded", assetId: "asset" });
    expect(restored.nodes[1]!.position).toEqual(old.nodes[1]!.position);
    expect(restored.nodes[0]!.data.lastOutputAssetIds).toEqual(["asset"]);
  });
  it("retains a result created after the old snapshot without replaying side effects", () => {
    const old = graph(source());
    const latest = projectRunSnapshot(old, snapshot(), [], rules);
    const restored = restoreRunFacts(old, latest, [snapshot()], [], rules);
    expect(restored.nodes.filter(node => node.data.generatedResult)).toHaveLength(1);
    expect(restored.nodes.find(node => node.data.generatedResult)?.data.assetId).toBe("asset");
  });
  it("normalizes pending-request to run ACK and explicitly clears absent runtime fields", () => {
    const pending = result({ generatedFromRunId: undefined, generatedPendingRequestId: "request", generatedError: "old", generatedRecoveryAction: "retry" });
    const completed = result({ generatedStatus: "succeeded", assetId: "asset" });
    delete completed.data.generatedPendingRequestId; delete completed.data.generatedError; delete completed.data.generatedRecoveryAction;
    const restored = restoreRunFacts(graph(source(), pending), graph(source(), completed), [], [], rules);
    expect(restored.nodes.map(node => node.id)).toEqual(["source", "result"]);
    expect(restored.nodes[1]!.data.assetId).toBe("asset");
    expect(Object.hasOwn(restored.nodes[1]!.data, "generatedPendingRequestId")).toBe(false);
    expect(Object.hasOwn(restored.nodes[1]!.data, "generatedError")).toBe(false);
    expect(Object.hasOwn(restored.nodes[1]!.data, "generatedRecoveryAction")).toBe(false);
  });
  it("normalizes differing placeholder IDs using the original client request identity", () => {
    const pending = { ...result({ generatedFromRunId: undefined, generatedPendingRequestId: "request" }), id: "pending" };
    const completed = result({ generatedStatus: "succeeded", assetId: "asset" });
    const restored = restoreRunFacts(graph(source(), pending), graph(source(), completed), [snapshot()], [], rules);
    expect(restored.nodes.filter(node => node.data.generatedResult)).toHaveLength(1);
    expect(restored.nodes.find(node => node.data.generatedResult)?.data.assetId).toBe("asset");
  });
  it("does not recreate a hidden result or a deleted source", () => {
    const hidden = source(); hidden.data.hiddenGeneratedResults = [{ runId: "run", outputIndex: 0 }];
    const latest = graph(source(), result({ generatedStatus: "succeeded", assetId: "asset" }));
    expect(restoreRunFacts(graph(hidden), latest, [snapshot()], [], rules).nodes).toHaveLength(1);
    expect(restoreRunFacts(graph(), latest, [snapshot()], [], rules).nodes).toHaveLength(0);
  });
  it("never resurrects a physically deleted original when replaying the latest snapshot", () => {
    const latest = projectRunSnapshot(graph(source()), snapshot(), [], rules);
    const restored = restoreRunFacts(graph(source()), latest, [snapshot()], [], rules, new Set(["asset"]));
    expect(restored.nodes.some(node => node.data.assetId === "asset")).toBe(false);
    expect(restored.nodes[0]!.data.lastOutputAssetIds ?? []).not.toContain("asset");
  });
  it("does not assume terminal status is monotonic: latest recovery facts remain authoritative", () => {
    const old = graph(source(), result({ generatedStatus: "succeeded", assetId: "asset" }));
    const latest = graph(source(), result({ generatedStatus: "running", generatedRecoveryAction: undefined }));
    const restored = restoreRunFacts(old, latest, [], [], rules);
    expect(restored.nodes[1]!.data.generatedStatus).toBe("running");
    expect(restored.nodes[1]!.data.assetId).toBeUndefined();
  });
});
