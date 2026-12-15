import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { IncomingMessage, OutgoingHttpHeaders, RequestOptions } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readVideoParts, streamVideoRanges } from "../src/video-ranges.js";

type Request = (options: RequestOptions, callback: (response: IncomingMessage) => void) => EventEmitter & { setTimeout(): void; end(): void };
const network = vi.hoisted(() => ({
  request: vi.fn<Request>(() => { throw new Error("Unexpected network request"); }),
  lookup: vi.fn(async () => [{ address: "10.0.0.2", family: 4 }]),
}));
vi.mock("node:https", async importOriginal => ({
  ...await importOriginal<typeof import("node:https")>(), request: network.request,
}));
vi.mock("node:dns/promises", async importOriginal => ({
  ...await importOriginal<typeof import("node:dns/promises")>(), lookup: network.lookup,
}));

const partSize = 1024 * 1024;
const file = Buffer.concat([Buffer.alloc(partSize, 1), Buffer.alloc(partSize, 2), Buffer.from("last part")]);
const etag = `"${createHash("md5").update(file).digest("hex")}"`;
type ReadPart = Parameters<typeof readVideoParts>[2];
function part(start: number, end: number) {
  const last = Math.min(end, file.length - 1);
  return { bytes: file.subarray(start, last + 1), range: `bytes ${start}-${last}/${file.length}`, etag, contentType: "video/mp4" };
}

async function consume(chunks: AsyncIterable<Uint8Array>, contentType?: string) {
  const buffers: Uint8Array[] = [];
  for await (const chunk of chunks) buffers.push(chunk);
  return { bytes: Buffer.concat(buffers), contentType };
}

const url = "https://cdn.example/video.mp4?signature=unchanged";
function mockOrigin(options: { status?: number; encoding?: string; sizeOffset?: number; complete?: boolean } = {}) {
  network.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  network.request.mockImplementation(({ headers }, callback) => {
    const range = /^bytes=(\d+)-(\d+)$/u.exec(String((headers as OutgoingHttpHeaders).range));
    if (!range) throw new Error("Expected one inclusive byte range");
    const item = part(Number(range[1]), Number(range[2]));
    const response = Object.assign(Readable.from([item.bytes]), {
      statusCode: options.status ?? 206, complete: options.complete ?? true,
      headers: {
        "content-type": item.contentType, "content-range": item.range, etag,
        "content-length": String(item.bytes.length + (options.sizeOffset ?? 0)),
        "content-encoding": options.encoding, location: "https://different.example/file",
      },
    });
    return Object.assign(new EventEmitter(), {
      setTimeout() {},
      end() { callback(response as IncomingMessage); },
    });
  });
}

beforeEach(() => {
  for (const key of ["ARTIFACT_HTTP_PROXY", "PROVIDER_HTTP_PROXY", "HTTPS_PROXY", "HTTP_PROXY"]) vi.stubEnv(key, "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("verified video range recovery", () => {
  it("assembles inclusive ranges in order, including a short final part, and retries only a dropped part", async () => {
    const read = vi.fn<ReadPart>(async (start, end, _etag, attempt) => {
      if (start === partSize && attempt === 0) throw Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
      return part(start, end);
    });
    const result = await readVideoParts(file.length, undefined, read, consume);
    expect(result.contentType).toBe("video/mp4");
    expect(result.bytes.equals(file)).toBe(true);
    expect(read.mock.calls.map(call => call.slice(0, 4)).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
      [0, partSize - 1, undefined, 0],
      [partSize, 2 * partSize - 1, etag, 0],
      [partSize, 2 * partSize - 1, etag, 1],
      [2 * partSize, file.length - 1, etag, 0],
    ]);
  });

  it("bounds a repeatedly failing read to five attempts and never starts the consumer", async () => {
    const read = vi.fn<ReadPart>(async () => { throw Object.assign(new Error("socket reset"), { code: "ECONNRESET" }); });
    const store = vi.fn(consume);
    await expect(readVideoParts(file.length, undefined, read, store)).rejects.toThrow();
    expect(read.mock.calls.map(([start, , , attempt]) => [start, attempt])).toEqual([[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]]);
    expect(store).not.toHaveBeenCalled();
  });

  it("rejects an early consumer return before the full digest can be verified", async () => {
    const read = vi.fn<ReadPart>(async (start, end) => part(start, end));
    await expect(readVideoParts(file.length, undefined, read, async chunks => {
      for await (const chunk of chunks) return chunk.byteLength;
    })).rejects.toThrow();
    expect(read).toHaveBeenCalledOnce();
  });

  it.each(["missing", "weak", "unquoted", "multipart", "non-hex"])("rejects a %s MD5 validator before consuming bytes", async kind => {
    const invalid: Record<string, string> = {
      missing: "", weak: "W/" + etag, unquoted: etag.slice(1, -1),
      multipart: etag.slice(0, -1) + '-2"', "non-hex": `"${"z".repeat(32)}"`,
    };
    const store = vi.fn(consume);
    await expect(readVideoParts(file.length, undefined, async (start, end) => ({
      ...part(start, end), etag: invalid[kind]!,
    }), store)).rejects.toThrow();
    expect(store).not.toHaveBeenCalled();
  });

  it.each(["changed etag", "changed total", "wrong start", "wrong end", "truncated bytes", "extra bytes", "altered bytes"])(
    "keeps a storage consumer from committing %s even with a valid first part", async corruption => {
      const read: ReadPart = async (start, end) => {
        const response = part(start, end);
        if (start !== partSize) return response;
        switch (corruption) {
          case "changed etag": response.etag = `"${"a".repeat(32)}"`; break;
          case "changed total": response.range = `bytes ${start}-${end}/${file.length + 1}`; break;
          case "wrong start": response.range = `bytes ${start + 1}-${end}/${file.length}`; break;
          case "wrong end": response.range = `bytes ${start}-${end - 1}/${file.length}`; break;
          case "truncated bytes": response.bytes = response.bytes.subarray(1); break;
          case "extra bytes": response.bytes = Buffer.concat([response.bytes, Buffer.of(3)]); break;
          case "altered bytes": response.bytes = Buffer.alloc(response.bytes.length, 3); break;
        }
        return response;
      };
      const commit = vi.fn();
      await expect(readVideoParts(file.length + 1, undefined, read, async chunks => {
        await consume(chunks);
        commit();
      })).rejects.toThrow();
      expect(commit).not.toHaveBeenCalled();
    },
  );

  it("caps the initial range and rejects a declared total above the budget without fetching later parts", async () => {
    const read = vi.fn<ReadPart>(async (start, end) => part(start, end));
    const store = vi.fn(consume);
    await expect(readVideoParts(400, undefined, read, store)).rejects.toThrow();
    expect(read.mock.calls.map(call => call.slice(0, 2))).toEqual([[0, 399]]);
    expect(store).not.toHaveBeenCalled();
  });

  it("does not begin a cancelled download or retry a read interrupted by cancellation", async () => {
    const controller = new AbortController();
    const read = vi.fn<ReadPart>(async (_start, _end, _etag, _attempt, signal) => {
      controller.abort();
      signal.throwIfAborted();
      throw new Error("Expected the cancellation to reach the active read");
    });
    await expect(readVideoParts(file.length, AbortSignal.abort(), read, consume)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
    await expect(readVideoParts(file.length, controller.signal, read, consume)).rejects.toMatchObject({ name: "AbortError" });
    expect(read).toHaveBeenCalledOnce();
    expect(read.mock.calls[0]![4].aborted).toBe(true);
  });

  it("uses only the pinned HTTPS GET with the original signed path and a matching ETag after the first range", async () => {
    mockOrigin();
    const result = await streamVideoRanges(url, file.length, undefined, consume);
    expect(result.bytes.equals(file)).toBe(true);
    expect(network.request).toHaveBeenCalledTimes(3);
    for (const [index, [request]] of network.request.mock.calls.entries()) {
      expect(request).toMatchObject({
        hostname: "93.184.216.34", servername: "cdn.example", port: 443, method: "GET",
        path: "/video.mp4?signature=unchanged",
      });
      expect(request.headers).toEqual({
        host: "cdn.example", "accept-encoding": "identity",
        range: `bytes=${index * partSize}-${Math.min((index + 1) * partSize, file.length) - 1}`,
        ...(index ? { "if-match": etag } : {}),
      });
    }
  });

  it.each([{ status: 200 }, { status: 302 }, { encoding: "gzip" }, { sizeOffset: 1 }, { sizeOffset: -1 }, { complete: false }])(
    "rejects a non-range, redirected, encoded or incomplete response %j", async mismatch => {
      mockOrigin(mismatch);
      const store = vi.fn(consume);
      await expect(streamVideoRanges(url, file.length, undefined, store)).rejects.toThrow();
      expect(network.request).toHaveBeenCalledOnce();
      expect(store).not.toHaveBeenCalled();
    },
  );

  it("never bypasses a configured artifact proxy", async () => {
    mockOrigin();
    vi.stubEnv("ARTIFACT_HTTP_PROXY", "http://127.0.0.1:8888");
    await expect(streamVideoRanges(url, file.length, undefined, consume)).rejects.toThrow();
    expect(network.lookup).not.toHaveBeenCalled();
    expect(network.request).not.toHaveBeenCalled();
  });

  it.each([
    "http://cdn.example/file", "https://name:secret@cdn.example/file", "https://cdn.example:8443/file",
    "https://localhost/file", "https://127.0.0.1/file", "https://[::1]/file", "https://10.0.0.2/file",
    "https://private.example/file",
  ])("blocks %s before sending a range request", async url => {
    if (!url.includes("private.example")) mockOrigin();
    await expect(streamVideoRanges(url, file.length, undefined, consume)).rejects.toThrow();
    expect(network.request).not.toHaveBeenCalled();
  });
});
