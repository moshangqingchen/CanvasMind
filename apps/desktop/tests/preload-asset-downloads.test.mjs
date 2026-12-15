import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("download preload exposes narrow ID commands and removable receipt listeners, never the IPC event", async () => {
  let bridge; const invokes = [], listeners = new Map();
  runInNewContext(readFileSync(new URL("../src/preload.cjs", import.meta.url), "utf8"), {
    require: () => ({ contextBridge: { exposeInMainWorld: (_key, value) => { bridge = value; } }, ipcRenderer: {
      invoke: (...args) => { invokes.push(args); return Promise.resolve(); },
      on: (key, fn) => listeners.set(key, fn), removeListener: key => listeners.delete(key),
    } }),
  });
  const request = { id: "download_123", url: "blob:http://127.0.0.1:3210/original" };
  await bridge.registerAssetDownload(request); await bridge.revealAssetDownload(request.id);
  assert.deepEqual(invokes, [["desktop:asset-download-register", request], ["desktop:asset-download-reveal", request.id]]);
  const receipts = []; const stop = bridge.onAssetDownload((...args) => receipts.push(args));
  const receipt = { id: request.id, state: "completed", filename: "image.png", receivedBytes: 4 };
  listeners.get("desktop:asset-download")({ privileged: true }, receipt);
  assert.deepEqual(receipts, [[receipt]]); stop(); assert.equal(listeners.size, 0);
});
