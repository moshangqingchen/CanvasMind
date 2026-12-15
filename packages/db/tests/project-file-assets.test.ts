import { expect, it, vi } from "vitest";
import { MemoryRepository } from "../src/memory.js";

const asset = (id: string, metadata: Record<string, unknown>, createdAt = "2026-01-01T12:00:00.000Z") => ({
  id, metadata, createdAt, kind: "image" as const, name: id, mimeType: "image/png", storageKey: id, size: 100,
});
const physical = { fileId: "version", name: "renamed.png" };
const archive = { fileId: "newer", name: "result--multi--id.png" };

it("requires project ownership even when a file version or generated suffix collides", async () => {
  const repo = new MemoryRepository();
  await repo.saveCanvas({ id: "A", graph: { nodes: [] } });
  await repo.saveCanvas({ id: "B", graph: { nodes: [] } });
  await repo.createRun({ id: "job", canvasId: "A", clientRequestId: "request", scope: "all",
    revisionGraph: { nodes: [], edges: [] }, status: "succeeded" });
  await repo.saveAsset(asset("manual", { canvasId: "A", projectFile: { fileId: physical.fileId } }));
  await repo.saveAsset(asset("multi--id", { runId: "job" }));
  await repo.saveAsset(asset("id", { canvasId: "B", projectFile: { fileId: "version" } }, "2026-02-02T00:00:00.000Z"));
  for (const reader of [repo, new MemoryRepository(repo.exportSnapshot())]) {
    const assets = vi.spyOn(reader, "listAssets");
    const runs = vi.spyOn(reader, "listRuns");
    expect((await reader.projectFileAssets("A", [physical, archive])).map(row => row?.id)).toEqual(["manual", "multi--id"]);
    expect((await reader.projectFileAssets("B", [physical, archive])).map(row => row?.id)).toEqual(["id", "id"]);
    expect(await reader.projectFileAssets("missing", [physical, archive])).toEqual([null, null]);
    expect(assets).not.toHaveBeenCalled();
    expect(runs).not.toHaveBeenCalled();
  }
});

it("revalidates ownership and file versions on graph edits, replacement, deletion and reimport", async () => {
  const repo = new MemoryRepository();
  await repo.saveCanvas({ id: "A", graph: { nodes: [{ data: { assetId: "manual" } }] } });
  const original = asset("manual", { canvasId: "B", projectFile: { fileId: physical.fileId } });
  await repo.saveAsset(original);
  const result = await repo.projectFileAssets("A", [physical]);
  expect(result[0]?.id).toBe("manual");
  result[0]!.metadata.canvasId = "A";
  await repo.saveCanvas({ id: "A", graph: { nodes: [] } });
  expect(await repo.projectFileAssets("A", [physical])).toEqual([null]);
  await repo.saveAsset({ ...original, metadata: { canvasId: "A", projectFile: { fileId: "next" } } });
  const updated = { ...physical, fileId: "next" };
  expect((await repo.projectFileAssets("A", [physical, updated])).map(row => row?.id)).toEqual([undefined, "manual"]);
  await repo.deleteAsset("manual");
  expect(await repo.projectFileAssets("A", [updated])).toEqual([null]);
  await repo.saveAsset({ ...original, metadata: { ...original.metadata, canvasId: "A" } });
  expect((await repo.projectFileAssets("A", [physical]))[0]?.id).toBe("manual");
});
