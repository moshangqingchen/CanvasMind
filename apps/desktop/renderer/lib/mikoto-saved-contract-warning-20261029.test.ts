import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { applySupplierImageConstraints, supplierImageParameterIssues, mikotoDeclaredImageParameterIssues } from "@super-canvas/providers/supplier-image-constraints";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";
import { modelEstimatedQuote } from "./model-display";

vi.mock("../components/ui/Dropdown", async () => ({
  Dropdown: (await import("./test-helpers/parameter-dropdown.test-helper")).StaticParameterDropdown,
}));

const connection = { provider: "openai", config: { baseUrl: "https://api.mikoto.vip/v1", accountKeyGroupId: "16",
  accountKeyGroup: "生图（2k中质量）", modelGroup: "生图（2k中质量）" } };
const original: ModelDescriptor = { id: "gpt-image-2", name: "GPT Image 2", operations: ["image.generate", "image.edit"],
  metadata: { mikotoImageContract: true }, parameters: [
    { key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", default: "auto", allowCustomValue: true,
      options: [{ label: "自动", value: "auto" }, { label: "2K · 16:9 · 2560 × 1440", value: "2560x1440" },
        { label: "4K · 16:9 · 3840 × 2160", value: "3840x2160" }] },
    { key: "quality", label: "质量", control: "select", valueType: "string", default: "high",
      options: [{ label: "高", value: "high" }] },
  ], pricing: { kind: "per-image", currency: "USD", billingUnit: "image", unitAmount: 0.08, confidence: "exact", checkedAt: "2026-10-29T00:00:00Z" } };
const current = applySupplierImageConstraints(connection, original);

describe("saved Mikoto group16 limits in the actual parameter component", () => {
  beforeAll(() => vi.stubGlobal("React", React));
  afterAll(() => vi.unstubAllGlobals());

  it.each([
    { size: "3840x2160", size_tier: "4K", quality: "high" },
    { size: "3840x2160", quality: "medium" },
    { size: "2160x2160", quality: "medium" },
    { size: "2560x1440", quality: "high" },
    { size: "3000x1200", quality: "medium" },
  ])("shows existing wire restrictions without changing saved %j", saved => {
    const parameters = Object.freeze(saved), change = vi.fn();
    const issues = mikotoDeclaredImageParameterIssues(current, parameters);
    expect(issues.length).toBeGreaterThan(0);
    const wireIssues = supplierImageParameterIssues(connection, { connectionId: "test", idempotencyKey: "offline",
      model: current.id, operation: "image.generate", prompt: "", parameters });
    const restrictions = (items: typeof issues) => [...new Set(items.map(issue => `${issue.path}:${issue.code}`))].sort();
    expect(restrictions(issues)).toEqual(restrictions(wireIssues));
    const html = renderToStaticMarkup(React.createElement(NodeParameterFields, { nodeId: "saved-mikoto", nodeType: "image-generation",
      provider: "openai", model: current, parameters, onChange: change, panelPresentation: true }));
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="当前参数与目录数据"');
    for (const issue of issues) expect(html).toContain(issue.message);
    expect(change).not.toHaveBeenCalled();
    expect(parameters).toEqual(saved);
    expect(modelEstimatedQuote(current, parameters)).toBeUndefined();
  });

  it.each([{ size: "2560x1440", quality: "medium" }, { size: "2000x1300", quality: "medium" }, { size: "auto", quality: "medium" }])(
    "keeps declared and open legal dimensions selectable and quoted: %j", parameters => {
      expect(mikotoDeclaredImageParameterIssues(current, parameters)).toEqual([]);
      const html = renderToStaticMarkup(React.createElement(NodeParameterFields, { nodeId: "legal-mikoto", nodeType: "image-generation",
        provider: "openai", model: current, parameters, onChange: vi.fn(), panelPresentation: true }));
      expect(html).not.toContain('aria-label="当前参数与目录数据"');
      expect(modelEstimatedQuote(current, parameters)?.cost).toBe("0.08 USD");
    });

  it.each([
    { mikotoMediumGroupContractSource: "https://other.example/api/v1/groups/available" },
    { imageResolutionTierSource: "user-request" },
    { imageFixedResolution: "4K" },
    { imageQualityCompleteEnumSource: undefined },
    { source: "manual" },
    { source: "paid-test" },
    { protocolEvidence: "paid-test" },
  ])("does not borrow group16 limits for another contract or manual evidence: %j", metadata => {
    const other = { ...current, metadata: { ...current.metadata, ...metadata } };
    expect(mikotoDeclaredImageParameterIssues(other, { size: "3840x2160", quality: "high" })).toEqual([]);
  });
});
