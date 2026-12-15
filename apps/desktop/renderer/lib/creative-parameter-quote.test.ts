import type { ModelDescriptor } from "@super-canvas/providers";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { CreativeComposer, type CreativeDraft } from "../components/creative-composer";
import { CreativeThreadView } from "../components/creative-thread-view";
import { invalidateConnections } from "./client-api";
import { creativeParameterPreview, creativeQuoteDisplay } from "./creative-parameter-context";
import { submitCreativeTurn } from "./creative-thread-client";
import { loadCreativeCatalog, prepareCreativeWorkflow } from "./creative-workflow";

const id = "gpt-image-2.6-x";
const origin = "https://vapi.chuangxiangai.asia";
const seriesModel: ModelDescriptor = { id, name: id, operations: ["image.generate", "image.edit"],
  inputKinds: ["text", "image"], outputKinds: ["image"],
  pricing: { kind: "per-image", currency: "CNY", billingUnit: "image", confidence: "snapshot",
    sourceUrl: origin + "/model-plaza", checkedAt: "2026-12-10T10:00:00Z",
    tiers: ["flare 2k xhigh", "sunburst 2k xhigh"].map((label, i) => ({ id: label, label, price: i ? 0.82 : 0.37 })) } };
const draft: CreativeDraft = { mode: "image", prompt: "本地预览", files: [], assets: [], references: [],
  modelId: id, connectionId: "fixture", parameters: { tier: "2k", size_tier: "2K", size: "auto", quality: "max" } };

function installCatalog(model: ModelDescriptor) {
  const fetch = vi.fn(async (path: string, options?: RequestInit) => {
    if (path.split("?")[0] !== "/api/providers" || (options?.method ?? "GET") !== "GET") throw new Error("测试不允许提交或上传");
    return Response.json([{ id: "fixture", provider: "openai", name: "离线测试", apiKeySet: true, config: {
      usage: "canvas", modelScanStatus: "live", modelScanComplete: true, modelCatalogModels: [model],
      baseUrl: origin, modelGroup: "生图", accountKeyGroup: "生图", accountKeyGroupId: "43",
      scannedModelIds: [model.id], defaultModel: model.id,
    } }]);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => {
  invalidateConnections();
  vi.unstubAllGlobals();
});

it("创作预览按已选系列和当前档位报价，未选时给出范围且不代选", async () => {
  installCatalog(seriesModel);
  const catalog = await loadCreativeCatalog();
  const context = catalog.resolve("image");
  const params = Object.freeze({ ...draft.parameters });
  const preview = (extra: Record<string, unknown>) => creativeParameterPreview(context, { ...params, ...extra }, [], draft.prompt);
  expect(context.parameters).not.toHaveProperty("series");
  expect(preview({})).toMatchObject({ missingHint: "请选择模型系列", priceText: expect.stringMatching(/0\.37.*0\.82/u) });
  expect(preview({ series: "flare" })).toMatchObject({ missingHint: "", priceText: expect.stringMatching(/^0\.37 CNY/u) });
  expect(preview({ series: "sunburst", quality: "xhigh" }).priceText).toMatch(/^0\.82 CNY/u);
});

function composerMarkup(catalog: Awaited<ReturnType<typeof loadCreativeCatalog>>, workflow: "generate" | "canvas") {
  return renderToStaticMarkup(createElement(CreativeComposer, {
    catalog: { value: catalog, error: undefined, retry: vi.fn() }, mode: draft.mode, workflow, prompt: draft.prompt,
    onModeChange: vi.fn(), onPromptChange: vi.fn(), onCreate: vi.fn(), onSettings: vi.fn(),
  }));
}

it("缺少系列时两个生成入口都提示并禁用，草稿仍可保存到画布", async () => {
  vi.stubGlobal("React", React);
  installCatalog(seriesModel);
  const catalog = await loadCreativeCatalog();
  const html = composerMarkup(catalog, "generate");
  expect(html).toContain("请选择模型系列");
  expect(html).toMatch(/<button[^>]+aria-label="生成"[^>]+disabled/u);
  expect(html).not.toContain("可能产生费用");
  expect(composerMarkup(catalog, "canvas")).not.toMatch(/<button[^>]+aria-label="创建画布"[^>]+disabled/u);
  const thread = renderToStaticMarkup(createElement(CreativeThreadView, {
    catalog, busy: false, turns: [{ draft, outputs: [], snapshot: { run: {
      id: "sample", canvasId: "test", scope: "all", createdAt: "2026-12-10T10:00:00Z", status: "succeeded",
    }, nodes: [] } }], onAttach: vi.fn(), onEdit: vi.fn(), onPreview: vi.fn(), onRegenerate: vi.fn(),
  }));
  expect(thread).toMatch(/<button[^>]+aria-label="重新生成"[^>]+disabled/u);
  expect(thread).toMatch(/0\.37.*0\.82.*请选择模型系列/u);
  expect(thread).not.toContain("可能产生费用");
});

it("仅有目录说明价时显示费率参考并允许提交", async () => {
  vi.stubGlobal("React", React);
  installCatalog({ id: "fixture-image-2.5-4k", name: "离线图片", operations: ["image.generate"],
    inputKinds: ["text"], outputKinds: ["image"], metadata: { priceLabel: "¥0.40 / 张" } });
  const html = composerMarkup(await loadCreativeCatalog(), "generate");
  expect(html).toContain("费率参考");
  expect(html).toContain("¥0.40 / 张");
  expect(html).not.toMatch(/预计费用|可能产生费用|<button[^>]+aria-label="生成"[^>]+disabled/u);
});

it("直接生成和历史重试都要在上传、保存或提交之前检查缺项，允许只保存画布", async () => {
  const fetch = installCatalog({ ...seriesModel, pricing: undefined });
  const file = new File(["fixture"], "ref.png", { type: "image/png" });
  const withFile: CreativeDraft = { ...draft, files: [file], references: [{ kind: "file", key: "image", file }] };
  const saved = vi.fn();
  await expect(submitCreativeTurn(withFile, { id: "history", title: "测试", revision: 1, turns: [] }, saved))
    .rejects.toThrow(/请选择模型系列.*尚未提交生成/u);
  expect(saved).not.toHaveBeenCalled();
  const { graph } = await prepareCreativeWorkflow(draft);
  expect(graph.nodes.find(node => node.data.nodeType === "image-generation")?.data.parameters).toEqual(draft.parameters);
  const filled = { ...draft, parameters: { ...draft.parameters, series: "flare" } };
  const ready = await prepareCreativeWorkflow(filled, "generate");
  expect(ready.graph.nodes.find(node => node.data.nodeType === "image-generation")?.data.parameters).toEqual(filled.parameters);
  expect(fetch.mock.calls.every(([url]) => url.split("?")[0] === "/api/providers")).toBe(true);
});

it("视频只验证当前操作需要的参数，缺少价格不能拦截正常生成", async () => {
  const videoId = "fixture-video";
  installCatalog({ id: videoId, name: videoId, operations: ["video.generate", "video.image-to-video"],
    inputKinds: ["text", "image"], outputKinds: ["video"],
    parameters: [{ key: "mode", control: "select", label: "参考模式", required: true,
      operations: ["video.image-to-video"], options: [{ value: "start", label: "首帧" }] }] });
  const video: CreativeDraft = { ...draft, mode: "video", modelId: videoId, parameters: {} };
  await expect(prepareCreativeWorkflow(video, "generate")).resolves.toHaveProperty("graph");
  const file = new File(["fixture"], "frame.png", { type: "image/png" });
  await expect(prepareCreativeWorkflow({ ...video, files: [file], references: [{ kind: "file", key: "image", file }] }, "generate"))
    .rejects.toThrow(/参考模式.*尚未提交生成/u);
});

it("只有计费单价时明确标注费率，优先提示必填项，已有总价时只展示总价", () => {
  const unitRate = { model: null, parameters: {}, displayCost: "—", estimate: undefined,
    referencePrice: "0.25 CNY / 秒", referenceHint: "补充时长后可估算总价" };
  expect(creativeQuoteDisplay(unitRate)).toMatchObject({
    priceLabel: "费率参考", priceText: unitRate.referencePrice, referenceHint: unitRate.referenceHint, missingHint: "",
  });
  expect(creativeQuoteDisplay({ ...unitRate, missingParameters: [{ key: "mode", label: "参考模式", control: "select" }] }))
    .toMatchObject({ missingHint: "请选择参考模式", referenceHint: undefined });
  expect(creativeQuoteDisplay({ ...unitRate, displayCost: "1 CNY" }))
    .toMatchObject({ priceLabel: "预计费用", priceText: "1 CNY", referenceHint: undefined });
});
