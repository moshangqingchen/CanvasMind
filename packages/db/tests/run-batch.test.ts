import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { FileRepository } from "../src/file.js";
import { MemoryRepository } from "../src/memory.js";

const roots: string[] = [];
async function isolatedFile() {
  const root = await mkdtemp(join(tmpdir(), "sc-run-batch-"));
  roots.push(root);
  return join(root, "database.json");
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

const job = (id: string) => ({
  id, clientRequestId: id, canvasId: "canvas", scope: "all" as const, status: "queued" as const,
  revisionGraph: { nodes: [], edges: [] },
});
const nodes = Array.from({ length: 20 }, (_, i) => ({
  id: `row-${i}`, nodeId: `node-${i}`, inputJson: { historicalInputs: { reference: { missing: true } } },
}));

it("atomically writes one initial batch and coalesces an identical request without replacing nodes", async () => {
  const path = await isolatedFile();
  let writes = 0;
  const repo = new FileRepository(path, async (from, to) => {
    if (to === path) writes++;
    return rename(from, to);
  });
  await repo.ensureDefaultCanvas();
  writes = 0;
  const [first, second] = await Promise.all([
    repo.createRun(job("r"), nodes),
    repo.createRun({ ...job("other"), clientRequestId: "r" }, [{ ...nodes[0]!, id: "unwanted" }]),
  ]);
  expect(first.id).toBe("r");
  expect(second).toEqual(first);
  expect(writes).toBe(1);
  const reopened = new FileRepository(path);
  expect(await reopened.getRunByClientRequest("canvas", "r")).toEqual(first);
  const stored = await reopened.listNodeRuns("r");
  expect(stored).toHaveLength(20);
  expect(stored).toMatchObject(nodes.map(node => ({ ...node, status: "queued", workflowRunId: "r", attempt: 0 })));
  await expect(reopened.createRun(job("next"), [{ ...nodes[0]!, id: "new" }, nodes[1]!])).rejects.toThrow("Duplicate");
  expect(await reopened.getRun("next")).toBeNull();
  expect(await reopened.getNodeRun("new")).toBeNull();
});

it.each([false, true])("publishes exactly the durable batch on an interrupted rename (landed=%s)", async landed => {
  const path = await isolatedFile();
  await new FileRepository(path).ensureDefaultCanvas();
  const repo = new FileRepository(path, async (from, to) => {
    if (to !== path) return rename(from, to);
    if (landed) await rename(from, to);
    throw new Error("interrupted");
  });
  await expect(repo.createRun(job("request"), nodes)).rejects.toThrow("interrupted");
  const restored = new FileRepository(path);
  for (const reader of [repo, restored]) {
    expect(Boolean(await reader.getRunByClientRequest("canvas", "request"))).toBe(landed);
    expect(await reader.listNodeRuns("request")).toHaveLength(landed ? nodes.length : 0);
  }
  await restored.createRun(job("request"), nodes);
  expect(await restored.listRuns()).toHaveLength(1);
  expect(await restored.listNodeRuns("request")).toHaveLength(nodes.length);
});

it("compacts only byte-identical frozen connections and restores them before expiry, import and export", async () => {
  const path = await isolatedFile();
  const repo = new FileRepository(path);
  const connection = { id: "C", name: "Fixture", provider: "openai", encryptedSecret: "fixture-secret",
    config: { modelCatalogModels: [{ id: "M", description: "catalog".repeat(4096) }] } };
  await repo.saveConnection(connection);
  const graph = (token: string) => ({
    nodes: Array.from({ length: 4 }, (_, index) => ({ id: String(index), data: {
      connectionId: "C", __runtimeConnection: { ...structuredClone(connection),
        cloudGeneration: { endpoint: "https://fixture.invalid", encryptedToken: token } },
    } })),
    edges: [],
  });
  await repo.createRun({ ...job("a"), revisionGraph: graph("cloud-A") });
  await repo.createRun({ ...job("b"), revisionGraph: graph("cloud-A") });
  await repo.createRun({ ...job("c"), revisionGraph: graph("cloud-B") });
  const raw = await readFile(path, "utf8");
  expect(JSON.parse(raw).version).toBe(3);
  expect(repo.exportSnapshot().version).toBe(2);
  expect(raw.match(/cloud-A/g)).toHaveLength(1);
  expect(raw.match(/cloud-B/g)).toHaveLength(1);
  expect(Buffer.byteLength(raw)).toBeLessThan(Buffer.byteLength(JSON.stringify(repo.exportSnapshot())) / 2);
  for (const reader of [new FileRepository(path), new MemoryRepository(JSON.parse(raw))]) {
    expect(reader.exportSnapshot()).toEqual(repo.exportSnapshot());
    expect(JSON.stringify(reader.exportSnapshot())).not.toContain("__storedFrozenConnectionV1");
  }
  // A terminal owner can be pruned without orphaning a later retryable run.
  const restored = new FileRepository(path);
  await restored.updateRun("a", { status: "succeeded" });
  expect((await new FileRepository(path).getRun("b"))?.revisionGraph).toEqual(graph("cloud-A"));
  await restored.updateRun("b", { status: "cancelled" });
  expect(await readFile(path, "utf8")).not.toContain("cloud-A");
  const corrupt = JSON.parse(await readFile(path, "utf8"));
  await restored.updateRun("c", { status: "cancelled" });
  expect(JSON.parse(await readFile(path, "utf8")).version).toBe(2);
  corrupt.runs[2].revisionGraph.nodes[0].data.__runtimeConnection.cloudGeneration.encryptedToken = "other";
  await writeFile(path, JSON.stringify(corrupt));
  expect(() => new FileRepository(path)).toThrow(/invalid frozen connection/);
});
