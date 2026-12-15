import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyMiaowuVideoSchema, parseMiaowuVideoSchema } from "./miaowu-video-schema";
import { parseMiaowuImageSchema } from "./miaowu-image-schema";
const fixture = JSON.parse(readFileSync(new URL("./miaowu-native-20261028.fixture.json", import.meta.url), "utf8"));
describe("Miaowu all current same-Key native contracts", () => {
  it("reads all 25 actual schemas without restoring the four missing historical native entries", () => {
    expect(fixture.mediaModelIds).toHaveLength(25);
    for (const id of fixture.mediaModelIds) {
      const payload = fixture.schemas[id];
      expect(payload.id).toBe(id);
      expect(() => payload.type === "image" ? parseMiaowuImageSchema(id, payload) : parseMiaowuVideoSchema(id, payload)).not.toThrow();
    }
    expect(parseMiaowuVideoSchema("seedance-2.5-deal", fixture.schemas["seedance-2.5-deal"])).toMatchObject({ resolutions: ["720p"], minSeconds: 4, maxSeconds: 30,
      pricingDisplay: { groups: { default: { rules: [{ resolution: "720p", price: .55 }] } } } });
    expect(parseMiaowuVideoSchema("wan3.0-vedio-deal", fixture.schemas["wan3.0-vedio-deal"])).toMatchObject({ resolutions: ["480p"], minSeconds: 5, maxSeconds: 20 });
    expect(parseMiaowuVideoSchema("seedance-2.5-pro", fixture.schemas["seedance-2.5-pro"])).toMatchObject({ minSeconds: 10, maxSeconds: 30, maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10, maxPromptCharacters: 5000 });
    for (const id of ["doubao-seedance-2.0-noface", "doubao-seedance-2.5", "seedance-2.0-pro", "seedance-2.0-deal"]) expect(fixture.mediaModelIds).not.toContain(id);
  });
  it("retains unchanged output rates while publishing reference-video rates only to the exact group", () => {
    const id = "kling-omni-4.0", contract = parseMiaowuVideoSchema(id, fixture.schemas[id]);
    expect(contract).toMatchObject({ maxInputVideos: 5, pricingDisplay: { currency: "CNY", groups: { default: { unit: "per_second", rules: [{ resolution: "720p", price: .16 }, { resolution: "1080p", price: .25 }],
      videoInput: [{ resolution: "720p", price: .09 }, { resolution: "1080p", price: .15 }, { price: .09 }] } } } });
    const receipt = { id, sourceUrl: `https://api.miaowuai.store/v1/dream/model_schema?model=${id}`, checkedAt: fixture.checkedAt, status: "live" as const, contract };
    const base = { id, name: id, operations: ["video.generate" as const], outputKinds: ["video" as const], metadata: { marketplaceGroup: "default" } };
    const model = applyMiaowuVideoSchema(base, receipt);
    expect(model.pricing?.tiers).toMatchObject([{ price: .16 }, { price: .25 }]);
    expect(model.metadata?.miaowuInputVideoPricing).toMatchObject({ version: 1, modelId: id, group: "default", currency: "CNY", unit: "second", rules: contract.pricingDisplay!.groups.default!.videoInput });
    expect(applyMiaowuVideoSchema({ ...base, metadata: { marketplaceGroup: "vip" } }, receipt).metadata?.miaowuInputVideoPricing).toBeUndefined();
    const bad = structuredClone(fixture.schemas[id]); bad.pricing_display.groups.default.video_input[0].price = -1;
    const changed = parseMiaowuVideoSchema(id, bad);
    expect(changed.pricingDisplay?.groups.default).toMatchObject({ rules: [{ price: .16 }, { price: .25 }], videoInputInvalid: true });
  });
});
