import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { createHash } from "node:crypto";
import { MODEL_INVENTORY_IDENTITY_HEADER, modelInventoryIdentity } from "../../../features/models/inventory-identity";

const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository,
  models: [] as ModelDescriptor[], list: vi.fn(), transport: vi.fn(), unexpectedNetwork: vi.fn(), enrich: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; },
  jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("../../../lib/master-key", () => ({ requireServerMasterKey: () => "selection-test-master" }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(), providerFetch: mocks.transport }));
vi.mock("@super-canvas/runtime", async original => ({ ...await original<typeof import("@super-canvas/runtime")>(),
  getRunService: () => ({ adapters: () => new Map(["openai", "weai"].map(provider => [provider, { listModels: mocks.list }])) }) }));
vi.mock("../../../lib/supplier-model-pricing", () => ({ enrichSupplierModelPrices: async (_connection: unknown, models: readonly ModelDescriptor[]) => [...models] }));
vi.mock("../../../lib/supplier-interface-documents", () => ({ readSupplierInterfaceDocuments: vi.fn(async () => []) }));
vi.mock("../../../lib/weai-pricing-server", () => ({ liveWeAiPricingForGroup: async () => undefined }));
vi.mock("../../../lib/supplier-verification", () => ({ enrichVerifiedSupplierModels: mocks.enrich }));

import { encryptSecret } from "@super-canvas/providers";
import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { savedModelAvailabilityError } from "../../../lib/model-availability";

const id = "selection-preservation";
const read = (query: string, automatic = false) => readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models${query}`),
  { params: Promise.resolve({ id }), ...(automatic ? { supplierRefreshId: "automatic-account-refresh" } : {}) });
const current: ModelDescriptor = { id: "gpt-image-2", name: "Current image", operations: ["image.generate", "image.edit"], outputKinds: ["image"],
  metadata: { canvasRunnable: true, protocol: "openai-images" } };

beforeEach(() => {
  mocks.repository = new MemoryRepository(); mocks.models = [structuredClone(current)];
  mocks.list.mockReset().mockImplementation(async () => structuredClone(mocks.models));
  mocks.enrich.mockReset().mockImplementation(async (_id: string, models: readonly ModelDescriptor[]) => [...models]);
  mocks.transport.mockReset().mockImplementation(async (url, init) => {
    expect(new URL(String(url)).pathname).toBe("/v1/models"); expect(init?.method).toBe("GET");
    return Response.json({ data: mocks.models.map(model => ({ id: model.id, operations: model.operations, output_modalities: model.outputKinds ?? ["text"] })) });
  });
  mocks.unexpectedNetwork.mockReset().mockRejectedValue(new Error("No real network or paid run may execute"));
  vi.stubGlobal("fetch", mocks.unexpectedNetwork);
});
afterEach(() => { expect(mocks.unexpectedNetwork).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

async function fixture(kind: "adapter" | "custom" | "weai" | "agent", selected: unknown) {
  return mocks.repository.saveConnection({ id, name: "Saved user choice", provider: kind === "weai" ? "weai" : "openai",
    encryptedSecret: encryptSecret("selection-fixture-key", "selection-test-master"), config: {
      baseUrl: "https://selection.test/v1", supplierKey: "selection-fixture", usage: kind === "agent" ? "agent" : "canvas", defaultModel: selected as string,
      ...(kind === "custom" ? { customGroup: true } : {}), modelGroup: "saved-group", accountKeyGroup: "saved-group",
      modelScanStatus: "failed", modelScanComplete: false, modelScanLastSuccessAt: "2026-10-01T00:00:00Z",
      modelCatalogModels: [current], scannedModelIds: [current.id], savedUserValues: { duration: 19, resolution: "720p" },
    } });
}

describe("refresh preserves an existing model selection independently of availability", () => {
  it.each(["?readonly=1", "?refresh=1"])("rejects another window's obsolete Key scope before reads or writes on %s", async query => {
    const original = await fixture("adapter", "saved-choice");
    const identity = modelInventoryIdentity({ ...original, apiKeySet: true,
      credentialEpoch: createHash("sha256").update(original.encryptedSecret!).digest("hex") });
    const replacement = await mocks.repository.saveConnection({ ...original, encryptedSecret: "different-window-ciphertext" });
    const before = structuredClone(mocks.repository.exportSnapshot());
    const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models${query}`,
      { headers: { [MODEL_INVENTORY_IDENTITY_HEADER]: encodeURIComponent(identity) } }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(409);
    expect(await mocks.repository.getConnection(id)).toEqual(replacement);
    expect(mocks.repository.exportSnapshot()).toEqual(before);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.transport).not.toHaveBeenCalled();
  });

  it("accepts the current connection scope for a saved-only read without writing", async () => {
    const original = await fixture("adapter", "saved-choice");
    const identity = modelInventoryIdentity({ ...original, apiKeySet: true,
      credentialEpoch: createHash("sha256").update(original.encryptedSecret!).digest("hex") });
    const before = structuredClone(mocks.repository.exportSnapshot());
    const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models?readonly=1`,
      { headers: { [MODEL_INVENTORY_IDENTITY_HEADER]: encodeURIComponent(identity) } }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect(mocks.repository.exportSnapshot()).toEqual(before);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.transport).not.toHaveBeenCalled();
  });

  it("keeps the original Key scope when unscanned run preparation recurses into refresh", async () => {
    const saved = await fixture("adapter", "saved-choice");
    const original = await mocks.repository.saveConnection({ ...saved,
      config: { ...saved.config, supplierSourceId: "offline-test-source", modelScanStatus: "unscanned" } });
    const identity = modelInventoryIdentity({ ...original, apiKeySet: true,
      credentialEpoch: createHash("sha256").update(original.encryptedSecret!).digest("hex") });
    const getConnection = mocks.repository.getConnection.bind(mocks.repository);
    let reads = 0;
    let afterKeyChange: ReturnType<MemoryRepository["exportSnapshot"]> | undefined;
    const readSpy = vi.spyOn(mocks.repository, "getConnection").mockImplementation(async connectionId => {
      if (++reads === 2) {
        await mocks.repository.saveConnection({ ...original, encryptedSecret: "changed-before-recursive-read" });
        afterKeyChange = structuredClone(mocks.repository.exportSnapshot());
      }
      return getConnection(connectionId);
    });
    try {
      const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models?purpose=run`,
        { headers: { [MODEL_INVENTORY_IDENTITY_HEADER]: encodeURIComponent(identity) } }), { params: Promise.resolve({ id }) });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "连接已改变，请重新读取连接后再选择型号" });
      expect(reads).toBe(2);
      expect(afterKeyChange).toBeDefined();
      expect(mocks.repository.exportSnapshot()).toEqual(afterKeyChange);
      expect(mocks.list).not.toHaveBeenCalled();
      expect(mocks.transport).not.toHaveBeenCalled();
      expect(mocks.enrich).not.toHaveBeenCalled();
    } finally { readSpy.mockRestore(); }
  });

  it("accepts a browser-only projected supplier ID without migrating legacy stored ownership", async () => {
    const original = await fixture("adapter", "saved-choice");
    const identity = modelInventoryIdentity({ ...original, apiKeySet: true, supplierIdentityProjected: true,
      config: { ...original.config, supplierId: "display-only-owner" },
      credentialEpoch: createHash("sha256").update(original.encryptedSecret!).digest("hex") });
    const before = structuredClone(mocks.repository.exportSnapshot());
    const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models?readonly=1`,
      { headers: { [MODEL_INVENTORY_IDENTITY_HEADER]: encodeURIComponent(identity) } }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect(mocks.repository.exportSnapshot()).toEqual(before);
    expect((await mocks.repository.getConnection(id))?.config).not.toHaveProperty("supplierId");
    expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.transport).not.toHaveBeenCalled();
  });

  it("discards an old response if its Key changes during the final saved-evidence enrichment", async () => {
    const original = await fixture("adapter", "saved-choice");
    const identity = modelInventoryIdentity({ ...original, apiKeySet: true,
      credentialEpoch: createHash("sha256").update(original.encryptedSecret!).digest("hex") });
    mocks.enrich.mockImplementationOnce(async (_id: string, models: readonly ModelDescriptor[]) => {
      await mocks.repository.saveConnection({ ...original, encryptedSecret: "changed-during-enrichment" });
      return [...models];
    });
    const response = await readProviderModelInventory(new Request(`http://localhost/api/providers/${id}/models?readonly=1`,
      { headers: { [MODEL_INVENTORY_IDENTITY_HEADER]: encodeURIComponent(identity) } }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "连接已改变，请重新读取连接后再选择型号" });
    expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.transport).not.toHaveBeenCalled();
  });
  it.each(["adapter", "custom", "weai"] as const)("keeps the absent %s selection through automatic/manual scans, confirmation-only updates and repository reload", async kind => {
    const selected = "SD2.5特价30-10-10-线路一";
    const original = await fixture(kind, selected);
    let confirmedModels: unknown;
    for (const automatic of [true, false]) {
      const response = await read("?refresh=1", automatic);
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Model-Scan-Complete")).toBe("true");
      const saved = (await mocks.repository.getConnection(id))!;
      expect(saved.config.defaultModel).toBe(selected);
      expect(saved.config.modelScanStatus).toBe("live"); expect(saved.config.modelScanComplete).toBe(true);
      if (automatic) confirmedModels = structuredClone(saved.config.modelCatalogModels);
      else expect(saved.config.modelCatalogModels).toEqual(confirmedModels);
      expect(saved.config.savedUserValues).toEqual(original.config.savedUserValues);
      expect(savedModelAvailabilityError(saved.config)).toContain("已不在");
      // Reopening only the persisted connection simulates cache hydration after
      // restart, with no in-memory scan result supplying a replacement choice.
      const reloaded = new MemoryRepository(); await reloaded.saveConnection(structuredClone(saved)); mocks.repository = reloaded;
      const cached = await read("?cached=1"); expect(cached.status).toBe(200);
      expect((await mocks.repository.getConnection(id))?.config.defaultModel).toBe(selected);
      if (automatic) await mocks.repository.saveConnection({ ...saved, config: { ...saved.config, modelScanComplete: false, modelScanStatus: "failed" } });
    }
  });

  it("retains a present but denied model instead of selecting a runnable sibling", async () => {
    const selected = "saved-denied-model";
    mocks.models.push({ id: selected, name: selected, operations: ["image.generate"], outputKinds: ["image"], metadata: { canvasRunnable: false, canvasUnavailableReason: "上游权限禁止" } });
    await fixture("adapter", selected);
    expect((await read("?refresh=1")).status).toBe(200);
    const saved = (await mocks.repository.getConnection(id))!;
    expect(saved.config.defaultModel).toBe(selected);
    expect(savedModelAvailabilityError(saved.config)).toContain("当前不可用于画布");
  });

  it.each(["adapter", "custom", "weai"] as const)("preserves empty, whitespace and absent defaults for a %s connection", async kind => {
    for (const selected of ["", "  ", undefined]) {
      const original = await fixture(kind, selected);
      if (selected === undefined) {
        delete original.config.defaultModel;
        await mocks.repository.saveConnection(original);
      }
      for (const automatic of [true, false]) {
        expect((await read("?refresh=1", automatic)).status).toBe(200);
        const saved = (await mocks.repository.getConnection(id))!;
        expect(saved.config.defaultModel).toBe(selected);
        expect(Object.hasOwn(saved.config, "defaultModel")).toBe(selected !== undefined);
        expect(saved.config.scannedModelIds).toEqual([current.id]);
        const reloaded = new MemoryRepository();
        await reloaded.saveConnection(structuredClone(saved));
        mocks.repository = reloaded;
        expect((await read("?cached=1&readonly=1")).status).toBe(200);
        expect((await mocks.repository.getConnection(id))?.config.defaultModel).toBe(selected);
      }
    }
  });

  it("excludes text from the mixed Key directory without selecting a default", async () => {
    mocks.models.push({ id: "gpt-5.6", name: "Text", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } });
    await fixture("adapter", "");
    const response = await read("?refresh=1");
    expect(response.status).toBe(200);
    expect((await response.json() as ModelDescriptor[]).map(model => model.id)).toEqual([current.id]);
    const saved = (await mocks.repository.getConnection(id))!;
    expect(saved.config.defaultModel).toBe("");
    expect(saved.config.scannedModelIds).toEqual([current.id, "gpt-5.6"]);
    expect(saved.config.modelScanComplete).toBe(true);
  });

  it.each(["?refresh=1", "?cached=1", ""])("does not refresh or mutate a retired agent connection for %s", async query => {
    const original = await fixture("agent", "retained-text-choice");
    const snapshot = structuredClone(mocks.repository.exportSnapshot());
    const response = await read(query, true);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(await mocks.repository.getConnection(id)).toEqual(original);
    expect(mocks.repository.exportSnapshot()).toEqual(snapshot);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.transport).not.toHaveBeenCalled();
  });

  it("retains an old selection on a complete empty directory and still blocks submitting it", async () => {
    await fixture("adapter", "retained-empty-directory-model"); mocks.models = [];
    expect((await read("?refresh=1")).status).toBe(200);
    const saved = (await mocks.repository.getConnection(id))!;
    expect(saved.config.defaultModel).toBe("retained-empty-directory-model");
    expect(saved.config.modelScanStatus).toBe("empty");
    expect(savedModelAvailabilityError(saved.config)).toContain("列表为空");
  });

  it("preserves the exact saved string and keeps authentication denial on submit/cache reads", async () => {
    await fixture("custom", " original-user-value ");
    mocks.transport.mockResolvedValue(Response.json({ error: { message: "invalid credentials" } }, { status: 401 }));
    expect((await read("?refresh=1")).status).toBe(401);
    const saved = (await mocks.repository.getConnection(id))!;
    expect(saved.config.defaultModel).toBe(" original-user-value ");
    expect(savedModelAvailabilityError(saved.config)).toContain("鉴权失败");
    expect((await read("?cached=1")).status).toBe(401);
    expect((await mocks.repository.getConnection(id))?.config.defaultModel).toBe(" original-user-value ");
  });
});
