import { expect, it } from "vitest";
import { parseLangframeCatalog } from "@super-canvas/providers/langframe-catalog";
import { miaowuPriceContext } from "./miaowu-price-context";
import { modelEstimatedCost } from "./model-display";
import { modelPickerPriceData } from "./model-picker-data";

it.each([["second", "input-plus-output", "2.32 CNY"], ["request", "request-plus-input", "6.77 CNY"]])(
  "uses original linked video seconds for Langframe %s charges", (billingMode, videoSecondsBilling, cost) => {
    const model = parseLangframeCatalog({ ok: true, groups: [{ name: "视频", type: "video", models: [{
      name: "happywan-wan4-prime-VIP条", resolutions: ["720P"], durations: [5], billingMode, videoSecondsBilling,
      secPrices: { 720: .29 }, requestPrices: { 720: 5.9 }, referenceVideoSecPrices: { 720: .29 },
    }] }] }, { checkedAt: "2026-12-13T04:19:01Z" }).models[0]!;
    const params = { resolution: "720P", duration: 5 };
    const assets = [{ id: "a", kind: "video" }, { id: "b", kind: "video" }, { id: "c", kind: "image" }];
    const quote = (seconds: Record<string, number>) =>
      modelEstimatedCost(model, { ...params, ...miaowuPriceContext(model, params, assets, seconds) });
    expect(quote({ a: 1, b: 2 })).toBe(cost);
    expect(quote({ a: 1 })).toBeUndefined();
    expect(modelPickerPriceData(model)).toContain("另计参考视频");
  });
