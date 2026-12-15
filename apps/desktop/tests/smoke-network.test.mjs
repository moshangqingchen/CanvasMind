import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { installSmokeChromiumGuard, recordSmokeChromiumGuard } from "../scripts/smoke-network.mjs";

afterEach(() => { delete globalThis.__supercanvasSmokeNetworkAudit; });

function fixture() {
  let callback;
  let disposed = false;
  const headerGuard = () => {};
  const webRequest = { onBeforeSendHeaders: headerGuard, onBeforeRequest(filter, value) { assert.deepEqual(filter, { urls: ["<all_urls>"] }); callback = value; } };
  const owned = { isDestroyed: () => false, webContents: { id: 17, isDestroyed: () => false, session: { webRequest } } };
  const page = {};
  const application = {
    async browserWindow(actual) { assert.equal(actual, page); return { evaluate: (fn, input) => fn(owned, input), dispose() { disposed = true; } }; },
    evaluate: fn => fn(),
  };
  return { application, page, webRequest, headerGuard, disposed: () => disposed,
    request(url) { let result; callback({ url, method: "GET", resourceType: "image" }, value => { result = value; }); return result; } };
}

test("owned Chromium guard permits local files/data/blob and loopback, preserving the existing header guard", async () => {
  const f = fixture(), report = {};
  await installSmokeChromiumGuard(f.application, f.page, report, "before-first-setup-confirmation");
  for (const url of ["http://127.0.0.1:3210/api/health", "https://localhost/a", "ws://[::1]:3210/ws", "file:///D:/fixture.png", "data:image/png;base64,AA==", "blob:http://127.0.0.1:3210/id", "about:blank"])
    assert.deepEqual(f.request(url), { cancel: false });
  assert.equal(f.webRequest.onBeforeSendHeaders, f.headerGuard);
  assert.equal(f.disposed(), true);
  const audit = await recordSmokeChromiumGuard(f.application, report, "before-quit");
  assert.equal(Object.values(audit.allowed).reduce((sum, value) => sum + value, 0), 7);
  assert.equal(audit.guardsBackend, false);
  assert.equal(audit.guardsProcessStartup, false);
});

test("external subresources fail closed without recording query credentials; restart timing is explicit", async () => {
  const f = fixture(), report = {};
  await installSmokeChromiumGuard(f.application, f.page, report, "after-restart-first-window");
  for (const url of ["https://supplier.invalid/file?key=do-not-record", "https://127.0.0.1.evil.invalid/a", "file://external-share/a", "blob:https://external.invalid/id", "malformed"])
    assert.deepEqual(f.request(url), { cancel: true });
  await assert.rejects(recordSmokeChromiumGuard(f.application, report, "before-quit"), /non-loopback/u);
  const audit = await recordSmokeChromiumGuard(f.application, report, "failure", false);
  assert.equal(audit.blocked.length, 5);
  assert.match(audit.coverage, /earlier startup requests are outside/u);
  assert.doesNotMatch(JSON.stringify(audit), /do-not-record|\?key/u);
});
