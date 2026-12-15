import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { applyGenimageImageCapabilities } from "../../../../packages/providers/src/genimage-image-capabilities";
import { applyBananaImageCapabilities } from "../../../../packages/providers/src/banana-image-contract";
import { NativeImageResolutionFields, genimageSizeForDimensions } from "../features/canvas/parameters/native-image-resolution-fields";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";
import { nativeImageResolutionControl } from "./native-image-resolution";
import { normalizedParametersForModel, parameterDescriptorsForValues, parameterValueForModel, parametersWithDefaults, setParameterValue } from "./model-parameters";

const connection = { provider: "openai", config: { baseUrl: "https://genimage.pro/v1", modelGroup: "default", usage: "canvas" } };
const model = applyGenimageImageCapabilities(connection, { id: "gpt-image-2.5-sunburst", name: "Sunburst", operations: ["image.generate"] });
vi.stubGlobal("React", React);
afterAll(() => vi.unstubAllGlobals());

describe("Genimage declared tiers and open size UI", () => {
  it.each(["gemini-3.1-flash-lite-image", "gemini-nano-banana-2.1"])("shows application tiers and editable native strings for %s in the actual panel", id => {
    const nativeModel = applyBananaImageCapabilities(connection, { id, name: id, operations: ["image.generate"], metadata: { canvasRunnable: true } });
    const initial = { imageSize: "supplier-native-value", aspect_ratio: "1000:1501", n: 1 };
    const saved = normalizedParametersForModel("image-generation", "openai", nativeModel, initial);
    const restored = applyBananaImageCapabilities(connection, JSON.parse(JSON.stringify(nativeModel)));
    const native = nativeImageResolutionControl(parameterDescriptorsForValues("image-generation", "openai", restored, saved), restored)!;
    expect(native.resolution).toMatchObject({ key: "image_size", allowCustomValue: true, default: "auto" });
    expect(native.resolution.options?.map(option => option.value)).toEqual(["auto", "1K", "2K", "4K"]);
    expect(restored.metadata?.imageUserNativeSizePresetSource).toBe("user-request");
    expect(restored.metadata?.imageOutputDimensions).toBeUndefined();
    expect(restored.metadata?.genimageNativeSizeOpen).toBeUndefined();
    for (const panelPresentation of [false, true]) {
      const html = renderToStaticMarkup(React.createElement(NodeParameterFields, { nodeId: id, nodeType: "image-generation", provider: "openai",
        model: restored, parameters: saved, showAdvanced: false, panelPresentation, onChange: vi.fn() }));
      expect(html.match(/aria-label="自动与输出分辨率快捷档位"/gu)).toHaveLength(1);
      for (const tier of ["1K", "2K", "4K"]) expect(html).toContain(`data-value="${tier}"`);
      expect(html).toContain('aria-label="自定义分辨率参数"');
      expect(html).toContain('value="supplier-native-value"');
      expect(html).not.toContain('aria-label="基因形象自定义尺寸参数"');
    }
    for (const choice of ["1K", "2K", "4K", "Supplier-Native-Exact"]) {
      const changed = setParameterValue(saved, native.resolution.key, choice, restored);
      expect(changed).toMatchObject({ image_size: choice, aspect_ratio: initial.aspect_ratio, n: 1 });
      expect(changed).not.toHaveProperty("imageSize");
      expect(changed).not.toHaveProperty("size");
      expect(parameterValueForModel(restored, changed, native.resolution.key)).toBe(choice);
      expect(parametersWithDefaults(restored.parameters!, changed).image_size).toBe(choice);
      expect(normalizedParametersForModel("image-generation", "openai", restored, JSON.parse(JSON.stringify(changed)))).toEqual(changed);
    }
    expect(initial).toEqual({ imageSize: "supplier-native-value", aspect_ratio: "1000:1501", n: 1 });
  });

  it.each(["gemini-2.5-flash-image", "gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview"])("keeps %s's exact native restrictions and does not expose a custom size field", id => {
    const restricted = applyBananaImageCapabilities(connection, { id, name: id, operations: ["image.generate"] });
    const native = nativeImageResolutionControl(parameterDescriptorsForValues("image-generation", "openai", restricted, {}), restricted)!;
    expect(native.resolution.allowCustomValue).toBe(false);
    expect(native.resolution.options?.map(option => option.value)).toEqual(id === "gemini-2.5-flash-image" ? ["auto"] :
      id === "gemini-3.1-flash-image-preview" ? ["auto", "512", "1K", "2K", "4K"] : ["auto", "1K", "2K", "4K"]);
    const html = renderToStaticMarkup(React.createElement(NodeParameterFields, { nodeId: id, nodeType: "image-generation", provider: "openai",
      model: restricted, parameters: { image_size: "auto" }, showAdvanced: false, panelPresentation: true, onChange: vi.fn() }));
    expect(html).not.toContain('aria-label="自定义分辨率参数"');
  });
  it("renders every declared tier and editable saved W/H without fabricated bounds", () => {
    const saved = { size: "2496x3312", quality: "max", n: 1 };
    const descriptors = parameterDescriptorsForValues("image-generation", "openai", model, saved);
    const native = nativeImageResolutionControl(descriptors, model)!;
    expect(native.resolution.options?.map(option => option.value)).toEqual(["auto", "1K", "2K", "4K"]);
    const html = renderToStaticMarkup(React.createElement(NativeImageResolutionFields, { id: "gen", model,
      resolution: native.resolution, parameters: saved, onChange: () => undefined }));
    expect(html).toContain('aria-label="基因形象自定义尺寸参数"');
    expect(html).toContain('value="2496x3312"');
    expect(html).toContain('value="2496"');
    expect(html).toContain('value="3312"');
    expect(html).not.toContain('readOnly=""');
    expect(html).not.toContain('max="3840"');
    expect(html).not.toContain('step="16"');
    expect(normalizedParametersForModel("image-generation", "openai", model, saved)).toMatchObject(saved);
    expect(saved).toEqual({ size: "2496x3312", quality: "max", n: 1 });
  });

  it("preserves unusual positive integer dimensions exactly instead of rounding to 16 or capping the edge", () => {
    expect(genimageSizeForDimensions("4097", "2049")).toBe("4097x2049");
    for (const [width, height] of [["", "3312"], ["2496", ""], ["0", "1"], ["-1", "2"], ["1.5", "2"]])
      expect(genimageSizeForDimensions(width!, height!)).toBeUndefined();
  });

  it.each(["aspect_ratio", "aspectRatio", "ratio"])("displays saved %s beside the W/H mapping and keeps it on normalization", key => {
    const saved = { size: "4K", quality: "max", [key]: "16:9" };
    const descriptors = parameterDescriptorsForValues("image-generation", "openai", model, saved);
    const native = nativeImageResolutionControl(descriptors, model)!;
    const html = renderToStaticMarkup(React.createElement(NativeImageResolutionFields, { id: "gen", model,
      resolution: native.resolution, ratio: native.ratio, parameters: saved, hasExactSizeControl: true, onChange: () => undefined }));
    expect(html).toContain('aria-label="基因形象画面比例偏好"');
    expect(html).toContain('value="16:9"');
    expect(html).toContain("请输入对应 W/H");
    expect(html).toContain('aria-label="图片宽度"');
    expect(html).toContain('aria-label="图片高度"');
    expect(normalizedParametersForModel("image-generation", "openai", model, saved)).toMatchObject({ ...saved, aspect_ratio: "16:9" });
    expect(saved).toEqual({ size: "4K", quality: "max", [key]: "16:9" });
  });

  it("keeps other suppliers' native W/H read-only and their saved values unchanged", () => {
    const other = { ...model, id: "gpt-image-2-2K/4K", metadata: { imageNativeParameterContract: true } };
    const html = renderToStaticMarkup(React.createElement(NativeImageResolutionFields, { id: "other", model: other,
      resolution: model.parameters!.find(p => p.key === "size")!, parameters: { size: "4K" }, onChange: () => undefined }));
    expect(html).not.toContain("基因形象自定义尺寸参数");
    expect(html).toContain('readOnly=""');
  });
});
