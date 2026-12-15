import { describe, expect, it } from "vitest";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { applySupplierImageConstraints } from "@super-canvas/providers/supplier-image-constraints";
import { MIKOTO_IMAGE_MEDIUM_GROUP, mikotoGroup, normalizeMikotoGroupId } from "./mikoto-presets";
import { reconcileSupplierGroupNames } from "./supplier-group-reconciliation";

describe("Mikoto group16 rename with retained custom connector", () => {
  it("renames official group fields by stable ID and preserves the custom connector and selected parameters", () => {
    const supplier = { id: "mikoto", state: { sourceId: "same-source" } } as SupplierRecord;
    const connection: ProviderConnectionRecord = { id: "saved-connection", name: "用户名称", provider: "rest", encryptedSecret: "untouched-ciphertext", createdAt: "before", updatedAt: "before",
      config: { supplierId: supplier.id, supplierSourceId: supplier.state!.sourceId, accountKeyGroupId: "16", accountKeyGroup: "生图（2k4k 中质量）", modelGroup: "生图（2k4k 中质量）", customGroup: true,
        baseUrl: "https://api.mikoto.vip", usage: "canvas", connector: { submit: { path: "/v1/images/generations/async" }, customMapping: true },
        defaultParameters: { size: "3840x2160", quality: "medium" } } };
    const fresh = [{ id: MIKOTO_IMAGE_MEDIUM_GROUP, label: MIKOTO_IMAGE_MEDIUM_GROUP, supplierGroupId: "16", source: "catalog" as const,
      models: [], details: { source: "key-groups" as const, description: "只有2.0的2k 只能中质量 0.07一张" } }];
    const updated = reconcileSupplierGroupNames(supplier, [connection], fresh)[0]!;
    expect(updated.config).toEqual({ ...connection.config, accountKeyGroup: MIKOTO_IMAGE_MEDIUM_GROUP, modelGroup: MIKOTO_IMAGE_MEDIUM_GROUP });
    expect(updated.encryptedSecret).toBe(connection.encryptedSecret);
    expect(updated.config.connector).toBe(connection.config.connector);
    expect(updated.config.defaultParameters).toBe(connection.config.defaultParameters);
  });
  it("normalizes the old preset alias and projects the same fixed quality after a saved-name refresh", () => {
    expect(normalizeMikotoGroupId("生图（2k4k 中质量）")).toBe(MIKOTO_IMAGE_MEDIUM_GROUP);
    const model = mikotoGroup(MIKOTO_IMAGE_MEDIUM_GROUP)!.models[0]!;
    for (const modelGroup of [MIKOTO_IMAGE_MEDIUM_GROUP, "生图（2k4k 中质量）"]) {
      const projected = applySupplierImageConstraints({ provider: "rest", config: { baseUrl: "https://api.mikoto.vip", customGroup: true, accountKeyGroupId: "16", modelGroup } }, model);
      expect(projected.metadata?.imageResolutionTiers).toEqual(["2K"]);
      expect(projected.parameters?.find(p => p.key === "quality")?.options?.map(o => o.value)).toEqual(["medium"]);
    }
  });
});
