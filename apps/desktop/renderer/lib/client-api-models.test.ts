import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchModels, fetchConnections, invalidateConnections, invalidateModelCache, getCachedModels, getCachedModelInventoryStatus, refreshModels, prepareModelsForRun } from "./client-api";
import { MODEL_INVENTORY_IDENTITY_HEADER, modelInventoryIdentity } from "../features/models/inventory-identity";

describe("fetchModels cache", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function delayedPreparationFixture(id: string) {
    let credentialEpoch = "fixture-a";
    const replies: Array<(response: Response) => void> = [];
    const fetcher = vi.fn((input: RequestInfo | URL) => {
      if (!String(input).includes("/models?")) return Promise.resolve(Response.json([{ id, provider: "rest", name: "Fixture",
        apiKeySet: true, apiKey: "", credentialEpoch, config: { modelGroup: "exact-group" } }]));
      return new Promise<Response>(resolve => { replies.push(resolve); });
    });
    vi.stubGlobal("fetch", fetcher);
    invalidateConnections();
    await fetchConnections();
    return { replies, fetcher, changeKey: async () => { credentialEpoch = "fixture-b"; invalidateConnections(); await fetchConnections(); } };
  }

  it("lets an explicitly superseded same-Key readonly read await successful run preparation without caching its old ACK", async () => {
    const id = "readonly-run-success", f = await delayedPreparationFixture(id);
    const old = fetchModels(id), prepared = prepareModelsForRun(id);
    const shared = fetchModels(id);
    f.replies[0](Response.json([{ id: "old-readonly", operations: [] }]));
    f.replies[1](Response.json([{ id: "current-run", operations: [] }], { headers: { "X-Model-Scan-Status": "live" } }));
    const expected = [{ id: "current-run", operations: [] }];
    expect(await Promise.all([old, prepared, shared])).toEqual([expected, expected, expected]);
    expect(getCachedModels(id)).toEqual(expected);
    expect(getCachedModelInventoryStatus(id)?.scanStatus).toBe("live");
    expect(f.fetcher).toHaveBeenCalledTimes(3); // one connection read + two distinct intents
  });

  it("reports failed preparation to both same-Key readers instead of reviving the old readonly success", async () => {
    const id = "readonly-run-failed", f = await delayedPreparationFixture(id);
    const old = fetchModels(id), prepared = prepareModelsForRun(id);
    const checks = [expect(old).rejects.toThrow("prepare offline"), expect(prepared).rejects.toThrow("prepare offline")];
    f.replies[0](Response.json([{ id: "old-readonly", operations: [] }]));
    f.replies[1](Response.json({ error: "prepare offline" }, { status: 503 }));
    await Promise.all(checks);
    expect(getCachedModels(id)).toBeUndefined();
    expect(getCachedModelInventoryStatus(id)?.scanStatus).toBe("failed");
  });

  it("does not follow a superseding preparation across a Key change or overwrite the newer Key cache", async () => {
    const id = "readonly-run-key-change", f = await delayedPreparationFixture(id);
    const old = fetchModels(id), prepared = prepareModelsForRun(id);
    const checks = [expect(old).rejects.toThrow("连接已改变"), expect(prepared).rejects.toThrow("连接已改变")];
    await f.changeKey();
    const current = fetchModels(id);
    f.replies[2](Response.json([{ id: "new-key", operations: [] }]));
    await current;
    f.replies[1](Response.json([{ id: "old-preparation", operations: [] }]));
    f.replies[0](Response.json([{ id: "old-readonly", operations: [] }]));
    await Promise.all(checks);
    expect(getCachedModels(id)).toEqual([{ id: "new-key", operations: [] }]);
  });

  it("prepares an explicit run through auto scan/rebind even when a readonly menu response is cached", async () => {
    const saved = [{ id: "saved", name: "saved", operations: [] }];
    const prepared = [{ id: "prepared", name: "prepared", operations: [] }];
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(saved)).mockResolvedValueOnce(Response.json(prepared));
    vi.stubGlobal("fetch", fetcher);
    await fetchModels("run-preparation");
    await expect(prepareModelsForRun("run-preparation")).resolves.toEqual(prepared);
    const urls = fetcher.mock.calls.map(call => new URL(String(call[0]), "http://localhost"));
    expect(urls[0].searchParams.get("readonly")).toBe("1");
    expect(urls[1].searchParams.get("purpose")).toBe("run");
    expect(urls[1].searchParams.has("readonly")).toBe(false);
    expect(urls[1].searchParams.has("refresh")).toBe(false);
    expect(getCachedModels("run-preparation")).toEqual(prepared);
  });

  it("shares only the pending same-Key run preparation between concurrent node runs", async () => {
    const id = "concurrent-run-success", f = await delayedPreparationFixture(id);
    const first = prepareModelsForRun(id), second = prepareModelsForRun(id);
    expect(f.replies).toHaveLength(1);
    const expected = [{ id: "shared-prepared", operations: [] }];
    f.replies[0](Response.json(expected));
    expect(await Promise.all([first, second])).toEqual([expected, expected]);
    expect(getCachedModels(id)).toEqual(expected);
    const later = prepareModelsForRun(id);
    expect(f.replies).toHaveLength(2); // A later explicit run still prepares again.
    f.replies[1](Response.json(expected));
    expect(await later).toEqual(expected);
  });

  it("reports a shared preparation failure to both callers and clears it for a later explicit run", async () => {
    const id = "concurrent-run-failure", f = await delayedPreparationFixture(id);
    const first = prepareModelsForRun(id), second = prepareModelsForRun(id);
    const checks = [expect(first).rejects.toThrow("shared preparation failed"), expect(second).rejects.toThrow("shared preparation failed")];
    expect(f.replies).toHaveLength(1);
    f.replies[0](Response.json({ error: "shared preparation failed" }, { status: 503 }));
    await Promise.all(checks);
    expect(getCachedModels(id)).toBeUndefined();
    const retried = prepareModelsForRun(id);
    expect(f.replies).toHaveLength(2);
    const expected = [{ id: "recovered-prepared", operations: [] }];
    f.replies[1](Response.json(expected));
    expect(await retried).toEqual(expected);
  });

  it("does not share a pending preparation after a Key change or let its old ACK overwrite the new Key", async () => {
    const id = "concurrent-run-key-change", f = await delayedPreparationFixture(id);
    const old = prepareModelsForRun(id);
    const rejected = expect(old).rejects.toThrow("连接已改变");
    await f.changeKey();
    const current = prepareModelsForRun(id), shared = prepareModelsForRun(id);
    expect(f.replies).toHaveLength(2);
    const expected = [{ id: "new-key-prepared", operations: [] }];
    f.replies[1](Response.json(expected));
    expect(await Promise.all([current, shared])).toEqual([expected, expected]);
    f.replies[0](Response.json([{ id: "old-key-prepared", operations: [] }]));
    await rejected;
    expect(getCachedModels(id)).toEqual(expected);
  });

  it("does not substitute a successful menu snapshot for a failed pre-run preparation", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json([{ id: "old", operations: [] }]))
      .mockResolvedValueOnce(Response.json({ error: "prepare failed" }, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await fetchModels("failed-run-preparation");
    await expect(prepareModelsForRun("failed-run-preparation")).rejects.toThrow("prepare failed");
  });

  it("rejects a late pre-run preparation after the connection identity is invalidated", async () => {
    let complete!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { complete = resolve; })));
    const pending = prepareModelsForRun("late-run-preparation");
    invalidateModelCache("late-run-preparation");
    complete(Response.json([{ id: "old-scope", operations: [] }]));
    await expect(pending).rejects.toThrow("连接已改变");
    expect(getCachedModels("late-run-preparation")).toBeUndefined();
  });

  it("reuses a recent authoritative model scan", async () => {
    const models = [{ id: "gpt-image-2", name: "GPT Image 2", operations: [] }];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return Response.json(models);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchModels("cached-connection")).resolves.toEqual(models);
    await expect(fetchModels("cached-connection")).resolves.toEqual(models);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getCachedModels("cached-connection")).toEqual(models);
  });

  it("binds a read to the observed connection scope so another window cannot relabel new-Key results", async () => {
    const source = { id: "scope-bound-read", name: "Fixture", provider: "openai", config: { accountKeyGroupId: "group-7" },
      apiKeySet: true, apiKey: "", credentialEpoch: "fixture-ciphertext-epoch" };
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("/models?")) return Response.json([source]);
      expect(new Headers(init?.headers).get(MODEL_INVENTORY_IDENTITY_HEADER)).toBe(encodeURIComponent(modelInventoryIdentity(source)));
      return Response.json({ error: "连接已改变" }, { status: 409 });
    });
    vi.stubGlobal("fetch", fetcher);
    await fetchConnections();
    await expect(fetchModels(source.id)).rejects.toThrow("连接已改变");
    expect(getCachedModels(source.id)).toBeUndefined();
    expect(getCachedModelInventoryStatus(source.id)).toMatchObject({ scanStatus: "identity_changed" });
  });

  it("deduplicates simultaneous scans and refreshes after cache expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-03T00:00:00.000Z"));
    const models = [{ id: "gpt-image-2-high", name: "HIGH", operations: [] }];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return Response.json(models);
    });
    vi.stubGlobal("fetch", fetchMock);

    await Promise.all([
      fetchModels("refreshing-connection"),
      fetchModels("refreshing-connection"),
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.setSystemTime(new Date("2026-08-03T00:01:01.000Z"));
    await fetchModels("refreshing-connection");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("only asks the server for a live refresh after an explicit rescan", async () => {
    const models = [{ id: "gpt-image-2", name: "GPT Image 2", operations: [] }];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return Response.json(models);
    });
    vi.stubGlobal("fetch", fetchMock);

    await fetchModels("manual-refresh-connection");
    await refreshModels("manual-refresh-connection", {
      clearUnavailable: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("refresh=1");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("readonly=1");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("refresh=1");
    expect(String(fetchMock.mock.calls[1]?.[0])).not.toContain("readonly=1");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
      "clearUnavailable=1",
    );
  });

  it("keeps the last successful list when a refresh hits a transient failure", async () => {
    const models = [{ id: "gpt-image-2", name: "GPT Image 2", operations: [] }];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(models))
      .mockResolvedValueOnce(
        Response.json(
          { error: "供应商暂时不可达" },
          {
            status: 502,
            headers: { "X-Model-Scan-Status": "failed" },
          },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchModels("stale-refresh-connection")).resolves.toEqual(
      models,
    );
    await expect(
      refreshModels("stale-refresh-connection"),
    ).resolves.toEqual(models);
    expect(getCachedModels("stale-refresh-connection")).toEqual(models);
    expect(getCachedModelInventoryStatus("stale-refresh-connection")).toMatchObject({ scanStatus: "stale", complete: false, source: "saved" });
  });

  it("keeps successful HTTP response provenance separate from the returned model array", async () => {
    const models = [{ id: "pending-video", name: "Pending", operations: [] }];
    for (const [status, complete] of [["live", "true"], ["empty", "true"], ["stale", "false"], ["failed", "false"], ["live", "false"]]) {
      const id = `provenance-${status}-${complete}`;
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(models, { headers: { "X-Model-Scan-Status": status!, "X-Model-Scan-Complete": complete! } })));
      expect(await fetchModels(id)).toEqual(models);
      expect(getCachedModelInventoryStatus(id)).toEqual({ scanStatus: status, complete: complete === "true" });
    }
  });

  it("retains source and successful-read time after a transient failure without returning model rows as metadata", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-16T01:02:03Z"));
    const models = [{ id: "dated-model", name: "Dated", operations: [] }];
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json(models, { headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Source": "saved",
        "X-Model-Scan-Checked-At": "2026-11-14T12:39:00Z", "X-Model-Scan-Last-Success-At": "2026-11-14T12:39:00Z" } }))
      .mockRejectedValueOnce(new Error("offline")));
    await fetchModels("dated-inventory");
    expect(getCachedModelInventoryStatus("dated-inventory")).toEqual({ scanStatus: "live", source: "saved",
      checkedAt: "2026-11-14T12:39:00Z", lastSuccessAt: "2026-11-14T12:39:00Z" });
    await refreshModels("dated-inventory");
    expect(getCachedModelInventoryStatus("dated-inventory")).toEqual({ scanStatus: "stale", source: "saved", complete: false,
      checkedAt: "2026-11-16T01:02:03.000Z", lastSuccessAt: "2026-11-14T12:39:00Z" });
  });

  it("never lets an old response or its finally replace a new scan's provenance or pending request", async () => {
    const id = "provenance-race";
    let finishOld!: (response: Response) => void;
    let finishFresh!: (response: Response) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finishOld = resolve; }))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { finishFresh = resolve; }));
    vi.stubGlobal("fetch", fetch);
    const old = fetchModels(id);
    const rejected = expect(old).rejects.toThrow("连接已改变");
    const fresh = refreshModels(id);
    finishOld(Response.json([{ id: "old", operations: [] }], { headers: { "X-Model-Scan-Status": "stale" } }));
    await rejected;
    const shared = fetchModels(id);
    finishFresh(Response.json([{ id: "fresh", operations: [] }], { headers: { "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true" } }));
    expect(await Promise.all([fresh, shared])).toEqual([[{ id: "fresh", operations: [] }], [{ id: "fresh", operations: [] }]]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(getCachedModelInventoryStatus(id)).toEqual({ scanStatus: "live", complete: true });
    expect(getCachedModels(id)?.[0]?.id).toBe("fresh");
  });

  it.each([401, 403])("does not hide an authentication failure (%i) behind a stale model snapshot", async (status) => {
    const id = `revoked-connection-${status}`;
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json([{ id: "old-model", name: "Old", operations: [] }]))
      .mockResolvedValueOnce(Response.json({ error: "凭证不可用" }, {
        status, headers: { "X-Model-Scan-Status": "failed" },
      })));
    await fetchModels(id);
    await expect(refreshModels(id)).rejects.toThrow("凭证不可用");
    expect(getCachedModels(id)).toBeUndefined();
    expect(getCachedModelInventoryStatus(id)).toMatchObject({ scanStatus: "unauthorized" });
  });

  it.each(["unauthorized", "empty"])("a later transient failure cannot erase the %s guard", async scanStatus => {
    const id = `denial-then-offline-${scanStatus}`;
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(scanStatus === "empty" ? Response.json([], { headers: { "X-Model-Scan-Status": "empty" } })
        : Response.json({ error: "denied" }, { status: 403 }))
      .mockRejectedValueOnce(new Error("offline")));
    if (scanStatus === "empty") await fetchModels(id);
    else await expect(fetchModels(id)).rejects.toThrow("denied");
    await expect(refreshModels(id)).rejects.toThrow("offline");
    expect(getCachedModelInventoryStatus(id)).toMatchObject({ scanStatus });
    expect(getCachedModels(id)).toBeUndefined();
  });
});

it("never repopulates the cache with a request invalidated by a connection change", async () => {
  let finish!: (r: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
  const pending = fetchModels("late-connection");
  const rejected = expect(pending).rejects.toThrow("连接已改变");
  invalidateModelCache("late-connection");
  finish(Response.json([{ id: "old-model", name: "Old", operations: [] }]));
  await rejected;
  expect(getCachedModels("late-connection")).toBeUndefined();
  expect(getCachedModelInventoryStatus("late-connection")).toBeUndefined();
  vi.unstubAllGlobals();
});
