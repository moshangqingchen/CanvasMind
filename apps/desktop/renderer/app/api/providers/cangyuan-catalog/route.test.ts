import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { classifyModelProductScope } from "../../../../lib/model-product-scope";

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("../../../../lib/cangyuan-catalog", () => ({ loadCangyuanCatalog: mocks.load }));
vi.mock("../../../../lib/server", () => ({ jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));

function snapshot() {
  const common = { priceLabel: "source quote", billingLabel: "per request", tags: [], endpointTypes: [], capability: "other" };
  const models = [
    { ...common, id: "paint-record", name: "Image", operations: ["image.generate"], outputKinds: ["image"],
      metadata: { outputKindsSource: "declared", operationsSource: "declared" } },
    { ...common, id: "opaque-record", name: "No media signal", operations: [] },
    { ...common, id: "opaque-visual", name: "Weak video signal", operations: [], outputKinds: ["video"],
      metadata: { outputKindsSource: "inferred", canvasRunnable: false } },
    { ...common, id: "contradictory-record", name: "Conflicting declaration", operations: ["image.generate"], outputKinds: ["text"],
      metadata: { operationsSource: "declared", outputKindsSource: "declared", canvasRunnable: false } },
    { ...common, id: "language-record", name: "Text only", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } },
    { ...common, id: "spoken-record", name: "Audio", operations: ["music.generate"], outputKinds: ["audio"] },
  ];
  return { checkedAt: "2026-11-17T00:00:00.000Z", source: "live", groups: { IMAGE: models },
    marketplaceGroups: [{ id: "IMAGE", description: "Fixture group", ratio: 1, canvasSupported: true, models }] };
}

describe("Cangyuan independent catalog display scope", () => {
  let catalog: ReturnType<typeof snapshot>;
  const network = vi.fn(() => { throw new Error("No supplier network is allowed in this route test"); });
  beforeEach(() => {
    catalog = snapshot(); mocks.load.mockReset().mockResolvedValue(catalog);
    network.mockClear(); vi.stubGlobal("fetch", network);
  });
  afterEach(() => { expect(network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("keeps the public marketplace audio policy and media-signal unknown while hiding text and signal-free unknown", async () => {
    const original = JSON.stringify(catalog);
    const response = await GET(new Request("http://localhost/api/providers/cangyuan-catalog"));
    expect(response.status).toBe(200);
    const body = await response.json() as { checkedAt: string; source: string; groups: Array<{ id: string; models: typeof catalog.groups.IMAGE }> };
    expect(body).toMatchObject({ checkedAt: catalog.checkedAt, source: "live", groups: [{ id: "IMAGE" }] });
    expect(body.groups[0]!.models.map(model => model.id)).toEqual(["paint-record", "opaque-visual", "contradictory-record", "spoken-record"]);
    const review = body.groups[0]!.models.find(model => model.id === "opaque-visual")!;
    expect(classifyModelProductScope(review).kind).toBe("unknown");
    expect(review).toMatchObject({ operations: [], metadata: { canvasRunnable: false } });
    expect(mocks.load).toHaveBeenCalledExactlyOnceWith({ force: false });
    expect(JSON.stringify(catalog)).toBe(original);
  });

  it("returns only visible image/video rows for a selected group without changing raw rows or granting permission", async () => {
    const original = JSON.stringify(catalog);
    const response = await GET(new Request("http://localhost/api/providers/cangyuan-catalog?group=IMAGE&refresh=1"));
    expect(response.status).toBe(200);
    const body = await response.json() as { group: string; models: typeof catalog.groups.IMAGE };
    expect(body.group).toBe("IMAGE");
    expect(body.models.map(model => model.id)).toEqual(["paint-record", "opaque-visual", "contradictory-record"]);
    expect(body.models.find(model => model.id === "opaque-visual")).toMatchObject({ operations: [], metadata: { canvasRunnable: false } });
    expect(body.models.find(model => model.id === "contradictory-record")).toMatchObject({ metadata: { canvasRunnable: false } });
    expect(mocks.load).toHaveBeenCalledExactlyOnceWith({ force: true });
    expect(JSON.stringify(catalog)).toBe(original);
  });

  it("keeps an invalid selected group a 400 response without supplier requests or catalog mutation", async () => {
    const original = JSON.stringify(catalog);
    const response = await GET(new Request("http://localhost/api/providers/cangyuan-catalog?group=invalid-fixture-group"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "沧元模型分组无效" });
    expect(JSON.stringify(catalog)).toBe(original);
  });
});
