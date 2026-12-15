import { describe, expect, it } from "vitest";
import { parseSupplierCatalog, parseSupplierPricingChannels, type ModelDescriptor } from "@super-canvas/providers";
import { readFileSync } from "node:fs";
import type { ProviderConnectionView } from "./client-api";
import type { SupplierCatalogModel, SupplierRecord } from "./client-suppliers";
import { modelCanvasUnavailableReason } from "./graph-ui";
import { modelInventoryIdentity, projectModelPicker, savedKeyModelInventory } from "../features/models/model-projection";
import { modelPriceSummary } from "./model-display";
import { catalogPickerDirectory, supplierCatalogDisplayPrice, supplierModelDirectoryDiff } from "./supplier-model-directory-diff";

const connection = { id: "key", provider: "openai", name: "当前 Key", apiKeySet: true, apiKey: "",
  config: { supplierId: "supplier", supplierSourceId: "source", modelGroup: "group", baseUrl: "https://supplier.invalid" } } as ProviderConnectionView;
const catalogModel = (id: string): SupplierCatalogModel => ({ id, name: id, capability: "video", outputKinds: ["video"], priceLabel: "¥0.62/秒" });
const supplier = (models: SupplierCatalogModel[]): SupplierRecord => ({ id: "supplier", supplierKey: "custom", apiUrl: "https://supplier.invalid",
  state: { sourceId: "source", visibility: "visible" }, scanStatus: "live", catalog: { groups: [{ id: "group", label: "分组", source: "catalog", models }] } } as SupplierRecord);
const keyModels: ModelDescriptor[] = Array.from({ length: 15 }, (_, i) => ({ id: `video-${i}`, name: `视频${i}`, operations: ["video.generate"], outputKinds: ["video"], metadata: { canvasRunnable: true } }));
const publicModels = [...Array.from({ length: 10 }, (_, i) => catalogModel(`video-${i}`)), ...Array.from({ length: 8 }, (_, i) => catalogModel(`official-video-${i}`))];

function projectDirectory(publicRows: ModelDescriptor[], members: ModelDescriptor[] = [], nodeType = "video-generation") {
  const observed = { ...connection, config: { ...connection.config, modelScanStatus: "live", modelScanCheckedAt: "2026-11-14T12:00:00Z",
    scannedModelIds: members.map(model => model.id), modelCatalogModels: members } };
  return projectModelPicker({ connectionIdentity: modelInventoryIdentity(observed), inventory: savedKeyModelInventory(observed),
    models: members, publicModels: publicRows, nodeType, hasImageInput: false });
}

describe("public media directory differences", () => {
  it("preserves the saved public parameter sheet without adding the model to the Key", () => {
    const parameters: ModelDescriptor["parameters"] = [{ key: "duration", label: "时长", control: "number", valueType: "number", min: 4, max: 30 }];
    const source = supplier([{ ...catalogModel("magi-2"), parameters }]);
    const item = catalogPickerDirectory(connection, [source], [], "video-generation", true)!.models[0]!;
    expect(item.parameters).toEqual(parameters);
    expect(item.operations).toEqual([]);
    expect(item.metadata?.canvasRunnable).toBe(false);
  });
  it("displays Secure Muse's official contract and price while keeping public-only rows outside Key options", () => {
    const groups = parseSupplierPricingChannels({ data: [{ name: "muse", platforms: [{ platform: "muse",
      groups: [{ id: 57, name: "muse-video", rate_multiplier: 1 }], supported_models: [{ name: "muse-video",
        pricing: { billing_mode: "per_second", per_request_price: 0.03, intervals: [] } }] }] }] }, "CNY",
    { supplierSiteUrl: "https://token.secure-skill.com" });
    const source = supplier(groups[0]!.models as SupplierCatalogModel[]);
    source.catalog.groups[0]!.id = "muse-video";
    const bound = { ...connection, config: { ...connection.config, modelGroup: "muse-video" } };
    const model = catalogPickerDirectory(bound, [source], [], "video-generation", true)!.models[0]!;
    expect(model.operations).toEqual([]);
    expect(model.parameters).toEqual(expect.arrayContaining([expect.objectContaining({ key: "duration", min: 1, max: 30, default: 6 })]));
    expect(model.pricing).toMatchObject({ currency: "CNY", unitAmount: 0.03, billingUnit: "second" });
    expect(model.metadata).toMatchObject({ publicCatalogOnly: true, canvasRunnable: false, parameterControlsUnavailable: true });
  });
  it("displays exact Jiasu public parameter data without granting Key operations or controls", () => {
    const model: SupplierCatalogModel = { id: "wan3", capability: "video", outputKinds: ["video"],
      priceLabel: "0.16 CNY / 秒", metadata: { jiasuCatalogRecord: {
        supportedEndpointTypes: ["openai-video"], description: "最多4张图片",
        apiParameters: [{ name: "duration", range: "4-12", default: "6" },
          { name: "resolution", range: "720p,1080p", default: "720p" },
          { name: "ratio", range: "16:9,9:16", default: "16:9" }],
      } } };
    const directory = catalogPickerDirectory(connection, [supplier([model])], [], "video-generation", true)!;
    expect(directory.models[0]).toMatchObject({ operations: [], metadata: {
      publicCatalogOnly: true, canvasRunnable: false, parameterControlsUnavailable: true,
    } });
    expect(directory.models[0]!.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "duration", min: 4, max: 12, default: 6 }),
      expect.objectContaining({ key: "resolution", options: [{ label: "720p", value: "720p" }, { label: "1080p", value: "1080p" }] }),
    ]));
    expect(directory.models[0]!.limits?.maxInputImages).toBe(4);
  });
  it("shows all eleven Miaowu native videos including Dola and Jimeng with their own rule prices and no Key grant", () => {
    const payload = JSON.parse(readFileSync(new URL("./miaowu-catalog-20261008.fixture.json", import.meta.url), "utf8"));
    const groups = parseSupplierCatalog(payload, { supplierSiteUrl: "https://api.miaowuai.store", currency: "CNY", multiplier: 7, checkedAt: "2026-10-08T22:37:14Z" }).groups;
    const models = groups.find(group => group.id === "default")!.models as SupplierCatalogModel[];
    const source = supplier(models);
    const directory = catalogPickerDirectory(connection, [source], [], "video-generation", true)!;
    expect(directory.catalogCount).toBe(11);
    expect(directory.models.map(model => model.id)).toEqual(expect.arrayContaining(["dola-seedance-2.0-fast", "dola-seedance-2.5", "jimeng-seedance-2.5"]));
    expect(modelPriceSummary(directory.models.find(model => model.id === "dola-seedance-2.5"), { resolution: "720p" })).toBe("0.875 CNY / 次");
    expect(modelPriceSummary(directory.models.find(model => model.id === "jimeng-seedance-2.5"), { resolution: "480p" })).toBe("0.625 CNY / 秒");
    expect(directory.models.every(model => model.metadata?.canvasRunnable === false && !model.operations.length)).toBe(true);
    expect(catalogPickerDirectory(connection, [source], [], "image-generation", true)?.catalogCount).toBe(7);
    expect(projectDirectory(directory.models).available).toEqual([]);
  });
  it("reports public 18, Key 15, intersection 10 and eight public-only rows without changing Key models", () => {
    const before = structuredClone(keyModels);
    const result = catalogPickerDirectory(connection, [supplier(publicModels)], keyModels, "video-generation", true)!;
    expect(result).toMatchObject({ catalogCount: 18, keyCount: 15, sharedCount: 10, keyOnlyIds: ["video-10", "video-11", "video-12", "video-13", "video-14"] });
    expect(result.models).toHaveLength(8);
    expect(result.models.every(model => !model.operations.length && model.metadata?.publicCatalogOnly && modelCanvasUnavailableReason(model) === "官网已列出 · 当前 Key 未返回")).toBe(true);
    expect(result.models[0]?.metadata?.priceLabel).toBe("¥0.62/秒");
    const projected = projectDirectory(result.models, keyModels);
    expect(projected.available.map(row => row.model)).toEqual(keyModels);
    expect(projected.all).toHaveLength(23);
    expect(projected.all.filter(row => !row.keyMember).every(row => Boolean(row.disabledReason))).toBe(true);
    expect(keyModels).toEqual(before);
    const authenticated = [...keyModels, ...result.models.map(model => ({ ...model, operations: ["video.generate" as const] }))];
    expect(catalogPickerDirectory(connection, [supplier(publicModels)], authenticated, "video-generation", true)).toMatchObject({ keyCount: 23, sharedCount: 18, catalogOnlyIds: [], models: [] });
  });

  it("counts only visible media on both sides without turning weak signals into operations or rewriting raw records", () => {
    // This legacy row has a media-like ID/category, but its retained raw output
    // declaration establishes text-only output before the old kind filter runs.
    const textMetadata = { modelOutputEvidence: { version: 1, field: "output_modalities", basis: "raw-field", values: ["text"], complete: true },
      priceLabel: "原文本报价", preserved: { z: 1, a: 2 } };
    const rows: SupplierCatalogModel[] = [
      { id: "gpt-image-2-text-only", capability: "image", metadata: textMetadata },
      { id: "opaque-hidden", capability: "other", priceLabel: "原未知报价" },
      { id: "opaque-shared", capability: "image", outputKinds: ["image"] },
      { id: "gpt-image-2-preview", capability: "image", priceLabel: "¥0.21/张" },
      { id: "opaque-catalog", capability: "image", outputKinds: ["image"], priceLabel: "¥0.31/张" },
      catalogModel("video-other-kind"), { id: "lyria-3-pro", capability: "music", outputKinds: ["audio"] },
    ];
    const members: ModelDescriptor[] = [
      { id: "gpt-image-2-text-only", name: "原文本型号", operations: [], metadata: textMetadata },
      { id: "opaque-hidden", name: "原未知型号", operations: [], metadata: { priceLabel: "原未知报价" } },
      { id: "opaque-shared", name: "共同图片", operations: ["image.generate"], outputKinds: ["image"] },
      { id: "gpt-image-2-preview", name: "名称媒体信号", operations: [], metadata: { canvasRunnable: false, canvasUnavailableReason: "原接口拒绝事实" } },
      { id: "opaque-key", name: "Key 图片", operations: ["image.generate"], outputKinds: ["image"] },
      // A display signal does not replace the existing per-kind decision.
      { id: "opaque-inferred", name: "推断操作", operations: ["image.generate"], metadata: { operationsSource: "inferred" } },
      { id: "video-other-kind", name: "视频", operations: ["video.generate"], outputKinds: ["video"] },
      { id: "lyria-3-pro", name: "音乐", operations: ["music.generate"], outputKinds: ["audio"] },
    ];
    const source = supplier(rows), bound = { ...connection, config: { ...connection.config,
      scannedModelIds: members.map(model => model.id), modelCatalogModels: members } };
    const snapshot = JSON.stringify({ source, bound, members });
    const directory = catalogPickerDirectory(bound, [source], members, "image-generation", true)!;
    expect(directory).toMatchObject({ catalogCount: 3, keyCount: 3, sharedCount: 2,
      catalogOnlyIds: ["opaque-catalog"], keyOnlyIds: ["opaque-key"] });
    expect(directory.models).toHaveLength(1);
    expect(directory.models[0]).toMatchObject({ id: "opaque-catalog", operations: [], metadata: {
      priceLabel: "¥0.31/张", publicCatalogOnly: true, canvasRunnable: false,
    } });
    expect(members[3]).toMatchObject({ operations: [], metadata: { canvasRunnable: false, canvasUnavailableReason: "原接口拒绝事实" } });
    expect(projectDirectory(directory.models, [], "image-generation").available).toEqual([]);
    expect(catalogPickerDirectory(bound, [source], members, "music-generation", true))
      .toMatchObject({ catalogCount: 1, keyCount: 1, sharedCount: 1, catalogOnlyIds: [], keyOnlyIds: [] });
    expect(JSON.stringify({ source, bound, members })).toBe(snapshot);
    expect(bound.config.scannedModelIds).toHaveLength(8);
  });

  it("matches exact full IDs once, retaining Key-only models and excluding same-name aliases from the intersection", () => {
    expect(supplierModelDirectoryDiff([{ id: "model" }, { id: "model" }, { id: "model-preview" }], [{ id: "model" }, { id: "model-long" }, { id: "model-long" }]))
      .toEqual({ catalogCount: 2, keyCount: 2, sharedCount: 1, catalogOnlyIds: ["model-long"], keyOnlyIds: ["model-preview"] });
  });

  it("keeps image, video and music output filters separate and excludes understanding and speech", () => {
    const models: SupplierCatalogModel[] = [catalogModel("video"), { id: "image", capability: "image", outputKinds: ["image"] },
      { id: "lyria-3-pro", capability: "music", outputKinds: ["audio"] }, { id: "tts-1", capability: "other", outputKinds: ["audio"] },
      { id: "image-understanding", capability: "image", inputKinds: ["image"], outputKinds: ["text"] }];
    expect(catalogPickerDirectory(connection, [supplier(models)], [], "image-generation", true)?.models.map(model => model.id)).toEqual(["image"]);
    expect(catalogPickerDirectory(connection, [supplier(models)], [], "video-generation", true)?.models.map(model => model.id)).toEqual(["video"]);
    expect(catalogPickerDirectory(connection, [supplier(models)], [], "music-generation", true)?.models.map(model => model.id)).toEqual(["lyria-3-pro"]);
  });

  it("never crosses supplier source or group identity, nor displays deleted or missing public groups", () => {
    const source = supplier(publicModels);
    expect(catalogPickerDirectory({ ...connection, config: { ...connection.config, supplierSourceId: "old" } }, [source], [], "video-generation", true)).toBeUndefined();
    expect(catalogPickerDirectory({ ...connection, config: { ...connection.config, modelGroup: "other" } }, [source], [], "video-generation", true)).toBeUndefined();
    expect(catalogPickerDirectory(connection, [{ ...source, state: { ...source.state!, visibility: "deleted" } }], [], "video-generation", true)).toBeUndefined();
    expect(catalogPickerDirectory(connection, [{ ...source, catalog: { groups: [{ ...source.catalog.groups[0]!, status: "missing" }] } }], [], "video-generation", true)).toBeUndefined();
  });

  it("follows the Key's stable official group through a rename and never borrows a reused name", () => {
    const source = supplier([]);
    const originalGroup = source.catalog.groups[0]!;
    source.catalog.groups = [
      { ...originalGroup, id: "renamed", supplierGroupId: "43", models: [{ ...catalogModel("same-video"), priceLabel: "¥0.50/秒" }] },
      { ...originalGroup, id: "group", supplierGroupId: "44", models: [{ ...catalogModel("same-video"), priceLabel: "¥0.90/秒" }] },
    ];
    const bound = { ...connection, config: { ...connection.config, accountKeyGroup: "group", accountKeyGroupId: "43" } };
    const directory = catalogPickerDirectory(bound, [source], [], "video-generation", true)!;
    expect(directory.models[0]?.metadata?.priceLabel).toBe("¥0.50/秒");
    source.catalog.groups = source.catalog.groups.filter(group => group.supplierGroupId !== "43");
    expect(catalogPickerDirectory(bound, [source], [], "video-generation", true)).toBeUndefined();
  });

  it("uses a Key's official named group before a separate user model-group label", () => {
    const source = supplier([catalogModel("user-group-video")]);
    source.catalog.groups.push({ ...source.catalog.groups[0]!, id: "key-group", models: [{ ...catalogModel("key-group-video"), priceLabel: "¥0.50/秒" }] });
    const bound = { ...connection, config: { ...connection.config, accountKeyGroup: "key-group" } };
    expect(catalogPickerDirectory(bound, [source], [], "video-generation", true)?.models.map(model => model.id)).toEqual(["key-group-video"]);
  });

  it("rejects ambiguous official identities, but prefers the single current group over its retained missing entry", () => {
    const source = supplier([catalogModel("current-video")]);
    const current = { ...source.catalog.groups[0]!, supplierGroupId: "43" };
    const bound = { ...connection, config: { ...connection.config, accountKeyGroupId: 43 } };
    source.catalog.groups = [current, { ...current, id: "old-name", status: "missing" }];
    expect(catalogPickerDirectory(bound, [source], [], "video-generation", true)?.models.map(model => model.id)).toEqual(["current-video"]);
    source.catalog.groups[1] = { ...current, id: "duplicate" };
    expect(catalogPickerDirectory(bound, [source], [], "video-generation", true)).toBeUndefined();
  });

  it("reports pending Key or stale public records honestly and does not inherit public paid-verification metadata", () => {
    const source = supplier([{ ...catalogModel("video"), metadata: { canvasRunnable: true, imageCapabilitiesVerifiedAt: "untrusted-directory-value" } }]);
    const result = catalogPickerDirectory(connection, [source], [], "video-generation", false, true)!;
    expect(result).toMatchObject({ keyConfirmed: false, catalogStale: true });
    expect(modelCanvasUnavailableReason(result.models[0]!)).toBe("官网已列出 · Key 目录待确认");
    expect(result.models[0]?.metadata?.imageCapabilitiesVerifiedAt).toBeUndefined();
    expect(projectDirectory(result.models).available).toEqual([]);
    const old = supplier([{ ...catalogModel("video"), metadata: { supplierCatalogModelStale: true, supplierCatalogPriceCheckedAt: "2026-10-07T18:00:00Z",
      secureSkillCatalogPricing: { kind: "per-second", currency: "CNY", billingUnit: "second", unitAmount: .62, checkedAt: "2026-10-07T18:00:00Z", sourceUrl: "https://supplier.invalid/pricing", confidence: "exact" } } }]);
    old.catalog.groups[0]!.details = { stale: true } as NonNullable<typeof old.catalog.groups[number]["details"]>;
    const oldDirectory = catalogPickerDirectory(connection, [old], [], "video-generation", true)!;
    expect(oldDirectory.catalogStale).toBe(true);
    expect(oldDirectory.models[0]?.metadata).toMatchObject({ priceLabel: "¥0.62/秒（上次价格）", priceStatus: "partial", priceCheckedAt: "2026-10-07T18:00:00Z" });
    expect(modelPriceSummary(oldDirectory.models[0], {})).toBe("上次 0.62 CNY / 秒");
    expect(supplierCatalogDisplayPrice({ ...catalogModel("video"), priceLabel: "价格未公布", metadata: { supplierCatalogModelStale: true } })).toBe("价格目录未完整读取");
    expect(supplierCatalogDisplayPrice({ ...catalogModel("video"), metadata: { supplierCatalogModelStale: true } })).toBe("¥0.62/秒（上次价格）");
    expect(supplierCatalogDisplayPrice({ ...catalogModel("video"), priceLabel: "¥0.62/秒（上次价格）", metadata: { supplierCatalogModelStale: true } })).toBe("¥0.62/秒（上次价格）");
  });

  it.each(["weaiLegacyPricing", "sub2apiPlazaPricing", "officialCatalogPricing"])("keeps %s typed image quotes and conditions in disabled public rows with the original read time", field => {
    const checkedAt = "2026-10-08T16:18:29.747Z";
    const pricing: NonNullable<ModelDescriptor["pricing"]> = { kind: "tiered", billingUnit: "image", currency: "USD", checkedAt, confidence: "exact", tiers: [
      { id: "1K", label: "1K", price: .02, conditions: [{ parameter: "resolution", operator: "equals", value: "1K" }] },
      { id: "2K", label: "2K", price: .02, conditions: [{ parameter: "resolution", operator: "equals", value: "2K" }] },
      { id: "4K", label: "4K", price: .02, conditions: [{ parameter: "resolution", operator: "equals", value: "4K" }] },
    ] };
    const source = supplier([{ id: "gpt-image-2", capability: "image", outputKinds: ["image"], priceLabel: "1K $0.02/张 · 2K $0.02/张 · 4K $0.02/张",
      metadata: { [field]: pricing, supplierCatalogModelStale: true } }]);
    const directory = catalogPickerDirectory(connection, [source], [], "image-generation", true)!;
    const displayed = directory.models[0]!;
    expect(displayed.pricing).toEqual(pricing);
    expect(displayed.metadata).toMatchObject({ canvasRunnable: false, publicCatalogOnly: true, priceStatus: "partial", priceCheckedAt: checkedAt });
    expect(modelPriceSummary(displayed, { resolution: "2K" })).toBe("上次 0.02 USD / 张");
    expect(projectDirectory(directory.models, [], "image-generation").available).toEqual([]);
    expect(catalogPickerDirectory(connection, [source], [], "video-generation", true)?.models).toEqual([]);
    expect(catalogPickerDirectory(connection, [source], [], "music-generation", true)?.models).toEqual([]);
    source.catalog.groups[0]!.models[0]!.priceLabel = "价格存在冲突，待确认";
    source.catalog.groups[0]!.models[0]!.metadata = { [field]: pricing, supplierPriceConflict: true };
    const conflicted = catalogPickerDirectory(connection, [source], [], "image-generation", true)!.models[0]!;
    expect(conflicted.pricing).toBeUndefined();
    expect(modelPriceSummary(conflicted, { resolution: "2K" })).toBe("价格存在冲突，待确认");
    source.catalog.groups[0]!.models[0]!.priceLabel = "价格条件待确认";
    source.catalog.groups[0]!.models[0]!.metadata = { [field]: pricing, [field === "officialCatalogPricing" ? "jiasuCatalogPricingIncomplete" : `${field}Incomplete`]: true };
    const pending = catalogPickerDirectory(connection, [source], [], "image-generation", true)!.models[0]!;
    expect(pending.pricing).toBeUndefined();
    expect(modelPriceSummary(pending, { resolution: "2K" })).toBe("价格条件待确认");
  });
});
