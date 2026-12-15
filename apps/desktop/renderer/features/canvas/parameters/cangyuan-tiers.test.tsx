import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { applyUserImageSizePresets, type ModelDescriptor } from "@super-canvas/providers";
import { cangyuanCurrentModel } from "@super-canvas/providers/cangyuan-current-models";
import { createNodeParameterQuote } from "../../../lib/node-parameter-quote";
import { imageModeParameters } from "../../../lib/image-editing";
import { imageDimensionsIntent } from "./image-dimensions-intent";
import { NodeParameterFields } from "./parameter-fields";

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

const id = "gemini-nano-banana-3";
const rates = [["1k", .06], ["2k", .06], ["4k", .08], ["8k", .18]] as const;
const native = (name: string): ModelDescriptor => applyUserImageSizePresets(cangyuanCurrentModel({
  id: name, name, operations: ["image.generate", "image.edit"],
}));
const model = native(id);
model.pricing = { kind: "tiered", currency: "CNY", billingUnit: "image", confidence: "exact",
  sourceUrl: "https://ai.cangyuansuanli.cn/api/pricing", checkedAt: "2026-12-14T23:28:11.999Z",
  tiers: rates.map(([value, price]) => ({ id: value, label: value, price, conditionMode: "any",
    conditions: [value, value.toUpperCase()].map(v => ({ parameter: "quality", operator: "contains", value: v })) })) };

function panel(current: ModelDescriptor, parameters: Record<string, unknown>) {
  const onChange = vi.fn();
  const output = renderToStaticMarkup(createElement(NodeParameterFields, {
    nodeId: "image", nodeType: "image-generation", provider: "rest", operation: "image.generate",
    model: current, models: [current], parameters, connectionIdentity: "test", transparentSupported: true,
    panelPresentation: true, showAdvanced: false, onChange,
  }));
  expect(onChange).not.toHaveBeenCalled();
  return output;
}

it.each(rates)("keeps the billed %s tier independent of the 1–4K pixel picker", (quality, rate) => {
  const parameters = Object.freeze({ quality, size_tier: "4K", n: 1, aspect_ratio: "16:9" });
  const html = panel(model, parameters);
  expect(html.match(/aria-label="自动与输出分辨率快捷档位"/gu)).toHaveLength(1);
  expect(html).toContain(">8K<");
  expect(model.parameters?.find(d => d.key === "background")?.options?.map(o => o.value)).toContain("transparent");
  expect(createNodeParameterQuote(model, parameters, "image.generate").displayCost).toBe(String(rate) + " CNY");
  expect(parameters.quality).toBe(quality);
});
it("uses native quality for automatic size, retains it through W/H changes and requests transparent PNG by background", () => {
  const parameters = Object.freeze({ quality: "8k", size_tier: "4K", size: "auto" });
  const html = panel(model, parameters);
  expect(html).toContain("保持 8K");
  expect(html).not.toContain("保持 4K");
  const size = model.parameters!.find(field => field.key === "size")!;
  const exact = imageDimensionsIntent(parameters, size, { model, hasSizeControl: true, hasAspectRatioControl: true },
    "image-generation", "1024x1024", "1K");
  expect(exact).toMatchObject({ size: "1024x1024", quality: "8k" });
  const transparent = imageModeParameters(exact, true, "transparent", model);
  expect(transparent).toMatchObject({ background: "transparent", quality: "8k" });
  expect(transparent).not.toHaveProperty("output_format");
  expect(imageModeParameters(exact, true, "transparent")).toHaveProperty("output_format", "png");
});
it("shows the layer unit rate and a cap and does not charge the maximum as a fixed cost", () => {
  const quote = createNodeParameterQuote(model, { quality: "8k", layer: true, layer_max_count: 4 }, "image.edit");
  expect(quote.displayCost).toBe("0.18 CNY/层，最多 0.72 CNY");
});
it("only uses 1k and 2k for the Seedream 5.0 Pro quality field", () => {
  const seedream = native("doubao-seedream-5-0-pro");
  expect(seedream.metadata?.imageSupportedResolutions).toEqual(["1K", "2K"]);
  const html = panel(seedream, { quality: "2k" });
  expect(html).toContain(">2K<");
  expect(html).not.toContain(">4K<");
});
