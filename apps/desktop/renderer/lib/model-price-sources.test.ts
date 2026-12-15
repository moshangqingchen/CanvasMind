import { describe, expect, it, vi } from "vitest";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";
import { withGroupDeclaration, jijiuDefaultIds, modelPriceNote } from "./model-price-sources";
import { applyCatalogPriceSources, jijiuDirectoryReference, mikotoChargeReference, withAccountPriceReference } from "./catalog-price-sources";
import { modelPickerPriceCompact, modelPickerPriceData } from "./model-picker-data";
import { modelPriceEvidenceRows } from "./model-price-evidence";
import { createNodeParameterQuote } from "./node-parameter-quote";
import { catalogHasPrice } from "./supplier-catalog-price-merge";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import type { CatalogReadObservation } from "./catalog-read-contracts";
vi.mock("./supplier-site-session", () => ({}));
vi.mock("./supplier-service", () => ({}));

const at = "2026-12-15T00:00:00Z", older = "2026-12-10T00:00:00Z";
const mikoto = "https://api.mikoto.vip", secure = "https://token.secure-skill.com", jijiu = "https://newapi.jijiucanvas.com";
const model = (id: string): ModelDescriptor => ({ id, name: id, operations: ["image.generate", "image.edit"],
  metadata: { catalogMembershipVerified: true, priceStatus: "unpublished", priceLabel: "价格未公布", priceCheckedAt: older } });
type Group = SupplierCatalogDiscovery["groups"][number];
const group = (id: string, gid: string, description: string): Group => ({ id, label: id, supplierGroupId: gid, source: "catalog",
  models: [], details: { source: "key-groups", description, imagePrices: ["1K", "2K", "4K"].map(resolution => ({ resolution, amount: .05 })) } });
const gem = group("gemini生图", "28", "nano-banana-2.1 0.065/张\ngemini-nano-banana-3 0.085一张 最多4k\ngemini-nano-banana-3-8k 0.15一张\n1k2k4k一个价");
const uniform = group("banana-pro统一价格", "43", "banana-pro统一价格，0.05元/张分组");
function fixture(siteUrl: string, name: string, gid?: string) {
  const s: SupplierRecord = { id: "supplier", supplierKey: "test", name: "fixture", siteUrl, apiUrl: siteUrl,
    kind: "auto", scanStatus: "live", catalog: { groups: [] }, createdAt: at, updatedAt: at,
    state: { version: 1, revision: 1, visibility: "visible", sourceId: "source", fingerprint: "fixture", history: [] } };
  const c: ProviderConnectionRecord = { id: "connection", name, provider: "openai", createdAt: at, updatedAt: at,
    config: { baseUrl: siteUrl, supplierId: s.id, supplierSourceId: "source", accountKeyId: "fixture", modelGroup: name,
      accountKeyGroupId: gid, accountKeyGroup: name, scannedModelIds: jijiuDefaultIds } };
  return { c, s };
}
const section = (g: Group): SupplierCatalogDiscovery => ({ status: "live", complete: true, kind: "sub2api", checkedAt: at, groups: [g] });

describe("exact group declarations", () => {
  it("reads full IDs even when the supplier returns a description with zero model rows", () => {
    const rows = ["gemini-nano-banana-3", "gemini-nano-banana-3-8k"].map(model);
    const priced = applySupplierCatalogPrices(rows, gem.id, section(gem), mikoto, { supplierGroupId: "28" });
    for (const [index, expected] of ["0.085/张", "0.15/张"].entries()) {
      const item = priced[index]!;
      expect(modelPickerPriceCompact(item)).toContain(expected);
      expect(modelPriceEvidenceRows(item)[0]?.amount).toContain(item.id);
      expect(createNodeParameterQuote(item, {}, "image.generate").referencePrice).toContain(expected);
      expect(item.pricing).toBeUndefined();
      expect(item.operations).toEqual(rows[index]!.operations);
    }
  });
  it("does not lend shared, partial, stale, ambiguous, or suffix-only amounts", () => {
    const m = model("gemini-nano-banana-3");
    for (const g of [{ ...gem, supplierGroupId: "39" }, { ...gem, details: { ...gem.details!, stale: true } },
      group(gem.id, "28", "gemini-nano-banana-3-8k 0.15一张"), group(gem.id, "28", gem.details!.description + "\ngemini-nano-banana-3 0.12一张 最多4K")]) {
      expect(withGroupDeclaration(m, mikoto, g, at)).toBe(m);
    }
    expect(withGroupDeclaration(model("gemini-nano-banana-2.1"), mikoto, gem, at).metadata?.priceDeclaration).toBeUndefined();
    expect(withGroupDeclaration(m, mikoto + ".invalid", gem, at)).toBe(m);
    const manual = { ...m, metadata: { priceSource: "manual", priceLabel: "$3/张" } };
    expect(withGroupDeclaration(manual, mikoto, gem, at)).toBe(manual);
  });
  it("requires the explicit uniform declaration and matching 1K/2K/4K prices; does not grant access", () => {
    const lite = model("nano-banana-2-lite"), preview = { ...model("gemini-2.5-flash-image-preview"), operations: [], metadata: { canvasRunnable: false } };
    const priced = withGroupDeclaration(lite, secure, uniform, at);
    expect(createNodeParameterQuote(priced, { image_size: "1K", n: 2 }, "image.generate").displayCost).toContain("0.1 CNY");
    expect(createNodeParameterQuote(priced, { image_size: "8K" }, "image.generate").estimate).toBeUndefined();
    const dormant = withGroupDeclaration(preview, secure, uniform, at);
    expect(modelPickerPriceCompact(dormant)).toContain("0.05");
    expect(dormant.operations).toEqual([]);
    expect(dormant.metadata?.canvasRunnable).toBe(false);
    expect(dormant.pricing).toBeUndefined();
    for (const g of [{ ...uniform, supplierGroupId: "33" }, { ...uniform, details: { ...uniform.details!, imagePrices: [] } },
      { ...uniform, details: { ...uniform.details!, rateMultiplier: 2 } }, group(uniform.id, "43", "banana-pro统一价格，0.06元/张分组")]) {
      expect(withGroupDeclaration(lite, secure, g, at)).toBe(lite);
    }
  });
});

describe("separate observations", () => {
  it("aggregates only matched 4K single-image receipts and keeps generation and edits separate", () => {
    const { c, s } = fixture(mikoto, "生图（2k4k 高质量）", "39");
    const m = model("gpt-image-2.6-sunburst");
    const entry = { hasRequest: true, sameKey: true, requestDigest: "a".repeat(64), created_at: older, group_id: 39, model: m.id,
      inbound_endpoint: "/v1/images/generations", image_count: 1, image_size: "4K", image_input_size: "3840x2160", billing_mode: "image", actual_cost: .12 };
    const input = { checkedAt: at, complete: true, rows: [entry, { ...entry, requestDigest: "b".repeat(64), inbound_endpoint: "/v1/images/edits" },
      { ...entry, sameKey: false }, { ...entry, image_count: 2 }, { ...entry, image_size: "1K" }, { ...entry, group_id: 38 },
      { ...entry, model: "gpt-image-2.6-flare" }] };
    const ref = mikotoChargeReference(c, s, m, input);
    const observed = withAccountPriceReference(c, s, m, ref);
    expect(modelPickerPriceData(observed)).toBe("4K 实扣 $0.12/张");
    expect(modelPriceNote(observed, "image.edit")?.hint).not.toContain("生成");
    expect(modelPriceNote(observed, "image.generate")?.hint).not.toContain("编辑");
    expect(createNodeParameterQuote(observed, { n: 3 }, "image.edit").displayCost).toBe("—");
    expect(catalogHasPrice(observed, true)).toBe(false);
    expect(JSON.stringify(observed)).not.toContain(entry.requestDigest);
    expect(mikotoChargeReference(c, s, m, { ...input, rows: [entry, entry] })).toBeUndefined();
    const refreshed = applyCatalogPriceSources({ ...c, config: { ...c.config, modelCatalogModels: [observed] } }, s, [m], [],
      { identityEpoch: "1", observationCycleId: "2", observedAt: at })[0]!;
    expect(modelPickerPriceCompact(refreshed)).toBe("4K 实扣 $0.12/张");
    c.config.accountKeyId = "different";
    expect(withAccountPriceReference(c, s, observed, ref).metadata?.accountPriceReference).toBeUndefined();
  });
  it("links an account directory as a non-billable note only for an unambiguous, unrestricted identity", () => {
    const { c, s } = fixture(jijiu, "视频-MnimaxH3"), m = model("gpt-image-2.6");
    const def: Group = { id: "default", label: "default", source: "catalog", models: jijiuDefaultIds.map(id => ({
      id, name: id, capability: "image", priceLabel: "按次", metadata: { officialCatalogPricing: { kind: "tiered", billingUnit: "request",
        tiers: [{ dimension: "fixed", price: .06 }], checkedAt: at, currency: "CNY", confidence: "exact", sourceUrl: jijiu + "/api/pricing" } } })) };
    const proof = { verifiedAt: at, tokenGroup: "", accountGroup: "default", matchedKey: true, restricted: false };
    const ref = jijiuDirectoryReference(c, s, m, [def], proof);
    const current = withAccountPriceReference(c, s, m, ref);
    expect(modelPickerPriceCompact(current)).toContain("default 参考 · 1K ¥0.06/请求");
    expect(catalogHasPrice(current)).toBe(false);
    expect(current.pricing).toBeUndefined();
    expect(c.config.modelGroup).toBe("视频-MnimaxH3");
    for (const p of [{ ...proof, restricted: true }, { ...proof, matchedKey: false }, { ...proof, tokenGroup: "other" }])
      expect(jijiuDirectoryReference(c, s, m, [def], p)).toBeUndefined();
    expect(jijiuDirectoryReference(c, s, m, [def, { ...def, id: "other" }], proof)).toBeUndefined();
    expect(modelPriceNote({ ...current, id: "gpt-image-2.6-sunburst" })).toBeUndefined();
    c.config.scannedModelIds = ["gpt-image-2.6"];
    expect(withAccountPriceReference(c, s, current, ref).metadata?.accountPriceReference).toBeUndefined();
  });
  it("keeps both source amounts visible while excluding a contradiction from estimates", () => {
    const m = { ...model("doubao-seedream-5-5-x"), metadata: { priceLabel: "—", supplierPriceConflict: true,
      priceCheckedAt: at, priceStatus: "conflict", supplierPriceGroup: "IMAGE", supplierPriceAlternatives: [
        { sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", model_price: .19, billing_expr: 'tier("default", n * 0.3)' }] } };
    expect(modelPickerPriceData(m)).toContain("基础 ¥0.19 · 公式 ¥0.30/张");
    expect(modelPriceEvidenceRows(m)[0]?.scope).toContain("billing_expr");
    expect(createNodeParameterQuote(m, {}, "image.generate").displayCost).toBe("—");
    expect(catalogHasPrice(m)).toBe(false);
    expect(modelPickerPriceCompact({ ...m, id: "doubao-seedream-5-5" })).toBe("—");
  });
  it("reads all three plaza tiers without attributing a final cost to a Token conflict", () => {
    const m = { ...model("gpt-image-2.6-flare"), metadata: { supplierPriceConflict: true, priceCheckedAt: at, supplierPriceGroupId: "18",
      supplierPriceAlternatives: [{ sourceUrl: "https://api.eaheng.com/api/v1/model-plaza", rawCurrency: "USD",
        values: ["1K", "2K", "4K"].map(resolution => ({ resolution, rawAmount: 1.8 })) },
      { sourceUrl: "https://api.eaheng.com/api/v1/groups/available", text: "按 Token 计费" }] } };
    expect(modelPickerPriceCompact(m)).toBe("分档 $1.80 · Token 冲突");
    expect(modelPriceEvidenceRows(m).filter(r => r.amount.startsWith("1.8"))).toHaveLength(3);
    expect(modelPriceEvidenceRows(m)).toHaveLength(4);
    const precise = structuredClone(m);
    precise.metadata.supplierPriceAlternatives[0]!.values![0]!.rawAmount = .134;
    expect(modelPickerPriceCompact(precise)).toBe("分档 $0.134–$1.80 · Token 冲突");
    expect(createNodeParameterQuote(m, { n: 2 }).estimate).toBeUndefined();
    expect(modelPriceNote({ ...m, metadata: { ...m.metadata, supplierPriceGroupId: "19" } })).toBeUndefined();
  });
});

it("projects a group price only from a current successful same-account receipt and keeps its sample time across an unrelated read", () => {
  const { c, s } = fixture(mikoto, gem.id, "28"), scopes = catalogConnectionScopes(c, s);
  const spec = catalogReadItem("supplier:sub2api-groups:site-account", mikoto + "/api/v1/groups/available", "catalog-offer", scopes.account, scopes.apply);
  const context = { identityEpoch: "epoch", observationCycleId: "cycle", observedAt: at };
  const observation = { receipt: { spec, status: "succeeded", complete: true, checkedAt: older, freshness: "live",
    context: { ...context, dispatchSeq: 2, runId: "run" } }, facts: { supplierGroups: [gem] } } as unknown as CatalogReadObservation;
  const row = model("gemini-nano-banana-3");
  const price = applyCatalogPriceSources(c, s, [row], [observation], context)[0]!;
  expect(price.metadata?.priceCheckedAt).toBe(older);
  expect(modelPickerPriceData(price)).toContain("0.085/张");
  expect(applyCatalogPriceSources(c, s, [row], [observation], { ...context, identityEpoch: "changed" })[0]).toEqual(row);
  c.config.modelCatalogModels = [price];
  const retained = applyCatalogPriceSources(c, s, [row], [], context)[0]!;
  expect(retained.metadata?.priceCheckedAt).toBe(older);
  expect(modelPickerPriceData(retained)).toContain("0.085/张");
  const failed = { ...observation, receipt: { ...observation.receipt, status: "failed" as const, checkedAt: at,
    context: { ...observation.receipt.context, dispatchSeq: 3 } } };
  const partial = applyCatalogPriceSources(c, s, [row], [observation, failed], context)[0]!;
  expect(partial.metadata?.priceStatus).toBe("partial");
  expect(partial.metadata?.priceCheckedAt).toBe(older);
});
