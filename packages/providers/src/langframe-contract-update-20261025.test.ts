import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLangframeCatalog, langframeModelsForKey } from "./langframe-catalog.js";
import { langframeConnector } from "./langframe.js";
import { modelPriceAmount } from "./media-billing.js";
const frozen = JSON.parse(readFileSync(new URL("./fixtures/langframe-catalog-20261025.json", import.meta.url), "utf8"));
const catalog = parseLangframeCatalog(frozen, { checkedAt: "2026-10-26T03:49:56.422Z" });
const find = (id: string) => catalog.models.find(m => m.id === id)!;
describe("Langframe October25 exact dynamic directory", () => {
  it.each(["kling-v4-SVIP-支持真人", "SD2.5-M9-1080P-支持真人", "SD2.5-M9-满参支持人脸", "sd-2.0-1080P支持真人933带c2pa", "sd-2.0-4k支持真人933带c2pa", "11111111111111", "sd-2.0-M 支持真人933"])("accepts public exact ID %s without a hardcoded model list", id => {
    expect(catalog.complete).toBe(true); expect(find(id).operations).toContain("video.generate");
    expect(find(id).metadata?.langframeCallName).toBe(id);
    expect(langframeModelsForKey(catalog.groups, [], [id]).map(m => m.id)).toEqual([id]);
    expect(langframeConnector("video").submit?.path).toBe("/v1/videos");
  });
  it("keeps new enums and upstream protocol metadata without rewriting the public transport", () => {
    for (const id of ["SD2.5-X-满参支持人脸", "SD2.5-C-满参支持人脸", "SD2.5-M-满参支持人脸"]) expect(find(id).parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual(Array.from({ length: 27 }, (_, i) => i + 4));
    expect(find("SD-2.5-M8支持真人满血").metadata?.langframeRequestFormat).toBe("onmi-video");
    expect(find("11111111111111").parameters?.find(p => p.key === "duration")?.options?.map(o => o.value)).toEqual([13,14,15]);
    expect(find("11111111111111").metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("5–15")]));
  });
  it("keeps the existing5.9 tariff when the supplier corrects its stale4.5 prose", () => {
    const model = find("SD2.5-M-满参支持人脸");
    expect(model.description).toContain("5.9"); expect(modelPriceAmount(model.pricing!, { resolution: "720P" })).toBe(5.9);
    expect(model.metadata?.langframeCatalogConflicts).toBeUndefined();
    const stale = structuredClone(frozen);
    stale.groups.flatMap((g: {models: {name: string; desc: string}[]}) => g.models).find((m: {name: string}) => m.name === model.id).desc = "30图10视频10音频参考，时长4-30秒，4.5一条720p";
    const before = parseLangframeCatalog(stale, { checkedAt: "2026-10-22" }).models.find(m => m.id === model.id)!;
    expect(modelPriceAmount(before.pricing!, { resolution: "720P" })).toBe(5.9);
    expect(before.metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("目录计费字段5.9")]));
  });
});
