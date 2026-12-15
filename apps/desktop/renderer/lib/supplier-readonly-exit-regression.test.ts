import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
vi.mock("./catalog-pipeline-readers", () => ({ catalogPipelineReaders: vi.fn() }));
import { catalogPipelineReaders } from "./catalog-pipeline-readers";
import { catalogSourcePlan } from "./catalog-source-plan";
import { collectGenericKeyInventory } from "./provider-inventory-collector";
import { createSupplierReadOnlyReaders } from "./supplier-readonly-check-readers";

const supplier = { id: "account", siteUrl: "https://fixture.invalid", apiUrl: "https://fixture.invalid/v1", kind: "newapi" } as SupplierRecord;
const connection: ProviderConnectionRecord = { id: "key", name: "key", provider: "openai", encryptedSecret: "fixture",
  config: { supplierId: supplier.id, baseUrl: supplier.apiUrl }, createdAt: "before", updatedAt: "before" };
const url = "https://fixture.invalid/v1/models";

async function readersFor(transport: typeof fetch) {
  vi.mocked(catalogPipelineReaders).mockResolvedValue({ apiKey: "fixture", fetchFor: () => transport });
  const readers = await createSupplierReadOnlyReaders()(connection, supplier);
  const spec = catalogSourcePlan(connection, supplier).find(source => source.entryId === "supplier:pricing:anonymous")!;
  return readers.fetchFor(spec)!;
}

async function promptly<T>(pending: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([pending, new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Read-only check remained pending")), 500);
  })]); }
  finally { clearTimeout(timer); }
}

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("read-only supplier checks release their pending request", () => {
  it.each([404, 503])("finishes an HTTP %i check while the cached response remains reusable", async status => {
    const transport = vi.fn<typeof fetch>(async () => new Response("upstream failure", { status }));
    const read = await readersFor(transport);
    const result = await promptly(collectGenericKeyInventory({ baseUrl: supplier.apiUrl, apiKey: "fixture" }, { fetch: read }));
    expect(result).toMatchObject({ status: "failed", complete: false, failure: { httpStatus: status } });
    const repeated = await read(url);
    expect(await repeated.text()).toBe("upstream failure");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("does not await failed-body cancellation from another caller's unread Response tee", async () => {
    const original = new Response("upstream failure", { status: 503 });
    try {
      const result = await promptly(collectGenericKeyInventory({ baseUrl: supplier.apiUrl, apiKey: "fixture" }, {
        fetch: async () => original.clone(),
      }));
      expect(result).toMatchObject({ status: "failed", failure: { code: "directory_unavailable", httpStatus: 503 } });
      expect(original.bodyUsed).toBe(false);
    } finally { await original.text(); }
  });

  it("cancels one finished response without waiting for or altering another reader", async () => {
    const read = await readersFor(async () => Response.json({ data: [{ id: "model" }] }));
    const [first, second] = await Promise.all([read(url), read(url)]);
    await promptly(first.body!.cancel());
    expect(await second.json()).toEqual({ data: [{ id: "model" }] });
  });

  it("preserves exact bytes, HTTP headers, charset and response identity for each reader", async () => {
    const bytes = new Uint8Array([0xff, 0x00, 0xc3, 0x28]);
    const source = new Response(bytes, { status: 503, statusText: "Fixture failure",
      headers: { "content-type": "text/plain; charset=iso-8859-1", "x-model-scan-status": "failed" } });
    Object.defineProperties(source, { url: { value: "https://fixture.invalid/final" }, redirected: { value: true }, type: { value: "basic" } });
    const read = await readersFor(async () => source);
    const first = await read(url), second = await read(url);
    expect(first).toMatchObject({ status: 503, statusText: "Fixture failure", url: source.url, redirected: true, type: "basic" });
    expect([...first.headers]).toEqual([...source.headers]);
    const firstBytes = new Uint8Array(await first.arrayBuffer());
    expect(firstBytes).toEqual(bytes);
    firstBytes.fill(1);
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(bytes);
  });

  it("preserves an empty 204 response without introducing a body", async () => {
    const read = await readersFor(async () => new Response(null, { status: 204 }));
    const first = await read(url), second = await read(url);
    expect(first.status).toBe(204);
    expect(first.body).toBeNull();
    expect(second.body).toBeNull();
    expect(await second.text()).toBe("");
  });

  it("honors the signal carried by a Request when no init signal is supplied", async () => {
    const controller = new AbortController();
    const transport = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const read = await readersFor(transport);
    const pending = read(new Request(url, { signal: controller.signal }));
    controller.abort(new Error("request cancelled"));
    await expect(promptly(pending)).rejects.toThrow("request cancelled");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("bounds oversized bodies without awaiting blocked cancellation (length header: %s)", async lengthHeader => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { if (!lengthHeader) controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1)); }, cancel,
    });
    const read = await readersFor(async () => new Response(stream, {
      headers: lengthHeader ? { "content-length": String(8 * 1024 * 1024 + 1) } : {},
    }));
    await expect(promptly(read(url))).rejects.toMatchObject({ code: "incomplete_directory" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("aborts a body that never completes even when its cancellation never settles", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const controller = new AbortController();
    const read = await readersFor(async () => new Response(new ReadableStream<Uint8Array>({ cancel })));
    const pending = read(url, { signal: controller.signal });
    await Promise.resolve();
    controller.abort(new Error("fixture cancelled"));
    await expect(promptly(pending)).rejects.toThrow("fixture cancelled");
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("settles a cancelled request before an ignoring transport returns, then discards its late body", async () => {
    let finish!: (response: Response) => void;
    const cancel = vi.fn();
    const read = await readersFor(() => new Promise<Response>(resolve => { finish = resolve; }));
    const controller = new AbortController();
    const pending = read(url, { signal: controller.signal });
    controller.abort(new Error("fixture cancelled"));
    await expect(promptly(pending)).rejects.toThrow("fixture cancelled");
    finish(new Response(new ReadableStream<Uint8Array>({ cancel })));
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
  });

  it.each(["headers", "body"])("limits the entire read when %s never arrive", async stage => {
    vi.useFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const read = await readersFor(stage === "headers" ? () => new Promise<Response>(() => {})
      : async () => new Response(new ReadableStream<Uint8Array>({ cancel })));
    const pending = expect(read(url)).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    if (stage === "body") expect(cancel).toHaveBeenCalledTimes(1);
  });
});
