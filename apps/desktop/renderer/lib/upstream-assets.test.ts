import { expect, it } from "vitest";
import { createUpstreamAssetIndexCache } from "./upstream-assets";

it("reuses graph relations across status, model, text and layout changes and invalidates real references", () => {
  const resolve = createUpstreamAssetIndexCache();
  const nodes = [{ id: "a", data: { assetId: "image" } }, { id: "b", data: { parts: [{ type: "text", text: "old" }] } }];
  const edges = [{ source: "a", target: "b" }];
  const before = resolve(nodes, edges);
  expect(before.get("b")).toEqual(["image"]);
  expect(resolve(nodes.map(node => ({ ...node, position: { x: 10, y: 20 }, data: { ...node.data, status: "running", model: "new" } })), [...edges])).toBe(before);
  expect(resolve([{ ...nodes[0]!, data: { assetId: "new" } }, nodes[1]!], edges).get("b")).toEqual(["new"]);
  expect(resolve(nodes, []).get("b")).toEqual([]);
});

it("deduplicates shared ancestry and terminates on cycles without recursive stack growth", () => {
  const nodes = Array.from({ length: 3000 }, (_, index) => ({ id: String(index), data: index === 0 ? { assetId: "source" } : {} }));
  const edges = nodes.slice(1).map((node, index) => ({ source: String(index), target: node.id }));
  edges.push({ source: "2999", target: "1" });
  const index = createUpstreamAssetIndexCache()(nodes, edges);
  expect(index.get("2999")).toEqual(["source"]);
  expect(index.get("2999")).toBe(index.get("2999"));
});
