import { describe, expect, it, vi } from "vitest";
import { downloadRemoteArtifact } from "@super-canvas/runtime";
import { readSupplierDocument } from "./supplier-document";

vi.mock("@super-canvas/runtime", () => ({ downloadRemoteArtifact: vi.fn() }));

describe("supplier documentation", () => {
  it("keeps the last model in a long Markdown manual and retries a failed download", async () => {
    const body = "# 使用方法\n" + "原文 ".repeat(20000) + "\n最后的型号：<MODEL_ID>";
    const remote = vi.mocked(downloadRemoteArtifact);
    remote.mockRejectedValueOnce(new Error("temporary disconnect"));
    remote.mockResolvedValueOnce({ bytes: new TextEncoder().encode(body) } as Awaited<ReturnType<typeof downloadRemoteArtifact>>);
    const model = { id: "last", name: "last", operations: [], metadata: { documentationUrl: "/guide/last.md" } };
    const site = "https://supplier.example";
    expect(await readSupplierDocument(site, model)).toBeUndefined();
    expect(await readSupplierDocument(site, model)).toBe(body);
    expect(await readSupplierDocument(site, model)).toBe(body);
    expect(remote).toHaveBeenCalledTimes(2);
  });
});
