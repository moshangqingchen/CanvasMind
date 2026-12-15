import { createHash, randomUUID } from "node:crypto";
import {
  decryptSecret,
  getProviderTransfer,
  type ProviderTransfer,
  encryptSecret,
  maskSecret,
  type ProviderErrorPresentation,
} from "@super-canvas/providers";
import {
  getRepository,
  isRunRecoveryExpired,
  type JsonObject,
  type NodeRunRecord,
  type WorkflowRunRecord,
} from "@super-canvas/db";
import type { RuntimeEvent } from "@super-canvas/runtime";
import { getObjectStorage } from "@super-canvas/storage";
import { getRunService } from "@super-canvas/runtime";
import { requireServerMasterKey, serverMasterKey } from "./master-key";
import { scopedCatalogRepository } from "./catalog-repository-scope";
import type { GenerationInputAsset, RunTaskEvidence } from "../components/types";
import { projectCoordinator } from "./project-coordinator";

export const repository = scopedCatalogRepository(getRepository());
export const storage = getObjectStorage();
serverMasterKey();
export const runService = getRunService({ projectFileAccess: (canvasId, work) => projectCoordinator(repository).withCanvas(canvasId, work) });

const inlineRecoveryKey = "__superCanvasInlineRecovery";

function startInlineRecovery(): Promise<void> | undefined {
  if (
    process.env.NODE_ENV === "test" ||
    process.env.VITEST ||
    process.env.NEXT_PHASE === "phase-production-build"
  )
    return;
  const scope = globalThis as typeof globalThis & {
    [inlineRecoveryKey]?: Promise<void>;
  };
  if (scope[inlineRecoveryKey]) return scope[inlineRecoveryKey];
  // Isolate recovery paths. One damaged graph must not block other paid tasks.
  scope[inlineRecoveryKey] = (async () => {
    const resume = async (work: () => Promise<void>) => {
      try { await work(); }
      catch { console.error("[super-canvas] 未能恢复一项历史任务，已保留原记录"); }
    };
    await resume(async () => {
      const runs = await repository.listRecoverableRuns();
      await Promise.all(runs.map(run => resume(() => runService.resumeRun(run.id))));
    });
    await resume(() => runService.resumeInterruptedProviderRuns());
  })();
  return scope[inlineRecoveryKey];
}

// Resolve after dispatch, without awaiting a supplier. Otherwise the first
// screen could read the old timeout and never start its active task watcher.
export const inlineRecoveryReady = startInlineRecovery();

// Resume only already-authorized persisted verification jobs. Never discover new paid work here.
if (process.env.NODE_ENV !== "test" && !process.env.VITEST && process.env.NEXT_PHASE !== "phase-production-build" && process.env.SUPPLIER_AUTO_VERIFY !== "off") {
  void import("./supplier-verification").then(module => module.getSupplierVerificationService().kick()).catch(() => console.error("[supplier-verification] 待恢复记录请在核验面板查看"));
}

const MAX_PUBLIC_ERROR_LENGTH = 4_096;
const PUBLIC_TEXT_SECRET_PATTERNS: readonly [RegExp, string][] = [
  [/data:[^,\s;]+;base64,[a-z0-9+/=_-]+/giu, "data:[redacted]"],
  [/\b((?:bearer|basic))\s+[a-z0-9._~+/=-]+/giu, "$1 [redacted]"],
  [
    /((?:authorization|proxy-authorization|x-api-key|api[-_]?key|token|secret|password|credential|signature)\s*[:=]\s*)[^\s,;]+/giu,
    "$1[redacted]",
  ],
];

/**
 * The repository/runtime records intentionally contain recovery material such
 * as providerTask and historical request snapshots. Those fields must stay on
 * the server; this is the only shape exposed by run HTTP/SSE endpoints.
 */
interface PublicProgress {
  progress?: number;
  providerProgressAt?: string;
}

export interface PublicRunSnapshot {
  run: PublicProgress & {
    id: string;
    canvasId: string;
    clientRequestId: string;
    scope: WorkflowRunRecord["scope"];
    nodeId: string | null;
    status: WorkflowRunRecord["status"];
    createdAt: string;
    updatedAt: string;
    canResume: boolean;
    canRecoverOutputs: boolean;
  };
  nodes: Array<PublicProgress & {
    id: string;
    nodeId: string;
    status: NodeRunRecord["status"];
    outputAssetIds: string[];
    updatedAt?: string;
    errorJson: PublicRunError | null;
    recoveryAction?: "retry" | "resume_poll" | "resume_archive";
    cliCancelSupported?: boolean;
    taskEvidence?: RunTaskEvidence;
    request?: PublicRunRequest;
  }>;
}

export interface PublicRunRequest {
  transfer?: ProviderTransfer;
  submissionPhase?: string;
  submissionTimeline?: Array<{ phase: string; at: string }>;
  provider?: string;
  supplier?: string;
  connectionId?: string;
  connectionName?: string;
  modelGroup?: string;
  operation?: string;
  model?: string;
  parameters?: Record<string, string | number | boolean>;
  prompt?: string;
  inputAssetIds?: string[];
  inputAssets?: GenerationInputAsset[];
  imageMask?: { maskAssetId: string; maskSourceAssetId: string };
}

export interface PublicRunError {
  message: string;
  type?: string;
  code?: string;
  api?: string;
  statusCode?: number;
  source?: ProviderErrorPresentation["source"];
  localMessage?: string;
  providerMessage?: string;
  docsUrl?: string;
  phase?: ProviderErrorPresentation["phase"];
  retryable?: boolean;
  submissionMayHaveOccurred?: boolean;
  failureCategory?: ProviderErrorPresentation["failureCategory"];
  charge?: ProviderErrorPresentation["charge"];
  cloudTaskEvidence?: { jobId: string; upstreamTaskId?: string };
}

const PUBLIC_FAILURE_CATEGORIES = new Set([
  "insufficient_balance", "local_network", "network", "supplier_capacity",
  "supplier_error", "authentication", "rate_limit", "invalid_request",
  "content_policy", "local_storage", "unknown",
]);

/** Billing evidence is a bounded value object, never the raw supplier response. */
function publicCharge(value: unknown): PublicRunError["charge"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  if (!["charged", "not_charged", "refunded", "unknown"].includes(String(row.status)) ||
      !["provider_response", "not_submitted", "unconfirmed"].includes(String(row.source))) return undefined;
  const unknown = { status: "unknown", source: "unconfirmed" } as const;
  if (row.status === "unknown" || row.source === "unconfirmed") return unknown;
  const amount = typeof row.amount === "number" && Number.isFinite(row.amount) && row.amount >= 0
    ? row.amount : undefined;
  if ((row.source === "not_submitted" && row.status !== "not_charged") ||
      (row.status === "not_charged" && row.amount !== undefined && amount !== 0) ||
      (row.status === "charged" && amount === 0)) return unknown;
  const currency = typeof row.currency === "string" && /^(?:[A-Za-z][A-Za-z0-9_-]{0,15}|[¥￥$€£]|元|人民币|积分|点数|额度)$/u.test(row.currency)
    ? row.currency : undefined;
  return {
    status: row.status as NonNullable<PublicRunError["charge"]>["status"],
    source: row.source as NonNullable<PublicRunError["charge"]>["source"],
    ...(amount === undefined ? {} : { amount }),
    ...(currency ? { currency } : {}),
  };
}

function publicError(
  value: JsonObject | null | undefined,
): PublicRunError | null {
  if (!value || typeof value.message !== "string") return null;
  const message = redactPublicText(value.message).slice(
    0,
    MAX_PUBLIC_ERROR_LENGTH,
  );
  if (!message) return null;
  const detail = (key: "type" | "code" | "api") =>
    typeof value[key] === "string"
      ? redactPublicText(value[key]).slice(0, 256)
      : undefined;
  const docsUrl =
    typeof value.docsUrl === "string" &&
    /^https:\/\/(?:platform\.openai\.com|developers\.openai\.com|docs\.dev\.runwayml\.com|docs\.we-ai\.cc)\//u.test(
      value.docsUrl,
    )
      ? value.docsUrl.slice(0, 1_024)
      : undefined;
  const statusCode =
    typeof value.statusCode === "number" &&
    Number.isInteger(value.statusCode) &&
    value.statusCode >= 100 &&
    value.statusCode <= 599
      ? value.statusCode
      : undefined;
  const providerMessage =
    typeof value.providerMessage === "string"
      ? redactPublicText(value.providerMessage).slice(0, 2_048)
      : undefined;
  const localMessage = typeof value.localMessage === "string"
    ? redactPublicText(value.localMessage).slice(0, 2_048) : undefined;
  const charge = publicCharge(value.charge);
  const cloud = value.cloudTaskEvidence && typeof value.cloudTaskEvidence === "object" && !Array.isArray(value.cloudTaskEvidence)
    ? value.cloudTaskEvidence as Record<string, unknown> : undefined;
  const cloudTaskEvidence = cloud && typeof cloud.jobId === "string" && /^[a-f0-9]{64}$/u.test(cloud.jobId)
    ? { jobId: cloud.jobId, ...(typeof cloud.upstreamTaskId === "string" && cloud.upstreamTaskId.trim() && cloud.upstreamTaskId.length <= 1024
      ? { upstreamTaskId: redactPublicText(cloud.upstreamTaskId).replace(/[\u0000-\u001f\u007f]/gu, "").slice(0, 1024) } : {}) } : undefined;
  return {
    message,
    ...(detail("type") ? { type: detail("type") } : {}),
    ...(detail("code") ? { code: detail("code") } : {}),
    ...(detail("api") ? { api: detail("api") } : {}),
    ...(statusCode === undefined ? {} : { statusCode }),
    ...(["local_validation", "provider_response"].includes(String(value.source))
      ? { source: value.source as PublicRunError["source"] } : {}),
    ...(localMessage ? { localMessage } : {}),
    ...(providerMessage ? { providerMessage } : {}),
    ...(docsUrl ? { docsUrl } : {}),
    ...(["connect", "submit", "poll", "cancel", "archive", "prepare"].includes(String(value.phase)) ? { phase: value.phase as ProviderErrorPresentation["phase"] } : {}),
    ...(typeof value.retryable === "boolean" ? { retryable: value.retryable } : {}),
    ...(typeof value.submissionMayHaveOccurred === "boolean" ? { submissionMayHaveOccurred: value.submissionMayHaveOccurred } : {}),
    ...(typeof value.failureCategory === "string" && PUBLIC_FAILURE_CATEGORIES.has(value.failureCategory)
      ? { failureCategory: value.failureCategory as PublicRunError["failureCategory"] } : {}),
    ...(charge ? { charge } : {}),
    ...(cloudTaskEvidence ? { cloudTaskEvidence } : {}),
  };
}

const PUBLIC_RUN_PARAMETER_KEYS = new Set([
  "size",
  "quality",
  "n",
  "aspect_ratio",
  "aspectRatio",
  "image_size",
  "output_format",
  "duration",
  "resolution",
  "ratio",
  "width",
  "height",
  "fps",
  "size_tier",
  "imageSize",
  "image_quality",
  "output_quality",
  "background",
  "output_compression",
  "response_format",
  "style",
  "seed",
  "generate_audio",
  "audio",
  "negative_prompt",
  "reference_mode",
  "seconds",
]);

export function publicRunRequest(input: JsonObject, includePrompt = false, declaredParameterKeys: ReadonlySet<string> = new Set()): PublicRunRequest | null {
  const text = (key: string) => {
    const value = input[key];
    return typeof value === "string"
      ? redactPublicText(value).slice(0, 256)
      : undefined;
  };
  const rawParameters = input.parameters;
  const imageMask = safeJsonObject(input.imageMask);
  const parameters: Record<string, string | number | boolean> = {};
  if (
    rawParameters &&
    typeof rawParameters === "object" &&
    !Array.isArray(rawParameters)
  ) {
    for (const [key, value] of Object.entries(rawParameters)) {
      if (!PUBLIC_RUN_PARAMETER_KEYS.has(key) && (!declaredParameterKeys.has(key) || /authorization|cookie|api[-_]?key|token|secret|password|credential|signature|headers/iu.test(key))) continue;
      if (typeof value === "string") {
        parameters[key] = redactPublicText(value);
      } else if (typeof value === "boolean") {
        parameters[key] = value;
      } else if (typeof value === "number" && Number.isFinite(value)) {
        parameters[key] = value;
      }
    }
  }
  const request: PublicRunRequest = {
    ...(Array.isArray(input.submissionTimeline) ? { submissionTimeline: input.submissionTimeline.slice(-32).flatMap(value => {
      const entry = safeJsonObject(value);
      return ["cloud_queued", "waiting_provider", "generating", "receiving", "cloud_saving", "downloading"].includes(String(entry.phase)) && typeof entry.at === "string" && Number.isFinite(Date.parse(entry.at))
        ? [{ phase: String(entry.phase), at: entry.at }] : [];
    }) } : {}),
    ...(["cloud_queued", "waiting_provider", "generating", "receiving", "cloud_saving", "downloading"].includes(String(input.submissionPhase)) ? { submissionPhase: String(input.submissionPhase) } : {}),
    ...(text("provider") ? { provider: text("provider") } : {}),
    ...(text("supplier") ? { supplier: text("supplier") } : {}),
    ...(text("connectionId") ? { connectionId: text("connectionId") } : {}),
    ...(text("connectionName")
      ? { connectionName: text("connectionName") }
      : {}),
    ...(text("modelGroup") ? { modelGroup: text("modelGroup") } : {}),
    ...(text("operation") ? { operation: text("operation") } : {}),
    ...(text("model") ? { model: text("model") } : {}),
    ...(rawParameters && typeof rawParameters === "object" && !Array.isArray(rawParameters) ? { parameters } : {}),
    ...(includePrompt && typeof input.prompt === "string" ? { prompt: redactPublicText(input.prompt) } : {}),
    ...(typeof imageMask.maskAssetId === "string" && imageMask.maskAssetId.trim() &&
      typeof imageMask.maskSourceAssetId === "string" && imageMask.maskSourceAssetId.trim()
      ? { imageMask: { maskAssetId: imageMask.maskAssetId, maskSourceAssetId: imageMask.maskSourceAssetId } } : {}),
    ...(Array.isArray(input.assetIds) ? { inputAssetIds: [...new Set(input.assetIds.filter((id): id is string => typeof id === "string"))] } : {}),
    ...(Array.isArray(input.inputAssets) ? { inputAssets: input.inputAssets.flatMap((value): GenerationInputAsset[] => {
      const asset = safeJsonObject(value);
      if (typeof asset.id !== "string") return [];
      return [{
        id: asset.id,
        ...(typeof asset.name === "string" ? { name: redactPublicText(asset.name) } : {}),
        ...(["image", "video", "audio", "text"].includes(String(asset.kind)) ? { kind: asset.kind as GenerationInputAsset["kind"] } : {}),
        ...(["reference", "firstFrame", "lastFrame", "mask"].includes(String(asset.role)) ? { role: asset.role as GenerationInputAsset["role"] } : {}),
      }];
    }) } : {}),
  };
  return Object.keys(request).length > 0 ? request : null;
}

function declaredRunParameterKeys(graphNode: JsonObject, model: unknown): Set<string> {
  const config = safeJsonObject(safeJsonObject(safeJsonObject(graphNode.data).__runtimeConnection).config);
  const connector = safeJsonObject(config.connector);
  const models = [
    ...(Array.isArray(config.modelCatalogModels) ? config.modelCatalogModels : []),
    ...(Array.isArray(connector.models) ? connector.models : []),
  ];
  const descriptor = models.map(safeJsonObject).find(item => item.id === model);
  return new Set((Array.isArray(descriptor?.parameters) ? descriptor.parameters : [])
    .map(safeJsonObject).flatMap(parameter => typeof parameter.key === "string" ? [parameter.key] : []));
}

export function nodeRunRecoveryAction(
  node: NodeRunRecord,
): "retry" | "resume_poll" | "resume_archive" | undefined {
  if (node.status === "failed" && !node.providerTaskId) return "retry";
  if (
    !["needs_attention", "archiving"].includes(node.status) ||
    !node.providerTaskId
  )
    return undefined;
  // A cloud job can durably contain a provider's terminal HTTP error while
  // still having a cloud submission marker. There is no supplier task ID to
  // poll in that case, so offering "恢复查询" would only replay the same
  // error forever. The user must verify billing/provider history before a
  // deliberate new request.
  const cloudConfig = node.inputJson.cloudGeneration;
  const error = node.errorJson;
  if (
    cloudConfig &&
    typeof cloudConfig === "object" &&
    !Array.isArray(cloudConfig) &&
    error &&
    typeof error === "object" &&
    !Array.isArray(error) &&
    ((error as JsonObject).code === "HTTP 524" ||
      (error as JsonObject).statusCode === 524)
  )
    return undefined;
  const storedTask = node.inputJson.providerTask;
  const storedStatus =
    storedTask && typeof storedTask === "object" && !Array.isArray(storedTask)
      ? (storedTask as JsonObject).status
      : undefined;
  return storedStatus === "succeeded" ? "resume_archive" : "resume_poll";
}

function canResumeRun(
  run: WorkflowRunRecord,
  nodes: readonly NodeRunRecord[],
): boolean {
  if (isRunRecoveryExpired(run)) return false;
  let resumable = false;
  for (const node of nodes) {
    if (node.status === "needs_attention") {
      if (!node.providerTaskId) return false;
    }
    if (nodeRunRecoveryAction(node)) resumable = true;
  }
  return resumable;
}

function canRecoverRunOutputs(
  run: WorkflowRunRecord,
  nodes: readonly NodeRunRecord[],
): boolean {
  if (!["cancelled", "failed", "needs_attention"].includes(run.status)) return false;
  return nodes.some((node) => {
    if (node.outputAssetIds.length > 0) return false;
    if (typeof node.inputJson.provider !== "string" || !node.inputJson.provider.trim()) return false;
    const storedTask = node.inputJson.providerTask;
    if (!storedTask || typeof storedTask !== "object" || Array.isArray(storedTask)) return false;
    const task = storedTask as JsonObject;
    return Boolean(
      task.status === "succeeded" &&
      typeof task.providerTaskId === "string" && task.providerTaskId.trim() &&
      (!node.providerTaskId || node.providerTaskId === task.providerTaskId) &&
      task.result !== undefined && task.result !== null,
    );
  });
}

export function publicTaskEvidence(node: NodeRunRecord): RunTaskEvidence | undefined {
  const stored = safeJsonObject(node.inputJson.providerTask);
  const storedId = typeof stored.providerTaskId === "string" ? stored.providerTaskId : undefined;
  const recordId = node.providerTaskId ?? undefined;
  // A cloud receipt and synchronous adapter IDs are local tracking identifiers.
  // Only the original supplier ID can be used to check the supplier's task history.
  if (node.inputJson.provider === "fake" || node.inputJson.provider === "cli") return undefined;
  if (storedId && recordId && storedId !== recordId && !recordId.startsWith("cloud:")) return undefined;
  const taskId = storedId ?? recordId;
  if (!taskId || taskId.startsWith("cloud:") ||
      taskId === `openai:${node.workflowRunId}:${node.id}` ||
      taskId === `weai:${node.workflowRunId}:${node.id}` ||
      taskId === `rest:sync:${node.workflowRunId}:${node.id}` ||
      !/^[a-z0-9][a-z0-9._:/-]{0,255}$/iu.test(taskId) ||
      /^(?:https?:|file:|[a-z]:[\\/])/iu.test(taskId) ||
      redactPublicText(taskId) !== taskId) return undefined;
  const reading = node.status === "running" ? runService.getProviderProgress(node.id) : undefined;
  const phase = reading?.providerTaskStatus ?? stored.status;
  const status = ["queued", "running", "succeeded", "failed", "cancelled"].includes(String(phase))
    ? phase as RunTaskEvidence["status"] : undefined;
  return { taskId, ...(status ? { status } : {}) };
}

/** Keep raw provider responses and credential-bearing URLs off all progress paths. */
export function publicProviderProgress(node: NodeRunRecord): PublicProgress {
  if (node.status !== "running" || !node.providerTaskId ||
      node.inputJson.submissionPhase === "downloading") return {};
  const reading = runService.getProviderProgress(node.id) ?? node.inputJson;
  const percent = reading.providerProgress;
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 100) return {};
  const at = reading.providerProgressAt;
  return {
    progress: percent,
    ...(typeof at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(at) &&
        Number.isFinite(Date.parse(at)) ? { providerProgressAt: at } : {}),
  };
}

export function publicRunSnapshot(
  snapshot: {
    run: WorkflowRunRecord;
    nodes: NodeRunRecord[];
  } | null,
  includePrompt = false,
): PublicRunSnapshot | null {
  if (!snapshot) return null;
  const graphNodes = new Map((Array.isArray(snapshot.run.revisionGraph.nodes) ? snapshot.run.revisionGraph.nodes : [])
    .map(safeJsonObject).map(node => [node.id, node]));
  const active = snapshot.nodes.filter(node => ["queued", "submitting", "running", "archiving"].includes(node.status));
  const single = snapshot.run.status === "running" && active.length === 1 ? active[0] : undefined;
  const progress = single ? publicProviderProgress(single) : {};
  return {
    run: {
      id: snapshot.run.id,
      canvasId: snapshot.run.canvasId,
      clientRequestId: snapshot.run.clientRequestId,
      scope: snapshot.run.scope,
      nodeId: snapshot.run.nodeId ?? null,
      status: snapshot.run.status,
      createdAt: snapshot.run.createdAt,
      updatedAt: snapshot.run.updatedAt,
      canResume: canResumeRun(snapshot.run, snapshot.nodes),
      canRecoverOutputs: canRecoverRunOutputs(snapshot.run, snapshot.nodes),
      ...progress,
    },
    nodes: snapshot.nodes.map((node) => {
      const request = publicRunRequest(node.inputJson, includePrompt,
        declaredRunParameterKeys(graphNodes.get(node.nodeId) ?? {}, node.inputJson.model));
      if (request?.submissionPhase === "receiving" && (node.status === "submitting" || node.status === "running")) {
        const transfer = getProviderTransfer(node.id);
        if (transfer) request.transfer = transfer;
      }
      const recoveryAction = nodeRunRecoveryAction(node);
      const taskEvidence = publicTaskEvidence(node);
      const cliTask = safeJsonObject(safeJsonObject(safeJsonObject(node.inputJson.providerTask).result).cli);
      return {
        id: node.id,
        nodeId: node.nodeId,
        status: node.status,
        updatedAt: node.updatedAt,
        ...(node === single ? progress : publicProviderProgress(node)),
        outputAssetIds: node.outputAssetIds.filter(
          (assetId): assetId is string => typeof assetId === "string",
        ),
        errorJson: publicError(node.errorJson),
        ...(recoveryAction ? { recoveryAction } : {}),
        ...(taskEvidence ? { taskEvidence } : {}),
        ...(node.inputJson.provider === "cli" ? { cliCancelSupported: cliTask.supportsCancel === true } : {}),
        ...(request ? { request } : {}),
      };
    }),
  };
}

function boundedString(value: unknown): string | undefined {
  return typeof value === "string"
    ? redactPublicText(value).slice(0, MAX_PUBLIC_ERROR_LENGTH)
    : undefined;
}

export function redactPublicText(value: string): string {
  return PUBLIC_TEXT_SECRET_PATTERNS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    value,
  );
}

/** Keep SSE payloads useful to the UI without forwarding arbitrary provider data. */
export function publicRuntimeEvent(
  event: RuntimeEvent,
): Record<string, unknown> {
  const payload = event.payload ?? {};
  let safePayload: Record<string, unknown>;
  if (event.type === "run") {
    safePayload = {
      ...(boundedString(payload.status)
        ? { status: boundedString(payload.status) }
        : {}),
      ...(Array.isArray(payload.nodeIds)
        ? {
            nodeIds: payload.nodeIds.filter(
              (nodeId): nodeId is string => typeof nodeId === "string",
            ),
          }
        : {}),
      ...(boundedString(payload.error)
        ? { error: boundedString(payload.error) }
        : {}),
    };
  } else if (event.type === "node") {
    safePayload = {
      ...(boundedString(payload.nodeId)
        ? { nodeId: boundedString(payload.nodeId) }
        : {}),
      ...(boundedString(payload.status)
        ? { status: boundedString(payload.status) }
        : {}),
      ...(boundedString(payload.error)
        ? { error: boundedString(payload.error) }
        : {}),
      ...(typeof payload.output === "object" && payload.output !== null
        ? {
            output: {
              kind:
                typeof (payload.output as Record<string, unknown>).kind ===
                "string"
                  ? (payload.output as Record<string, unknown>).kind
                  : undefined,
              assetIds: Array.isArray(
                (payload.output as Record<string, unknown>).assetIds,
              )
                ? (
                    (payload.output as Record<string, unknown>)
                      .assetIds as unknown[]
                  ).filter(
                    (assetId): assetId is string => typeof assetId === "string",
                  )
                : [],
            },
          }
        : {}),
    };
  } else {
    safePayload = {
      ...(boundedString(payload.assetId)
        ? { assetId: boundedString(payload.assetId) }
        : {}),
      ...(boundedString(payload.kind)
        ? { kind: boundedString(payload.kind) }
        : {}),
    };
  }
  return {
    type: event.type,
    ...(event.runId ? { runId: event.runId } : {}),
    ...(event.nodeRunId ? { nodeRunId: event.nodeRunId } : {}),
    at: event.at,
    payload: safePayload,
  };
}

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

export function safeJsonObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

export function publicAsset(
  asset: Awaited<ReturnType<typeof repository.getAsset>>,
) {
  if (!asset) return null;
  return {
    ...asset,
    url: `/api/assets/${encodeURIComponent(asset.id)}/content`,
  };
}

export async function saveProviderConnection(input: {
  expected?: import("@super-canvas/db").ProviderConnectionRecord;
  id?: string;
  name: string;
  provider: string;
  apiKey?: string;
  config?: JsonObject;
}) {
  const id = input.id ?? randomUUID();
  const existing = await repository.getConnection(id);
  const masterKey = requireServerMasterKey();
  const encryptedSecret = input.apiKey
    ? encryptSecret(input.apiKey, masterKey)
    : (existing?.encryptedSecret ?? null);
  return repository.saveConnection({
    id,
    name: input.name,
    provider: input.provider,
    encryptedSecret,
    config: input.config ?? existing?.config ?? {},
  }, { expected: input.expected ?? existing ?? undefined });
}

const sensitiveHeaderName =
  /(?:authorization|proxy-authorization|x-api-key|api-key|cookie|set-cookie|token|secret|signature|credential)/iu;

const sensitiveConfigKey =
  /^(?:api[-_]?key|access[-_]?token|token|secret|password|credential|private[-_]?key)$/iu;

function configForBrowser(value: unknown, parentKey = ""): unknown {
  if (Array.isArray(value))
    return value.map((item) => configForBrowser(item, parentKey));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      (parentKey.toLowerCase() === "headers" &&
        sensitiveHeaderName.test(key)) ||
      sensitiveConfigKey.test(key)
        ? "********"
        : configForBrowser(item, key),
    ]),
  );
}

export function maskConnection(
  record: Awaited<ReturnType<typeof repository.getConnection>>,
) {
  if (!record) return null;
  let apiKeyUsable = false;
  if (record.encryptedSecret) {
    try {
      apiKeyUsable = Boolean(
        decryptSecret(record.encryptedSecret, requireServerMasterKey()),
      );
    } catch {
      apiKeyUsable = false;
    }
  }
  return {
    id: record.id,
    name: record.name,
    provider: record.provider,
    config: configForBrowser(record.config),
    apiKeySet: Boolean(record.encryptedSecret),
    // Fingerprint randomized ciphertext, never the secret. This response-only
    // identity lets a before/after view distinguish a manually replaced Key.
    ...(record.encryptedSecret ? { credentialEpoch: createHash("sha256").update(record.encryptedSecret).digest("hex") } : {}),
    apiKeyUsable,
    apiKey: record.encryptedSecret ? maskSecret("configured") : "",
  };
}
