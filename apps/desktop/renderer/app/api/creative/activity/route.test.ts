import { expect, it, vi } from "vitest";

const headers = vi.hoisted(() => vi.fn());
const nodes = vi.hoisted(() => vi.fn<(id: string) => Promise<unknown[]>>().mockResolvedValue([]));
const meter = vi.hoisted(() => vi.fn());
vi.mock("@super-canvas/providers", () => ({ getProviderTransfer: meter }));
vi.mock("../../../../lib/server", () => ({
  inlineRecoveryReady: undefined,
  repository: { listActivityHeaders: headers, listNodeRuns: nodes },
  publicTaskEvidence: () => ({ taskId: "PRIVATE", status: "running" }),
  publicProviderProgress: (node: { inputJson: { providerProgress?: number } }) => ({ progress: node.inputJson.providerProgress }),
  redactPublicText: (text: string) => text.replace("PRIVATE", "…"),
  jsonError: (message: string, status: number) => Response.json({ error: message }, { status }),
}));
import { GET } from "./route";

it("reads headers once, preserves stable ties and exposes only safe task fields", async () => {
  const fields = { createdAt: "2026-12-01", status: "running" };
  headers.mockResolvedValueOnce([
    { id: "p", title: "PRIVATE", graph: "PRIVATE", runs: [{ id: "a", ...fields, clientRequestId: "PRIVATE" }] },
    { id: "t", creativeThread: true, title: "title", runs: [{ id: "b", ...fields, revisionGraph: "PRIVATE" },
      { id: "c", status: "succeeded", createdAt: "2026-12-02" }] },
  ]);
  const result = await GET();
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(await result.json()).toEqual({ tasks: [
    { id: "c", owner: "t", type: "thread", title: "title", status: "succeeded", createdAt: "2026-12-02" },
    { id: "a", owner: "p", type: "canvas", title: "…", ...fields },
    { id: "b", owner: "t", type: "thread", title: "title", ...fields },
  ] });
  expect(headers).toHaveBeenCalledTimes(1);
  expect(nodes.mock.calls.map(([id]) => id)).toEqual(["a", "b"]);
});

it("reads the exact active response without returning provider or connection details", async () => {
  headers.mockResolvedValueOnce([{ id: "t", creativeThread: true, title: "test",
    runs: [{ id: "live", createdAt: "2026-12-12", status: "running" }] }]);
  nodes.mockResolvedValueOnce([
    { id: "done", status: "succeeded", inputJson: { submissionPhase: "receiving" } },
    { id: "bytes", status: "submitting", inputJson: { submissionPhase: "receiving", prompt: "PRIVATE" } },
  ]);
  const transfer = { receivedBytes: 12, bytesPerSecond: 3, startedAt: "2026-12-12", sampledAt: "2026-12-12" };
  meter.mockReturnValueOnce(transfer);
  const body = await (await GET()).json();
  expect(meter).toHaveBeenCalledExactlyOnceWith("bytes");
  expect(body.tasks[0].progress).toEqual({ transfer });
  expect(JSON.stringify(body)).not.toContain("PRIVATE");
});

it("returns the supplier's percent without exposing the original task id", async () => {
  headers.mockResolvedValueOnce([{ id: "t", creativeThread: true, title: "voice",
    runs: [{ id: "active", createdAt: "2026-12-13", status: "running" }] }]);
  nodes.mockResolvedValueOnce([{ id: "private", status: "running",
    inputJson: { providerProgress: 99, submissionPhase: "generating", providerTask: { id: "PRIVATE" } } }]);
  const body = await (await GET()).json();
  expect(body.tasks[0].progress).toEqual({ percent: 99 });
  expect(JSON.stringify(body)).not.toContain("PRIVATE");
});

it("does not disclose private storage errors", async () => {
  headers.mockRejectedValueOnce(new Error("PRIVATE"));
  const result = await GET();
  expect(result.status).toBe(500);
  expect(await result.text()).not.toContain("PRIVATE");
});
