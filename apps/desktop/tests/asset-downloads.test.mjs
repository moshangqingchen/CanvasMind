import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { assetDownloadUrl, createAssetDownloads } from "../src/asset-downloads.mjs";

const origin = "http://127.0.0.1:3210";
const id = "download_1234";
const original = `${origin}/api/assets/asset-id/content?download=1&desktopDownloadId=${id}`;
function fixture() {
  const sent = [], revealed = [], timers = new Map();
  const owner = Object.assign(new EventEmitter(), { isDestroyed: () => false });
  const service = createAssetDownloads({ send: (_owner, value) => sent.push(value), reveal: path => revealed.push(path), exists: async () => true,
    setTimer: fn => { const key = {}; timers.set(key, fn); return key; }, clearTimer: key => timers.delete(key) });
  const item = Object.assign(new EventEmitter(), { getURL: () => original, getURLChain: () => [original], getMimeType: () => "image/png", getContentDisposition: () => "", getFilename: () => "original.png",
    getReceivedBytes: () => 37, getSavePath: () => resolve("user-chosen.png"), cancel: () => {} });
  return { owner, service, item, sent, revealed, timers };
}
test("registration rejects external, arbitrary local paths, other download IDs and invalid formats", () => {
  for (const url of ["https://outside.example/file.png", `${origin}/api/secrets?download=1&desktopDownloadId=${id}`,
    original.replace(id, "other_id_123"), `${original}&format=svg`, `${original}&download=0`, `blob:https://outside.example/value`])
    assert.throws(() => assetDownloadUrl(url, origin, id));
  assert.equal(assetDownloadUrl(original, origin, id), original);
  assert.equal(assetDownloadUrl(`blob:${origin}/unique`, origin, id), `blob:${origin}/unique`);
});
test("native done is the only completion, reports the actual saved filename, and reveal uses the owning ID", async () => {
  const f = fixture();
  f.service.register(f.owner, origin, { id, url: original });
  await assert.rejects(f.service.showInFolder(f.owner, id));
  assert.equal(f.service.observe(f.item, f.owner), true);
  assert.equal(f.sent.at(-1).state, "progressing");
  assert.equal(f.timers.size, 0);
  f.item.emit("done", {}, "completed");
  assert.deepEqual(f.sent.at(-1), { id, filename: "user-chosen.png", state: "completed", receivedBytes: 37 });
  assert.equal(JSON.stringify(f.sent).includes(resolve("user-chosen.png")), false);
  await assert.rejects(f.service.showInFolder({ isDestroyed: () => false }, id));
  await assert.rejects(f.service.showInFolder(f.owner, resolve("user-chosen.png")));
  await f.service.showInFolder(f.owner, id);
  assert.deepEqual(f.revealed, [resolve("user-chosen.png")]);
  f.service.dispose();
});
for (const state of ["cancelled", "interrupted"]) test(`${state} does not grant reveal or report success`, async () => {
  const f = fixture(); f.service.register(f.owner, origin, { id, url: original }); f.service.observe(f.item, f.owner);
  f.item.emit("done", {}, state);
  assert.equal(f.sent.at(-1).state, state);
  await assert.rejects(f.service.showInFolder(f.owner, id));
  assert.deepEqual(f.revealed, []); f.service.dispose();
});
test("wrong window cannot consume a registration; destroyed owners release timers and active item listeners", () => {
  const f = fixture(); f.service.register(f.owner, origin, { id, url: original });
  assert.equal(f.service.observe(f.item, { isDestroyed: () => false }), false);
  assert.equal(f.sent.length, 0);
  assert.equal(f.service.observe(f.item, f.owner), true);
  assert.equal(f.item.listenerCount("done"), 1);
  f.owner.emit("destroyed");
  assert.equal(f.item.listenerCount("done"), 0); assert.equal(f.timers.size, 0); f.service.dispose();
});
test("a delayed native start remains unconfirmed until its actual done receipt", async () => {
  const f = fixture(); f.service.register(f.owner, origin, { id, url: original });
  const expiry = [...f.timers.values()][0];
  expiry(); assert.equal(f.sent.at(-1).state, "unconfirmed");
  await assert.rejects(f.service.showInFolder(f.owner, id));
  assert.throws(() => f.service.register(f.owner, origin, { id, url: original }));
  assert.equal(f.service.observe(f.item, f.owner), true);
  assert.equal(f.sent.at(-1).state, "progressing");
  assert.equal(f.timers.size, 0);
  assert.equal(f.service.observe(f.item, f.owner), false);
  f.item.emit("done", {}, "completed");
  expiry(); // Even a previously queued timer cannot overwrite the native result.
  assert.equal(f.sent.at(-1).state, "completed");
  await f.service.showInFolder(f.owner, id);
  assert.deepEqual(f.revealed, [resolve("user-chosen.png")]); f.service.dispose();
});

test("external redirects never become completed receipts", () => {
  const other = fixture(); let cancelled = false;
  other.service.register(other.owner, origin, { id, url: original });
  other.item.getURLChain = () => [original, "https://outside.example/file.png"];
  other.item.cancel = () => { cancelled = true; other.item.emit("done", {}, "cancelled"); };
  other.service.observe(other.item, other.owner);
  assert.equal(cancelled, true); assert.equal(other.sent.at(-1).state, "interrupted"); other.service.dispose();
});
test("an API error document is cancelled before it can become a successful original-file receipt", () => {
  const f = fixture(); let cancelled = false;
  f.item.getMimeType = () => "application/json";
  f.item.cancel = () => { cancelled = true; };
  f.service.register(f.owner, origin, { id, url: original });
  f.service.observe(f.item, f.owner);
  assert.equal(cancelled, true); assert.equal(f.sent.length, 0);
  f.item.emit("done", {}, "cancelled");
  assert.equal(f.sent.at(-1).state, "interrupted"); f.service.dispose();
});

for (const mime of ["application/json", "text/html"]) test(`a legitimate ${mime} attachment is retained as an original download`, async () => {
  const f = fixture(); let cancelled = false;
  f.item.getMimeType = () => mime;
  f.item.getContentDisposition = () => "attachment; filename*=UTF-8''original-file";
  f.item.cancel = () => { cancelled = true; };
  f.service.register(f.owner, origin, { id, url: original });
  assert.equal(f.service.observe(f.item, f.owner), true);
  assert.equal(cancelled, false); assert.equal(f.sent.at(-1).state, "progressing");
  f.item.emit("done", {}, "completed");
  assert.equal(f.sent.at(-1).state, "completed"); assert.equal(f.sent.at(-1).receivedBytes, 37);
  await f.service.showInFolder(f.owner, id); f.service.dispose();
});
test("a zero-byte completion cannot become a saved media receipt", async () => {
  const f = fixture(); f.item.getReceivedBytes = () => 0;
  f.service.register(f.owner, origin, { id, url: original }); f.service.observe(f.item, f.owner); f.item.emit("done", {}, "completed");
  assert.equal(f.sent.at(-1).state, "interrupted"); await assert.rejects(f.service.showInFolder(f.owner, id)); f.service.dispose();
});
