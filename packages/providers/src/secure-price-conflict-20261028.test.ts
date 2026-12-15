import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { discoverSupplierCatalog, parseSupplierPricingChannels } from "./supplier-catalog.js";

const wire = JSON.parse(readFileSync(new URL("./fixtures/secure-price-conflict-20261028.json", import.meta.url), "utf8")) as {
  siteUrl: string; checkedAt: string;
  reads: Array<{ url: string; httpStatus: number; payload: unknown }>;
};
const page = wire.reads.find(row => row.url.endsWith("/pricing/channels"))!;
const assertConflict = (model: { id: string; priceLabel?: string; metadata?: Readonly<Record<string, unknown>> }) => {
  expect(model.id).toBe("gpt-image-2");
  expect(model.priceLabel).toBe("价格存在冲突，待确认");
  expect(model.metadata).toMatchObject({ supplierPriceConflict: true, priceStatus: "conflict" });
  expect(model.metadata?.secureSkillCatalogPricing).toBeUndefined();
  expect(model.metadata?.officialCatalogPricing).toBeUndefined();
  const alternatives = model.metadata?.supplierPriceAlternatives as Array<Record<string, unknown>>;
  expect(alternatives).toHaveLength(2);
  expect(alternatives.every(row => row.modelId === "gpt-image-2" && row.supplierGroupId === "4" && row.sourceUrl === page.url && row.rawCurrency === null)).toBe(true);
  expect(alternatives.some(row => row.rawAmount === .1)).toBe(true);
  expect(alternatives.some(row => Array.isArray(row.values) && row.values.length === 3 && row.values.every((value: { rawAmount?: unknown }) => value.rawAmount === .07))).toBe(true);
  expect(alternatives.every(row => typeof row.label === "string" && typeof row.fieldPath === "string")).toBe(true);
};

describe("Secure stable4 current captured conflicting price sources", () => {
  it("does not choose the stale group amount or the newer model amount as a task quote", () => {
    const groups = parseSupplierPricingChannels(page.payload, "CNY", { supplierSiteUrl: wire.siteUrl, sourceUrl: page.url, checkedAt: wire.checkedAt });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.supplierGroupId).toBe("4");
    expect(groups[0]?.models).toHaveLength(1);
    assertConflict(groups[0]!.models[0]!);
  });
  it("preserves both exact field sources when duplicate channel groups merge", () => {
    const payload = structuredClone(page.payload) as { data: unknown[] };
    payload.data.push(structuredClone(payload.data[0]));
    const groups = parseSupplierPricingChannels(payload, "CNY", { supplierSiteUrl: wire.siteUrl, sourceUrl: page.url, checkedAt: wire.checkedAt });
    expect(groups).toHaveLength(1);
    assertConflict(groups[0]!.models[0]!);
  });
  it("keeps the same conflict on a fresh read and a rescan without account writes", async () => {
    const transport = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url === `${wire.siteUrl}/api/v1/model-plaza`) return Response.json({ message: "Model plaza is not enabled" }, { status: 404 });
      const row = wire.reads.find(row => row.url === url);
      if (!row) throw new Error(`Unexpected read-only fixture request: ${url}`);
      return Response.json(row.payload, { status: row.httpStatus });
    });
    for (let i = 0; i < 2; i++) {
      const result = await discoverSupplierCatalog({ siteUrl: wire.siteUrl, apiUrl: wire.siteUrl, kind: "sub2api" }, transport);
      expect(result).toMatchObject({ status: "live", complete: true });
      const group = result.groups.find(group => group.supplierGroupId === "4")!;
      expect(group.details?.description).toContain("0.1元一张");
      expect(group.details?.imagePrices?.map(row => row.amount)).toEqual([.07, .07, .07]);
      assertConflict(group.models[0]!);
    }
    expect(transport.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });
});
