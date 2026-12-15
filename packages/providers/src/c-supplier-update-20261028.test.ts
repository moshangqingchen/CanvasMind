import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSupplierCatalog, discoverSupplierCatalog } from "./supplier-catalog.js";
import { scanProviderModelCatalog } from "./model-catalog.js";
import { parseTk1688Marketplace } from "./tk1688-catalog.js";
const frozen = JSON.parse(readFileSync(new URL("./fixtures/c-group-updates-20261028.json", import.meta.url), "utf8"));
const jijiu = JSON.parse(readFileSync(new URL("./fixtures/jijiu-contract-update-20261028.json", import.meta.url), "utf8"));

describe("C supplier October28 scope and dynamic inventory integration", () => {
  it("classifies the exact Suno row as music and keeps current per-request group pricing", () => {
    const catalog = parseSupplierCatalog(jijiu, { supplierSiteUrl: "https://newapi.jijiucanvas.com", checkedAt: "2026-10-28" });
    const group = catalog.groups.find(g => g.id === "音频音乐生成模型")!, music = group.models.find(m => m.id === "suno-v6-mini")!;
    expect(music).toMatchObject({ capability: "music", protocol: "chat-completions", outputKinds: ["audio"], metadata: {
      officialCatalogPricing: { currency: "CNY", billingUnit: "request", unitAmount: .8 }, officialCatalogPriceGroupVerified: true,
    } });
    expect(group.models.some(m => m.id === "Lyria-3pro音频音乐" || m.id === "Lyria-3.5音频音乐")).toBe(false);
    const row = { data: [{ id: "suno-v6-mini", supported_endpoint_types: ["openai"] }] };
    const scan = scanProviderModelCatalog(row, { baseUrl: "https://newapi.jijiucanvas.com/v1", modelGroup: group.id });
    expect(scan.models[0]).toMatchObject({ operations: ["music.generate"], outputKinds: ["audio"], metadata: { canvasRunnable: false } });
    expect(scan.models[0]?.metadata?.jijiuMusicSynchronous).toBeUndefined();
    expect(scanProviderModelCatalog(row, { baseUrl: "https://other.invalid", modelGroup: group.id }).models[0]?.metadata?.jijiuMusicSynchronous).toBeUndefined();
    expect(scanProviderModelCatalog(row, { baseUrl: "https://newapi.jijiucanvas.com", modelGroup: "default" }).models[0]?.metadata?.jijiuMusicSynchronous).toBeUndefined();
  });
  it("keeps official stable Synora group identities and does not invent a Key or full model for new128", async () => {
    const result = await discoverSupplierCatalog({ siteUrl: "https://synoralink.com", kind: "sub2api" }, async url => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/v1/groups/available") return Response.json(frozen.synoraGroups);
      if (path === "/api/v1/channels/available") return Response.json({ code: 0, data: [] });
      return Response.json({}, { status: 404 });
    });
    expect(result.groups.find(g => g.supplierGroupId === "126")).toMatchObject({ id: "国模", details: { rateMultiplier: .15 } });
    expect(result.groups.find(g => g.supplierGroupId === "128")).toMatchObject({ id: "2.5全参", models: [], details: { imagePrices: [{ resolution: "1K", amount: .12 }, { resolution: "2K", amount: .12 }, { resolution: "4K", amount: .12 }] } });
    expect(result.groups.some(g => g.supplierGroupId === "127")).toBe(false);
  });
  it("recognizes new Hang106 without changing the other applications or retained group bindings", async () => {
    const result = await discoverSupplierCatalog({ siteUrl: "https://api.hangzhale.com", kind: "sub2api" }, async url => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/v1/groups/available") return Response.json(frozen.hangGroups);
      if (path === "/api/v1/channels/available") return Response.json({ code: 0, data: [] });
      return Response.json({}, { status: 404 });
    });
    expect(result.groups.find(g => g.supplierGroupId === "106")).toMatchObject({ id: "deepseek" });
    expect(result.groups.find(g => g.supplierGroupId === "21")).toBeDefined();
    expect(result.groups.some(g => g.supplierGroupId === "44")).toBe(false);
  });
  it("retains exact marketplace aliases and original USD prices independently of generic Key base IDs", () => {
    const parsed = parseTk1688Marketplace(frozen.tkMarket, frozen.tkStatus);
    for (const row of frozen.tkMarket.data.items) {
      const model = parsed.models.find(m => m.id === row.alias)!;
      expect(model).toBeDefined();
      expect(model.metadata?.tk1688OriginalPricing).toMatchObject({ currency: "USD", unitAmount: row.input_price_usd });
      expect(model.id).toContain("@");
    }
    expect(parsed.models.some(m => m.id === "gpt-image-2@s1c672")).toBe(true);
    expect(parsed.models.some(m => m.id === "gpt-image-2.5-sunburst@s37c307")).toBe(true);
  });
});
