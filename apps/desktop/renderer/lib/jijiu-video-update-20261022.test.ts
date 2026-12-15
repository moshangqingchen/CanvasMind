import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { normalizedParametersForModel } from "./model-parameters";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";
vi.mock("../components/ui/Dropdown", async () => ({ Dropdown: (await import("./test-helpers/parameter-dropdown.test-helper")).StaticParameterDropdown }));
describe("Jijiu current contracts survive persisted protocol rebinding", () => {
  it.each([["wan3.0-video特价720", "视频WAN3", "720p"], ["wan3.0-video特价1080", "视频WAN3", "1080p"], ["Minimax-h3-933特价", "视频-MnimaxH3", "768p"], ["SD2.0特价933-线路七", "视频SD2.0", "720p"]])("rebinds %s from unknown cache and keeps the actual selected values", (id, group, resolution) => {
    vi.stubGlobal("React", React);
    try {
      const stale = { id: id!, name: id!, operations: [], metadata: { protocol: "unknown", canvasRunnable: false, canvasUnavailableReason: "尚未验证该模型的画布调用协议" } } as ModelDescriptor;
      const connection = { id: "offline", provider: "openai", config: { baseUrl: "https://newapi.jijiucanvas.com/v1", modelGroup: group, accountKeyGroup: group, scannedModelIds: [id], modelCatalogModels: [stale], modelScanStatus: "live" } };
      const first = bindScannedModelProtocols(connection, [stale]);
      const persisted = JSON.parse(JSON.stringify({ ...connection, config: { ...connection.config, modelCatalogModels: first.models, ...(first.connector ? { connector: first.connector } : {}) } }));
      const model = bindScannedModelProtocols(persisted, first.models).models[0]!;
      expect(model.metadata).toMatchObject({ jijiuVideoContract: true, canvasRunnable: true, videoContractCheckedAt: id === "wan3.0-video特价1080" || id === "Minimax-h3-933特价" ? "2026-11-18" : "2026-10-22" });
      const selected = { duration: 15, resolution, aspect_ratio: "16:9" };
      expect(normalizedParametersForModel("video-generation", "openai", model, selected)).toEqual(selected);
      const html = renderToStaticMarkup(React.createElement(NodeParameterFields, { nodeId: "fixture", nodeType: "video-generation", provider: "openai", model, parameters: selected, onChange: () => {} }));
      expect(html).toContain(resolution); expect(html).toContain("16:9"); expect(html).not.toContain("未知协议");
    } finally { vi.unstubAllGlobals(); }
  });
});

