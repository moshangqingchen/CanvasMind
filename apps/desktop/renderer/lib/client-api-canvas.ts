import type { CanvasDocument } from "../components/types";

const CANVAS_REQUEST_ATTEMPTS = 3;
const CANVAS_REQUEST_TIMEOUT_MS = 12_000;

export interface CanvasResponse {
  id: string;
  title: string;
  graph: CanvasDocument;
  revision: number;
}

export class CanvasSaveConflictError extends Error {
  readonly code = "CANVAS_REVISION_CONFLICT";
  definitelyRejected = false;

  constructor(
    readonly currentRevision: number,
    message = "画布已在其他位置更新，请先处理版本冲突",
  ) {
    super(message);
    this.name = "CanvasSaveConflictError";
  }
}

export class CanvasSaveRejectedError extends Error {
  readonly definitelyRejected = true;
  constructor(message: string, readonly code?: string) { super(message); this.name = "CanvasSaveRejectedError"; }
}

interface CanvasIssuePayload {
  error?: unknown;
  issues?: unknown;
}

export function canvasErrorMessage(
  payload: CanvasIssuePayload | null,
  fallback: string,
): string {
  const base =
    typeof payload?.error === "string" && payload.error.trim()
      ? payload.error.trim()
      : fallback;
  if (!Array.isArray(payload?.issues)) return base;

  const messages = payload.issues
    .map((issue) => {
      if (!issue || typeof issue !== "object" || Array.isArray(issue))
        return null;
      const message = (issue as { message?: unknown }).message;
      return typeof message === "string" && message.trim()
        ? message.trim().slice(0, 240)
        : null;
    })
    .filter((message): message is string => Boolean(message))
    .slice(0, 3);
  if (messages.length === 0) return base;
  const suffix = messages.join("；");
  return `${base}：${suffix}${payload.issues.length > messages.length ? "；…" : ""}`;
}

function retryableCanvasStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

interface CanvasJsonResult<T> {
  response: Response;
  payload: T | null;
  hadUncertainAttempt: boolean;
}

async function readCanvasJson<T>(
  response: Response,
  timeoutMs: number,
  onTimeout: () => void,
): Promise<T | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () => {
        onTimeout();
        reject(new Error("画布响应读取超时"));
      },
      Math.max(0, timeoutMs),
    );
  });
  try {
    // AbortSignal is the first line of defence for native fetch. The explicit
    // race is the final guard for custom transports whose body reader ignores
    // an aborted signal and would otherwise keep initialization pending.
    const body = await Promise.race([
      Promise.resolve().then(() => response.text()),
      deadline,
    ]);
    if (!body) return null;
    try {
      return JSON.parse(body) as T;
    } catch {
      return null;
    }
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

async function fetchCanvasJsonWithRetry<T>(
  input: RequestInfo | URL,
  init: RequestInit,
): Promise<CanvasJsonResult<T>> {
  let lastError: unknown;
  // A pagehide flush is one bounded attempt, not a new retry policy. A timed
  // out PUT may still commit on the server; only a later CAS/read can resolve it.
  const attempts = init.keepalive ? 1 : CANVAS_REQUEST_ATTEMPTS;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const deadlineAt = Date.now() + CANVAS_REQUEST_TIMEOUT_MS;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const requestDeadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error("画布请求超时"));
      }, CANVAS_REQUEST_TIMEOUT_MS);
    });
    try {
      const response = await Promise.race([
        fetch(input, {
          ...init,
          signal: controller.signal,
        }),
        requestDeadline,
      ]);
      const finalAttempt = attempt === attempts - 1;
      if (
        response.ok ||
        !retryableCanvasStatus(response.status) ||
        finalAttempt
      ) {
        // Keep the same deadline active while consuming the body. Returning a
        // Response here and clearing the timer first can leave response.json()
        // pending forever behind the canvas loading screen.
        return {
          response,
          hadUncertainAttempt: attempt > 0,
          payload: await readCanvasJson(
            response,
            Math.max(0, deadlineAt - Date.now()),
            () => controller.abort(),
          ),
        };
      }
      // Release a retryable response before opening another connection.
      void response.body?.cancel().catch(() => undefined);
    } catch (error) {
      lastError = error;
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
    if (attempt < attempts - 1)
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("画布服务暂时不可用");
}

export async function fetchCanvas(canvasId?: string): Promise<CanvasResponse> {
  const { response, payload } = await fetchCanvasJsonWithRetry<CanvasResponse>(
    canvasId ? `/api/canvas/${encodeURIComponent(canvasId)}` : "/api/canvas",
    { cache: "no-store" },
  );
  if (!response.ok) throw new Error("无法读取画布");
  if (!payload) throw new Error("画布响应无效，请重新加载页面");
  return payload;
}

let lastViewCapture = 0;
export function captureViewportTime(): number {
  const clock = performance.timeOrigin + performance.now();
  lastViewCapture = Math.max(Math.floor((Number.isFinite(clock) ? clock : Date.now()) * 1000), lastViewCapture + 1);
  return lastViewCapture;
}

/** Small keepalive payloads also survive navigation. A stale view has no claim
 * on a newer project revision and must never trigger a full content retry. */
export async function persistCanvasViewport(
  canvasId: string, viewport: NonNullable<CanvasDocument["viewport"]>, expectedRevision: number, capturedAt: number,
): Promise<void> {
  const { response, payload } = await fetchCanvasJsonWithRetry<{ id: string; revision: number }>(
    `/api/canvas/${encodeURIComponent(canvasId)}`,
    { method: "PATCH", keepalive: true, headers: { "content-type": "application/json" },
      body: JSON.stringify({ viewport, expectedRevision, capturedAt }) },
  );
  if (response.status === 409) return;
  if (!response.ok || payload?.id !== canvasId || payload.revision !== expectedRevision)
    throw new Error("未能保存画布视图位置，请按 Ctrl+S 再试");
}

export async function saveCanvas(
  canvasId: string,
  graph: CanvasDocument,
  title?: string,
  expectedRevision?: number,
): Promise<CanvasResponse> {
  return persistCanvasSaveRequest({ canvasId, graph, title, expectedRevision });
}

export interface CanvasSaveTransportRequest {
  canvasId: string;
  graph: CanvasDocument;
  title?: string;
  expectedRevision?: number;
  keepalive?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate the acknowledgement before any caller advances a revision or clears
 * a draft. Keep the returned graph intact, including unknown compatible fields. */
function isCanvasSaveReceipt(value: unknown, request: CanvasSaveTransportRequest): value is CanvasResponse {
  if (!isRecord(value) || value.id !== request.canvasId || typeof value.title !== "string" ||
      typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      request.expectedRevision !== undefined && value.revision < request.expectedRevision) return false;
  const graph = value.graph;
  return isRecord(graph) && typeof graph.schemaVersion === "number" &&
    Number.isSafeInteger(graph.schemaVersion) && graph.schemaVersion >= 1 &&
    Array.isArray(graph.nodes) && Array.isArray(graph.edges);
}

/** Ordinary and pagehide saves share response validation and rejection semantics.
 * This transport does not own draft/journal acknowledgement or graph mutation. */
export async function persistCanvasSaveRequest(request: CanvasSaveTransportRequest): Promise<CanvasResponse> {
  const { canvasId, graph, title, expectedRevision, keepalive } = request;
  const { response, payload, hadUncertainAttempt } = await fetchCanvasJsonWithRetry<
    Partial<CanvasResponse> & {
      error?: unknown;
      code?: unknown;
      currentRevision?: unknown;
      issues?: unknown;
    }
  >(`/api/canvas/${encodeURIComponent(canvasId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ graph, title, expectedRevision }),
    ...(keepalive ? { keepalive: true } : {}),
  });
  if (!response.ok) {
    if (
      response.status === 409 &&
      payload?.code === "CANVAS_REVISION_CONFLICT" &&
      typeof payload.currentRevision === "number" &&
      Number.isSafeInteger(payload.currentRevision) &&
      payload.currentRevision >= 0
    ) {
      const conflict = new CanvasSaveConflictError(
        payload.currentRevision,
        typeof payload.error === "string" ? payload.error : undefined,
      );
      conflict.definitelyRejected = !hadUncertainAttempt;
      throw conflict;
    }
    const message = canvasErrorMessage(payload, "画布保存失败");
    if (!hadUncertainAttempt && ([400, 401, 403, 404, 413, 415, 422].includes(response.status) ||
      response.status === 409 && ["PROJECT_NAME_CONFLICT", "CANVAS_ASSET_ROLLBACK_CLEANED"].includes(String(payload?.code))))
      throw new CanvasSaveRejectedError(message, typeof payload?.code === "string" ? payload.code : undefined);
    throw new Error(message);
  }
  if (!isCanvasSaveReceipt(payload, request))
    throw new Error("画布保存响应无效");
  return payload;
}
