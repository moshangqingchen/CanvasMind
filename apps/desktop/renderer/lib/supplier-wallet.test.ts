import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupplierRecord } from "@super-canvas/db";
import { readSupplierWallet } from "./supplier-wallet";

const mocks = vi.hoisted(() => ({
  repository: { listConnections: vi.fn(), getConnection: vi.fn(), getSupplier: vi.fn() },
  transport: vi.fn(), readers: vi.fn(),
}));
vi.mock("./server", () => ({ repository: mocks.repository }));
vi.mock("./catalog-pipeline-readers", () => ({ catalogPipelineReaders: mocks.readers }));
vi.mock("@super-canvas/providers", () => ({ fetchProviderJson: mocks.transport, providerFetch: vi.fn() }));

const origin = "https://vapi.chuangxiangai.asia";
const supplier = {
  id: "site", supplierKey: "space", kind: "auto", siteUrl: origin, apiUrl: origin,
  state: {
    visibility: "visible", sourceId: "current",
    siteLogin: { username: "member", encryptedPassword: "password-cipher", siteUrl: origin },
    keySync: { checkedAt: "2026-12-01T15:00:00Z" },
    billing: { sourceId: "current", status: "failed", sourceUrl: origin + "/api/v1/user/profile", lastSuccessAt: "2026-10-15T00:00:00Z" },
  },
} as SupplierRecord;
const row = {
  id: "imported", provider: "openai", encryptedSecret: "cipher", config: {
    baseUrl: origin, usage: "canvas", supplierId: "site", supplierSourceId: "current", supplierKey: "space",
    accountKeyId: "50", accountKeyGroup: "生图", modelGroup: "生图", accountKeyGroupId: "43",
    accountKeyImportedAt: "2026-10-10T12:00:00Z", modelScanStatus: "live",
  },
};
const reply = { mode: "unrestricted", balance: 0, remaining: 0, unit: "USD", usage: { total: { actual_cost: 100 } } };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.repository.getSupplier.mockResolvedValue(supplier);
  mocks.repository.listConnections.mockResolvedValue([row, { ...row, id: "second" }]);
  mocks.repository.getConnection.mockResolvedValue(row);
  mocks.readers.mockResolvedValue({ apiKey: "dummy-secret" });
  mocks.transport.mockResolvedValue(reply);
});

describe("Chuangxiang account wallet", () => {
  it("reads one account balance, including zero, without summing keys or mislabeling credits", async () => {
    const snapshot = await readSupplierWallet(supplier);
    expect(mocks.transport).toHaveBeenCalledTimes(1);
    expect(mocks.transport).toHaveBeenCalledWith(expect.any(Function), origin + "/v1/usage", {
      method: "GET", cache: "no-store", redirect: "error", headers: { authorization: "Bearer dummy-secret" },
    }, expect.objectContaining({ phase: "connect", timeoutMs: 12000 }));
    expect(snapshot).toMatchObject({ balance: 0, unit: "credits", sourceId: "current", status: "partial", sourceUrl: origin + "/v1/usage" });
    expect(snapshot?.used).toBeUndefined();
    expect(snapshot?.todayUsed).toBeUndefined();
    expect(JSON.stringify(snapshot)).not.toMatch(/dummy-secret|password-cipher|USD/);
  });
  it.each([
    { mode: "quota_limited" }, { mode: "subscription" }, { subscription: {} }, { quota: {} },
    { error: "denied" }, { success: false }, { code: 403 }, { remaining: 1 },
    { balance: undefined }, { balance: null }, { balance: "0" }, { balance: Infinity },
  ])("ignores unusable or key-only responses %j", async patch => {
    mocks.transport.mockResolvedValue({ ...reply, ...patch });
    expect(await readSupplierWallet(supplier)).toBeUndefined();
    expect(mocks.transport).toHaveBeenCalledTimes(1);
  });
  it.each([
    { baseUrl: origin + ".invalid" }, { supplierId: "other" }, { supplierSourceId: "old" }, { supplierKey: "other" },
    { usage: "disabled" }, { supplierArchived: true }, { accountKeyGroup: "other" }, { accountKeyId: undefined },
    { accountKeyImportedAt: "2026-12-11T09:00:00Z" }, { modelScanStatus: "unauthorized" },
  ])("does not decrypt an unbound connection %j", async patch => {
    mocks.repository.listConnections.mockResolvedValue([{ ...row, config: { ...row.config, ...patch } }]);
    expect(await readSupplierWallet(supplier)).toBeUndefined();
    expect(mocks.readers).not.toHaveBeenCalled();
    expect(mocks.transport).not.toHaveBeenCalled();
  });
  it("rejects an alternative site or an unverified new login", async () => {
    expect(await readSupplierWallet({ ...supplier, siteUrl: "https://platform.frimodel.com" })).toBeUndefined();
    expect(await readSupplierWallet({ ...supplier, apiUrl: origin + "/relay" })).toBeUndefined();
    expect(await readSupplierWallet({ ...supplier, state: { ...supplier.state!, billing: undefined } })).toBeUndefined();
    expect(mocks.repository.listConnections).not.toHaveBeenCalled();
  });
  it("discards the reply after a login or key switch", async () => {
    mocks.repository.getSupplier.mockResolvedValueOnce(supplier).mockResolvedValueOnce({ ...supplier,
      state: { ...supplier.state, siteLogin: { ...supplier.state?.siteLogin, username: "new-account" } } });
    expect(await readSupplierWallet(supplier)).toBeUndefined();
    mocks.repository.getConnection.mockResolvedValueOnce({ ...row, encryptedSecret: "changed" });
    expect(await readSupplierWallet(supplier)).toBeUndefined();
    expect(mocks.transport).toHaveBeenCalledTimes(2);
  });
  it("does not expose a network error or retry with another key", async () => {
    mocks.transport.mockRejectedValue(new Error("dummy-secret"));
    expect(await readSupplierWallet(supplier)).toBeUndefined();
    expect(mocks.transport).toHaveBeenCalledTimes(1);
  });
});
