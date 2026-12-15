import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type JsonObject } from "@super-canvas/db";
import type { ProviderAdapter } from "@super-canvas/providers";
import type { ObjectStorage, StoredObject } from "@super-canvas/storage";
import { operationDeclarationFixtures } from "../../core/tests/fixtures/operation-declarations.js";
import { RunService } from "../src/service.js";
import { resolveImageMask } from "../src/image-mask.js";
import { requiresPublicReferenceUrls } from "../src/reference-delivery.js";
import { localReferenceUrls } from "../src/reference-channel.js";
import { uploadCloudReferences } from "../src/cloud-generation.js";
import { validPngBytes } from "./fixtures/image-bytes.js";

vi.mock("../src/image-mask.js", async importOriginal => ({
  ...await importOriginal<typeof import("../src/image-mask.js")>(), resolveImageMask: vi.fn(async () => null),
}));
vi.mock("../src/reference-delivery.js", () => ({ requiresPublicReferenceUrls: vi.fn(() => false) }));
vi.mock("../src/reference-channel.js", async importOriginal => ({
  ...await importOriginal<typeof import("../src/reference-channel.js")>(),
  localReferenceChannelConfigured: vi.fn(() => true),
  localReferenceUrls: vi.fn(async () => { throw Error("Unexpected reference upload in offline fixture"); }),
}));
vi.mock("../src/cloud-generation.js", async importOriginal => ({
  ...await importOriginal<typeof import("../src/cloud-generation.js")>(),
  uploadCloudReferences: vi.fn(async () => { throw Error("Unexpected cloud upload in offline fixture"); }),
}));

class MemoryStorage implements ObjectStorage {
  readonly values = new Map<string, StoredObject>();
  async put(key: string, bytes: Uint8Array, contentType: string) { this.values.set(key, { bytes, contentType }); }
  async get(key: string) { return this.values.get(key) ?? null; }
}

class IsolatedRunService extends RunService {
  constructor(repository: MemoryRepository, storage: ObjectStorage, private readonly fixtureAdapter: ProviderAdapter) {
    super({ repository, storage, executionMode: "inline", pollIntervalMs: 0 });
  }
  override adapters() { return new Map([["fake", this.fixtureAdapter]]); }
}

async function fixture(options: { model?: string; operations?: readonly string[]; hasImage?: boolean; video?: boolean; metadata?: JsonObject } = {}) {
  const repository = new MemoryRepository(), storage = new MemoryStorage();
  const model = options.model ?? "offline-model", kind = options.video ? "video" : "image";
  await repository.saveConnection({ id: "offline-connection", name: "Synthetic account and group", provider: "fake",
    encryptedSecret: null, config: { usage: "canvas", modelGroup: "fixture-group", modelCatalogModels: [{
      id: model, name: model, outputKinds: [kind], ...(options.operations ? { operations: [...options.operations] } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
    }] } });
  await storage.put("reference", validPngBytes, "image/png");
  await repository.saveAsset({ id: "reference", name: "Synthetic PNG", kind: "image", mimeType: "image/png",
    size: validPngBytes.length, storageKey: "reference", metadata: {} });
  const graph: JsonObject = { schemaVersion: 1, nodes: [{ id: "generation", type: "workflow", data: {
    nodeType: `${kind}-generation`, provider: "fake", connectionId: "offline-connection", model,
    parts: [{ type: "text", text: "Offline operation routing fixture" },
      ...(options.hasImage ? [{ type: "asset", assetId: "reference", role: "reference" }] : [])],
    parameters: { quality: "high" }, outputs: [{ id: kind, kind }],
  } }], edges: [] };
  await repository.saveCanvas({ id: "canvas", title: "Offline operation declaration", graph });
  const adapter = {
    testConnection: vi.fn(async () => {}), listModels: vi.fn(async () => []),
    // The sentinel proves that valid/unknown declaration routes still pass the
    // exact adapter's validation, without running generation in this test.
    validate: vi.fn<ProviderAdapter["validate"]>(async () => ({ valid: false,
      issues: [{ code: "fixture_final_validation", message: "Offline final validation sentinel" }] })),
    submit: vi.fn<ProviderAdapter["submit"]>(async () => { throw Error("Unexpected generation submit"); }),
    poll: vi.fn<NonNullable<ProviderAdapter["poll"]>>(async task => ({ ...task, status: "succeeded" })),
    extractOutputs: vi.fn<ProviderAdapter["extractOutputs"]>(async () => [{ kind: "image", data: validPngBytes, mimeType: "image/png" }]),
  };
  return { repository, storage, graph, adapter, service: new IsolatedRunService(repository, storage, adapter) };
}

async function settled(service: RunService, id: string) {
  await vi.waitFor(async () => expect(["failed", "succeeded", "needs_attention"]).toContain((await service.getRun(id))?.run.status), { timeout: 4000 });
  return (await service.getRun(id))!;
}

describe("operation declaration preflight (memory only, no provider IO)", () => {
  const forbiddenNetwork = vi.fn(async () => { throw Error("Network forbidden in offline operation regression"); });
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", forbiddenNetwork); vi.mocked(requiresPublicReferenceUrls).mockReturnValue(false); });
  afterEach(() => {
    expect(forbiddenNetwork).not.toHaveBeenCalled();
    expect(localReferenceUrls).not.toHaveBeenCalled();
    expect(uploadCloudReferences).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it.each(operationDeclarationFixtures)("rejects $supplier / $group / $model / $operation before preparation", async entry => {
    const f = await fixture({ model: entry.model, operations: entry.declaredOperations,
      hasImage: ["image.edit", "video.image-to-video"].includes(entry.operation), video: entry.operation.startsWith("video."), metadata: entry.metadata });
    const savedCanvas = await f.repository.getCanvas("canvas"), savedConnection = await f.repository.getConnection("offline-connection");
    vi.mocked(requiresPublicReferenceUrls).mockReturnValue(true);
    const run = await f.service.createRun({ canvasId: "canvas", scope: "all", clientRequestId: "mismatch" });
    const result = await settled(f.service, run.id);
    expect(result.run.status).toBe("failed");
    expect(result.nodes[0]).toMatchObject({ providerTaskId: null, errorJson: { code: "operation_not_declared",
      source: "local_validation", submissionMayHaveOccurred: false, charge: { status: "not_charged", source: "not_submitted" } } });
    expect(resolveImageMask).not.toHaveBeenCalled();
    expect(requiresPublicReferenceUrls).not.toHaveBeenCalled();
    expect(f.adapter.validate).not.toHaveBeenCalled();
    expect(f.adapter.submit).not.toHaveBeenCalled();
    expect(f.adapter.listModels).not.toHaveBeenCalled();
    expect(await f.repository.getConnection("offline-connection")).toEqual(savedConnection);
    expect((await f.repository.getCanvas("canvas"))?.graph).toEqual(savedCanvas?.graph);
    expect((await f.storage.get("reference"))?.bytes).toEqual(validPngBytes);
  });

  it.each([undefined, [], ["image.generate", "image.edit"], ["future.operation"]])(
    "retains final validation for known matching or unknown declarations %j", async operations => {
      const f = await fixture({ operations, hasImage: true });
      const run = await f.service.createRun({ canvasId: "canvas", scope: "all", clientRequestId: "adapter-validation" });
      const result = await settled(f.service, run.id);
      expect(result.nodes[0]?.errorJson?.code).toBe("fixture_final_validation");
      expect(f.adapter.validate).toHaveBeenCalledOnce();
      expect(f.adapter.validate.mock.calls[0]?.[0]).toMatchObject({ operation: "image.edit", parameters: { quality: "high" } });
      expect(f.adapter.submit).not.toHaveBeenCalled();
    });

  it("restores the original task and operation even when today's declaration omits it", async () => {
    const f = await fixture({ operations: ["image.generate"], hasImage: true });
    const run = await f.repository.createRun({ id: "existing-run", canvasId: "canvas", clientRequestId: "original-request",
      scope: "node", nodeId: "generation", status: "running", revisionGraph: f.graph });
    await f.repository.createNodeRun({ id: "existing-node", workflowRunId: run.id, nodeId: "generation", status: "running", attempt: 1,
      providerTaskId: "original-task", inputJson: { operation: "image.edit", model: "offline-model", provider: "fake",
        connectionId: "offline-connection", parameters: { quality: "high" }, assetIds: ["reference"],
        providerTask: { providerTaskId: "original-task", status: "running" } }, outputAssetIds: [], errorJson: null });
    // A lost original must not trigger rereads/uploads or strand an accepted task.
    f.storage.values.delete("reference");
    await f.service.resumeRun(run.id);
    const result = await settled(f.service, run.id);
    expect(result.run.status).toBe("succeeded");
    expect(result.nodes[0]?.inputJson).toMatchObject({ operation: "image.edit", parameters: { quality: "high" } });
    expect(f.adapter.poll).toHaveBeenCalledOnce();
    expect(f.adapter.poll.mock.calls[0]?.[0].providerTaskId).toBe("original-task");
    expect(f.adapter.validate).not.toHaveBeenCalled();
    expect(f.adapter.submit).not.toHaveBeenCalled();
    expect(resolveImageMask).not.toHaveBeenCalled();
  });

  it.each([{ operationsSource: "inferred" }, { modelFactsSource: "model-api", outputKindsSource: "inferred" }])(
    "keeps inferred catalog lists %j subject to the adapter's exact contract", async metadata => {
      // Recognized image family also retains the pre-existing output-media check.
      const f = await fixture({ model: "gpt-image-2", operations: ["image.generate"], hasImage: true, metadata });
      const run = await f.service.createRun({ canvasId: "canvas", scope: "all", clientRequestId: "inferred-declaration" });
      const result = await settled(f.service, run.id);
      expect(result.nodes[0]?.errorJson?.code).toBe("fixture_final_validation");
      expect(f.adapter.validate).toHaveBeenCalledOnce();
      expect(f.adapter.submit).not.toHaveBeenCalled();
    });
});
