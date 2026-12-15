import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GenericRestAdapter, StaticConnectionResolver, type ModelDescriptor } from "@super-canvas/providers";
import { isMiaowuExplicitChatVideoContract, isExplicitEmptyChatVideoContract, miaowuChatParameterIssues, remainingVideoModel, remainingVideoTransport } from "@super-canvas/providers/remaining-video-contracts";
import { normalizedParametersForModel, parameterDescriptorsForValues, parametersWithDefaults } from "./model-parameters";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { modelEstimatedCost } from "./model-display";

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));
vi.stubGlobal("React", React);
const actual = JSON.parse(readFileSync(new URL("./fixtures/miaowu-chat-model-installed-141.json", import.meta.url), "utf8")) as { model: ModelDescriptor };
const model = actual.model;
const cyber = JSON.parse(readFileSync(new URL("./fixtures/cyberafei-empty-chat-models-installed-141.json", import.meta.url), "utf8")) as {
  config: { baseUrl: string; group: string }; model: ModelDescriptor; override: import("@super-canvas/providers").RestModelConnectorOverride }[];
const html = (parameters: Record<string, unknown>) => renderToStaticMarkup(React.createElement(NodeParameterFields, {
  nodeId: "actual141", nodeType: "video-generation", provider: "rest", model, parameters, onChange: vi.fn(), showAdvanced: false, panelPresentation: true,
}));

describe("explicit Miaowu Chat empty contract through actual141 saved model and UI", () => {
  it("keeps the clean UI and normalized saved request free of generic ratio/count/duration defaults without requiring a new scan flag", () => {
    expect(model.parameters).toEqual([]);expect(model.metadata?.videoNativeParameterContract).toBeUndefined();
    expect(isMiaowuExplicitChatVideoContract(model)).toBe(true);
    const descriptors = parameterDescriptorsForValues("video-generation", "rest", model, {});
    expect(descriptors).toEqual([]);expect(parametersWithDefaults(descriptors, {})).toEqual({});
    const parameters = normalizedParametersForModel("video-generation", "rest", model, {});
    expect(parameters).toEqual({});expect(normalizedParametersForModel("video-generation", "rest", model, JSON.parse(JSON.stringify(parameters)))).toEqual({});
    const markup = html(parameters);expect(markup).toContain("当前型号按Chat合同发送提示词和适用的参考素材");
    for (const fake of ["横屏 1280:720", "2–10", "默认值：5", "node-parameter-actual141-duration", "node-parameter-actual141-ratio", "node-parameter-actual141-n"])
      expect(markup).not.toContain(fake);
  });
  it("retains every old field and renders their actual values with explicit per-field removal, without a fabricated supplier range", () => {
    const saved = { duration: 12, resolution: "480p", aspect_ratio: "16:9", ratio: "1280:720", n: 1 }, before = structuredClone(saved);
    const normalized = normalizedParametersForModel("video-generation", "rest", model, saved);expect(normalized).toEqual(before);expect(saved).toEqual(before);
    expect(miaowuChatParameterIssues(model, normalized).map(issue => issue.path)).toEqual(Object.keys(saved).map(key => `parameters.${key}`));
    const markup = html(normalized);
    for (const key of Object.keys(saved)) expect(markup).toContain(`清除旧参数 ${key}`);
    for (const value of ["duration=12", "resolution=480p", "aspect_ratio=16:9", "ratio=1280:720", "n=1"]) expect(markup).toContain(value);
    expect(markup).not.toContain("2–10");expect(markup).not.toContain("默认值：5");
  });
  it.each(["seedance-2.0-fast-deal", "seedance-2.0-mini-deal", "sora-2", "wan3.0-video"])("uses the exact documented empty contract for %s", id => {
    const declared = remainingVideoModel("miaowu", id, undefined, { baseUrl: "https://api.miaowuai.store", group: "default", currentKeyModelIds: [id] })!;
    expect(isMiaowuExplicitChatVideoContract(declared)).toBe(true);expect(parameterDescriptorsForValues("video-generation", "rest", declared, {})).toEqual([]);
  });
  it("leaves missing schemas, other suppliers and live Dream/manual/paid contracts on their original control paths", () => {
    for (const changed of [{ ...model, parameters: undefined }, { ...model, id: "unknown-model" },
      { ...model, metadata: { ...model.metadata, supplier: "other" } }, { ...model, metadata: { ...model.metadata, documentationUrl: "https://foreign.invalid/v1/models" } },
      { ...model, metadata: { ...model.metadata, parameterSource: "dream.video_schema" } }, { ...model, metadata: { ...model.metadata, source: "manual" } },
      { ...model, metadata: { ...model.metadata, protocolEvidence: "paid-test" } }]) {
      expect(isMiaowuExplicitChatVideoContract(changed)).toBe(false);
      expect(parameterDescriptorsForValues("video-generation", "rest", changed, {}).map(row => row.key)).toEqual(["duration", "ratio", "n"]);
    }
    const dream = { ...model, parameters: [{ key: "duration", label: "时长", control: "number" as const, valueType: "integer" as const, min: 5, max: 15, default: 5 }],
      metadata: { ...model.metadata, parameterSource: "dream.video_schema" } };
    expect(parameterDescriptorsForValues("video-generation", "rest", dream, {}).map(row => row.key)).toEqual(["duration"]);
  });
  it("constructs actual Chat from clean UI parameters and rejects every unmapped saved parameter, including n=1, before network", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "https://media.example/video.mp4" } }] }));
    const connector = { ...remainingVideoTransport("miaowu", model.id, { model })!, models: [model], restrictModels: true };
    const resolver = new StaticConnectionResolver([{ id: "key", provider: "rest", baseUrl: "https://api.miaowuai.store", apiKey: "offline", settings: {
      usage: "canvas", accountKeyGroup: "default", modelGroup: "default", modelScanStatus: "live", scannedModelIds: [model.id], connector, modelCatalogModels: [model],
    } }]);
    const adapter = new GenericRestAdapter(resolver, { fetch: fetcher });
    const request = { connectionId: "key", model: model.id, operation: "video.generate" as const, prompt: "offline", idempotencyKey: "offline",
      parameters: normalizedParametersForModel("video-generation", "rest", model, {}) };
    for (const parameters of [{ n: 1 }, { ratio: "1280:720" }, { duration: 12, resolution: "480p", aspect_ratio: "16:9" }]) {
      const old = { ...request, parameters }, before = structuredClone(old);
      expect((await adapter.validate(old)).valid).toBe(false);await expect(adapter.submit(old)).rejects.toThrow("没有此独立字段的映射");expect(old).toEqual(before);
    }
    expect(fetcher).not.toHaveBeenCalled();expect((await adapter.validate(request)).valid).toBe(true);expect((await adapter.submit(request)).status).toBe("succeeded");
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://api.miaowuai.store/v1/chat/completions");
    const body = JSON.parse(String(fetcher.mock.calls[0]![1]?.body));expect(Object.keys(body).sort()).toEqual(["messages", "model", "stream"]);
  });
  it.each(cyber)("keeps Cyber $model.id in its exact $config.group empty Chat contract through controls, normalization and request", async row => {
    const model = row.model;expect(isExplicitEmptyChatVideoContract(model)).toBe(true);
    expect(parameterDescriptorsForValues("video-generation", "rest", model, {})).toEqual([]);
    expect(normalizedParametersForModel("video-generation", "rest", model, {})).toEqual({});
    expect(modelEstimatedCost(model, {})).toBeDefined();
    expect(modelEstimatedCost(model, { prompt: "", has_reference_image: false, has_reference_video: false, has_reference_audio: false })).toBeDefined();
    expect(modelEstimatedCost(model, { n: 3 })).toBeUndefined();
    const wrongGroup = { ...model, metadata: { ...model.metadata, modelGroup: "another-group" } };
    expect(isExplicitEmptyChatVideoContract(wrongGroup)).toBe(false);
    const nonempty = { ...model, parameters: [{ key: "mode", label: "模式", control: "text" as const }] };
    expect(isExplicitEmptyChatVideoContract(nonempty)).toBe(false);expect(parameterDescriptorsForValues("video-generation", "rest", nonempty, {}).map(row => row.key)).toEqual(["mode"]);
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "https://media.example/video.mp4" } }] }));
    const connector = { ...remainingVideoTransport("cyberafei", model.id, { model, group: row.config.group })!, models: [model] };
    const resolver = new StaticConnectionResolver([{ id: "key", provider: "rest", baseUrl: row.config.baseUrl, apiKey: "offline", settings: {
      usage: "canvas", accountKeyGroup: row.config.group, modelGroup: row.config.group, modelScanStatus: "live", scannedModelIds: [model.id], connector, modelCatalogModels: [model],
    } }]);
    const adapter = new GenericRestAdapter(resolver, { fetch: fetcher }), request = { connectionId: "key", model: model.id,
      operation: "video.generate" as const, prompt: "offline", idempotencyKey: "offline", parameters: {} };
    await expect(adapter.submit({ ...request, parameters: { n: 1, ratio: "1280:720" } })).rejects.toThrow("没有此独立字段的映射");expect(fetcher).not.toHaveBeenCalled();
    expect((await adapter.submit(request)).status).toBe("succeeded");expect(Object.keys(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).sort()).toEqual(["messages", "model", "stream"]);
  });
  it("preserves a real custom mapping rather than applying the automatic empty Chat validator", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "https://media.example/video.mp4" } }] }));
    const transport = remainingVideoTransport("miaowu", model.id, { model })!;
    const custom = { ...transport, output: transport.output!, models: [model], submit: { path: "/v1/chat/completions", method: "POST" as const,
      bodyMode: "json" as const, mappings: [{ target: "/mode", source: { kind: "request" as const, path: "$.parameters.custom_mode" } }] } };
    const settings = { usage: "canvas", baseUrl: "https://api.miaowuai.store", accountKeyGroup: "default", modelGroup: "default", modelScanStatus: "live", scannedModelIds: [model.id], connector: custom, modelCatalogModels: [model] };
    const resolver = new StaticConnectionResolver([{ id: "key", provider: "rest", baseUrl: "https://api.miaowuai.store", apiKey: "offline", settings }]);
    for (const fixed of [false, true]) {
      const adapter = new GenericRestAdapter(resolver, { ...(fixed ? { config: custom } : {}), fetch: fetcher });
      await adapter.submit({ connectionId: "key", model: model.id, operation: "video.generate", prompt: "offline", idempotencyKey: "offline", parameters: { custom_mode: "cinema" } });
      expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]?.body))).toEqual({ mode: "cinema" });
    }
    const bound = bindScannedModelProtocols({ provider: "rest", config: settings }, [model]);
    expect(bound.models[0]?.metadata?.emptyChatVideoCustomMapping).toBe(true);
    expect(isExplicitEmptyChatVideoContract(bound.models[0])).toBe(false);
    expect(bound.connector?.submit).toEqual(custom.submit);
  });
});
