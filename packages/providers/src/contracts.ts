export type ProviderOperation =
  "image.generate" | "image.edit" | "video.generate" | "video.image-to-video" | "music.generate";

export type ModelParameterValue = string | number | boolean;

export type StructuredPriceKind =
  | "per-request"
  | "per-image"
  | "per-second"
  | "token"
  | "tiered";

/** Provenance belongs to the exact price branch, never to the newest directory read. */
export interface CatalogPriceProvenance {
  sourceKey: string;
  checkedAt: string;
  sourceUrl?: string;
  status: "published" | "retained";
  operations?: readonly ProviderOperation[];
  /** Exact rule/FX/multiplier dependencies; never borrowed across frameworks. */
  frameworkKey?: string;
  dependencies?: Readonly<Record<string, string | number | boolean>>;
}

export interface StructuredPriceTier {
  id: string;
  label: string;
  price: number;
  /** Additional price per referenced video, independent of output duration. */
  referenceVideoUnitAmount?: number;
  dimension?: "quality" | "resolution" | "duration" | "fixed";
  value?: string | number;
  conditions?: readonly { parameter: string; operator: "equals" | "contains"; value: string }[];
  conditionMode?: "any" | "all" | "none";
  otherwise?: boolean;
  evidence?: CatalogPriceProvenance;
}

/** Machine-readable billing data. Human-readable price labels are not ranked. */
export interface StructuredModelPricing {
  kind: StructuredPriceKind;
  currency: string;
  unitAmount?: number;
  inputPerMillion?: number;
  outputPerMillion?: number;
  imageOutputPerMillion?: number;
  tiers?: readonly StructuredPriceTier[];
  // Token tiers use token_kind (input/output/cache_read/cache_write/etc.).
  // With a conditional usage split, omit flat rates: unknown cache counts
  // cannot safely produce a fixed per-request or ordinary-token estimate.
  billingUnit?: "image" | "request" | "second";
  /** Supplier-declared wall-clock multipliers; intervals are start-inclusive/end-exclusive. */
  timeMultipliers?: readonly { timeZone: "Asia/Shanghai"; startHour: number; endHour: number; multiplier: number; weekdaysOnly?: boolean }[];
  sourceUrl?: string;
  checkedAt: string;
  validUntil?: string;
  confidence: "exact" | "estimate" | "snapshot";
  evidence?: CatalogPriceProvenance;
}

export interface ModelParameterOption {
  label: string;
  value: ModelParameterValue;
}

export interface ModelParameterCondition {
  parameter: string;
  values: readonly ModelParameterValue[];
}

export interface ModelParameterConstraint {
  when: readonly ModelParameterCondition[];
  options?: readonly ModelParameterOption[];
  allowCustomValue?: boolean;
  min?: number;
  max?: number;
  required?: boolean;
}

/**
 * Declarative parameter metadata shared by built-in adapters and REST
 * connectors. The web app renders these fields without executing provider
 * supplied code, while adapters still own final request validation.
 */
export interface ModelParameterDescriptor {
  key: string;
  label: string;
  control: "select" | "number" | "text" | "toggle" | "dimensions";
  valueType?: "string" | "number" | "integer" | "boolean";
  default?: ModelParameterValue;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly ModelParameterOption[];
  /** Clickable documentation examples for an open field, independent of its allowed values and default. */
  examples?: readonly ModelParameterOption[];
  /** Options are examples/suggestions; the supplier accepts other typed values. */
  allowCustomValue?: boolean;
  operations?: readonly ProviderOperation[];
  placeholder?: string;
  description?: string;
  required?: boolean;
  visibleWhen?: readonly ModelParameterCondition[];
  constraints?: readonly ModelParameterConstraint[];
}

export type ArtifactKind = "image" | "video" | "audio";

export type ProviderTaskStatus =
  "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface ModelDescriptor {
  id: string;
  name: string;
  operations: readonly ProviderOperation[];
  /** Canonical-core aliases; adapters populate these when listing models. */
  provider?: string;
  capabilities?: readonly ProviderOperation[];
  inputKinds?: readonly (
    "text" | "image" | "image[]" | "video" | "video[]" | "audio" | "audio[]"
  )[];
  outputKinds?: readonly ("text" | "image" | "image[]" | "video" | "video[]" | "audio" | "audio[]")[];
  metadata?: Readonly<Record<string, unknown>>;
  pricing?: StructuredModelPricing;
  parameters?: readonly ModelParameterDescriptor[];
  description?: string;
  isDefault?: boolean;
  limits?: {
    maxPromptCharacters?: number;
    maxInputImages?: number;
    maxInputVideos?: number;
    maxInputAudios?: number;
    maxInputAssets?: number;
    maxOutputImages?: number;
    maxInputVideoDurationSeconds?: number;
    maxTotalInputVideoDurationSeconds?: number;
    maxInputAudioDurationSeconds?: number;
    requiresInputImage?: boolean;
    requiresInputVideo?: boolean;
    supportedMimeTypes?: readonly string[];
  };
}

/**
 * A resolved asset handed to an adapter by the worker. Adapters never receive a
 * database asset id without one of `url` or `data` also being available.
 */
export interface ProviderAssetInput {
  id: string;
  kind: ArtifactKind | "audio";
  mimeType: string;
  role?: "reference" | "firstFrame" | "lastFrame" | "mask";
  filename?: string;
  url?: string;
  data?: Uint8Array;
  /** Actual local media duration, measured before submission; never a requested output length. */
  durationSeconds?: number;
  /** Actual source-video pixel dimensions, measured before submission. */
  width?: number;
  height?: number;
}

export interface NormalizedRequest {
  connectionId: string;
  operation: ProviderOperation;
  prompt: string;
  idempotencyKey: string;
  model?: string;
  assets?: readonly ProviderAssetInput[];
  parameters?: Readonly<Record<string, unknown>>;
  metadata?: Readonly<Record<string, unknown>>;
}

export interface ValidationIssue {
  path: string;
  code: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: readonly ValidationIssue[];
}

export interface ProviderTask {
  providerTaskId: string;
  /** Stable-core alias. Adapters always populate both fields on new tasks. */
  id?: string;
  status: ProviderTaskStatus;
  /** Supplier-reported fraction in [0, 1]. Omitted when unknown. Only status signals completion. */
  progress?: number;
  /** Provider-recommended delay before the next status query. */
  pollAfterMs?: number;
  /** Provider response retained for polling and/or output extraction. */
  result?: unknown;
  error?: string;
}

export type NormalizedTaskState = ProviderTask;

/** Read a task id from either the provider-native or canonical field. */
export function getProviderTaskId(task: {
  readonly providerTaskId?: string;
  readonly id?: string;
}): string {
  const id = task.providerTaskId || task.id;
  if (!id) throw new Error("Provider task is missing an id");
  return id;
}

/**
 * A provider-owned output. The worker must archive it before publishing it as
 * a canvas asset. Exactly one of `url` or `data` should be present.
 */
export interface RemoteArtifact {
  kind: ArtifactKind;
  url?: string;
  data?: Uint8Array;
  /** Local CLI output. Archive as a stream after rechecking both real paths. */
  localFile?: { path: string; root: string };
  mimeType?: string;
  filename?: string;
  metadata?: Readonly<Record<string, unknown>>;
}

export interface ProviderAdapter {
  testConnection(connectionId: string): Promise<void>;
  listModels(connectionId: string): Promise<ModelDescriptor[]>;
  validate(request: NormalizedRequest): Promise<ValidationResult>;
  submit(request: NormalizedRequest): Promise<ProviderTask>;
  /** Decode a saved cloud response without validating, reading, uploading or submitting inputs. */
  restoreCloudTask?(request: NormalizedRequest, response: unknown): Promise<ProviderTask>;
  poll?(task: ProviderTask): Promise<NormalizedTaskState>;
  cancel?(task: ProviderTask): Promise<void>;
  verifyWebhook?(
    request: Request,
    connectionId?: string,
  ): Promise<NormalizedTaskState>;
  extractOutputs(result: unknown): Promise<RemoteArtifact[]>;
  /** Called only after every output has been durably archived. */
  cleanup?(result: unknown): Promise<void>;
}

export type ProviderName = "openai" | "weai" | "runway" | "rest" | "fake" | "cli" | "langframe";

export interface ResolvedProviderConnection {
  id: string;
  provider: ProviderName | (string & {});
  apiKey?: string;
  baseUrl?: string;
  headers?: Readonly<Record<string, string>>;
  settings?: Readonly<Record<string, unknown>>;
}

export interface ProviderConnectionResolver {
  resolve(connectionId: string): Promise<ResolvedProviderConnection>;
}

export function withCanonicalModelFields(
  model: ModelDescriptor,
  provider: string,
): ModelDescriptor {
  return {
    ...model,
    provider: model.provider ?? provider,
    capabilities: model.capabilities ?? model.operations,
  };
}

export type FetchImplementation = typeof fetch;

export const validResult = (): ValidationResult => ({
  valid: true,
  issues: [],
});

export const invalidResult = (
  ...issues: readonly ValidationIssue[]
): ValidationResult => ({ valid: false, issues });

export function assertValidResult(result: ValidationResult): void {
  if (!result.valid) {
    const detail = result.issues.map((issue) => issue.message).join("; ");
    throw new Error(`Provider request is invalid: ${detail}`);
  }
}
