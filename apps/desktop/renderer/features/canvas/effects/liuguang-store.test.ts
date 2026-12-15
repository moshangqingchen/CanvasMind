import { describe, expect, it } from "vitest";
import { createLiuguangStore } from "./liuguang-store";

describe("liuguang real state transitions", () => {
  it("does not celebrate hydrated results or repeated ACKs", () => {
    const store = createLiuguangStore();
    store.node({ id: "result", status: "succeeded", resultKey: "asset-1", element: null });
    store.node({ id: "result", status: "succeeded", resultKey: "asset-1", element: null });
    expect(store.takeEvents()).toEqual([]);
  });
  it("reveals an archive arriving after success once, without a second edge sprint", () => {
    const store = createLiuguangStore();
    store.node({ id: "result", status: "running", element: null });
    store.node({ id: "result", status: "succeeded", element: null });
    expect(store.takeEvents().map(event => event.kind)).toEqual(["success"]);
    store.node({ id: "result", status: "succeeded", resultKey: "asset-1", element: null });
    store.node({ id: "result", status: "succeeded", resultKey: "asset-1", element: null });
    expect(store.takeEvents().map(event => event.kind)).toEqual(["reveal"]);
  });
  it("does not replay after culling/remount or replace an initial result with a new asset", () => {
    const store = createLiuguangStore();
    store.node({ id: "result", status: "running", element: null }); store.removeNode("result");
    store.node({ id: "result", status: "succeeded", resultKey: "asset-1", element: null });
    store.node({ id: "result", status: "succeeded", resultKey: "asset-2", element: null });
    expect(store.takeEvents()).toEqual([]);
  });
  it("keeps a bounded transient queue without graph mutations", () => {
    const store = createLiuguangStore();
    for (let i = 0; i < 100; i++) store.connect(`edge-${i}`);
    expect(store.takeEvents()).toHaveLength(64); expect(store.takeEvents()).toEqual([]);
    expect(store.edges.size).toBe(0);
  });
});
