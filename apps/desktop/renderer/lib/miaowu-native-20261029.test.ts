import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyMiaowuVideoSchema, parseMiaowuVideoSchema } from "./miaowu-video-schema";
import { parseMiaowuImageSchema } from "./miaowu-image-schema";
const fixture = JSON.parse(readFileSync(new URL("./miaowu-native-20261029.fixture.json", import.meta.url), "utf8"));
describe("Miaowu 29 October current same-Key native contracts", () => {
  it("reads the 26 returned schemas including restored IDs without reviving absent models", () => {
    expect(fixture.mediaModelIds).toHaveLength(26);
    for (const id of fixture.mediaModelIds) {
      const payload = fixture.schemas[id];
      expect(payload.id).toBe(id);
      expect(() => payload.type === "image" ? parseMiaowuImageSchema(id, payload) : parseMiaowuVideoSchema(id, payload)).not.toThrow();
    }
    for (const id of ["kling-omni-4.0", "wan3.0-video"]) expect(fixture.mediaModelIds).not.toContain(id);
    expect(parseMiaowuVideoSchema("seedance-2.0-mini-deal", fixture.schemas["seedance-2.0-mini-deal"])).toMatchObject({ resolutions: ["480p", "720p"], minSeconds: 4, maxSeconds: 15, maxInputVideos: 0, maxPromptCharacters: 2000 });
    expect(parseMiaowuVideoSchema("doubao-seedance-2.0-noface", fixture.schemas["doubao-seedance-2.0-noface"]).durations).toEqual(expect.arrayContaining([5, 10, 15]));
  });
  it("applies 720p's stricter 12-second limit without reducing 480p or multiplying per-call prices", () => {
    const id = "seedance-2.0-fast-deal", contract = parseMiaowuVideoSchema(id, fixture.schemas[id]);
    expect(contract).toMatchObject({ resolutions: ["480p", "720p"], minSeconds: 5, maxSeconds: 15, durationByResolution: { "720p": { min: 5, max: 12 } } });
    const model = applyMiaowuVideoSchema({ id, name: id, operations: ["video.generate"], outputKinds: ["video"], metadata: { marketplaceGroup: "default" } }, { id, sourceUrl: `https://api.miaowuai.store/v1/dream/model_schema?model=${id}`, checkedAt: fixture.checkedAt, status: "live", contract });
    expect(model.parameters?.find(p => p.key === "duration")).toMatchObject({ min: 5, max: 15, constraints: [{ when: [{ parameter: "resolution", values: ["720p"] }], min: 5, max: 12 }] });
    expect(model.pricing?.billingUnit).toBe("request");
    expect(model.pricing?.tiers).toMatchObject([{ price: 1.5 }, { price: 2.5 }]);
    expect(parseMiaowuVideoSchema("wan3.0-vedio-deal", fixture.schemas["wan3.0-vedio-deal"])).toMatchObject({ resolutions: ["720p"], minSeconds: 5, maxSeconds: 30 });
  });
  it("retains the exact image schema's fixed sizes and sunburst's ratio exclusions", () => {
    for (const id of ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]) expect(parseMiaowuImageSchema(id, fixture.schemas[id]).resolutions).toEqual(["2K"]);
    expect(parseMiaowuImageSchema("seedream-5-0-pro", fixture.schemas["seedream-5-0-pro"]).resolutions).toEqual(["1080p"]);
    expect(parseMiaowuImageSchema("gpt-image-2.5-sunburst", fixture.schemas["gpt-image-2.5-sunburst"]).ratios).not.toContain("1:1");
  });
});
