import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cangyuanCatalogFromPricing, cangyuanConnectorForModels } from "./cangyuan-catalog";
import { cangyuanImageConnectionConfig } from "./provider-presets";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import { modelPriceSummary } from "./model-display";
import { parametersWithDefaults } from "./model-parameters";

const fixture = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/cangyuan-contract-update-20261022.json", import.meta.url), "utf8"));
describe("Cangyuan current catalog to saved model controls", () => {
  it.each(["VIDEO", "全模型-无claude/gpt"] as const)("keeps %s new IDs, own quotes and native request fields through cached rebind", group => {
    const catalog = cangyuanCatalogFromPricing({ data: fixture.pricingRows, group_ratio: fixture.groupRatios }, fixture.checkedAt);
    const models = catalog.groups[group], config = { ...cangyuanImageConnectionConfig(group), scannedModelIds: models.map(m => m.id), modelScanStatus: "live", accountKeyGroup: group };
    const bound = bindScannedModelProtocols({ provider: "rest", config }, models);
    for (const [id, resolution, amount] of [["wan6-wan3.0", "720P", "2.4"], ["sd7-seedance-2.0-720p", "720p", "4.9"],
      ["sd7-seedance-2.0-1080p", "1080p", "6.9"], ["kling-o3", "1080p", "3.2"]]) {
      const model = bound.models.find(m => m.id === id)!;
      expect(model.metadata?.canvasRunnable, `${id}: ${model.metadata?.canvasUnavailableReason}`).not.toBe(false);
      expect(modelPriceSummary(model, { resolution, duration: 10 })).toContain(amount);
      const restored = JSON.parse(JSON.stringify(model));
      const reopened = bindScannedModelProtocols({ provider: "rest", config: { ...config, connector: cangyuanConnectorForModels(group, [restored]) } }, [restored]).models[0]!;
      expect(reopened.parameters).toEqual(model.parameters);
      expect(modelPriceSummary(reopened, { resolution, duration: 10 })).toContain(amount);
      const saved = { duration: 12, aspect_ratio: "16:9", resolution: id === "wan6-wan3.0" ? "1080P" : "1080p" };
      expect(parametersWithDefaults(reopened.parameters!, saved)).toMatchObject(saved);
    }
  });
  it("does not repair a saved permission denial or add a model absent from the current Key", () => {
    const catalog = cangyuanCatalogFromPricing({ data: fixture.pricingRows, group_ratio: fixture.groupRatios }, fixture.checkedAt);
    const model = catalog.groups.VIDEO.find(m => m.id === "wan6-wan3.0")!;
    const config = { ...cangyuanImageConnectionConfig("VIDEO"), scannedModelIds: [model.id], modelScanStatus: "live", accountKeyGroup: "VIDEO" };
    const denied = { ...model, metadata: { ...model.metadata, canvasRunnable: false, canvasUnavailableReason: "403 当前Key权限拒绝" } };
    expect(bindScannedModelProtocols({ provider: "rest", config }, [denied]).models[0]?.metadata?.canvasUnavailableReason).toBe(denied.metadata.canvasUnavailableReason);
    const missing = bindScannedModelProtocols({ provider: "rest", config: { ...config, scannedModelIds: [] } }, [model]);
    expect(missing.models[0]?.metadata?.canvasRunnable).toBe(false);
    expect(missing.connector?.models?.some(m => m.id === model.id)).toBe(false);
  });
});
