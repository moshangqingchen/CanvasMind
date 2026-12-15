import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppUpdateSession } from "./app-update-session";
import type { AppUpdateView } from "./client-api";

const idle: AppUpdateView = {
  formatVersion: 1, currentVersion: "1", enabled: true, intervalSeconds: 60,
  managerAvailable: true, phase: "idle", repository: "example", updatedAt: "now",
};
const available: AppUpdateView = { ...idle, phase: "available", latest: { version: "2", tag: "v2" } };

function mount(read: () => Promise<AppUpdateView> = async () => idle) {
  const session = createAppUpdateSession();
  let push!: (next: AppUpdateView) => void;
  let open!: () => void;
  const offOpen = vi.fn(), offStatus = vi.fn();
  const bridge = {
    getUpdate: vi.fn(read), update: vi.fn<(action: string) => Promise<void>>().mockResolvedValue(undefined),
    onOpenUpdate(callback: typeof open) { open = callback; return offOpen; },
    onUpdate(callback: typeof push) { push = callback; return offStatus; },
  };
  const stop = session.connect(bridge);
  return { session, push, open, stop, offOpen, offStatus, bridge };
}
const canvas = () => ({ save: vi.fn(async () => {}), notify: vi.fn() });
afterEach(() => vi.useRealTimers());

describe("shared desktop update session", () => {
  it("uses a single bridge read and announces an available release once across page changes", async () => {
    const { session, push, stop, bridge, offOpen, offStatus } = mount(async () => available);
    await Promise.resolve();
    expect(session.getSnapshot().open).toBe(true);
    session.close();
    const detach = session.attachCanvas(canvas());
    push(available);
    expect(session.getSnapshot().open).toBe(false);
    expect(bridge.getUpdate).toHaveBeenCalledTimes(1);
    detach();
    push({ ...available, latest: { version: "3", tag: "v3" } });
    expect(session.getSnapshot().open).toBe(true);
    expect(session.getLatestVersion()).toBe("3");
    stop();
    expect(offOpen).toHaveBeenCalledOnce();
    expect(offStatus).toHaveBeenCalledOnce();
  });

  it("does not let a delayed read overwrite a push or re-open after teardown", async () => {
    let resolve!: (status: AppUpdateView) => void;
    const { session, push, stop, open } = mount(() => new Promise(r => { resolve = r; }));
    push({ ...idle, phase: "downloading" });
    resolve(available);
    await Promise.resolve();
    expect(session.getSnapshot().status?.phase).toBe("downloading");
    open();
    expect(session.getSnapshot().open).toBe(true);
    stop();
    resolve(available);
    await Promise.resolve();
    expect(session.getSnapshot().status).toBeNull();
  });

  it("polls only in canvas, tracks version changes and cancels on detaching", async () => {
    vi.useFakeTimers();
    const { session, push, stop, bridge } = mount();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(bridge.getUpdate).toHaveBeenCalledOnce();
    const detach = session.attachCanvas(canvas());
    push({ ...idle, phase: "applying" });
    bridge.getUpdate.mockResolvedValue({ ...idle, currentVersion: "2" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.getUpdate).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot()).toMatchObject({ open: true, reloadReady: true });
    detach();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(bridge.getUpdate).toHaveBeenCalledTimes(2);
    stop();
  });

  it("preserves the apply lock while saving and cancels when switching canvases", async () => {
    const { session, stop, bridge } = mount();
    let finish!: () => void;
    const detach = session.attachCanvas({ ...canvas(), save: () => new Promise(resolve => { finish = resolve; }) });
    const pending = session.run("apply", vi.fn());
    detach();
    const other = canvas();
    session.attachCanvas(other);
    await session.run("apply", vi.fn());
    expect(other.save).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(bridge.update).not.toHaveBeenCalled();
    expect(other.notify).toHaveBeenCalledWith(expect.stringContaining("切换"), "error");
    expect(session.getSnapshot().busy).toBe(false);
    stop();
  });

  it("only submits apply after saving succeeds and keeps failure recoverable", async () => {
    vi.useFakeTimers();
    const { session, stop, bridge } = mount();
    const current = canvas();
    session.attachCanvas(current);
    current.save.mockRejectedValueOnce(Error("保存冲突"));
    await session.run("apply", vi.fn());
    expect(current.notify).toHaveBeenCalledWith("保存冲突", "error");
    expect(bridge.update).not.toHaveBeenCalled();
    const retry = session.run("apply", vi.fn());
    await vi.advanceTimersByTimeAsync(700);
    await retry;
    expect(current.save).toHaveBeenCalledTimes(2);
    expect(bridge.update).toHaveBeenCalledExactlyOnceWith("apply");
    stop();
  });

  it("waits for the new check result and releases on the first completed check", async () => {
    vi.useFakeTimers();
    const { session, stop, bridge } = mount();
    session.attachCanvas(canvas());
    bridge.getUpdate.mockResolvedValueOnce({ ...idle, phase: "checking" });
    bridge.getUpdate.mockResolvedValueOnce({ ...idle, lastCheckedAt: "new" });
    const pending = session.run("check", vi.fn());
    await vi.advanceTimersByTimeAsync(500);
    await pending;
    expect(session.getSnapshot()).toMatchObject({ busy: false, status: { lastCheckedAt: "new" } });
    stop();
  });
});
