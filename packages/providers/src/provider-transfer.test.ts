import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchProviderJson, getProviderTransfer, withProviderSubmissionProgress } from "./http.js";
import { beginProviderTransfer } from "./provider-transfer.js";

afterEach(() => vi.useRealTimers());

describe("live body counters", () => {
  it("keeps concurrent readings independent and lets an idle speed return to zero", () => {
    vi.useFakeTimers();
    const x = beginProviderTransfer("a", 16384);
    const y = beginProviderTransfer("b");
    expect(getProviderTransfer("a")).toMatchObject({ receivedBytes: 0, totalBytes: 16384, bytesPerSecond: 0 });
    expect(getProviderTransfer("a")?.lastByteAt).toBeUndefined();
    vi.advanceTimersByTime(1000);
    x.update(4096);
    y.update(200);
    expect(getProviderTransfer("a")?.bytesPerSecond).toBe(4096);
    expect(getProviderTransfer("b")?.receivedBytes).toBe(200);
    const last = getProviderTransfer("a")!.lastByteAt;
    vi.advanceTimersByTime(31000);
    expect(getProviderTransfer("a")).toMatchObject({ lastByteAt: last, bytesPerSecond: 0, receivedBytes: 4096 });
    x.update(8192);
    expect(getProviderTransfer("a")!.bytesPerSecond).toBeGreaterThan(0);
    const fresh = beginProviderTransfer("a");
    x.finish();
    expect(getProviderTransfer("a")?.receivedBytes).toBe(0);
    fresh.finish();
    y.finish();
    expect(getProviderTransfer("a")).toBeUndefined();
    expect(getProviderTransfer("b")).toBeUndefined();
  });

  it.each([true, false])("tracks the actual response and omits compressed wire length (%s)", async compressed => {
    const progress = vi.fn(async (_phase: string, _evidence?: unknown) => {});
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const source = new ReadableStream<Uint8Array>({ start(c) { body = c; } });
    const fetch = vi.fn(async () => new Response(source, { headers: { "content-type": "application/json",
      "content-length": "12", "x-request-id": "supplier-id", "set-cookie": "private-value", ...(compressed ? {"content-encoding": "gzip"} : {}) } }));
    const task = withProviderSubmissionProgress(progress, () => fetchProviderJson(fetch, "https://93.184.216.34/mock", {},
      { phase: "submit", timeoutMs: 0, onResponseEvidence: () => {} }), undefined, "local");
    await vi.waitFor(() => expect(getProviderTransfer("local")?.receivedBytes).toBe(0));
    body.enqueue(new TextEncoder().encode('{"value":'));
    await vi.waitFor(() => expect(getProviderTransfer("local")?.receivedBytes).toBe(9));
    expect(getProviderTransfer("local")?.totalBytes).toBe(compressed ? undefined : 12);
    expect(progress).toHaveBeenCalledWith("receiving", expect.objectContaining({requestIds: ["supplier-id"]}));
    expect(JSON.stringify(progress.mock.calls)).not.toContain("private-value");
    expect(JSON.stringify(getProviderTransfer("local"))).not.toContain("supplier-id");
    body.enqueue(new TextEncoder().encode("42}"));
    body.close();
    await expect(task).resolves.toEqual({ value: 42 });
    expect(getProviderTransfer("local")).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("clears the meter on an incomplete body, without retrying or treating it as a safe resubmit", async () => {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const fetch = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({ start(c) { body = c; } })));
    const task = withProviderSubmissionProgress(async () => {}, () =>
      fetchProviderJson(fetch, "https://93.184.216.34/mock", {}, { phase: "submit", timeoutMs: 0 }), undefined, "aborted");
    await vi.waitFor(() => expect(getProviderTransfer("aborted")).toBeDefined());
    body.error(new Error("lost"));
    await expect(task).rejects.toMatchObject({ details: { retryable: false, submissionMayHaveOccurred: true } });
    expect(getProviderTransfer("aborted")).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

