import { describe, expect, it } from "vitest";
import { decideGenerationOperation } from "../src/generation-operation.js";
import { operationDeclarationFixtures } from "./fixtures/operation-declarations.js";

describe("generation operation declarations", () => {
  it.each(operationDeclarationFixtures)("keeps $supplier / $group / $model scoped to its declared operation", fixture => {
    const input = { nodeType: fixture.operation.startsWith("image.") ? "image-generation" : "video-generation",
      hasImageInput: ["image.edit", "video.image-to-video"].includes(fixture.operation),
      declaredOperations: fixture.declaredOperations, metadata: fixture.metadata };
    const before = structuredClone(input);
    expect(decideGenerationOperation(input)).toMatchObject({ operation: fixture.operation,
      declaration: "not_declared", alternativeOperations: fixture.declaredOperations });
    // This is an operation mismatch, not a ban on the model's legal route.
    expect(decideGenerationOperation({ ...input, hasImageInput: !input.hasImageInput }).declaration).toBe("declared");
    expect(input).toEqual(before);
  });

  it.each([undefined, null, [], ["future.image.operation"], ["image.generate", "future.image.operation"]])(
    "defers absent or unrecognized declarations %j to final adapter validation", declaredOperations => {
      expect(decideGenerationOperation({ nodeType: "image-generation", hasImageInput: true, declaredOperations }))
        .toMatchObject({ operation: "image.edit", declaration: "unknown" });
    });

  it("keeps both legal image operations and does not offer another output medium", () => {
    expect(decideGenerationOperation({ nodeType: "image-generation", hasImageInput: true,
      declaredOperations: ["image.generate", "image.edit", "video.generate"] }))
      .toMatchObject({ declaration: "declared", alternativeOperations: ["image.generate"] });
  });

  it("uses the passed declaration, never a cached result for a model/group name", () => {
    const input = { nodeType: "image-generation", hasImageInput: true };
    expect(decideGenerationOperation({ ...input, declaredOperations: ["image.generate"] }).declaration).toBe("not_declared");
    expect(decideGenerationOperation({ ...input, declaredOperations: ["image.edit"] }).declaration).toBe("declared");
    expect(decideGenerationOperation({ ...input }).declaration).toBe("unknown");
  });

  it.each([{ operationsSource: "inferred" }, { modelFactsSource: "model-api", outputKindsSource: "inferred" }])(
    "does not turn inferred catalog operations %j into a restriction or promised alternative", metadata => {
      expect(decideGenerationOperation({ nodeType: "image-generation", hasImageInput: true,
        declaredOperations: ["image.generate"], metadata }))
        .toMatchObject({ operation: "image.edit", declaration: "unknown", alternativeOperations: [] });
    });

  it("does not introduce a new route for archived music or non-generation nodes", () => {
    for (const nodeType of ["music-generation", "asset-input", "prompt", "preview"])
      expect(decideGenerationOperation({ nodeType, hasImageInput: true, declaredOperations: ["music.generate"] }))
        .toMatchObject({ operation: null, declaration: "not_applicable", alternativeOperations: [] });
  });
});
