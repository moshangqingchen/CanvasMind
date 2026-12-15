import type { AssetView } from "../components/types";
import type { NodeRunStatus } from "@super-canvas/core";
import { hasCompletedProviderResult, type ResultRecoveryEvidence } from "./result-recovery";

export type NodeVisualStatus = "idle" | "queued" | "running" | "succeeded" | "awaiting_result" | "needs_attention" | "failed";
export function nodeVisualStatus(status?: string, evidence: ResultRecoveryEvidence & { hasArchivedResult?: boolean } = {}): NodeVisualStatus {
  if (["failed", "needs_attention", "cancelled"].includes(status ?? "") && hasCompletedProviderResult(evidence))
    return evidence.hasArchivedResult ? "succeeded" : "awaiting_result";
  if (status === "queued" || status === "blocked") return "queued";
  if (["submitting", "running", "polling", "downloading", "archiving", "cancel_requested"].includes(status ?? "")) return "running";
  if (status === "succeeded") return "succeeded";
  if (status === "needs_attention") return "needs_attention";
  if (status === "failed") return "failed";
  return "idle";
}

/** Concurrent pending results cannot turn a known queued source into running. */
export function reflectedPendingSourceStatus(current?: NodeRunStatus, pending?: NodeRunStatus): NodeRunStatus {
  return nodeVisualStatus(current) === "running" || nodeVisualStatus(pending) === "running" ? "running" : "queued";
}

/** File extensions, requests and the transparency menu are not alpha evidence. */
export function assetHasKnownAlpha(asset?: Pick<AssetView, "kind" | "metadata">): boolean {
  return asset?.kind === "image" && (asset.metadata.imageHasAlpha === true || asset.metadata.imageHasTransparentPixels === true);
}
