import { describe, expect, it, vi, afterEach } from "vitest";
import { scanSupplier } from "./client-suppliers";
import { SupplierRequestError, supplierHttpFailure, supplierRequestFailure } from "./supplier-request-error";
afterEach(() => vi.unstubAllGlobals());
describe("supplier request diagnostics", () => {
  it.each([[409, "conflict"], [401, "authentication"], [403, "permission_denied"], [429, "rate_limited"], [504, "timeout"], [503, "server"]] as const)("classifies HTTP%s using safe fixed text", async (status, code) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "password=opaque-secret Cookie=bad sk-do-not-print" }, { status })));
    const error = await scanSupplier("supplier", undefined, 2).catch(error => error);
    expect(error).toBeInstanceOf(SupplierRequestError);
    expect(supplierRequestFailure(error, "scan")).toMatchObject({ status, code, phase: "scan" });
    expect(JSON.stringify(error)).not.toMatch(/opaque|Cookie|sk-do-not-print/u);
  });
  it("never copies arbitrary exceptions, codes or causes into reports", () => {
    const error = Object.assign(new Error("opaque secret"), { status: 401, code: "password=secret" });
    expect(supplierRequestFailure(error, "billing")).toEqual({ code: "request_failed", phase: "billing", message: "本次读取未完成，已有配置和目录已保留。" });
    expect(supplierHttpFailure(409, "scan").message).toContain("重新读取");
  });
});
