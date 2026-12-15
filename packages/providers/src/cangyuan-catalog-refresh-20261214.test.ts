import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cangyuanVideoModel, cangyuanVideoTransport } from "./cangyuan-video-contract.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { modelPriceAmount } from "./media-billing.js";

const docs = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-video-20261214.json", import.meta.url), "utf8")) as
  Record<string, { checkedAt: string; sha256: string; lastReviewed: string; fields: string[] }>;

describe("Cangyuan December 14 exact video documents", () => {
  it.each(Object.keys(docs))("uses the current fields for %s without granting catalog access", id => {
    const ref = docs[id]!;
    const model = cangyuanVideoModel({ id, name: id, operations: [], metadata: { canvasRunnable: false, videoFixedResolution: "old" } });
    expect(model.metadata).toMatchObject({ videoContractDocumentSha256: ref.sha256,
      videoContractSourceLastReviewed: ref.lastReviewed, cangyuanVideoContractCheckedAt: ref.checkedAt, canvasRunnable: false });
    expect(model.metadata?.videoFixedResolution).not.toBe("old");
    expect(cangyuanVideoTransport(id)?.submit?.mappings?.map(m => m.target)).toEqual(["/model", "/prompt", ...ref.fields.map(f => "/" + f)]);
    expect(model.parameters?.every(p => ref.fields.includes(p.key))).toBe(true);
  });

  it("allows only a verified video request price for SD16, keeping contradictory archived rows separate", () => {
    const model = "sd16-seedance-2.0";
    const raw = { model_name: model, billing_capability: "video", billing_mode: "tiered_expr", model_price: 6.5,
      billing_expr: 'tier("720p", n * 6.5)', enable_groups: ["VIDEO", "全模型-无claude/gpt"] };
    const opts = { group: "VIDEO", groupRatioKnown: true, multiplier: 1, currency: "CNY", supplierSiteUrl: "https://ai.cangyuansuanli.cn" };
    const q = cangyuanCatalogVideoPricing(raw, opts)!.pricing!;
    expect(q.billingUnit).toBe("request");
    expect(modelPriceAmount(q, { resolution: "720p", duration: 15 })).toBe(6.5);
    expect(modelPriceAmount(q, { resolution: "480p" })).toBeUndefined();
    expect(cangyuanCatalogVideoPricing(raw, { ...opts, group: "全模型-无claude/gpt", multiplier: .5 })?.pricing?.tiers?.[0]?.price).toBe(3.25);
    for (const change of [{ billing_capability: "image" }, { request_unit: "second" }, { model_price: 9 }, { model_name: model + "-fast" }])
      expect(cangyuanCatalogVideoPricing({ ...raw, ...change }, opts)?.pricing).toBeUndefined();
    expect(cangyuanCatalogVideoPricing(raw, { ...opts, groupRatioKnown: false })?.pricing).toBeUndefined();
  });
});
