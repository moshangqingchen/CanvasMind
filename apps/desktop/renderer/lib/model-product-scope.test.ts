import { describe, expect, it } from "vitest";
import { catalogModelInScope, catalogModelVisible, hasModelMediaSignal, classifyModelProductScope, connectionModelScopeIdentity, preserveExcludedModelRows, retainScopeReviewRows, type ModelProductScopeFacts } from "./model-product-scope";

const textRow = (id: string) => ({ id, outputKinds: ["text"], metadata: { outputKindsSource: "declared", priceLabel: "原价", priceCheckedAt: "原时间" } });
const mediaRow = (id: string) => ({ id, outputKinds: ["image"], metadata: { outputKindsSource: "declared" } });

describe("catalog scope projections", () => {
  it("accepts incomplete connections without inventing a shared identity", () => {
    expect(connectionModelScopeIdentity({ id: "broken", provider: "http" }, "opaque")).toEqual({ modelId: "opaque", connectionId: "broken" });
    expect(connectionModelScopeIdentity({ id: "c", config: { supplierId: "s", supplierSourceId: "source",
      accountKeyGroupId: 12, modelGroup: "renamed label", baseUrl: "https://user:secret@example.invalid/v1/?key=hidden#fragment" } }, "opaque"))
      .toEqual({ modelId: "opaque", connectionId: "c", supplierId: "s", sourceId: "source", sourceUrl: "https://example.invalid/v1", groupId: "12" });
    expect(connectionModelScopeIdentity({ config: { accountKeyGroupId: "saved" } }, "opaque", "explicit").groupId).toBe("explicit");
  });
  it("retains uncertain records but keeps each consumer's existing audio visibility", () => {
    const audio = { id: "speech", outputKinds: ["audio"], metadata: { outputKindsSource: "declared" } };
    expect(catalogModelInScope(audio, undefined, { audioVisible: false })).toBe(false);
    expect(catalogModelInScope(audio, undefined, { audioVisible: true })).toBe(true);
    for (const model of [{ id: "unknown" }, { ...textRow("conflict"), operations: ["image.generate"] }]) {
      expect(catalogModelInScope(model, undefined, { audioVisible: false })).toBe(true);
    }
    expect(catalogModelInScope(textRow("text"), undefined, { audioVisible: true })).toBe(false);
  });
  it("hides signal-free unknown/conflict without changing retention, raw membership or record bytes", () => {
    const model = { id: "opaque", operations: [], metadata: { priceLabel: "原价", preserved: { z: 1, a: 2 } } };
    const raw = [model], members = [model.id], before = JSON.stringify({ raw, members });
    for (const identity of [{ modelId: model.id }, { modelId: "another-identity" }]) {
      expect(classifyModelProductScope(model, identity)).toMatchObject({ retained: true, needsReview: true });
      expect(hasModelMediaSignal(model, identity)).toBe(false);
      expect(catalogModelInScope(model, identity, { audioVisible: false })).toBe(true);
      expect(catalogModelVisible(model, identity, { audioVisible: false })).toBe(false);
    }
    expect(JSON.stringify({ raw, members })).toBe(before);
  });
  it.each<{ source: string; model: ModelProductScopeFacts; kind: "unknown" | "media" }>([
    { source: "legacy top-level category", model: { id: "opaque-category", capability: "image" }, kind: "unknown" },
    { source: "model name", model: { id: "gpt-image-2" }, kind: "unknown" },
    { source: "inferred operation", model: { id: "opaque-operation", operations: ["image.generate"], metadata: { operationsSource: "inferred" } }, kind: "unknown" },
    { source: "inferred output", model: { id: "opaque-output", outputKinds: ["video"], metadata: { outputKindsSource: "inferred" } }, kind: "unknown" },
    { source: "endpoint", model: { id: "opaque-endpoint", metadata: { endpointTypes: ["openai-image"] } }, kind: "media" },
    { source: "classifier raw output", model: { id: "opaque-raw", output_modalities: ["image", "future-output"] }, kind: "media" },
  ])("displays the $source signal without rewriting its evidence or granting execution", ({ model, kind }) => {
    const denied = { ...model, metadata: { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "原接口拒绝事实" } };
    const before = JSON.stringify(denied);
    expect(classifyModelProductScope(denied).kind).toBe(kind);
    expect(hasModelMediaSignal(denied)).toBe(true);
    expect(catalogModelVisible(denied, undefined, { audioVisible: false })).toBe(true);
    expect(JSON.stringify(denied)).toBe(before);
    expect(denied.operations).toEqual(model.operations);
    expect(denied.metadata.canvasRunnable).toBe(false);
  });
  it("keeps explicit text out despite a weak media name, preserves media conflicts, and respects audio policy", () => {
    const text = textRow("gpt-image-2"), conflict = { ...textRow("conflict"), operations: ["image.generate"] };
    expect(catalogModelVisible(text, undefined, { audioVisible: true })).toBe(false);
    expect(classifyModelProductScope(conflict).kind).toBe("conflict");
    expect(catalogModelVisible(conflict, undefined, { audioVisible: false })).toBe(true);
    const audio = { id: "speech", outputKinds: ["audio"], metadata: { outputKindsSource: "declared" } };
    expect(catalogModelVisible(audio, undefined, { audioVisible: false })).toBe(false);
    expect(catalogModelVisible(audio, undefined, { audioVisible: true })).toBe(true);
  });
  it("does not hide strong podcast media or conflicts in consumers that hide audio", () => {
    const id = "mu1-muse-podcast", identity = { modelId: id, sourceUrl: "https://ai.cangyuansuanli.cn/v1" };
    const old = { id, metadata: { endpointTypes: ["/v1/videos"] } };
    expect(catalogModelInScope(old, identity, { audioVisible: false })).toBe(false);
    for (const model of [{ ...old, output_modalities: ["audio", "image"] }, { ...old, output_modalities: ["audio", "video"] },
      { ...old, output_modalities: ["text"], operations: ["image.generate"], metadata: { ...old.metadata, operationsSource: "declared" } }]) {
      expect(catalogModelInScope(model, identity, { audioVisible: false })).toBe(true);
    }
  });
  it("preserves old excluded row objects and prices without resurrecting removed media", () => {
    const oldText = Object.freeze(textRow("old-text")), removed = mediaRow("permission-lost"), updated = mediaRow("current"), fresh = mediaRow("new");
    const previous = [oldText, removed, mediaRow("current")], current = [updated, fresh];
    const before = JSON.stringify({ previous, current });
    const archive = preserveExcludedModelRows(previous, current);
    expect(archive).toEqual([oldText, updated, fresh]);
    expect(archive[0]).toBe(oldText);
    expect(JSON.stringify({ previous, current })).toBe(before);
    expect(archive.some(row => row.id === removed.id)).toBe(false);
  });
  it("never reorders current media while inserting old text in stable relative order", () => {
    const a = mediaRow("a"), b = mediaRow("b"), c = mediaRow("c"), t1 = textRow("t1"), t2 = textRow("t2");
    expect(preserveExcludedModelRows([a, b], [a, c, b])).toEqual([a, c, b]);
    const archive = preserveExcludedModelRows([a, t1, b, t2], [b, c, a]);
    expect(archive.filter(row => row.outputKinds.includes("image"))).toEqual([b, c, a]);
    expect(archive.filter(row => row.outputKinds.includes("text"))).toEqual([t1, t2]);
    expect(archive.find(row => row.id === "t1")).toBe(t1);
  });
  it("keeps an old same-ID text row as history while the independent current receipt remains media", () => {
    const old = textRow("changed"), now = mediaRow("changed"), rawCurrent = [now];
    const archive = preserveExcludedModelRows<typeof old | typeof now>([old], rawCurrent);
    expect(archive).toEqual([old]);
    expect(archive[0]).toBe(old);
    expect(rawCurrent).toEqual([now]);
    expect(classifyModelProductScope(rawCurrent[0]!).kind).toBe("media");
    expect(classifyModelProductScope(archive[0]!).kind).toBe("text-only");
  });
  it("restores only missing review rows after binding and never overwrites a bound contract", () => {
    const unknown = Object.freeze({ id: "unknown", operations: [], metadata: { priceLabel: "原价" } });
    const conflict = { ...textRow("conflict"), operations: ["image.generate"] };
    const raw = [unknown, conflict, textRow("text"), { id: "audio", outputKinds: ["audio"] }, { id: "bound" }];
    const bound = [mediaRow("bound")], before = JSON.stringify({ raw, bound });
    const result = retainScopeReviewRows<ModelProductScopeFacts>(raw, bound);
    expect(result.map(model => model.id)).toEqual(["bound", "unknown", "conflict"]);
    expect(result[0]).toBe(bound[0]);
    expect(result[1]).toMatchObject({ ...unknown, metadata: { ...unknown.metadata, canvasRunnable: false } });
    expect(result[2]).toMatchObject({ ...conflict, metadata: { ...conflict.metadata, canvasRunnable: false } });
    expect(result[1]?.operations).toEqual([]);
    expect(result[1]?.metadata?.canvasUnavailableReason).toContain("调用协议");
    expect(result.filter(model => catalogModelVisible(model, undefined, { audioVisible: false })).map(model => model.id))
      .toEqual(["bound", "conflict"]);
    expect(result.map(model => model.id)).toContain("unknown"); // Hidden only at the final display edge.
    expect(JSON.stringify({ raw, bound })).toBe(before);
    const denied = { id: "denied", metadata: { canvasRunnable: false, canvasUnavailableReason: "保留原来的拒绝事实" } };
    expect(retainScopeReviewRows([denied], [])[0]?.metadata).toEqual(denied.metadata);
  });
});
