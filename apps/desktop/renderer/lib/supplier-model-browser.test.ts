import { describe, expect, it } from "vitest";
import { descriptorKinds, manualCatalogViews, matchesModelText, retainedKeyModels, supplierGroupMatchesQuery, supplierGroupRows, supplierModelDisplayKinds } from "./supplier-model-browser";
import type { ProviderConnectionView } from "./client-api";

describe("supplier model search", () => {
  const group = { id: "vip", label: "创作组", models: [] };
  const connection = (modelGroup: string, config: Record<string, unknown>): ProviderConnectionView => ({
    id: modelGroup, name: modelGroup, provider: "openai", apiKey: "", apiKeySet: true, config: { modelGroup, ...config },
  });
  it("finds Key-only names and IDs, manual and removed models without leaking other groups", () => {
    const connections = [connection("vip", { modelCatalogModels: [{ id: "gpt-image-2", name: "新版绘图" }], manualModels: [{ id: "custom-4k", capability: "image" }], modelRemovedModels: [{ id: "old-image", outputKinds: ["image"] }] }), connection("other", { scannedModelIds: ["private-other"] })];
    for (const query of ["GPT-image", "新版", "custom-4k", "old-image", "创作组"]) expect(supplierGroupMatchesQuery(group, connections, query)).toBe(true);
    expect(supplierGroupMatchesQuery(group, connections, "private-other")).toBe(false);
    expect(supplierGroupMatchesQuery(group, connections, "missing")).toBe(false);
  });
  it("matches legacy ID snapshots and account-bound group aliases", () => {
    expect(supplierGroupMatchesQuery(group, [connection("legacy", { accountKeyGroup: "vip", scannedModelIds: ["gpt-image-2"] })], "gpt-image")).toBe(true);
    expect(supplierGroupMatchesQuery(group, [connection("legacy", { accountKeyGroup: "vip", scannedModelIds: ["opaque-id"] })], "opaque")).toBe(false);
  });
  it("keeps the last complete inventory searchable after an empty result without counting active IDs twice", () => {
    const previous = [{ id: "gpt-image-2", name: "旧型号" }, { id: "current", name: "当前型号" }];
    expect(supplierGroupMatchesQuery(group, [connection("vip", { modelScanPendingBaseline: previous })], "旧型号")).toBe(true);
    expect(retainedKeyModels([], previous).map(model => model.id)).toEqual(["gpt-image-2", "current"]);
    expect(retainedKeyModels([{ id: "current", name: "当前型号", operations: [] }], previous)
      .map(model => model.id)).toEqual(["gpt-image-2"]);
  });
  it("keeps a renamed group's Key and its search results separate from a reused name", () => {
    const saved = connection("vip", { accountKeyGroupId: "007", scannedModelIds: ["gpt-image-2"] });
    const renamed = { ...group, supplierGroupId: "007", id: "new" };
    const other = { ...group, supplierGroupId: "008" };
    const rows = supplierGroupRows([renamed, other, { ...group, status: "missing", supplierGroupId: "007" }], [saved]);
    expect(rows.map(row => row.connections)).toEqual([[saved], [], []]);
    expect(new Set(rows.map(item => item.rowId)).size).toBe(3);
    expect(rows[0]!.rowId).toBe(supplierGroupRows([{ ...group, supplierGroupId: "007" }], [saved])[0]!.rowId);
    expect(supplierGroupMatchesQuery(renamed, [saved], "gpt-image-2")).toBe(true);
    expect(supplierGroupMatchesQuery(other, [saved], "gpt-image-2")).toBe(false);
    expect(supplierGroupRows([other], [saved])).toMatchObject([
      { supplierGroupId: "008", connections: [] },
      { supplierGroupId: "007", connections: [saved], models: [], savedOnly: true },
    ]);
  });
  it("does not reintroduce text or signal-free unknown through bare IDs, while finding chat media and weak media signals", () => {
    const text = { id: "old-text-secret-name", outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const mixed = { id: "chat-media", outputKinds: ["text", "image"], metadata: { outputKindsSource: "declared", protocol: "chat-completions" } };
    const source = connection("vip", { modelCatalogModels: [text, mixed, { id: "unknown-kept" },
      { id: "opaque-media", operations: ["image.generate"], metadata: { operationsSource: "inferred" } }],
      scannedModelIds: [text.id, mixed.id, "unknown-kept", "legacy-bare-id", "opaque-media", "gpt-image-2"] });
    const before = JSON.stringify(source);
    expect(supplierGroupMatchesQuery(group, [source], "old-text-secret")).toBe(false);
    for (const query of ["unknown-kept", "legacy-bare-id"]) expect(supplierGroupMatchesQuery(group, [source], query)).toBe(false);
    for (const query of ["chat-media", "opaque-media", "gpt-image-2"]) expect(supplierGroupMatchesQuery(group, [source], query)).toBe(true);
    expect(JSON.stringify(source)).toBe(before);
  });
  it("hides signal-free manual rows without changing the raw saved list, prices or existing audio policy", () => {
    const saved = [{ id: "text-only", outputKinds: ["text"], metadata: { outputKindsSource: "declared" }, priceLabel: "old price", legacy: { untouched: true } },
      { id: "no-output-proof", protocol: "chat-completions" },
      { id: "opaque-category", capability: "image", priceLabel: "¥0.12/张", legacy: { untouched: true } },
      { id: "draw", capability: "image", outputKinds: ["image"] },
      { id: "audio", outputKinds: ["audio"], metadata: { outputKindsSource: "declared" } }];
    const source = connection("vip", { manualModels: saved });
    const before = JSON.stringify(source.config.manualModels);
    expect(manualCatalogViews(source).map(model => model.id)).toEqual(["opaque-category", "draw"]);
    expect(manualCatalogViews(source)[0]).toMatchObject({ priceLabel: "¥0.12/张", legacy: { untouched: true } });
    expect(JSON.stringify(source.config.manualModels)).toBe(before);
  });
  it("searches all query terms and preserves multi-capability descriptors", () => {
    expect(matchesModelText({ id: "image-v2", name: "模型创作" }, "IMAGE 创作")).toBe(true);
    expect(matchesModelText({ id: "image-v2" }, "image missing")).toBe(false);
    expect(descriptorKinds({ operations: ["image.generate", "image.edit", "video.generate"] })).toEqual(["image", "video"]);
    expect(descriptorKinds({ operations: [], metadata: { tk1688Catalog: true, protocol: "chat-completions" } })).toEqual([]);
    expect(descriptorKinds({ operations: [], metadata: { protocol: "chat-completions" } })).toEqual([]);
  });
  it("keeps image/video outputs over chat transport without inventing a text type", () => {
    expect(descriptorKinds({ operations: ["image.generate", "video.generate"], outputKinds: ["text", "image", "video"],
      metadata: { outputKindsSource: "declared", protocol: "chat-completions" } })).toEqual(["image", "video"]);
  });
  it("omits a reviewable historical chat label without changing the saved kind or removing media/audio labels", () => {
    const row = { capability: "chat" as const, scopeReview: true };
    expect(supplierModelDisplayKinds(row)).toEqual([]);
    expect(row.capability).toBe("chat");
    expect(supplierModelDisplayKinds({ ...row, kinds: ["chat", "image", "video", "music"] })).toEqual(["image", "video", "music"]);
    expect(supplierModelDisplayKinds({ capability: "chat", scopeReview: false })).toEqual(["chat"]);
  });
});
