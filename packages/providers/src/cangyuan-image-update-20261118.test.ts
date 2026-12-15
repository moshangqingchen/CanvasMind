import { describe, expect, it } from "vitest";
import { cangyuanCurrentModel, cangyuanCurrentRequestIssues, cangyuanCurrentTransport } from "./cangyuan-current-models.js";
import { bananaImageRoute } from "./banana-image-contract.js";
import { scopedCatalogMediaPricing } from "./catalog-pricing.js";

const base = "https://ai.cangyuansuanli.cn";
const model = (id: string) => cangyuanCurrentModel({ id, name: id, operations: [] });
const invalid = (id: string, parameters: Record<string, unknown>) => cangyuanCurrentRequestIssues({
  connectionId: "offline", operation: "image.generate", model: id, prompt: "test", parameters,
}, base).map(issue => issue.path);

describe("November 18 exact image catalog contracts", () => {
  it("uses independent AX aspect ratio and size fields and keeps the 2.6-x product line", () => {
    const mappings = cangyuanCurrentTransport("ax-gpt-image-2.6-flare")?.submit?.mappings ?? [];
    expect(mappings.filter(m => m.target === "/size").map(m => m.source)).toEqual([{ kind: "request", path: "$.parameters.size" }]);
    expect(mappings).toContainEqual(expect.objectContaining({ target: "/aspect_ratio" }));
    expect(invalid("gpt-image-2.6-x", { tier: "4k", quality: "max" })).toContain("parameters.series");
    expect(invalid("gpt-image-2.6-x", { tier: "4k", quality: "max", series: "flare" })).toEqual([]);
  });

  it("keeps Seedream's smaller tiers and optional layer fields distinct from Nano's count and grades", () => {
    expect(model("doubao-seedream-5-5").limits).toMatchObject({ maxInputImages: 10, maxOutputImages: 1 });
    expect(invalid("doubao-seedream-5-5", { resolution: "4k" })).toContain("parameters.resolution");
    expect(model("nano-banana2.1").limits).toMatchObject({ maxInputImages: 7, maxOutputImages: 10 });
    const native = "doubao-seedream-5-5-261028";
    expect(model(native).parameters?.find(p => p.key === "max_images")?.default).toBeUndefined();
    expect(invalid(native, { max_images: 101 })).toContain("parameters.max_images");
    expect(cangyuanCurrentTransport(native)?.submit?.mappings).toContainEqual(expect.objectContaining({
      target: "/layer_decomposition_options/max_images", omitIfUndefined: true,
    }));
  });

  it("matches the namespaced Gemini inventory and official Images token bill only within the named FriModel groups", () => {
    const id = "google/gemini-3.1-flash-image", config = { baseUrl: "https://api.frimodel.com", accountKeyGroup: "gemini_nano", scannedModelIds: [id] };
    expect(bananaImageRoute({ provider: "openai", config }, id)).toMatchObject({ model: id, kind: "native", auth: "google" });
    expect(bananaImageRoute({ provider: "openai", config: { ...config, accountKeyGroup: "gemini_image" } }, id)).toBeUndefined();
    const row = { model_name: "gpt-image-2", billing_mode: "tiered_expr", billing_expr: 'tier("base", p * 5 + c * 30 + cr * 1.25 + img * 8)', enable_groups: ["openai_official"] };
    const options = { supplierSiteUrl: "https://platform.frimodel.com", group: "openai_official", multiplier: 3.5 };
    expect(scopedCatalogMediaPricing(row, options)?.pricing.tiers?.map(t => t.price)).toEqual([17.5, 105, 4.375, 28]);
    expect(scopedCatalogMediaPricing(row, { ...options, group: "grok_official" })).toBeUndefined();
  });
});
