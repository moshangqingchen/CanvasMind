import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, SupplierConflictError } from "@super-canvas/db";
import { SupplierLoginError } from "@super-canvas/providers";
const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, login: vi.fn(), wallet: vi.fn() }));
vi.mock("./server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({error}, {status}) }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(), loginSupplierSite: mocks.login }));
vi.mock("./supplier-wallet", () => ({ readSupplierWallet: mocks.wallet }));
import { createSupplierRecord, patchSupplierRecord } from "./supplier-service";
import { liveSupplierBalance } from "./supplier-balance";
import { readSupplierBalance } from "./supplier-billing-read";
import { balancePresentation } from "./supplier-billing-display";
import { GET } from "../app/api/suppliers/route";
import { POST } from "../app/api/suppliers/[id]/balance/route";

beforeEach(() => {
  mocks.repository = new MemoryRepository();
  mocks.login.mockReset();
  mocks.wallet.mockReset();
});
afterEach(() => { vi.useRealTimers(); });
let counter = 0;
async function fixture() {
  const fresh = await createSupplierRecord({ name: "测试余额" + counter, siteUrl: "https://site" + (++counter) + ".invalid", kind: "newapi" });
  return patchSupplierRecord(fresh.id, { siteLogin: { username: "fixture-name", password: "mock-secret" } });
}
describe("account-only balance reads", () => {
  it("uses the official account quota and display unit, coalesces calls and never persists or reads usage", async () => {
    const supplier = await fixture();
    const before = await mocks.repository.getSupplier(supplier.id);
    const fetch = vi.fn(async (url: string) => Response.json({ data: url.endsWith("/self") ? { quota: 0 } :
      { quota_per_unit: 500000, quota_display_type: "CNY", usd_exchange_rate: 7 } }));
    mocks.login.mockResolvedValue({ kind: "newapi", fetch });
    const [a, b] = await Promise.all([liveSupplierBalance(supplier.id), liveSupplierBalance(supplier.id)]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ balance: 0, status: "live", unit: "CNY" });
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname).sort()).toEqual(["/api/status", "/api/user/self"]);
    await liveSupplierBalance(supplier.id, true);
    expect(mocks.login).toHaveBeenCalledOnce();
    expect(fetch.mock.calls.map(([url]) => new URL(url).pathname).sort()).toEqual(["/api/status", "/api/user/self", "/api/user/self"]);
    expect(await mocks.repository.getSupplier(supplier.id)).toEqual(before);
    const list = await (await GET(new Request("http://localhost/api/suppliers?view=balances"))).json();
    expect(list).toMatchObject([{ id: supplier.id, siteLogin: { configured: true } }]);
    expect(JSON.stringify(list)).not.toMatch(/encrypted|fixture-name|mock-secret|catalog|username|userId/);
    const res = await POST(new Request("http://localhost/balance", {method:"POST"}),{ params:Promise.resolve({ id:supplier.id }) });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await res.json()).balance).toBe(0);
  });
  it("never uses key totals or personal profile fields as balance and keeps the official unit", async () => {
    const fetch = vi.fn(async () => Response.json({data: { balance: -0.02, today_actual_cost: 21, email:"mock-secret" }}));
    const result = await readSupplierBalance({ siteUrl: "https://site.invalid", sourceId:"live", kind:"sub2api" }, fetch);
    expect(result).toMatchObject({ balance: -0.02, unit:"credits" });
    expect(JSON.stringify(result)).not.toMatch(/today_actual_cost|mock-secret/);
    expect(fetch).toHaveBeenCalledOnce();
    expect(balancePresentation({configured:true, live:result}).label).toBe("余额 -0.02 额度");
    expect(balancePresentation({configured:true, billing:result}).label).toContain("上次");
    expect(balancePresentation({configured:true, live:{...result, needsLogin:true,status:"failed"}}).label).toContain("需登录");
    expect(balancePresentation({configured:true, live:{...result,sourceUrl:"https://vipprompt.cn/api/me"}}).label).toContain("积分");
  });
  it("shares conversion settings but reads a fresh balance every time, and never relabels a failed quota read", async () => {
    vi.useFakeTimers();
    const input = { sourceId: "gen", kind: "newapi" as const, siteUrl: "https://genimage.pro" };
    let quota = 500000, status = 200;
    const fetch = vi.fn(async (url: RequestInfo | URL) => String(url).endsWith("/self")
      ? Response.json({ data: { quota } })
      : Response.json({ data: { quota_per_unit: 500000, quota_display_type: "USD" } }, { status }));
    const cache = {};
    expect(await readSupplierBalance(input, fetch, cache)).toMatchObject({ balance: 1, unit: "USD" });
    quota = 1000000;
    expect(await readSupplierBalance(input, fetch, cache)).toMatchObject({ balance: 2, unit: "USD" });
    expect(fetch).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(61000);
    status = 429;
    await expect(readSupplierBalance(input, fetch, cache)).rejects.toMatchObject({details:{status:429}});
    expect(fetch.mock.calls.map(([url]) => String(url).split("/").at(-1)).sort()).toEqual(["self","self","self","status","status"]);
  });
  it("does not inherit an old login or response after a credential change", async () => {
    const s = await fixture();
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>(resolve => { entered = resolve; });
    mocks.login.mockResolvedValueOnce({ kind:"sub2api", fetch:async () => { entered();await gate; return Response.json({data:{balance:900}}); } })
      .mockResolvedValueOnce({kind:"sub2api", fetch:async () => Response.json({data:{balance:7}})});
    const old = liveSupplierBalance(s.id);
    await ready;
    await patchSupplierRecord(s.id,{siteLogin:{username:"other",password:"other-test"}});
    expect((await liveSupplierBalance(s.id)).balance).toBe(7);
    release();
    await expect(old).rejects.toBeInstanceOf(SupplierConflictError);
  });
  it("does not retry invalid credentials or expose server messages, including during rate limiting", async () => {
    const s = await fixture();
    mocks.login.mockRejectedValueOnce(new SupplierLoginError("mock-secret", 429, "rate_limited"));
    const first = await liveSupplierBalance(s.id);
    expect(first).toMatchObject({status:"failed",retryAfterMs:300000});
    expect(JSON.stringify(first)).not.toContain("mock-secret");
    await liveSupplierBalance(s.id, true);
    expect(mocks.login).toHaveBeenCalledOnce();
    const other = await fixture();
    mocks.login.mockRejectedValueOnce(new SupplierLoginError("mock-secret", 401, "invalid_token"));
    expect(await liveSupplierBalance(other.id)).toMatchObject({status:"failed",needsLogin:true});
    expect((await liveSupplierBalance(other.id)).balance).toBeUndefined();
    expect(mocks.login).toHaveBeenCalledTimes(2);
  });
  it("skips sites without authentication and refuses removed suppliers", async () => {
    const fresh = await createSupplierRecord({ name: "未登录", siteUrl:"https://none.invalid" });
    expect((await liveSupplierBalance(fresh.id)).status).toBe("unconfigured");
    await expect(liveSupplierBalance("gone")).rejects.toMatchObject({status:404});
    expect(mocks.login).not.toHaveBeenCalled();
  });
});
