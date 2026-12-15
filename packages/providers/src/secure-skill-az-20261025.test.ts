import { describe, expect, it, vi } from "vitest";
import { secureSkillCatalogPricing } from "./secure-skill-catalog-pricing.js";
import { applySecureSkillImageCapabilities, secureSkillImageParameterIssues } from "./secure-skill-image-contract.js";
import { modelPriceAmount } from "./media-billing.js";
import { OpenAIImageAdapter } from "./openai.js";
import { StaticConnectionResolver } from "./credentials.js";
import { normalizeImageEditingParameters } from "./image-editing-capabilities.js";

const config = { baseUrl: "https://token.secure-skill.com", accountKeyGroupId: "65", modelGroup: "gpt-image-2.5-4.3x" };
const model = { id: "gpt-image-2.5-flare", name: "Flare", operations: ["image.generate"] as const };

describe("Secure AZ group65 full parameters and distinct token components", () => {
  it("imports only this exact group's own token components, applies its multiplier once and never quotes per image", () => {
    const row = { name: model.id, pricing: { billing_mode: "token", input_price: .000005, output_price: null, image_input_price: .000008, image_output_price: .00003, intervals: [] } };
    const options = { supplierSiteUrl: config.baseUrl, multiplier: 4.3, group: { id: 65, rate_multiplier: 4.3 }, checkedAt: "2026-10-26T03:50:00Z" };
    const priced = secureSkillCatalogPricing(row, options)!;
    expect(priced.pricing).toMatchObject({ kind: "token", currency: "CNY" });
    expect(priced.pricing.tiers?.map(t => t.price)).toEqual([21.5, 34.4, 129]);
    expect(modelPriceAmount(priced.pricing, {})).toBeUndefined();
    expect(modelPriceAmount(priced.pricing, { token_kind: "image_output" })).toBe(129);
    expect(priced.priceLabel).not.toContain("/张");
    expect(priced.pricing.outputPerMillion).toBeUndefined();
    expect(secureSkillCatalogPricing(row, { ...options, group: { id: 44, rate_multiplier: 4.3 } })).toBeUndefined();
  });
  it("keeps common documented generation controls and does not impose another group's background-ignore behavior", () => {
    const current = applySecureSkillImageCapabilities({ provider: "openai", config }, { ...model, metadata: { imageTransparentBackground: false } });
    expect(current.parameters?.find(p => p.key === "quality")?.default).toBe("max");
    expect(current.parameters?.find(p => p.key === "resolution")?.options?.map(o => o.value)).toEqual(["auto", "1K", "2K", "4K"]);
    expect(current.parameters?.find(p => p.key === "background")?.options?.map(o => o.value)).toEqual(["auto", "opaque", "transparent"]);
    expect(current.metadata?.imageTransparentBackground).toBeUndefined();
    expect(current.metadata?.imageTransparentBackgroundVerified).toBe(false);
    for (const background of ["auto", "opaque", "transparent"]) {
      expect(normalizeImageEditingParameters({ provider: "openai", config }, model.id, { background })).toEqual({ background });
    }
    expect(secureSkillImageParameterIssues(config, model.id, { resolution: "4K", quality: "max", background: "transparent" })).toEqual([]);
    expect(secureSkillImageParameterIssues({ ...config, accountKeyGroupId: "44" }, model.id, { background: "transparent" })).toContainEqual(expect.objectContaining({ path: "parameters.background" }));
  });
  it("uses the documented task protocol with max, native resolution, ratio and explicit opaque background intact", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: { task_id: "az-original", status: "PENDING" } }));
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "s", provider: "openai", baseUrl: config.baseUrl, apiKey: "test", settings: config }]), { fetch: fetcher });
    await adapter.submit({ connectionId: "s", model: model.id, operation: "image.generate", prompt: "test", idempotencyKey: "test",
      parameters: { resolution: "4K", quality: "max", aspect_ratio: "16:9", background: "opaque" } });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(config.baseUrl + "/v1/images/async/generations");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({ model: model.id, resolution: "4K", quality: "max", aspect_ratio: "16:9", background: "opaque" });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
