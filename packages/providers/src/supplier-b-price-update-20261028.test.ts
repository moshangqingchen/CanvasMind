import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { discoverSupplierCatalog } from "./supplier-catalog.js";
import { miaowuCatalogMediaPricing } from "./miaowu-catalog-pricing.js";
const fixtures = JSON.parse(readFileSync(new URL("./fixtures/supplier-b-price-update-20261028.json", import.meta.url), "utf8"));
const miaowu = fixtures.find((v: { supplier: string }) => v.supplier === "喵呜 API");
describe("B suppliers current official prices, free captured-wire discovery", () => {
  it.each(["辰途 API", "FriModel", "赛博阿飞 API"])("discovers %s fresh group prices without account Key operations", async name => {
    const f = fixtures.find((v: { supplier: string }) => v.supplier === name), siteUrl = new URL(f.source.url).origin;
    const reads: string[] = [];
    const result = await discoverSupplierCatalog({ kind: "newapi", siteUrl, apiUrl: siteUrl }, async (url, init) => {
      expect(init?.method ?? "GET").toBe("GET"); const path = new URL(String(url)).pathname; reads.push(path);
      if (path === "/api/pricing") return Response.json(f.pricing);
      if (path === "/api/status") return Response.json(f.status);
      if (path === "/api/user/self/groups") return Response.json({ data: Object.fromEntries(Object.entries(f.pricing.group_ratio).map(([id, ratio]) => [id, { ratio }])) });
      return Response.json({ success: true, data: {} });
    });
    expect(result.status).toBe("live"); expect(reads).toContain("/api/pricing"); expect(reads.some(path => /token|\/keys/u.test(path))).toBe(false);
    const group = (id: string) => result.groups.find(g => g.id === id)!;
    const model = (g: string, id: string) => group(g).models.find(m => m.id === id)!;
    if (name === "辰途 API") {
      expect(f.pricing.group_ratio).toMatchObject({ "image2.5全参": 2.95, "低价Adobe生图": 1.5 });
      for (const id of ["gpt-image-2-4k", "gpt-image-2-2k", "gpt-image-2-1k", "gpt-image-2自由传参"]) {
        expect(model("image2.5全参", id).priceLabel).toBe("¥0.118/请求"); expect(model("低价Adobe生图", id).priceLabel).toBe("¥0.06/请求");
      }
      expect(model("image2.5全参", "gpt-image-2.5-flare").priceLabel).toBe("¥0.11328/请求");
      expect(model("image2.5全参", "gpt-image-2.5-sunburst").priceLabel).toBe("¥0.1416/请求");
      expect(group("低价Adobe生图").models.some(m => m.id === "gpt-image-2")).toBe(false);
    } else if (name === "FriModel") {
      expect(f.status.data.quota_display_type).toBe("USD");
      for (const g of ["codex_image", "gpt_image_web"]) for (const id of ["gpt-image-2.5", "gpt-image-2-w"]) expect(model(g, id).priceLabel).toBe("$0.006/请求");
      expect(model("gpt_image_adobe2", "gpt-image-2.5-sunburst-adobe").priceLabel).toBe("$0.11475/请求");
    } else {
      expect(model("图片视频模型综合分组", "grok-imagine-image").priceLabel).toBe("$0.5/请求");
      expect(model("图片视频模型综合分组", "grok-imagine-image-quality").priceLabel).toBe("$0.65/请求");
    }
  });
  it("keeps Miaowu's base output tariff and separate input-video group conversion", () => {
    const row = miaowu.pricing.data.find((r: { model_name: string }) => r.model_name === "kling-omni-4.0");
    const parsed = miaowuCatalogMediaPricing(row, { supplierSiteUrl: "https://api.miaowuai.store", currency: "CNY", multiplier: 7, group: "default", checkedAt: miaowu.checkedAt })!;
    expect(parsed.pricing.tiers).toMatchObject([{ price: .16 }, { price: .25 }]);
    expect(parsed.inputVideoPricing).toMatchObject({ group: "default", modelId: row.model_name, currency: "CNY", rules: [{ resolution: "720p", price: .09 }, { resolution: "1080p", price: .15 }, { price: .09 }] });
    const other = miaowuCatalogMediaPricing(row, { supplierSiteUrl: "https://api.miaowuai.store", currency: "CNY", multiplier: 3.5, group: "not-in-row" });
    expect(other?.inputVideoPricing?.status).toBe("invalid");
  });
});
