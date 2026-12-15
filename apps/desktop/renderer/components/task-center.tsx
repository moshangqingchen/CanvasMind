"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CircleAlert,
  Clock3,
  Download,
  ExternalLink,
  Pin,
  RefreshCw,
  X,
} from "lucide-react";
import { emptyTaskCenterState, TaskCenterReader } from "../lib/task-center-client";
import type { TaskHistoryFilter } from "../lib/task-center-data";
import { localizeRunError } from "../lib/error-localization";
import { runErrorTechnicalTitle } from "../lib/run-error-diagnostics";
import { taskOutcomeLabel, taskOutcomeNote } from "../lib/task-evidence";
import { TaskEvidence } from "./task-evidence";
import { pendingQueue, queueLabels } from "../lib/pending-run-reconciliation";
import { generationPercent, taskProgressLabel } from "../lib/response-progress";
import { GenerationProgress, ResponseProgress, TaskProgressSummary } from "./response-progress";
import { FailureDiagnosis } from "./failure-diagnosis";
import { resultElapsed } from "../lib/result-provenance";
import { downloadBlob } from "../lib/blob-download";
import { useDialogFocus } from "./use-dialog-focus";
import "./task-center.css";
import { VirtualList } from "./virtual-list";
import type { RunSnapshot } from "./types";

function TaskDetails({ title, className = "", children, expanded, onExpanded }: { title: ReactNode; className?: string; children: ReactNode; expanded: boolean; onExpanded: (value: boolean) => void }) {
  return <details className={`history-errors ${className}`} open={expanded} onToggle={event => onExpanded(event.currentTarget.open)}>
    <summary className={className.includes("failure") ? "history-error" : undefined}>{title}</summary>
    {expanded ? children : null}
  </details>;
}
interface ModalProps {
  open: boolean;
  onClose: () => void;
}
const statusLabels: Record<string, string> = {
  blocked: "等待上游",
  queued: "排队中",
  submitting: "正在提交",
  running: "生成中",
  archiving: "保存结果",
  succeeded: "已完成",
  failed: "失败",
  cancel_requested: "取消中",
  cancelled: "已取消",
  needs_attention: "需要处理",
};
const phaseLabels: Record<string, string> = {
  cloud_queued: "云端排队",
  waiting_provider: "等待供应商",
  generating: "供应商生成",
  receiving: "接收结果",
  cloud_saving: "云端保存",
  downloading: "下载结果",
};

function nodeProgressLabel(node: RunSnapshot["nodes"][number]) {
  const phase = node.request?.submissionPhase;
  const queue = pendingQueue(node.status, phase, node.taskEvidence?.status);
  if (queue) return queueLabels[queue];
  const label = taskOutcomeLabel(node.status, node.taskEvidence, node.recoveryAction, node.outputAssetIds.length > 0)
    ?? statusLabels[node.status] ?? node.status;
  if (!phase || ["succeeded", "failed", "cancelled", "needs_attention"].includes(node.status)) return label;
  return `${label} · ${phaseLabels[phase] ?? phase}`;
}

export function RunHistoryModal({
  open,
  onClose,
  canvasId,
  onReuseAsset,
  onResumeRun,
  onRecoverOutputs,
}: ModalProps & {
  canvasId: string | null;
  onReuseAsset: (assetId: string) => void;
  onResumeRun: (runId: string) => Promise<void>;
  onRecoverOutputs: (runId: string) => Promise<void>;
}) {
  const [history, setHistory] = useState(emptyTaskCenterState);
  const { items: runs, busy, loadError, loaded, counts } = history;
  const reader = useRef<TaskCenterReader | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);
  const [filter, setFilter] = useState<TaskHistoryFilter>("all");
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const setDetailsExpanded = (id: string, value: boolean) => setExpanded(current => {
    if (current.has(id) === value) return current;
    const next = new Set(current);
    if (value) next.add(id); else next.delete(id);
    return next;
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useDialogFocus(open, onClose);
  const reload = async () => { await reader.current?.refresh(); };
  useEffect(() => { const timer = setTimeout(() => setSettledQuery(query), 250); return () => clearTimeout(timer); }, [query]);
  useEffect(() => {
    if (!open || !canvasId) return;
    const session = new TaskCenterReader({ canvasId, filter, query: settledQuery }, setHistory);
    reader.current = session;
    const visibility = () => session.setVisible(!document.hidden);
    const focus = () => { if (!document.hidden) void session.refresh(); };
    if (document.hidden) visibility(); else void session.refresh();
    document.addEventListener("visibilitychange", visibility); window.addEventListener("focus", focus);
    window.addEventListener("super-canvas:task-history-changed", focus);
    return () => {
      session.dispose(); if (reader.current === session) reader.current = null;
      document.removeEventListener("visibilitychange", visibility); window.removeEventListener("focus", focus);
      window.removeEventListener("super-canvas:task-history-changed", focus);
    };
  }, [open, canvasId, filter, settledQuery]);
  useEffect(() => { reader.current?.watchDetails([...new Set([...expanded].map(key => key.slice(0, key.lastIndexOf(":"))))]); }, [expanded, history.items]);
  const visibleRuns = runs;
  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="modal-window history-modal"
        role="dialog"
        aria-modal="true"
        aria-label="运行历史"
        tabIndex={-1}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          const typing = (event.target as HTMLElement).closest("input,textarea,[contenteditable=true]");
          if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") || (event.key === "/" && !typing)) {
            event.preventDefault(); event.stopPropagation(); searchRef.current?.focus();
          }
        }}
      >
        <header className="modal-head">
          <div className="task-heading">
            <span className="task-heading-icon" aria-hidden="true"><Clock3 size={22} strokeWidth={1.75} /></span>
            <div><span className="eyebrow">生成记录</span><h2>任务中心</h2></div>
          </div>
          <div className="modal-head-actions">
            <button
              className="icon-button"
              type="button"
              onClick={() => void reload()}
              aria-label="刷新"
              title="刷新任务"
            >
              <RefreshCw className={busy ? "spin" : ""} size={16} />
            </button>
            <button
              className="icon-button"
              type="button"
              onClick={onClose}
              aria-label="关闭"
              title="关闭（Esc）"
            >
              <X size={17} />
            </button>
          </div>
        </header>
        <div className="library-filter-row">
          <div className="task-tabs" role="tablist" aria-label="任务状态">
            {([['all', '全部'], ['active', '进行中'], ['attention', '需要处理'], ['succeeded', '已完成']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}>{label} <span>{counts[id]}</span></button>)}
          </div>
          <input ref={searchRef} className="task-search" aria-label="搜索任务" placeholder="搜索型号、任务或错误…" maxLength={200} value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <div className="task-content">
          {loadError ? (
            <div className="modal-message history-load-error" role="alert">
              <CircleAlert size={15} />
              <span>{loadError}</span>
              <button
                className="button small"
                type="button"
                onClick={() => void reload()}
                disabled={busy}
              >
                <RefreshCw className={busy ? "spin" : ""} size={12} />
                重试
              </button>
            </div>
          ) : null}
          {actionError ? (
            <div className="modal-message history-load-error" role="alert">
              <CircleAlert size={15} />
              <span>{actionError}</span>
              <button
                className="icon-button"
                type="button"
                aria-label="关闭任务操作提示"
                title="关闭任务操作提示"
                onClick={() => setActionError(null)}
              >
                <X size={15} />
              </button>
            </div>
          ) : null}
          {!loaded && !loadError ? <div className="task-skeleton" role="status" aria-label="正在读取任务"><i /><i /><i /></div> : visibleRuns.length === 0 && !loadError ? (
            <div className="empty-state">
              <Clock3 size={24} />
              <span>{counts.all ? "当前筛选没有任务" : "还没有运行记录"}</span>
            </div>
          ) : visibleRuns.length > 0 ? (
            <VirtualList items={visibleRuns} itemKey={item => item.run.id} label="任务列表" className="history-list" estimatedHeight={180} resetKey={`${filter}:${settledQuery}`} renderItem={(item) => {
              const { run } = item;
              const snapshot = history.details[run.id];
              const nodes = snapshot?.nodes ?? [];
              const outputAssetIds = snapshot ? [...new Set(nodes.flatMap(node => node.outputAssetIds))] : item.outputAssetIds;
              const firstError = item.firstError;
              const errorSummary = firstError ? localizeRunError(firstError.errorJson, { status: firstError.status, provider: firstError.provider, supplier: firstError.supplier, providerTaskStatus: firstError.providerTaskStatus })?.message : undefined;
              const detailStatus = !snapshot ? <div className="task-detail-state" role={history.detailErrors[run.id] ? "alert" : "status"}>
                {history.detailErrors[run.id] || "正在读取任务详情…"}
                {history.detailErrors[run.id] && <button type="button" className="button ghost small" onClick={() => void reader.current?.ensureDetails(run.id)}>重试读取详情</button>}
              </div> : null;
              const nodeErrors = nodes.filter((node) =>
                Boolean(node.errorJson?.message) || ["failed", "needs_attention"].includes(node.status),
              );
              // The preview endpoint accepts images only; unknown and non-image results keep a neutral tile.
              const outputPreviewId = item.previewAssetId;
              const completedNodes = item.completedCount;
              const completion = item.nodeCount ? completedNodes / item.nodeCount * 100 : 0;
              return (
                <article className="history-row" key={run.id} data-run-id={run.id} data-status={run.status}>
                  <span className={`history-status ${run.status}`} aria-hidden="true" />
                  <div className="task-preview">
                  {outputPreviewId ? <img className="task-thumbnail" src={`/api/assets/${encodeURIComponent(outputPreviewId)}/preview?size=160`} alt="" loading="lazy" decoding="async" /> : <span className="task-thumbnail task-thumbnail-empty"><Clock3 size={18} /></span>}
                    <svg className="task-progress-ring" viewBox="0 0 24 24" role="img" aria-label={`${completedNodes} / ${item.nodeCount} 个节点已完成`}>
                      <circle className="task-progress-track" cx="12" cy="12" r="9" />
                      <circle className="task-progress-value" cx="12" cy="12" r="9" pathLength="100" strokeDasharray={`${completion} 100`} />
                    </svg>
                  </div>
                  <div className="history-main">
                    <strong>
                      {run.scope === "all"
                        ? "整张画布"
                        : run.scope === "downstream"
                          ? "运行下游"
                          : "运行当前节点"}
                    </strong>
                    <span className="task-model" title={item.models.join(" · ")}>{item.models.join(" · ") || "—"}{item.modelCount > item.models.length ? ` 等 ${item.modelCount} 个型号` : ""}</span>
                    <small>
                      {new Date(run.createdAt).toLocaleString("zh-CN")} ·{" "}
                      {completedNodes}
                      /{item.nodeCount} 节点完成
                    </small>
                    <small>
                      已用时{" "}
                      {resultElapsed(
                        run.createdAt,
                        [
                          "succeeded",
                          "failed",
                          "cancelled",
                          "needs_attention",
                        ].includes(run.status)
                          ? run.updatedAt
                          : new Date().toISOString(),
                      )}{" "}
                      · 最近更新{" "}
                      {run.updatedAt
                        ? new Date(run.updatedAt).toLocaleTimeString("zh-CN")
                        : "未记录"}
                    </small>
                    {item.progress && (!snapshot || !expanded.has(`${run.id}:progress`)) && <TaskProgressSummary progress={item.progress} />}
                    <TaskDetails title="查看任务进度" expanded={expanded.has(`${run.id}:progress`)} onExpanded={value => setDetailsExpanded(`${run.id}:progress`, value)}>
                      {detailStatus}
                      <ul className="history-error-list task-progress">
                        {nodes.map((node) => (
                          <li key={node.id}>
                            <strong>
                              {node.request?.model ?? node.nodeId}
                            </strong>
                            <span>{nodeProgressLabel(node)}</span>
                            {node.request?.transfer ? <ResponseProgress transfer={node.request.transfer} />
                              : <GenerationProgress percent={generationPercent(node)} />}
                            {node.request?.provider ? <TaskEvidence request={node.request} evidence={node.taskEvidence} /> : null}
                            {!node.errorJson && taskOutcomeNote(node.status, node.taskEvidence, node.recoveryAction, node.outputAssetIds.length > 0) ? <small>{taskOutcomeNote(node.status, node.taskEvidence, node.recoveryAction, node.outputAssetIds.length > 0)}</small> : null}
                            {node.request?.submissionTimeline?.map(
                              (entry, index) => (
                                <small key={index}>
                                  {new Date(entry.at).toLocaleTimeString(
                                    "zh-CN",
                                  )}{" "}
                                  · {phaseLabels[entry.phase] ?? entry.phase}
                                </small>
                              ),
                            )}
                            {node.updatedAt && (
                              <small>
                                更新于{" "}
                                {new Date(node.updatedAt).toLocaleString(
                                  "zh-CN",
                                )}
                              </small>
                            )}
                          </li>
                        ))}
                      </ul>
                    </TaskDetails>
                    <button
                      className="button ghost small"
                      type="button"
                      disabled={history.pendingDetails.includes(run.id)}
                      onClick={async () => {
                        const detailSnapshot = await reader.current?.ensureDetails(run.id);
                        if (!detailSnapshot) { setActionError(reader.current?.state.detailErrors[run.id] || "任务详情尚未读取，请重试导出"); return; }
                        const diagnostic = {
                          exportedAt: new Date().toISOString(),
                          run: detailSnapshot.run,
                          nodes: detailSnapshot.nodes.map((node) => ({
                            id: node.id,
                            nodeId: node.nodeId,
                            status: node.status,
                            updatedAt: node.updatedAt,
                            outputAssetIds: node.outputAssetIds,
                            recoveryAction: node.recoveryAction,
                            error: localizeRunError(node.errorJson, { provider: node.request?.provider, supplier: node.request?.supplier, status: node.status, providerTaskStatus: node.taskEvidence?.status }),
                            model: node.request?.model,
                            supplier: node.request?.supplier,
                            connectionName: node.request?.connectionName,
                            modelGroup: node.request?.modelGroup,
                            taskEvidence: node.taskEvidence,
                            phase: node.request?.submissionPhase,
                            timeline: node.request?.submissionTimeline,
                          })),
                        };
                        downloadBlob(
                          new Blob([JSON.stringify(diagnostic, null, 2)], {
                            type: "application/json",
                          }),
                          `task-${run.id}.json`,
                        );
                      }}
                    >
                      <Download size={12} /> 导出诊断信息
                    </button>
                    {item.errorCount > 0 ? (
                      <TaskDetails className="task-failure" expanded={expanded.has(`${run.id}:failure`)} onExpanded={value => setDetailsExpanded(`${run.id}:failure`, value)} title={<><span className="task-error-summary" title={errorSummary}>{errorSummary ?? `${item.errorCount} 个节点需要处理`}</span><span>查看原因</span></>}>
                        {detailStatus}
                        <ul className="history-error-list">
                          {nodeErrors.map((node) => {
                            const localized = localizeRunError(node.errorJson, { provider: node.request?.provider, supplier: node.request?.supplier, status: node.status, providerTaskStatus: node.taskEvidence?.status });
                            return (
                              <li key={node.id}>
                                <strong>{node.nodeId}</strong>
                                <div className="history-error-detail">
                                  <FailureDiagnosis error={localized} rawError={node.errorJson} providerTaskId={node.taskEvidence?.taskId} status={node.status} providerTaskStatus={node.taskEvidence?.status} recoveryAction={node.recoveryAction} resultRecovered={node.outputAssetIds.length > 0} />
                                  {localized?.actionUrl ? (
                                    <a
                                      href={localized.actionUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      <ExternalLink size={10} />
                                      {localized.actionLabel ?? "供应商官网"}
                                    </a>
                                  ) : null}
                                  <details>
                                    <summary>{runErrorTechnicalTitle(localized)}</summary>
                                    <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(localized, null, 2)}</pre>
                                    <button type="button" className="button ghost small" onClick={(event) => {
                                      const button = event.currentTarget;
                                      void navigator.clipboard.writeText(JSON.stringify({ error: localized, runId: run.id, nodeId: node.nodeId, taskEvidence: node.taskEvidence }, null, 2))
                                        .then(() => { button.textContent = "已复制"; })
                                        .catch(() => { button.textContent = "复制失败，请手动选择"; });
                                    }}>复制错误详情</button>
                                  </details>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </TaskDetails>
                    ) : null}
                    {outputAssetIds.length > 0 ? (
                      <div className="history-output-actions">
                        {outputAssetIds.map((assetId, index) => (
                          <button
                            className="button ghost small"
                            type="button"
                            key={assetId}
                            onClick={() => {
                              onReuseAsset(assetId);
                              onClose();
                            }}
                            title="固定为画布素材输入"
                          >
                            <Pin size={11} /> 固定输出 {index + 1}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {!snapshot && item.outputCount > outputAssetIds.length && <button type="button" className="button ghost small" onClick={() => setDetailsExpanded(`${run.id}:progress`, true)}>查看全部 {item.outputCount} 个输出</button>}
                    {run.canRecoverOutputs ? (
                      <div className="history-output-actions">
                        <button
                          className="button small"
                          type="button"
                          disabled={
                            busy || resumingId !== null || recoveringId !== null
                          }
                          title="取回供应商已返回的图片，不重新生成"
                          onClick={async () => {
                            setActionError(null);
                            setRecoveringId(run.id);
                            try {
                              await onRecoverOutputs(run.id);
                              await reload();
                            } catch (error) {
                              setActionError(
                                error instanceof Error
                                  ? error.message
                                  : "取回已有图片失败",
                              );
                            } finally {
                              setRecoveringId(null);
                            }
                          }}
                        >
                          <RefreshCw
                            className={recoveringId === run.id ? "spin" : ""}
                            size={11}
                          />
                          {recoveringId === run.id
                            ? "正在取回"
                            : "取回已有图片"}
                        </button>
                      </div>
                    ) : run.status === "failed" ||
                      run.status === "needs_attention" ? (
                      <div className="history-output-actions">
                        {run.canResume ? (
                          <button
                            className="button small"
                            type="button"
                            disabled={
                              busy ||
                              resumingId !== null ||
                              recoveringId !== null
                            }
                            onClick={async () => {
                              setActionError(null);
                              setResumingId(run.id);
                              try {
                                await onResumeRun(run.id);
                                await reload();
                              } catch (error) {
                                setActionError(
                                  error instanceof Error
                                    ? error.message
                                    : "任务恢复失败",
                                );
                              } finally {
                                setResumingId(null);
                              }
                            }}
                          >
                            <RefreshCw
                              className={resumingId === run.id ? "spin" : ""}
                              size={11}
                            />
                            {resumingId === run.id ? "恢复中" : "恢复任务"}
                          </button>
                        ) : (
                          <span className="history-resume-blocked">
                            无法自动恢复，请先核对供应商任务与扣费记录
                          </span>
                        )}
                      </div>
                    ) : null}
                  </div>
                  <span className={`status-label ${run.status}`}>
                    {taskProgressLabel(item.progress) ?? statusLabels[run.status] ?? run.status}
                  </span>
                </article>
              );
            }} />
          ) : null}
          {loaded && <footer className="task-history-pagination">
            <span>已载入 {runs.length} 条任务</span>
            {history.nextCursor && <button type="button" className="button small" disabled={busy || history.loadingMore} onClick={() => void reader.current?.loadMore()}>{history.loadingMore ? "正在读取…" : "加载更早的任务"}</button>}
          </footer>}
        </div>
      </section>
    </div>
  );
}
