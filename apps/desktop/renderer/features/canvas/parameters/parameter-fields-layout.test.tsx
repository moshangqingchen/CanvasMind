import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { parseTk1688Marketplace } from "@super-canvas/providers";
import { NodeParameterFields } from "./parameter-fields";

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

const model = (tier: "1K" | "4K"): ModelDescriptor => ({
  id: `image-fixture-${tier.toLowerCase()}`, name: `图片 ${tier}`, operations: ["image.generate", "image.edit"],
  metadata: { imageFixedResolution: tier, imageNativeParameterContract: true },
  parameters: [
    { key: "size", label: "尺寸", control: "dimensions", allowCustomValue: true, options: [
      { value: "auto", label: "自动（供应商默认）" }, { value: tier === "1K" ? "1536x864" : "3840x2160", label: `${tier} · 16:9` },
    ] },
    { key: "quality", label: "质量", control: "select", default: "high", options: [{ value: "low", label: "低" }, { value: "high", label: "高" }] },
    { key: "n", label: "生成张数", control: "number", min: 1, max: 4, default: 1 },
    { key: "output_format", label: "输出格式", control: "select", default: "png", options: [{ value: "png", label: "PNG" }, { value: "webp", label: "WebP" }] },
  ],
});
const models = [model("1K"), model("4K")];
const render = (parameters: Record<string, unknown>) => {
  const onChange = vi.fn();
  const html = renderToStaticMarkup(createElement(NodeParameterFields, { nodeId: "image", nodeType: "image-generation", provider: "rest",
    model: models[0], models, parameters, connectionIdentity: "scope", operation: "image.edit", panelPresentation: true,
    showAdvanced: false, onChange }));
  expect(onChange).not.toHaveBeenCalled();
  return html;
};

it("shows one billed-model tier control, ratio/quality dropdowns and a count stepper", () => {
  const html = render({ size: "1536x864", quality: "low", n: 3 });
  expect(html.match(/aria-label="输出分辨率档位"/gu)).toHaveLength(1);
  expect(html).not.toContain('aria-label="自动与输出分辨率快捷档位"');
  expect(html).toContain('aria-label="画面比例"');
  expect(html).toContain('aria-label="质量"');
  expect(html).toContain('role="spinbutton"');
  expect(html).toContain('aria-label="生成张数"');
  expect(html).toContain('aria-valuenow="3"');
  expect(html.indexOf('aria-label="高级设置"')).toBeLessThan(html.indexOf('aria-label="图片宽度"'));
  expect(html.indexOf('aria-label="高级设置"')).toBeLessThan(html.indexOf('aria-label="输出格式"'));
});

it("opens advanced fields for custom pixels and keeps both original dimensions in the editor", () => {
  const html = render({ size: "1777x999", quality: "low", n: 3, output_format: "webp" });
  expect(html).toContain("高级设置 · 已改 2 项");
  expect(html).toMatch(/aria-label="高级设置"[^>]+aria-expanded="true"/u);
  expect(html).toMatch(/aria-label="图片宽度"[^>]+value="1777"/u);
  expect(html).toMatch(/aria-label="图片高度"[^>]+value="999"/u);
});

it("disables only unavailable choices, allowing a saved transparent background to be corrected", () => {
  const html = render(Object.freeze({ size: "1536x864", background: "transparent" }));
  expect(html).toMatch(/<button(?=[^>]*data-value="transparent")(?=[^>]*disabled="")(?=[^>]*aria-pressed="true")[^>]*>/u);
  expect(html).toMatch(/<button(?=[^>]*data-value="normal")(?![^>]*disabled)[^>]*>/u);
  expect(html).toContain("原值继续保留");
  expect(html).toMatch(/<button(?=[^>]*data-value="image-fixture-4k")(?=[^>]*disabled="")[^>]*>/u);
  expect(html).not.toMatch(/<input(?=[^>]*aria-label="图片[宽高]度")(?=[^>]*disabled)[^>]*>/u);
});

it("keeps an independent ratio common and moves the accurately named size preset plus full schema facts into advanced", () => {
  const generic: ModelDescriptor = { id: "offline-ratio-size", name: "Offline", operations: ["image.generate"], parameters: [
    { key: "size", label: "精确尺寸", control: "dimensions", options: [{ value: "1024x1024", label: "方形 1024 × 1024" }] },
    { key: "aspect_ratio", label: "画面比例", control: "select", options: [{ value: "16:9", label: "16:9" }] },
    { key: "quality", label: "质量", control: "select", options: [{ value: "high", label: "高" }] },
  ] };
  const parameters = Object.freeze({ size: "2048x2048", quality: "legacy" }), onChange = vi.fn();
  const html = renderToStaticMarkup(createElement(NodeParameterFields, { nodeId: "separate", nodeType: "image-generation", provider: "rest",
    model: generic, parameters, panelPresentation: true, showAdvanced: false, onChange }));
  expect(html.match(/aria-label="画面比例"/gu)).toHaveLength(1);
  expect(html.indexOf('aria-label="精确尺寸预设"')).toBeGreaterThan(html.indexOf('aria-label="高级设置"'));
  expect(html.indexOf("目录范围：")).toBeGreaterThan(html.indexOf("参数与来源"));
  expect(html).toContain("原值已保留，请核对");
  expect(parameters).toEqual({ size: "2048x2048", quality: "legacy" });
  expect(onChange).not.toHaveBeenCalled();
});

it("retains the explicit Tk1688 fixed-size re-selection control when old tier or ratio values are saved", () => {
  const fixed = parseTk1688Marketplace({ success: true, data: { total: 1, items: [{ base_model: "gpt-image-2.5-sunburst",
    alias: "gpt-image-2.5-sunburst@s1c23", status: "active", charge_type: "per_request", description: "原生4K，固定3840*2160，不支持N。" }] } }).models[1]!;
  const parameters = Object.freeze({ resolution: "1K", size_tier: "1K", aspect_ratio: "1:1", quality: "high" }), onChange = vi.fn();
  const html = renderToStaticMarkup(createElement(NodeParameterFields, { nodeId: "fixed", nodeType: "image-generation", provider: "openai",
    model: fixed, parameters, panelPresentation: true, showAdvanced: false, onChange }));
  expect(html).toMatch(/<button(?=[^>]*role="combobox")(?=[^>]*aria-label="画面比例")[^>]*>/u);
  expect(html).toContain("3840 × 2160");
  expect(html.match(/<input(?=[^>]*aria-label="图片[宽高]度")(?=[^>]*disabled="")[^>]*>/gu)).toHaveLength(2);
  expect(onChange).not.toHaveBeenCalled();
  expect(parameters).toEqual({ resolution: "1K", size_tier: "1K", aspect_ratio: "1:1", quality: "high" });
});

it.each(["gemini_image", "gemini_pro"])("keeps FriModel native image size and ratio selectable in %s when pixel presets are also marked", group => {
  const id = "gemini-nano-banana-3";
  const native: ModelDescriptor = {
    id, name: id, operations: ["image.generate", "image.edit"],
    metadata: { imageUserSizePresets: "2026-10-11", imageNativeResolutionParameter: "image_size" },
    parameters: [
      { key: "image_size", label: "分辨率", control: "select", valueType: "string", options: ["auto", "1K", "2K", "4K"].map(value => ({ value, label: value })) },
      { key: "aspect_ratio", label: "画面比例", control: "select", valueType: "string", options: ["1:1", "16:9"].map(value => ({ value, label: value })) },
    ],
  };
  for (const tier of ["1K", "2K", "4K"]) {
    const html = renderToStaticMarkup(createElement(NodeParameterFields, { nodeId: "image", nodeType: "image-generation", provider: "openai",
      model: native, models: [native], parameters: { image_size: tier, aspect_ratio: "16:9" }, connectionIdentity: group,
      operation: "image.edit", panelPresentation: true, showAdvanced: false, onChange: vi.fn() }));
    expect(html).toMatch(new RegExp('<button(?=[^>]*aria-pressed="true")(?=[^>]*data-value="' + tier + '")'));
    expect(html).toContain('aria-label="画面比例"');
  }
});
