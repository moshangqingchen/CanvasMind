/** The operations selected by the canvas's existing image-input routing. */
export type GenerationOperation =
  | "image.generate"
  | "image.edit"
  | "video.generate"
  | "video.image-to-video";

export interface GenerationOperationInput {
  /** Semantic node type, rather than the renderer's wrapper node type. */
  nodeType: string;
  hasImageInput: boolean;
  declaredOperations?: readonly string[] | null | undefined;
  /** Existing descriptor provenance; an inferred list cannot exclude an operation. */
  metadata?: Readonly<Record<string, unknown>> | null | undefined;
}

export interface GenerationOperationDecision {
  operation: GenerationOperation | null;
  /** This describes an operation declaration, not model or account availability. */
  declaration: "declared" | "not_declared" | "unknown" | "not_applicable";
  declaredOperations: readonly string[];
  /** Same output medium only. Choosing one still requires explicit user action. */
  alternativeOperations: readonly GenerationOperation[];
}

const generationOperations: readonly GenerationOperation[] = [
  "image.generate", "image.edit", "video.generate", "video.image-to-video",
];

/** Matches the existing model-media provenance rules, without depending on providers. */
export function generationOperationsAreInferred(metadata?: Readonly<Record<string, unknown>> | null): boolean {
  return metadata?.["operationsSource"] === "inferred" ||
    metadata?.["modelFactsSource"] === "model-api" && metadata?.["outputKindsSource"] === "inferred";
}

/**
 * Pure declaration check shared by the renderer and runtime. No supplier/model
 * name inference, parameter rewriting, permission or recent-call inference.
 * Empty, missing or future declarations retain the existing adapter validation.
 */
export function decideGenerationOperation(input: GenerationOperationInput): GenerationOperationDecision {
  const operation = input.nodeType === "image-generation"
    ? input.hasImageInput ? "image.edit" : "image.generate"
    : input.nodeType === "video-generation"
      ? input.hasImageInput ? "video.image-to-video" : "video.generate"
      : null;
  const declaredOperations = [...new Set(input.declaredOperations ?? [])];
  const inferred = generationOperationsAreInferred(input.metadata);
  const alternativeOperations = inferred ? [] : generationOperations.filter(candidate =>
    candidate !== operation && candidate.split(".")[0] === operation?.split(".")[0] &&
    declaredOperations.includes(candidate));
  const hasUnknownDeclaration = declaredOperations.some(candidate =>
    candidate !== "music.generate" && !generationOperations.includes(candidate as GenerationOperation));
  const declaration = !operation ? "not_applicable"
    : inferred ? "unknown"
      : declaredOperations.includes(operation) ? "declared"
      : declaredOperations.length === 0 || hasUnknownDeclaration ? "unknown" : "not_declared";
  return { operation, declaration, declaredOperations, alternativeOperations };
}

export function generationOperationLabel(operation: GenerationOperation): string {
  return {
    "image.generate": "图片生成",
    "image.edit": "参考图编辑",
    "video.generate": "视频生成",
    "video.image-to-video": "图生视频",
  }[operation];
}
