import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { applyBananaImageCapabilities, createDefaultProviderRegistry, parseSupplierCatalog, scanProviderModelCatalog, StaticConnectionResolver,
  type NormalizedRequest, type SupplierCatalogDiscovery } from "@super-canvas/providers";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelPickerPriceData } from "./model-picker-data";
import { modelPriceAmount } from "@super-canvas/providers/media-billing";

const fixture = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/genimage-catalog-20261022.json", import.meta.url), "utf8"));
const baseUrl = "https://genimage.pro/v1";
const parsed = parseSupplierCatalog(fixture.payload, { supplierSiteUrl: "https://genimage.pro", checkedAt: fixture.checkedAt });
const catalog: SupplierCatalogDiscovery = { ...parsed, kind: "newapi", status: "live", complete: true, checkedAt: fixture.checkedAt };

describe("Genimage newly available exact Gemini models", () => {
  it.each(["default", "香蕉逆向-fal", "banana逆向", "svip", "量大"])("refreshes %s's own model price and retains its parameter contract after serialization", group => {
    for (const id of ["gemini-3.1-flash-lite-image", "gemini-2.5-flash-image", "gemini-nano-banana-2.1"]) {
      const config = { baseUrl, modelGroup: group, accountKeyGroup: group, scannedModelIds: [id], usage: "canvas", modelScanStatus: "live" };
      const scanned = scanProviderModelCatalog({ data: [{ id }] }, { baseUrl, modelGroup: group }).models[0]!;
      const native = applyBananaImageCapabilities({ provider: "openai", config }, scanned);
      const priced = applySupplierCatalogPrices([native], group, catalog, "https://genimage.pro")[0]!;
      expect(priced.metadata?.protocol).toBe("gemini-generate-content");
      expect(modelPickerPriceData(priced)).toContain(id === "gemini-nano-banana-2.1" ? "0.08" : "0.03");
      const restored = JSON.parse(JSON.stringify(priced));
      expect(applyBananaImageCapabilities({ provider: "openai", config }, restored).parameters).toEqual(priced.parameters);
      expect(applySupplierCatalogPrices([restored], group, catalog, "https://genimage.pro", { savedCatalog: true })[0]?.metadata?.priceLabel).toBe(priced.metadata?.priceLabel);
      if (id !== "gemini-2.5-flash-image") {
        expect(priced.parameters?.find(parameter => parameter.key === "image_size")).toMatchObject({ allowCustomValue: true,
          options: [{ value: "auto" }, { value: "1K" }, { value: "2K" }, { value: "4K" }] });
        expect(priced.metadata?.imageUserNativeSizePresetSource).toBe("user-request");
        for (const image_size of ["1K", "2K", "4K", "Supplier-Native-Exact"])
          expect(modelPriceAmount(priced.pricing!, { image_size, aspect_ratio: "16:9", n: 1 })).toBe(id === "gemini-nano-banana-2.1" ? .08 : .03);
      }
    }
  });
  it.each(["gemini-3.1-flash-lite-image", "gemini-2.5-flash-image", "gemini-nano-banana-2.1"])("sends %s original image bytes and explicit native fields without resubmission", async model => {
    const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aKcAAAAASUVORK5CYII=", "base64"));
    const config = { baseUrl, modelGroup: "香蕉逆向-fal", accountKeyGroup: "香蕉逆向-fal", scannedModelIds: [model], usage: "canvas", modelScanStatus: "live" };
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: Buffer.from(png).toString("base64") } }] } }] }));
    const resolver = new StaticConnectionResolver([{ id: "offline", provider: "openai", baseUrl, apiKey: "offline", settings: config }]);
    const request: NormalizedRequest = { connectionId: "offline", model, operation: "image.edit", prompt: "offline", idempotencyKey: "offline",
      parameters: { image_size: model === "gemini-2.5-flash-image" ? "auto" : "4K", aspect_ratio: "16:9" },
      assets: [{ id: "original", kind: "image", mimeType: "image/png", data: png }] };
    const before = structuredClone(request), adapter = createDefaultProviderRegistry(resolver, { fetch: fetcher }).get("openai");
    const result = await adapter.submit(request);
    expect(result.status).toBe("succeeded");
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(`https://genimage.pro/v1beta/models/${model}:generateContent`);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer offline");
    const body = JSON.parse(String(init?.body));
    expect(body.contents[0].parts[1].inlineData).toEqual({ mimeType: "image/png", data: Buffer.from(png).toString("base64") });
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: "16:9", ...(model === "gemini-2.5-flash-image" ? {} : { imageSize: "4K" }) });
    expect(fetcher).toHaveBeenCalledOnce(); expect(request).toEqual(before);
  });
});
