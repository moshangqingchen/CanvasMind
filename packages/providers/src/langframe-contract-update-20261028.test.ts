import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLangframeCatalog, langframeModelsForKey } from "./langframe-catalog.js";
import { langframeConnector, langframeParameters } from "./langframe.js";
import { modelPriceAmount } from "./media-billing.js";
const frozen = JSON.parse(readFileSync(new URL("./fixtures/langframe-catalog-20261028.json", import.meta.url), "utf8"));
const catalog = parseLangframeCatalog(frozen, { checkedAt: "2026-10-28T06:12:12.993Z" });
const find = (id: string) => catalog.models.find(m => m.id === id)!;
const added = ["SD2.5测试下游10-0-0", "SD2.5-VIP支持真人720p", "SD2.5-M9-满参支持人脸-720/条", "sd2.0-B-900--原生真人", "sd2.0-B-933--原生真人", "SD-2.5-（官渠）支持真人满血", "SD-2.5-S支持真人满血"];

describe("Langframe October28 current directory contracts", () => {
  it.each(added)("retains exact ID/group/source for %s without alias or protocol substitution", id => {
    expect(catalog.complete).toBe(true);
    expect(find(id).operations).toContain("video.generate");
    expect(find(id).metadata).toMatchObject({ langframeCallName: id, protocol: "openai-videos", langframeSubmitPath: "/v1/videos", langframePollPath: "/v1/videos/tasks/{id}" });
    expect(langframeModelsForKey(catalog.groups, [], [id]).map(m => m.id)).toEqual([id]);
    expect(langframeConnector("video").submit?.path).toBe("/v1/videos");
  });
  it("refreshes duration enums while retaining explicit prose conflicts and saved values", () => {
    for (const id of ["SD2.5-X-满参支持人脸", "SD2.5-C-满参支持人脸", "SD2.5-M-满参支持人脸"]) {
      expect(find(id).parameters?.find(p => p.key === "duration")?.options?.map(x => x.value)).toEqual(Array.from({ length: 21 }, (_, i) => i + 10));
      expect(find(id).metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("10–30")]));
    }
    const request = { connectionId: "offline", operation: "video.generate" as const, prompt: "offline", model: "SD2.5-X-满参支持人脸", idempotencyKey: "offline", parameters: { duration: 4, resolution: "720P" } };
    expect(langframeParameters(request).duration).toBe(4);
    expect(request.parameters.duration).toBe(4);
    expect(find("SD2.5测试下游10-0-0").metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("4–30")]));
  });
  it("uses structured group tariffs rather than prose prices or another reference branch", () => {
    const m = find("SD-2.5-（官渠）支持真人满血");
    expect(modelPriceAmount(m.pricing!, { resolution: "720P", hasReferenceVideo: false })).toBe(.79);
    expect(modelPriceAmount(m.pricing!, { resolution: "720P", hasReferenceVideo: true })).toBe(.99);
    expect(modelPriceAmount(find("SD2.5-M-满参支持人脸").pricing!, {})).toBe(5.9);
    const conflict = structuredClone(frozen);
    conflict.groups.flatMap((g: { models: { name: string; desc: string }[] }) => g.models).find((m: { name: string }) => m.name === "SD2.5-M-满参支持人脸").desc = "30图10视频10音频参考，4.9一条720p";
    const contradictory = parseLangframeCatalog(conflict, { checkedAt: "offline" }).models.find(m => m.id === "SD2.5-M-满参支持人脸")!;
    expect(modelPriceAmount(contradictory.pricing!, {})).toBe(5.9);
    expect(contradictory.metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([expect.stringContaining("目录计费字段5.9")]));
    expect(find("SD2.5-M9-满参支持人脸-720/条").limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 });
  });
});
