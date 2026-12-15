import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));
import { parseLangframeCatalog, langframeModelsForKey } from "./langframe-catalog.js";
import { LangframeAdapter } from "./langframe.js";
import { StaticConnectionResolver } from "./credentials.js";
import { modelPriceAmount } from "./media-billing.js";
import type { NormalizedRequest, ProviderAssetInput } from "./contracts.js";

const source = JSON.parse(readFileSync(new URL("./fixtures/langframe-catalog-20261022.json", import.meta.url), "utf8"));
const catalog = parseLangframeCatalog(source.payload, { checkedAt: source.checkedAt, sourceSha256: source.sha256 });
const newId = "SD2.5-M-满参支持人脸";
const request = (model = newId, duration = 12, assets?: ProviderAssetInput[]): NormalizedRequest => ({
  connectionId: "offline", model, operation: "video.generate", prompt: "offline contract", idempotencyKey: "offline",
  parameters: { duration, resolution: "720P", ratio: "16:9" }, assets,
});
const asset = (id: string, kind: "image" | "video" | "audio"): ProviderAssetInput => ({
  id, kind, role: "reference", url: `https://media.example/${id}`, durationSeconds: 2,
  mimeType: kind === "image" ? "image/png" : kind === "video" ? "video/mp4" : "audio/mpeg",
});
function client() {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ taskId: "original-task", status: "queued" }))
    .mockResolvedValueOnce(Response.json({ task: { status: "completed", download_url: "https://media.example/original.mp4" } }));
  const adapter = new LangframeAdapter(new StaticConnectionResolver([{ id: "offline", provider: "langframe", baseUrl: "https://vipprompt.cn/v1", apiKey: "offline",
    settings: { scannedModelIds: catalog.models.map(m => m.id), modelCatalogModels: JSON.parse(JSON.stringify(catalog.models)) } }]), { fetch: fetcher });
  return { adapter, fetcher };
}

describe("Langframe 22 October current contracts", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Real network forbidden"); })));
  afterEach(() => { expect(globalThis.fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("binds the new exact model to its category and structured price, retaining source conflicts", () => {
    const [model] = langframeModelsForKey(catalog.groups, ["视频"], [newId]);
    expect(model?.id).toBe(newId);
    expect(modelPriceAmount(model!.pricing!, { duration: 12 })).toBe(5.9);
    expect(model?.limits).toMatchObject({ maxInputImages: 30, maxInputVideos: 10, maxInputAudios: 10 });
    expect(model?.metadata?.langframeCatalogConflicts).toEqual(expect.arrayContaining([
      "描述时长4–30秒，目录枚举12–30秒；保留原文并按显式枚举校验。",
      "描述价格4.5元/次，目录计费字段5.9元/次；保留原文并采用目录计费字段报价。",
    ]));
    expect(catalog.models.some(m => m.id === "SD-2.5-（官渠）支持真人满血")).toBe(false);
    expect(catalog.models.some(m => m.id === "SD-2.5-S支持真人满血")).toBe(false);
  });

  it.each([[newId, 12], ["SD2.5-X-满参支持人脸", 10], ["SD2.5-C-满参支持人脸", 10]])(
    "validates %s against its current integer range without changing saved values", async (id, minimum) => {
      const c = client(), model = catalog.models.find(m => m.id === id)!;
      expect(model.parameters?.find(p => p.key === "duration")?.options?.map(o => o.value))
        .toEqual(Array.from({ length: 31 - Number(minimum) }, (_, i) => i + Number(minimum)));
      for (const duration of [Number(minimum), 30]) expect((await c.adapter.validate(request(String(id), duration))).valid).toBe(true);
      const old = request(String(id), Number(minimum) - 1), copy = structuredClone(old);
      expect((await c.adapter.validate(old)).valid).toBe(false);
      expect(old).toEqual(copy);
      expect(c.fetcher).not.toHaveBeenCalled();
    },
  );

  it("submits ordered original media and recovers the original task on the documented public route", async () => {
    const c = client(), media = [asset("image", "image"), asset("video", "video"), asset("audio", "audio")];
    const input = request(newId, 30, media), saved = structuredClone(input), task = await c.adapter.submit(input);
    expect(String(c.fetcher.mock.calls[0]![0])).toBe("https://vipprompt.cn/v1/videos");
    const body = JSON.parse(String(c.fetcher.mock.calls[0]![1]!.body));
    expect(body).toMatchObject({ model: newId, duration: 30, resolution: "720P", ratio: "16:9",
      media: [{ type: "reference_image", url: media[0]!.url }, { type: "reference_video", url: media[1]!.url }, { type: "audio", url: media[2]!.url }] });
    expect(body).not.toHaveProperty("requestFormat");
    expect(input).toEqual(saved);
    expect((await c.adapter.poll(task)).status).toBe("succeeded");
    expect(String(c.fetcher.mock.calls[1]![0])).toBe("https://vipprompt.cn/v1/videos/tasks/original-task");
  });
});
