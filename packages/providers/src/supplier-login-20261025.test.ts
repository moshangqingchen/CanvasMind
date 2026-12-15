import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { loginSupplierSite } from "./supplier-login.js";

describe("current supplier authentication sources", () => {
  it("keeps FriModel's verified NewAPI account readable when only the public detection endpoint fails", async () => {
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith("/api/status")) return Response.json({ error: "temporarily unavailable" }, { status: 503 });
      if (url.endsWith("/api/user/self")) return Response.json({ success: true, data: { id: 42 } });
      return Response.json({ success: true, data: [] });
    });
    const session = await loginSupplierSite({ siteUrl: "https://platform.frimodel.com", kind: "auto",
      credentials: { accessToken: "fixture-dashboard-token", userId: "42" } }, fetcher);
    expect(session.kind).toBe("newapi");
    await session.fetch("https://platform.frimodel.com/api/pricing");
    expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBe("Bearer fixture-dashboard-token");
    expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  });

  it("does not use that fallback to bypass a detection rate limit or an unknown origin", async () => {
    for (const [siteUrl, status] of [["https://platform.frimodel.com", 429], ["https://other.invalid", 503]] as const) {
      const fetcher = vi.fn<typeof fetch>(async input => String(input).endsWith("/setup/status")
        ? Response.json({}) : Response.json({ error: "unavailable" }, { status }));
      await expect(loginSupplierSite({ siteUrl, kind: "auto", credentials: { accessToken: "fixture-dashboard-token" } }, fetcher)).rejects.toBeDefined();
      expect(fetcher.mock.calls.every(([input]) => !String(input).endsWith("/api/user/self"))).toBe(true);
    }
  });
  it.each(["connection-reset", "html-shell"])("keeps Genimage's exact known NewAPI scope after optional status %s", async failure => {
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith("/api/status")) {
        if (failure === "connection-reset") throw new TypeError("fetch failed", { cause: Object.assign(new Error("reset"), { code: "ECONNRESET" }) });
        return new Response("<!doctype html><html>SPA shell</html>", { headers: { "content-type": "text/html" } });
      }
      if (url.endsWith("/api/user/self")) return Response.json({ success: true, data: { id: 42 } });
      return Response.json({ success: true, data: [] });
    });
    const session = await loginSupplierSite({ siteUrl: "https://genimage.pro", kind: "auto", credentials: { accessToken: "fixture-genimage-token", userId: "42" } }, fetcher);
    expect(session.kind).toBe("newapi");
    await session.fetch("https://genimage.pro/api/pricing");
    expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBe("Bearer fixture-genimage-token");
    expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
    expect(fetcher.mock.calls.some(([input]) => String(input).endsWith("/setup/status"))).toBe(false);
  });
  it("never applies a trusted-origin fallback after 401/403/429 or to lookalike origins", async () => {
    const cases: Array<[string, number]> = [
      ...["https://genimage.pro", "https://platform.frimodel.com", "https://ai.jiasuapi.com"].flatMap(site => [401, 403, 429].map(status => [site, status] as [string, number])),
      ...["https://other.invalid", "https://genimage.pro.evil.invalid", "http://genimage.pro", "https://genimage.pro/gateway",
        "https://ai.jiasuapi.com.evil.invalid", "http://ai.jiasuapi.com", "https://ai.jiasuapi.com/gateway"].map(site => [site, 503] as [string, number]),
    ];
    for (const [siteUrl, status] of cases) {
      const fetcher = vi.fn<typeof fetch>(async input => String(input).endsWith("/setup/status") ? Response.json({}) : Response.json({ error: "blocked" }, { status }));
      await expect(loginSupplierSite({ siteUrl, kind: "auto", credentials: { accessToken: "fixture-token" } }, fetcher)).rejects.toBeDefined();
      expect(fetcher.mock.calls.every(([input]) => !String(input).endsWith("/api/user/self"))).toBe(true);
    }
  });

  it.each([true, false])("recovers Jiasu's captured optional reset only after the actual account profile verifies=%s", async verified => {
    const wire = JSON.parse(readFileSync(new URL("./fixtures/jiasu-login-wire-20261026.json", import.meta.url), "utf8")) as {
      siteUrl: string; reads: Array<{ url: string; httpStatus: number; payload: { data: unknown[] } }>;
    };
    const token = "fixture-jiasu-dashboard-token";
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === `${wire.siteUrl}/api/status`) throw new TypeError("fetch failed", { cause: Object.assign(new Error("reset"), { code: "ECONNRESET" }) });
      if (url === `${wire.siteUrl}/api/user/self`) {
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
        return verified ? Response.json({ success: true, data: { id: 42 } }) : Response.json({ message: "invalid token" }, { status: 401 });
      }
      const row = wire.reads.find(row => row.url === url);
      if (!row) throw new Error("Unexpected authentication request");
      return Response.json(row.payload, { status: row.httpStatus });
    });
    const attempt = loginSupplierSite({ siteUrl: wire.siteUrl, kind: "auto", credentials: { accessToken: token, userId: "42" } }, fetcher);
    if (!verified) await expect(attempt).rejects.toMatchObject({ code: "invalid_token", status: 401 });
    else {
      const session = await attempt;expect(session.kind).toBe("newapi");
      const price = await session.fetch(`${wire.siteUrl}/api/pricing`);
      expect((await price.json()).data).toHaveLength(96);
      expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBe(`Bearer ${token}`);
    }
    expect(fetcher.mock.calls.some(([input]) => String(input).endsWith("/api/user/self"))).toBe(true);
    expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
    expect(fetcher.mock.calls.some(([input]) => String(input).endsWith("/setup/status"))).toBe(false);
  });

  it("authenticates We-AI announcements only for the exact known site and read endpoint", async () => {
    const fetcher = vi.fn<typeof fetch>(async input => String(input).endsWith("/api/v1/user/profile")
      ? Response.json({ code: 0, data: { id: 42 } }) : Response.json({ code: 0, data: [] }));
    const base = "https://asian-acc.we-token.cc";
    const session = await loginSupplierSite({ siteUrl: base, kind: "sub2api", credentials: { accessToken: "fixture-weai-token" } }, fetcher);
    await session.fetch(`${base}/api/v1/announcements`);
    expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBe("Bearer fixture-weai-token");
    for (const [url, method] of [[`${base}/api/v1/announcements`, "POST"], [`${base}/api/v1/announcements?extra=1`, "GET"],
      ["https://other.invalid/api/v1/announcements", "GET"]]) {
      await session.fetch(url!, { method });
      expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBeNull();
    }
  });

  it("authenticates Secure's exact pricing GET without widening method, query or origin", async () => {
    const base = "https://token.secure-skill.com", token = "fixture-secure-dashboard-token";
    const fetcher = vi.fn<typeof fetch>(async input => String(input).endsWith("/api/v1/user/profile")
      ? Response.json({ code: 0, data: { id: 42 } }) : Response.json({ code: 0, data: [] }));
    const session = await loginSupplierSite({ siteUrl: base, kind: "sub2api", credentials: { accessToken: token } }, fetcher);
    await session.fetch(`${base}/api/v1/pricing/channels`);
    expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBe(`Bearer ${token}`);
    for (const [url, method] of [[`${base}/api/v1/pricing/channels`, "POST"], [`${base}/api/v1/pricing/channels?extra=1`, "GET"],
      [`${base}/api/v1/pricing/channels#fragment`, "GET"], ["https://other.invalid/api/v1/pricing/channels", "GET"],
      ["https://token.secure-skill.com.evil.invalid/api/v1/pricing/channels", "GET"]]) {
      await session.fetch(url!, { method });
      expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get("authorization")).toBeNull();
    }
  });
});
