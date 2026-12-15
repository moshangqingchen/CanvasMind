import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { parseLangframeCatalog } from "@super-canvas/providers/langframe-catalog";
import { applyWeAIDocumentedImageContract } from "@super-canvas/providers/weai-current-image-contract";
import { effectiveImageCapabilities } from "./supplier-capabilities";
import { normalizedParametersForModel, parameterDescriptorsFor } from "./model-parameters";
import { withCurrentImageRequestParameters } from "./image-request-parameters";
import type { ProviderConnectionView } from "./client-api";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";

const payload = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/langframe-catalog-20261028.json", import.meta.url), "utf8"));
const catalog = parseLangframeCatalog(payload, { checkedAt: "2026-10-28T06:00:00.000Z" });
const supplier: SupplierRecord = { id: "offline-wolf", name: "狼帧", supplierKey: "langframe", siteUrl: "https://vipprompt.cn", apiUrl: "https://vipprompt.cn",
  kind: "langframe", scanStatus: "live", catalog: { groups: [] }, createdAt: "2026-10-28", updatedAt: "2026-10-28" };
const connection = { id: "offline-current-key", name: "狼帧", provider: "langframe", apiKey: "", apiKeySet: true,
  config: { baseUrl: "https://vipprompt.cn/v1", modelGroup: "offline-key-canvas", usage: "canvas" } } satisfies ProviderConnectionView;
const quality = (model: ModelDescriptor) => model.parameters?.find(p => p.key === "quality");
const project = (model: ModelDescriptor, current = connection) => effectiveImageCapabilities({ supplier, connection: current, model, fingerprint: "offline-same-key" }).model;
beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

describe("Langframe documented open quality survives saved-to-cache projection", () => {
  it.each(["nano-banana-2", "nano-banana-PRO", "qwen-image-3.0", "qwen-image-3-pro", "nano-banana-2.1"])("retains %s as an editable string without inventing an enum or default", id => {
    const saved = catalog.models.find(m => m.id === id)!;
    expect(saved).toBeDefined();
    expect(quality(saved)).toMatchObject({ key: "quality", control: "text", valueType: "string", allowCustomValue: true });
    const original = structuredClone(saved), first = project(saved), cached = project(JSON.parse(JSON.stringify(first)) as ModelDescriptor);
    expect(saved).toEqual(original);
    expect(quality(first)).toEqual(quality(saved)); expect(quality(cached)).toEqual(quality(saved));
    expect(quality(cached)?.default).toBeUndefined(); expect(quality(cached)?.options).toBeUndefined();
    expect(quality(cached)?.examples).toEqual([{ value: "high", label: "高（接口文档示例）" }]);
    const old = structuredClone(saved);
    delete quality(old)!.examples;
    expect(quality(project(old))?.examples).toEqual(quality(cached)?.examples);
    const configured = withCurrentImageRequestParameters(connection, [old])[0]!;
    const panel = (parameters: Record<string, unknown>) => renderToStaticMarkup(React.createElement(NodeParameterFields, {
      nodeId: "saved-wolf", nodeType: "image-generation", provider: "langframe", model: configured, parameters,
      onChange: vi.fn(), operation: "image.generate", panelPresentation: true, showAdvanced: false }));
    expect(panel({ quality: "high" })).toContain("高（接口文档示例）");
    expect(panel({})).toContain("供应商默认");
    expect(panel({ quality: "saved-custom-value" })).toContain('value="saved-custom-value"');
    expect(quality(withCurrentImageRequestParameters(connection, [
      { ...old, metadata: { ...old.metadata, imageRejectedQualities: ["high"] } },
    ])[0]!)?.examples).toBeUndefined();
    expect(normalizedParametersForModel("image-generation", "langframe", cached, {})).not.toHaveProperty("quality");
    for (const selected of ["high", "saved-custom-value"]) {
      const values = normalizedParametersForModel("image-generation", "langframe", cached, { quality: selected });
      expect(JSON.parse(JSON.stringify(values)).quality).toBe(selected);
    }
    expect(parameterDescriptorsFor("image-generation", "langframe", cached).find(p => p.key === "quality")).toEqual(quality(saved));
    expect(cached.operations).toEqual(saved.operations); expect(cached.limits).toEqual(saved.limits);
  });
  it("keeps an explicit quality prohibition above the open-string declaration", () => {
    const model = catalog.models.find(m => m.id === "nano-banana-2")!;
    const denied = { ...model, metadata: { ...model.metadata, imageQualityParameterUnsupported: true, imageUnsupportedParameters: ["quality"] } };
    expect(quality(project(denied))).toBeUndefined();
  });
  it("keeps an exact fixed quality as its own enum rather than reopening arbitrary input", () => {
    const model = catalog.models.find(m => m.id === "nano-banana-2")!;
    const fixed = project({ ...model, metadata: { ...model.metadata, fixedQuality: "high" } });
    expect(quality(fixed)).toMatchObject({ control: "select", default: "high", options: [{ value: "high" }] });
  });
  it("does not promote a foreign origin's reused Langframe metadata into this supplier contract", () => {
    const model = catalog.models.find(m => m.id === "nano-banana-2")!;
    expect(quality(project(model, { ...connection, config: { ...connection.config, baseUrl: "https://other.example/v1" } }))).toBeUndefined();
  });
  it.each(["manual", "paid-test"])("preserves an existing %s contract exactly", source => {
    const model = { ...catalog.models.find(m => m.id === "nano-banana-2")!, metadata: { source } };
    expect(project(model)).toBe(model);
  });
  it.each(["4", "6"])("does not restore a quality field forbidden by the current We-AI CODEX group %s", groupId => {
    const current = { provider: "openai", config: { baseUrl: "https://asian-acc.we-token.cc/v1", accountKeyGroupId: groupId } };
    const descriptor = applyWeAIDocumentedImageContract(current, { id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate"] });
    const weai: SupplierRecord = { ...supplier, siteUrl: "https://asian-acc.we-token.cc", apiUrl: "https://asian-acc.we-token.cc/v1", supplierKey: "weai" };
    const result = effectiveImageCapabilities({ supplier: weai, connection: { ...current, id: "offline-codex" }, model: descriptor, fingerprint: "offline-exact-group" }).model;
    expect(quality(result)).toBeUndefined(); expect(result.metadata?.imageQualityParameterUnsupported).toBe(true);
  });
});
