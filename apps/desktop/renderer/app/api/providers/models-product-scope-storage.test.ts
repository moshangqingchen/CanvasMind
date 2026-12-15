import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { FileRepository } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as FileRepository,
  models: [] as ModelDescriptor[], list: vi.fn(), unexpected: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("@super-canvas/runtime", async original => ({ ...await original<typeof import("@super-canvas/runtime")>(),
  getRunService: () => ({ adapters: () => new Map([["openai", { listModels: mocks.list }]]) }) }));
vi.mock("../../../lib/supplier-model-pricing", () => ({ enrichSupplierModelPrices: async (_connection: unknown, models: readonly ModelDescriptor[]) =>
  models.map(model => ({ ...model, metadata: { ...model.metadata, priceLabel: "new current quote" } })) }));
vi.mock("../../../lib/supplier-interface-discovery", async original => ({ ...await original<typeof import("../../../lib/supplier-interface-discovery")>(),
  discoverSupplierModelInterfaces: async (_connection: unknown, models: readonly ModelDescriptor[]) =>
  ({ models: [...models], bindings: [] }) }));
vi.mock("../../../lib/supplier-verification", () => ({ enrichVerifiedSupplierModels: async (_id: string, models: ModelDescriptor[]) => models }));

import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { classifyModelProductScope } from "../../../lib/model-product-scope";
const id = "scope-storage-test";
const text: ModelDescriptor = { id: "declared-language", name: "Saved language", operations: [], outputKinds: ["text"],
  metadata: { outputKindsSource: "declared", priceLabel: "old exact quote", untouchedFirst: { z: 1, a: 2 },
    priceStatus: "published", supplierCatalogModelStale: false, untouchedLast: ["a", "b"] } };
const image: ModelDescriptor = { id: "new-image", name: "Current image", operations: ["image.generate"], outputKinds: ["image"],
  metadata: { outputKindsSource: "declared", operationsSource: "declared" } };
const unknown: ModelDescriptor = { id: "unknown-format", name: "Unspecified output", operations: [], outputKinds: ["text"],
  metadata: { outputKindsSource: "inferred" } };
const reviewVideo: ModelDescriptor = { id: "opaque-visual-record", name: "Unverified visual output", operations: [], outputKinds: ["video"],
  metadata: { outputKindsSource: "inferred", operationsSource: "inferred" } };
const conflict: ModelDescriptor = { id: "conflicting-output", name: "Conflict", operations: ["image.generate"], outputKinds: ["text"],
  metadata: { outputKindsSource: "declared", operationsSource: "declared" } };
const audio: ModelDescriptor = { id: "audio-original", name: "Existing audio", operations: ["music.generate"], outputKinds: ["audio"] };
let path: string;
const read = async (query: string) => {
  const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models${query}`), { params: Promise.resolve({ id }) });
  expect(response.status, `${query}: ${await response.clone().text()}`).toBe(200);
  return response;
};
const stored = async () => (await mocks.repository.getConnection(id))!;
const rows = async () => (await stored()).config.modelCatalogModels as unknown as ModelDescriptor[];
const rowBytes = (model: ModelDescriptor | undefined) => Buffer.from(JSON.stringify(model));
beforeEach(async () => {
  // The isolated runner supplies a project-local TMP; never use an app profile.
  path = join(await mkdtemp(join(tmpdir(), "supercanvas-scope-storage-")), "super-canvas.json");
  mocks.repository = new FileRepository(path);
  mocks.models = [image, unknown, reviewVideo, conflict, audio, { ...text, metadata: { ...text.metadata, priceLabel: "new text quote" } }];
  mocks.list.mockReset().mockImplementation(async () => structuredClone(mocks.models));
  mocks.unexpected.mockReset().mockRejectedValue(new Error("Scope regression must not contact a supplier"));
  vi.stubGlobal("fetch", mocks.unexpected);
  await mocks.repository.saveConnection({ id, name: "Scope storage fixture", provider: "openai", config: {
    baseUrl: "https://scope-fixture.invalid/v1", supplierKey: "scope-fixture", modelGroup: "exact-group", defaultModel: text.id,
    modelScanStatus: "live", modelScanCheckedAt: "2026-10-01T00:00:00Z", modelScanComplete: true,
    scannedModelIds: [text.id, "removed-media"], modelCatalogModels: [text, { ...image, id: "removed-media" }],
  } });
});
afterEach(() => { expect(mocks.unexpected).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

describe("product scope storage and membership stay independent", () => {
  it("readonly and cached projections leave the complete database bytes unchanged", async () => {
    const before = await readFile(path);
    for (const query of ["?readonly=1", "?cached=1"]) {
      const response = await read(query); expect(response.status).toBe(200);
      expect((await response.json() as ModelDescriptor[]).some(row => row.id === text.id)).toBe(false);
      expect(await readFile(path)).toEqual(before);
    }
    mocks.repository = new FileRepository(path);
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("refresh and a new repository preserve excluded bytes, not stale prices or lost media membership", async () => {
    const response = await read("?refresh=1"); expect(response.status).toBe(200);
    const shown = await response.json() as ModelDescriptor[];
    expect(shown.map(row => row.id).sort()).toEqual([image.id, reviewVideo.id, conflict.id].sort());
    expect(classifyModelProductScope(reviewVideo).kind).toBe("unknown");
    expect(shown.find(row => row.id === reviewVideo.id)).toMatchObject({ operations: [], metadata: { canvasRunnable: false } });
    expect(shown.find(row => row.id === conflict.id)?.metadata?.canvasRunnable).toBe(false);
    const connector = (await stored()).config.connector as { models?: { id: string }[] } | undefined;
    expect(connector?.models?.some(row => row.id === conflict.id)).not.toBe(true);
    expect(connector?.models?.some(row => row.id === reviewVideo.id)).not.toBe(true);
    expect((await rows()).some(row => row.id === unknown.id)).toBe(true);
    expect(response.headers.get("X-Model-Inventory-Raw-Count")).toBe("6");
    expect(response.headers.get("X-Model-Inventory-Visible-Count")).toBe("3");
    expect((await stored()).config.scannedModelIds).toEqual(mocks.models.map(row => row.id));
    expect((await stored()).config.defaultModel).toBe(text.id);
    expect((await rows()).some(row => row.id === "removed-media")).toBe(false);
    expect((await rows()).some(row => row.id === audio.id)).toBe(false); // Do not expand the old storage consumer's audio policy.
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    mocks.repository = new FileRepository(path);
    expect((await stored()).config).not.toHaveProperty("modelScopeCurrentModels");
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    const cached = await read("?cached=1"); expect(cached.status).toBe(200);
    expect((await cached.json() as ModelDescriptor[]).map(row => row.id).sort()).toEqual(shown.map(row => row.id).sort());
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
  });
  it("hides an unknown without media signals while preserving its bytes, raw membership and removal history after refresh and restart", async () => {
    const saved = await stored();
    const retainedUnknown: ModelDescriptor = { ...unknown, metadata: { ...unknown.metadata,
      priceLabel: "new current quote", canvasRunnable: false,
      canvasUnavailableReason: "当前目录项没有已接通的图片或视频调用协议", ordered: { z: 1, a: 2 }, untouched: ["a", "b"] } };
    await mocks.repository.saveConnection({ ...saved, config: { ...saved.config, defaultModel: unknown.id,
      scannedModelIds: [unknown.id], modelRemovedModels: [], modelCatalogModels: [retainedUnknown] } });
    mocks.models = [structuredClone(retainedUnknown)];
    expect(classifyModelProductScope(retainedUnknown)).toMatchObject({ kind: "unknown", mediaKinds: [] });
    const originalFile = await readFile(path);
    for (const query of ["?readonly=1", "?cached=1"]) {
      expect(await (await read(query)).json()).toEqual([]);
      expect(await readFile(path)).toEqual(originalFile);
    }
    const response = await read("?refresh=1");
    expect(await response.json()).toEqual([]);
    expect(response.headers.get("X-Model-Scan-Status")).toBe("live");
    expect(response.headers.get("X-Model-Inventory-Raw-Count")).toBe("1");
    expect(response.headers.get("X-Model-Inventory-Visible-Count")).toBe("0");
    expect((await stored()).config.scannedModelIds).toEqual([unknown.id]);
    expect((await stored()).config.defaultModel).toBe(unknown.id);
    expect((await stored()).config.modelRemovedModels).toEqual([]);
    expect(rowBytes((await rows())[0])).toEqual(rowBytes(retainedUnknown));
    mocks.repository = new FileRepository(path);
    const refreshedFile = await readFile(path);
    for (const query of ["?cached=1", "?readonly=1"]) {
      expect(await (await read(query)).json()).toEqual([]);
      expect(await readFile(path)).toEqual(refreshedFile);
    }
    expect(rowBytes((await rows())[0])).toEqual(rowBytes(retainedUnknown));
    expect((await stored()).config.scannedModelIds).toEqual([unknown.id]);
    expect((await stored()).config.modelRemovedModels).toEqual([]);
    expect(mocks.list).toHaveBeenCalledOnce();
  });
  it.each([false, true])("distinguishes raw empty=%s from a nonempty text-only response without promoting historical rows", async empty => {
    mocks.models = empty ? [] : [{ ...text, id: "new-text-only" }];
    const response = await read("?refresh=1"); expect(response.status).toBe(200);
    expect(response.headers.get("X-Model-Scan-Status")).toBe(empty ? "empty" : "live");
    expect(response.headers.get("X-Model-Inventory-Raw-Count")).toBe(empty ? "0" : "1");
    expect(response.headers.get("X-Model-Inventory-Visible-Count")).toBe("0");
    expect(await response.json()).toEqual([]);
    expect((await stored()).config.scannedModelIds).toEqual(mocks.models.map(row => row.id));
    expect((await rows()).map(row => row.id)).toEqual([text.id]);
    expect(rowBytes((await rows())[0])).toEqual(rowBytes(text));
    mocks.repository = new FileRepository(path);
    expect((await stored()).config.modelScanStatus).toBe(empty ? "empty" : "live");
    expect(await (await read("?readonly=1")).json()).toEqual([]);
    expect(rowBytes((await rows())[0])).toEqual(rowBytes(text));
  });
  it("ordinary explicit run preparation may repair current models without rewriting excluded historical rows", async () => {
    const response = await read("?purpose=run"); expect(response.status).toBe(200);
    expect((await response.json() as ModelDescriptor[]).some(row => row.id === text.id)).toBe(false);
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    expect((await stored()).config).not.toHaveProperty("modelScopeCurrentModels");
    mocks.repository = new FileRepository(path);
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("keeps pre-existing audio bytes without adding a newly read audio model or granting it a media operation", async () => {
    const saved = await stored();
    const oldAudio = { ...audio, metadata: { priceLabel: "old audio", priceStatus: "published", ordered: { z: 1, a: 2 } } };
    await mocks.repository.saveConnection({ ...saved, config: { ...saved.config, modelCatalogModels: [text, oldAudio] } });
    mocks.models = [{ ...audio, metadata: { priceLabel: "changed audio" } }, { ...audio, id: "new-audio" }];
    const response = await read("?refresh=1"); expect(response.status).toBe(200); expect(await response.json()).toEqual([]);
    expect((await stored()).config.scannedModelIds).toEqual([audio.id, "new-audio"]);
    expect((await rows()).map(row => row.id)).toEqual([text.id, audio.id]);
    expect(rowBytes((await rows())[1])).toEqual(rowBytes(oldAudio));
    mocks.repository = new FileRepository(path);
    expect(rowBytes((await rows())[1])).toEqual(rowBytes(oldAudio));
  });
  it("does not lose a current same-ID media declaration when its older text row is protected as history", async () => {
    mocks.models = [{ ...image, id: text.id }];
    const response = await read("?refresh=1"); expect(response.status).toBe(200);
    expect(await response.json()).toContainEqual(expect.objectContaining({ id: text.id, outputKinds: ["image"] }));
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    expect((await stored()).config.scannedModelIds).toEqual([text.id]);
    mocks.repository = new FileRepository(path);
    const cached = await read("?readonly=1"); expect(cached.status).toBe(200);
    expect(await cached.json()).toContainEqual(expect.objectContaining({ id: text.id, outputKinds: ["image"] }));
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    const overlay = (await stored()).config.modelScopeCurrentModels as unknown as ModelDescriptor[];
    expect(overlay.map(row => row.id)).toEqual([text.id]);
    const prepared = await read("?purpose=run");
    expect(await prepared.json()).toContainEqual(expect.objectContaining({ id: text.id, outputKinds: ["image"] }));
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    mocks.models = [];
    expect(await (await read("?refresh=1")).json()).toEqual([]);
    expect((await stored()).config.modelScopeCurrentModels).toEqual([]);
    expect((await stored()).config.scannedModelIds).toEqual([]);
    mocks.repository = new FileRepository(path);
    expect(await (await read("?readonly=1")).json()).toEqual([]);
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
  });
  it("keeps a same-ID unknown current overlay across restart without making it visible or replacing text history", async () => {
    mocks.models = [{ ...unknown, id: text.id }];
    const response = await read("?refresh=1");
    expect(await response.json()).toEqual([]);
    expect(response.headers.get("X-Model-Inventory-Raw-Count")).toBe("1");
    expect(response.headers.get("X-Model-Inventory-Visible-Count")).toBe("0");
    expect((await stored()).config.scannedModelIds).toEqual([text.id]);
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    const overlay = (await stored()).config.modelScopeCurrentModels as unknown as ModelDescriptor[];
    expect(overlay).toHaveLength(1);
    expect(overlay[0]).toMatchObject({ id: text.id, operations: [], metadata: { outputKindsSource: "inferred", canvasRunnable: false } });
    const overlayBytes = rowBytes(overlay[0]);
    mocks.repository = new FileRepository(path);
    for (const query of ["?cached=1", "?readonly=1"]) expect(await (await read(query)).json()).toEqual([]);
    expect(rowBytes(((await stored()).config.modelScopeCurrentModels as unknown as ModelDescriptor[])[0])).toEqual(overlayBytes);
    expect((await stored()).config.scannedModelIds).toEqual([text.id]);
    expect(rowBytes((await rows()).find(row => row.id === text.id))).toEqual(rowBytes(text));
    expect(mocks.list).toHaveBeenCalledOnce();
  });
});
