import { describe, expect, it } from "vitest";
import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import { operationDeclarationFixtures } from "../../../../packages/core/tests/fixtures/operation-declarations";
import type { ProviderConnectionView } from "./client-api";
import { findOperationAlternatives, operationProblem } from "./generation-operation-presentation";

const model = (id: string, operations: readonly ProviderOperation[], metadata: Record<string, unknown> = {}): ModelDescriptor =>
  ({ id, name: id, operations, outputKinds: [operations.some(value => value.startsWith("video.")) ? "video" : "image"], metadata });
const connection = (id: string, config: Record<string, unknown> = {}, apiKeySet = true): ProviderConnectionView =>
  ({ id, name: `Connection ${id}`, provider: "rest", config: { supplierKey: "fixture-supplier", ...config }, apiKeySet, apiKey: "" });

describe("operation facts below the model picker", () => {
  it.each(operationDeclarationFixtures)("explains $supplier / $group / $model without changing its legal operation", fixture => {
    const nodeType = fixture.operation.startsWith("image.") ? "image-generation" : "video-generation";
    const hasImageInput = ["image.edit", "video.image-to-video"].includes(fixture.operation);
    const descriptor = model(fixture.model, fixture.declaredOperations, fixture.metadata), before = structuredClone(descriptor);
    const problem = operationProblem(nodeType, hasImageInput, descriptor);
    expect(problem).toContain("目录只声明");
    expect(problem).not.toMatch(/不支持|不可运行|未确认|永久|文生视频/u);
    expect(operationProblem(nodeType, !hasImageInput, descriptor)).toBeNull();
    expect(descriptor).toEqual(before);
  });

  it("tracks image-material changes and leaves an unknown declaration to the adapter", () => {
    const descriptor = model("generate-only", ["image.generate"]);
    expect(operationProblem("image-generation", false, descriptor)).toBeNull();
    expect(operationProblem("image-generation", true, descriptor)).toContain("接入参考图后，本次需要参考图编辑");
    expect(operationProblem("image-generation", false, descriptor)).toBeNull();
    expect(operationProblem("image-generation", true, undefined)).toBeNull();
    expect(operationProblem("image-generation", true, model("empty", []))).toBeNull();
    expect(operationProblem("image-generation", true, model("inferred", ["image.generate"], { operationsSource: "inferred" }))).toBeNull();
  });
});

describe("explicit operation alternatives", () => {
  it("prefers the same connection, retains full model IDs and returns at most three without changing source arrays", () => {
    const current = connection("current"), sibling = connection("sibling");
    const candidates = [
      { connection: sibling, models: [model("edit-b", ["image.edit"]), model("edit-c", ["image.edit"]), model("edit-d", ["image.edit"])] },
      { connection: current, models: [model("selected", ["image.edit"]), model("edit-a", ["image.generate", "image.edit"])] },
    ];
    const before = structuredClone(candidates);
    const result = findOperationAlternatives({ nodeType: "image-generation", hasImageInput: true, currentConnection: current,
      currentModelId: "selected", candidates });
    expect(result.map(value => [value.connectionId, value.modelId])).toEqual([["current", "edit-a"], ["sibling", "edit-b"], ["sibling", "edit-c"]]);
    expect(result[0]?.label).toContain("edit-a");
    expect(candidates).toEqual(before);
  });

  it("does not merge different suppliers or accounts that merely use the same protocol", () => {
    const current = connection("current", { supplierId: "supplier-A" });
    const candidates = [
      { connection: connection("different-id", { supplierId: "supplier-B" }), models: [model("wrong-account", ["image.edit"])] },
      { connection: connection("other", { supplierKey: "other-supplier" }), models: [model("wrong-site", ["image.edit"])] },
      { connection: connection("same", { supplierId: "supplier-A" }), models: [model("same-supplier", ["image.edit"])] },
    ];
    expect(findOperationAlternatives({ nodeType: "image-generation", hasImageInput: true, currentConnection: current,
      currentModelId: "old", candidates }).map(value => value.modelId)).toEqual(["same-supplier"]);
    expect(findOperationAlternatives({ nodeType: "image-generation", hasImageInput: true,
      currentConnection: connection("bare", { supplierKey: undefined }), currentModelId: "old",
      candidates: [{ connection: connection("another-bare", { supplierKey: undefined }), models: [model("no-identity", ["image.edit"])] }] })).toEqual([]);
  });

  it("requires configured enabled connections and explicit declarations, without using past calls or prices", () => {
    const current = connection("current");
    const candidates = [
      { connection: connection("disabled", { usage: "disabled" }), models: [model("disabled", ["image.edit"])] },
      { connection: connection("archived", { supplierArchived: true }), models: [model("archived", ["image.edit"])] },
      { connection: connection("no-key", {}, false), models: [model("no-key", ["image.edit"])] },
      { connection: connection("unauthorized", { modelScanStatus: "unauthorized" }), models: [model("unauthorized", ["image.edit"])] },
      { connection: current, models: [model("unknown", []), model("inferred", ["image.edit"], { operationsSource: "inferred" }),
        model("public-only", ["image.edit"], { canvasRunnable: false }), model("generate-only", ["image.generate"]),
        model("declared", ["image.edit"], { latestCallFailed: true })] },
    ];
    expect(findOperationAlternatives({ nodeType: "image-generation", hasImageInput: true,
      currentConnection: current, currentModelId: "old", candidates }).map(value => value.modelId)).toEqual(["declared"]);
    expect(findOperationAlternatives({ nodeType: "image-generation", hasImageInput: false,
      currentConnection: current, currentModelId: "old", candidates }).map(value => value.modelId)).toEqual(["generate-only"]);
  });
});
