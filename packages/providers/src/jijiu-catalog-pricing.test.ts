import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isJijiuCatalogSource, jijiuCatalogMediaPricing, JIJIU_PRICING_URL } from "./jijiu-catalog-pricing.js";
import { modelPriceAmount } from "./media-billing.js";
import { parseSupplierCatalog } from "./supplier-catalog.js";
import type { StructuredModelPricing } from "./contracts.js";

const frozen = JSON.parse(readFileSync(new URL("./fixtures/jijiu-billing-20261010.json", import.meta.url), "utf8")) as {
  data: Record<string, unknown>[]; group_ratio: Record<string, number>;
};
const source = "https://newapi.jijiucanvas.com";
const row = (id: string) => frozen.data.find(value => value.model_name === id)!;
const quote = (id: string, multiplier = 1) => jijiuCatalogMediaPricing(row(id), {
  supplierSiteUrl: source, group: (row(id).enable_groups as string[])[0]!, groupMultiplier: multiplier, checkedAt: "2026-10-10T00:00:00Z",
});
const day = new Date("2026-10-10T04:00:00Z");

describe("Jijiu official billing grammar and exact group identity", () => {
  it("accepts final published WAN prices only for a versioned, explicitly listed group without a ratio table", () => {
    const group = "视频WAN3";
    const offer = { model_name: "wan4.0-videos", tags: "视频模型", quota_type: 1, enable_groups: [group],
      billing_mode: "tiered_expr", billing_expr: 'u("resolution") == "480p" ? tier("480p", u("video_count") * 3) : u("resolution") == "720p" ? tier("720p", u("video_count") * 5) : tier("1080p", u("video_count") * 10.5)',
      billing_usage_schema: { resolution: { enum: ["480p", "720p", "1080p"] } } };
    const parse = (override: Record<string, unknown> = {}) => parseSupplierCatalog({
      pricing_version: "0123456789abcdef0123456789abcdef", usable_group: { [group]: group }, data: [offer], ...override,
    }, { supplierSiteUrl: source, currency: "CNY", checkedAt: "2026-12-14T23:28:15Z" }).groups.find(g => g.id === group)!.models[0]!;
    const current = parse();
    expect(current.metadata).toMatchObject({ officialCatalogPriceGroupVerified: true, jijiuPriceBasis: "published-group-price" });
    const cost = current.metadata!.officialCatalogPricing as StructuredModelPricing;
    expect(cost).toMatchObject({ billingUnit: "request", currency: "CNY", sourceUrl: JIJIU_PRICING_URL });
    expect(["480p", "720p", "1080p"].map(resolution => modelPriceAmount(cost, { resolution }))).toEqual([3, 5, 10.5]);
    for (const override of [{ group_ratio: { other: 1 } }, { group_ratio: {} }, { group_ratio: null },
      { pricing_version: "unknown" }, { usable_group: { [group]: "other" } }]) {
      expect(parse(override).metadata?.officialCatalogPricing).toBeUndefined();
    }
    expect(modelPriceAmount(parse({ group_ratio: { [group]: 0.5 } }).metadata!.officialCatalogPricing as StructuredModelPricing, { resolution: "720p" })).toBe(2.5);
    expect(parse({ data: [{ ...offer, display_status: "paused" }] }).metadata).toMatchObject({ canvasRunnable: false, supplierDisplayStatus: "paused" });
  });

  it("keeps the sole priced resolution distinct from the other resolutions in the 301010 guide", () => {
    const value = jijiuCatalogMediaPricing({
      model_name: "SD2.5特价301010线路一", tags: "视频模型", enable_groups: ["视频SD2.5"],
      billing_mode: "tiered_expr", billing_expr: 'tier("720p", u("video_count") * 6)',
      billing_usage_schema: { resolution: { enum: ["720p"] } },
    }, { supplierSiteUrl: source, group: "视频SD2.5", groupMultiplier: 1 });
    expect(modelPriceAmount(value!.pricing, { resolution: "720p" })).toBe(6);
    expect(modelPriceAmount(value!.pricing, { resolution: "480p" })).toBeUndefined();
    expect(modelPriceAmount(value!.pricing, { resolution: "1080p" })).toBeUndefined();
  });
  it("keeps the October 17 directory rates independent from conflicting prose and other similarly named lines", () => {
    const current = JSON.parse(readFileSync(new URL("./fixtures/jijiu-contract-update-20261017.json", import.meta.url), "utf8")) as typeof frozen;
    const expected = [
      ["稳定seedance-2.5全参D", "稳定满血视频模型", "second", "480p", .38],
      ["稳定seedance-2.5全参D", "稳定满血视频模型", "second", "720p", .85],
      ["稳定seedance-2.5参图参音F", "稳定满血视频模型", "second", "480p", .3],
      ["SD2.5特价30-10-10-线路四", "视频SD2.5", "request", "720p", 4.5],
      ["SD2.0fast900", "视频SD2.0", "request", "", 1.2],
    ] as const;
    for (const [id, group, unit, resolution, rate] of expected) {
      const raw = current.data.find(value => value.model_name === id)!;
      expect(raw.enable_groups, id).toEqual([group]);
      const parsed = jijiuCatalogMediaPricing(raw, { supplierSiteUrl: source, group, groupMultiplier: current.group_ratio[group], checkedAt: "2026-10-17" });
      expect(parsed?.pricing, id).toMatchObject({ currency: "CNY", billingUnit: unit, sourceUrl: JIJIU_PRICING_URL });
      expect(modelPriceAmount(parsed!.pricing, { resolution }, day), `${id} ${resolution}`).toBe(rate);
      const discounted = jijiuCatalogMediaPricing(raw, { supplierSiteUrl: source, group, groupMultiplier: .5 });
      expect(modelPriceAmount(discounted!.pricing, { resolution }, day), `${id} ${resolution} multiplier`).toBe(rate * .5);
      expect(jijiuCatalogMediaPricing(raw, { supplierSiteUrl: source, group: "different-line", groupMultiplier: 1 }), id).toBeUndefined();
    }
  });
  it("reads the October 12 directory's new exact IDs, changed rates and zero H3 rates", () => {
    const current = JSON.parse(readFileSync(new URL("./fixtures/jijiu-billing-20261012.json", import.meta.url), "utf8")) as typeof frozen;
    const expected: Record<string, { group: string; unit: string; rate: number; resolution?: string }> = {
      "SD2.5特价900线路一": { group: "视频SD2.5", unit: "request", rate: 1 },
      "SD2.5特价30-10线路二": { group: "视频SD2.5", unit: "request", rate: 1.3 },
      "SD2.5特价30-10-10-线路三": { group: "视频SD2.5", unit: "request", rate: 5.5 },
      "SD2.0fast稳定900D": { group: "视频SD2.0", unit: "request", rate: .9 },
      "SD2.0满血稳定933-线路二": { group: "视频SD2.0", unit: "second", rate: .2 },
      "MinimaxH3": { group: "视频-MnimaxH3", unit: "second", rate: 0, resolution: "1080p" },
      "Minimax漫剧优化版": { group: "视频-MnimaxH3", unit: "second", rate: 0, resolution: "4k-upscale" },
    };
    for (const [id, e] of Object.entries(expected)) {
      const raw = current.data.find(value => value.model_name === id)!;
      expect(raw.enable_groups).toEqual([e.group]);
      const parsed = jijiuCatalogMediaPricing(raw, { supplierSiteUrl: source, group: e.group, groupMultiplier: current.group_ratio[e.group], checkedAt: "2026-10-12" });
      expect(parsed?.pricing.billingUnit, id).toBe(e.unit);
      expect(modelPriceAmount(parsed!.pricing, { resolution: e.resolution }, day), id).toBe(e.rate);
    }
    for (const id of ["满血seedance-2.5全参C", "SD2.5特价30-10-10-线路一", "SD2.5特价30-10-10-线路二", "SD2.5特价30-10线路一", "SD2.0fast稳定903A", "SD2.0mini稳定903C"])
      expect(current.data.some(value => value.model_name === id), id).toBe(false);
  });
  it("keeps the October 10 historical rates of all 25 complete media IDs", () => {
    const expected: Record<string, { unit: "request" | "second"; prices: number | Record<string, number> }> = {
      "gemini-3.1-flash-image": { unit: "request", prices: .1 }, "gemini-nano-banana-2.1": { unit: "request", prices: .07 },
      "gemini-3-pro-image": { unit: "request", prices: .1 }, "gpt-image-2": { unit: "request", prices: .06 },
      "gpt-image-2.5": { unit: "request", prices: .06 }, "gpt-image-2.5-sunburst": { unit: "request", prices: .06 },
      "gpt-image-2-2K/4K": { unit: "request", prices: .1 }, "MinimaxH3特价版": { unit: "request", prices: .8 },
      "SD2.5特价30-10线路一": { unit: "request", prices: 1.5 }, "SD2.5特价30-10-10-线路一": { unit: "request", prices: 6 },
      "SD2.5特价30-10-10-线路二": { unit: "request", prices: 6 }, "SD2.0mini稳定900B": { unit: "request", prices: 1.5 },
      "SD2.0mini稳定903C": { unit: "request", prices: .6 }, "SD2.0满血稳定933-线路一": { unit: "request", prices: 2.6 },
      "SD2.0fast稳定903A": { unit: "request", prices: 1 }, "满血seedance-2.5全参A": { unit: "request", prices: { "480p": 12, "720p": 16, "1080p": 22 } },
      "wan3.0-video": { unit: "second", prices: { "480p": .2, "720p": .25, "1080p": .3 } },
      "wan3.0-video-prime": { unit: "second", prices: { "480p": .24, "720p": .29, "1080p": .34 } },
      "MinimaxH3": { unit: "second", prices: { "480p": .05, "768p": .09, "1080p": .14, "2k-upscale": .14, "4k-upscale": .17 } },
      "Minimax漫剧优化版": { unit: "second", prices: { "480p": .05, "768p": .15, "1080p": .15, "2k-upscale": .22, "4k-upscale": .25 } },
      "满血seedance-2.5全参B": { unit: "second", prices: { "480p": .5, "720p": .7 } },
      "稳定seedance-2.5全参E": { unit: "second", prices: { "480p": .25, "720p": .45 } },
      "稳定seedance-2.5全参D": { unit: "second", prices: .4 }, "稳定seedance-2.5参图参音F": { unit: "second", prices: .4 },
      "SD2.0满血稳定933-线路二": { unit: "second", prices: .19 },
    };
    expect(Object.keys(expected)).toHaveLength(25);
    for (const [id, value] of Object.entries(expected)) {
      const pricing = quote(id)!.pricing;
      expect(pricing.billingUnit, id).toBe(value.unit);
      const tiers = typeof value.prices === "number" ? { "": value.prices } : value.prices;
      for (const [resolution, price] of Object.entries(tiers)) expect(modelPriceAmount(pricing, { resolution }, day), `${id} ${resolution}`).toBe(price);
    }
  });
  it("parses every official media row without token placeholders or currency conversion", () => {
    const media = frozen.data.filter(value => (value.tags as string)?.includes("视频模型") || (value.tags as string)?.includes("图片模型"));
    expect(media).toHaveLength(25);
    for (const value of media) {
      for (const group of value.enable_groups as string[]) {
        const result = jijiuCatalogMediaPricing(value, { supplierSiteUrl: source, group, groupMultiplier: Number(frozen.group_ratio[group]) });
        if (group === "vip") { expect(result).toBeUndefined(); continue; }
        expect(result, `${String(value.model_name)} / ${group}`).toBeDefined();
        expect(result?.pricing).toMatchObject({ currency: "CNY", confidence: "exact", sourceUrl: JIJIU_PRICING_URL });
        expect(result?.priceLabel).not.toMatch(/Token|输入|输出|USD/iu);
      }
    }
    const catalog = parseSupplierCatalog(frozen, { supplierSiteUrl: source, checkedAt: "2026-10-10", currency: "USD", multiplier: 7 });
    for (const group of catalog.groups) for (const model of group.models.filter(model => ["image", "video"].includes(model.capability ?? ""))) {
      if (group.id === "vip") expect(model.metadata?.jijiuCatalogPricingIncomplete).toBe(true);
      else expect(model.metadata?.officialCatalogPricing).toMatchObject({ currency: "CNY", sourceUrl: JIJIU_PRICING_URL });
    }
    expect(quote("gpt-image-2", .5)?.pricing.tiers?.[0]?.price).toBe(.03);
  });

  it("keeps fixed requests distinct from output seconds, including the current 0.8-yuan special price", () => {
    expect(quote("MinimaxH3特价版")?.pricing).toMatchObject({ kind: "per-request", billingUnit: "request", unitAmount: .8 });
    expect(quote("SD2.5特价30-10-10-线路一", .5)?.pricing).toMatchObject({ billingUnit: "request", unitAmount: 3 });
    const task = quote("满血seedance-2.5全参A")!.pricing;
    expect(task.billingUnit).toBe("request");
    expect(modelPriceAmount(task, { resolution: "720p", seconds: 10 }, day)).toBe(16);
    const seconds = quote("满血seedance-2.5全参B", .5)!.pricing;
    expect(seconds.billingUnit).toBe("second");
    expect(modelPriceAmount(seconds, { resolution: "720p" }, day)).toBe(.35);
    expect(quote("稳定seedance-2.5参图参音F")?.pricing).toMatchObject({ billingUnit: "second", tiers: [{ price: .4 }] });
  });

  it("requires the historical resolution tariff to match and never assigns its final else to an invalid value", () => {
    const pricing = quote("wan3.0-video")!.pricing;
    expect(modelPriceAmount(pricing, { resolution: "480p" }, day)).toBe(.2);
    expect(modelPriceAmount(pricing, { resolution: "720p" }, day)).toBe(.25);
    expect(modelPriceAmount(pricing, { resolution: "1080p" }, day)).toBe(.3);
    expect(modelPriceAmount(pricing, {}, day)).toBeUndefined();
    expect(modelPriceAmount(pricing, { resolution: "9999p" }, day)).toBeUndefined();
    const raw = row("wan3.0-video"), options = { supplierSiteUrl: source, group: "视频WAN3", groupMultiplier: 1 };
    expect(jijiuCatalogMediaPricing({ ...raw, billing_usage_schema: {} }, options)).toBeUndefined();
    expect(jijiuCatalogMediaPricing({ ...raw, billing_usage_schema: { resolution: { enum: ["480p", "720p", "1080p", "4k"] } } }, options)).toBeUndefined();
    expect(jijiuCatalogMediaPricing({ ...raw, billing_usage_schema: { resolution: { enum: ["480p", "720p", "720p", "1080p"] } } }, options)).toBeUndefined();
  });

  it.each([
    ["09:59:59", 1], ["10:00:00", .9], ["13:59:59", .9], ["14:00:00", .7], ["15:59:59", .7], ["16:00:00", 1],
  ])("applies documented Shanghai boundary %s using the clock only", (utc, multiplier) => {
    const pricing = quote("MinimaxH3")!.pricing;
    expect(modelPriceAmount(pricing, { resolution: "768p", hour: 12, timeZone: "UTC" }, new Date(`2026-10-10T${utc}Z`))).toBe(Number((.09 * Number(multiplier)).toPrecision(12)));
  });

  it("matches the official 22:30 example and the separate animation discount", () => {
    const at = new Date("2026-10-10T14:30:00Z");
    expect(Number((modelPriceAmount(quote("MinimaxH3")!.pricing, { resolution: "768p" }, at)! * 5).toPrecision(12))).toBe(.315);
    expect(modelPriceAmount(quote("Minimax漫剧优化版")!.pricing, { resolution: "768p" }, at)).toBe(.09);
    expect(quote("MinimaxH3")?.priceLabel).toContain("以提交时刻为准");
    expect(modelPriceAmount(quote("MinimaxH3")!.pricing, { resolution: "768p" }, new Date("invalid"))).toBeUndefined();
  });

  it("rejects malformed schedules rather than silently quoting the undiscounted amount", () => {
    const pricing = quote("MinimaxH3")!.pricing;
    for (const invalid of [{ startHour: 22, endHour: 18 }, { multiplier: NaN }, { timeZone: "UTC" }]) {
      const next = { ...pricing, timeMultipliers: [{ ...pricing.timeMultipliers![0], ...invalid }] } as StructuredModelPricing;
      expect(modelPriceAmount(next, { resolution: "768p" }, day)).toBeUndefined();
    }
    for (const schedule of [null, [null], "Shanghai"]) expect(modelPriceAmount({ ...pricing, timeMultipliers: schedule } as unknown as StructuredModelPricing, { resolution: "768p" }, day)).toBeUndefined();
  });

  it("rejects unknown expressions without eval or a misleading model_price fallback", () => {
    const raw = row("gpt-image-2"), options = { supplierSiteUrl: source, group: "default", groupMultiplier: 1 };
    for (const expression of ['globalThis.process.exit(1)', 'tier("base", fixed(1)); alert(1)', 'tier("base", fixed(-1))',
      'tier("base", u("tokens")*0.1)', 'tier("base", fixed(1)) * 2', 'tier("base", fixed(1e99))', 'x'.repeat(4097)]) {
      expect(jijiuCatalogMediaPricing({ ...raw, quota_type: 1, model_price: 100, billing_mode: "tiered_expr", billing_expr: expression }, options)).toBeUndefined();
    }
    const timed = row("MinimaxH3");
    expect(jijiuCatalogMediaPricing({ ...timed, model_name: "another-alias" }, { ...options, group: "视频-MnimaxH3" })).toBeUndefined();
  });

  it("requires the exact supplier and actual group ratio, and never treats chat expressions as media", () => {
    expect(isJijiuCatalogSource(`${source}/v1/`)).toBe(true);
    for (const site of ["http://newapi.jijiucanvas.com", `${source}.example`, `${source}/proxy`, `${source}?key=x`, "https://x@newapi.jijiucanvas.com"]) {
      expect(isJijiuCatalogSource(site)).toBe(false);
      expect(jijiuCatalogMediaPricing(row("gpt-image-2"), { supplierSiteUrl: site, group: "default", groupMultiplier: 1 })).toBeUndefined();
    }
    for (const groupMultiplier of [NaN, Infinity, -1]) expect(quote("gpt-image-2", groupMultiplier)).toBeUndefined();
    expect(jijiuCatalogMediaPricing(row("gpt-image-2"), { supplierSiteUrl: source, group: "other", groupMultiplier: 1 })).toBeUndefined();
    for (const value of frozen.data.filter(value => !(value.tags as string)?.includes("图片模型") && !(value.tags as string)?.includes("视频模型"))) {
      expect(jijiuCatalogMediaPricing(value, { supplierSiteUrl: source, group: (value.enable_groups as string[])[0]!, groupMultiplier: 1 })).toBeUndefined();
    }
  });
});
