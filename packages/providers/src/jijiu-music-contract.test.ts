import { describe, expect, it } from "vitest";
import { isJijiuMusicRequest, jijiuMusicCatalogPricing, normalizeJijiuMusicResponse } from "./jijiu-music-contract.js";

describe("historical Jijiu music result and price compatibility", () => {
  it("keeps full model, origin, group and the existing key scope distinct", () => {
    expect(isJijiuMusicRequest("suno-v6-mini", "https://newapi.jijiucanvas.com/v1", "音频音乐生成模型")).toBe(true);
    for (const base of ["https://newapi.jijiucanvas.com.invalid", "https://other.invalid", "https://newapi.jijiucanvas.com/v1/private"])
      expect(isJijiuMusicRequest("suno-v6-mini", base)).toBe(false);
    expect(isJijiuMusicRequest("suno", "https://newapi.jijiucanvas.com")).toBe(false);
    expect(isJijiuMusicRequest("suno-v6-mini", "https://newapi.jijiucanvas.com", "default")).toBe(false);
  });
  it("preserves original two-result payload and uses Markdown links only as a documented fallback", () => {
    const source = { id: "chat-reply", data: [{ url: "https://media.example/one.m4a" }, { audio_url: "https://media.example/two.m4a" }], choices: [{ message: { content: "[irrelevant](https://media.example/extra.m4a)" } }] };
    expect(normalizeJijiuMusicResponse(source)).toEqual({ ...source, jijiuMusicOutputs: [{ url: "https://media.example/one.m4a" }, { url: "https://media.example/two.m4a" }] });
    expect(source).not.toHaveProperty("jijiuMusicOutputs");
    const markdown = { choices: [{ message: { content: "[版本一](https://media.example/one.m4a)\n[版本二](https://media.example/two.m4a)" } }] };
    expect(normalizeJijiuMusicResponse(markdown)).toMatchObject({ jijiuMusicOutputs: [{ url: "https://media.example/one.m4a" }, { url: "https://media.example/two.m4a" }] });
    expect(normalizeJijiuMusicResponse({ choices: [{ message: { content: "还没有结果" } }] })).toMatchObject({ jijiuMusicOutputs: [] });
  });
  it("reads historical prices using the exact group and row", () => {
    const row = { model_name: "suno-v6-mini", quota_type: 1, model_price: .8, enable_groups: ["音频音乐生成模型"] };
    expect(jijiuMusicCatalogPricing(row, "音频音乐生成模型", 2, "2026-10-28")).toMatchObject({ unitAmount: 1.6, billingUnit: "request", currency: "CNY" });
    expect(jijiuMusicCatalogPricing(row, "default", 1, "2026-10-28")).toBeUndefined();
  });
});
