import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { ModelDescriptor } from "@super-canvas/providers";
const state = vi.hoisted(() => ({ supplier: {} as Record<string, unknown>, account: undefined as unknown,
  market: undefined as unknown, calls: [] as string[], loginFailure: false }));
vi.mock("@super-canvas/providers", async importOriginal => ({ ...await importOriginal<typeof import("@super-canvas/providers")>(),
  providerFetch: vi.fn(), fetchProviderJson: async (_fetcher: unknown, url: string, init: RequestInit) => {
    expect(init.method).toBe("GET"); state.calls.push(url);
    if (url.endsWith("/api/user/models")) {
      if (state.account instanceof Error) throw state.account;
      return state.account;
    }
    if (url.endsWith("/api/marketplace/listings")) return state.market;
    if (url.endsWith("/api/status")) return { success: true, data: { payment_fx_rate_cny_per_usd: 6.8896 } };
    throw Error("Unexpected endpoint");
  } }));
vi.mock("./supplier-service", () => ({ getSupplierRecord: vi.fn(async () => state.supplier) }));
vi.mock("./supplier-site-session", () => ({ openSupplierSiteSession: vi.fn(async () => {
  if (state.loginFailure) throw Error("fixture-invalid-token"); return { fetch: vi.fn() };
}), supplierSiteLoginCacheIdentity: vi.fn(() => "fixture-account") }));
import { enrichTk1688ModelInventory, applyTk1688PublicCatalogModel } from "./tk1688-catalog";

const ids = ["tx2.0-480p", "tx2.0-720p", "tx2.0-1080p", "tx2.0f-720p", "tx2.5-480p", "tx2.5-720p", "tx2.5-1080p"];
const rates = [.052253, .114956, .289132, .092314, .076637, .174175, .433697];
const aliases = ids.map(id => `${id}@s56c673`);
const models: ModelDescriptor[] = ids.map(id => ({ id, name: id, provider: "openai", operations: [] }));
const connection = { id: "fixture-vip-key", provider: "openai", config: { supplierId: "fixture-tk", supplierSourceId: "fixture-source",
  baseUrl: "https://api.tk1688.com/v1", accountKeyGroup: "vip", modelGroup: "vip" } };
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
let attempt = 0;
const run = (keyModels = models, overrides = {}) => enrichTk1688ModelInventory(connection, keyModels,
  { force: true, refreshId: `fixture-${++attempt}`, keyCheckedAt: "2026-10-29T11:20:45Z", keySourceUrl: "https://api.tk1688.com/v1/models", ...overrides });
beforeEach(() => {
  state.calls = [];
  state.loginFailure = false;
  state.supplier = { id: "fixture-tk", siteUrl: "https://tk1688.com", apiUrl: "https://api.tk1688.com/v1", state: { sourceId: "fixture-source" } };
  state.account = { success: true, data: [...ids, ...aliases] };
  const items = ids.map((base_model, index) => ({ base_model, alias: aliases[index], charge_type: "per_second", status: "active",
    channel_alive: true, input_price_usd: rates[index], description: base_model.startsWith("tx2.5") ? "SD2.5官渠" : "SD2.0官渠" }));
  state.market = { success: true, data: { items, total: items.length } };
});

describe("manual Tk1688 refresh provenance", () => {
  it("still reads public sources after login failure and enriches only exact self-operated Key IDs", async () => {
    state.loginFailure = true;
    const id = "dreamina-gpt-image-2-5-flare-4k";
    state.market = { success: true, data: { total: 1, fx_rate_cny_per_usd: 6.8896, items: [{ alias: id, base_model: id,
      self_operated: true, charge_type: "per_request", input_price_usd: .084, status: "active", channel_alive: true }] } };
    const rows = await run([{ id, name: id, operations: ["image.generate", "image.edit"] }]);
    expect(state.calls.sort()).toEqual(["https://tk1688.com/api/marketplace/listings", "https://tk1688.com/api/status"].sort());
    expect(rows).toHaveLength(1);
    expect(rows[0]?.metadata).toMatchObject({ tk1688CatalogStale: false, tk1688PermissionSource: "key-inventory+marketplace-exact" });
    expect(rows[0]?.parameters?.map(parameter => parameter.key)).toContain("resolution");
    expect(rows[0]?.pricing).toMatchObject({ currency: "CNY", kind: "per-request" });
  });
  it("records the real Key/account/market identity and source digests without pretending to be a pipeline observation", async () => {
    const rows = await run();
    expect(rows.map(model => model.id)).toEqual([...ids, ...aliases]);
    expect(state.calls.sort()).toEqual(["https://tk1688.com/api/marketplace/listings", "https://tk1688.com/api/status", "https://tk1688.com/api/user/models"].sort());
    for (const [index, id] of ids.entries()) for (const fullId of [id, aliases[index]!]) {
      const model = rows.find(row => row.id === fullId)!;
      expect(model.pricing).toMatchObject({ kind: "per-second", currency: "CNY", billingUnit: "second" });
      expect(model.pricing?.unitAmount).toBeCloseTo(rates[index]! * 6.8896, 8);
      expect(model.metadata?.tk1688MembershipEvidence).toMatchObject({ kind: "manual-three-way", supplierId: "fixture-tk",
        supplierSourceId: "fixture-source", connectionId: "fixture-vip-key", groupIdentity: "name:vip",
        rawKeyModel: fullId === id, matchedKeyModel: id,
        key: { sourceUrl: "https://api.tk1688.com/v1/models", checkedAt: "2026-10-29T11:20:45Z", modelCount: 7, normalizedModelIdsSha256: sha([...ids].sort()) },
        account: { sourceUrl: "https://tk1688.com/api/user/models", modelCount: 14, normalizedModelIdsSha256: sha([...ids, ...aliases].sort()) },
        marketplace: { sourceUrl: "https://tk1688.com/api/marketplace/listings", normalizedPayloadSha256: sha(state.market) } });
      expect(model.metadata?.catalogMembershipDerivation).toBeUndefined();
      const reopened = JSON.parse(JSON.stringify(model)) as ModelDescriptor;
      expect(applyTk1688PublicCatalogModel(reopened, { id: fullId, metadata: { tk1688Catalog: true } }, new Date().toISOString())
        .metadata?.tk1688MembershipEvidence).toEqual(model.metadata?.tk1688MembershipEvidence);
    }
  });
  it.each(["failed-account", "partial-account", "partial-market", "other-key-family", "empty-account"])("does not create alias permission with %s", async scenario => {
    if (scenario === "failed-account") state.account = Error("fixture transport failed");
    if (scenario === "partial-account") state.account = { success: true, data: aliases, has_more: true };
    if (scenario === "partial-market") state.market = { ...(state.market as object), has_more: true };
    if (scenario === "empty-account") state.account = { success: true, data: [] };
    const rows = await run(scenario === "other-key-family" ? [{ id: "other-key-model", name: "Other", operations: [] }] : models);
    expect(rows.some(model => aliases.includes(model.id))).toBe(false);
    expect(rows.some(model => model.metadata?.tk1688MembershipEvidence)).toBe(false);
  });
  it("rejects a changed supplier source before reading and never manufactures missing Key provenance", async () => {
    state.supplier.state = { sourceId: "other-source" };
    expect(await run()).toEqual(models); expect(state.calls).toEqual([]);
    state.supplier.state = { sourceId: "fixture-source" };
    const rows = await run(models, { keySourceUrl: undefined });
    expect(rows.some(model => model.metadata?.tk1688MembershipEvidence)).toBe(false);
  });
});
