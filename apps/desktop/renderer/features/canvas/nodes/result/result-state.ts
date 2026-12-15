import { renderPromptParts } from "@super-canvas/core";
import type { AssetView, CanvasNodeData, RunErrorDetails } from "../../../../components/types";
import { localizeRunError } from "../../../../lib/error-localization";
import { hasCompletedProviderResult } from "../../../../lib/result-recovery";

function generatedResultProvenance(data: CanvasNodeData): string | null {
  const parameters = data.generatedParameters ?? {};
  const connection =
    data.generatedGroup ??
    data.generatedConnectionName?.replace(/^.+?\s*·\s*/u, "");
  const sizeValue = parameters.size ?? parameters.image_size;
  const size =
    typeof sizeValue === "string" ? sizeValue.replace(/x/giu, "×") : null;
  const ratioValue = parameters.aspect_ratio ?? parameters.aspectRatio;
  const ratio = typeof ratioValue === "string" ? ratioValue : null;
  const qualityValue =
    parameters.quality ??
    (typeof data.generatedModel === "string"
      ? /^gpt-image-2-(low|medium|high)$/u.exec(data.generatedModel)?.[1]
      : undefined);
  const quality =
    typeof qualityValue === "string" ? qualityValue.toUpperCase() : null;
  let time: string | null = null;
  if (data.generatedCreatedAt) {
    const date = new Date(data.generatedCreatedAt);
    if (!Number.isNaN(date.getTime())) {
      const twoDigits = (value: number) => String(value).padStart(2, "0");
      time = `${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}:${twoDigits(date.getSeconds())}`;
    }
  }
  const runTag = data.generatedFromRunId
    ? `#${data.generatedFromRunId.slice(0, 8)}`
    : data.generatedPendingRequestId
      ? `#${data.generatedPendingRequestId.slice(0, 8)}`
      : null;
  const parts = [
    runTag,
    time,
    connection,
    data.generatedModel,
    size,
    ratio && ratio !== size ? ratio : null,
    quality,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : null;
}


/** Saved facts only: no new request, status rewrite, billing inference or reveal identity. */
export function resultNodeState(data: CanvasNodeData, inputAsset?: AssetView, inputPreviewUrl?: string | null) {
  const generatedResult = data.nodeType === "asset-input" && data.generatedResult === true;
  const generatedPrompt = generatedResult
    ? data.generatedPromptText ||
      renderPromptParts(data.generatedPromptParts ?? [], {
        resolveAsset: (assetId) => {
          const asset = data.assets?.find((item) => item.id === assetId);
          return asset ? `@${asset.name}` : `@${assetId}`;
        },
      }).trim() ||
      "未记录提示词"
    : "";
  const fakeResult = inputAsset?.metadata.fake === true;
  const generatedStatus =
    typeof data.generatedStatus === "string"
      ? data.generatedStatus
      : data.assetId
        ? "succeeded"
        : "queued";
  const generatedErrorDetails = localizeRunError(data.generatedError, {
    provider: data.generatedProvider,
    supplier: data.generatedSupplier,
    status: generatedStatus,
    providerTaskStatus: data.generatedDetails?.taskEvidence?.status,
  }) as RunErrorDetails | null;
  const generatedRecoveryEvidence = {
    providerTaskStatus: data.generatedDetails?.taskEvidence?.status,
    recoveryAction: data.generatedRecoveryAction,
    errorCode: generatedErrorDetails?.code,
  };
  const completedGeneratedResult = hasCompletedProviderResult(generatedRecoveryEvidence);
  const generatedPending = [
    "blocked",
    "queued",
    "submitting",
    "running",
    "archiving",
    "cancel_requested",
  ].includes(generatedStatus);
  const generatedCancelled = generatedStatus === "cancelled";
  const generatedNeedsAttention = generatedStatus === "needs_attention";
  const generatedRecoveryAvailable =
    ["needs_attention", "failed", "cancelled"].includes(generatedStatus) &&
    (data.generatedRecoveryAction === "resume_poll" ||
      data.generatedRecoveryAction === "resume_archive");
  const generatedFailed = generatedStatus === "failed";
  const generatedProblem = generatedFailed || generatedNeedsAttention || (generatedCancelled && completedGeneratedResult);
  const hasArchivedGeneratedMedia = Boolean(
    data.assetId && inputPreviewUrl && !fakeResult && !generatedPending &&
    (data.assetKind === "image" || data.assetKind === "video" || data.assetKind === "audio"),
  );
  const recoveredGeneratedMedia = hasArchivedGeneratedMedia && (generatedProblem || generatedCancelled);
  const generatedError = generatedErrorDetails?.message ?? null;
  return {
    generatedPrompt, fakeResult, generatedStatus, generatedErrorDetails, generatedRecoveryEvidence, completedGeneratedResult, generatedPending, generatedCancelled, generatedNeedsAttention, generatedRecoveryAvailable, generatedFailed, generatedProblem, hasArchivedGeneratedMedia, recoveredGeneratedMedia, generatedError,
    generatedProvenance: generatedResult ? generatedResultProvenance(data) : null,
  };
}

export type ResultNodeState = ReturnType<typeof resultNodeState>;
