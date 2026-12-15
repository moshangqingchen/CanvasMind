import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactFlowProvider } from "@xyflow/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { applyChuangxiangCurrentImageCapabilities } from "@super-canvas/providers/chuangxiang-image-contract";
import { ModelPriceDetails } from "../../../components/model-price-details";
import type { CanvasNode, CanvasNodeData } from "../../../components/types";
import { generationParameterProblem } from "../../../lib/generation-node-actions";
import { indexOperationInputs } from "../../../lib/generation-operation-inputs";
import { imageTierUnitPrice } from "./image-tier-price";

let GenerationNodeBody: typeof import("../../../components/workflow-node").GenerationNodeBody;
beforeAll(async () => {
  vi.stubGlobal("React", React);
  ({ GenerationNodeBody } = await import("../../../components/workflow-node"));
});
afterAll(() => vi.unstubAllGlobals());

const model = applyChuangxiangCurrentImageCapabilities({ provider: "openai", config: {
  baseUrl: "https://vapi.chuangxiangai.asia", modelGroup: "生图", accountKeyGroupId: 43, usage: "canvas",
} }, {
  id: "gpt-image-2.6-x", name: "gpt-image-2.6-x", operations: ["image.generate"],
  pricing: { kind: "per-image", currency: "CNY", checkedAt: "2026-12-01", confidence: "exact",
    sourceUrl: "https://vapi.chuangxiangai.asia/model-plaza",
    tiers: [
      { id: "a", label: "flare 4k xhigh", price: 0.4 },
      { id: "b", label: "sunburst 4k xhigh", price: 0.6 },
      { id: "c", label: "sunburst web", price: 0.1 },
    ] },
});

const data: CanvasNodeData = {
  nodeType: "image-generation", label: "图片", provider: "openai", connectionId: "group-43", model: model.id,
  modelOptions: [model], connectionOptions: [{ id: "group-43", name: "图片连接", supplier: "cx", supplierLabel: "创想",
    provider: "openai", group: "生图", available: true }],
  parameters: Object.freeze({ tier: "4k", quality: "max" }), linkedAssets: [],
};
function render(current: CanvasNodeData, presentation: "node" | "parameters" = "parameters") {
  return renderToStaticMarkup(<ReactFlowProvider>
    <GenerationNodeBody nodeId="fixture" data={current} active={false} presentation={presentation} />
  </ReactFlowProvider>);
}

it("shows the applicable range and required series without selecting a value on behalf of the user", () => {
  const onParametersChange = vi.fn();
  const panel = render({ ...data, onParametersChange });
  expect(panel).toContain("0.4–0.6 CNY / 张");
  expect(panel).toContain("0.4–0.6 CNY（参考）");
  expect(panel).toContain("请选择模型系列");
  expect(panel).not.toContain("原值已保留，请核对");
  expect(panel).toMatch(/class="node-config-run"[^>]*title="请选择模型系列"[^>]*disabled=""/u);
  expect(panel).toMatch(/aria-label="高级设置"[^>]+aria-expanded="false"/u);
  expect(onParametersChange).not.toHaveBeenCalled();
  expect(render(data, "node")).toMatch(/class="node-run-button"[^>]*title="请选择模型系列"[^>]*disabled=""/u);
  expect(imageTierUnitPrice(model, data.parameters!, "image.generate")).toBe("0.4–0.6 CNY / 张");
  const detail = renderToStaticMarkup(<ModelPriceDetails model={model} parameters={data.parameters} />);
  expect(detail).toContain("本次预计费用 <strong>0.4–0.6 CNY（参考）</strong>");
  expect(detail).toContain("请选择模型系列");
  expect(detail).not.toContain("当前参数</span>");

  const complete = { ...data, parameters: { ...data.parameters, series: "sunburst" } };
  const ready = render(complete);
  expect(ready).toContain(">0.6 CNY</span>");
  expect(ready).not.toContain("请选择模型系列");
  expect(ready).not.toMatch(/class="node-config-run"[^>]*disabled=/u);
  expect(render(complete, "node")).not.toMatch(/class="node-run-button"[^>]*disabled=/u);
});

it("uses the planned operation for a downstream node even when its editor is closed", () => {
  const target: CanvasNode = { id: "target", position: { x: 0, y: 0 }, data };
  const upstream: CanvasNode = { ...target, id: "upstream" };
  const graph = { nodes: [target, upstream], edges: [{ id: "e", source: upstream.id, target: target.id }] };
  const single = indexOperationInputs(graph, []);
  const downstream = indexOperationInputs(graph, [], new Set(["target", "upstream"]));
  expect(generationParameterProblem(target, model, single)).toBe("请选择模型系列");
  const editModel: ModelDescriptor = { id: "other", name: "other", operations: ["image.generate", "image.edit"],
    parameters: [{ key: "style", label: "编辑风格", control: "select", required: true, operations: ["image.edit"] }] };
  expect(generationParameterProblem(target, editModel, single)).toBeNull();
  expect(generationParameterProblem(target, editModel, downstream)).toBe("请选择编辑风格");
  expect(generationParameterProblem({ ...target, data: { ...data, parameters: { style: "custom" } } }, editModel, downstream)).toBeNull();
});

it("labels a per-second rate separately and only locks the run if the duration is required", () => {
  const video: ModelDescriptor = {
    id: "video", name: "video", operations: ["video.generate"],
    parameters: [{ key: "duration", label: "时长", control: "number", min: 1, max: 15, required: true }],
    pricing: { kind: "per-second", currency: "CNY", checkedAt: "2026-12-01", confidence: "exact", unitAmount: 0.25 },
  };
  const current = { ...data, label: "视频", nodeType: "video-generation", model: video.id, modelOptions: [video], parameters: {} };
  const missing = render(current);
  expect(missing).toContain("费率参考");
  expect(missing).toContain("0.25 CNY / 秒");
  expect(missing).not.toContain("param-panel-total-price");
  expect(missing).toMatch(/class="node-config-run"[^>]*title="请填写时长"[^>]*disabled=""/u);
  const optional = render({ ...current, modelOptions: [{ ...video, parameters: [] }] });
  expect(optional).not.toMatch(/class="node-config-run"[^>]*disabled=/u);
  const complete = render({ ...current, parameters: { duration: 5 } });
  expect(complete).toContain(">1.25 CNY</span>");
  expect(complete).not.toMatch(/class="node-config-run"[^>]*disabled=/u);
});

it("only requires an image-to-video choice for the matching operation", () => {
  const video: ModelDescriptor = {
    id: "dual", name: "dual", operations: ["video.generate", "video.image-to-video"],
    parameters: [{ key: "style", label: "参考风格", control: "select", required: true,
      operations: ["video.image-to-video"], options: [{ value: "standard", label: "标准" }] }],
  };
  const current: CanvasNodeData = { ...data, nodeType: "video-generation", model: video.id, modelOptions: [video], parameters: {} };
  const withImage: CanvasNodeData = { ...current, linkedAssets: [
    { id: "image", kind: "image", name: "Image", mimeType: "image/png", size: 1, storageKey: "image", metadata: {}, createdAt: "2026-12-01" },
  ] };
  for (const presentation of ["parameters", "node"] as const) {
    expect(render(current, presentation)).not.toContain("请选择参考风格");
    expect(render(withImage, presentation)).toMatch(/title="请选择参考风格"[^>]*disabled=""/u);
  }
});

it("projects the count in the footer and per-image rates in resolution buttons for other suppliers", () => {
  const other: ModelDescriptor = {
    id: "tiered", name: "tiered", operations: ["image.generate"],
    parameters: [
      { key: "series", label: "系列", control: "select", required: true,
        options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
      { key: "n", label: "生成张数", control: "number", valueType: "integer", min: 1, max: 4, default: 1 },
    ],
    pricing: { kind: "tiered", billingUnit: "image", currency: "CNY", checkedAt: "2026-12-01", confidence: "exact",
      tiers: [
        { id: "a", label: "A", conditions: [{ parameter: "series", operator: "equals", value: "a" }], price: 0.1 },
        { id: "b", label: "B", conditions: [{ parameter: "series", operator: "equals", value: "b" }], price: 0.3 },
      ] },
  };
  const parameters = { n: 3 };
  expect(imageTierUnitPrice(other, parameters, "image.generate")).toBe("0.1–0.3 CNY / 张");
  const html = render({ ...data, provider: "rest", model: other.id, modelOptions: [other], parameters });
  expect(html).toContain("0.3–0.9 CNY（参考）");
  expect(html).toContain("请选择系列");
});
