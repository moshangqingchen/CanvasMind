import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { Agent, request } from "node:https";
import { isIP } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { hasProviderHttpProxy, resolvePublicIpv4Addresses } from "@super-canvas/providers";
import { isPublicNetworkAddress } from "./remote-download.js";

const partSize = 1024 * 1024;
const concurrency = 4;
type Part = { bytes: Buffer; range: string; etag: string; contentType?: string };
type Reader = (start: number, end: number, etag: string | undefined, attempt: number, signal: AbortSignal) => Promise<Part>;
type Consumer<T> = (chunks: AsyncIterable<Uint8Array>, contentType?: string) => Promise<T>;

function transient(error: unknown): boolean {
  return /^(?:ECONNRESET|ETIMEDOUT|ECONNREFUSED|EPIPE|EHOSTUNREACH|ENETUNREACH|ERR_STREAM_PREMATURE_CLOSE|ABORT_ERR)$/u
    .test(String((error as NodeJS.ErrnoException)?.code));
}

/** Bound memory to one window of chunks, and finish the stream only after verifying the full object. */
export async function readVideoParts<T>(
  maxBytes: number, signal: AbortSignal | undefined, read: Reader, consume: Consumer<T>,
): Promise<T> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("Invalid video size limit");
  const stop = new AbortController();
  const active = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  let length = 0;
  let etag: string | undefined;
  async function part(start: number) {
    const end = Math.min(start + partSize, length || maxBytes) - 1;
    for (let attempt = 0; ; attempt++) {
      active.throwIfAborted();
      let item: Part;
      try { item = await read(start, end, etag, attempt, active); }
      catch (error) {
        active.throwIfAborted();
        if (attempt >= 4 || !transient(error)) throw error;
        await sleep(200 * (attempt + 1), undefined, { signal: active });
        continue;
      }
      active.throwIfAborted();
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(item.range);
      const total = Number(match?.[3]);
      if (!match || !Number.isSafeInteger(total) || total < 1 || total > maxBytes ||
          (length && length !== total) || Number(match[1]) !== start ||
          Number(match[2]) !== Math.min(end, total - 1) || item.bytes.length !== Number(match[2]) - start + 1 ||
          !/^"[\da-f]{32}"$/iu.test(item.etag) || (etag && item.etag !== etag))
        throw new Error("Video range or object identity changed");
      length = total;
      etag = item.etag;
      return item;
    }
  }

  try {
    const first = await part(0);
    let verified = false;
    const chunks = async function* () {
      const digest = createHash("md5");
      digest.update(first.bytes);
      yield first.bytes;
      for (let offset = partSize; offset < length; offset += concurrency * partSize) {
        const count = Math.min(concurrency, Math.ceil((length - offset) / partSize));
        const window = await Promise.all(Array.from({ length: count }, (_, i) => part(offset + i * partSize)));
        for (const item of window) {
          active.throwIfAborted();
          digest.update(item.bytes);
          yield item.bytes;
        }
      }
      active.throwIfAborted();
      // Only a single-part, MD5-matching ETag is usable here. TLS authenticates the origin.
      if (digest.digest("hex") !== first.etag.slice(1, -1).toLowerCase()) throw new Error("Video checksum mismatch");
      verified = true;
    };
    const result = await consume(chunks(), first.contentType);
    if (!verified) throw new Error("Video consumer stopped before verification");
    return result;
  } finally { stop.abort(); }
}

/** Only after a transient download failure. Keep the same HTTPS origin, path and TLS identity.
 * No auth forwarding, redirects, private addresses, proxy override or generated URLs. */
export async function streamVideoRanges<T>(
  value: string, maxBytes: number, signal: AbortSignal | undefined, consume: Consumer<T>,
): Promise<T> {
  const url = new URL(value);
  const host = url.hostname;
  if (url.protocol !== "https:" || url.port || url.username || url.password || isIP(host) ||
      host.includes(":") || !host.includes(".") || host.endsWith(".localhost") || host.endsWith(".local") ||
      hasProviderHttpProxy(process.env.ARTIFACT_HTTP_PROXY))
    throw new Error("Range fallback unavailable for this route");
  signal?.throwIfAborted();
  const system = await lookup(host, { all: true, verbatim: true });
  const mapped = system.length > 0 && system.every(r => /^198\.(18|19)\./u.test(r.address));
  const addresses = mapped
    ? await resolvePublicIpv4Addresses(host, AbortSignal.timeout(8_000))
    : system.map(r => r.address);
  if (!addresses.length || !addresses.every(isPublicNetworkAddress)) throw new Error("Invalid video origin");
  const agent = new Agent({ keepAlive: true, maxTotalSockets: concurrency, timeout: 20_000 });
  const deadline = AbortSignal.timeout(15 * 60_000);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let best = 0;
  const read: Reader = (start, end, etag, attempt, parent) => new Promise((resolve, reject) => {
    const index = (best + attempt) % addresses.length;
    const req = request({
      hostname: addresses[index], servername: host, port: 443, method: "GET",
      path: url.pathname + url.search, agent, signal: AbortSignal.any([parent, AbortSignal.timeout(90_000)]),
      headers: { host, range: "bytes=" + start + "-" + end, "accept-encoding": "identity", ...(etag ? { "if-match": etag } : {}) },
    }, response => {
      const h = response.headers;
      const size = Number(h["content-length"]);
      if (response.statusCode !== 206 || !Number.isSafeInteger(size) || size <= 0 || size > end - start + 1 ||
          !h["content-range"] || !h.etag || (h["content-encoding"] && h["content-encoding"] !== "identity")) {
        response.destroy();
        reject(new Error("Range response unavailable"));
        return;
      }
      const range = h["content-range"], version = h.etag;
      const chunks: Buffer[] = [];
      let received = 0;
      response.on("error", reject);
      response.on("data", (chunk: Buffer) => {
        received += chunk.length;
        if (received > size) response.destroy(new Error("Video part too large"));
        else chunks.push(chunk);
      });
      response.on("end", () => {
        if (received !== size || !response.complete) { reject(new Error("Incomplete video part")); return; }
        best = index;
        resolve({ bytes: Buffer.concat(chunks, size), range, etag: version, contentType: h["content-type"] });
      });
    });
    req.on("error", reject);
    req.setTimeout(16_000, () => req.destroy(Object.assign(new Error("Video part timed out"), { code: "ETIMEDOUT" })));
    req.end();
  });
  try { return await readVideoParts(maxBytes, active, read, consume); }
  finally { agent.destroy(); }
}
