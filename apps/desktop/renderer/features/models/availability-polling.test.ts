import { afterEach, describe, expect, it, vi } from "vitest";
import { watchModelAvailability } from "./availability-polling";
import { modelAvailabilityBadgeState, type ModelAvailabilitySnapshot } from "../../lib/cangyuan-availability-ui";

const item = { name: "gpt-image-2-4k", category: "image", latestStatus: "available" as const, timeline: null, routes: [] };
afterEach(() => vi.useRealTimers());
describe("active card availability polling", () => {
  it("reads immediately and every 60 seconds, preserving history on failure and stopping on deactivation", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-16T12:00:00Z"));
    const checkedAt = new Date().toISOString();
    const read = vi.fn().mockResolvedValueOnce({ enabled: true, ready: true, checkedAt, items: [item], source: "live" })
      .mockRejectedValueOnce(new Error("offline failure"));
    let latest: ModelAvailabilitySnapshot | undefined;
    const stop = watchModelAvailability("connection", read, next => { latest = next; });
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1); expect(latest).toMatchObject({ state: "ready", items: [item], checkedAt });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2); expect(latest).toMatchObject({ state: "error", items: [item], checkedAt });
    expect(modelAvailabilityBadgeState(item, latest!.state, latest!.checkedAt).tone).toBe("error");
    stop(); await vi.advanceTimersByTimeAsync(180_000); expect(read).toHaveBeenCalledTimes(2);
  });
  it("expires healthy history during a hung refresh and ignores its late response after stopping", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-16T12:00:00Z"));
    let resolve!: (value: never) => void;
    const read = vi.fn(() => new Promise<never>(done => { resolve = done; }));
    const initial: ModelAvailabilitySnapshot = { connectionId: "connection", state: "ready", checkedAt: new Date().toISOString(), items: [item] };
    const publish = vi.fn(); const stop = watchModelAvailability("connection", read, publish, initial);
    await vi.advanceTimersByTimeAsync(180_000);
    const latest = publish.mock.calls.at(-1)![0] as ModelAvailabilitySnapshot;
    expect(read).toHaveBeenCalledOnce(); expect(modelAvailabilityBadgeState(item, latest.state, latest.checkedAt).tone).toBe("stale");
    stop(); const count = publish.mock.calls.length; resolve({ enabled: true, ready: true, items: [], checkedAt: new Date().toISOString() } as never);
    await vi.advanceTimersByTimeAsync(0); expect(publish).toHaveBeenCalledTimes(count);
  });
});
