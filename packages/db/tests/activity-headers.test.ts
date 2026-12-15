import { expect, it, vi } from "vitest";
import { MemoryRepository } from "../src/memory.js";

const thread = "creative-thread-94a5aa2c-cfc3-4b4c-97de-aa82ca046bd5";
const graph = { nodes: [{ data: { prompt: "PRIVATE" } }] };
const run = (canvasId: string) => ({ id: "run-" + canvasId, clientRequestId: "PRIVATE",
  canvasId, scope: "all" as const, revisionGraph: graph, status: "succeeded" as const });

it("returns lightweight owner groups without deleted owners, request details or graph clones", async () => {
  const repo = new MemoryRepository();
  await repo.saveCanvas({ id: thread, graph, title: "Thread", creativeThread: true, expectedRevision: 0 });
  await repo.saveCanvas({ id: "p", graph, title: "Project" });
  for (const id of [thread, "p", "orphan"]) await repo.createRun(run(id));
  const list = vi.spyOn(repo, "listRunHeaders");
  const graphs = vi.spyOn(repo, "listCanvases");
  const headers = await repo.listActivityHeaders();
  expect(headers.map(h => h.id)).toEqual(["p", thread]);
  expect(headers[0]?.runs.map(row => row.id)).toEqual(["run-p"]);
  expect(JSON.stringify(headers)).not.toContain("PRIVATE");
  expect(list).not.toHaveBeenCalled();
  expect(graphs).not.toHaveBeenCalled();
  await repo.deleteCanvas("p");
  expect((await repo.listActivityHeaders()).map(row => row.id)).toEqual([thread]);
});

it("keeps indexed legacy output and direct covers in sync with historical filtering and deletion", async () => {
  const repo = new MemoryRepository();
  await repo.saveCanvas({ id: thread, graph, title: "Thread", creativeThread: true, expectedRevision: 0 });
  const task = await repo.createRun(run(thread));
  await repo.createNodeRun({ id: "n", nodeId: "source", workflowRunId: task.id, inputJson: { prompt: "PRIVATE" },
    outputAssetIds: ["legacy", "unrelated"], attempt: 1, status: "succeeded" });
  for (const [id, metadata] of Object.entries({
    legacy: { runId: task.id, nodeId: "source" },
    unrelated: { runId: task.id, nodeId: "wrong" },
    normal: { runId: task.id, canvasId: thread },
    verified: { runId: task.id, canvasId: thread, purpose: "supplier-verification" },
  })) await repo.saveAsset({ id, metadata, name: "PRIVATE", kind: "image", storageKey: "PRIVATE",
    size: 10, createdAt: "2026-11-01T00:00:00.000Z" });
  const query = vi.spyOn(repo, "queryAssets");
  for (const expected of ["normal", "legacy", undefined]) {
    const [item] = await repo.listCreativeThreadHeaders();
    expect(item?.coverAssetId).toBe(expected);
    expect(JSON.stringify(item)).not.toContain("PRIVATE");
    if (expected) await repo.deleteAsset(expected);
  }
  expect(query).not.toHaveBeenCalled();
});
