import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { catalogPipelineReaders } from "./catalog-pipeline-readers";
import type { SupplierReadOnlyCheckDependencies } from "./supplier-readonly-check";
import { ModelInventoryReadError } from "./model-inventory-failure";

interface ReadResponseSnapshot {
  body: Uint8Array<ArrayBuffer> | null;
  status: number;
  statusText: string;
  headers: [string, string][];
  url: string;
  redirected: boolean;
  type: ResponseType;
}

/** Cache finished bytes, never a live Response tee whose unused branch can
 * prevent another reader's cancellation from settling. The largest existing
 * catalog/document reader accepts 8 MiB; individual consumers keep their limits.
 */
async function readResponseSnapshot(transport: typeof fetch, input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<ReadResponseSnapshot> {
  const maximumBytes = 8 * 1024 * 1024;
  const deadline = new AbortController();
  const requestedSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const signal = requestedSignal ? AbortSignal.any([requestedSignal, deadline.signal]) : deadline.signal;
  signal.throwIfAborted();
  const timer = setTimeout(() => deadline.abort(new ModelInventoryReadError("timeout")), 60_000);
  let response: Response | undefined, reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const cancel = () => { void (reader ? reader.cancel(signal.reason) : response?.body?.cancel(signal.reason))?.catch(() => undefined); };
  let onAbort = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => { cancel(); reject(signal.reason); };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  const transfer = async (): Promise<ReadResponseSnapshot> => {
    response = await transport(input, { ...init, cache: "no-store", signal });
    // Custom transports may deliver headers after their caller has cancelled.
    if (signal.aborted) { cancel(); signal.throwIfAborted(); }
    const length = response.headers.get("content-length");
    if (length !== null && (!/^\d+$/u.test(length) || Number(length) > maximumBytes)) {
      cancel(); throw new ModelInventoryReadError("incomplete_directory", response.status);
    }
    const snapshot = { status: response.status, statusText: response.statusText, headers: [...response.headers.entries()],
      url: response.url, redirected: response.redirected, type: response.type };
    if (!response.body) return { ...snapshot, body: null };
    reader = response.body.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const chunk = await reader.read();
        signal.throwIfAborted();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > maximumBytes) throw new ModelInventoryReadError("incomplete_directory", response.status);
        chunks.push(chunk.value);
      }
      const body = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      return { ...snapshot, body };
    } catch (error) { cancel(); throw error; }
    finally { reader.releaseLock(); }
  };
  try { return await Promise.race([transfer(), aborted]); }
  catch (error) { cancel(); throw error; }
  finally { clearTimeout(timer); signal.removeEventListener("abort", onAbort); }
}

function responseFromSnapshot(snapshot: ReadResponseSnapshot): Response {
  const response = new Response(snapshot.body, { status: snapshot.status, statusText: snapshot.statusText, headers: snapshot.headers });
  // Response's constructor has no URL/redirect metadata arguments.
  Object.defineProperties(response, { url: { value: snapshot.url }, redirected: { value: snapshot.redirected }, type: { value: snapshot.type } });
  return response;
}

/** Deduplicate only within one explicit request. No process/model cache is
 * changed, and source keys include account/credential identities. */
export function createSupplierReadOnlyReaders(): SupplierReadOnlyCheckDependencies["readers"] {
  const responses = new Map<string, Promise<ReadResponseSnapshot>>();
  return async (connection: ProviderConnectionRecord, supplier: SupplierRecord) => {
    const readers = await catalogPipelineReaders(connection, supplier);
    return { apiKey: readers.apiKey, fetchFor: spec => {
      const transport = readers.fetchFor(spec);
      if (!transport) return undefined;
      const authenticated = readers.wrapTransport?.(spec, transport) ?? transport;
      return async (input, init) => {
        const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
        if (method !== "GET") throw new Error("Read-only catalog source requires GET");
        const key = JSON.stringify([spec.sourceKey, input instanceof Request ? input.url : String(input)]);
        let pending = responses.get(key);
        if (!pending) { pending = readResponseSnapshot(authenticated, input, init); responses.set(key, pending); }
        const snapshot = await pending;
        (init?.signal ?? (input instanceof Request ? input.signal : undefined))?.throwIfAborted();
        return responseFromSnapshot(snapshot);
      };
    } };
  };
}
