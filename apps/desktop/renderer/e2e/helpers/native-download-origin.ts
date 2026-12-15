import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createHash } from "node:crypto";

type Transfer = { method: string; path: string; download: boolean; status?: number; contentType?: string;
  contentDisposition?: string; bytes: number; sha256?: string; completed: boolean; error?: string };
const hopHeaders = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"]);
const withoutHopHeaders = (headers: IncomingHttpHeaders) => Object.fromEntries(Object.entries(headers).filter(([key]) => !hopHeaders.has(key)));

/**
 * Test-only owned origin for Chrome native downloads, which do not inherit the
 * Electron token injector. Forward the original production HTTP response; never
 * fulfil image bytes or conversion results in a Playwright route handler.
 */
export async function nativeDownloadOrigin(upstreamUrl: string, assetId: string, token: string) {
  const upstream = new URL(upstreamUrl);
  if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1" ||
      upstream.username || upstream.password || upstream.pathname !== "/" || upstream.search || upstream.hash)
    throw new Error("Native download harness requires the owned loopback production origin");
  if (!/^[a-zA-Z0-9-]+$/u.test(assetId) || !token) throw new Error("Invalid isolated asset or test token");
  const contentPath = `/api/assets/${assetId}/content`;
  const transfers: Transfer[] = [], denied: string[] = [];
  let origin = "";
  const server = createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? "/", origin);
    const method = incoming.method ?? "GET";
    const content = url.pathname === contentPath;
    const staticPage = /^\/(?:_next|canvas)\//u.test(url.pathname) || ["/favicon.ico", "/icon.png"].includes(url.pathname);
    const allowedContent = content && [...url.searchParams.keys()].every(key => key === "download") &&
      (!url.searchParams.has("download") || url.searchParams.get("download") === "1");
    if (url.origin !== origin || incoming.headers.host !== new URL(origin).host ||
        (incoming.headers.origin && incoming.headers.origin !== origin) || !["GET", "HEAD"].includes(method) ||
        (!staticPage && !allowedContent)) {
      denied.push(`${method} ${url.pathname}`); outgoing.writeHead(403); outgoing.end(); return;
    }
    const transfer: Transfer = { method, path: url.pathname, download: url.searchParams.get("download") === "1", bytes: 0, completed: false };
    if (content) transfers.push(transfer);
    const headers = withoutHopHeaders(incoming.headers);
    headers.host = upstream.host;
    headers["x-supercanvas-desktop-token"] = token;
    if (headers.origin) headers.origin = upstream.origin;
    // The browser stays on the owned proxy origin; only this fixed loopback
    // request reaches Next's existing host/origin/token guards.
    delete headers["x-forwarded-host"]; delete headers["x-forwarded-proto"];
    const forwarded = httpRequest(new URL(`${url.pathname}${url.search}`, upstream), { method, headers }, response => {
      transfer.status = response.statusCode;
      transfer.contentType = response.headers["content-type"];
      transfer.contentDisposition = response.headers["content-disposition"];
      const responseHeaders = withoutHopHeaders(response.headers);
      if (response.headers.location) {
        const destination = new URL(response.headers.location, upstream);
        if (destination.origin !== upstream.origin) {
          transfer.error = "External upstream redirect rejected";
          denied.push(`${method} external redirect`); response.resume(); outgoing.writeHead(502); outgoing.end(); return;
        }
        responseHeaders.location = `${origin}${destination.pathname}${destination.search}${destination.hash}`;
      }
      const hash = createHash("sha256");
      response.on("data", (chunk: Buffer) => { transfer.bytes += chunk.length; hash.update(chunk); });
      response.on("end", () => { transfer.sha256 = hash.digest("hex"); });
      outgoing.on("finish", () => { transfer.completed = true; });
      outgoing.writeHead(response.statusCode ?? 502, responseHeaders);
      response.pipe(outgoing);
    });
    forwarded.setTimeout(30_000, () => forwarded.destroy(new Error("Owned native-download upstream timeout")));
    forwarded.on("error", error => {
      transfer.error = error.message;
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    outgoing.on("close", () => { if (!outgoing.writableFinished) forwarded.destroy(); });
    incoming.pipe(forwarded);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Owned download origin did not bind a TCP port");
  origin = `http://127.0.0.1:${address.port}`;
  return { origin, transfers, denied,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
