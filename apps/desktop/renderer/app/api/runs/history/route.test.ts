import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunSnapshot } from "../../../../components/types";
const mocks = vi.hoisted(() => ({ page: vi.fn(), snapshot: vi.fn() }));
vi.mock("../../../../lib/server", () => ({ inlineRecoveryReady: undefined, repository: { listTaskHistoryPage: mocks.page }, publicRunSnapshot: mocks.snapshot }));
import { GET } from "./route";
const request = (query = "canvasId=canvas") => new Request(`http://localhost/api/runs/history?${query}`);
beforeEach(() => vi.resetAllMocks());

describe("saved task history summary API", () => {
  it("serializes bounded summaries, preserving run/recovery identity without request or task-detail payloads", async () => {
    const snapshot: RunSnapshot = { run: { id: "run", canvasId: "canvas", clientRequestId: "original-request", scope: "node", status: "failed", createdAt: "2026-10-27T00:00:00Z", canRecoverOutputs: true },
      nodes: Array.from({ length: 30 }, (_, index) => ({ id: `n${index}`, nodeId: `node${index}`, status: "failed", outputAssetIds: [`asset${index}`],
        request: { model: `full-model-id-${index}`, provider: "rest", operation: "image.generate", parameters: { privateRequest: "x".repeat(5000) } },
        errorJson: { message: "保存失败" } })) };
    mocks.page.mockResolvedValue({ items: [{ run: { revisionGraph: { neverSerialize: "private-graph" } }, nodes: [] }], counts: { all: 1000, active: 1, attention: 20, succeeded: 979 }, total: 1000, nextCursor: "next", activeRunIds: ["active"] });
    mocks.snapshot.mockReturnValue(snapshot);
    const response = await GET(request("canvasId=canvas&limit=30&filter=all")); const text = await response.text(); const body = JSON.parse(text);
    expect(body.items[0].run).toMatchObject({ id: "run", clientRequestId: "original-request", canRecoverOutputs: true });
    expect(body.items[0]).toMatchObject({ nodeCount: 30, modelCount: 30, outputCount: 30, errorCount: 30 });
    expect(body.items[0].models).toHaveLength(8); expect(body.items[0].outputAssetIds).toHaveLength(8);
    expect(text).not.toContain("privateRequest"); expect(text).not.toContain("revisionGraph"); expect(text.length).toBeLessThan(3000);
    expect(response.headers.get("cache-control")).toBe("no-store"); expect(body.nextCursor).toBe("next");
  });
  it("rejects malformed or oversized queries before reading saved data", async () => {
    for (const query of ["canvasId=canvas&limit=101", "canvasId=canvas&filter=unknown", "canvasId=canvas&runIds=", `canvasId=canvas&runIds=${Array.from({ length: 51 }, (_, index) => `r${index}`).join(",")}`, "canvasId=canvas&extra=1"])
      expect((await GET(request(query))).status).toBe(400);
    expect(mocks.page).not.toHaveBeenCalled();
  });
  it("uses exact targeted IDs and returns invalid cursors as a read error, without restarting anything", async () => {
    const invalid = Object.assign(new Error("分页已失效"), { code: "INVALID_TASK_HISTORY_QUERY" }); mocks.page.mockRejectedValue(invalid);
    expect((await GET(request("canvasId=canvas&cursor=invalid"))).status).toBe(400);
    mocks.page.mockResolvedValue({ items: [], counts: {}, activeRunIds: [], nextCursor: null });
    await GET(request("canvasId=canvas&runIds=one,two,one")); expect(mocks.page.mock.calls.at(-1)?.[0]).toMatchObject({ canvasId: "canvas", runIds: ["one", "two"] });
  });
});
