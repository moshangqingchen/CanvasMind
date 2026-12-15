import assert from "node:assert/strict";

/** Test-owned session only. Does not change production token/header policy. */
export async function installSmokeChromiumGuard(application, page, report, phase) {
  const ownedWindow = await application.browserWindow(page);
  let installed;
  try { installed = await ownedWindow.evaluate((owned, { phase }) => {
    if (owned.isDestroyed() || owned.webContents.isDestroyed()) throw new Error("Owned smoke WebContents has closed");
    if (globalThis.__supercanvasSmokeNetworkAudit) throw new Error("Smoke Chromium request guard is already installed");
    const audit = {
      phase, installedAt: new Date().toISOString(), webContentsId: owned.webContents.id,
      coverage: phase === "before-first-setup-confirmation"
        ? "Attached to the first setup window, before its confirmation starts the backend"
        : "Attached after restart firstWindow; earlier startup requests are outside this guard",
      guardsBackend: false, guardsProcessStartup: false, allowed: {}, blocked: [],
    };
    const loopback = url => ["localhost", "[::1]"].includes(url.hostname.toLowerCase()) || /^127(?:\.\d{1,3}){3}$/u.test(url.hostname);
    const allowed = url => {
      if (["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return loopback(url);
      if (url.protocol === "data:") return true;
      if (url.protocol === "file:") return !url.hostname || url.hostname.toLowerCase() === "localhost";
      // Blob conversion downloads contain local bytes, not an outbound request.
      if (url.protocol === "blob:") {
        try { const source = new URL(url.pathname); return ["http:", "https:"].includes(source.protocol) && loopback(source); }
        catch { return false; }
      }
      return url.href === "about:blank";
    };
    globalThis.__supercanvasSmokeNetworkAudit = audit;
    owned.webContents.session.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (details, callback) => {
      let url;
      try { url = new URL(details.url); } catch { /* Malformed request fails closed. */ }
      const permit = Boolean(url && allowed(url));
      // Do not persist token headers, credentials, query strings or data URLs.
      const target = url ? `${url.protocol}//${url.host}${["http:", "https:", "ws:", "wss:"].includes(url.protocol) ? url.pathname : ""}` : "invalid-url";
      const key = `${details.method ?? "GET"} ${details.resourceType ?? "unknown"} ${target}`;
      if (permit) audit.allowed[key] = (audit.allowed[key] ?? 0) + 1;
      else audit.blocked.push({ method: details.method ?? "GET", resourceType: details.resourceType, target, blockedBeforeRequest: true });
      callback({ cancel: !permit });
    });
    return { phase: audit.phase, installedAt: audit.installedAt, webContentsId: audit.webContentsId,
      coverage: audit.coverage, guardsBackend: false, guardsProcessStartup: false };
  }, { phase }); } finally { await ownedWindow.dispose(); }
  report.chromiumNetwork ??= { installations: [], checkpoints: [] };
  report.chromiumNetwork.installations.push(installed);
  return installed;
}

export async function recordSmokeChromiumGuard(application, report, checkpoint, verify = true) {
  const audit = await application.evaluate(() => globalThis.__supercanvasSmokeNetworkAudit ?? null);
  report.chromiumNetwork ??= { installations: [], checkpoints: [] };
  report.chromiumNetwork.checkpoints.push({ checkpoint, audit });
  if (verify) {
    assert.ok(audit, "The owned smoke session must have its Chromium request guard installed");
    assert.deepEqual(audit.blocked, [], "Smoke attempted a non-loopback Chromium request (blocked and recorded)");
  }
  return audit;
}
