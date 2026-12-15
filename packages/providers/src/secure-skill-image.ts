import { SECURE_GROK_IMAGE, isSecureGrokImage, secureGrokImageIssues } from "./secure-grok-image-contract.js";
import type { ProviderConnectionResolver, ProviderOperation, ProviderTask } from "./contracts.js";
import { ProviderHttpError } from "./http.js";
import { GenericRestAdapter, type GenericRestAdapterOptions, type RestConnectorConfig } from "./rest.js";
import { isSecureSkillGptImage, secureSkillImageParameters } from "./secure-skill-image-contract.js";

/** This supplier's GPT Images API accepts JSON URL references, never multipart edits. */
export function isSecureSkillImageConnection(config: Readonly<Record<string, unknown>> | undefined, model?: string): boolean {
  const selected = model || config?.defaultModel;
  return !!config && typeof selected === "string" && (isSecureSkillGptImage(config, selected) || isSecureGrokImage(config, selected));
}

export function isSecureSkillSeedreamConnection(config: Readonly<Record<string, unknown>> | undefined, model?: string): boolean {
  return (model || config?.defaultModel) === "seedream-5.0-pro" && isSecureSkillOrigin(config);
}

function isSecureSkillOrigin(config: Readonly<Record<string, unknown>> | undefined): boolean {
  try {
    const url = new URL(String(config?.baseUrl ?? ""));
    return url.protocol === "https:" && url.hostname === "token.secure-skill.com" &&
      !url.port && !url.username && !url.password && !url.search && !url.hash &&
      ["", "/", "/v1", "/v1/"].includes(url.pathname);
  } catch { return false; }
}

export function secureSkillRequiresPublicAssets(provider: string, config: Readonly<Record<string, unknown>> | undefined,
  model?: string, operation?: ProviderOperation): boolean {
  return provider === "openai" && operation === "image.edit" &&
    (!!config && isSecureSkillGptImage(config, model ?? String(config.defaultModel)) || isSecureSkillSeedreamConnection(config, model));
}

// https://token.secure-skill.com/docs — GPT Image 2 / 2.5, async reference image example.
const CONNECTOR: RestConnectorConfig = {
  auth: { type: "bearer" },
  assetsRequirePublicUrls: true,
  submit: {
    path: "/v1/images/async/generations", method: "POST", bodyMode: "json", idempotent: false,
    template: { response_format: "url" },
    mappings: [
      { target: "/model", source: { kind: "request", path: "$.model" } },
      { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
      ...["size", "image_size", "resolution", "quality", "background", "n"].map(key => ({
        target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` },
        omitIfUndefined: true, omitValues: ["auto"],
      })),
      { target: "/aspect_ratio", source: { kind: "request", path: "$.parameters.aspect_ratio" }, omitIfUndefined: true },
      // Case 059's native transparent generation was measured with PNG output.
      // Preserve that parameter without extending ordinary or reference requests.
      { target: "/output_format", source: { kind: "request", path: "$.parameters.output_format" },
        when: [
          { path: "$.operation", values: ["image.generate"] },
          { path: "$.model", values: ["gpt-image-2"] },
          { path: "$.parameters.background", values: ["transparent"] },
        ], omitIfUndefined: true },
      ...["output_format", "frame_count", "frame_duration_ms", "complexity"].map(key => ({
        target: `/${key}`, source: { kind: "request" as const, path: `$.parameters.${key}` },
        when: [{ path: "$.model", values: ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"] }], omitIfUndefined: true,
      })),
      { target: "/image", source: { kind: "assets", assetKind: "image", select: "all" }, omitIfEmpty: true },
    ],
    response: { taskIdPath: "$.data.task_id", statusPath: "$.data.status", errorPath: "$.data.error.message", errorFallbackPaths: ["$.message"] },
  },
  poll: {
    path: "/v1/images/async/{taskId}", method: "GET", bodyMode: "none",
    response: { statusPath: "$.data.status", errorPath: "$.data.error.message", errorFallbackPaths: ["$.message"] },
  },
  statusMap: { PENDING: "queued", RUNNING: "running", SUCCESS: "succeeded", FAILED: "failed" },
  pollIntervalMs: 3000,
  output: { path: "$.data.result_url", fallbackPaths: ["$.data.data.data[*]"], kind: "image", urlPath: "$.url", base64Path: "$.b64_json" },
};

const GROK_CONNECTOR: RestConnectorConfig = {
  ...CONNECTOR, assetsRequirePublicUrls: false, pollIntervalMs: 2000,
  submit: { ...CONNECTOR.submit, mappings: [
    { target: "/model", source: { kind: "request", path: "$.model" } },
    { target: "/prompt", source: { kind: "request", path: "$.prompt" } },
    ...["resolution", "aspect_ratio", "quality", "size", "n", "response_format", "image", "images"].map(field => ({
      target: `/${field}`, source: { kind: "request" as const, path: `$.parameters.${field}` }, omitIfUndefined: true,
    })),
  ] },
};

export function isSecureSkillImageResult(result: unknown): boolean {
  return !!result && typeof result === "object" && "secureSkillImage" in result && result.secureSkillImage === true;
}

export class SecureSkillImageAdapter extends GenericRestAdapter {
  private readonly grok: GenericRestAdapter;

  constructor(connections: ProviderConnectionResolver, options: GenericRestAdapterOptions = {}) {
    super(connections, { ...options, config: CONNECTOR });
    this.grok = new GenericRestAdapter(connections, { ...options, config: GROK_CONNECTOR });
  }

  override async validate(request: Parameters<GenericRestAdapter["validate"]>[0]) {
    if (request.model !== SECURE_GROK_IMAGE) return super.validate(request);
    const base = await this.grok.validate(request);
    const issues = [...base.issues, ...secureGrokImageIssues(request)];
    return { valid: !issues.length, issues };
  }

  override async submit(request: Parameters<GenericRestAdapter["submit"]>[0]): Promise<ProviderTask> {
    // GPT Image 2 quality is selected by the upstream Key group. Image 2.5
    // still uses quality; preserve its field and the measured transparent PNG path.
    const parameters = secureSkillImageParameters(request.model ?? "gpt-image-2", request.parameters);
    if (request.model === "gpt-image-2") delete parameters.quality;
    let task: ProviderTask;
    if (request.model === SECURE_GROK_IMAGE) {
      const issues = secureGrokImageIssues(request);
      if (issues.length) throw new Error(issues[0]!.message);
      const wire = Object.fromEntries(Object.entries(request.parameters ?? {}).filter(([key,value]) =>
        value !== undefined && value !== "" && (value !== "auto" || key === "quality")));
      if (typeof wire.resolution === "string") wire.resolution = wire.resolution.toLowerCase();
      const references = (request.assets ?? []).map(asset => ({ url: asset.data?.byteLength
        ? `data:${asset.mimeType};base64,${Buffer.from(asset.data).toString("base64")}` : asset.url }));
      if (references.length === 1) wire.image = references[0];
      else if (references.length) wire.images = references;
      task = await this.grok.submit({ ...request, parameters: wire });
    } else task = await super.submit({ ...request, parameters });
    if (!task.providerTaskId.trim() || task.providerTaskId.startsWith("rest:sync:")) {
      throw new ProviderHttpError("Secure Skill did not return an image task id", {
        kind: "invalid_response", phase: "submit", retryable: false, submissionMayHaveOccurred: true,
      });
    }
    return { ...task, result: { ...(task.result as Record<string, unknown>), secureSkillImage: true } };
  }
}
