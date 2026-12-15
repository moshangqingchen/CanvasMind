import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTk1688Marketplace } from "./tk1688-catalog.js";
import { isTk1688VideoModel } from "./tk1688-video-contract.js";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/tk1688-grok-directory-20261111.json", import.meta.url), "utf8"));

describe("Tk exact Grok directory and separately evidenced contracts", () => {
  it("preserves three merchant identities/rates, with generic Images for images and video pending", () => {
    const models = parseTk1688Marketplace(fixture.marketplace, undefined, { checkedAt: fixture.sampledAt }).models;
    expect(models).toHaveLength(6);
    for (const row of fixture.marketplace.data.items) {
      const merchant = models.find(model => model.id === row.alias)!;
      const video = row.base_model === "grok-imagine-video";
      expect(merchant.outputKinds).toContain(video ? "video" : "image");
      if (video) {
        expect(merchant.operations).toEqual([]);expect(merchant.parameters).toBeUndefined();
        expect(merchant.metadata).toMatchObject({ tk1688ContractPending: true, protocol: "unknown", endpointTypes: [], canvasRunnable: false, catalogCapability: "video" });
      } else {
        expect(merchant.operations).toEqual(["image.generate", "image.edit"]);
        expect(merchant.parameters?.find(p => p.key === "n")).toMatchObject({ min: 1, max: 128 });
        expect(merchant.parameters?.find(p => p.key === "quality")).toBeUndefined();
        expect(merchant.metadata).toMatchObject({ tk1688GrokImageContract: "2026-11-11", canvasRunnable: true, tk1688MerchantId: 229 });
      }
      expect(merchant.pricing).toMatchObject({ currency: "CNY", kind: video ? "per-second" : "per-request", billingUnit: video ? "second" : "request" });
      expect(merchant.pricing!.unitAmount).toBeCloseTo(row.input_price_usd * fixture.marketplace.data.fx_rate_cny_per_usd, 9);
      const smart = models.find(model => model.id === row.base_model)!;
      expect(smart.metadata).toMatchObject({ tk1688Routing: "smart", canvasRunnable: !video, protocol: video ? "unknown" : "openai-images" });
      if (video) { expect(smart.operations).toEqual([]);expect(smart.parameters).toBeUndefined(); }
      else expect(smart.parameters?.find(p => p.key === "n")?.max).toBe(128);
      if (video) expect(smart.pricing).toMatchObject({ kind: "per-second", billingUnit: "second" });
    }
    expect(isTk1688VideoModel("grok-imagine-video@s229c825")).toBe(false);
  });
  it("keeps public offers separate from exact current-Key permission and does not generalize per-second text or another merchant", () => {
    const denied = parseTk1688Marketplace(fixture.marketplace, undefined, { keyModelIds: ["unrelated"], accountModelIds: [] });
    expect(denied.models).toEqual([]);
    const row = fixture.marketplace.data.items.find((row: { base_model: string }) => row.base_model === "grok-imagine-video");
    for (const changed of [{ supplier_id: 230, alias: "grok-imagine-video@s230c825" }, { base_model: "unrelated-text", alias: "unrelated-text@s229c825" }]) {
      expect(parseTk1688Marketplace({ success: true, data: { total: 1, items: [{ ...row, ...changed }] } }).models).toEqual([]);
    }
  });
});
