import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogPipelineState, ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { discoverSupplierCatalog, selectModelQuote, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
const guards = vi.hoisted(() => ({ implicit: vi.fn(() => { throw new Error("Unexpected ambient access"); }), endpoint: vi.fn(async () => undefined) }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(),
  assertSafeProviderEndpoint: guards.endpoint, providerFetch: guards.implicit }));
vi.mock("./supplier-site-session", () => ({ openSupplierSiteSession: guards.implicit, supplierSiteLoginCacheIdentity: vi.fn() }));
vi.mock("./supplier-service", () => ({ getSupplierRecord: guards.implicit }));
import { collectCatalogReadTask } from "./catalog-read-task";
import { catalogConnectionScopes, catalogReadItem } from "./catalog-source-plan";
import { projectCatalogOffers } from "./catalog-offer-projection";

const wire = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/secure-catalog-wire-20261026.json", import.meta.url), "utf8")) as {
  siteUrl: string; reads: Array<{ url: string; sampledAt: string; httpStatus: number; payload: unknown }>;
};
const at = "2026-10-26T06:24:13.864Z";
afterEach(() => { vi.unstubAllGlobals(); });

describe("Secure scan followed by resumable account refresh", () => {
  it("uses current same-group pro alias prices without pricing unlisted lite and flash variants", () => {
    const ids = ["gemini-3-pro-image-preview", "nano-banana-2-lite", "gemini-2.5-flash-image-preview"];
    const site = "https://token.secure-skill.com";
    const catalog: SupplierCatalogDiscovery = { kind: "sub2api", status: "live", complete: true, checkedAt: at, groups: [
      { id: "banana-全系列", label: "banana-全系列", source: "catalog", supplierGroupId: "33", models: [{
        id: "nano-banana-pro", name: "nano-banana-pro", capability: "image", priceLabel: "¥0.07/张",
        metadata: { secureSkillCatalogPricing: { billingUnit: "image", currency: "CNY", kind: "per-image", unitAmount: .07, checkedAt: at,
          sourceUrl: site + "/api/v1/pricing/channels", confidence: "exact" } } }] },
      { id: "banana-pro统一价格", label: "banana-pro统一价格", source: "catalog", supplierGroupId: "43", models: [],
        details: { source: "key-groups", description: "banana-pro统一价格，0.05元/张分组", referencePrice: "0.05元/张分组" } },
    ] };
    for (const group of catalog.groups) {
      const quoted = applySupplierCatalogPrices(ids.map(id => ({ id, name: id, operations: ["image.generate"] })),
        group.id, catalog, site, { supplierGroupId: group.supplierGroupId });
      expect(selectModelQuote(quoted[0]!, { resolution: "1K" }).amount).toBe(group.supplierGroupId === "33" ? .07 : .05);
      expect(quoted.slice(1).every(m => !m.pricing)).toBe(true);
      expect(quoted.map(m => m.id)).toEqual(ids);
    }
  });
  it("retains all exact-group supported models and tariffs after the later group-options task", async () => {
    vi.stubGlobal("fetch", guards.implicit);
    const transport = vi.fn<typeof fetch>(async input => {
      const row = wire.reads.find(row => row.url === String(input));
      return row ? Response.json(row.payload, { status: row.httpStatus }) : Response.json({}, { status: 404 });
    });
    const catalog = await discoverSupplierCatalog({ siteUrl: wire.siteUrl, apiUrl: wire.siteUrl, kind: "sub2api" }, transport);
    const supplier: SupplierRecord = { id: "secure-fixture", supplierKey: "secure", name: "Secure fixture", siteUrl: wire.siteUrl,
      apiUrl: wire.siteUrl, kind: "auto", scanStatus: "live", catalog: { groups: catalog.groups }, createdAt: at, updatedAt: at,
      state: { version: 1, revision: 1, visibility: "visible", sourceId: "secure-source", fingerprint: "fixture", history: [] } };
    const connection: ProviderConnectionRecord = { id: "existing-group4-key", name: "Existing group 4", provider: "openai", createdAt: at, updatedAt: at,
      config: { baseUrl: wire.siteUrl, supplierId: supplier.id, supplierSourceId: "secure-source", accountKeyGroupId: "4", accountKeyGroup: "adobe-image2-mid" } };
    const scope = catalogConnectionScopes(connection, supplier);
    const spec = catalogReadItem("supplier:sub2api-groups:site-account", `${wire.siteUrl}/api/v1/groups/available`, "catalog-offer", scope.account, scope.apply);
    const context = { runId: "refresh-fixture", observationCycleId: "refresh-1", identityEpoch: "fixture-epoch", dispatchSeq: 1 };
    const { observation } = await collectCatalogReadTask({ spec }, connection, supplier, [],
      { enabled: true, apiKey: "unused-fixture-key", context, now: () => at, fetchFor: () => transport });
    expect(observation.receipt.coverage).toMatchObject({ domain: "group-options", exhaustive: false,
      groupIdentities: expect.arrayContaining(["site-id:4", "site-id:65"]) });
    const pipeline: CatalogPipelineState = { schemaVersion: 1, supplierId: supplier.id, identityEpoch: context.identityEpoch, nextDispatchSeq: 2, sources: {}, entries: {} };
    const before = structuredClone(supplier), originalConnection = structuredClone(connection);
    const projected = projectCatalogOffers(pipeline, supplier, observation, "daily", at);
    for (const group of catalog.groups) {
      const patch = projected.groups.find(patch => patch.kind === "fields" && patch.groupId === `site-id:${group.supplierGroupId}`);
      if (patch?.kind === "fields" && patch.fields?.set.models) {
        expect(patch.fields.set.models.map(model => model.id)).toEqual(group.models.map(model => model.id));
        for (const model of patch.fields.set.models) expect(model.metadata?.secureSkillCatalogPricing).toEqual(
          group.models.find(row => row.id === model.id)?.metadata?.secureSkillCatalogPricing);
      }
    }
    const adobe = projected.groups.find(patch => patch.kind === "fields" && patch.groupId === "site-id:4");
    const az = projected.groups.find(patch => patch.kind === "fields" && patch.groupId === "site-id:65");
    expect(adobe?.kind === "fields" && adobe.fields?.set.models?.[0]?.metadata?.secureSkillCatalogPricing).toMatchObject({ tiers: [{ price: .07 }, { price: .07 }, { price: .07 }] });
    expect(az?.kind === "fields" && az.fields?.set.models?.map(model => model.id)).toEqual(["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]);
    expect(projected.state.some(row => row.key.startsWith("offer-prices:"))).toBe(false);
    expect(supplier).toEqual(before);expect(connection).toEqual(originalConnection);
    expect(guards.implicit).not.toHaveBeenCalled();
  });
});
