import type { NodeRunStatus, PromptPart } from "@super-canvas/core";
import type { CanvasDocument, CanvasNode, CanvasNodeData, CanvasEdge, RunSnapshot, RunErrorDetails } from "../../../components/types";
import type { ProviderConnectionView } from "../../../lib/client-api";
import { generationDetailsFromRun } from "../../../lib/result-provenance";
import { providerConnectionSupplierKey, providerConnectionGroup } from "../../../lib/provider-connection-options";
import { hiddenResult } from "../../../lib/submission-journal";
import { missingOutputSlotError } from "../../../lib/result-recovery";
import { removeUnreturnedGeneratedResults } from "../../../lib/generated-result-sync";
import { filterEdgesToKnownPorts } from "../../../lib/canvas-connections";
import { removeDeletedAssetsFromGraph } from "../../../lib/generation-history";

export interface RunProjectionRules {
  ensureGeneratedResultInputs(nodes: CanvasNode[]): CanvasNode[];
  ensureGenerationNodeInputs(nodes: CanvasNode[]): CanvasNode[];
  syncGeneratedResultEdges(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasEdge[];
  createGeneratedResultNode(source: CanvasNode, runId: string, kind: "image" | "video" | "audio", outputIndex: number,
    status: NodeRunStatus, assetId: string | undefined, error: string | RunErrorDetails | undefined,
    occupiedNodes: readonly CanvasNode[], parts?: PromptPart[]): CanvasNode;
  generationPromptParts(source: CanvasNode, nodes: CanvasNode[], edges: CanvasEdge[]): PromptPart[];
}

export function generatedOutputCount(
  source: CanvasNode,
  archivedOutputCount: number,
  frozenRequestedCount?: unknown,
): number {
  const configured = Number(
    frozenRequestedCount ?? source.data.parameters?.n ?? 1,
  );
  const requested =
    Number.isFinite(configured) && configured > 0
      ? Math.min(10, Math.max(1, Math.trunc(configured)))
      : 1;
  return Math.min(10, Math.max(requested, archivedOutputCount));
}

function generatedResultError(
  status: NodeRunStatus,
  error: RunErrorDetails | null | undefined,
): string | RunErrorDetails | undefined {
  // API snapshots already redact secrets. Keep their technical evidence intact;
  // result cards and detail views localize the saved error when rendering it.
  if (error) return error;
  if (status === "failed") return "生成失败";
  if (status === "cancelled") return "生成已取消";
  if (status === "needs_attention") return "生成需要人工处理";
  return undefined;
}

function sameRunError(
  left: CanvasNodeData["generatedError"],
  right: CanvasNodeData["generatedError"],
): boolean {
  if (left === right) return true;
  if (typeof left === "string" || typeof right === "string") return false;
  if (!left || !right) return false;
  return (
    left.message === right.message &&
    left.type === right.type &&
    left.code === right.code &&
    left.api === right.api &&
    left.statusCode === right.statusCode &&
    left.source === right.source &&
    left.localMessage === right.localMessage &&
    left.providerMessage === right.providerMessage &&
    left.docsUrl === right.docsUrl &&
    left.actionUrl === right.actionUrl &&
    left.actionLabel === right.actionLabel &&
    left.phase === right.phase &&
    left.retryable === right.retryable &&
    left.submissionMayHaveOccurred === right.submissionMayHaveOccurred &&
    left.failureCategory === right.failureCategory &&
    left.charge?.status === right.charge?.status &&
    left.charge?.amount === right.charge?.amount &&
    left.charge?.currency === right.charge?.currency &&
    left.charge?.source === right.charge?.source
  );
}

/** Pure graph projection shared by live snapshots and every history restore. No IO or history mutation. */
export function projectRunSnapshot(state: CanvasDocument, snapshot: RunSnapshot,
  connections: readonly ProviderConnectionView[], rules: RunProjectionRules, pendingRequestId?: string): CanvasDocument {
  const { ensureGeneratedResultInputs, ensureGenerationNodeInputs, syncGeneratedResultEdges, createGeneratedResultNode, generationPromptParts } = rules;
  const normalizedNodes = ensureGeneratedResultInputs(
    ensureGenerationNodeInputs(state.nodes),
  );
  let changed = normalizedNodes !== state.nodes;
  let nextNodes = normalizedNodes.map((node) => {
    const nodeRun = snapshot.nodes.find((item) => item.nodeId === node.id);
    if (!nodeRun?.outputAssetIds.length) return node;
    if (
      node.data.lastOutputCreatedAt &&
      node.data.lastOutputCreatedAt > snapshot.run.createdAt
    ) {
      return node;
    }
    const outputIdsChanged =
      node.data.lastOutputAssetIds?.length !==
        nodeRun.outputAssetIds.length ||
      nodeRun.outputAssetIds.some(
        (assetId, index) =>
          node.data.lastOutputAssetIds?.[index] !== assetId,
      );
    const nextAssetKind =
      node.data.nodeType === "video-generation"
        ? "video"
        : node.data.nodeType === "image-generation"
          ? "image"
          : node.data.nodeType === "music-generation" ? "audio" : node.data.assetKind;
    if (
      !outputIdsChanged &&
      node.data.assetKind === nextAssetKind &&
      node.data.lastOutputRunId === snapshot.run.id &&
      node.data.lastOutputCreatedAt === snapshot.run.createdAt
    )
      return node;
    changed = true;
    return {
      ...node,
      data: {
        ...node.data,
        lastOutputAssetIds: nodeRun.outputAssetIds,
        lastOutputRunId: snapshot.run.id,
        lastOutputCreatedAt: snapshot.run.createdAt,
        assetKind: nextAssetKind,
      },
    };
  });

  const additions: CanvasNode[] = [];
  const materializedBySource = new Map<string, string[]>();
  for (const nodeRun of snapshot.nodes) {
    const source = nextNodes.find((node) => node.id === nodeRun.nodeId);
    const kind =
      source?.data.nodeType === "image-generation"
        ? "image"
        : source?.data.nodeType === "video-generation"
          ? "video"
          : source?.data.nodeType === "music-generation" ? "audio" : null;
    if (!source || !kind) continue;
    const status = nodeRun.status as NodeRunStatus;
    const runRequest = nodeRun.request;
    const sourceConnectionId =
      runRequest?.connectionId ?? source.data.connectionId;
    const sourceConnection = connections.find(
      (connection) => connection.id === sourceConnectionId,
    );
    const sourceProvider = runRequest?.provider ?? source.data.provider;
    const sourceSupplier =
      runRequest?.supplier ??
      (sourceConnection
        ? providerConnectionSupplierKey(sourceConnection)
        : undefined);
    const provenance = {
      generatedProvider: sourceProvider,
      generatedSupplier: sourceSupplier,
      generatedConnectionId: sourceConnectionId,
      generatedConnectionName:
        runRequest?.connectionName ?? sourceConnection?.name,
      generatedGroup:
        runRequest?.modelGroup ??
        (sourceConnection
          ? providerConnectionGroup(sourceConnection)
          : undefined),
      generatedModel: runRequest?.model,
      generatedParameters: runRequest?.parameters
        ? structuredClone(runRequest.parameters)
        : undefined,
      generatedDetails: generationDetailsFromRun(nodeRun),
      generatedCreatedAt: snapshot.run.createdAt,
      generatedRecoveryAction: nodeRun.recoveryAction,
      generatedCliCancelSupported: nodeRun.cliCancelSupported,
    };
    const serializedProvenanceParameters = JSON.stringify(
      provenance.generatedParameters ?? null,
    );
    const trackedOutputCount = nextNodes.reduce((count, node) => {
      const belongsToRun =
        node.data.generatedResult === true &&
        node.data.generatedFromNodeId === source.id &&
        (node.data.generatedFromRunId === snapshot.run.id ||
          (pendingRequestId !== undefined &&
            node.data.generatedPendingRequestId === pendingRequestId));
      return belongsToRun &&
        typeof node.data.generatedOutputIndex === "number"
        ? Math.max(count, node.data.generatedOutputIndex + 1)
        : count;
    }, 0);
    const outputCount =
      trackedOutputCount > 0
        ? Math.max(trackedOutputCount, nodeRun.outputAssetIds.length)
        : generatedOutputCount(
            source,
            nodeRun.outputAssetIds.length,
            runRequest?.parameters?.n,
          );
    const materialized = new Set(
      source.data.materializedOutputAssetIds ?? [],
    );
    let materializedChanged = false;

    for (let outputIndex = 0; outputIndex < outputCount; outputIndex += 1) {
      if (hiddenResult(source.data, pendingRequestId ?? snapshot.run.clientRequestId, snapshot.run.id, outputIndex)) continue;
      const assetId = nodeRun.outputAssetIds[outputIndex];
      const slotStatus =
        status === "succeeded" && !assetId ? "failed" : status;
      const error = generatedResultError(
        slotStatus,
        status === "succeeded" && !assetId
          ? missingOutputSlotError()
          : nodeRun.errorJson,
      );
      const matchesOutput = (node: CanvasNode) =>
        node.data.generatedResult === true &&
        node.data.generatedFromNodeId === source.id &&
        node.data.generatedOutputIndex === outputIndex &&
        (node.data.generatedFromRunId === snapshot.run.id ||
          (pendingRequestId !== undefined &&
            node.data.generatedPendingRequestId === pendingRequestId));
      const updateResultNode = (node: CanvasNode): CanvasNode => {
        const nextAssetId = assetId ?? node.data.assetId;
        if (
          node.data.generatedStatus === slotStatus &&
          node.data.generatedCliCancelSupported === nodeRun.cliCancelSupported &&
          sameRunError(node.data.generatedError, error) &&
          node.data.assetId === nextAssetId &&
          node.data.assetKind === kind &&
          node.data.generatedFromRunId === snapshot.run.id &&
          node.data.generatedProvider === provenance.generatedProvider &&
          node.data.generatedSupplier === provenance.generatedSupplier &&
          node.data.generatedConnectionId ===
            provenance.generatedConnectionId &&
          node.data.generatedConnectionName ===
            provenance.generatedConnectionName &&
          node.data.generatedGroup === provenance.generatedGroup &&
          node.data.generatedModel === provenance.generatedModel &&
          JSON.stringify(node.data.generatedParameters ?? null) ===
            serializedProvenanceParameters &&
          JSON.stringify(node.data.generatedDetails ?? null) ===
            JSON.stringify(provenance.generatedDetails) &&
          node.data.generatedCreatedAt === provenance.generatedCreatedAt &&
          node.data.generatedRecoveryAction ===
            provenance.generatedRecoveryAction &&
          node.data.generatedPendingRequestId === undefined
        ) {
          return node;
        }
        changed = true;
        return {
          ...node,
          data: {
            ...node.data,
            assetId: nextAssetId,
            assetKind: kind,
            generatedStatus: slotStatus,
            generatedError: error,
            generatedFromRunId: snapshot.run.id,
            ...provenance,
            generatedPendingRequestId: undefined,
          },
        };
      };

      const existingIndex = nextNodes.findIndex(matchesOutput);
      if (existingIndex >= 0) {
        nextNodes[existingIndex] = updateResultNode(
          nextNodes[existingIndex]!,
        );
      } else {
        const additionIndex = additions.findIndex(matchesOutput);
        if (additionIndex >= 0) {
          additions[additionIndex] = updateResultNode(
            additions[additionIndex]!,
          );
        } else if (!assetId || !materialized.has(assetId)) {
          const addition = createGeneratedResultNode(
            source,
            snapshot.run.id,
            kind,
            outputIndex,
            slotStatus,
            assetId,
            error,
            [...nextNodes, ...additions],
            generationPromptParts(source, nextNodes, state.edges),
          );
          addition.data = { ...addition.data, ...provenance };
          additions.push(addition);
          changed = true;
        }
      }

      if (assetId && !materialized.has(assetId)) {
        materialized.add(assetId);
        materializedChanged = true;
        changed = true;
      }
    }
    if (
      status === "succeeded" &&
      nodeRun.outputAssetIds.length > 0 &&
      outputCount > nodeRun.outputAssetIds.length
    ) {
      const trimmed = removeUnreturnedGeneratedResults(
        nextNodes,
        additions,
        source.id,
        snapshot.run.id,
        pendingRequestId,
        nodeRun.outputAssetIds.length,
        runRequest?.parameters?.n,
      );
      if (
        trimmed.nodes.length !== nextNodes.length ||
        trimmed.additions.length !== additions.length
      ) {
        nextNodes = trimmed.nodes;
        additions.splice(0, additions.length, ...trimmed.additions);
        changed = true;
      }
    }
    if (materializedChanged) {
      materializedBySource.set(source.id, [...materialized]);
    }
  }
  if (materializedBySource.size > 0) {
    nextNodes = nextNodes.map((node) => {
      const materialized = materializedBySource.get(node.id);
      return materialized
        ? {
            ...node,
            data: {
              ...node.data,
              materializedOutputAssetIds: materialized,
            },
          }
        : node;
    });
  }
  if (additions.length > 0) nextNodes = [...nextNodes, ...additions];
  const nextEdges = filterEdgesToKnownPorts(
    nextNodes,
    syncGeneratedResultEdges(nextNodes, state.edges),
  );
  if (nextEdges !== state.edges) changed = true;
  return changed ? { ...state, nodes: nextNodes, edges: nextEdges } : state;
}

const sourceFactKeys = ["lastOutputAssetIds", "lastOutputRunId", "lastOutputCreatedAt", "materializedOutputAssetIds"] as const;
function resultIdentity(node: CanvasNode, linkedRequests: ReadonlyMap<string, string>): string {
  const request = node.data.generatedPendingRequestId;
  return JSON.stringify([node.data.generatedFromNodeId, node.data.generatedFromRunId ?? (request ? linkedRequests.get(request) ?? request : undefined), node.data.generatedOutputIndex]);
}
/** Preserve known external facts while retaining the restored user's geometry and visibility intent. */
export function restoreRunFacts(restored: CanvasDocument, current: CanvasDocument, snapshots: Iterable<RunSnapshot>,
  connections: readonly ProviderConnectionView[], rules: RunProjectionRules, deletedAssetIds: ReadonlySet<string> = new Set()): CanvasDocument {
  const knownSnapshots = [...snapshots];
  const linkedRequests = new Map(knownSnapshots.flatMap(snapshot => snapshot.run.clientRequestId ? [[snapshot.run.clientRequestId, snapshot.run.id] as const] : []));
  const identity = (node: CanvasNode) => resultIdentity(node, linkedRequests);
  const currentNodes = new Map(current.nodes.map(node => [node.id, node]));
  const currentResults = new Map(current.nodes.filter(node => node.data.generatedResult).map(node => [identity(node), node]));
  let nodes = restored.nodes.map(node => {
    if (node.data.generatedResult) {
      const sameId = currentNodes.get(node.id);
      const fact = currentResults.get(identity(node)) ?? (sameId?.data.generatedResult &&
        sameId.data.generatedFromNodeId === node.data.generatedFromNodeId && sameId.data.generatedOutputIndex === node.data.generatedOutputIndex ? sameId : undefined);
      if (!fact) return node;
      const data = { ...node.data };
      // Absence is meaningful too: linking clears pending IDs, recovery clears errors.
      for (const key of new Set([...Object.keys(data), ...Object.keys(fact.data)])) {
        if (!key.startsWith("generated") && key !== "assetId" && key !== "assetKind") continue;
        if (Object.hasOwn(fact.data, key)) (data as Record<string, unknown>)[key] = fact.data[key];
        else delete (data as Record<string, unknown>)[key];
      }
      return { ...node, data };
    }
    const fact = currentNodes.get(node.id);
    if (!fact) return node;
    const data = { ...node.data };
    for (const key of sourceFactKeys) {
      if (Object.hasOwn(fact.data, key)) (data as Record<string, unknown>)[key] = fact.data[key];
      else delete data[key];
    }
    return { ...node, data };
  });
  // A result which arrived after the checkpoint is an external fact, not an edit.
  const resultIds = new Set(nodes.filter(node => node.data.generatedResult).map(identity));
  for (const node of currentResults.values()) {
    const source = nodes.find(item => item.id === node.data.generatedFromNodeId);
    if (!source || resultIds.has(identity(node)) || node.data.assetId && deletedAssetIds.has(node.data.assetId) ||
      hiddenResult(source.data, node.data.generatedPendingRequestId, node.data.generatedFromRunId, node.data.generatedOutputIndex ?? 0)) continue;
    nodes = [...nodes, node];
    resultIds.add(identity(node));
  }
  let graph = { ...restored, nodes };
  for (const snapshot of knownSnapshots) graph = projectRunSnapshot(graph, snapshot, connections, rules, snapshot.run.clientRequestId ?? undefined);
  if (deletedAssetIds.size) {
    const cleaned = removeDeletedAssetsFromGraph(graph.nodes, graph.edges, new Set(deletedAssetIds));
    graph = { ...graph, nodes: cleaned.nodes, edges: cleaned.edges };
  }
  return { ...graph, edges: filterEdgesToKnownPorts(graph.nodes, rules.syncGeneratedResultEdges(graph.nodes, graph.edges)) };
}
