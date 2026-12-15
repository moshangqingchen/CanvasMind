"use client";

import { useState } from "react";
import { CircleAlert, LoaderCircle, Music, RotateCcw, X } from "lucide-react";
import type { AssetView, CanvasNodeData } from "../../../../components/types";
import { AssetPreviewImage } from "../../../../components/asset-preview-image";
import { ResultFailureFeedback } from "../../../../components/result-failure-feedback";
import { ResultInformation, WaitElapsed } from "../../../../components/result-information";
import { GenerationProgress, ResponseProgress } from "../../../../components/response-progress";
import { TaskEvidence } from "../../../../components/task-evidence";
import { assetHasKnownAlpha } from "../../../../lib/node-state-presentation";
import { pendingGeneratedResultLabel } from "../../../../lib/pending-run-reconciliation";
import { taskOutcomeLabel, taskOutcomeNote } from "../../../../lib/task-evidence";
import { handleAssetDragStart } from "../asset-drag";
import musicStyles from "../../../../components/music-node.module.css";
import resultStyles from "../../../../components/result-feedback.module.css";
import type { ResultNodeState } from "./result-state";
import styles from "./result-node.module.css";

/** The single generated-result body; outer workflow owns toolbar, resizing and feedback identity. */
export function ResultNode({ id, data, inputAsset, inputPreviewUrl, mediaZoom, selected, state }: {
  id: string;
  data: CanvasNodeData;
  inputAsset?: AssetView;
  inputPreviewUrl?: string | null;
  mediaZoom: number;
  selected?: boolean;
  state: ResultNodeState;
}) {
  const [recoveringResult, setRecoveringResult] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const { fakeResult, generatedStatus, generatedErrorDetails, completedGeneratedResult, generatedPending, generatedCancelled, generatedNeedsAttention, generatedRecoveryAvailable, generatedFailed, generatedProblem, hasArchivedGeneratedMedia, recoveredGeneratedMedia, generatedError, generatedProvenance } = state;
  const previewableImage = data.assetKind === "image" && hasArchivedGeneratedMedia && Boolean(data.onOpenPreview);
  const openImagePreview = (trigger: HTMLElement) => {
    if (!previewableImage || !data.assetId) return;
    // The preview dialog restores this actual control, not a non-focusable div.
    trigger.focus({ preventScroll: true });
    data.onOpenPreview?.(data.assetId);
  };
  return (
    <div
      className={`generated-result-media ${styles.body}`}
      draggable={Boolean(data.assetId)}
      onDragStart={(event) =>
        handleAssetDragStart(event, data.assetId)
      }
    >
      <div
        className={`generated-result-viewport ${assetHasKnownAlpha(inputAsset) ? "node-image-transparent" : ""} ${data.assetKind === "image" && inputPreviewUrl && !fakeResult ? "previewable-image" : ""}`}
        onDoubleClick={(event) => {
          if (!previewableImage) return;
          // The source/details button is a sibling of the image control.
          // Double-clicking it must not also open a second dialog.
          if (event.target instanceof Element && event.target.closest("button, a, summary")) return;
          const trigger = event.currentTarget.querySelector<HTMLElement>("[data-result-preview-trigger]");
          if (!trigger) return;
          event.stopPropagation();
          openImagePreview(trigger);
        }}
      >
        {generatedPending ||
        (!inputPreviewUrl &&
          !generatedProblem &&
          !generatedCancelled) ? (
          <div
            className={`generated-result-state pending${data.runTransfer || data.runProgress !== undefined ? " nowheel " + styles.receiving : ""}`}
            role="status"
            aria-live="polite"
          >
            <LoaderCircle
              className="generated-result-spinner"
              size={24}
            />
            <strong>
              {pendingGeneratedResultLabel(generatedStatus, data.generatedDetails?.submissionPhase, data.generatedDetails?.taskEvidence?.status)}
            </strong>
            {(data.runTransfer || data.runProgress !== undefined) && <div className={styles.reading}>
              {data.runTransfer ? <ResponseProgress transfer={data.runTransfer} /> : <GenerationProgress percent={data.runProgress} />}
            </div>}
            <WaitElapsed since={data.generatedCreatedAt} />
            {generatedStatus === "archiving" ? (
              <small>生成已完成，正在取回原文件，无需重新生成</small>
            ) : null}
            <div className="generated-result-footer">
              {data.onCancelTask && generatedStatus !== "cancel_requested" ? <button className="result-info-button nodrag nopan" type="button" disabled={cancelling}
                title={data.cancelTaskLabel === "停止跟踪" ? "停止本地跟踪；网站任务可能仍在执行" : "请求取消当前任务；已被供应商处理的请求可能无法撤回"} onClick={async (event) => {event.stopPropagation();setCancelling(true);try {await data.onCancelTask?.();} finally {setCancelling(false);}}}>{cancelling ? "正在处理" : data.cancelTaskLabel ?? "取消任务"}</button> : null}
              <ResultInformation nodeId={id} data={data} asset={inputAsset} />
            </div>
          </div>
        ) : (generatedProblem || generatedCancelled) && !hasArchivedGeneratedMedia ? (
          <div
            className={`generated-result-state ${resultStyles.failureState} nopan nowheel ${
              generatedCancelled && !completedGeneratedResult
                ? "cancelled"
                : generatedNeedsAttention
                  ? "needs-attention"
                  : "failed"
            }`}
            role="status"
          >
            {generatedProblem ? <div className={resultStyles.failureHeading}>
              <CircleAlert size={16} aria-hidden="true" />
              <strong>{completedGeneratedResult ? "生成成功，结果待取回" : generatedFailed ? "生成失败" : taskOutcomeLabel(generatedStatus, data.generatedDetails?.taskEvidence, data.generatedRecoveryAction)}</strong>
            </div> : <>
              <CircleAlert size={23} />
              <strong>{data.generatedProvider === "cli" && data.generatedCliCancelSupported !== true ? "已停止跟踪" : "生成已取消"}</strong>
            </>}
            {!generatedProblem ? <>
              <ResultInformation nodeId={id} data={data} asset={inputAsset} />
              <TaskEvidence request={{ supplier: data.generatedSupplier, connectionName: data.generatedConnectionName, modelGroup: data.generatedGroup }} evidence={data.generatedDetails?.taskEvidence} />
            </> : null}
            {generatedProblem || generatedError ? <ResultFailureFeedback error={generatedErrorDetails} rawError={data.generatedError}
              taskId={data.generatedDetails?.taskEvidence?.taskId} runId={data.generatedFromRunId}
              status={generatedStatus} providerTaskStatus={data.generatedDetails?.taskEvidence?.status}
              recoveryAction={data.generatedRecoveryAction}
              context={{ connection: data.generatedConnectionName, supplier: data.generatedSupplier, modelGroup: data.generatedGroup, model: data.generatedModel, taskEvidence: data.generatedDetails?.taskEvidence }} /> : null}
            {!generatedProblem && taskOutcomeNote(generatedStatus, data.generatedDetails?.taskEvidence, data.generatedRecoveryAction) ? (
              <small className="generated-result-attention-note">
                {taskOutcomeNote(generatedStatus, data.generatedDetails?.taskEvidence, data.generatedRecoveryAction)}
              </small>
            ) : null}
            {generatedNeedsAttention && data.generatedPendingRequestId ? <button type="button" className="generated-result-retry nodrag nopan" onClick={(event) => {event.stopPropagation();data.onReconcileTask?.();}}>核对任务</button> : null}
            {generatedNeedsAttention && data.generatedProvider === "cli" && data.onCancelTask ? <button type="button" className="generated-result-retry nodrag nopan" disabled={cancelling} title="停止本地跟踪后，请到网站核对任务是否完成" onClick={async event => { event.stopPropagation(); setCancelling(true); try { await data.onCancelTask?.(); } finally { setCancelling(false); } }}>{cancelling ? "正在处理" : "停止跟踪"}</button> : null}
            {generatedFailed && !completedGeneratedResult && data.onRegenerate ? (
              <button
                className={`generated-result-retry ${styles.secondaryRetry} nodrag nopan`}
                type="button"
                aria-label={`再次运行 ${data.label}，原地替换失败结果`}
                title="重新生成会发起新的请求，并可能产生新的费用"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  data.onRegenerate?.();
                }}
              >
                <RotateCcw size={11} /> 重新生成
              </button>
            ) : null}
            {generatedProblem ? <details className={`${resultStyles.sourceDetails} nodrag nopan nowheel`} onClick={event => event.stopPropagation()}>
              <summary>来源与任务</summary>
              <ResultInformation nodeId={id} data={data} asset={inputAsset} />
              <TaskEvidence request={{ supplier: data.generatedSupplier, connectionName: data.generatedConnectionName, modelGroup: data.generatedGroup }} evidence={data.generatedDetails?.taskEvidence} />
            </details> : null}
            {generatedRecoveryAvailable && data.onRecoverResult ? (
              <button
                className="generated-result-retry nodrag nopan"
                type="button"
                disabled={recoveringResult}
                aria-label={`${data.generatedRecoveryAction === "resume_poll" ? "恢复查询" : "取回"} ${data.label} 的现有任务`}
                title={
                  data.generatedRecoveryAction === "resume_poll"
                    ? "继续查询现有供应商任务，不会重新提交生成；原任务扣费以供应商账单为准"
                    : "只下载和保存已有结果，不会重新提交生成；原任务扣费以供应商账单为准"
                }
                onPointerDown={(event) => event.stopPropagation()}
                onClick={async (event) => {
                  event.stopPropagation();
                  setRecoveringResult(true);
                  try {
                    await data.onRecoverResult?.();
                  } finally {
                    setRecoveringResult(false);
                  }
                }}
              >
                <RotateCcw
                  className={recoveringResult ? "spin" : ""}
                  size={11}
                />{" "}
                {recoveringResult
                  ? data.generatedRecoveryAction === "resume_poll"
                    ? "查询中"
                    : "正在下载已有结果"
                  : data.generatedRecoveryAction === "resume_poll"
                    ? "恢复查询"
                    : "取回已有结果"}
              </button>
            ) : null}
          </div>
        ) : data.assetKind === "video" &&
          inputPreviewUrl &&
          !fakeResult ? (
          <video
            src={inputPreviewUrl}
            controls={selected}
            muted={!selected}
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => {
              const { videoWidth, videoHeight } = event.currentTarget;
              if (videoWidth > 0 && videoHeight > 0)
                data.onMediaAspectRatio?.(videoWidth / videoHeight);
            }}
          />
        ) : data.assetKind === "audio" && inputPreviewUrl ? (
          <div className={`${musicStyles.result} nodrag nopan nowheel`}><Music size={28} /><audio src={inputPreviewUrl} controls preload="metadata" aria-label={inputAsset?.name ?? "生成音乐"} onLoadedMetadata={event => { if (data.assetId && Number.isFinite(event.currentTarget.duration)) data.onLinkedAssetDuration?.(data.assetId, event.currentTarget.duration); }} /></div>
        ) : data.assetKind === "image" &&
          inputPreviewUrl &&
          !fakeResult ? (
          <AssetPreviewImage
            assetId={data.assetId}
            src={inputPreviewUrl}
            alt={inputAsset?.name ?? data.label}
            failureHint="图片为空、损坏或无法读取，请查看任务详情"
            title="双击或按 Enter、空格查看原图"
            className={styles.previewTrigger}
            data-result-preview-trigger={previewableImage || undefined}
            role={previewableImage ? "button" : undefined}
            tabIndex={previewableImage ? 0 : undefined}
            aria-label={previewableImage ? `查看 ${data.label} 原图` : undefined}
            onKeyDown={event => {
              if (!previewableImage || event.target !== event.currentTarget || event.defaultPrevented || event.repeat ||
                  event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
                  (event.key !== "Enter" && event.key !== " ")) return;
              event.preventDefault();
              event.stopPropagation();
              openImagePreview(event.currentTarget);
            }}
            draggable={false}
            decoding="async"
            style={{ transform: `scale(${mediaZoom})` }}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } =
                event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0)
                data.onMediaAspectRatio?.(
                  naturalWidth / naturalHeight,
                );
            }}
          />
        ) : (
          <span>
            {data.assetKind === "video" ? "视频结果" : data.assetKind === "audio" ? "音乐结果" : "图片结果"}
          </span>
        )}
        {recoveredGeneratedMedia ? (
          <span
            className={`status-label ${completedGeneratedResult ? "succeeded" : generatedStatus}`}
            style={{ position: "absolute", top: 8, left: 8 }}
            title="已保存结果可查看，原运行状态仍保留在历史中"
          >
            已取回 · {completedGeneratedResult ? "生成成功" : generatedCancelled ? "原运行已取消" : generatedFailed ? "原运行失败" : "原运行待处理"}
          </span>
        ) : null}
        {generatedProvenance &&
        hasArchivedGeneratedMedia &&
        inputPreviewUrl ? (
          <ResultInformation nodeId={id} data={data} asset={inputAsset} overlay />
        ) : null}
      </div>
      <button
          className="generated-result-delete nodrag nopan"
          type="button"
          aria-label={`删除 ${data.label} 节点`}
          title={generatedPending ? "移出画布，任务继续，完成后可在历史中查看" : "移出画布，保留历史结果"}
          onClick={(event) => {
            event.stopPropagation();
            data.onDelete?.();
          }}
        >
          <X size={13} />
        </button>
    </div>
  );
}
