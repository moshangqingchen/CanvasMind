import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cangyuanCurrentModel, parseTk1688Marketplace, type ModelDescriptor } from "@super-canvas/providers";
import { resolveImageModelContract } from "@super-canvas/providers/image-model-contract";
import { evaluateImageParameters } from "@super-canvas/providers/image-parameter-contract";
import { applyUserImageSizePresets } from "@super-canvas/providers/image-size-presets";
import { NodeParameterFields, syncUserImageNativeTier } from "../features/canvas/parameters/parameter-fields";
import { modelEstimatedCost } from "./model-display";
import { normalizedParametersForModel, parameterDescriptorsFor, parametersWithDefaults } from "./model-parameters";

vi.mock("../components/ui/Dropdown", async () => ({
  Dropdown: (await import("./test-helpers/parameter-dropdown.test-helper")).StaticParameterDropdown,
}));

const descriptor = (id: string) => applyUserImageSizePresets(cangyuanCurrentModel({
  id, name: id, operations: ["image.generate", "image.edit"],
}));
const render = (model: ModelDescriptor, parameters: Record<string, unknown>, provider = "rest") => renderToStaticMarkup(
  React.createElement(NodeParameterFields, { nodeId: "native-tier", nodeType: "image-generation", provider,
    model, parameters, onChange: vi.fn(), operation: "image.generate" }),
);

describe("user image size controls retain the supplier's native billing tier", () => {
  beforeAll(() => vi.stubGlobal("React", React));
  afterAll(() => vi.unstubAllGlobals());

  describe("Chuangxiang group 43 series and native tiers", () => {
    const id = "gpt-image-2.6-x";
    const model = resolveImageModelContract({ provider: "openai", config: {
      baseUrl: "https://vapi.chuangxiangai.asia", accountKeyGroup: "生图", accountKeyGroupId: "43",
    } }, { id, name: id, operations: ["image.generate", "image.edit"], pricing: {
      kind: "per-image", currency: "CNY", checkedAt: "offline-fixture", confidence: "snapshot",
      sourceUrl: "https://vapi.chuangxiangai.asia/model-plaza",
      tiers: ["flare web", "flare 1k xhigh", "flare 2k xhigh", "flare 4k xhigh"].map((label, index) =>
        ({ id: label, label, price: (index + 1) / 10 })),
    } });
    const descriptors = parameterDescriptorsFor("image-generation", "openai", model);
    const restore = (current: Record<string, unknown>) =>
      normalizedParametersForModel("image-generation", "openai", model, current);

    it("keeps web automatic on initialization and reload without selecting a required series", () => {
      const initial = parametersWithDefaults(descriptors);
      for (const values of [initial, restore(initial), restore({ tier: "web", size: "auto" })]) {
        expect(values).toMatchObject({ size: "auto", tier: "web", quality: "max" });
        expect(values).not.toHaveProperty("size_tier");
        expect(values).not.toHaveProperty("series");
        expect(evaluateImageParameters(model, values).requestParameters.size).toBe("auto");
        expect(render(model, values, "openai")).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>网页档<\/span>/u);
        expect(modelEstimatedCost(model, { ...values, series: "flare" })).toBe("0.1 CNY（参考）");
      }
    });

    it.each([["1K", "1024x1024", "0.2 CNY"], ["2K", "2048x2048", "0.3 CNY"], ["4K", "2880x2880", "0.4 CNY"]])(
      "keeps the %s preset, request and quote aligned when only one tier field was saved", (tier, size, cost) => {
        const native = tier.toLowerCase();
        const saved = Object.freeze({ size, size_tier: tier, series: "flare" });
        const restored = restore({ tier: native, size: "auto", series: "flare" });
        const html = render(model, restored, "openai");
        expect(html.match(/<button[^>]*aria-pressed="true"[^>]*><span>([124]K)<\/span>/u)?.[1]).toBe(tier);
        for (const values of [parametersWithDefaults(descriptors, saved), restore(saved), restored]) {
          expect(values).toMatchObject({ tier: native, size_tier: tier, series: "flare" });
          const evaluated = evaluateImageParameters(model, values);
          expect(evaluated.requestParameters).toMatchObject({ tier: native, size });
          expect(evaluated.pricingParameters.tier).toBe(native);
          expect(modelEstimatedCost(model, values)).toBe(cost + "（参考）");
          expect(restore(values)).toEqual(values);
        }
      });

    it("keeps both original values for validation if the saved fields already disagree", () => {
      const saved = Object.freeze({ size_tier: "2K", tier: "web", series: "sunburst", size: "1440x960", quality: "low" });
      expect(restore(saved)).toMatchObject(saved);
    });
  });

  it("keeps a resolution-only contract's highest preset and quote when no native default was set", () => {
    const model = applyUserImageSizePresets({
      id: "offline-resolution", name: "Offline resolution", operations: ["image.generate"],
      metadata: { imageNativeResolutionParameter: "resolution", imageUnsupportedResolutions: ["4K"] },
      parameters: [
        { key: "resolution", control: "select", label: "分辨率", options: ["1K", "2K"].map(value => ({ value, label: value })) },
        { key: "size", control: "dimensions", label: "尺寸" },
      ],
      pricing: { kind: "tiered", billingUnit: "image", currency: "CNY", confidence: "exact", checkedAt: "offline-fixture",
        tiers: [{ id: "2K", label: "2K", dimension: "resolution", value: "2K", price: 0.2 }] },
    });
    const values = parametersWithDefaults(parameterDescriptorsFor("image-generation", "langframe", model));
    expect(values).toMatchObject({ size: "auto", size_tier: "2K" });
    expect(modelEstimatedCost(model, values)).toBe("0.2 CNY");
  });

  for (const id of ["gpt-image-2-x", "gpt-image-2.5-x"]) {
    it(`${id} shows one tier control and restores a lowercase native 4k selection`, () => {
      const model = descriptor(id), before = structuredClone(model);
      const highest = id === "gpt-image-2.5-x" ? "max" : "high";
      const html = render(model, { tier: "4k", size: "2880x2880", quality: highest, series: "sunburst" });
      expect(html.match(/aria-label="自动与输出分辨率快捷档位"/gu)).toHaveLength(1);
      expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>4K<\/span><\/button>/u);
      expect(html).not.toMatch(/<label[^>]*>清晰度 \/ 计费档位<\/label>/u);
      expect(html.match(/aria-label="图片宽度"/gu)).toHaveLength(1);
      expect(html.match(/aria-label="图片高度"/gu)).toHaveLength(1);
      expect(html).toContain(`value="${highest}" selected=""`);
      expect(model).toEqual(before);
    });

    it(`${id} displays its original web tier as automatic and keeps the independently declared quality field`, () => {
      const model = descriptor(id);
      expect(model.parameters?.find(parameter => parameter.key === "tier")?.options?.map(option => option.value))
        .toEqual(["web", "1k", "2k", "4k"]);
      const html = render(model, { tier: "web", size: "auto", series: "sunburst" });
      expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>自动<\/span><\/button>/u);
      expect(html).toMatch(/<label[^>]*>质量<\/label>/u);
      expect(html).not.toMatch(/<label[^>]*>清晰度 \/ 计费档位<\/label>/u);
      expect(html).toContain('aria-label="图片宽度"');
    });

    it(`${id} displays an explicit 2k billing tier for custom pixels without inferring a new tier`, () => {
      const parameters = Object.freeze({ tier: "2k", size: "1111x777", quality: "low", series: "sunburst" });
      const html = render(descriptor(id), parameters);
      expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>2K<\/span><\/button>/u);
      expect(html).toMatch(/<input[^>]*aria-label="图片宽度"[^>]*value="1111"/u);
      expect(html).toMatch(/<input[^>]*aria-label="图片高度"[^>]*value="777"/u);
      expect(html).toContain('value="low" selected=""');
      expect(parameters).toEqual({ tier: "2k", size: "1111x777", quality: "low", series: "sunburst" });
    });
  }

  it("uses the native lowercase tier for the matching quote and retains it across normalization", () => {
    const model: ModelDescriptor = { ...descriptor("gpt-image-2-x"), pricing: { kind: "tiered", billingUnit: "image", currency: "CNY", confidence: "exact", checkedAt: "test",
      tiers: [
        { id: "web", label: "web", price: 0.015, conditions: [{ parameter: "tier", operator: "equals", value: "web" }] },
        { id: "1k", label: "1k", price: 0.055, conditions: [{ parameter: "tier", operator: "equals", value: "1k" }] },
        { id: "2k", label: "2k", price: 0.075, conditions: [{ parameter: "tier", operator: "equals", value: "2k" }] },
        { id: "4k", label: "4k", price: 0.095, conditions: [{ parameter: "tier", operator: "equals", value: "4k" }] },
      ] } };
    for (const [tier, pixels, cost] of [["1K", "1024x1024", "0.055 CNY"], ["2K", "2048x2048", "0.075 CNY"], ["4K", "2880x2880", "0.095 CNY"]] as const) {
      const saved = Object.freeze({ size: pixels, size_tier: tier, tier: "web", quality: "high", n: 1 });
      const changed = syncUserImageNativeTier(model, saved, tier);
      expect(changed).toEqual({ ...saved, tier: tier.toLowerCase() });
      expect(modelEstimatedCost(model, changed)).toBe(cost);
      expect(normalizedParametersForModel("image-generation", "rest", model, JSON.parse(JSON.stringify(changed))))
        .toMatchObject(changed);
      expect(saved.tier).toBe("web");
    }
    const automatic = syncUserImageNativeTier(model, { size: "auto", tier: "4k", n: 1 }, null);
    expect(automatic).toEqual({ size: "auto", tier: "web", n: 1 });
    expect(modelEstimatedCost(model, automatic)).toBe("0.015 CNY");
  });

  it("retains custom dimensions and automatic shape within the selected native billing tier", () => {
    const model = descriptor("gpt-image-2.5-x");
    for (const size of ["1111x777", "auto"]) {
      const selected = Object.freeze({ size, size_tier: "4K", tier: "2k", quality: "low", series: "flare" });
      expect(syncUserImageNativeTier(model, selected, "4K")).toEqual({ ...selected, tier: "4k" });
      expect(selected.tier).toBe("2k");
    }
  });

  it("does not erase a required native tier when the supplier has no automatic option", () => {
    const current = descriptor("gpt-image-2-x");
    const withoutAutomatic: ModelDescriptor = { ...current, parameters: current.parameters?.map(parameter => parameter.key === "tier"
      ? { ...parameter, required: true, options: parameter.options?.filter(option => option.value !== "web") } : parameter) };
    const selected = Object.freeze({ size: "auto", tier: "2k", quality: "high" });
    expect(syncUserImageNativeTier(withoutAutomatic, selected, null)).toEqual(selected);
  });

  it("keeps inferring an old pixel-only saved selection when no native billing tier exists", () => {
    const model = applyUserImageSizePresets({ id: "gpt-image-2.5-flare", name: "Open size", operations: ["image.generate"],
      metadata: { imageNativeParameterContract: true, imageOpenSizePreferences: true },
      parameters: [{ key: "size", label: "尺寸", control: "dimensions", default: "auto", step: 1 }] });
    const preset = render(model, { size: "3840x2160" });
    expect(preset).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>4K<\/span><\/button>/u);
    const custom = render(model, { size: "3501x2301" });
    expect(custom).not.toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>自动<\/span><\/button>/u);
    expect(custom).toMatch(/<input[^>]*aria-label="图片宽度"[^>]*value="3501"/u);
  });

  it("switches Adobe's restored 4K to 1K without retaining a conflicting old resolution field", () => {
    const model = applyUserImageSizePresets(parseTk1688Marketplace({ success: true, data: { items: [{
      base_model: "gpt-image-2.5-sunburst", alias: "gpt-image-2.5-sunburst@s47c261", status: "active", charge_type: "per_request",
      description: "Adobe支持原生4K(3840*2160)，不支持N。",
    }] } }).models[1]!);
    const saved = { size: "1024x1024", size_tier: "1K", resolution: "4K", quality: "max" };
    expect(syncUserImageNativeTier(model, saved, "1K")).toEqual({ ...saved, resolution: "1K" });
    const html = render(model, { size: "2880x2880", size_tier: "4K", resolution: "4K", quality: "max" });
    expect(html.match(/aria-label="自动与输出分辨率快捷档位"/gu)).toHaveLength(1);
    expect(html.match(/aria-label="图片宽度"/gu)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>4K<\/span><\/button>/u);
    expect(model.metadata?.tk1688SupportedResolutions).toEqual(["4K"]);
  });
});
