import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { operationDeclarationFixtures } from "../../../../../packages/core/tests/fixtures/operation-declarations";
import { resetConnectionInventory } from "../../lib/connection-inventory-state";
import { formatModelInventoryTime, modelInventoryBanner, modelInventoryIdentity, projectModelPicker, savedKeyModelInventory,
  type ModelInventoryConnection, type ModelInventoryStatus } from "./model-projection";

const at = "2026-11-14T12:39:57.678Z";
const row = (id: string, operations: ModelDescriptor["operations"] = ["image.generate"], metadata?: ModelDescriptor["metadata"]): ModelDescriptor =>
  ({ id, name: id, operations, outputKinds: ["image"], metadata });
const connection = (models: ModelDescriptor[] = [row("member")]): ModelInventoryConnection => ({
  id: "connection", provider: "openai", apiKeySet: true, apiKeyUsable: true, credentialEpoch: "fictional-ciphertext-epoch",
  config: { supplierId: "supplier", supplierSourceId: "source", accountKeyId: "account-key", accountKeyGroupId: "7",
    modelGroup: "group", usage: "canvas", modelScanStatus: "live", modelScanComplete: true,
    modelScanCheckedAt: at, modelScanLastSuccessAt: at, scannedModelIds: models.map(model => model.id), modelCatalogModels: models },
});
const project = (source: ModelInventoryConnection, models = source.config.modelCatalogModels as ModelDescriptor[],
  options: { hasImageInput?: boolean; status?: ModelInventoryStatus; savedModelId?: string; publicModels?: ModelDescriptor[] } = {}) => projectModelPicker({
  connectionIdentity: modelInventoryIdentity(source), inventory: savedKeyModelInventory(source, options.status), models,
  nodeType: "image-generation", hasImageInput: options.hasImageInput ?? false,
  savedModelId: options.savedModelId, publicModels: options.publicModels,
});
const ids = (rows: ReturnType<typeof project>["all"]) => rows.map(item => item.model.id);

describe("positive Key membership model projection", () => {
  it("uses a current same-ID media receipt without borrowing rejected historical membership", () => {
    const archived: ModelDescriptor = { id: "changed-output", name: "Saved text", operations: [], outputKinds: ["text"],
      metadata: { outputKindsSource: "declared", catalogMembershipVerified: false, canvasRunnable: false } };
    const current = row(archived.id, ["image.generate"], { outputKindsSource: "declared", catalogMembershipVerified: true });
    const source = connection([archived]); source.config.modelScopeCurrentModels = [current];
    const before = JSON.stringify(source);
    expect(ids(project(source, [current]).available)).toEqual([current.id]);
    expect(JSON.stringify(source)).toBe(before);
    source.config.scannedModelIds = [];
    expect(project(source, [current]).available).toEqual([]);
    expect(source.config.modelCatalogModels).toEqual([archived]);
  });
  it("hides declared text and signal-free unknown choices while preserving the saved ID and raw Key members", () => {
    const text: ModelDescriptor = { id: "image-understanding-only", name: "Image understanding", operations: [],
      inputKinds: ["image", "text"], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const unknown: ModelDescriptor = { id: "unknown-output", name: "Unknown", operations: [],
      outputKinds: ["text"], metadata: { outputKindsSource: "inferred", operationsSource: "inferred" } };
    const mixed: ModelDescriptor = { ...row("chat-output-image"), outputKinds: ["text", "image"],
      metadata: { outputKindsSource: "declared", protocol: "chat-completions" } };
    const missing = row("media-without-key-membership");
    const models = [text, unknown, mixed, missing], source = connection([text, unknown, mixed]);
    const before = JSON.stringify({ source, models });
    const result = project(source, models, { savedModelId: text.id });
    expect(ids(result.all)).toEqual([mixed.id, missing.id]);
    expect(result.selected).toBe(text);
    expect(result.savedModelId).toBe(text.id);
    expect(result.retainedSelection).toBe(true);
    expect(ids(result.available)).toEqual([mixed.id]);
    expect(savedKeyModelInventory(source).keyModelIds).toEqual([text.id, unknown.id, mixed.id]);
    expect(result.all.find(item => item.model.id === missing.id)?.defaultVisible).toBe(false);
    expect(JSON.stringify({ source, models })).toBe(before);
  });
  it.each(["live", "failed", "unauthorized"])("keeps a hidden saved unknown selection and its price unchanged in %s", modelScanStatus => {
    const hidden: ModelDescriptor = { id: "opaque-saved", name: "原来保存的型号", operations: [],
      metadata: { priceLabel: "¥0.17/次", preserved: { z: 1, a: 2 } } };
    const source = connection([hidden, row("other-image")]);
    Object.assign(source.config, { modelScanStatus, defaultModel: hidden.id });
    const before = JSON.stringify(source), result = project(source, undefined, { savedModelId: hidden.id });
    expect(ids(result.all)).toEqual(["other-image"]);
    expect(ids(result.available)).not.toContain(hidden.id);
    expect(result).toMatchObject({ savedModelId: hidden.id, retainedSelection: true });
    expect(result.selected).toBe(hidden);
    expect(result.selected?.metadata?.priceLabel).toBe("¥0.17/次");
    expect(source.config.scannedModelIds).toEqual([hidden.id, "other-image"]);
    expect(JSON.stringify(source)).toBe(before);
  });
  it("keeps signalled unknown/conflict visible without undoing protocol refusal or inventing Key permission", () => {
    const unknown: ModelDescriptor = { id: "opaque-signal", name: "待核对图片", operations: ["image.generate"],
      metadata: { operationsSource: "inferred", canvasRunnable: false, canvasUnavailableReason: "原接口尚未接通", priceLabel: "¥0.20/张" } };
    const conflict: ModelDescriptor = { id: "opaque-conflict", name: "冲突资料", operations: ["image.generate"], outputKinds: ["text"],
      metadata: { operationsSource: "declared", outputKindsSource: "declared", canvasRunnable: false, canvasUnavailableReason: "原输出冲突" } };
    const noMember: ModelDescriptor = { id: "gpt-image-2", name: "仅名称媒体信号", operations: [] };
    const source = connection([unknown, conflict]), models = [unknown, conflict, noMember];
    const before = JSON.stringify({ source, models }), result = project(source, models);
    expect(ids(result.all)).toEqual(models.map(model => model.id));
    expect(result.available).toEqual([]);
    expect(result.all[0]).toMatchObject({ keyMember: true, defaultVisible: false, disabledReason: "原接口尚未接通" });
    expect(result.all[1]).toMatchObject({ keyMember: true, defaultVisible: false, disabledReason: "原输出冲突" });
    expect(result.all[2]).toMatchObject({ keyMember: false, defaultVisible: false });
    expect(result.all[0]?.model.metadata?.priceLabel).toBe("¥0.20/张");
    expect(JSON.stringify({ source, models })).toBe(before);
  });
  it.each([undefined, null, []])("treats a malformed config as unknown identity without borrowing membership (%j)", config => {
    const complete = connection();
    const partial = { ...complete, config } as unknown as ModelInventoryConnection;
    const identity = modelInventoryIdentity(partial);
    expect(identity).not.toBe(modelInventoryIdentity(complete));
    const inventory = savedKeyModelInventory(partial, { identity, scanStatus: "live", complete: true, lastSuccessAt: at });
    expect(inventory).toEqual({ identity, scanStatus: "identity_unknown", keyModelIds: [], evidence: "none" });
    const projected = projectModelPicker({ connectionIdentity: identity, inventory, models: [row("member")],
      nodeType: "image-generation", hasImageInput: false, savedModelId: "member" });
    expect(projected.available).toEqual([]);
    expect(projected.selected?.id).toBe("member");
    expect(projected.all[0]?.disabledReason).toBeNull();
  });
  it("projects read/scope banners for a closed picker without evaluating any model contract", () => {
    const source = connection();
    const identity = modelInventoryIdentity(source), saved = savedKeyModelInventory(source);
    expect(modelInventoryBanner(identity, saved)).toBeNull();
    expect(modelInventoryBanner(identity, { ...saved, scanStatus: "failed" }))
      .toBe(`目录读取失败，显示的是 ${formatModelInventoryTime(at)} 读到的结果`);
    expect(modelInventoryBanner(identity, { ...saved, evidence: "none", scanStatus: "unauthorized" })).toContain("鉴权失败");
    expect(modelInventoryBanner(identity, { ...saved, evidence: "none", scanStatus: "empty" })).toContain("0 个型号");
    expect(modelInventoryBanner("changed-scope", saved)).toContain("尚无当前 Key");
    expect(source.config.modelScanStatus).toBe("live");
  });
  it("keeps exact Key descriptors and source order when public rows overlap, without mutating either source", () => {
    const models = [row("first"), row("second"), row("third")];
    const catalog = [row("first", [], { publicCatalogOnly: true }), row("catalog-extra", [], { publicCatalogOnly: true })];
    const before = structuredClone({ models, catalog });
    const result = project(connection(models), models, { publicModels: catalog });
    expect(ids(result.all)).toEqual(["first", "second", "third", "catalog-extra"]);
    expect(result.all[0]!.model).toBe(models[0]);
    expect(result.all.at(-1)!.model).toBe(catalog[1]);
    expect({ models, catalog }).toEqual(before);
    expect(project(connection(models), models).all.map(item => item.model)).toEqual(models);
  });

  it("keeps paid evidence distinct from protocol declarations, current membership and this operation", () => {
    const declared = row("declared-without-paid-proof", ["image.generate"], { canvasRunnable: true });
    const paidOtherOperation = row("paid-edit", ["image.edit"], { imageCapabilitiesVerifiedAt: at });
    const paidBlocked = row("paid-now-blocked", ["image.generate"], { canvasRunnable: false, imageCapabilitiesVerifiedAt: at });
    const paidNoMember = row("paid-without-current-membership", ["image.generate"], { imageCapabilitiesVerifiedAt: at });
    const members = [declared, paidOtherOperation, paidBlocked], models = [...members, paidNoMember];
    const before = structuredClone(models);
    const result = project(connection(members), models);
    expect(ids(result.available)).toEqual([declared.id]);
    expect(result.all.find(item => item.model.id === paidOtherOperation.id)?.operation.declaration).toBe("not_declared");
    expect(result.all.find(item => item.model.id === paidNoMember.id)?.keyMember).toBe(false);
    expect(declared.metadata?.imageCapabilitiesVerifiedAt).toBeUndefined();
    expect(models).toEqual(before);
  });

  it.each(operationDeclarationFixtures)("shares the operation decision for $supplier / $group / $model / $operation", sample => {
    const nodeType = sample.operation.startsWith("image.") ? "image-generation" : "video-generation";
    const model: ModelDescriptor = { ...row(sample.model, sample.declaredOperations, sample.metadata),
      outputKinds: [nodeType === "image-generation" ? "image" : "video"] };
    const source = connection([model]);
    const hasImageInput = ["image.edit", "video.image-to-video"].includes(sample.operation);
    const input = { connectionIdentity: modelInventoryIdentity(source), inventory: savedKeyModelInventory(source),
      models: [model], nodeType, hasImageInput, savedModelId: model.id };
    const before = structuredClone(model);
    const missing = projectModelPicker(input);
    expect(missing.available).toEqual([]);
    expect(missing.all).toHaveLength(1);
    expect(missing.all[0]).toMatchObject({ model, keyMember: true, operation: { operation: sample.operation, declaration: "not_declared" } });
    expect(missing.all[0]!.disabledReason).toBeTruthy();
    expect(missing.savedModelId).toBe(model.id);
    expect(ids(projectModelPicker({ ...input, hasImageInput: !hasImageInput }).available)).toEqual([model.id]);
    expect(model).toEqual(before);
  });

  it.each(["operation", "protocol"])("explains an empty default view when all read members are excluded by %s", reason => {
    const model = reason === "operation" ? row("edit-only", ["image.edit"])
      : row("existing-protocol-rule", ["image.generate"], { canvasRunnable: false });
    const result = project(connection([model]));
    expect(result.available).toEqual([]);
    expect(result.all[0]!.model).toBe(model);
    expect(result.banner).toBe("当前 Key 已读型号中，没有符合本次操作和现有接口条件的型号。可查看全部型号。");
  });
  it("does not treat a response-only projected supplier name/ID as a stored identity migration", () => {
    const raw = connection(); delete raw.config.supplierId;
    const projected = { ...raw, supplierIdentityProjected: true as const, config: { ...raw.config, supplierId: "inferred-display-owner", supplierName: "Display name" } };
    expect(modelInventoryIdentity(projected)).toBe(modelInventoryIdentity(raw));
    expect(modelInventoryIdentity({ ...projected, supplierIdentityProjected: undefined })).not.toBe(modelInventoryIdentity(raw));
  });
  it("keeps declared members before unknown, excluding exact operation gaps and existing protocol refusals", () => {
    const models = [row("unknown", []), row("generate"), row("edit", ["image.edit"]),
      row("inferred", ["image.generate"], { operationsSource: "inferred" }),
      row("blocked", ["image.generate"], { canvasRunnable: false, canvasUnavailableReason: "fixture protocol reason" })];
    const source = connection(models);
    expect(ids(project(source).available)).toEqual(["generate", "unknown", "inferred"]);
    expect(ids(project(source, models, { hasImageInput: true }).available)).toEqual(["edit", "unknown", "inferred"]);
    expect(project(source).all.find(item => item.model.id === "edit")?.operation.declaration).toBe("not_declared");
  });

  it("separates manual declarations and public rows from actual Key membership", () => {
    const member = row("member", ["image.generate"], { source: "manual" });
    const manual = row("manual", ["image.generate"], { source: "manual", canvasRunnable: true });
    const publicOnly = row("public", [], { publicCatalogOnly: true, canvasRunnable: false });
    const source = connection([member]);
    const result = project(source, [member, manual], { publicModels: [publicOnly, row("member", [])] });
    expect(ids(result.available)).toEqual(["member"]);
    expect(ids(result.all)).toEqual(["member", "manual", "public"]);
    expect(result.all[0]!.model).toBe(member);
    expect(result.all[1]).toMatchObject({ keyMember: false, disabledReason: null });
    expect(result.all[2]!.disabledReason).toBeTruthy();
  });

  it("respects explicit pipeline membership false even when scannedModelIds retained the row", () => {
    const source = connection([row("retained", ["image.generate"], { catalogMembershipVerified: false }),
      row("positive", ["image.generate"], { catalogMembershipVerified: true })]);
    expect(ids(project(source).available)).toEqual(["positive"]);
    expect(savedKeyModelInventory(source).keyModelIds).toEqual(["positive"]);
  });

  it.each(["failed", "stale"])("retains same-identity successful members after %s with the exact dated banner", scanStatus => {
    const source = connection();
    source.config.modelScanStatus = scanStatus;
    source.config.modelScanCheckedAt = "2026-11-16T10:01:00Z";
    const result = project(source);
    expect(ids(result.available)).toEqual(["member"]);
    expect(result.banner).toBe(`目录读取失败，显示的是 ${formatModelInventoryTime(at)} 读到的结果`);
  });

  it.each(["unauthorized", "empty"])("never lets later failed response override a confirmed %s", scanStatus => {
    const source = connection(); source.config.modelScanStatus = scanStatus;
    const result = project(source, undefined, { status: { identity: modelInventoryIdentity(source), scanStatus: "failed", source: "saved", lastSuccessAt: at } });
    expect(result.available).toEqual([]);
    expect(result.banner).not.toContain("目录读取失败，显示的是");
  });

  it("does not reuse local successful members when the API detects a changed scope in another window", () => {
    const source = connection();
    const result = project(source, undefined, { status: { identity: modelInventoryIdentity(source), scanStatus: "identity_changed" } });
    expect(result.available).toEqual([]);
    expect(result.all[0]!.disabledReason).toContain("连接身份已变化");
    expect(result.banner).toContain("未使用旧身份");
  });

  it("uses legacy success timestamps only for live/empty records, never manufactures success on failed records", () => {
    const source = connection(); delete source.config.modelScanLastSuccessAt;
    expect(ids(project(source).available)).toEqual(["member"]);
    source.config.modelScanStatus = "failed";
    expect(project(source).available).toEqual([]);
    source.config.modelScanLastSuccessAt = null;
    source.config.modelScanStatus = "live";
    expect(project(source).available).toEqual([]);
  });

  it("accepts positive partial members without treating missing IDs as removals", () => {
    const source = connection(); source.config.modelScanComplete = false;
    expect(ids(project(source).available)).toEqual(["member"]);
    expect(project(source).banner).toBe(`本次目录读取不完整（${formatModelInventoryTime(at)}），仅显示已有 Key 成员记录。`);
  });

  it("requires the newly accepted server-owned connection after success, not a metadata-only live response", () => {
    const source = connection(); source.config = resetConnectionInventory(source.config as never);
    const status = { identity: modelInventoryIdentity(source), scanStatus: "live", lastSuccessAt: at, checkedAt: at };
    expect(project(source, [row("new")], { status }).available).toEqual([]);
    const accepted = connection([row("new")]);
    expect(ids(project(accepted, undefined, { status }).available)).toEqual(["new"]);
  });

  it.each(["credentialEpoch", "supplierSourceId", "accountKeyId", "accountKeyGroupId", "baseUrl", "protocol", "directorProtocol"])("rejects a cached inventory from a different %s", field => {
    const source = connection();
    const inventory = savedKeyModelInventory(source);
    if (field === "credentialEpoch") source.credentialEpoch = "changed";
    else source.config[field] = "changed";
    const result = projectModelPicker({ connectionIdentity: modelInventoryIdentity(source), inventory,
      models: [row("member")], nodeType: "image-generation", hasImageInput: false });
    expect(result.available).toEqual([]);
  });

  it("keeps a saved ID without selecting the first candidate or changing source arrays", () => {
    const source = connection([row("other"), row("old", ["image.edit"])]);
    const before = JSON.stringify(source);
    const result = project(source, undefined, { savedModelId: "old" });
    expect(result).toMatchObject({ savedModelId: "old", retainedSelection: true, selected: { id: "old" } });
    const absent = project(source, undefined, { savedModelId: "missing" });
    expect(absent.selected).toBeUndefined();
    expect(absent.savedModelId).toBe("missing");
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each(["cli", "fake"])("does not invent Key evidence for local %s models; All retains their prior selection permission", provider => {
    const source = connection(); source.provider = provider; source.apiKeySet = false;
    const result = project(source);
    expect(result.available).toEqual([]);
    expect(result.all[0]!.disabledReason).toBeNull();
  });
});
