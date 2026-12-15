import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { FileRepository, MemoryRepository, type JsonObject } from "@super-canvas/db";
import { RunService } from "../src/service.js";
import * as cloud from "../src/cloud-generation.js";

const storage = { async put() {}, async get() { return null; } };
const image = (id: string, connectionId: string, provider = "openai") => ({
  id, type: "workflow",
  data: { nodeType: "image-generation", provider, connectionId, parts: [{ type: "text", text: "fixture" }],
    __runtimeConnection: { id: "forged" }, __runtimeCliConfig: { id: "forged" } },
});

async function setup(repo: MemoryRepository, nodes: JsonObject[]) {
  await repo.saveSupplier({ id: "vendor", name: "Vendor", supplierKey: "fixture", siteUrl: "", apiUrl: "https://fixture.invalid",
    kind: "openai-compatible", scanStatus: "unscanned", catalog: { groups: [] },
    state: { version: 1, revision: 0, sourceId: "source", fingerprint: "fixture", visibility: "visible",
      history: [], generationTransport: "cloudflare" } });
  for (const id of ["cloud-a", "cloud-b"]) await repo.saveConnection({
    id, provider: "openai", name: id, encryptedSecret: null,
    config: { supplierId: "vendor", supplierSourceId: "source", defaultModel: "example" },
  });
  await repo.saveCanvas({ id: "c", graph: { schemaVersion: 1, nodes, edges: [], __preparedHistoricalInputs: { local: { malicious: true } } } });
  const enqueueRun = vi.fn(async () => {});
  const service = new RunService({ repository: repo, storage, executionMode: "queue", enqueueRun });
  return { enqueueRun, service };
}

afterEach(() => { vi.restoreAllMocks(); });

it.each(["node", "selection", "downstream"] as const)("skips disconnected and cloud connections outside %s and strips forged private data", async scope => {
  const repo = new MemoryRepository();
  const { service } = await setup(repo, [image("local", "fake-default", "fake"),
    image("cloud", "cloud-a"), image("unknown", "missing", "cli")]);
  const get = vi.spyOn(repo, "getConnection");
  const read = vi.spyOn(cloud, "readCloudGenerationConfig").mockRejectedValue(new Error("unavailable"));
  const run = await service.createRun({ canvasId: "c", scope, clientRequestId: "local",
    ...(scope === "selection" ? { nodeIds: ["local"] } : { nodeId: "local" }) });
  expect(get).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(run.revisionGraph.nodes).toHaveLength(3);
  expect(JSON.stringify(run.revisionGraph)).not.toMatch(/forged|malicious|__runtime/);
  expect((await repo.listNodeRuns(run.id)).map(node => node.inputJson)).toEqual([
    { historicalInputs: {}, ...(scope === "selection" ? { paidRetryPolicy: "approval-required" } : {}) },
  ]);
  await expect(service.createRun({ canvasId: "c", scope: "node", nodeId: "unknown", clientRequestId: "cli" })).rejects.toThrow("重新绑定");
  await expect(service.createRun({ canvasId: "c", scope: "node", nodeId: "cloud", clientRequestId: "health" })).rejects.toThrow("unavailable");
});

it("preflights once per run, writes the whole selection before scheduling and restores private snapshots after restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "sc-run-scope-"));
  try {
    const path = join(root, "db.json");
    let writes = 0;
    const repo = new FileRepository(path, async (from, to) => {
      if (to === path) writes++;
      return rename(from, to);
    });
    const nodes = Array.from({ length: 20 }, (_, i) => image(String(i), i % 2 ? "cloud-a" : "cloud-b"));
    const { service, enqueueRun } = await setup(repo, nodes);
    const get = vi.spyOn(repo, "getConnection");
    const supplier = vi.spyOn(repo, "getSupplier");
    const config = { endpoint: "https://fixture.invalid", encryptedToken: "fixture" };
    const read = vi.spyOn(cloud, "readCloudGenerationConfig").mockResolvedValue(config);
    const check = vi.spyOn(cloud, "testCloudGeneration").mockResolvedValue({ ready: true, message: "ok" });
    writes = 0;
    const request = { canvasId: "c", clientRequestId: "first", scope: "selection" as const, nodeIds: nodes.map(n => n.id) };
    const run = await service.createRun(request);
    expect(enqueueRun).toHaveBeenCalledWith(run.id);
    expect(writes).toBe(1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(supplier).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    const reopened = new FileRepository(path);
    expect(await reopened.getRun(run.id)).toEqual(run);
    expect(await reopened.listNodeRuns(run.id)).toHaveLength(nodes.length);
    expect((await reopened.listNodeRuns(run.id)).every(row => row.inputJson.paidRetryPolicy === "approval-required")).toBe(true);
    await service.createRun(request);
    expect(check).toHaveBeenCalledTimes(1);
    expect(writes).toBe(1);
    await service.createRun({ ...request, clientRequestId: "second" });
    expect(check).toHaveBeenCalledTimes(2);
    expect(writes).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
