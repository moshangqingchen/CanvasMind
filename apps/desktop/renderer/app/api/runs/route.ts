import { imageCapabilityRequestError } from "../../../lib/supplier-capabilities";
import { withSubmissionIdentity } from "../../../lib/submission-identity";
import { savedModelAvailabilityError, savedModelMediaError } from "../../../lib/model-availability";
import type { ModelDescriptor } from "@super-canvas/providers";
import { CanvasRevisionConflictError } from "@super-canvas/db";
import { assertCurrentSupplierConnection } from "../../../lib/supplier-service";
import { matchesSupplierTemplate } from "../../../lib/supplier-template-source";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { WorkflowGraphSchema, selectRunNodeIds } from "@super-canvas/core";
import {
  CreateRunRequestSchema,
  RunsQuerySchema,
  parseJsonRequest,
  searchParamsToObject,
  validationError,
} from "../../../lib/api-validation";
import { scanCyberAfeiConnection } from "../../../lib/cyberafei-server";
import { CHENTU_PRESET_ID } from "../../../lib/chentu-presets";
import { scanChentuConnection } from "../../../lib/chentu-server";
import { FRIMODEL_PRESET_ID } from "../../../lib/frimodel-presets";
import { scanFriModelConnection } from "../../../lib/frimodel-server";
import { scanMikotoConnection } from "../../../lib/mikoto-server";
import { MIAOWU_PRESET_ID } from "../../../lib/miaowu-presets";
import { scanMiaowuConnection } from "../../../lib/miaowu-server";
import {
  jsonError,
  inlineRecoveryReady,
  publicRunSnapshot,
  repository,
  runService,
} from "../../../lib/server";

function deploymentDrainActive(): boolean {
  if (process.env.SUPERCANVAS_DESKTOP === "true") {
    return Boolean(process.env.SUPERCANVAS_DRAIN_FILE && existsSync(process.env.SUPERCANVAS_DRAIN_FILE));
  }
  const localAppData = process.env.LOCALAPPDATA;
  return Boolean(
    localAppData &&
    existsSync(join(localAppData, "SuperCanvas", "logs", "web-3210-draining")),
  );
}

function uncertainRunSubmission(): Response {
  return Response.json(
    { error: "任务创建结果暂时无法确认，请先核对原任务，避免重复提交。" },
    { status: 503, headers: { "retry-after": "2" } },
  );
}

async function supplierRunPreflight(input: {
  canvasId: string;
  clientRequestId: string;
  scope: "node" | "downstream" | "selection" | "all";
  nodeId?: string;
  nodeIds?: readonly string[];
}): Promise<{ message: string; status: number } | null> {
  const repositoryMethods = repository as unknown as Record<string, unknown>;
  if (
    typeof repositoryMethods.getRunByClientRequest !== "function" ||
    typeof repositoryMethods.getCanvas !== "function" ||
    typeof repositoryMethods.getConnection !== "function"
  )
    return null;
  const canvas = await repository.getCanvas(input.canvasId);
  if (!canvas) return null;
  // Canvas documents also contain viewport/schemaVersion/drawings. The core
  // graph schema is strict, so validate its subset instead of skipping every
  // preflight because of those normal document fields.
  const parsed = WorkflowGraphSchema.safeParse({
    nodes: canvas.graph.nodes,
    edges: canvas.graph.edges,
  });
  if (!parsed.success) return null;
  let selectedIds: readonly string[];
  try {
    selectedIds = selectRunNodeIds(
      parsed.data,
      input.scope,
      input.nodeId,
      input.nodeIds,
    );
  } catch {
    return null;
  }
  const selected = new Set(selectedIds);
  const cyberScans = new Map<
    string,
    ReturnType<typeof scanCyberAfeiConnection>
  >();
  const chentuScans = new Map<string, ReturnType<typeof scanChentuConnection>>();
  const keyScans = new Map<
    string,
    Promise<{
      status: string;
      error?: string;
      modelIds: string[];
      supplierLabel: string;
    }>
  >();
  for (const node of parsed.data.nodes) {
    if (!selected.has(node.id)) continue;
    const data = node.data ?? {};
    const connectionId =
      typeof data.connectionId === "string" ? data.connectionId : "";
    if (!connectionId || connectionId === "fake-default") continue;
    const connection = await repository.getConnection(connectionId);
    if (!connection) return { message: "连接已删除，请为画布节点重新选择连接", status: 409 };
    try { await assertCurrentSupplierConnection(connection); } catch (e) { return { message: e instanceof Error ? e.message : "连接来源已改变", status: 409 }; }
    const nodeType = typeof data.nodeType === "string" ? data.nodeType : node.type;
    const model = (typeof data.model === "string" ? data.model.trim() : "") ||
      (typeof connection.config.defaultModel === "string" ? connection.config.defaultModel.trim() : "");
    if (nodeType === "image-generation" || nodeType === "video-generation" || nodeType === "music-generation") {
      if (["agent", "disabled"].includes(String(connection.config.usage)))
        return { message: "此连接未启用画布生成，请重新选择连接", status: 422 };
      const unavailable = savedModelAvailabilityError(connection.config, model);
      if (unavailable) return { message: `${unavailable}；本次付费提交已停止`, status: 422 };
      const mismatch = savedModelMediaError(connection.config, model,
        nodeType === "image-generation" ? "image" : nodeType === "video-generation" ? "video" : "music");
      if (mismatch) return { message: `${mismatch}；本次付费提交已停止`, status: 422 };
    } else continue;
    if (nodeType === "image-generation" && typeof connection.config.supplierId === "string") {
      const catalog = connection.config.modelCatalogModels;
      if (Array.isArray(catalog)) {
        const raw = (catalog as unknown as ModelDescriptor[]).find(item => item.id === model);
        if (raw && typeof repository.getSupplierVerification === "function") {
          const { enrichVerifiedSupplierModels } = await import("../../../lib/supplier-verification");
          const [effective] = await enrichVerifiedSupplierModels(connection.id, [raw]);
          const parameters = data.parameters && typeof data.parameters === "object" ? data.parameters as Record<string, unknown> : {};
          const error = effective && imageCapabilityRequestError(effective, parameters);
          if (error) return { message: error, status: 422 };
        }
      }
    }
    if (!matchesSupplierTemplate(connection)) continue;
    const preset = connection.config.preset;
    if (!model && ["cyberafei-api", CHENTU_PRESET_ID, MIAOWU_PRESET_ID, "mikoto-pro", FRIMODEL_PRESET_ID].includes(String(preset)))
      return { message: "请先选择当前分组 Key 模型列表中的可用模型", status: 422 };

    if (preset === "cyberafei-api") {
      let pending = cyberScans.get(connectionId);
      if (!pending) {
        pending = scanCyberAfeiConnection(connectionId);
        cyberScans.set(connectionId, pending);
      }
      const scan = await pending;
      if (scan.status !== "live" && scan.status !== "empty")
        return {
          message: `${scan.error ?? "赛博阿飞模型扫描失败"}；本次付费提交已停止`,
          status: scan.status === "unauthorized" ? 401 : 503,
        };
      const scannedModel = scan.marketplaceGroup?.models.find(
        (candidate) => candidate.id === model,
      );
      if (scannedModel?.canvasRunnable === false)
        return {
          message: `${scannedModel.canvasUnavailableReason ?? `模型 ${model} 当前不可用于画布`}；本次付费提交已停止`,
          status: 422,
        };
      const firstUnavailableReason = scan.marketplaceGroup?.models.find(
        (candidate) => candidate.canvasUnavailableReason,
      )?.canvasUnavailableReason;
      if (scan.canvasModels.length === 0)
        return {
          message: firstUnavailableReason
            ? `${firstUnavailableReason}；本次付费提交已停止`
            : "当前赛博阿飞分组 Key 未扫描到可运行模型；本次付费提交已停止",
          status: 422,
        };
      if (!scan.canvasModels.some((candidate) => candidate.id === model))
        return {
          message: `模型 ${model} 不在当前赛博阿飞分组 Key 的最新扫描结果中；本次付费提交已停止`,
          status: 422,
        };
      continue;
    }

    if (preset === CHENTU_PRESET_ID) {
      let pending = chentuScans.get(connectionId);
      if (!pending) {
        pending = scanChentuConnection(connectionId);
        chentuScans.set(connectionId, pending);
      }
      const scan = await pending;
      if (scan.status !== "live" && scan.status !== "empty")
        return {
          message: `${scan.error ?? "辰途模型扫描失败"}；本次付费提交已停止`,
          status: scan.status === "unauthorized" ? 401 : 503,
        };
      if (scan.canvasModels.length === 0)
        return {
          message:
            "当前辰途分组 Key 未扫描到可运行模型；本次付费提交已停止",
          status: 422,
        };
      if (!scan.canvasModels.some((candidate) => candidate.id === model))
        return {
          message: `模型 ${model} 不在当前辰途分组 Key 的最新扫描结果中；本次付费提交已停止`,
          status: 422,
        };
      continue;
    }

    // MikotoPro / 喵呜 / FriModel：Key 的免费 /v1/models 扫描是可调用性的
    // 唯一真相；被移出分组、分组停用或下架的模型在请求发出前停止，避免错误扣费。
    const keyScanFor =
      preset === MIAOWU_PRESET_ID
        ? () =>
            scanMiaowuConnection(connectionId).then((scan) => ({
              ...scan,
              supplierLabel: "喵呜",
            }))
        : preset === "mikoto-pro"
          ? () =>
              scanMikotoConnection(connectionId, { force: true }).then((scan) => ({
                ...scan,
                supplierLabel: "MikotoPro",
              }))
          : preset === FRIMODEL_PRESET_ID
            ? () =>
                scanFriModelConnection(connectionId).then((scan) => ({
                  ...scan,
                  supplierLabel: "FriModel",
                }))
            : null;
    if (!keyScanFor) continue;
    let pending = keyScans.get(connectionId);
    if (!pending) {
      pending = keyScanFor();
      keyScans.set(connectionId, pending);
    }
    const scan = await pending;
    if (scan.status === "unauthorized")
      return {
        message: `${scan.error ?? `${scan.supplierLabel} 拒绝了当前 API Key`}；本次付费提交已停止`,
        status: 401,
      };
    if (scan.status !== "live" && scan.status !== "empty")
      return {
        message: `${scan.error ?? `${scan.supplierLabel} 模型扫描失败`}；本次付费提交已停止`,
        status: 503,
      };
    if (!scan.modelIds.includes(model))
      return {
        message: `模型 ${model} 不在当前 ${scan.supplierLabel} Key 的最新扫描结果中（可能已下架或无权限）；本次付费提交已停止`,
        status: 422,
      };
  }
  return null;
}

export async function GET(request: Request) {
  const query = RunsQuerySchema.safeParse(
    searchParamsToObject(new URL(request.url).searchParams),
  );
  if (!query.success) return validationError(query.error, "查询参数无效");

  const splitIdentifiers = (value: string | undefined): string[] =>
    value
      ? [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))]
          .filter((item) => item.length <= 128)
          .slice(0, 50)
      : [];
  const runIds = splitIdentifiers(query.data.runIds);
  const clientRequestIds = splitIdentifiers(query.data.clientRequestIds);
  const targeted = runIds.length > 0 || clientRequestIds.length > 0;
  await inlineRecoveryReady;
  const runs = targeted
    ? (
        await Promise.all([
          ...runIds.map((id) => runService.repository.getRun(id)),
          ...(query.data.canvasId
            ? clientRequestIds.map((id) =>
                runService.repository.getRunByClientRequest(
                  query.data.canvasId!,
                  id,
                ),
              )
            : []),
        ])
      ).filter(
        (run): run is NonNullable<typeof run> =>
          run !== null &&
          (!query.data.canvasId || run.canvasId === query.data.canvasId),
      )
    : await runService.repository.listRuns(query.data.canvasId);
  const uniqueRuns = [...new Map(runs.map((run) => [run.id, run])).values()];
  const snapshots = await Promise.all(
    uniqueRuns.map(async (run) =>
      publicRunSnapshot({
        run,
        nodes: await runService.repository.listNodeRuns(run.id),
      }),
    ),
  );
  return Response.json(snapshots.filter((snapshot) => snapshot !== null));
}

export async function POST(request: Request) {
  if (deploymentDrainActive()) {
    return Response.json(
      { error: "服务正在切换稳定版本，请稍后再提交生成任务" },
      { status: 503, headers: { "retry-after": "5" } },
    );
  }
  const parsed = await parseJsonRequest(request, CreateRunRequestSchema);
  if (!parsed.success) return parsed.response;

  return withSubmissionIdentity(runService.repository, parsed.data.canvasId, parsed.data.clientRequestId, async () => {
  try {
    const existing = await runService.repository.getRunByClientRequest(parsed.data.canvasId, parsed.data.clientRequestId);
    if (existing) {
      const snapshot = publicRunSnapshot(await runService.getRun(existing.id));
      return snapshot ? Response.json(snapshot, { status: 202 }) : uncertainRunSubmission();
    }
  } catch { return uncertainRunSubmission(); }
  const preflight = await supplierRunPreflight(parsed.data);
  if (preflight) {
    try {
      const existing = await runService.repository.getRunByClientRequest(parsed.data.canvasId, parsed.data.clientRequestId);
      if (existing) {
        const snapshot = publicRunSnapshot(await runService.getRun(existing.id));
        return snapshot ? Response.json(snapshot, { status: 202 }) : uncertainRunSubmission();
      }
    } catch { return uncertainRunSubmission(); }
    return Response.json({ error: preflight.message, code: "RUN_PREFLIGHT_REJECTED", submissionPhase: "not_started" }, { status: preflight.status });
  }

  let created = false;
  try {
    // The runtime freezes the selected connection and model for this run.
    // Unrelated suppliers must never add network latency to paid submission.
    const run = await runService.createRun(parsed.data);
    created = true;
    const snapshot = publicRunSnapshot(await runService.getRun(run.id));
    if (!snapshot) return uncertainRunSubmission();
    return Response.json(snapshot, {
      status: 201,
    });
  } catch (error) {
    // createRun persists the idempotency record before queueing. If queueing or
    // response assembly fails afterwards, returning a generic 4xx would make
    // the browser create a second paid run with a new request id.
    try {
      const persisted = await runService.repository.getRunByClientRequest(
        parsed.data.canvasId,
        parsed.data.clientRequestId,
      );
      if (persisted) {
        const snapshot = publicRunSnapshot(
          await runService.getRun(persisted.id),
        );
        if (snapshot) {
          return Response.json(snapshot, {
            status: 202,
            headers: {
              "retry-after": "2",
              "x-super-canvas-run-recovered": "true",
            },
          });
        }
        return uncertainRunSubmission();
      }
    } catch {
      // A failed read cannot prove the paid task was never created. Keep the
      // client request journal so the browser can reconcile the original run.
      return uncertainRunSubmission();
    }
    if (created) return uncertainRunSubmission();
    if (error instanceof CanvasRevisionConflictError) {
      // Recover the same request identity first: a concurrent copy may already
      // have queued it. Otherwise this atomic read rejected before submission.
      return Response.json({
        error: "提交前画布已修改（模型或参数有变化），本次未提交、未产生费用，请确认后重新运行",
        code: error.code,
        submissionPhase: "not_started",
        expectedRevision: error.expectedRevision,
        currentRevision: error.currentRevision,
      }, { status: 409 });
    }
    if (error instanceof Error && "code" in error && error.code === "DESKTOP_PUBLIC_ASSETS_UNAVAILABLE") return jsonError(error.message, 422);
    return jsonError("无法创建运行，请检查画布、节点和输入配置", 422);
  }
  });
}
