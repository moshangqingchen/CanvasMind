import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ supplier: vi.fn(), connections: vi.fn(), mask: vi.fn(), public: vi.fn(), list: vi.fn() }));
vi.mock("../../../lib/server", () => ({ repository: { getSupplier: mocks.supplier, listConnections: mocks.connections }, maskConnection: mocks.mask }));
vi.mock("../../../lib/supplier-service", () => ({ listSupplierRecords: mocks.list, publicSupplierRecord: mocks.public,
  supplierOwnsStoredConnection: (s: { id: string }, c: { config: { supplierId: string } }) => s.id === c.config.supplierId }));
import { GET } from "./[id]/refresh-snapshot/route";
const supplier = { id: "supplier-a", state: { sourceId: "source-a", visibility: "visible" } };
beforeEach(() => { vi.clearAllMocks(); mocks.supplier.mockResolvedValue(supplier); mocks.public.mockImplementation(s => s);
  mocks.mask.mockImplementation(c => ({ id: c.id, config: c.config, apiKeySet: true })); });
afterEach(() => vi.unstubAllGlobals());
describe("per-supplier saved refresh snapshot", () => {
  it("returns only the exact supplier's current namespace through the existing public masks", async () => {
    mocks.connections.mockResolvedValue([
      { id: "own", encryptedSecret: "opaque-secret", config: { supplierId: supplier.id, supplierSourceId: "source-a" } },
      { id: "other", config: { supplierId: "supplier-b", supplierSourceId: "source-a" } },
      { id: "old", config: { supplierId: supplier.id, supplierSourceId: "old-source" } },
      { id: "archived", config: { supplierId: supplier.id, supplierSourceId: "source-a", supplierArchived: true } },
    ]);
    const response = await GET(new Request("http://localhost/api/suppliers/supplier-a/refresh-snapshot"), { params: Promise.resolve({ id: supplier.id }) });
    expect(response.ok).toBe(true);
    const value = await response.json(); expect(value.connections.map((c: { id: string }) => c.id)).toEqual(["own"]);
    expect(mocks.mask).toHaveBeenCalledTimes(1); expect(mocks.public).toHaveBeenCalledWith(supplier);
    expect(JSON.stringify(value)).not.toContain("opaque-secret");
  });
  it("rejects an account replacement during the local read instead of publishing old results", async () => {
    mocks.supplier.mockResolvedValueOnce(supplier).mockResolvedValueOnce({ ...supplier, state: { ...supplier.state, sourceId: "replacement" } });
    mocks.connections.mockResolvedValue([]);
    expect((await GET(new Request("http://localhost"), { params: Promise.resolve({ id: supplier.id }) })).status).toBe(409);
    expect(mocks.mask).not.toHaveBeenCalled();
  });
});
