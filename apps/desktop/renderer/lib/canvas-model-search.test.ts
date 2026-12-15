import type { ModelDescriptor } from "@super-canvas/providers";
import { describe, expect, it, vi } from "vitest";
import { buildCanvasModelSearchCandidates, searchCanvasModels } from "./canvas-model-search";
import type { ProviderConnectionView } from "./client-api";

function connection(id: string, supplier: string, group: string, config: Record<string, unknown> = {}): ProviderConnectionView {
  return { id, name: `${supplier} · ${group}`, provider: "rest", apiKeySet: true, apiKey: "",
    config: { supplierKey: `custom-${supplier}`, supplierName: supplier, modelGroup: group, ...config } };
}

function image(id: string): ModelDescriptor {
  return { id, name: id, operations: ["image.generate"] };
}

const configured = (item: ProviderConnectionView) => Boolean(item.apiKeyUsable ?? item.apiKeySet);

describe("canvas model search", () => {
  it("retains every route for the full model ID, ranks exact matches first and accepts mixed search terms", () => {
    const first = connection("a", "甲供应商", "高速组");
    const second = connection("b", "乙供应商", "高速组");
    const third = connection("c", "乙供应商", "标准组");
    const exact = image("gpt-image-2.5");
    const variant = image("gpt-image-2.5-high");
    const candidates = buildCanvasModelSearchCandidates([first, second, third], configured,
      item => item.id === first.id ? [variant, exact, exact] : [exact]);
    expect(searchCanvasModels(candidates, "   ")).toBe(candidates);
    expect(searchCanvasModels(candidates, "ＧＰＴ-IMAGE-２.５").map(item => [item.model.id, item.connectionId]))
      .toEqual([[exact.id, "a"], [exact.id, "b"], [exact.id, "c"], [variant.id, "a"]]);
    expect(searchCanvasModels(candidates, "乙供应商 gptimage2.5 标准").map(item => item.connectionId)).toEqual(["c"]);
    const [match] = searchCanvasModels(candidates, "gtp");
    expect(match).toBeUndefined();
    expect(candidates.find(item => item.connectionId === "b")?.model).toBe(exact);
  });

  it("disambiguates identical connection labels and allows either media type for a dual-output model", () => {
    const routes = ["shared-prefix-1", "shared-prefix-2"].map(id => connection(id, "甲供应商", "多媒体"));
    const dual: ModelDescriptor = { id: "dual-v1", name: "创作模型", operations: ["image.edit", "video.generate"] };
    const candidates = buildCanvasModelSearchCandidates(routes, configured, () => [dual]);
    expect(candidates).toHaveLength(4);
    expect(new Set(candidates.map(item => item.key)).size).toBe(4);
    expect(new Set(candidates.map(item => item.connectionLabel)).size).toBe(2);
    expect(searchCanvasModels(candidates, "创作模型 视频").map(item => [item.connectionId, item.nodeType]))
      .toEqual(routes.map(item => [item.id, "video-generation"]));
  });

  it("matches separated version components in IDs or display names across supplier and group terms", () => {
    const alpha = connection("alpha", "星图", "高速组");
    const beta = connection("beta", "墨影", "标准组");
    const models = [image("vision-2.5-pro"), image("vision-2_5-2026-12-09"), image("vision-2-5.1"),
      { ...image("star-ultra"), name: "星云 V5_5" }];
    const candidates = buildCanvasModelSearchCandidates([alpha, beta], configured, () => models);
    expect(searchCanvasModels(candidates, "星图 ２．５ 高速").map(row => row.model.id))
      .toEqual(["vision-2.5-pro", "vision-2_5-2026-12-09", "vision-2-5.1"]);
    expect(searchCanvasModels(candidates, "vision-2.5 墨影").map(row => row.connectionId)).toEqual(["beta", "beta", "beta"]);
    expect(searchCanvasModels(candidates, "星云 5.5").map(row => row.model.id)).toEqual(["star-ultra", "star-ultra"]);
  });

  it("does not turn a larger number, date, price, different version or route label into the requested version", () => {
    const route = connection("test", "星图 5.5", "2.5 元档");
    const ids = ["vision-25", "vision-55", "vision-12.5", "vision-15.5", "vision-2.50", "vision-5.51",
      "vision-2026-2-5", "vision-2026_5_5", "vision-20260505", "vision-2.55"];
    const models = [...ids.map(image), { ...image("vision-budget"), name: "星图 单价 ¥ 2.5 / 张" },
      { ...image("vision-lite"), name: "星图（5.5元）" }];
    const candidates = buildCanvasModelSearchCandidates([route], configured, () => models);
    for (const query of ["2.5", "5.5", "星图 5.5", "vision-2.5", "vision5.5"]) {
      expect(searchCanvasModels(candidates, query), query).toHaveLength(0);
    }
    expect(searchCanvasModels(candidates, "20260505").map(row => row.model.id)).toEqual(["vision-20260505"]);
  });

  it("uses the bound supplier's name and distinguishes same-named groups by their official IDs", () => {
    const shared = { supplierKey: "custom-shared-adapter", supplierId: "site-a", supplierSourceId: "actual-source" };
    const a = connection("alpha", "甲供应商", "标准组", { ...shared, accountKeyGroupId: "011" });
    const a2 = connection("alpha-2", "旧名称", "标准组", { ...shared, accountKeyGroupId: 22, supplierName: "" });
    const b = connection("beta", "乙供应商", "标准组", { ...shared, supplierId: "site-b" });
    const stale = connection("stale", "旧站名", "标准组", { ...shared, supplierSourceId: "old-source", usage: "disabled" });
    const candidates = buildCanvasModelSearchCandidates([b, stale, a2, a], configured, () => [image("same-model")]);
    expect(candidates.map(row => [row.connectionId, row.supplierLabel, row.groupLabel])).toEqual([
      ["beta", "乙供应商", "标准组"],
      ["alpha-2", "甲供应商", "标准组 [分组ID 22]"],
      ["alpha", "甲供应商", "标准组 [分组ID 011]"],
    ]);
    expect(searchCanvasModels(candidates, "甲供应商 011").map(item => item.connectionId)).toEqual(["alpha"]);
  });

  it("uses only eligible connections and models that can create canvas nodes", () => {
    const active = connection("active", "甲供应商", "生图");
    const lookup = vi.fn((): ModelDescriptor[] => [
      image("chosen"), { ...image("gpt-image-readonly"), operations: [] },
      { ...image("catalog-only"), metadata: { publicCatalogOnly: true } },
      { ...image("disabled"), metadata: { canvasRunnable: false } },
      { id: "music", name: "音乐", operations: ["music.generate"] },
    ]);
    const candidates = buildCanvasModelSearchCandidates([active,
      { ...active, id: "unusable", apiKeyUsable: false },
      connection("archived", "甲供应商", "历史", { supplierArchived: true }),
      connection("agent", "甲供应商", "非画布", { usage: "agent" }),
      connection("empty", "甲供应商", "已清空", { modelScanStatus: "empty" }),
      connection("unauthorized", "甲供应商", "已失效", { modelScanStatus: "unauthorized" }),
    ], configured, lookup);
    expect(lookup).toHaveBeenCalledExactlyOnceWith(active);
    expect(candidates.map(item => item.model.id)).toEqual(["chosen"]);
  });
});
