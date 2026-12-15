import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  GenericRestAdapter,
  cangyuanCurrentModel,
  cangyuanCurrentTransport,
  cangyuanCurrentRequestIssues,
  type ProviderConnectionResolver,
} from "@super-canvas/providers";
import {
  cangyuanCatalogFromPricing,
  cangyuanConnectorForModels,
  loadCangyuanCatalog,
  refreshSavedCangyuanPrices,
} from "./cangyuan-catalog";
import { CANGYUAN_BACKUP_IMAGE_GROUP, cangyuanImageConnectionConfig } from "./provider-presets";
import { applySupplierCatalogPrices } from "./supplier-model-pricing";
import { modelEstimatedQuote, modelPriceSummary } from "./model-display";
import { modelPickerPriceCompact, modelPickerPriceData, modelPickerStructuredPrice } from "./model-picker-data";

it("reads current Vidu Q4 and WAN7 tariffs, operations and parameters back from the supplier catalog", () => {
  const pricingRows = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/cangyuan-video-pricing-20261119.json", import.meta.url), "utf8"));
  const catalog = cangyuanCatalogFromPricing({ group_ratio: { VIDEO: 1, "全模型-无claude/gpt": 1 }, data: pricingRows });
  const restored: typeof catalog = JSON.parse(JSON.stringify(catalog));
  expect(restored.groups.VIDEO).toHaveLength(2);
  expect(restored.groups["全模型-无claude/gpt"].map(model => model.id)).toEqual(restored.groups.VIDEO.map(model => model.id));
  const vidu = restored.groups.VIDEO.find(model => model.id === "vd1-vidu-q4")!;
  expect(vidu.operations).toEqual(["video.image-to-video"]);
  expect(vidu.limits).toMatchObject({ requiresInputImage: true, maxInputImages: 10, maxInputVideos: 0, maxInputAudios: 3 });
  expect(vidu.parameters?.find(parameter => parameter.key === "duration")).toMatchObject({ min: 2, max: 16, required: true });
  expect(vidu.parameters?.find(parameter => parameter.key === "resolution")?.default).toBe("720p");
  for (const [resolution, rate] of [["480p", "0.75"], ["720p", "0.85"], ["1080p", "0.95"]]) {
    expect(modelEstimatedQuote(vidu, { aspect_ratio: "21:9", resolution, duration: 16, has_reference_image: true })?.cost).toContain(`${rate} CNY`);
  }
  const wan = restored.groups.VIDEO.find(model => model.id === "wan7-wan3.0-3")!;
  expect(wan.limits).toMatchObject({ maxInputImages: 10, maxInputVideos: 5, maxInputAudios: 5 });
  expect(wan.parameters?.find(parameter => parameter.key === "aspect_ratio")?.options).toContainEqual({ label: "21:9", value: "21:9" });
  expect(wan.parameters?.find(parameter => parameter.key === "resolution")?.options?.map(option => option.value)).toEqual(["720p", "1080p"]);
  expect(modelEstimatedQuote(wan, { aspect_ratio: "21:9", resolution: "1080p", duration: 30 })?.cost).toContain("4.5 CNY");
});

it("uses current 1K image tiers for Gemini and Banana in both entitled Cangyuan groups", () => {
  const enable_groups = ["IMAGE", "全模型-无claude/gpt"];
  const previews = [
    { model_name: "gemini-3.1-flash-image-preview", model_price: 0.06, low: "0.08", medium: "0.08", high: "0.10" },
    { model_name: "gemini-3-pro-image-preview", model_price: 0.06, low: "0.09", medium: "0.09", high: "0.11" },
  ];
  const data = [
    ...previews.map(({ low, medium, high, ...row }) => ({ ...row, enable_groups, billing_mode: "tiered_expr",
      billing_capability: "image", supported_endpoint_types: ["openai-image"], image_ui_params: { params: {} },
      billing_expr: `has(param("quality"), "4k") ? tier("4k", n * ${high}) : has(param("quality"), "2k") ? tier("2k", n * ${medium}) : tier("1k", n * ${low})` })),
    ...([["nano-banana-pro-1k", 0.09], ["nano-banana2-1k", 0.08]] as const).map(([model_name, model_price]) => ({
      model_name, model_price, enable_groups, request_unit: "image", billing_mode: "per_request", supported_endpoint_types: ["openai-image"],
    })),
  ];
  const { groups } = cangyuanCatalogFromPricing({ group_ratio: { IMAGE: 1, "全模型-无claude/gpt": 1 }, data });
  for (const group of [groups.IMAGE, groups["全模型-无claude/gpt"]]) {
    for (const { model_name, low } of previews) {
      const model = group.find(item => item.id === model_name)!;
      expect(model.pricing?.billingUnit).toBe("image");
      expect(modelPriceSummary(model, { quality: "1k" })).toBe(`${low} CNY / 张`);
    }
    expect(group.find(model => model.id === "nano-banana-pro-1k")?.pricing?.unitAmount).toBe(0.09);
    expect(group.find(model => model.id === "nano-banana2-1k")?.pricing?.unitAmount).toBe(0.08);
  }
});

it("preserves both November video reference tariffs in saved inventories, table data and node estimates", () => {
  const data: { model_name: string; billing_expr: string }[] = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/cangyuan-video-pricing-20261118.json", import.meta.url), "utf8"));
  const catalog = cangyuanCatalogFromPricing({ group_ratio: { VIDEO: 1 }, data });
  const restored: typeof catalog = JSON.parse(JSON.stringify(catalog));
  const marketplace = restored.marketplaceGroups.find(group => group.id === "VIDEO")!;
  for (const row of data) {
    const item = restored.groups.VIDEO.find(model => model.id === row.model_name);
    expect(item?.pricing?.billingUnit).toBe(row.billing_expr.includes("vs") ? "second" : "request");
    expect(marketplace.models.find(model => model.id === row.model_name)?.capability).toBe("video");
  }
  const clip = restored.groups.VIDEO.find(model => model.id === "sd21-seedance-2.5-2")!;
  const mixed = { aspect_ratio: "16:9", duration: 5, resolution: "720p", has_reference_image: true, has_reference_audio: true, has_reference_video: true, reference_video_count: 2 };
  expect(modelPickerStructuredPrice(clip).tiers).toContainEqual(expect.objectContaining({ amount: 0.765, referenceVideoUnitAmount: 0.615 }));
  expect(modelPickerPriceData(clip)).toContain("0.765 CNY / 秒 + 参考视频 0.615 CNY / 段");
  expect(modelPickerPriceCompact(clip)).toContain("另计参考视频");
  expect(marketplace.models.find(model => model.id === clip.id)?.priceLabel).toContain("0.615/段");
  expect(modelEstimatedQuote(clip, mixed)?.cost).toMatch(/^5\.055 CNY/u);
  const slow = restored.groups.VIDEO.find(model => model.id === "sd23-seedance-2.5-slow")!;
  expect(slow.metadata?.referenceNeedsDuration).toBe(true);
  expect(modelEstimatedQuote(slow, mixed)?.cost).toMatch(/^4\.725 CNY/u);
  expect(modelEstimatedQuote(slow, { ...mixed, has_reference_video: false, reference_video_count: 0 })?.cost).toMatch(/^2\.625 CNY/u);
});

it("projects the current Flux and SD8 exact live rows into controls, transports and parameter-dependent quotes", () => {
  const evidence = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/cangyuan-contract-update-20261021.json", import.meta.url), "utf8"));
  const catalog = cangyuanCatalogFromPricing({ group_ratio: { IMAGE: 1, VIDEO: 1 }, data: evidence.pricingRows });
  for (const [id, amount] of [["flux-3-image", "8.498"], ["flux-3-klein", "0.56875"]] as const) {
    const model = catalog.groups.IMAGE.find(m => m.id === id)!;
    expect(model.operations).toEqual(["image.generate", "image.edit"]);
    expect(model.parameters?.find(p => p.key === "resolution")?.options?.some(o => o.value === "4K")).toBe(true);
    expect(modelPriceSummary(model, { resolution: "4K", n: 1 })).toContain(amount);
    expect(cangyuanCurrentTransport(id)?.operationOverrides?.["image.edit"]?.submit?.path).toBe("/v1/images/edits");
  }
  const sd8 = catalog.groups.VIDEO.find(m => m.id === "sd8-seedance-2.5-n")!;
  expect(sd8.parameters?.find(p => p.key === "resolution")?.default).toBe("480p");
  expect(modelPriceSummary(sd8, { resolution: "1080p", duration: 30 })).toContain("20.25");
  expect(modelPriceSummary(sd8, { resolution: "480p", duration: 30 })).toContain("9");
});

it("keeps October independent Image2/Grok quotes separate from the integrated x contract", () => {
  const catalog = cangyuanCatalogFromPricing({ group_ratio: { IMAGE: 1 }, data: [
    ...[["gpt-image-2", .017], ["gpt-image-2-2k", .07], ["gpt-image-2-4k", .08], ["grok-imagine-image", .039], ["grok-imagine-image-2.0", .039]].map(([model_name, model_price]) => ({ model_name, model_price, request_unit: "image", enable_groups: ["IMAGE"] })),
    { model_name: "gpt-image-2-x", model_price: .015, request_unit: "image", enable_groups: ["IMAGE"], billing_mode: "tiered_expr",
      billing_expr: 'param("tier") == "4k" ? tier("4k", n * 0.095) : param("tier") == "2k" ? tier("2k", n * 0.075) : param("tier") == "1k" ? tier("1k", n * 0.055) : tier("web", n * 0.015)' },
  ] });
  const models = new Map(catalog.groups.IMAGE.map(m => [m.id, m]));
  expect(models.get("gpt-image-2")?.pricing?.unitAmount).toBe(.017);
  expect(models.get("gpt-image-2-2k")?.pricing?.unitAmount).toBe(.07);
  expect(models.get("gpt-image-2-4k")?.pricing?.unitAmount).toBe(.08);
  expect(models.get("grok-imagine-image")?.pricing?.unitAmount).toBe(.039);
  expect(models.get("grok-imagine-image-2.0")?.pricing?.unitAmount).toBe(.039);
  expect(modelPriceSummary(models.get("gpt-image-2-x")!, { tier: "4k" })).toBe("0.095 CNY / 张");
  expect(models.get("gpt-image-2-x")?.metadata?.priceContractWarning).toContain("独立分档");
});

it("refreshes version-two saved quotes without widening the Key's model IDs", async () => {
  const fresh = { data: [{ model_name: "gpt-image-2", model_price: .017, request_unit: "image", enable_groups: ["IMAGE"] }, { model_name: "gpt-image-2-4k", model_price: .08, request_unit: "image", enable_groups: ["IMAGE"] }] };
  await loadCangyuanCatalog({ force: true, fetch: vi.fn(async () => Response.json(fresh)) });
  const models = [{ id: "gpt-image-2", name: "Old", operations: ["image.generate" as const], metadata: { cangyuanBillingVersion: 2, privatePermission: "keep" }, pricing: { kind: "per-image" as const, unitAmount: .015, currency: "CNY", checkedAt: "2026-10-06", confidence: "exact" as const } }];
  const refreshed = await refreshSavedCangyuanPrices({ provider: "rest", config: cangyuanImageConnectionConfig() }, models);
  expect(refreshed.map(m => m.id)).toEqual(["gpt-image-2"]);
  expect(refreshed[0]?.pricing?.unitAmount).toBe(.017);
  expect(refreshed[0]?.metadata).toMatchObject({ cangyuanBillingVersion: 3, privatePermission: "keep" });
});

it("retains exact Lyria catalog identity and prices without adding an active canvas music route", () => {
  const payload = { data: ["lyria-3-pro", "lyria-3.5"].map(model_name => ({ model_name, model_price: .1, enable_groups: ["全模型-无claude/gpt", "MUSIC"] })) };
  const original = JSON.stringify(payload), catalog = cangyuanCatalogFromPricing(payload);
  expect(catalog.groups["全模型-无claude/gpt"]).toEqual([]);
  const music = catalog.marketplaceGroups.find(g => g.id === "MUSIC")!.models;
  expect(music.map(model => model.id).sort()).toEqual(["lyria-3-pro", "lyria-3.5"].sort());
  expect(music.every(model => model.capability === "audio" && model.priceLabel === "¥0.10/请求")).toBe(true);
  expect(JSON.stringify(payload)).toBe(original);
});

it("keeps documented quality billing through a newer text-only catalog refresh", () => {
  const model = cangyuanCatalogFromPricing({ data: [{ model_name: "gpt-image-2.5-flare-4k", model_price: 0.2,
    request_unit: "image", enable_groups: ["IMAGE"], billing_mode: "tiered_expr",
    billing_expr: '(param("quality") == "xhigh" || param("quality") == "max") ? tier("xhigh", n * 0.40) : tier("std", n * 0.20)',
  }] }).groups.IMAGE[0]!;
  const refreshed = applySupplierCatalogPrices([model], "IMAGE", { kind: "newapi", status: "live", checkedAt: "2099-01-01", groups: [{ id: "IMAGE", label: "IMAGE", source: "catalog", models: [{ id: model.id, capability: "image", priceLabel: "¥0.20/张" }] }] })[0]!;
  expect(modelPriceSummary(refreshed, { quality: "max" })).toBe("0.4 CNY / 张");
  expect(modelPriceSummary(refreshed, { quality: "high" })).toBe("0.2 CNY / 张");
  expect(refreshed.name).not.toContain("¥0.20/张");
});

it.each(["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "nano-banana2-1k", "nano-banana2-2k", "nano-banana2-4k"])("keeps documented ratios instead of an empty pixel input for %s", (id) => {
  const model = cangyuanCatalogFromPricing({ data: [{ model_name: id, request_unit: "image", enable_groups: ["IMAGE"], image_ui_params: { params: {
    aspectRatio: { enabled: true, options: [{ value: "1:1", label: "1:1" }, { value: "16:9", label: "16:9" }] }, customDimensions: { enabled: true },
  } } }] }).groups.IMAGE[0]!;
  expect(model.parameters).toEqual(cangyuanCurrentModel({ id, name: id, operations: [] }).parameters);
  const ratios = model.parameters?.find(p => p.key === "aspect_ratio")?.options?.map(o => o.value);
  if (id.startsWith("gpt-image-2")) expect(ratios).toContain("9:21");
  else expect(ratios).not.toContain("9:21");
});

it("keeps the new 9:21 preference at a legal highest 4K custom size without weakening published pixel bounds", () => {
  const input = { connectionId: "offline", model: "gpt-image-2-4k", operation: "image.generate" as const,
    prompt: "offline", idempotencyKey: "offline", parameters: { aspect_ratio: "9:21", size: "1648x3840", quality: "high", n: 1 } };
  const before = structuredClone(input);
  expect(cangyuanCurrentRequestIssues(input, "https://ai.cangyuansuanli.cn")).toEqual([]);
  expect(input).toEqual(before);
  for (const size of ["1649x3840", "1648x3856", "512x512"]) expect(cangyuanCurrentRequestIssues({ ...input,
    parameters: { ...input.parameters, size } }, "https://ai.cangyuansuanli.cn")).not.toEqual([]);
});

it("adds Seedream's custom-size request presets without claiming exact output", () => {
  const model = cangyuanCatalogFromPricing({ data: [{ model_name: "doubao-seedream-5-0-pro", request_unit: "image", enable_groups: ["IMAGE"], image_ui_params: { params: { customDimensions: { enabled: true } } } }] }).groups.IMAGE[0]!;
  const sizes = model.parameters?.find(p => p.key === "size")?.options;
  expect(sizes?.map(o => o.value)).toEqual([]);
  expect(model.parameters?.find(p => p.key === "size")?.allowCustomValue).toBe(true);
  expect(model.parameters?.find(p => p.key === "size")).toMatchObject({ min: 1, step: 1 });
  expect(model.parameters?.find(p => p.key === "size")?.max).toBeUndefined();
  expect(model.metadata?.imagePixelBudgetPublished).toBe(false);
});

it("preserves Banana 4K documented pixels above the GPT edge limit", () => {
  const model = cangyuanCatalogFromPricing({
    data: [
      {
        model_name: "nano-banana-pro-4k",
        enable_groups: ["IMAGE"],
        request_unit: "image",
        image_ui_params: {
          params: {
            aspectRatio: {
              enabled: true,
              options: [
                { value: "1:1", width: 4096, height: 4096 },
                { value: "16:9", width: 5504, height: 3072 },
              ],
            },
            customDimensions: { enabled: true },
            quality: { enabled: false },
          },
        },
      },
    ],
  }).groups.IMAGE[0]!;
  expect(model.parameters?.find((p) => p.key === "size")).toMatchObject({ control: "dimensions", allowCustomValue: true });
  expect(model.metadata?.imageOutputDimensions).toBeUndefined();
  expect(model.metadata?.imageFixedResolution).toBeUndefined();
  expect(model.metadata?.imageNominalResolution).toBe("4K");
  expect(model.metadata?.imageCustomDimensionRules).toEqual({ minimumLongestEdge: 2049 });
  expect(model.parameters?.find(p => p.key === "aspect_ratio")?.options?.map(o => o.value)).toContain("16:9");
  expect(model.parameters?.some((p) => p.key === "quality")).toBe(false);
});

it("labels Gemini K-valued quality as resolution and defaults to 4K", () => {
  const model = cangyuanCatalogFromPricing({
    data: [
      {
        model_name: "gemini-3.1-flash-image-preview",
        enable_groups: ["IMAGE"],
        request_unit: "image",
        image_ui_params: {
          params: {
            quality: {
              enabled: true,
              options: ["1k", "2k", "4k"].map((value) => ({
                value,
                label: value,
              })),
            },
          },
        },
      },
    ],
  }).groups.IMAGE[0]!;
  expect(model.parameters?.find((p) => p.key === "quality")).toMatchObject({
    label: "输出分辨率",
    default: "4k",
  });
});

const pricingPayload = {
  group_ratio: {
    IMAGE: 1,
    VIDEO: 1,
    "LLM-GPT-plus": 0.075,
    "全模型-无claude/gpt": 1,
    备用image线路: 1,
  },
  usable_group: {
    IMAGE: "图片与视频创作",
    VIDEO: "视频创作",
    "LLM-GPT-plus": "GPT 对话线路",
  },
  data: [
    {
      model_name: "gpt-image-2",
      model_price: 0.02,
      tags: "image,gpt-image",
      request_unit: "image",
      enable_groups: ["IMAGE", "全模型-无claude/gpt"],
      api_doc: {
        modes: {
          async: {
            endpoints: [
              { method: "POST", path: "{{base}}/images/edits" },
              { method: "GET", path: "{{base}}/images/edits/{task_id}" },
            ],
            params: [
              { name: "image", description: "上传单张参考图文件" },
              { name: "image[]", description: "重复提交多张参考图" },
            ],
          },
        },
      },
    },
    {
      model_name: "new-image-model",
      model_price: 0.125,
      tags: "image,new",
      request_unit: "image",
      enable_groups: ["备用image线路"],
      image_ui_params: {
        params: {
          aspectRatio: {
            enabled: true,
            options: [
              { label: "方形", value: "1:1" },
              { label: "横屏", value: "16:9" },
            ],
          },
          count: { enabled: true, min: 1, max: 3 },
          background: {
            enabled: true,
            options: [
              { label: "自动", value: "auto" },
              { label: "不透明", value: "opaque" },
              { label: "透明", value: "transparent" },
            ],
          },
        },
      },
      api_doc: {
        modes: {
          sync: {
            params: [{ name: "images", description: "参考图数组" }],
          },
        },
      },
    },
    {
      model_name: "not-an-image-model",
      model_price: 1,
      tags: "text",
      request_unit: "token",
      enable_groups: ["IMAGE"],
    },
    {
      model_name: "veo-3-1",
      model_price: 0.9,
      billing_mode: "per_request",
      request_unit: "generation",
      enable_groups: ["IMAGE", "VIDEO", "全模型-无claude/gpt"],
      video_ui_params: {
        payloadBuilder: "chat-video",
        params: {
          duration: {
            enabled: true,
            min: 4,
            max: 8,
            numericOptions: [4, 6, 8],
          },
          ratio: {
            enabled: true,
            options: [
              { label: "横屏", value: "16:9" },
              { label: "竖屏", value: "9:16" },
            ],
          },
          resolution: {
            enabled: true,
            options: [
              { label: "720p", value: "720p" },
              { label: "1080p", value: "1080p" },
            ],
          },
          generateAudio: { enabled: true },
        },
        referenceLimits: { images: 2, videos: 0, audios: 0 },
      },
      api_doc: {
        request_json: { reference_mode: "frame" },
        params: [{ name: "generate_audio" }, { name: "images" }],
      },
    },
    {
      model_name: "gpt-5.4",
      quota_type: 0,
      model_ratio: 1.25,
      completion_ratio: 6,
      cache_ratio: 0.1,
      enable_groups: ["LLM-GPT-plus"],
      supported_endpoint_types: ["openai"],
    },
  ],
};

describe("Cangyuan live catalog", () => {
  it("uses marketplace group membership and live prices", () => {
    const catalog = cangyuanCatalogFromPricing(pricingPayload);

    expect(catalog.groups.IMAGE.map((model) => model.id)).toEqual([
      "gpt-image-2",
      "veo-3-1",
    ]);
    expect(catalog.groups.IMAGE[0]?.name).toBe("gpt-image-2（¥0.02/张）");
    expect(catalog.groups.IMAGE[0]).toMatchObject({
      operations: ["image.generate", "image.edit"],
      inputKinds: ["text", "image", "image[]"],
      limits: { maxInputImages: 9 },
    });
    expect(catalog.groups.IMAGE[1]).toMatchObject({
      id: "veo-3-1",
      name: "veo-3-1（¥0.90/次）",
      operations: ["video.generate", "video.image-to-video"],
      limits: { maxInputImages: 2, maxInputVideos: 0 },
      metadata: { referenceMode: "frame", payloadBuilder: "chat-video" },
    });
    expect(
      catalog.groups.IMAGE[1]?.parameters?.map((item) => item.key),
    ).toEqual(["duration", "aspect_ratio", "resolution", "generate_audio"]);
    expect(
      catalog.groups["全模型-无claude/gpt"].map((model) => model.id),
    ).toEqual(["gpt-image-2", "veo-3-1"]);
    expect(catalog.groups.VIDEO.map((model) => model.id)).toEqual(["veo-3-1"]);
    expect(catalog.groups[CANGYUAN_BACKUP_IMAGE_GROUP]).toEqual([
      expect.objectContaining({
        id: "new-image-model",
        name: "new-image-model（¥0.125/张）",
        operations: ["image.generate", "image.edit"],
        parameters: [
          expect.objectContaining({ key: "aspect_ratio" }),
          expect.objectContaining({
            key: "background",
            default: "auto",
            options: [
              { label: "自动", value: "auto" },
              { label: "不透明", value: "opaque" },
              { label: "透明", value: "transparent" },
            ],
          }),
          expect.objectContaining({ key: "n", max: 3 }),
        ],
      }),
    ]);
    expect(catalog.marketplaceGroups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "IMAGE",
          description: "图片与视频创作",
          canvasSupported: true,
        }),
        expect.objectContaining({
          id: "LLM-GPT-plus",
          canvasSupported: false,
          models: [
            expect.objectContaining({
              id: "gpt-5.4",
              capability: "chat",
              priceLabel: "输入 ¥0.1875/1M · 输出 ¥1.125/1M · 缓存 ¥0.0188/1M",
            }),
          ],
        }),
      ]),
    );
  });

  it("routes GPT Image 2 references through the JSON edits endpoint", async () => {
    const catalog = cangyuanCatalogFromPricing(pricingPayload);
    const connector = cangyuanConnectorForModels("IMAGE", catalog.groups.IMAGE);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "edit-1", status: "queued" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "edit-1",
            status: "completed",
            data: [{ url: "https://cdn.example.com/edited.png" }],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      );
    const resolver: ProviderConnectionResolver = {
      resolve: async () => ({
        id: "cangyuan",
        provider: "rest",
        apiKey: "test-key",
        baseUrl: "https://ai.cangyuansuanli.cn",
        settings: { ...cangyuanImageConnectionConfig(), connector },
      }),
    };
    const adapter = new GenericRestAdapter(resolver, { fetch: fetchMock });
    const request = {
      connectionId: "cangyuan",
      operation: "image.edit" as const,
      model: "gpt-image-2",
      prompt: "保留人物构图并改变服装",
      idempotencyKey: "run:edit",
      assets: [
        {
          id: "reference",
          kind: "image" as const,
          mimeType: "image/jpeg",
          filename: "reference.jpg",
          url: "https://assets.test/reference.jpg",
        },
      ],
      parameters: { aspect_ratio: "1:1", n: 1 },
    };

    await expect(adapter.validate(request)).resolves.toEqual({
      valid: true,
      issues: [],
    });
    const task = await adapter.submit(request);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://ai.cangyuansuanli.cn/v1/images/edits",
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      model: "gpt-image-2",
      prompt: "保留人物构图并改变服装",
      async: true,
      size: "1:1",
      response_format: "url",
    });
    expect(body.images).toHaveLength(1);
    expect(body.images[0]).toBe("https://assets.test/reference.jpg");

    await adapter.poll(task);
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "https://ai.cangyuansuanli.cn/v1/images/edits/edit-1",
    );
  });

  it.each(["1:1", "21:9"])("maps a documented GPT Image 2 ratio %s to size", async ratio => {
    const catalog = cangyuanCatalogFromPricing(pricingPayload);
    const connector = cangyuanConnectorForModels("IMAGE", catalog.groups.IMAGE);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "generate-1", status: "queued" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const adapter = new GenericRestAdapter(
      {
        resolve: async () => ({
          id: "cangyuan",
          provider: "rest",
          apiKey: "test-key",
          baseUrl: "https://ai.cangyuansuanli.cn",
          settings: { ...cangyuanImageConnectionConfig(), connector },
        }),
      },
      { fetch: fetchMock },
    );

    await adapter.submit({
      connectionId: "cangyuan",
      operation: "image.generate",
      model: "gpt-image-2",
      prompt: "正方形宣传图",
      idempotencyKey: "run:generate",
      parameters: { aspect_ratio: ratio, n: 1 },
      assets: [],
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      async: true,
      model: "gpt-image-2",
      prompt: "正方形宣传图",
      size: ratio,
      n: 1,
      response_format: "url",
    });
    expect(body).not.toHaveProperty("aspect_ratio");
    expect(body).not.toHaveProperty("quality");
  });

  it("polls asynchronous GPT Image tasks in the renamed backup group", async () => {
    const connector = cangyuanConnectorForModels(CANGYUAN_BACKUP_IMAGE_GROUP, [
      {
        id: "gpt-image-2-4k",
        name: "gpt-image-2-4k",
        operations: ["image.generate", "image.edit"],
        parameters: [
          {
            key: "aspect_ratio",
            label: "画面比例",
            control: "select",
            valueType: "string",
            options: [{ label: "1:1", value: "1:1" }],
          },
          {
            key: "background",
            label: "背景模式",
            control: "select",
            valueType: "string",
            default: "auto",
            options: [
              { label: "自动", value: "auto" },
              { label: "不透明", value: "opaque" },
              { label: "透明", value: "transparent" },
            ],
          },
          {
            key: "n",
            label: "生成张数",
            control: "number",
            valueType: "integer",
            min: 1,
            max: 1,
          },
        ],
      },
    ]);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "backup-4k", status: "queued" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "backup-4k",
            status: "completed",
            data: [{ url: "https://cdn.example.com/backup-4k.png" }],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "backup-edit", status: "queued" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "backup-edit",
            status: "completed",
            data: [{ url: "https://cdn.example.com/backup-edit.png" }],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      );
    const adapter = new GenericRestAdapter(
      {
        resolve: async () => ({
          id: "cangyuan-backup",
          provider: "rest",
          apiKey: "test-key",
          baseUrl: "https://ai.cangyuansuanli.cn",
          settings: { ...cangyuanImageConnectionConfig(CANGYUAN_BACKUP_IMAGE_GROUP), connector },
        }),
      },
      { fetch: fetchMock },
    );

    const generationRequest = {
      connectionId: "cangyuan-backup",
      operation: "image.generate" as const,
      model: "gpt-image-2-4k",
      prompt: "4K 方形海报",
      idempotencyKey: "run:backup-4k",
      parameters: {
        aspect_ratio: "1:1",
        n: 1,
      },
      assets: [],
    };
    // Current exact documentation declares transparent background.
    expect((await adapter.validate({ ...generationRequest, parameters: { ...generationRequest.parameters, background: "transparent" } })).valid).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    const task = await adapter.submit(generationRequest);
    await adapter.poll(task);

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://ai.cangyuansuanli.cn/v1/images/generations",
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "https://ai.cangyuansuanli.cn/v1/images/generations/backup-4k",
    );
    expect(
      JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
    ).not.toHaveProperty("background");

    const editTask = await adapter.submit({
      connectionId: "cangyuan-backup",
      operation: "image.edit",
      model: "gpt-image-2-4k",
      prompt: "保留主体并调整场景",
      idempotencyKey: "run:backup-edit",
      parameters: {
        aspect_ratio: "1:1",
        n: 1,
      },
      assets: [
        {
          id: "reference",
          kind: "image",
          mimeType: "image/png",
          filename: "reference.png",
          url: "https://assets.test/reference.png",
        },
      ],
    });
    await adapter.poll(editTask);
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe(
      "https://ai.cangyuansuanli.cn/v1/images/edits",
    );
    const editBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body));
    expect(editBody).not.toHaveProperty("background");
    expect(editBody.images).toHaveLength(1);
    expect(String(fetchMock.mock.calls[3]?.[0])).toBe(
      "https://ai.cangyuansuanli.cn/v1/images/edits/backup-edit",
    );
  });

  it.each([
    "gpt-image-2",
    ...["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"].flatMap(prefix => ["1k", "2k", "4k"].map(tier => `${prefix}-${tier}`)),
  ])("sends ordered reference URLs to JSON edits and polls edits for %s", async (model) => {
    const descriptor = { id: model, name: model, operations: ["image.generate", "image.edit"] as const };
    const refs = ["https://example.com/character.png", "https://example.com/card.png", "https://example.com/bag.png"];
    for (const group of ["IMAGE", "全模型-无claude/gpt", CANGYUAN_BACKUP_IMAGE_GROUP] as const) {
      const connector = cangyuanConnectorForModels(group, [descriptor]);
      expect(connector.assetsRequirePublicUrls).toBe(true);
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "ref-test", status: "queued" })).mockResolvedValueOnce(Response.json({ id: "ref-test", status: "completed", data: [{ url: "https://example.com/result.png" }] }));
      const adapter = new GenericRestAdapter({ resolve: async () => ({ id: "cangyuan", provider: "rest", apiKey: "test-key", baseUrl: "https://ai.cangyuansuanli.cn", settings: { ...cangyuanImageConnectionConfig(), connector } }) }, { fetch: fetchMock });
      const task = await adapter.submit({ connectionId: "cangyuan", model, operation: "image.edit", prompt: "Use all references", idempotencyKey: `edit-${model}-${encodeURIComponent(group)}`, assets: refs.map((url, index) => ({ id: `ref-${index}`, kind: "image" as const, mimeType: "image/png", url })) });
      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://ai.cangyuansuanli.cn/v1/images/edits");
      expect(body).toMatchObject({ model, images: refs, async: true, n: 1 });
      await adapter.poll(task);
      expect(String(fetchMock.mock.calls[1]?.[0])).toBe("https://ai.cangyuansuanli.cn/v1/images/edits/ref-test");
      expect(connector.modelOverrides?.[model]).toBeUndefined();
    }
  });

  it("maps Banana ratios to size and routes references through JSON generation", () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "nano-banana2-4k",
          model_price: 0.145,
          billing_mode: "per_request",
          request_unit: "image",
          tags: "image,banana",
          enable_groups: ["IMAGE"],
          image_ui_params: {
            params: {
              aspectRatio: {
                enabled: true,
                options: [{ label: "方形", value: "1:1" }],
              },
              count: { enabled: true, max: 4 },
            },
          },
          api_doc: {
            params: [
              { name: "model" },
              { name: "prompt" },
              { name: "size" },
              { name: "n" },
              { name: "response_format" },
              { name: "images" },
              { name: "async" },
            ],
            endpoints: [
              { method: "POST", path: "{{base}}/images/generations" },
              { method: "POST", path: "{{base}}/images/edits" },
            ],
          },
        },
      ],
    });
    const connector = cangyuanConnectorForModels("IMAGE", catalog.groups.IMAGE);
    expect(connector.modelOverrides?.["nano-banana2-4k"]).toBeUndefined();
    const override = cangyuanCurrentTransport("nano-banana2-4k");
    const generationTargets =
      override?.submit?.mappings?.map((mapping) => mapping.target) ?? [];
    const edit = override?.operationOverrides?.["image.edit"]?.submit;
    const editTargets = edit?.mappings?.map((mapping) => mapping.target) ?? [];

    expect(generationTargets).toEqual(
      expect.arrayContaining(["/size", "/model", "/prompt"]),
    );
    expect(generationTargets).not.toContain("/aspect_ratio");
    expect(edit).toMatchObject({
      path: "/v1/images/edits",
      bodyMode: "json",
    });
    expect(editTargets).toContain("/images");
  });

  it("uses the live Seedance flat fields for explicit sd8 SKUs and keeps image order", async () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "sd8-seedance-2.0",
          model_price: 2.9,
          billing_mode: "per_request",
          tags: "video,seedance",
          enable_groups: ["VIDEO"],
          video_ui_params: {
            payloadBuilder: "seedance-flat",
            params: {
              duration: { enabled: true, numericOptions: [5, 10, 15] },
              ratio: {
                enabled: true,
                options: [{ label: "方形", value: "1:1" }],
              },
              frameInputs: { enabled: false },
              generateAudio: { enabled: false },
            },
            referenceLimits: { images: 9, videos: 3, audios: 3 },
          },
          api_doc: {
            params: [
              { name: "model" },
              { name: "prompt" },
              { name: "duration" },
              { name: "aspect_ratio" },
              { name: "reference_image_urls" },
              { name: "reference_videos" },
              { name: "reference_audios" },
            ],
          },
        },
      ],
    });
    const connector = cangyuanConnectorForModels("VIDEO", catalog.groups.VIDEO);
    expect(connector.assetsRequirePublicUrls).toBe(true);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "video-1", status: "queued" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const adapter = new GenericRestAdapter(
      {
        resolve: async () => ({
          id: "cangyuan",
          provider: "rest",
          apiKey: "test-key",
          baseUrl: "https://ai.cangyuansuanli.cn",
          settings: { ...cangyuanImageConnectionConfig(), connector },
        }),
      },
      { fetch: fetchMock },
    );

    await adapter.submit({
      connectionId: "cangyuan",
      operation: "video.image-to-video",
      model: "sd8-seedance-2.0",
      prompt: "让 @image2 转身",
      idempotencyKey: "run:sd8",
      parameters: {
        duration: 10,
        aspect_ratio: "1:1",
        // Simulate stale values from another selected model. Strict model
        // mappings must not forward fields absent from this SKU.
        resolution: "720p",
        generate_audio: true,
      },
      assets: [
        {
          id: "image-1",
          kind: "image",
          mimeType: "image/png",
          url: "https://assets.test/image-1.png",
        },
        {
          id: "image-2",
          kind: "image",
          mimeType: "image/png",
          url: "https://assets.test/image-2.png",
        },
        {
          id: "video-1",
          kind: "video",
          mimeType: "video/mp4",
          url: "https://assets.test/reference.mp4",
        },
        {
          id: "audio-1",
          kind: "audio",
          mimeType: "audio/mpeg",
          url: "https://assets.test/reference.mp3",
        },
      ],
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      model: "sd8-seedance-2.0",
      prompt: "让 @image2 转身",
      duration: 10,
      aspect_ratio: "1:1",
      reference_image_urls: [
        "https://assets.test/image-1.png",
        "https://assets.test/image-2.png",
      ],
      reference_videos: ["https://assets.test/reference.mp4"],
      reference_audios: ["https://assets.test/reference.mp3"],
    });
    expect(body).not.toHaveProperty("images");
    expect(body).not.toHaveProperty("resolution");
    expect(body).not.toHaveProperty("generate_audio");
  });

  it("reads combined Seedance 2.5 frame docs and the structured frame capability", () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "sd4-seedance-2.5-720p",
          model_price: 0.39,
          billing_mode: "per_second",
          tags: "video,seedance",
          enable_groups: ["VIDEO"],
          video_ui_params: {
            payloadBuilder: "seedance-flat",
            params: {
              duration: { enabled: true, numericOptions: [4, 5] },
              ratio: {
                enabled: true,
                options: [{ label: "横屏", value: "16:9" }],
              },
              frameInputs: { enabled: true },
              generateAudio: { enabled: true },
            },
            referenceLimits: { images: 10, videos: 3, audios: 1 },
          },
          api_doc: {
            params: [
              { name: "first_image_url / last_image_url" },
              { name: "generate_audio" },
            ],
          },
        },
      ],
    });

    expect(catalog.groups.VIDEO[0]).toMatchObject({
      name: "sd4-seedance-2.5-720p（¥0.39/秒）",
      metadata: { supportsFirstLastFrames: true },
    });
  });

  it("uses current reference fields for Grok, Omni, and other flat video models", () => {
    const videoRecord = (
      model_name: string,
      payloadBuilder: string,
      referenceLimits: { images: number; videos: number; audios: number },
      frameInputs = false,
    ) => ({
      model_name,
      model_price: 1,
      tags: "video",
      enable_groups: ["VIDEO"],
      video_ui_params: {
        payloadBuilder,
        params: {
          duration: { enabled: true, numericOptions: [5] },
          ratio: {
            enabled: true,
            options: [{ label: "横屏", value: "16:9" }],
          },
          frameInputs: { enabled: frameInputs },
        },
        referenceLimits,
      },
      api_doc: { params: [] },
    });
    const catalog = cangyuanCatalogFromPricing({
      data: [
        videoRecord("grok-video", "grok-generations", {
          images: 7,
          videos: 1,
          audios: 0,
        }),
        videoRecord(
          "omni-fast",
          "omni-frame",
          { images: 5, videos: 0, audios: 0 },
          true,
        ),
        videoRecord("happyhouse-1.0", "seedance-flat", {
          images: 9,
          videos: 1,
          audios: 0,
        }),
        videoRecord(
          "minimax-h3-2k",
          "seedance-flat",
          { images: 5, videos: 0, audios: 3 },
          true,
        ),
      ],
    });
    const connector = cangyuanConnectorForModels("VIDEO", catalog.groups.VIDEO);
    const targets = (model: string) =>
      connector.modelOverrides?.[model]?.submit?.mappings?.map(
        (mapping) => mapping.target,
      ) ?? [];

    expect(targets("grok-video")).toEqual(
      expect.arrayContaining(["/reference_image_urls"]),
    );
    expect(targets("grok-video")).not.toContain("/video_url");
    expect(targets("grok-video")).not.toContain("/image_urls");
    expect(targets("omni-fast")).toEqual(
      expect.arrayContaining([
        "/reference_image_urls",
        "/first_image_url",
        "/last_image_url",
      ]),
    );
    expect(targets("omni-fast")).not.toContain("/image_url");
    expect(targets("happyhouse-1.0")).toEqual(
      expect.arrayContaining(["/reference_image_urls", "/reference_videos"]),
    );
    expect(targets("happyhouse-1.0")).not.toContain("/images");
    expect(targets("minimax-h3-2k")).toEqual(
      expect.arrayContaining([
        "/reference_image_urls",
        "/reference_videos",
        "/reference_audios",
        "/first_image_url",
        "/last_image_url",
      ]),
    );
    expect(targets("minimax-h3-2k")).not.toContain("/images");
  });

  it("checks the homepage, docs, and pricing endpoint before publishing", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      return new Response(
        url.endsWith("/api/pricing") ? JSON.stringify(pricingPayload) : "ok",
        {
          status: 200,
          headers: url.endsWith("/api/pricing")
            ? { "content-type": "application/json" }
            : undefined,
        },
      );
    });

    const catalog = await loadCangyuanCatalog({
      force: true,
      fetch: fetchMock,
    });

    expect(catalog.source).toBe("live");
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      "https://ai.cangyuansuanli.cn/",
      "https://ai.cangyuansuanli.cn/docs/api",
      "https://ai.cangyuansuanli.cn/api/pricing",
    ]);
  });

  it("reads reference media duration limits from the provider documentation", () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "documented-video-model",
          model_price: 1,
          tags: "video",
          enable_groups: ["IMAGE"],
          video_ui_params: {
            referenceLimits: {
              images: 0,
              videos: 3,
              audios: 1,
              video: {
                maxDurationMs: 15_000,
                totalMaxDurationMs: 30_000,
              },
              audio: { maxDurationMs: 12_000 },
            },
          },
          api_doc: {
            params: [
              {
                name: "reference_videos",
                description: "最多 3 条，单条 2–15s，多条总时长 ≤30 秒。",
              },
            ],
          },
        },
      ],
    });

    expect(catalog.groups.IMAGE[0]?.limits).toMatchObject({
      maxInputVideos: 3,
      maxInputAudios: 1,
      maxInputVideoDurationSeconds: 15,
      maxTotalInputVideoDurationSeconds: 30,
      maxInputAudioDurationSeconds: 12,
    });
  });

  it("falls back to the reference_videos text when structured limits are absent", () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "text-documented-video-model",
          model_price: 1,
          tags: "video",
          enable_groups: ["IMAGE"],
          video_ui_params: { referenceLimits: { videos: 2 } },
          api_doc: {
            params: [
              {
                name: "reference_videos",
                description: "参考视频单条 4–18 秒，多条总时长不超过 24 秒。",
              },
            ],
          },
        },
      ],
    });

    expect(catalog.groups.IMAGE[0]?.limits).toMatchObject({
      maxInputVideoDurationSeconds: 18,
      maxTotalInputVideoDurationSeconds: 24,
    });
  });

  it("publishes automatic ratios, documented dimensions, and high 4K defaults", () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "gpt-image-2-4k",
          model_price: 0.08,
          request_unit: "image",
          enable_groups: ["IMAGE"],
          image_ui_params: {
            params: {
              aspectRatio: {
                enabled: true,
                options: [
                  { label: "1:1", value: "1:1" },
                  { label: "16:9", value: "16:9" },
                ],
              },
              customDimensions: { enabled: true },
              quality: {
                enabled: true,
                options: [
                  { label: "中", value: "medium" },
                  { label: "高", value: "high" },
                ],
              },
            },
          },
          api_doc: {
            modes: { sync: { params: [{ name: "images" }] } },
          },
        },
      ],
    });
    const model = catalog.groups.IMAGE[0];

    expect(
      model?.parameters?.find((parameter) => parameter.key === "aspect_ratio")
        ?.options?.[0],
    ).toEqual({ label: "自动（供应商默认）", value: "auto" });
    expect(
      model?.parameters?.find((parameter) => parameter.key === "aspect_ratio")
        ?.default,
    ).toBe("auto");
    expect(
      model?.parameters?.find((parameter) => parameter.key === "size"),
    ).toMatchObject({ control: "dimensions", min: 16, step: 16 });
    expect(
      model?.parameters?.find((parameter) => parameter.key === "quality")
        ?.default,
    ).toBe("high");
    expect(
      cangyuanCurrentTransport("gpt-image-2-4k")?.submit?.mappings?.map(
        (mapping) => mapping.target,
      ),
    ).toContain("/quality");
  });

  it("maps Wan 3.0 and Seedance 2.0 1080p reference fields separately", () => {
    const catalog = cangyuanCatalogFromPricing({
      data: [
        {
          model_name: "wan3.0-15s",
          model_price: 1.99,
          tags: "video,wan",
          enable_groups: ["VIDEO"],
          video_ui_params: {
            payloadBuilder: "wan3-flat",
            params: {
              duration: { enabled: true, min: 4, max: 15 },
              ratio: {
                enabled: true,
                options: [{ label: "横屏", value: "16:9" }],
              },
              resolution: {
                enabled: true,
                options: [{ label: "720p", value: "720p" }],
              },
            },
            referenceLimits: { images: 10, videos: 5, audios: 5 },
          },
          api_doc: {
            params: [
              { name: "reference_image_urls" },
              { name: "reference_videos" },
              { name: "reference_audios" },
            ],
          },
        },
        {
          model_name: "seedance-2.0-1080p",
          model_price: 4.9,
          tags: "video,seedance",
          enable_groups: ["VIDEO"],
          video_ui_params: {
            payloadBuilder: "seedance-reference-urls",
            params: {
              duration: { enabled: true, numericOptions: [4, 8, 15] },
              ratio: {
                enabled: true,
                options: [{ label: "横屏", value: "16:9" }],
              },
              generateAudio: { enabled: true },
            },
            referenceLimits: { images: 5, videos: 3, audios: 3 },
          },
          api_doc: {
            params: [
              { name: "image_url" },
              { name: "reference_image_urls" },
              { name: "reference_videos" },
              { name: "reference_audios" },
              { name: "generate_audio" },
            ],
          },
        },
      ],
    });
    const connector = cangyuanConnectorForModels("VIDEO", catalog.groups.VIDEO);
    const targets = (model: string) =>
      connector.modelOverrides?.[model]?.submit?.mappings?.map(
        (mapping) => mapping.target,
      ) ?? [];

    expect(targets("wan3.0-15s")).toEqual(
      expect.arrayContaining([
        "/reference_image_urls",
        "/reference_videos",
        "/reference_audios",
      ]),
    );
    expect(targets("seedance-2.0-1080p")).toEqual(
      expect.arrayContaining([
        "/reference_image_urls",
        "/reference_videos",
        "/reference_audios",
      ]),
    );
    expect(targets("seedance-2.0-1080p")).not.toContain("/image_url");
    expect(targets("seedance-2.0-1080p")).toContain("/resolution");
  });

  it("keeps Midjourney ratio-only even when a stale pixel-size field is present", () => {
    const connector = cangyuanConnectorForModels("IMAGE", [
      {
        id: "midjourney-8.2-2k",
        name: "Midjourney 8.2 2K",
        operations: ["image.generate"],
        parameters: [
          {
            key: "aspect_ratio",
            label: "画面比例",
            control: "select",
            valueType: "string",
            options: [{ label: "16:9", value: "16:9" }],
          },
          {
            key: "size",
            label: "精确尺寸",
            control: "dimensions",
            valueType: "string",
          },
        ],
      },
    ]);
    const mappings =
      connector.modelOverrides?.["midjourney-8.2-2k"]?.submit?.mappings;
    expect(mappings?.map((mapping) => mapping.target)).toContain("/size");
    expect(
      mappings?.some(
        (mapping) =>
          mapping.target === "/size" &&
          mapping.source.kind === "request" &&
          mapping.source.path === "$.parameters.size",
      ),
    ).toBe(false);
  });


});
