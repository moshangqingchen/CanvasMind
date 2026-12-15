import { expect, it } from "vitest";
import type { ModelParameterDescriptor } from "@super-canvas/providers";
import { advancedParameterSummary, isCommonImageParameter } from "./advanced-parameter-summary";
const descriptors: ModelParameterDescriptor[] = [
  { key: "output_format", label: "格式", control: "select", default: "png" },
  { key: "seed", label: "种子", control: "number" },
];
it("keeps Topaz algorithm and scale visible while tracking its output format in advanced settings", () => {
  const model = { id: "topaz-upscale-precision", name: "Topaz", operations: ["image.edit"] as const, metadata: { topazPostProcessing: true } };
  expect(isCommonImageParameter("topaz_model", model)).toBe(true);
  expect(isCommonImageParameter("upscale_factor", model)).toBe(true);
  expect(isCommonImageParameter("source_megapixels", model)).toBe(false);
  expect(advancedParameterSummary({ descriptors, model, parameters: { topaz_model: "Faces", upscale_factor: 4, output_format: "jpeg" }, issues: [] }).changedKeys).toEqual(["output_format"]);
});
it("counts only advanced values that differ from a declared default without changing saved parameters", () => {
  const parameters = { output_format: "png", seed: 42, n: 4, quality: "low" };
  const before = JSON.stringify(parameters);
  expect(advancedParameterSummary({ descriptors, parameters, issues: [] })).toMatchObject({ changedKeys: ["seed"], summary: "高级设置 · 已改 1 项" });
  expect(JSON.stringify(parameters)).toBe(before);
});
it("tracks custom W/H and saved errors as attention while allowing a stable manual collapse key", () => {
  const input = { descriptors, parameters: { size: "777x999" }, customSize: true, issues: [{ path: "parameters.size" }] };
  const summary = advancedParameterSummary(input);
  expect(summary).toMatchObject({ changedKeys: ["size"], issueKeys: ["size"], summary: "高级设置 · 已改 1 项 · 1 项需核对" });
  expect(advancedParameterSummary({ ...input, parameters: { size: "778x999" } }).attentionKey).toBe(summary.attentionKey);
  expect(advancedParameterSummary({ ...input, issues: [{ path: "parameters.output_format" }] }).attentionKey).not.toBe(summary.attentionKey);
});
