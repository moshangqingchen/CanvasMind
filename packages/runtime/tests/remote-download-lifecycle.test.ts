import { afterEach, describe, expect, it, vi } from "vitest";
import { consumeRemoteArtifact, downloadRemoteArtifact, isPublicNetworkAddress } from "../src/remote-download.js";

const resolvePublic = async () => [{ address: "93.184.216.34", family: 4 }];
const shortWait = () => new Promise<"still pending">((resolve) => setTimeout(() => resolve("still pending"), 60));

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function controlledDownload(mode: "stream" | "buffered" | "environment" | "option") {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubEnv("ARTIFACT_HTTP_PROXY", "http://127.0.0.1:18791");
  vi.stubEnv("ARTIFACT_DOWNLOAD_TIMEOUT_MS", mode === "environment" ? "60000" : undefined);
  let feed!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ start(controller) { feed = controller; }, cancel });
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  vi.stubGlobal("fetch", vi.fn(async () => { started(); return new Response(body); }));
  const url = "https://cdn.example/original";
  const options = { resolve: resolvePublic, ...(mode === "option" ? { timeoutMs: 60_000 } : {}) };
  const download = mode === "buffered"
    ? downloadRemoteArtifact(url, options).then(result => result.bytes.byteLength)
    : consumeRemoteArtifact(url, async chunks => {
        let size = 0;
        for await (const chunk of chunks) size += chunk.byteLength;
        return size;
      }, options);
  const result = download.catch(error => error);
  await ready;
  return { feed, cancel, result };
}

describe("remote artifact lifecycle edge cases", () => {
  it("allows a steadily advancing original stream beyond a minute and releases both timers", async () => {
    const { feed, result } = await controlledDownload("stream");
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(50_000);
      feed.enqueue(Uint8Array.of(i));
    }
    feed.close();
    expect(await result).toBe(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out 60s after the last non-empty chunk even when empty chunks arrive", async () => {
    const { feed, result, cancel } = await controlledDownload("stream");
    await vi.advanceTimersByTimeAsync(40_000);
    feed.enqueue(Uint8Array.of(1));
    await vi.advanceTimersByTimeAsync(50_000);
    feed.enqueue(new Uint8Array());
    await vi.advanceTimersByTimeAsync(9_999);
    expect(cancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ message: "Provider output download timed out" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("enforces a 30 minute cap even with continuous streaming progress", async () => {
    const { feed, result, cancel } = await controlledDownload("stream");
    for (let elapsed = 0; elapsed < 30 * 60_000; elapsed += 45_000) {
      feed.enqueue(Uint8Array.of(1));
      await vi.advanceTimersByTimeAsync(45_000);
    }
    expect(await result).toMatchObject({ message: "Provider output download timed out" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["buffered", "environment", "option"] as const)("preserves the absolute deadline for %s downloads", async mode => {
    const { feed, result, cancel } = await controlledDownload(mode);
    await vi.advanceTimersByTimeAsync(40_000);
    feed.enqueue(Uint8Array.of(1));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toMatchObject({ message: "Provider output download timed out" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["::ffff:808:808", "0:0:0:0:0:ffff:0808:0808"])("accepts equivalent public IPv4-mapped form %s", address => {
    expect(isPublicNetworkAddress(address)).toBe(true);
  });

  it.each(["::ffff:7f00:1", "0:0:0:0:0:ffff:c0a8:1", "::ffff:a9fe:a9fe", "::ffff:c612:1", "fe80::1%eth0"])(
    "keeps private and fake-IP IPv6 variants blocked: %s", address => {
      expect(isPublicNetworkAddress(address)).toBe(false);
    },
  );

  it("downloads a public IPv4-mapped literal after URL normalization", async () => {
    const transport = vi.fn(async () => ({ status: 200, bytes: Uint8Array.of(1, 2) }));
    await expect(downloadRemoteArtifact("https://[::ffff:8.8.8.8]/asset.png", { transport }))
      .resolves.toMatchObject({ bytes: Uint8Array.of(1, 2) });
    expect(transport).toHaveBeenCalledOnce();
  });

  it("does not hide a storage failure behind stalled proxy stream cancellation", async () => {
    vi.stubEnv("PROVIDER_HTTP_PROXY", "http://127.0.0.1:18791");
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(Uint8Array.of(1)); }, cancel,
    }))));
    const result = consumeRemoteArtifact("https://cdn.example/output", async chunks => {
      for await (const _chunk of chunks) throw new Error("disk full");
    }, { resolve: resolvePublic, timeoutMs: 20 }).catch(error => error);
    expect(await Promise.race([result, shortWait()])).toMatchObject({ message: "disk full" });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("finishes the timeout even when a proxy body cancellation never resolves", async () => {
    vi.stubEnv("PROVIDER_HTTP_PROXY", "http://127.0.0.1:18791");
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({ cancel }))));
    const result = downloadRemoteArtifact("https://cdn.example/output", { resolve: resolvePublic, timeoutMs: 10 }).catch(error => error);
    expect(await Promise.race([result, shortWait()])).toMatchObject({ message: "Provider output download timed out" });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("closes a proxy response that arrives after the download deadline", async () => {
    vi.stubEnv("PROVIDER_HTTP_PROXY", "http://127.0.0.1:18791");
    let deliver!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>(resolve => { deliver = resolve; }));
    vi.stubGlobal("fetch", fetch);
    await expect(downloadRemoteArtifact("https://cdn.example/output", { resolve: resolvePublic, timeoutMs: 10 }))
      .rejects.toThrow("Provider output download timed out");
    expect(fetch).toHaveBeenCalledOnce();
    const cancel = vi.fn();
    deliver(new Response(new ReadableStream({ cancel })));
    await new Promise(resolve => setImmediate(resolve));
    expect(cancel).toHaveBeenCalledOnce();
  });
});
