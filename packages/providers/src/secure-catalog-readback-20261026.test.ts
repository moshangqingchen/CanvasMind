import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { discoverSupplierCatalog } from "./supplier-catalog.js";
import { loginSupplierSite } from "./supplier-login.js";

const wire = JSON.parse(readFileSync(new URL("./fixtures/secure-catalog-wire-20261026.json", import.meta.url), "utf8")) as {
  siteUrl: string; reads: Array<{ url: string; sampledAt: string; httpStatus: number; payload: unknown }>;
};

describe("Secure's captured current account price directory", () => {
  it("reads the full authenticated channel wire with exact group membership and prices", async () => {
    const token = "fixture-secure-account-token";
    const transport = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/v1/user/profile")) return Response.json({ code: 0, data: { id: 42 } });
      if (url.endsWith("/api/v1/model-plaza")) return Response.json({ message: "Model plaza is not enabled" }, { status: 404 });
      const row = wire.reads.find(row => row.url === url);
      if (!row) throw new Error(`Unexpected catalog request: ${url}`);
      if (new Headers(init?.headers).get("authorization") !== `Bearer ${token}`) return Response.json({}, { status: 401 });
      return Response.json(row.payload, { status: row.httpStatus });
    });
    const session = await loginSupplierSite({ siteUrl: wire.siteUrl, kind: "sub2api", credentials: { accessToken: token } }, transport);
    const result = await discoverSupplierCatalog({ siteUrl: wire.siteUrl, apiUrl: wire.siteUrl, kind: session.kind }, session.fetch);
    expect(result).toMatchObject({ status: "live", complete: true });
    const adobe = result.groups.find(group => group.supplierGroupId === "4")!;
    expect(adobe.models.map(model => model.id)).toEqual(["gpt-image-2"]);
    expect(adobe.models[0]?.metadata?.secureSkillCatalogPricing).toMatchObject({ currency: "CNY", billingUnit: "image",
      sourceUrl: `${wire.siteUrl}/api/v1/pricing/channels`, tiers: [
        { value: "1K", price: .07 }, { value: "2K", price: .07 }, { value: "4K", price: .07 },
      ] });
    expect(adobe.details?.description).toContain("0.1元一张"); // Keep the published source conflict visible.
    const az = result.groups.find(group => group.supplierGroupId === "65")!;
    expect(az.models.map(model => model.id)).toEqual(["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]);
    for (const model of az.models) {
      expect(model.metadata?.secureSkillCatalogPricing).toMatchObject({ kind: "token", currency: "CNY",
        sourceUrl: `${wire.siteUrl}/api/v1/pricing/channels`, tiers: [
          { id: "input_price", price: 21.5 }, { id: "image_input_price", price: 34.4 }, { id: "image_output_price", price: 129 },
        ] });
      expect(model.priceLabel).not.toContain("/张");
      expect(model.metadata?.canvasRunnable).not.toBe(true);
    }
    // A same-name model in another officially declared channel remains that
    // channel's independent offer; group 65 must never seed group 4 membership.
    expect(adobe.models.some(model => az.models.some(row => row.id === model.id))).toBe(false);
    for (const [id, perImage] of [["44", .18], ["62", .08]] as const) {
      const other = result.groups.find(group => group.supplierGroupId === id)!;
      expect(other.models.map(model => model.id)).toEqual(["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]);
      for (const model of other.models) {
        expect(model.priceLabel).toContain(`¥${perImage}/张`);
        expect(model.metadata?.secureSkillCatalogPricing).not.toMatchObject({ kind: "token" });
      }
    }
    expect(transport.mock.calls.map(([input]) => String(input))).toEqual([
      `${wire.siteUrl}/api/v1/user/profile`, `${wire.siteUrl}/api/v1/model-plaza`,
      `${wire.siteUrl}/api/v1/groups/available`, `${wire.siteUrl}/api/v1/pricing/channels`,
    ]);
  });
});
