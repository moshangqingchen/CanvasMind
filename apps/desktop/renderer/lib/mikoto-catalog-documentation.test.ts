import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import { catalogConnectionManifest, type CatalogReadObservation } from "./catalog-read-contracts";
import { collectCatalogReadTask, type CatalogReadTask } from "./catalog-read-task";
import { catalogSourcePlan } from "./catalog-source-plan";
import { collectCatalogSupplementRead } from "./catalog-supplement-collector";
import { MIKOTO_ANNOUNCEMENTS_URL, MIKOTO_GUIDE_URLS, MIKOTO_PUBLIC_SETTINGS_URL } from "./mikoto-catalog-documentation";

const checkedAt = "2026-10-22T14:00:00Z";
const context = { runId: "fixture", observationCycleId: "fixture-cycle", identityEpoch: "fixture-epoch", dispatchSeq: 1 };
const connection: ProviderConnectionRecord = { id: "fixture", provider: "openai", name: "Fixture", encryptedSecret: "opaque-fixture",
  config: { baseUrl: "https://api.mikoto.vip/v1" }, createdAt: checkedAt, updatedAt: checkedAt };
const plan = catalogSourcePlan(connection);
const taskFor = (url: string): CatalogReadTask => {
  const spec = plan.find(row => row.sourceUrl === url)!;
  return { spec, supplement: { entryId: spec.entryId.slice("supplement:".length), sourceUrl: url,
    role: spec.role as "schema" | "health", authKind: spec.authScope.kind as "anonymous" | "site-account" } };
};
const readTask = (url: string, fetcher: typeof fetch, available = true) => collectCatalogReadTask(taskFor(url), connection, undefined, [], {
  apiKey: "fixture-only-secret", enabled: true, context, now: () => checkedAt, fetchFor: () => available ? fetcher : undefined,
});
const html = '<!DOCTYPE html><html><head><title>生图文档</title></head><body><h1>生图接口</h1><h2>参数与完整示例</h2>' +
  '<pre>POST /v1/images/generations {"model":"gpt-image-2","size":"3840x2160"}</pre>' +
  '<p>最后一章：原图下载规则。</p><script>globalThis.mikotoGuideExecuted=true</script></body></html>';

describe("Mikoto official documentation source reads", () => {
  it("plans the four verified public guides separately from the public menu and authenticated announcements", () => {
    const entries = plan.filter(row => row.entryId.startsWith("supplement:mikoto-"));
    expect(entries).toHaveLength(6);
    expect(entries.map(row => row.sourceUrl)).toEqual([MIKOTO_PUBLIC_SETTINGS_URL, MIKOTO_ANNOUNCEMENTS_URL, ...MIKOTO_GUIDE_URLS]);
    expect(entries.every(row => row.requiredForMembership === false)).toBe(true);
    expect(entries.find(row => row.sourceUrl === MIKOTO_ANNOUNCEMENTS_URL)?.authScope.kind).toBe("site-account");
    expect(entries.filter(row => row.sourceUrl !== MIKOTO_ANNOUNCEMENTS_URL).every(row => row.authScope.kind === "anonymous")).toBe(true);
    for (const baseUrl of ["https://api.mikoto.vip:8443/v1", "https://api.mikoto.vip/custom/v1", "https://api.mikoto.vip.evil.invalid/v1"])
      expect(catalogSourcePlan({ ...connection, config: { baseUrl } }).some(row => row.entryId.startsWith("supplement:mikoto-"))).toBe(false);
  });

  it("reads public menu evidence anonymously without following arbitrary URLs or retaining unrelated settings", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ code: 0, data: { model_plaza_enabled: false, secret: "not-evidence",
      custom_menu_items: [{ id: "guide", label: "异步文档", url: MIKOTO_GUIDE_URLS[0], visibility: "user", sort_order: 1 },
        { id: "canvas", label: "画布", url: "https://image.mikoto.vip/" },
        { id: "bad", label: "无效链接", url: "https://api.mikoto.vip/image-api-guide.html?token=not-evidence" }] } }));
    const { observation, discovered } = await readTask(MIKOTO_PUBLIC_SETTINGS_URL, transport);
    expect(observation.receipt).toMatchObject({ status: "succeeded", complete: false, reason: "incomplete" });
    expect(observation.facts.supplement?.evidence).toMatchObject({ kind: "mikoto-public-menu", modelPlazaEnabled: false, unreadMenuCount: 1,
      entries: [{ id: "guide", url: MIKOTO_GUIDE_URLS[0], registeredGuide: true }, { id: "canvas", registeredGuide: false }] });
    expect(transport).toHaveBeenCalledExactlyOnceWith(MIKOTO_PUBLIC_SETTINGS_URL, expect.objectContaining({ method: "GET", credentials: "omit", headers: {} }));
    expect(discovered).toEqual([]);
    expect(JSON.stringify(observation)).not.toContain("not-evidence");
    expect(JSON.stringify(observation)).not.toContain("fixture-only-secret");
  });

  it("retains announcement text and supplier dates without read-state, guessed prices or model permissions", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ code: 0, data: [{ id: 48, title: "1K 渠道通知", content: "上游排查中",
      created_at: "2026-10-15T08:00:00Z", updated_at: "2026-10-16T08:00:00Z", read_at: "private-read-state", notify_mode: "popup" }] }));
    const { observation } = await readTask(MIKOTO_ANNOUNCEMENTS_URL, transport);
    expect(observation.receipt).toMatchObject({ status: "succeeded", complete: true, spec: { authScope: { kind: "site-account" } } });
    expect(observation.facts.supplement?.evidence).toEqual({ kind: "mikoto-announcements", coverage: "returned-announcements", priceCompilation: "not-compiled",
      announcements: [{ id: "48", title: "1K 渠道通知", content: "上游排查中", publishedAt: "2026-10-15T08:00:00Z", updatedAt: "2026-10-16T08:00:00Z" }] });
    expect(observation.facts.models).toEqual([]);
    expect(observation.facts.contracts).toBeUndefined();
    expect(JSON.stringify(observation)).not.toMatch(/private-read-state|read_at|notify_mode/u);
    expect(transport).toHaveBeenCalledExactlyOnceWith(MIKOTO_ANNOUNCEMENTS_URL, expect.objectContaining({ method: "GET" }));
  });

  it.each(MIKOTO_GUIDE_URLS)("retains the full original guide as evidence without claiming an OpenAPI contract: %s", async url => {
    const transport = vi.fn<typeof fetch>(async () => new Response(html));
    const { observation } = await readTask(url, transport);
    expect(observation.receipt).toMatchObject({ status: "succeeded", complete: true, coverage: { exhaustive: false } });
    expect(observation.facts.supplement?.evidence).toEqual({ kind: "mikoto-html-guide", title: "生图接口", sourceText: html,
      textSha256: createHash("sha256").update(html).digest("hex"), textBytes: Buffer.byteLength(html),
      documentRead: "complete", contractCompilation: "not-compiled" });
    expect(observation.facts.models).toEqual([]);
    expect(observation.facts.contracts).toBeUndefined();
    expect(observation.facts.interfaceDocuments).toBeUndefined();
    expect((globalThis as Record<string, unknown>).mikotoGuideExecuted).toBeUndefined();
    expect(transport).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({ method: "GET", credentials: "omit", headers: {} }));
  });

  it.each(['<!DOCTYPE html><html><body><div id="app"></div><script src="/app.js"></script></body></html>', html.replace('</html>', '')])
    ("does not count a 200 SPA or clipped HTML body as a complete guide", async body => {
      const { observation } = await readTask(MIKOTO_GUIDE_URLS[0], vi.fn<typeof fetch>(async () => new Response(body)));
      expect(observation.receipt).toMatchObject({ status: "failed", complete: false, reason: "invalid-response", httpStatus: 200 });
      expect(observation.facts).toEqual({ models: [] });
    });

  it("keeps anonymous guides readable and complete Key membership when account announcements are unavailable", async () => {
    const transport = vi.fn<typeof fetch>(async () => new Response(html));
    const notice = await readTask(MIKOTO_ANNOUNCEMENTS_URL, transport, false);
    const guide = await readTask(MIKOTO_GUIDE_URLS[0], transport);
    expect(notice.observation.receipt).toMatchObject({ status: "deferred", reason: "credentials-unavailable" });
    expect(guide.observation.receipt).toMatchObject({ status: "succeeded", complete: true });
    const keys: CatalogReadObservation[] = plan.filter(spec => spec.requiredForMembership).map(spec => ({ receipt: {
      spec, context, status: "succeeded", complete: true, freshness: "live", checkedAt }, facts: { models: [] } }));
    expect(catalogConnectionManifest(connection.id, context.observationCycleId, [...keys, notice.observation, guide.observation], plan).complete).toBe(true);
    expect(catalogConnectionManifest(connection.id, context.observationCycleId, [guide.observation], plan).complete).toBe(false);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("rejects an unregistered document URL before dispatch", async () => {
    const transport = vi.fn<typeof fetch>();
    for (const sourceUrl of ["https://api.mikoto.vip/gemini-image-api-guide.html", "https://api.mikoto.vip.evil.invalid/image-api-guide.html",
      MIKOTO_GUIDE_URLS[0] + "?token=fixture"])
      await expect(collectCatalogSupplementRead({ entryId: "mikoto-guide:fixture", sourceUrl }, { fetch: transport })).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
});
