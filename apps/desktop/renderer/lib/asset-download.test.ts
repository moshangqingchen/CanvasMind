import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesktopAssetDownloadReceipt, DesktopBridgeApi } from "./desktop-client";
import { downloadAssetPreferLocal } from "./asset-download";
import { acceptAssetDownloadReceipt, assetDownloadLabel, latestAssetDownload, revealAssetDownload, startAssetDownload, updateAssetDownload, useAssetDownloadStore } from "./asset-download-status";

let sequence = 0;
let click = vi.fn<() => void>();
let anchor: { href: string; download: string; rel: string; hidden: boolean; click: () => void; remove: () => void };
beforeEach(() => {
  useAssetDownloadStore.setState({ downloads: [], eventSequence: 0 });
  click = vi.fn<() => void>();
  anchor = { href: "", download: "", rel: "", hidden: false, click, remove: vi.fn() };
  vi.stubGlobal("window", { location: { origin: "http://localhost:3288" }, setTimeout });
  vi.stubGlobal("document", { createElement: () => anchor, body: { append: vi.fn() } });
  vi.stubGlobal("crypto", { randomUUID: () => `download-${++sequence}` });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
const latest = () => latestAssetDownload(useAssetDownloadStore.getState())!;
function nativeBridge() {
  let receive: (receipt: DesktopAssetDownloadReceipt) => void = () => {};
  const register = vi.fn(async () => { expect(click).not.toHaveBeenCalled(); });
  const reveal = vi.fn(async () => {});
  window.superCanvasDesktop = { registerAssetDownload: register, revealAssetDownload: reveal,
    onAssetDownload: (callback: (receipt: DesktopAssetDownloadReceipt) => void) => { receive = callback; return () => {}; } } as unknown as DesktopBridgeApi;
  return { register, reveal, receipt: (state: DesktopAssetDownloadReceipt["state"]) => receive({ id: latest().id, state, filename: "saved-by-user.png", receivedBytes: 4 }) };
}
describe("asset download receipts", () => {
  it("a browser handoff never claims saved bytes or a completed download", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await downloadAssetPreferLocal("original", "original.png");
    expect(anchor.href).toBe("http://localhost:3288/api/assets/original/content?download=1");
    expect(click).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
    expect(latest()).toMatchObject({ state: "browser-handed-off", native: false });
    expect(assetDownloadLabel(latest())).toBe("已交给浏览器下载");
    acceptAssetDownloadReceipt({ id: latest().id, state: "completed", filename: "bad.png", receivedBytes: 10 });
    expect(latest().state).toBe("browser-handed-off");
  });
  it("registers before the click, survives the initiating caller returning, and reveals only a completed ID", async () => {
    const bridge = nativeBridge(); await downloadAssetPreferLocal("original", "original.png");
    expect(bridge.register).toHaveBeenCalledWith({ id: latest().id, url: anchor.href });
    expect(new URL(anchor.href).searchParams.get("desktopDownloadId")).toBe(latest().id);
    expect(latest().state).toBe("pending"); await revealAssetDownload(latest().id); expect(bridge.reveal).not.toHaveBeenCalled();
    bridge.receipt("progressing"); expect(latest().state).toBe("progressing");
    bridge.receipt("completed"); expect(latest()).toMatchObject({ state: "completed", filename: "saved-by-user.png", receivedBytes: 4 });
    await revealAssetDownload(latest().id); expect(bridge.reveal).toHaveBeenCalledWith(latest().id);
    expect(bridge.reveal.mock.calls[0]).toHaveLength(1);
  });
  it.each(["cancelled", "interrupted"] as const)("keeps %s distinct from completion", async state => {
    const bridge = nativeBridge(); await downloadAssetPreferLocal("original", "original.png"); bridge.receipt(state);
    expect(latest().state).toBe(state); await revealAssetDownload(latest().id); expect(bridge.reveal).not.toHaveBeenCalled();
    bridge.receipt("completed"); expect(latest().state).toBe(state);
  });
  it("hands the exact conversion response Blob to native download and releases it only after done", async () => {
    vi.useFakeTimers(); const bridge = nativeBridge();
    const bytes = new Uint8Array([0, 7, 255, 0]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes, { headers: { "content-type": "image/png", "content-disposition": "attachment; filename*=UTF-8''converted.png" } })));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost:3288/exact-blob");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    await downloadAssetPreferLocal("original", "original.webp", "png");
    expect(new Uint8Array(await (create.mock.calls[0]![0] as Blob).arrayBuffer())).toEqual(bytes);
    expect(anchor.download).toBe("converted.png"); expect(latest().state).toBe("pending");
    await vi.advanceTimersByTimeAsync(60_001); expect(revoke).not.toHaveBeenCalled();
    bridge.receipt("unconfirmed"); expect(latest().state).toBe("unconfirmed");
    expect(assetDownloadLabel(latest())).toBe("尚未收到下载回执");
    expect(revoke).not.toHaveBeenCalled();
    bridge.receipt("progressing"); expect(latest().state).toBe("progressing");
    bridge.receipt("unconfirmed"); expect(latest().state).toBe("progressing");
    bridge.receipt("completed"); expect(revoke).toHaveBeenCalledExactlyOnceWith(anchor.href);
  });
  it("conversion failure retains a shared error without initiating a native or browser download", async () => {
    const bridge = nativeBridge(); vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "转换失败" }, { status: 422 })));
    await expect(downloadAssetPreferLocal("original", "original.png", "webp")).rejects.toThrow("转换失败");
    expect(latest()).toMatchObject({ state: "interrupted", error: "转换失败" });
    expect(click).not.toHaveBeenCalled(); expect(bridge.register).not.toHaveBeenCalled();
  });
  it.each(["completed", "cancelled", "interrupted"] as const)("shows A's late %s after B completes, including after the preview subscriber closes", state => {
    const events: string[] = [];
    const stopIsland = useAssetDownloadStore.subscribe(value => { const current = latestAssetDownload(value); if (current) events.push(`${current.id}:${current.state}`); });
    const stopPreview = useAssetDownloadStore.subscribe(value => latestAssetDownload(value, "same-asset"));
    startAssetDownload({ id: "download-A", assetId: "same-asset", filename: "A.png", native: true, state: "pending" });
    startAssetDownload({ id: "download-B", assetId: "same-asset", filename: "B.png", native: true, state: "pending" });
    acceptAssetDownloadReceipt({ id: "download-B", state: "completed", filename: "B-saved.png", receivedBytes: 4 });
    const b = latest(); expect(b.id).toBe("download-B");
    stopPreview();
    acceptAssetDownloadReceipt({ id: "download-A", state, filename: "A-saved.png", receivedBytes: 2 });
    expect(latest()).toMatchObject({ id: "download-A", state, filename: "A-saved.png" });
    expect(latestAssetDownload(useAssetDownloadStore.getState(), "same-asset")).toBe(latest());
    expect(useAssetDownloadStore.getState().downloads.find(row => row.id === "download-B")).toBe(b);
    expect(events.at(-1)).toBe(`download-A:${state}`);
    expect(latest().eventSequence).toBeGreaterThan(b.eventSequence);
    stopIsland();
  });
  it("does not associate unknown receipts, duplicate IDs, or another asset's events with a saved download", () => {
    startAssetDownload({ id: "download-A", assetId: "asset-A", filename: "A.png", native: true, state: "pending" });
    startAssetDownload({ id: "download-B", assetId: "asset-B", filename: "B.png", native: true, state: "pending" });
    const before = useAssetDownloadStore.getState();
    acceptAssetDownloadReceipt({ id: "unknown", state: "completed", filename: "wrong.png", receivedBytes: 100 });
    updateAssetDownload("unknown", { state: "interrupted" });
    expect(useAssetDownloadStore.getState()).toBe(before);
    expect(() => startAssetDownload({ id: "download-A", assetId: "wrong-asset", filename: "wrong.png", native: true, state: "pending" })).toThrow("标识已存在");
    acceptAssetDownloadReceipt({ id: "download-A", state: "completed", filename: "A-saved.png", receivedBytes: 2 });
    expect(latest().id).toBe("download-A");
    expect(latestAssetDownload(useAssetDownloadStore.getState(), "asset-B")).toBe(before.downloads[1]);
    const done = useAssetDownloadStore.getState();
    acceptAssetDownloadReceipt({ id: "download-A", state: "interrupted", filename: "wrong.png", receivedBytes: 0 });
    expect(useAssetDownloadStore.getState()).toBe(done);
  });
});
