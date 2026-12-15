import { describe, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { applyTk1688GrokImageMenuContract } from "./supplier-image-menu-contract";
import { effectiveImageCapabilities } from "./supplier-capabilities";
const state = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository }));
vi.mock("./server", () => ({ get repository() { return state.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "offline-only" }));
import { GET } from "../app/api/providers/[id]/models/route";
const ids = ["grok-imagine-image-2.0", "grok-imagine-image-quality", "grok-imagine-image-2.0@s229c825", "grok-imagine-image-quality@s229c825"];
const model = (id: string, metadata: Record<string, unknown> = {}): ModelDescriptor => ({ id, name: id, operations: ["image.generate", "image.edit"], outputKinds: ["image"],
  parameters: [], metadata: { canvasRunnable: true, ...metadata } });
const config = { supplierKey: "custom-tk", baseUrl: "https://api.tk1688.com/v1", usage: "canvas", modelGroup: "default", modelScanStatus: "live", scannedModelIds: ids };
function controls(value: ModelDescriptor) {
  expect(value.parameters?.find(p => p.key === "size")).toMatchObject({ control: "dimensions", allowCustomValue: true });
  expect(value.parameters?.find(p => p.key === "n")).toMatchObject({ min: 1, max: 128 });
  expect(value.parameters?.find(p => p.key === "response_format")?.options?.map(o => o.value)).toEqual(["url", "b64_json"]);
  expect(value.parameters?.some(p => ["quality", "background", "output_format"].includes(p.key))).toBe(false);
}
describe("Tk Grok controls on the actual saved API projection", () => {
  it.each(["default", "vip"])("rehydrates all exact %s Key rows through readonly API and menu, even without account-derived tk1688Catalog", async group => {
    state.repository = new MemoryRepository();
    const supplier = await state.repository.saveSupplier({ id: "tk-source", supplierKey: "custom-tk", name: "Tk", kind: "openai-compatible", siteUrl: "https://tk1688.com", apiUrl: config.baseUrl,
      scanStatus: "live", catalog: { groups: [] }, state: { version: 1, revision: 1, visibility: "visible", sourceId: "tk-current", fingerprint: "offline", history: [] } });
    const rows = ids.map(id => model(id));
    const connection = await state.repository.saveConnection({ id: "tk-offline", name: "Tk", provider: "openai", encryptedSecret: "unchanged-synthetic-only", config: {
      ...config, supplierId: supplier.id, supplierSourceId: "tk-current", modelGroup: group, accountKeyGroup: group, defaultModel: ids[0], modelCatalogModels: rows,
      userParameters: { size: "3840x2160", size_tier: "4K", aspect_ratio: "16:9", n: 32 } } });
    const before = structuredClone(connection), fetcher = vi.spyOn(globalThis, "fetch");
    try {
      const response = await GET(new Request(`http://localhost/api/providers/${connection.id}/models?cached=1&readonly=1`), { params: Promise.resolve({ id: connection.id }) });
      expect(response.status).toBe(200);const returned = await response.json() as ModelDescriptor[];
      expect(returned.map(value => value.id)).toEqual(ids);
      for (const current of returned) { controls(current);controls(effectiveImageCapabilities({ supplier, connection, model: current, fingerprint: "offline" }).model); }
      expect(await state.repository.getConnection(connection.id)).toEqual(before);expect(fetcher).not.toHaveBeenCalled();
    } finally { fetcher.mockRestore(); }
  });
  it("repairs an accepted cached-policy row's controls without granting a pending or denied policy", () => {
    for (const status of ["accepted", "pending"]) {
      const input = model(ids[0]!, { catalogContractPolicy: 1, catalogContractStatus: status, canvasRunnable: status === "accepted", ...(status === "pending" ? { canvasUnavailableReason: "契约尚未完整读取" } : {}) });
      const result = bindScannedModelProtocols({ provider: "openai", config }, [input]).models[0]!;
      controls(result);expect(result.metadata?.canvasRunnable).toBe(status === "accepted");expect(result.metadata?.catalogContractStatus).toBe(status);
    }
    for (const metadata of [{ source: "manual" }, { source: "paid-test" }]) expect(applyTk1688GrokImageMenuContract({ provider: "openai", config }, model(ids[0]!, metadata)).parameters).toEqual([]);
    for (const extra of [{ scannedModelIds: [] }, { modelScanStatus: "unauthorized" }, { supplierArchived: true }, { usage: "agent" }, { baseUrl: "https://other.example/v1" }])
      expect(applyTk1688GrokImageMenuContract({ provider: "openai", config: { ...config, ...extra } }, model(ids[0]!)).parameters).toEqual([]);
    const denied = applyTk1688GrokImageMenuContract({ provider: "openai", config }, model(ids[0]!, { canvasRunnable: false, catalogMembershipVerified: false, canvasUnavailableReason: "403 forbidden" }));
    expect(denied.metadata).toMatchObject({ canvasRunnable: false, catalogMembershipVerified: false, canvasUnavailableReason: "403 forbidden" });
    expect(applyTk1688GrokImageMenuContract({ provider: "openai", config }, model("grok-imagine-video")).parameters).toEqual([]);
  });
});
