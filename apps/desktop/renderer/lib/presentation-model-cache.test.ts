import { describe, expect, it, vi } from "vitest";
import { createPresentationModelCache } from "./presentation-model-cache";

describe("presentation snapshot cache", () => {
  it("shares descriptors across panel renders for the same immutable record", () => {
    const derive = vi.fn((record: { models: string[] }) => record.models.map(id => ({ id })));
    const resolve = createPresentationModelCache(derive);
    const record = { models: ["image-a"] };
    const initial = resolve(record);
    expect(resolve(record)).toBe(initial);
    expect(derive).toHaveBeenCalledTimes(1);
    const refreshed = { models: ["image-a", "image-b"] };
    expect(resolve(refreshed)).toEqual([{ id: "image-a" }, { id: "image-b" }]);
    expect(derive).toHaveBeenCalledTimes(2);
  });

  it("a new verification scope recomputes even for an unchanged connection record", () => {
    let revision = 1;
    const record = { id: "connection" };
    const first = createPresentationModelCache(() => ({ revision }));
    expect(first(record).revision).toBe(1);
    revision = 2;
    const next = createPresentationModelCache(() => ({ revision }));
    expect(next(record).revision).toBe(2);
    expect(next(record)).toBe(next(record));
    expect(first(record).revision).toBe(1);
  });

  it("caches empty results and retries projections that throw", () => {
    const record = {};
    const empty = vi.fn(() => undefined);
    const resolveEmpty = createPresentationModelCache(empty);
    expect(resolveEmpty(record)).toBeUndefined();
    expect(resolveEmpty(record)).toBeUndefined();
    expect(empty).toHaveBeenCalledTimes(1);
    const derive = vi.fn<(_: object) => string>().mockImplementationOnce(() => { throw new Error("retry"); }).mockReturnValue("ready");
    const resolve = createPresentationModelCache(derive);
    expect(() => resolve(record)).toThrow("retry");
    expect(resolve(record)).toBe("ready");
    expect(resolve(record)).toBe("ready");
    expect(derive).toHaveBeenCalledTimes(2);
  });

  it("updates only the explicitly observed ledger scope and retains it while other scopes are active", () => {
    let revision = 1;
    const derive = vi.fn((record: { supplier: string }) => ({ supplier: record.supplier, revision }));
    const resolve = createPresentationModelCache(derive);
    const a = { supplier: "a" }, b = { supplier: "b" };
    const initialA = resolve(a, "a:1"), initialB = resolve(b, "b:1");
    revision = 2;
    const updatedA = resolve(a, "a:2");
    expect(updatedA).toEqual({ supplier: "a", revision: 2 });
    expect(updatedA).not.toBe(initialA);
    expect(resolve(b)).toBe(initialB);
    expect(resolve(b, "b:1")).toBe(initialB);
    expect(resolve(a)).toBe(updatedA);
    expect(resolve(a, "a:2")).toBe(updatedA);
    expect(derive).toHaveBeenCalledTimes(3);
  });

  it("never shares projected facts with a replacement credential or another connection object", () => {
    const derive = vi.fn((record: { id: string; credentialEpoch: string }) => ({ ...record }));
    const resolve = createPresentationModelCache(derive);
    const previous = { id: "same", credentialEpoch: "key-1" };
    const first = resolve(previous, "supplier:1");
    const replacement = resolve({ id: "same", credentialEpoch: "key-2" }, "supplier:1");
    const another = resolve({ id: "other", credentialEpoch: "key-1" }, "supplier:1");
    expect(replacement).toEqual({ id: "same", credentialEpoch: "key-2" });
    expect(replacement).not.toBe(first);
    expect(another).not.toBe(first);
    expect(derive).toHaveBeenCalledTimes(3);
  });
});
