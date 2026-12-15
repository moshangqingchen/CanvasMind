import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import { RunService } from "@super-canvas/runtime";
import { AutoInterfaceAdapter, GenericRestAdapter, StaticConnectionResolver, encryptSecret, type ModelDescriptor, type NormalizedRequest } from "@super-canvas/providers";
import { remainingVideoTransport } from "@super-canvas/providers/remaining-video-contracts";
import { normalizedParametersForModel } from "../../../lib/model-parameters";
const actual = JSON.parse(readFileSync(new URL("../../../lib/fixtures/miaowu-chat-model-installed-141.json", import.meta.url), "utf8")) as { model: ModelDescriptor };
const snapshot = JSON.parse(readFileSync(new URL("../../../lib/fixtures/miaowu-fast-deal-installed-140.json", import.meta.url), "utf8"));
const cyber = JSON.parse(readFileSync(new URL("../../../lib/fixtures/cyberafei-empty-chat-models-installed-141.json", import.meta.url), "utf8")) as Array<{ connectionId: string; model: ModelDescriptor; config: { baseUrl: string; group: string }; submit: unknown; override: unknown }>;
const state = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, service: undefined as unknown as RunService,
  transport: vi.fn(), ambient: vi.fn(), scan: vi.fn(), cyberScan: vi.fn(), requests: [] as NormalizedRequest[], connectionId: "", modelId: "", requestNo: 0 }));
vi.mock("../../../lib/server", () => ({ get repository() { return state.repository; }, get runService() { return state.service; },
  publicRunSnapshot: (value: unknown) => value, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("../../../lib/miaowu-server", async original => ({ ...await original<typeof import("../../../lib/miaowu-server")>(), scanMiaowuConnection: state.scan }));
vi.mock("../../../lib/cyberafei-server", async original => ({ ...await original<typeof import("../../../lib/cyberafei-server")>(), scanCyberAfeiConnection: state.cyberScan }));
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));
import { POST } from "./route";
let stop: AbortController;
beforeEach(async () => {
  vi.stubEnv("MASTER_KEY", "offline-runtime-fixture-only");vi.stubEnv("SUPERCANVAS_DESKTOP", "true");vi.stubEnv("SUPERCANVAS_DRAIN_FILE", "");
  state.repository = new MemoryRepository();state.requests = [];state.requestNo = 0;state.connectionId = snapshot.connection.id;state.modelId = actual.model.id;state.cyberScan.mockReset();state.transport.mockReset().mockResolvedValue(Response.json({ choices: [{ message: { content: "Offline capture only: no output asset" } }] }));
  state.ambient.mockReset().mockRejectedValue(Error("No real network or generation permitted"));vi.stubGlobal("fetch", state.ambient);
  state.scan.mockReset().mockResolvedValue({ status: "live", complete: true, modelIds: [actual.model.id], checkedAt: "2026-11-11T12:00:00Z" });
  const supplier = await state.repository.saveSupplier({ ...structuredClone(snapshot.supplier), catalog: { groups: [] }, scanStatus: "live", scanComplete: true });
  const connector = { ...remainingVideoTransport("miaowu", actual.model.id, { model: actual.model })!, models: [actual.model], restrictModels: true };
  const connection = await state.repository.saveConnection({ ...structuredClone(snapshot.connection), encryptedSecret: encryptSecret("offline-key", "offline-runtime-fixture-only"), config: {
    ...snapshot.connection.config, supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId,
    modelScanStatus: "live", modelScanComplete: true, scannedModelIds: [actual.model.id], modelCatalogModels: [actual.model], connector } });
  const fallback = new StaticConnectionResolver([{ id: connection.id, provider: "rest", baseUrl: "https://api.miaowuai.store", apiKey: "offline-key", settings: connection.config }]);
  stop = new AbortController();state.service = new RunService({ repository: state.repository, storage: { put: async () => {}, get: async () => null },
    pollIntervalMs: 0, shutdownSignal: stop.signal });
  vi.spyOn(state.service, "adapters").mockImplementation(resolver => {
    const active = resolver ?? fallback, adapter = new AutoInterfaceAdapter(active, new GenericRestAdapter(active, { fetch: state.transport }), { fetch: state.transport });
    const submit = adapter.submit.bind(adapter);vi.spyOn(adapter, "submit").mockImplementation(request => { state.requests.push(structuredClone(request));return submit(request); });
    return new Map([["rest", adapter]]);
  });
});
afterEach(() => { stop.abort();expect(state.ambient).not.toHaveBeenCalled();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs(); });
async function submit(parameters: Record<string, unknown>) {
  const canvas = await state.repository.saveCanvas({ id: "offline-canvas", graph: { schemaVersion: 1, nodes: [{ id: "video", type: "workflow", position: { x: 0, y: 0 }, data: {
    nodeType: "video-generation", provider: "rest", connectionId: state.connectionId, model: state.modelId,
    parts: [{ type: "text", text: "offline current Chat video request" }], parameters,
    inputs: [{ id: "prompt", kind: "text", multiple: true }], outputs: [{ id: "video", kind: "video" }] } }], edges: [] } });
  const response = await POST(new Request("http://localhost/api/runs", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ canvasId: canvas.id, clientRequestId: `offline-request-${++state.requestNo}`, expectedRevision: canvas.revision, scope: "node", nodeId: "video" }) }));
  return { response, body: await response.json() };
}
async function savedParameters() {
  const canvas = await state.repository.getCanvas("offline-canvas");
  const nodes = canvas!.graph.nodes as Array<{ data: Record<string, unknown> }>;
  return nodes[0]!.data.parameters;
}
describe("real runs route and RunService preserve explicit Chat empty video parameters", () => {
  it("sends clean UI parameters through frozen runtime input to only model/messages/stream without default n", async () => {
    const parameters = normalizedParametersForModel("video-generation", "rest", actual.model, {});expect(parameters).toEqual({});
    const { response, body } = await submit(parameters);expect(response.status, JSON.stringify(body)).toBe(201);
    await vi.waitFor(() => expect(state.transport).toHaveBeenCalledOnce());
    expect(String(state.transport.mock.calls[0]![0])).toBe("https://api.miaowuai.store/v1/chat/completions");
    const requestBody = JSON.parse(String(state.transport.mock.calls[0]![1]?.body));expect(Object.keys(requestBody).sort()).toEqual(["messages", "model", "stream"]);
    expect(requestBody).toEqual({ model: actual.model.id, stream: false, messages: [{ role: "user", content: "offline current Chat video request" }] });
    expect(state.requests).toHaveLength(1);expect(state.requests[0]!.parameters).toEqual({});
    await vi.waitFor(async () => expect(["failed", "needs_attention"]).toContain((await state.service.getRun(body.run.id))?.run.status));
    expect(await savedParameters()).toEqual({});
  });
  it.each([{ n: 1 }, { ratio: "1280:720" }, { duration: 12 }, { resolution: "480p" }, { n: 2, ratio: "4:3", duration: 8 }])(
    "rejects unmapped saved fields %j before mock transport, preserving original canvas values", async parameters => {
      const old = structuredClone(parameters), { response, body } = await submit(parameters);
      if (response.status === 201) await vi.waitFor(async () => expect(["failed", "needs_attention"]).toContain((await state.service.getRun(body.run.id))?.run.status));
      else expect(response.status, JSON.stringify(body)).toBe(422);
      expect(state.transport).not.toHaveBeenCalled();expect(parameters).toEqual(old);
      expect(await savedParameters()).toEqual(old);
      const refusal = body.run?.id ? await state.service.getRun(body.run.id) : body;
      expect(JSON.stringify(refusal)).toMatch(/没有此独立字段的映射|已保留|invalid_parameter/u);
    });
});

describe("same explicit Chat contract in four actual Cyber connections/models", () => {
  it.each(cyber)("passes clean $model.id through runs/runtime and refuses old count/ratio before transport", async row => {
    state.connectionId = row.connectionId;state.modelId = row.model.id;
    const supplier = await state.repository.saveSupplier({ id: "cyber-source", name: "Offline Cyber source", supplierKey: "cyberafei", kind: "newapi", siteUrl: row.config.baseUrl, apiUrl: row.config.baseUrl,
      scanStatus: "live", scanComplete: true, state: { version: 1, revision: 1, visibility: "visible", sourceId: "same-cyber-source", fingerprint: "offline", history: [] }, catalog: { groups: [] } });
    await state.repository.saveConnection({ id: row.connectionId, name: row.config.group, provider: "rest", encryptedSecret: encryptSecret("offline-key", "offline-runtime-fixture-only"), config: {
      preset: "cyberafei-api", supplierKey: "cyberafei", supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, baseUrl: row.config.baseUrl,
      accountKeyGroup: row.config.group, modelGroup: row.config.group, usage: "canvas", modelScanStatus: "live", modelScanComplete: true, scannedModelIds: [row.model.id], modelCatalogModels: [row.model],
      connector: { ...remainingVideoTransport("cyberafei", row.model.id, { model: row.model, group: row.config.group })!, restrictModels: true, models: [row.model] } } });
    state.cyberScan.mockResolvedValue({ status: "live", modelIds: [row.model.id], canvasModels: [row.model], marketplaceGroup: { models: [{ ...row.model, canvasRunnable: true }] } });
    const parameters = normalizedParametersForModel("video-generation", "rest", row.model, {});expect(parameters).toEqual({});
    const clean = await submit(parameters);expect(clean.response.status, JSON.stringify(clean.body)).toBe(201);
    await vi.waitFor(() => expect(state.transport).toHaveBeenCalledOnce());
    const body = JSON.parse(String(state.transport.mock.calls[0]![1]?.body));expect(Object.keys(body).sort()).toEqual(["messages", "model", "stream"]);expect(body.model).toBe(row.model.id);
    expect(state.requests.at(-1)?.parameters).toEqual({});
    await vi.waitFor(async () => expect(["failed", "needs_attention"]).toContain((await state.service.getRun(clean.body.run.id))?.run.status));
    const old = { n: 1, ratio: "1280:720", duration: 5 }, rejected = await submit(old);
    if(rejected.response.status === 201) await vi.waitFor(async () => expect(["failed", "needs_attention"]).toContain((await state.service.getRun(rejected.body.run.id))?.run.status));
    else expect(rejected.response.status).toBe(422);
    expect(state.transport).toHaveBeenCalledOnce();expect(await savedParameters()).toEqual(old);
    const refusal = rejected.body.run?.id ? await state.service.getRun(rejected.body.run.id) : rejected.body;
    expect(JSON.stringify(refusal)).toMatch(/没有此独立字段的映射|已保留|invalid_parameter/u);
  });
});
