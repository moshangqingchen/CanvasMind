import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyMikotoGroup16PriceEvidence } from "./mikoto-group-price-conflict.js";
import { parseSupplierPricingChannels } from "./supplier-catalog.js";

const wire = JSON.parse(readFileSync(new URL("./fixtures/mikoto-group-price-conflict-20261029.json", import.meta.url), "utf8"));
const context = () => ({ siteUrl: wire.siteUrl, checkedAt: wire.checkedAt,
  groupPayload: structuredClone(wire.groups), channelPayload: structuredClone(wire.channels) });
const groups = () => parseSupplierPricingChannels(wire.channels, undefined, { supplierSiteUrl: wire.siteUrl,
  checkedAt: wire.checkedAt, sourceUrl: `${wire.siteUrl}/api/v1/channels/available` });

describe("Mikoto exact group16 price evidence", () => {
  it("preserves original field semantics while removing an automatic exact quote", () => {
    const old = groups(), before = structuredClone(old), result = applyMikotoGroup16PriceEvidence(old, context());
    const model = result[0]!.models[0]!;
    expect(model.priceLabel).toContain("分组说明 0.07/张（币种未注明）");
    expect(model.metadata).toMatchObject({ supplierPriceConflict: true, priceStatus: "conflict",
      mikotoGroupPriceEvidence: { supplierGroupId: "16", modelId: "gpt-image-2", groupDescription: wire.groups.data[0].description,
        rawChannelPricing: { per_request_price: .08, image_output_price: .00003, input_price: .000005 },
        groupCurrency: null } });
    expect(model.metadata?.officialCatalogPricing).toBeUndefined();
    expect(model.metadata?.supplierPriceAlternatives).toMatchObject([
      { rawAmount: .07, rawCurrency: null, sourceUrl: `${wire.siteUrl}/api/v1/groups/available`, checkedAt: wire.checkedAt },
      { rawAmount: .08, rawCurrency: null, sourceUrl: `${wire.siteUrl}/api/v1/channels/available`, checkedAt: wire.checkedAt },
    ]);
    expect(old).toEqual(before);
    expect(applyMikotoGroup16PriceEvidence(result, context())).toEqual(result);
  });
  it.each(["other-site", "missing-groups", "missing-channels", "duplicate-group", "ambiguous-channel", "other-model", "intervals", "peak", "non-matching-description", "stale-group", "stale-model"])(
    "does not borrow incomplete or unrelated evidence: %s", kind => {
      const current = groups(), input = context();
      if (kind === "other-site") input.siteUrl = "https://other.test";
      if (kind === "missing-groups") input.groupPayload.data = [];
      if (kind === "missing-channels") input.channelPayload.data = [];
      if (kind === "duplicate-group") input.groupPayload.data.push(structuredClone(input.groupPayload.data[0]));
      if (kind === "ambiguous-channel") input.channelPayload.data.push(structuredClone(input.channelPayload.data[0]));
      if (kind === "other-model") input.channelPayload.data[0].platforms[0].supported_models[0].name = "gpt-image-2.5";
      if (kind === "intervals") input.channelPayload.data[0].platforms[0].supported_models[0].pricing.intervals = [{ per_request_price: .08 }];
      if (kind === "peak") input.channelPayload.data[0].platforms[0].groups[0].peak_rate_enabled = true;
      if (kind === "non-matching-description") input.groupPayload.data[0].description = "其他型号0.07一张";
      if (kind === "stale-group") current[0]!.details = { source: "key-groups", stale: true };
      if (kind === "stale-model") current[0]!.models[0]!.metadata = { ...current[0]!.models[0]!.metadata, supplierCatalogModelStale: true };
      expect(applyMikotoGroup16PriceEvidence(current, input)).toEqual(current);
    },
  );
});
