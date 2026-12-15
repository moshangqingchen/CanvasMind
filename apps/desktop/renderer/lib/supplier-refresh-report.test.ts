import { describe, expect, it } from "vitest";
import type { ProviderConnectionView } from "./client-api";
import type { SupplierRecord } from "./client-suppliers";
import type { ModelDescriptor } from "@super-canvas/providers";
import { buildSupplierRefreshResult, safeRefreshMessage, supplierRefreshStatus } from "./supplier-refresh-report";

const group = (id: string, label = id) => ({ id, label, source: "catalog" as const, models: [] });
const supplier = (patch: Partial<SupplierRecord> = {}): SupplierRecord => ({
  id: "supplier", name: "测试供应商", supplierKey: "custom", siteUrl: "https://example.invalid", apiUrl: "https://example.invalid/v1", kind: "newapi",
  catalog: { groups: [group("vip")] }, scanStatus: "live", scannedAt: "before", scanComplete: true,
  createdAt: "before", updatedAt: "before", ...patch,
});
const model = (id: string, price = 1, path = "/v1/images/generations"): ModelDescriptor => ({
  id, name: id, operations: ["image.generate"], metadata: { protocol: "openai-images", autoInterfacePath: path },
  pricing: { kind: "per-image", currency: "CNY", unitAmount: price, confidence: "exact", checkedAt: "before" },
});
const connection = (items: ModelDescriptor[], patch: Record<string, unknown> = {}): ProviderConnectionView => ({
  id: "connection", name: "创作组", provider: "openai", apiKey: "", apiKeySet: true,
  config: { supplierId: "supplier", modelGroup: "vip", modelCatalogModels: items as never, modelScanStatus: "live", modelScanCheckedAt: "before", modelScanComplete: true, ...patch } as ProviderConnectionView["config"],
});
describe("supplier refresh evidence", () => {
  it("separates marketplace membership by official group from each Key's access", () => {
    const card = (id: string) => ({ id, capability: "image" as const });
    const catalogGroup = (id: string, supplierGroupId: string, ids: string[]) =>
      ({ ...group(id), supplierGroupId, models: ids.map(card) });
    const before = supplier({ catalog: { groups: [catalogGroup("old-name", "007", ["a", "b"]), catalogGroup("other", "008", ["b"])] } });
    const after = supplier({ scannedAt: "after", catalog: { groups: [
      catalogGroup("renamed", "007", ["a", "new", "new"]), catalogGroup("other", "008", ["b", "a"]),
      { ...catalogGroup("manual", "009", ["private"]), source: "manual" },
      catalogGroup("langframe-key:uuid:canvas", "010", ["key-view"]),
    ] } });
    const report = buildSupplierRefreshResult(before, after, [connection([model("a"), model("b")])],
      [connection([model("b")], { modelScanCheckedAt: "after" })]);
    expect(report.directoryModelChanges).toEqual([
      { id: "renamed", label: "renamed", supplierGroupId: "007", added: ["new"], missing: ["b"], firstDiscovered: [] },
      { id: "other", label: "other", supplierGroupId: "008", added: ["a"], missing: [], firstDiscovered: [] },
    ]);
    expect(report.connections![0]!.modelRemovedModels.map(item => item.id)).toEqual(["a"]);
    expect(supplierRefreshStatus(after, []).directoryModelChanges).toEqual([]);
  });
  it("requires comparable fresh, nonempty inventories for marketplace removals", () => {
    const oldGroup = { ...group("vip"), models: [{ id: "old", capability: "video" as const }] };
    const currentGroup = { ...group("vip"), models: [{ id: "new", capability: "video" as const }] };
    const before = supplier({ catalog: { groups: [oldGroup] } });
    const after = supplier({ scannedAt: "after", catalog: { groups: [currentGroup] } });
    for (const current of [
      { ...after, scanStatus: "failed" as const }, { ...after, scanStatus: "empty" as const },
      { ...after, scannedAt: before.scannedAt }, { ...after, apiUrl: "https://other.invalid" },
      { ...after, catalog: { groups: [group("vip")] } },
      { ...after, catalog: { groups: [{ ...currentGroup, details: { source: "key-groups" as const, stale: true } }] } },
    ]) expect(buildSupplierRefreshResult(before, current, [], []).directoryModelChanges).toEqual([]);
    const retained = { ...currentGroup, models: [...currentGroup.models, { id: "historical", capability: "video" as const, metadata: { supplierCatalogModelStale: true } }] };
    for (const current of [{ ...after, scanComplete: false }, { ...after, catalog: { groups: [retained] } }]) {
      expect(buildSupplierRefreshResult(before, current, [], []).directoryModelChanges)
        .toMatchObject([{ added: ["new"], missing: [], firstDiscovered: [] }]);
    }
    expect(buildSupplierRefreshResult({ ...before, scanComplete: false }, after, [], []).directoryModelChanges)
      .toMatchObject([{ added: [], missing: [], firstDiscovered: ["new"] }]);
  });
  it("reports same-ID current media price and interface changes while preserving archived text bytes", () => {
    const text: ModelDescriptor = { id: "changed", name: "Archived", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const current = { ...model(text.id), outputKinds: ["image" as const], metadata: { ...model(text.id).metadata, outputKindsSource: "declared" } };
    const old = connection([text], { scannedModelIds: [text.id], modelScopeCurrentModels: [current] });
    const next = connection([text], { scannedModelIds: [text.id], modelScanCheckedAt: "after", modelScopeCurrentModels: [{ ...current,
      metadata: { ...current.metadata, autoInterfacePath: "/v1/images/changed" }, pricing: { ...current.pricing!, unitAmount: 2 } }] });
    const snapshots = [JSON.stringify(old), JSON.stringify(next)];
    const result = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [old], [next]).connections![0]!;
    expect(result.modelCount).toBe(1);
    expect(result.modelAddedIds).toEqual([]); expect(result.modelRemovedModels).toEqual([]);
    expect(result.priceChanges.map(change => change.id)).toEqual([text.id]);
    expect(result.interfaceChanges.map(change => change.id)).toEqual([text.id]);
    expect([JSON.stringify(old), JSON.stringify(next)]).toEqual(snapshots);
  });
  it("scopes both sides before comparing IDs, prices and interfaces without rewriting text records", () => {
    const text: ModelDescriptor = { id: "vision-reader", name: "Vision reader", operations: [], inputKinds: ["image", "text"], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const old = connection([text, model("keep"), { id: "newly-classified", name: "Unknown", operations: [] }], { scannedModelIds: [text.id, "keep", "newly-classified"] });
    const next = connection([{ ...text, name: "Renamed text", pricing: { kind: "token", currency: "CNY", unitAmount: 99, checkedAt: "after", confidence: "exact" } }, model("keep", 2),
      { ...text, id: "newly-classified" }], { modelScanCheckedAt: "after", scannedModelIds: [text.id, "keep", "newly-classified"] });
    const snapshots = [JSON.stringify(old), JSON.stringify(next)];
    const result = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [old], [next]).connections![0]!;
    expect(result.modelCount).toBe(1);
    expect(result.modelAddedIds).toEqual([]); expect(result.modelRemovedModels).toEqual([]);
    expect(result.interfaceChanges).toEqual([]);
    expect(result.priceChanges.map(change => change.id)).toEqual(["keep"]);
    expect([JSON.stringify(old), JSON.stringify(next)]).toEqual(snapshots);
    const idOnly = connection([{ id: text.id, name: text.id, operations: [] }, model("keep")], { modelScanCheckedAt: "after" });
    const sparse = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([text, model("keep")])], [idOnly]).connections![0]!;
    expect(sparse.modelCount).toBe(1); // A bare ID has no media display signal.
    expect(sparse.modelAddedIds).toEqual([]); expect(sparse.modelRemovedModels).toEqual([]);
    expect(sparse.interfaceChanges).toEqual([]); expect(sparse.priceChanges).toEqual([]);
  });

  it("distinguishes a raw empty response from a successful text-only response filtered to zero", () => {
    const text: ModelDescriptor = { id: "text-only", name: "Text", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const filtered = connection([text], { modelScanCheckedAt: "after", scannedModelIds: [text.id] });
    const result = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [], [filtered]).connections![0]!;
    expect(result).toMatchObject({ status: "updated", modelCount: 0, modelAddedIds: [], modelRemovedModels: [] });
    expect(result.message).toContain("原始目录返回模型：1");
    expect(result.message).toContain("当前显示范围内模型：0");
    const empty = connection([], { modelScanCheckedAt: "after", scannedModelIds: [], modelScanStatus: "empty", modelScanAttemptStatus: "empty" });
    expect(buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [], [empty]).connections![0]!.message).toContain("供应商返回模型：0");
  });
  it("omits hidden unknown removals and repricing while preserving media-unknown differences and original records", () => {
    const hidden: ModelDescriptor = { id: "opaque-record", name: "Opaque", operations: [],
      pricing: { kind: "per-request", currency: "CNY", unitAmount: 1, checkedAt: "before", confidence: "exact" } };
    const mediaUnknown: ModelDescriptor = { ...hidden, id: "opaque-visual", outputKinds: ["video"],
      metadata: { outputKindsSource: "inferred", canvasRunnable: false } };
    const old = connection([hidden, { ...hidden, id: "hidden-omitted" }, mediaUnknown, { ...mediaUnknown, id: "visible-omitted" }]);
    const next = connection([{ ...hidden, pricing: { ...hidden.pricing!, unitAmount: 9 } },
      { ...mediaUnknown, pricing: { ...mediaUnknown.pricing!, unitAmount: 2 } }], { modelScanCheckedAt: "after",
      scannedModelIds: [hidden.id, mediaUnknown.id] });
    const snapshots = [JSON.stringify(old), JSON.stringify(next)];
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [old], [next]).connections![0]!;
    expect(report.modelCount).toBe(1);
    expect(report.modelAddedIds).toEqual([]);
    expect(report.modelRemovedModels.map(row => row.id)).toEqual(["visible-omitted"]);
    expect(report.priceChanges.map(row => row.id)).toEqual([mediaUnknown.id]);
    expect(report.interfaceChanges).toEqual([]);
    expect([JSON.stringify(old), JSON.stringify(next)]).toEqual(snapshots);
    const hiddenOnly = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [],
      [connection([hidden], { scannedModelIds: [hidden.id], modelScanCheckedAt: "after" })]).connections![0]!;
    expect(hiddenOnly).toMatchObject({ modelCount: 0, modelAddedIds: [], modelRemovedModels: [] });
    expect(hiddenOnly.modelFirstDiscoveredIds ?? []).toEqual([]);
    expect(hiddenOnly.message).toContain("原始目录返回模型：1；当前显示范围内模型：0");
    expect(hiddenOnly.message).not.toContain("文本");
  });
  it("does not compare a newly scanned manual Key with the pre-rotation Key baseline", () => {
    const before = { ...connection([model("old"), model("keep")]), credentialEpoch: "ciphertext-a" };
    const after = { ...connection([model("new"), model("keep", 2, "/changed")], { modelScanCheckedAt: "after" }), credentialEpoch: "ciphertext-b" };
    for (const previous of [before, { ...before, credentialEpoch: undefined }]) {
      const result = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [previous], [after]).connections![0]!;
      expect(result.modelAddedIds).toEqual([]);
      expect(result.modelRemovedModels).toEqual([]);
      expect(result.interfaceChanges).toEqual([]);
      expect(result.priceChanges).toEqual([]);
      expect(result.modelFirstDiscoveredIds).toEqual(["new", "keep"]);
    }
  });
  it("reports newly imported conditional token rates without claiming an unknown price or task total", () => {
    const old: ModelDescriptor = { id: "doubao-seedance-2-0-260128", name: "Seedance", operations: ["video.generate"], metadata: { priceLabel: "价格未公布" } };
    const current: ModelDescriptor = { ...old, pricing: { kind: "token", currency: "CNY", confidence: "exact", checkedAt: "after",
      sourceUrl: "https://token.secure-skill.com/api/v1/pricing/channels", tiers: [
        { id: "output_price", label: "720p · 不含参考视频", price: 29, conditionMode: "all", conditions: [
          { parameter: "token_kind", operator: "equals", value: "output" }, { parameter: "resolution", operator: "equals", value: "720p" }, { parameter: "has_reference_video", operator: "equals", value: "false" }] },
        { id: "reference_video_output_price", label: "720p · 含参考视频", price: 18.2, conditionMode: "all", conditions: [
          { parameter: "token_kind", operator: "equals", value: "output" }, { parameter: "resolution", operator: "equals", value: "720p" }, { parameter: "has_reference_video", operator: "equals", value: "true" }] },
      ] }, parameters: [{ key: "resolution", label: "分辨率", control: "select", default: "720p" }] };
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([old])], [connection([current], { modelScanCheckedAt: "after" })]);
    expect(report.connections![0]!.priceChanges[0]!.after).toBe("Token 类型=output 且 分辨率=720p 且 参考视频=false · 29 CNY / 1M tokens；Token 类型=output 且 分辨率=720p 且 参考视频=true · 18.2 CNY / 1M tokens");
    expect(report.connections![0]!.priceChanges[0]!.after).not.toMatch(/未确认|待确认/);
    expect(report.connections![0]!.priceChanges[0]!.before).toBe("—");
  });
  it("reports this attempt's removals without counting cumulative removed history", () => {
    const before = connection([model("keep"), model("just-removed")]);
    const after = connection([model("keep"), model("new")], { modelScanCheckedAt: "after", modelRemovedModels: [{ id: "ancient", name: "旧历史" }, { id: "just-removed", name: "just-removed" }] });
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [before], [after]);
    expect(report.status).toBe("updated");
    expect(report.connections![0]!.modelAddedIds).toEqual(["new"]);
    expect(report.connections![0]!.modelRemovedModels.map(item => item.id)).toEqual(["just-removed"]);
    expect(report.message).toContain("未再返回 1");
    expect(JSON.stringify(report)).not.toContain("ancient");
  });
  it("recovers a pending inventory baseline after an empty result without counting retained models as grants", () => {
    const pending = connection([], { modelScanCheckedAt: "partial", modelScanStatus: "empty", modelScanComplete: false,
      modelScanPendingBaseline: [{ id: "gpt-image-2", name: "Prior" }, { id: "back", name: "Back" }] });
    const current = connection([model("back"), model("new")], { modelScanCheckedAt: "current" });
    const compare = (next: ProviderConnectionView) =>
      buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [pending], [next]).connections![0]!;
    expect(compare(current)).toMatchObject({ modelAddedIds: ["new"], modelRemovedModels: [{ id: "gpt-image-2", name: "Prior" }] });
    const uncertain = connection([model("back"), { ...model("extra"), metadata: { catalogMembershipVerified: false } }],
      { modelScanCheckedAt: "new-time", modelScanComplete: false });
    expect(compare(uncertain)).toMatchObject({ modelCount: 1, modelAddedIds: [], modelRemovedModels: [] });
  });
  it("ignores stale successful inventories and failed attempts when computing changes", () => {
    const before = connection([model("old")]);
    const cached = connection([model("old")], { modelAddedIds: ["cached-addition"], modelRemovedModels: [{ id: "cached-removal", name: "old" }] });
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [before], [cached]);
    expect(report.connections![0]!.status).toBe("unconfirmed");
    expect(report.connections![0]!.modelAddedIds).toEqual([]);
    const failed = connection([], { modelScanCheckedAt: "after", modelScanStatus: "empty", modelScanAttemptStatus: "failed", modelScanError: "模型接口暂不可用（HTTP 502）" });
    const failure = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [before], [failed]);
    expect(failure.connections![0]!.status).toBe("failed");
    expect(failure.connections![0]!.message).toContain("502");
    expect(failure.connections![0]!.modelRemovedModels).toEqual([]);
    expect(failure.message).toContain("未再返回 —");
  });
  it("requires an explicitly complete directory before reporting missing groups", () => {
    const before = supplier({ catalog: { groups: [group("old"), group("vip", "旧名称")] } });
    const after = supplier({ scannedAt: "after", scanComplete: false, catalog: { groups: [group("new"), group("vip", "新名称")] } });
    const partial = buildSupplierRefreshResult(before, after, [], []);
    expect(partial.groupChanges!.added).toEqual([{ id: "new", label: "new" }]);
    expect(partial.groupChanges!.missing).toEqual([]);
    expect(partial.groupChanges!.renamed).toEqual([{ id: "vip", before: "旧名称", after: "新名称" }]);
    expect(partial.message).toContain("未再返回 —");
    expect(partial.directory!.message).toContain("完整目录：false");
    const complete = buildSupplierRefreshResult(before, { ...after, scanComplete: true }, [], []);
    expect(complete.groupChanges!.missing).toEqual([{ id: "old", label: "old" }]);
  });
  it("does not infer removals from an old record lacking completeness metadata", () => {
    const before = supplier({ catalog: { groups: [group("old")] } });
    const after = supplier({ scannedAt: "after", scanComplete: undefined, catalog: { groups: [] } });
    expect(buildSupplierRefreshResult(before, after, [], []).groupChanges!.missing).toEqual([]);
  });
  it("reports an official group rename once and keeps a same-name replacement distinct", () => {
    const old = { ...group("高质量生图专线"), supplierGroupId: "115" };
    const renamed = { ...group("全参生图专线"), supplierGroupId: "115" };
    const before = supplier({ catalog: { groups: [old] } });
    const after = supplier({ scannedAt: "after", scanComplete: true, catalog: { groups: [renamed] } });
    const saved = connection([model("image")], { accountKeyGroup: old.id, accountKeyGroupId: "115" });
    const report = buildSupplierRefreshResult(before, after, [saved], [{ ...saved, config: { ...saved.config, modelScanCheckedAt: "after" } }]);
    expect(report.groupChanges).toEqual({ added: [], missing: [], renamed: [{ id: renamed.id, before: old.label, after: renamed.label }] });
    expect(report.connections).toHaveLength(1);
    expect(report.connections![0]).toMatchObject({ groupId: renamed.id, group: renamed.label });
    const replacement = buildSupplierRefreshResult(before, { ...after, catalog: { groups: [{ ...old, supplierGroupId: "116" }] } }, [], []);
    expect(replacement.groupChanges).toEqual({ added: [{ id: old.id, label: old.label }], missing: [{ id: old.id, label: old.label }], renamed: [] });
    const replacementWithOldKey = buildSupplierRefreshResult(before, { ...after, catalog: { groups: [{ ...old, supplierGroupId: "116" }] } }, [saved], [saved]);
    expect(replacementWithOldKey.connections!.filter(item => item.status === "unconfigured")).toHaveLength(1);
    const withHistory = buildSupplierRefreshResult(before, { ...after, catalog: { groups: [{ ...old, status: "missing" }, renamed] } }, [saved], [saved]);
    expect(withHistory.connections).toHaveLength(1);
    expect(withHistory.connections![0]!.group).toBe(renamed.label);
    const legacy = supplier({ catalog: { groups: [group(renamed.id)] } });
    expect(buildSupplierRefreshResult(legacy, after, [], []).groupChanges).toEqual({ added: [], missing: [], renamed: [] });
  });
  it("keeps exact empty models distinct from failed reads and identifies an unconfigured new group", () => {
    const before = connection([model("old")]);
    const after = connection([], { modelScanCheckedAt: "after", modelScanStatus: "empty", modelScanAttemptStatus: "empty" });
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after", catalog: { groups: [group("vip"), group("new")] } }), [before], [after]);
    expect(report.connections![0]!.status).toBe("empty");
    expect(report.connections![0]!.modelRemovedModels).toEqual([]);
    expect(report.message).toContain("未再返回 —");
    expect(report.connections!.find(item => item.groupId === "new")!.status).toBe("unconfigured");
    expect(report.status).toBe("partial");
  });
  it("records interface and numerical price changes while ignoring newer pricing timestamps", () => {
    const old = model("keep");
    const changed = model("keep", 2, "/v2/images/generations");
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([old])], [connection([changed], { modelScanCheckedAt: "after" })]);
    expect(report.connections![0]!.interfaceChanges[0]!.before).toContain("/v1/images/generations");
    expect(report.connections![0]!.interfaceChanges[0]!.after).toContain("/v2/images/generations");
    expect(report.connections![0]!.priceChanges).toHaveLength(1);
    const retimed = { ...old, pricing: { ...old.pricing!, checkedAt: "after" } } as ModelDescriptor;
    expect(buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([old])], [connection([retimed], { modelScanCheckedAt: "after" })]).connections![0]!.priceChanges).toEqual([]);
  });
  it("shows every changed price tier and factual interface fields without application verdicts", () => {
    const old = { ...model("tiered"), pricing: { kind: "tiered", currency: "CNY", checkedAt: "before", confidence: "exact",
      tiers: [{ id: "2k", label: "2K", price: 1 }, { id: "4k", label: "4K", price: 2 }] } } as ModelDescriptor;
    const next = { ...old, pricing: { ...old.pricing!, tiers: [{ id: "2k", label: "2K", price: 1 }, { id: "4k", label: "4K", price: 3 }] },
      metadata: { ...old.metadata, canvasRunnable: false, canvasUnavailableReason: "新接口缺少完整结果定义" } } as ModelDescriptor;
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([old])], [connection([next], { modelScanCheckedAt: "after" })]);
    expect(report.connections![0]!.priceChanges[0]!.before).toContain("4K · 2 CNY");
    expect(report.connections![0]!.priceChanges[0]!.after).toContain("4K · 3 CNY");
    expect(report.connections![0]!.modelIssues).toEqual([{ id: "tiered", name: "tiered", message: "协议：openai-images；提交接口：/v1/images/generations；参数字段：—；操作：image.generate" }]);
    expect(report.status).toBe("partial");
    expect(report.message).toContain("接口字段记录 1 个模型");
    expect(JSON.stringify(report)).not.toMatch(/未确认|待确认|不支持|不可运行|新接口缺少完整结果定义/);
    const perSecond = { ...old, pricing: { ...old.pricing!, billingUnit: "second" } } as ModelDescriptor;
    const units = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([old])], [connection([perSecond], { modelScanCheckedAt: "after" })]);
    expect(units.connections![0]!.priceChanges[0]!.before).toContain("CNY / 张");
    expect(units.connections![0]!.priceChanges[0]!.after).toContain("CNY / 秒");
  });
  it("detects parameter and polling changes even when the submit path is unchanged", () => {
    const old = { ...model("video"), parameters: [{ key: "duration", label: "时长", control: "number" as const, min: 4, max: 15 }] };
    const updated = { ...old, parameters: [{ ...old.parameters[0]!, max: 30 }] };
    const prior = connection([old]);
    const current = connection([updated], { modelScanCheckedAt: "after" });
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [prior], [current]);
    expect(report.connections![0]!.interfaceChanges[0]!.after).toContain("参数、查询或结果定义已更新");
    const relabelled = { ...old, parameters: [{ ...old.parameters[0]!, label: "视频时长", description: "新的说明" }] };
    expect(buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [prior], [connection([relabelled], { modelScanCheckedAt: "after" })]).connections![0]!.interfaceChanges).toEqual([]);
    const binding = { model: old, connector: { submit: { path: "/v1/videos" }, poll: { path: "/v1/videos/{id}" } }, checkedAt: "before" };
    const boundBefore = connection([old], { autoModelInterfaces: { video: binding } });
    const boundAfter = connection([old], { modelScanCheckedAt: "after", autoModelInterfaces: { video: { ...binding, connector: { ...binding.connector, poll: { path: "/v1/tasks/{id}" } } } } });
    expect(buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [boundBefore], [boundAfter]).connections![0]!.interfaceChanges).toHaveLength(1);
    const repricedBinding = connection([old], { modelScanCheckedAt: "after", autoModelInterfaces: { video: { ...binding, checkedAt: "after", model: { ...old, pricing: { ...old.pricing!, unitAmount: 99 } } } } });
    expect(buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [boundBefore], [repricedBinding]).connections![0]!.interfaceChanges).toEqual([]);
    const connectorModelsBefore = connection([old], { autoModelInterfaces: { video: { ...binding, connector: { ...binding.connector, models: [old] } } } });
    const connectorModelsAfter = connection([old], { modelScanCheckedAt: "after", autoModelInterfaces: { video: { ...binding, connector: { ...binding.connector, models: [{ ...old, pricing: { ...old.pricing!, unitAmount: 99 } }] } } } });
    expect(buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connectorModelsBefore], [connectorModelsAfter]).connections![0]!.interfaceChanges).toEqual([]);
  });
  it("separates a successful model list from a failed price lookup without reporting the cached price as changed", () => {
    const old = { ...model("keep"), pricing: undefined, metadata: { priceLabel: "$0.2/张", priceStatus: "available" } } as ModelDescriptor;
    const failed = { ...old, metadata: { priceLabel: "$0.2/张（上次价格）", priceStatus: "failed" } } as ModelDescriptor;
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([old])], [connection([failed], { modelScanCheckedAt: "after" })]);
    expect(report.connections![0]!.status).toBe("updated");
    expect(report.connections![0]!.priceChanges).toEqual([]);
    expect(report.connections![0]!.priceIssues).toMatchObject([{ failed: true, message: "本次价格读取失败：上次价格 · 采样时间 — · $0.2/张" }]);
    expect(report.status).toBe("partial");
    expect(report.message).toContain("价格读取异常 1 个模型");
  });
  it("does not manufacture changes from saved status without a baseline", () => {
    const record = supplier();
    const saved = connection([model("existing")], { modelAddedIds: ["existing"], modelRemovedModels: [{ id: "history", name: "history" }] });
    const report = supplierRefreshStatus(record, [saved]);
    expect(report.status).toBe("updated");
    expect(report.message).not.toMatch(/新增|未再返回/);
    expect(report.keysComparable).toBe(false);
    expect(report.directory?.groupsComparable).toBe(false);
    expect(report.connections![0]!.modelAddedIds).toEqual([]);
    expect(report.connections![0]!.modelRemovedModels).toEqual([]);
    expect(report.groupChanges).toEqual({ added: [], missing: [], renamed: [] });
  });
  it("does not treat the start of a superseding request as a completed directory refresh", () => {
    const before = supplier({ state: { sourceId: "source", scanId: "old" } as SupplierRecord["state"] });
    const after = supplier({ state: { sourceId: "source", scanId: "new-in-progress" } as SupplierRecord["state"] });
    const report = buildSupplierRefreshResult(before, after, [], []);
    expect(report.directory!.status).toBe("unconfirmed");
    expect(report.groupChanges!.missing).toEqual([]);
    expect(report.message).toContain("本次目录：—");
  });
  it("discards cross-source comparisons and credential-bearing upstream diagnostics", () => {
    const before = supplier({ state: { sourceId: "old" } as SupplierRecord["state"] });
    const after = supplier({ state: { sourceId: "new" } as SupplierRecord["state"], scannedAt: "after", scanError: "Bearer secret-value https://user:password@example.invalid?token=secret-value apiKey=other-secret" });
    const report = buildSupplierRefreshResult(before, after, [connection([model("old")])], [connection([model("new")], { modelScanCheckedAt: "after" })]);
    expect(report.groupChanges!.missing).toEqual([]);
    expect(report.connections![0]!.modelAddedIds).toEqual([]);
    expect(JSON.stringify(report)).not.toMatch(/secret-value|other-secret|user:password/);
    expect(safeRefreshMessage("HTTP 401", "读取失败")).toBe("HTTP 401");
  });
  it("reports first discovery instead of additions or interface changes without a complete baseline", () => {
    const before = supplier({ scannedAt: undefined, scanStatus: "unscanned", scanComplete: undefined, catalog: { groups: [] } });
    const report = buildSupplierRefreshResult(before, supplier({ scannedAt: "after" }), [], [connection([model("new")], { modelScanCheckedAt: "after" })]);
    expect(report.groupChanges).toMatchObject({ added: [], missing: [], renamed: [], firstDiscovered: [{ id: "vip", label: "vip" }] });
    expect(report.connections![0]).toMatchObject({ status: "updated", modelAddedIds: [], modelFirstDiscoveredIds: ["new"], modelRemovedModels: [], interfaceChanges: [] });
    expect(report.message).toContain("无法确认何时新增");
    expect(report.message).toContain("未再返回 —");
    expect(report.connections![0]!.message).toContain("首次发现");
  });
  it.each([false, undefined])("does not infer model removals or a complete refresh from completeness %s", complete => {
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [connection([model("old")])],
      [connection([model("new")], { modelScanCheckedAt: "after", modelScanComplete: complete })]);
    expect(report.status).toBe("partial");
    expect(report.connections![0]!.modelRemovedModels).toEqual([]);
    expect(report.message).toContain("未再返回 —");
  });
  it.each([
    { accountKeyGroupId: "other-stable-group" }, { accountKeyId: "another-account-key" },
    { baseUrl: "https://different.invalid/v1" }, { protocol: "other-protocol" },
  ])("does not compare another account, group, address or protocol to the old connection ID: %j", changed => {
    const old = connection([model("shared", 1), model("old")]);
    const current = connection([model("shared", 2), model("new")], { ...changed, modelScanCheckedAt: "after" });
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [old], [current]);
    expect(report.connections![0]).toMatchObject({ status: "updated", modelAddedIds: [], modelRemovedModels: [],
      modelFirstDiscoveredIds: ["shared", "new"], interfaceChanges: [], priceChanges: [] });
  });
  it("retains the comparable baseline through a proven stable group rename", () => {
    const old = connection([model("old")], { modelGroup: "old-name", accountKeyGroup: "old-name", accountKeyGroupId: "7" });
    const current = connection([model("new")], { modelScanCheckedAt: "after", modelGroup: "new-name", accountKeyGroup: "new-name", accountKeyGroupId: "7" });
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after" }), [old], [current]);
    expect(report.connections![0]).toMatchObject({ modelAddedIds: ["new"], modelRemovedModels: [{ id: "old", name: "old" }] });
    expect(report.connections![0]!.modelFirstDiscoveredIds).toBeUndefined();
  });
  it("ignores older successful responses and legacy source changes without a sourceId", () => {
    const recent = "2026-10-22T12:00:00Z", oldTime = "2026-10-22T11:00:00Z";
    const report = buildSupplierRefreshResult(supplier({ scannedAt: recent }), supplier({ scannedAt: oldTime }),
      [connection([model("keep")], { modelScanCheckedAt: recent })], [connection([model("older")], { modelScanCheckedAt: oldTime })]);
    expect(report.directory!.status).toBe("unconfirmed");
    expect(report.connections![0]).toMatchObject({ status: "unconfirmed", modelAddedIds: [], modelRemovedModels: [] });
    const moved = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after", apiUrl: "https://different.invalid/v1" }),
      [connection([model("keep")])], [connection([model("new")], { modelScanCheckedAt: "after" })]);
    expect(moved.directory!.status).toBe("unconfirmed");
    expect(moved.connections![0]!.modelAddedIds).toEqual([]);
  });
  it("never treats an empty complete supplier catalog as every group being deleted", () => {
    const report = buildSupplierRefreshResult(supplier(), supplier({ scannedAt: "after", scanStatus: "empty", catalog: { groups: [] } }), [], []);
    expect(report.groupChanges!.missing).toEqual([]);
    expect(report.message).toContain("未再返回 —");
  });
});
