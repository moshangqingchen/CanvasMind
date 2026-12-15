import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cangyuanDocumentedImageIssues, cangyuanDocumentedImageModel, cangyuanDocumentedImageTransport } from "./cangyuan-image-contract.js";
import type { NormalizedRequest } from "./contracts.js";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cangyuan-contract-update-20261029.json", import.meta.url), "utf8"));
const request = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "offline", model, operation: "image.generate", prompt: "offline", idempotencyKey: "offline", parameters });

describe("Cangyuan 29 October exact image contracts", () => {
  it.each(["Z-Image-Turbo", "doubao-seedream-5-0-lite"])("maps %s to its declared async route and original fields", id => {
    const model = cangyuanDocumentedImageModel({ id, name: id, operations: [] });
    expect(model.metadata?.imageContractDocumentSha256).toBe(fixture.documents[id].sha256);
    expect(model.parameters?.find(p => p.key === "n")).toMatchObject({ min: 1, max: 1 });
    expect(cangyuanDocumentedImageTransport(id)?.poll?.path).toBe("/v1/images/generations/{taskId}");
    expect(cangyuanDocumentedImageTransport(id)?.submit?.mappings).toContainEqual(expect.objectContaining({ target: "/size", source: { kind: "request", path: "$.parameters.size" } }));
    expect(cangyuanDocumentedImageIssues(request(id, { size: "3840x2160", n: 1, response_format: "b64_json" }))).toEqual([]);
    expect(cangyuanDocumentedImageIssues(request(id, { n: 2 }))).toContainEqual(expect.objectContaining({ path: "parameters.n" }));
    expect(cangyuanDocumentedImageIssues(request(id, { mj_version: "8.2" }))).toContainEqual(expect.objectContaining({ path: "parameters.mj_version" }));
  });
  it("does not transfer a later Midjourney edit capability to Z-Image-Turbo", () => {
    expect(cangyuanDocumentedImageIssues({ ...request("Z-Image-Turbo"), operation: "image.edit" })).toContainEqual(expect.objectContaining({ path: "operation" }));
    expect(cangyuanDocumentedImageTransport("Z-Image-Turbo")?.operationOverrides).toBeUndefined();
  });
  it("uses the Lite edit route and one original reference, preserving unsupported requests for correction", () => {
    const id = "doubao-seedream-5-0-lite";
    expect(cangyuanDocumentedImageTransport(id)?.operationOverrides?.["image.edit"]?.submit?.path).toBe("/v1/images/edits");
    const asset = { id: "original", kind: "image" as const, mimeType: "image/png", url: "https://media.example/original.png" };
    const input = { ...request(id), operation: "image.edit" as const, assets: [asset] };
    expect(cangyuanDocumentedImageIssues(input)).toEqual([]);
    const invalid = { ...input, assets: [asset, { ...asset, id: "second" }] }, before = structuredClone(invalid);
    expect(cangyuanDocumentedImageIssues(invalid)).toContainEqual(expect.objectContaining({ path: "assets" }));
    expect(invalid).toEqual(before);
  });
});
