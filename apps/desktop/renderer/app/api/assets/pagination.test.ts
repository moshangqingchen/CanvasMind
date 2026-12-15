import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ queryAssets: vi.fn(), listAssets: vi.fn() }));
vi.mock("../../../lib/server", () => ({ repository: mocks, publicAsset: (asset: unknown) => asset }));
import { GET, POST } from "./route";
beforeEach(() => { vi.clearAllMocks(); mocks.queryAssets.mockResolvedValue({ items: [], total: 0, nextCursor: null }); mocks.listAssets.mockResolvedValue([]); });
it("serves bounded filters and keeps empty ID selection distinct from the legacy full list", async () => {
  const response = await GET(new Request("http://localhost/api/assets?paged=1&limit=80&ids=&query=note&historicalOnly=1"));
  expect(response.status).toBe(200);
  expect(mocks.queryAssets).toHaveBeenCalledWith(expect.objectContaining({ ids: [], limit: 80, query: "note", historicalOnly: true }));
  expect(mocks.listAssets).not.toHaveBeenCalled();
  await GET(); expect(mocks.listAssets).toHaveBeenCalledOnce();
});
it("rejects invalid page sizes/cursors without a full-list fallback", async () => {
  expect((await GET(new Request("http://localhost/api/assets?paged=1&limit=100000"))).status).toBe(400);
  mocks.queryAssets.mockRejectedValueOnce(new Error("素材分页已失效，请重新读取"));
  expect((await GET(new Request("http://localhost/api/assets?paged=1&cursor=invalid"))).status).toBe(400);
  expect(mocks.listAssets).not.toHaveBeenCalled();
});
it("supports a read-only body for large selections and never invokes a write", async () => {
  const response = await POST(new Request("http://localhost/api/assets", { method: "POST", body: JSON.stringify({ paged: "1", limit: "80", ids: Array.from({ length: 500 }, (_, i) => `asset-${i}`).join(",") }) }));
  expect(response.status).toBe(200);
  expect(mocks.queryAssets.mock.calls[0]![0].ids).toHaveLength(500);
  expect(mocks.listAssets).not.toHaveBeenCalled();
});
