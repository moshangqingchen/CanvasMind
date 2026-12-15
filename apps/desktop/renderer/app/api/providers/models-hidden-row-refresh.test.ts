import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { FileRepository, type ProviderConnectionRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";

type ModelWork = { stage: "price" | "document" | "interface" | "example" | "bind" | "cangyuan-price"; id: string; mode?: string };
const mocks = vi.hoisted(() => ({ repository: undefined as unknown as FileRepository,
  models: [] as ModelDescriptor[], work: [] as ModelWork[], tick: 0,
  list: vi.fn(), prices: vi.fn(), interfaces: vi.fn(), cangyuanPrices: vi.fn(), miaowu: vi.fn(), unexpected: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("@super-canvas/runtime", async original => ({ ...await original<typeof import("@super-canvas/runtime")>(),
  getRunService: () => ({ adapters: () => new Map([["openai", { listModels: mocks.list }]]) }) }));
vi.mock("../../../lib/supplier-model-pricing", () => ({ enrichSupplierModelPrices: mocks.prices }));
vi.mock("../../../lib/supplier-interface-discovery", async original => ({ ...await original<typeof import("../../../lib/supplier-interface-discovery")>(),
  discoverSupplierModelInterfaces: mocks.interfaces }));
vi.mock("../../../lib/cangyuan-catalog", async original => ({ ...await original<typeof import("../../../lib/cangyuan-catalog")>(),
  refreshSavedCangyuanPrices: mocks.cangyuanPrices }));
vi.mock("../../../lib/miaowu-server", async original => ({ ...await original<typeof import("../../../lib/miaowu-server")>(),
  scanMiaowuConnection: mocks.miaowu }));
vi.mock("../../../lib/scanned-model-protocols", async original => {
  const actual = await original<typeof import("../../../lib/scanned-model-protocols")>();
  return { ...actual, bindScannedModelProtocols: (...args: Parameters<typeof actual.bindScannedModelProtocols>) => {
    mocks.work.push(...args[1].map(model => ({ stage: "bind" as const, id: model.id })));
    return actual.bindScannedModelProtocols(...args);
  } };
});
vi.mock("../../../lib/supplier-verification", () => ({ enrichVerifiedSupplierModels: async (_id: string, models: ModelDescriptor[]) => models }));

import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { classifyModelProductScope } from "../../../lib/model-product-scope";
import { MIAOWU_PRESET_ID } from "../../../lib/miaowu-presets";

const connectionId = "hidden-row-refresh";
const oldAt = "2026-10-01T00:00:00.000Z";
const hiddenText: ModelDescriptor = { id: "hidden-language", name: "历史文本", operations: [], outputKinds: ["text"],
  metadata: { outputKindsSource: "declared", priceLabel: "原始文本报价", priceCheckedAt: oldAt,
    priceLastAttemptAt: oldAt, ordered: { z: "原始", a: 2 } } };
const hiddenUnknown: ModelDescriptor = { id: "opaque-format", name: "历史未知", operations: [], outputKinds: ["text"],
  metadata: { outputKindsSource: "inferred", operationsSource: "inferred", priceLabel: "原始未知报价",
    priceCheckedAt: oldAt, priceLastAttemptAt: oldAt, ordered: { z: 1, a: "保留" }, untouched: [3, 2, 1] } };
const image: ModelDescriptor = { id: "gpt-image-2", name: "图片样本", operations: ["image.generate", "image.edit"], outputKinds: ["image"],
  metadata: { outputKindsSource: "declared", operationsSource: "declared" } };
const video: ModelDescriptor = { id: "sora-2", name: "视频样本", operations: ["video.generate"], outputKinds: ["video"],
  metadata: { outputKindsSource: "declared", operationsSource: "declared" } };
const signalledUnknown: ModelDescriptor = { id: "opaque-visual-record", name: "有视频信号的未知样本", operations: [], outputKinds: ["video"],
  metadata: { outputKindsSource: "inferred", operationsSource: "inferred" } };
const visible = [image, signalledUnknown, video];
// Interleaving catches a partition/merge that changes visible request order.
const mixed = [hiddenUnknown, image, hiddenText, signalledUnknown, video];
const hiddenIds = new Set([hiddenText.id, hiddenUnknown.id]);
const bytes = (row: ModelDescriptor | undefined) => Buffer.from(JSON.stringify(row), "utf8");
const rawRows = (connection: ProviderConnectionRecord) => connection.config.modelCatalogModels as unknown as ModelDescriptor[];
const stored = async () => (await mocks.repository.getConnection(connectionId))!;
let path: string;

async function fixture(rows: readonly ModelDescriptor[], partialMiaowu = false) {
  // Test runner supplies a project-local TMP. Never remove previous test files.
  path = join(await mkdtemp(join(tmpdir(), "supercanvas-hidden-refresh-")), "super-canvas.json");
  mocks.repository = new FileRepository(path);
  mocks.models = structuredClone([...rows]);
  await mocks.repository.saveConnection({ id: connectionId, name: "Hidden row refresh fixture", provider: "openai", config: {
    baseUrl: partialMiaowu ? "https://api.miaowuai.store" : "https://scope-fixture.invalid/v1",
    supplierKey: partialMiaowu ? "miaowu" : "scope-fixture", modelGroup: "default", defaultModel: image.id,
    ...(partialMiaowu ? { preset: MIAOWU_PRESET_ID } : {}),
    modelScanStatus: "live", modelScanComplete: true, modelScanCheckedAt: oldAt, modelScanLastSuccessAt: oldAt,
    scannedModelIds: rows.map(row => row.id), modelCatalogModels: structuredClone([...rows]) as never,
  } });
  mocks.work = [];
  mocks.tick = 0;
}
async function read(query: string) {
  const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${connectionId}/models${query}`),
    { params: Promise.resolve({ id: connectionId }) });
  expect(response.status, await response.clone().text()).toBe(200);
  return { response, rows: await response.json() as ModelDescriptor[] };
}
function expectNoHiddenWork() {
  // Offline binding can recover an already known exact contract before optional
  // discovery. It is not a per-model network/document enrichment request.
  expect(mocks.work.filter(item => item.stage !== "bind" && hiddenIds.has(item.id)),
    "hidden rows must not reach per-model price/docs/interface/example work").toEqual([]);
}
async function expectHiddenBytes() {
  const rows = rawRows(await stored());
  for (const original of [hiddenText, hiddenUnknown]) expect(bytes(rows.find(row => row.id === original.id)), original.id).toEqual(bytes(original));
}

beforeEach(() => {
  mocks.list.mockReset().mockImplementation(async () => structuredClone(mocks.models));
  mocks.prices.mockReset().mockImplementation(async (_connection: unknown, rows: readonly ModelDescriptor[], force = false, network = true) =>
    rows.map(model => {
      mocks.work.push({ stage: "price", id: model.id, mode: `${force}/${network}` });
      const stamp = `new-price-sample-${++mocks.tick}`;
      // Deliberately change every invocation. The former constant-value mock
      // could not detect unwanted writes to already hidden unknown rows.
      return { ...model, metadata: { ...model.metadata, priceLabel: `本次报价 ${model.id}`, priceCheckedAt: stamp, priceLastAttemptAt: stamp } };
    }));
  mocks.interfaces.mockReset().mockImplementation(async (_connection: unknown, rows: readonly ModelDescriptor[]) => {
    for (const model of rows) for (const stage of ["document", "example", "interface"] as const) mocks.work.push({ stage, id: model.id });
    return { models: rows.map(model => ({ ...model, metadata: { ...model.metadata, documentReadAt: `new-document-${++mocks.tick}` } })), bindings: [] };
  });
  mocks.cangyuanPrices.mockReset().mockImplementation(async (_connection: unknown, rows: readonly ModelDescriptor[]) => {
    mocks.work.push(...rows.map(model => ({ stage: "cangyuan-price" as const, id: model.id })));
    return rows.map(model => ({ ...model, metadata: { ...model.metadata, savedPriceReadAt: `new-cangyuan-${++mocks.tick}` } }));
  });
  mocks.miaowu.mockReset().mockImplementation(async () => ({ status: "live", complete: false, checkedAt: "2026-11-17T00:00:00Z",
    modelIds: mocks.models.map(model => model.id), mediaDirectory: { status: "failed", httpStatus: 503 },
    connection: { ...await stored(), config: { ...(await stored()).config, connector: { models: structuredClone(mocks.models) } } } }));
  mocks.unexpected.mockReset().mockRejectedValue(new Error("Hidden-row regression must not contact a supplier"));
  vi.stubGlobal("fetch", mocks.unexpected);
});
afterEach(async () => {
  await mocks.repository?.flush();
  expect(mocks.unexpected).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("hidden inventory rows stay outside per-model refresh work", () => {
  it.each([
    ["complete refresh", "?refresh=1"], ["cached projection", "?cached=1"], ["readonly projection", "?readonly=1"],
    ["ordinary saved rebind", ""], ["run preparation", "?purpose=run"], ["partial Miaowu refresh", "?refresh=1", true],
  ] as const)("%s keeps visible call counts/order and hidden byte identity", async (_name, query, partialMiaowu: boolean = false) => {
    expect(classifyModelProductScope(signalledUnknown).kind).toBe("unknown");
    await fixture(visible, partialMiaowu);
    const control = await read(query);
    const expectedWork = structuredClone(mocks.work);
    expect(expectedWork.length).toBeGreaterThan(0);
    await mocks.repository.flush();
    await fixture(mixed, partialMiaowu);
    const result = await read(query);
    expectNoHiddenWork();
    expect(mocks.work.filter(item => item.stage !== "bind" || !hiddenIds.has(item.id))).toEqual(expectedWork);
    expect(result.rows.map(row => row.id)).toEqual(control.rows.map(row => row.id));
    expect(new Set(result.rows.map(row => row.id))).toEqual(new Set(visible.map(row => row.id)));
    expect((await stored()).config.scannedModelIds).toEqual(mixed.map(row => row.id));
    expect(result.response.headers.get("X-Model-Inventory-Raw-Count")).toBe("5");
    expect(result.response.headers.get("X-Model-Inventory-Visible-Count")).toBe("3");
    await expectHiddenBytes();
    await mocks.repository.flush();
    mocks.repository = new FileRepository(path);
    await expectHiddenBytes();
  });

  it("preserves original UTF-8 bytes through refresh, flush, repository restart and saved-only reads", async () => {
    await fixture(mixed);
    await read("?refresh=1");
    expectNoHiddenWork();
    await expectHiddenBytes();
    await mocks.repository.flush();
    const diskAfterQuit = await readFile(path);
    mocks.repository = new FileRepository(path);
    await expectHiddenBytes();
    for (const query of ["?cached=1", "?readonly=1"]) {
      expect((await read(query)).rows.map(row => row.id)).not.toContain(hiddenUnknown.id);
      await expectHiddenBytes();
      expect(await readFile(path)).toEqual(diskAfterQuit);
    }
    expectNoHiddenWork();
    expect((await stored()).config.scannedModelIds).toEqual(mixed.map(row => row.id));
  });

  it("does not permanently freeze an old unknown ID once its next receipt gains a media signal", async () => {
    await fixture(mixed);
    await read("?refresh=1");
    await expectHiddenBytes();
    const promoted: ModelDescriptor = { ...hiddenUnknown, name: "当前图片声明", operations: ["image.generate"], outputKinds: ["image"],
      metadata: { ...hiddenUnknown.metadata, operationsSource: "declared", outputKindsSource: "declared" } };
    mocks.models = mocks.models.map(row => row.id === hiddenUnknown.id ? promoted : row);
    mocks.work = [];
    const result = await read("?refresh=1");
    expect(result.rows).toContainEqual(expect.objectContaining({ id: promoted.id, outputKinds: ["image"],
      metadata: expect.objectContaining({ priceLabel: `本次报价 ${promoted.id}` }) }));
    for (const stage of ["price", "bind", "document", "example", "interface"]) expect(mocks.work.some(item => item.id === promoted.id && item.stage === stage), stage).toBe(true);
    expect(mocks.work.some(item => item.stage !== "bind" && item.id === hiddenText.id)).toBe(false);
    await mocks.repository.flush();
    mocks.repository = new FileRepository(path);
    expect((await read("?readonly=1")).rows).toContainEqual(expect.objectContaining({ id: promoted.id, outputKinds: ["image"] }));
    expect(bytes(rawRows(await stored()).find(row => row.id === hiddenText.id))).toEqual(bytes(hiddenText));
  });
});
