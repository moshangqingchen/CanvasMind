import { describe, expect, it } from "vitest";
import { applyVerifiedImage25Capabilities } from "./verified-image25-capabilities";
import { bindScannedModelProtocols } from "./scanned-model-protocols";
import {
  mikotoConnectionConfig,
  MIKOTO_IMAGE_1K_GROUP,
  MIKOTO_IMAGE_4K_GROUP,
  MIKOTO_IMAGE_HIGH_GROUP,
  MIKOTO_IMAGE_MEDIUM_GROUP,
  MIKOTO_IMAGE_MEDIUM_GROUP_LEGACY,
} from "./mikoto-presets";
import {
  cangyuanCatalogFromPricing,
  cangyuanConnectorForModels,
} from "./cangyuan-catalog";
import { cangyuanCurrentTransport, type ModelDescriptor } from "@super-canvas/providers";
import { parametersWithDefaults } from "./model-parameters";
import { resolutionTierShortcuts, sizeOnTierChange } from "../features/canvas/parameters/parameter-fields";

const model: ModelDescriptor = {
  id: "gpt-image-2.5-flare",
  name: "Flare",
  operations: ["image.generate"],
};
describe("verified supplier 2.5 capabilities", () => {
  it("keeps exact image capability evidence available to an agent-labelled mixed Key", () => {
    const connection = { provider: "openai", config: { usage: "agent", supplierKey: "frimodel", baseUrl: "https://api.frimodel.com/v1", modelGroup: "gpt_image_adobe" } };
    const result = applyVerifiedImage25Capabilities(connection, { ...model, id: "gpt-image-2.5-sunburst-adobe" });
    expect(result.parameters?.find(parameter => parameter.key === "quality")?.options?.map(option => option.value)).toContain("max");
    expect(applyVerifiedImage25Capabilities({ ...connection, config: { ...connection.config, baseUrl: "https://other.example/v1" } }, model)).toEqual(model);
  });
  it.each([[MIKOTO_IMAGE_HIGH_GROUP, "high"], [MIKOTO_IMAGE_MEDIUM_GROUP, "medium"], [MIKOTO_IMAGE_MEDIUM_GROUP_LEGACY, "medium"]])(
    "adds documented size and restricted quality to cached custom group %s", (group, quality) => {
      const connection = { provider: "openai", config: { supplierKey: "mikoto", baseUrl: "https://api.mikoto.vip", customGroup: true,
        accountKeyGroupId: quality === "medium" ? "16" : "39", modelGroup: group } };
      const scanned: ModelDescriptor = { id: "gpt-image-2", name: "gpt-image-2", operations: ["image.generate", "image.edit"], metadata: { canvasRunnable: true, supplierGroupDescription: quality === "high" ? "能高质量" : "只能中质量", priceLabel: "当前分组价格" } };
      const result = bindScannedModelProtocols(connection, [scanned]).models[0]!;
      const size = result.parameters!.find(p => p.key === "size")!;
      expect(resolutionTierShortcuts(size).map(t => t.label)).toEqual(quality === "medium" ? ["2K"] : ["2K", "4K"]);
      expect(size.options?.map(o => o.value)).toEqual(expect.arrayContaining(quality === "medium"
        ? ["2560x1440", "1152x2048"] : ["2560x1440", "3840x2160", "2160x3840"]));
      if (quality === "medium") {
        expect(size.options?.some(option => option.label.startsWith("4K"))).toBe(false);
        expect(result.metadata?.imageFixedResolution).toBe("2K");
      }
      expect(result.parameters?.find(p => p.key === "quality")).toMatchObject({ default: quality, options: [{ label: quality === "high" ? "高" : "中", value: quality }] });
      expect(result.metadata?.priceLabel).toBe("当前分组价格");
      expect(result.metadata?.imageCapabilitiesSource).toBe("supplier-group-and-api-docs");
      expect(bindScannedModelProtocols(connection, [result]).models[0]).toEqual(result);
      for (const different of [{ ...connection, config: { ...connection.config, baseUrl: "https://another.invalid" } }, { ...connection, config: { ...connection.config, accountKeyGroupId: undefined, modelGroup: "unknown" } }])
        expect(bindScannedModelProtocols(different, [scanned]).models[0]?.parameters).toBeUndefined();
      expect(bindScannedModelProtocols(connection, [{ ...scanned, id: "gpt-image-2.5" }]).models[0]?.parameters).toBeUndefined();
      const denied = { ...scanned, metadata: { canvasRunnable: false, canvasUnavailableReason: "403 当前 Key 未开通" } };
      expect(bindScannedModelProtocols(connection, [denied]).models[0]?.metadata?.canvasRunnable).toBe(false);
    },
  );
  it("recognizes the official medium identity without granting the legacy name to another custom group", () => {
    const scanned: ModelDescriptor = { id: "gpt-image-2", name: "Image 2", operations: ["image.generate", "image.edit"] };
    const config = { supplierKey: "mikoto", baseUrl: "https://api.mikoto.vip", customGroup: true,
      modelGroup: MIKOTO_IMAGE_MEDIUM_GROUP_LEGACY, accountKeyGroupId: "16" };
    const project = (patch: Record<string, unknown> = {}) => applyVerifiedImage25Capabilities({ provider: "openai", config: { ...config, ...patch } }, scanned);
    expect(project({ modelGroup: "保存的旧显示名" }).parameters?.some(field => field.key === "size")).toBe(true);
    expect(project({ accountKeyGroupId: "39" })).toBe(scanned);
    expect(project({ accountKeyGroupId: undefined })).toBe(scanned);
    expect(project({ accountKeyGroupId: undefined, customGroup: false }).parameters?.some(field => field.key === "size")).toBe(true);
    expect(project({ manualProtocol: true })).toBe(scanned);
    expect(applyVerifiedImage25Capabilities({ provider: "openai", config }, { ...scanned, metadata: { source: "manual" } }).parameters).toBeUndefined();
  });
  it("opens all six Sunburst options after max passed despite an earlier xhigh timeout", () => {
    const result = applyVerifiedImage25Capabilities(
      {
        provider: "openai",
        config: {
          supplierKey: "frimodel",
          baseUrl: "https://api.frimodel.com/v1",
          modelGroup: "gpt_image_adobe",
        },
      },
      { ...model, id: "gpt-image-2.5-sunburst-adobe" },
    );
    const values = result.parameters
      ?.find((p) => p.key === "quality")
      ?.options?.map((o) => o.value);
    expect(values).toEqual(["auto", "low", "medium", "high", "xhigh", "max"]);
  });
  it("upgrades an existing cached Mikoto model and its runtime connector together", () => {
    const connection = {
      provider: "rest",
      config: mikotoConnectionConfig(MIKOTO_IMAGE_4K_GROUP),
    };
    const result = bindScannedModelProtocols(connection, [model]);
    const m = result.models[0]!;
    expect(
      m.parameters
        ?.find((p) => p.key === "quality")
        ?.options?.map((o) => o.value),
    ).toEqual(["auto", "low", "medium", "high", "xhigh", "max"]);
    expect(
      m.parameters?.find((p) => p.key === "size")?.options?.map((o) => o.value),
    ).toEqual(
      expect.arrayContaining([
        "auto",
        "1024x1024",
        "2048x2048",
        "3840x2160",
      ]),
    );
    expect(m.metadata?.imageUserSizePresetTiers).toEqual(["1K", "2K", "4K"]);
    expect(m.operations).toContain("image.edit");
    expect(result.connector?.models).toEqual([m]);
    expect(bindScannedModelProtocols(connection, result.models).models).toEqual(
      result.models,
    );
  });
  it.each([
    {
      supplierKey: "mikoto",
      modelGroup: "unknown-image-group",
      baseUrl: "https://api.mikoto.vip",
    },
    {
      supplierKey: "mikoto",
      modelGroup: MIKOTO_IMAGE_4K_GROUP,
      baseUrl: "https://other.example",
    },
    {
      supplierKey: "chentu",
      modelGroup: "1k低价生图",
      baseUrl: "https://tu.988236.xyz/v1",
    },
  ])(
    "leaves an unverified group/host unchanged: $modelGroup $baseUrl",
    (config) => {
      expect(
        applyVerifiedImage25Capabilities({ provider: "rest", config }, model),
      ).toBe(model);
    },
  );
  it("repairs cached Mikoto Flare presets without treating the group name as a pixel limit", () => {
    const connection = {
      provider: "rest",
      config: mikotoConnectionConfig(MIKOTO_IMAGE_1K_GROUP),
    };
    const initial = bindScannedModelProtocols(connection, [model]);
    const repaired = bindScannedModelProtocols(
      { ...connection, config: { ...connection.config, connector: initial.connector } },
      initial.models,
    );
    const descriptor = repaired.models[0]!;
    const size = descriptor.parameters?.find(p => p.key === "size");
    expect(size?.options).toHaveLength(34);
    expect(descriptor.metadata?.imageUserSizePresetTiers).toEqual(["1K", "2K", "4K"]);
    expect(descriptor.metadata?.imageObservedOutputDimensions).toMatchObject({ width: 1672, height: 941,
      requestedWidth: 3840, requestedHeight: 2160 });
    expect(size?.options?.map(o => o.value)).toEqual(expect.arrayContaining([
      "auto", "1360x768", "768x1360", "1552x672", "672x1552", "3840x2160",
    ]));
    expect(descriptor.parameters?.find(p => p.key === "quality")).toMatchObject({
      default: "max",
      options: ["auto", "low", "medium", "high", "xhigh", "max"].map(value => ({ value })),
    });
    expect(descriptor.metadata?.imageUserQualityPresetSource).toBe("user-request");
    expect(repaired.connector?.models).toEqual(repaired.models);
    expect(repaired.models).toEqual(initial.models);
    const sunburst = applyVerifiedImage25Capabilities(connection, {
      ...descriptor, id: "gpt-image-2.5-sunburst", metadata: {},
    });
    expect(sunburst.parameters?.find(p => p.key === "size")?.options?.map(option => option.value)).toContain("3840x2160");
    expect(sunburst.metadata?.imageSizeSourceKind).toBe("user-request");
    expect(sunburst.parameters?.find(p => p.key === "size")?.allowCustomValue).toBe(true);
    expect(sunburst.metadata?.imageAspectRatiosVerifiedAt).toBeUndefined();
    const denied = { ...descriptor, metadata: { canvasRunnable: false, canvasUnavailableReason: "403 权限拒绝" } };
    expect(applyVerifiedImage25Capabilities(connection, denied)).toBe(denied);
  });
  it("restores the documented lower tiers on a cached Mikoto native 4K GPT Image 2", () => {
    const connection = { provider: "rest", config: mikotoConnectionConfig(MIKOTO_IMAGE_4K_GROUP) };
    const old = { ...model, id: "gpt-image-2", parameters: [{ key: "size", label: "尺寸", control: "dimensions" as const, options: [{ label: "4K 方图", value: "2160x2160" }] }] };
    const updated = bindScannedModelProtocols(connection, [old]);
    const size = updated.models[0]!.parameters!.find(p => p.key === "size")!;
    expect(resolutionTierShortcuts(size).map(t => t.label)).toEqual(["1K", "2K", "4K"]);
    expect(size.options?.map(o => o.value)).toContain("2560x1440");
    expect(updated.connector?.models).toEqual(updated.models);
  });
  it("does not turn a key denial into a runnable model", () => {
    const denied = {
      ...model,
      metadata: {
        canvasRunnable: false,
        canvasUnavailableReason: "403 权限拒绝",
      },
    };
    expect(
      applyVerifiedImage25Capabilities(
        {
          provider: "rest",
          config: mikotoConnectionConfig(MIKOTO_IMAGE_4K_GROUP),
        },
        denied,
      ),
    ).toBe(denied);
  });
  it.each(["flare", "sunburst"])(
    "keeps Chentu Adobe %s tiers scoped to its own generation evidence",
    (variant) => {
      const result = applyVerifiedImage25Capabilities(
        {
          provider: "openai",
          config: {
            supplierKey: "chentu",
            modelGroup: "低价Adobe生图",
            baseUrl: "https://tu.988236.xyz/v1",
          },
        },
        { ...model, id: `gpt-image-2.5-${variant}` },
      );
      const sizes =
        result.parameters?.find((p) => p.key === "size")?.options ?? [];
      expect(sizes).toHaveLength(variant === "flare" ? 9 : 7);
      expect(sizes.some((o) => o.value === "3840x2160")).toBe(true);
      expect(sizes.some((o) => o.label.startsWith("2K"))).toBe(true);
      if (variant === "sunburst") {
        expect(sizes.filter(o => o.label.startsWith("2K")).every(o => o.label.includes("历史请求样本"))).toBe(true);
        expect(result.metadata?.image2KVerifiedAt).toBeUndefined();
      }
      expect(
        result.parameters
          ?.find((p) => p.key === "quality")
          ?.options?.map((o) => o.value),
      ).toEqual(["auto", "low", "medium", "high", "xhigh", "max"]);
    },
  );
  it("refreshes cached Chentu Flare 2K controls and runtime parameters together", () => {
    const connection = {
      provider: "openai",
      config: { supplierKey: "chentu", modelGroup: "低价Adobe生图", baseUrl: "https://tu.988236.xyz/v1" },
    };
    const cached = applyVerifiedImage25Capabilities(connection, model);
    cached.parameters = cached.parameters?.map(p => p.key === "size"
      ? { ...p, options: p.options?.filter(o => !o.label.startsWith("2K")) }
      : p);
    const bound = bindScannedModelProtocols(connection, [cached]);
    const updated = bound.models[0]!;
    const size = updated.parameters!.find(p => p.key === "size")!;
    const twoK = size.options!.filter(o => o.label.startsWith("2K"));
    expect(twoK.length).toBeGreaterThanOrEqual(11);
    expect(updated.metadata?.imageUserSizePresetSource).toBe("user-request");
    expect(resolutionTierShortcuts(size).map(t => t.label)).toEqual(["1K", "2K", "4K"]);
    expect(sizeOnTierChange(size, "3840x2160", "2K")).toBe("2720x1536");
    expect(sizeOnTierChange(size, "2160x3840", "2K")).toBe("1536x2720");
    expect(parametersWithDefaults(updated.parameters!, { size: "auto", size_tier: "2K" })).toMatchObject({
      size: "auto", size_tier: "2K", quality: "max",
    });
    // OpenAI adapters consume the model parameters directly, without a REST connector.
    expect(bound.connector).toBeUndefined();
    expect(updated.metadata).toMatchObject({ image2KVerifiedAt: "2026-09-14", image2KAllowsApproximateOutput: true });
    expect(bindScannedModelProtocols(connection, bound.models).models).toEqual(bound.models);
  });
  it("offers only exact 1K/2K on Cyber Afei, without adding ignored quality values", () => {
    const m = applyVerifiedImage25Capabilities(
      {
        provider: "rest",
        config: {
          supplierKey: "cyberafei",
          baseUrl: "https://api.3365api.cn",
          modelGroup: "image-2稳定生图",
        },
      },
      { ...model, id: "gpt-image-2.5" },
    );
    expect(m.parameters?.find((p) => p.key === "size")?.options).toHaveLength(
      3,
    );
    expect(m.parameters?.find((p) => p.key === "quality")).toBeUndefined();
  });
  it.each(["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"].flatMap(family => ["1k", "2k", "4k"].map(tier => ({ family, tier }))))(
    "keeps Cangyuan $family $tier as a separate SKU and forwards quality/reference inputs",
    ({ family, tier }) => {
      const id = `${family}-${tier}`;
      const catalog = cangyuanCatalogFromPricing({
        data: [
          {
            model_name: id,
            request_unit: "image",
            enable_groups: ["IMAGE"],
            image_ui_params: {
              referenceLimits: { images: 9 },
              params: {
                customDimensions: { enabled: true },
                quality: {
                  enabled: true,
                  options: ["medium", "low", "high", "xhigh", "max"].map(
                    (value) => ({ label: value, value }),
                  ),
                },
              },
            },
          },
        ],
      });
      const models = catalog.groups.IMAGE!;
      const m = models.find((m) => m.id === id)!;
      const cached = applyVerifiedImage25Capabilities(
        {
          provider: "rest",
          config: {
            supplierKey: "cangyuan",
            baseUrl: "https://ai.cangyuansuanli.cn",
            modelGroup: "IMAGE",
          },
        },
        {
          ...m,
          parameters: m.parameters?.map((p) =>
            p.key === "size"
              ? {
                  ...p,
                  options: [
                    {
                      label: `${tier.toUpperCase()} · 1:1`,
                      value: "1024x1024",
                    },
                  ],
                }
              : p,
          ),
        },
      );
      expect(
        cached.parameters?.find((p) => p.key === "size")?.options,
      ).toHaveLength(0);
      expect(m.parameters?.find((p) => p.key === "size")?.options).toHaveLength(
        0,
      );
      expect(m.operations).toContain("image.edit");
      expect(m.parameters?.find((p) => p.key === "quality")).toMatchObject({
        label: "质量",
        default: family === "gpt-image-2" ? "high" : "max",
      });
      expect(
        m.parameters
          ?.find((p) => p.key === "size")
          ?.options?.every(
            (o) => o.value === "auto" || o.label.startsWith(tier.toUpperCase()),
          ),
      ).toBe(true);
      expect(cangyuanConnectorForModels("IMAGE", [m]).modelOverrides?.[id]).toBeUndefined();
      const override = cangyuanCurrentTransport(id);
      expect(override?.submit?.mappings).toContainEqual(
        expect.objectContaining({ target: "/quality" }),
      );
      expect(
        override?.operationOverrides?.["image.edit"]?.submit?.mappings,
      ).toContainEqual(expect.objectContaining({ target: "/images" }));
    },
  );
});
