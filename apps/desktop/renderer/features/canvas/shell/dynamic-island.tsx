"use client";

import { memo, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, Check, ChevronDown, CircleAlert } from "lucide-react";
import { activeIslandStatuses, failedIslandStatuses, islandElapsed, islandProblemSummary, islandTaskLabels, islandTaskTransition, islandKnownProgress, islandCompletedDuration, islandCostText, type IslandSaveState, type IslandTask } from "../../../lib/dynamic-island";
import styles from "./dynamic-island.module.css";
import { AssetDownloadStatus } from "../preview/asset-download-status";
import { useAssetDownloadStore, assetDownloadLabel, latestAssetDownload } from "../../../lib/asset-download-status";

const saveLabels: Record<IslandSaveState, string> = {
  saved: "已保存", pending: "待保存", saving: "保存中…", error: "保存失败 · 查看", conflict: "保存冲突 · 查看",
};

/** Its clock and transient feedback stay local: elapsed time never rerenders the canvas. */
export const DynamicIsland = memo(function DynamicIsland({ tasks, ready, saveState, submitting, onTask, onTaskCenter, onSaveIssue }: {
  tasks: readonly IslandTask[];
  ready: boolean;
  saveState: IslandSaveState;
  submitting: boolean;
  onTask: (task: IslandTask) => void;
  onTaskCenter: () => void;
  onSaveIssue: () => void;
}) {
  const [open, setOpen] = useState(false);
  const download = useAssetDownloadStore(latestAssetDownload);
  const [downloadFeedback, setDownloadFeedback] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [completedTasks, setCompletedTasks] = useState<IslandTask[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const manual = useRef(false);
  const previous = useRef(tasks);
  const initialized = useRef(false);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const completedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const contentId = useId();
  const active = tasks.filter(task => activeIslandStatuses.has(task.status));
  const problems = tasks.filter(task => failedIslandStatuses.has(task.status));
  const failed = problems.some(task => task.status === "failed");
  const displayTasks = [...active, ...problems];
  const running = active.length > 0 || submitting;
  const saveIssue = saveState === "error" || saveState === "conflict";
  const status = saveIssue ? "save-error" : running ? "running" : failed ? "failed" : problems.length ? "attention" : completed ? "complete" : saveState === "saved" ? "saved" : "saving";
  const completionDuration = islandCompletedDuration(completedTasks);
  const summary = saveIssue ? saveLabels[saveState] : running ? active.length === 1 ? `${islandTaskLabels[active[0]!.status] ?? "生成中"} · ${active[0]!.model ?? active[0]!.title}` : active.length ? `${active.length} 个任务生成中` : "任务提交中…" : download && downloadFeedback ? assetDownloadLabel(download) : islandProblemSummary(problems) ?? (completed ? `完成${completionDuration ? ` · 用时 ${completionDuration}` : ""}` : saveLabels[saveState]);
  const elapsed = running ? islandElapsed(active, now) : undefined;
  // Each supplier reports its own task. Parallel tasks have no shared denominator.
  const progress = active.length === 1 ? islandKnownProgress(active) : undefined;
  const cost = completed && !running ? islandCostText(completedTasks) : undefined;

  useEffect(() => {
    if (!download) return;
    clearTimeout(autoTimer.current);
    setDownloadFeedback(true);
    setOpen(true);
    const feedbackTimer = setTimeout(() => setDownloadFeedback(false), 3600);
    autoTimer.current = setTimeout(() => {
      if (manual.current || root.current?.contains(document.activeElement)) return;
      setOpen(false);
    }, 3600);
    return () => clearTimeout(feedbackTimer);
  }, [download]);

  useEffect(() => {
    const changed = () => {
      const active = !document.hidden && document.hasFocus();
      setVisible(active);
      // Resume from the original task timestamp, not a paused visual counter.
      if (active) setNow(Date.now());
    };
    changed();
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("focus", changed);
    window.addEventListener("blur", changed);
    return () => {
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("focus", changed);
      window.removeEventListener("blur", changed);
    };
  }, []);
  useEffect(() => {
    if (!running || !visible) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running, visible]);
  useEffect(() => {
    if (!ready) {
      initialized.current = false;
      previous.current = tasks;
      return;
    }
    // Loading an existing canvas is not a new task-start event.
    if (!initialized.current) {
      initialized.current = true;
      previous.current = tasks;
      return;
    }
    const transition = islandTaskTransition(previous.current, tasks);
    const old = new Map(previous.current.map(task => [task.id, task.status]));
    previous.current = tasks;
    if (!transition.started && !transition.completed) return;
    if (transition.completed) {
      clearTimeout(completedTimer.current);
      // Status transitions are external task events; this is bounded feedback, not derived canvas state.
      setCompleted(true);
      setCompletedTasks(tasks.filter(task => task.status === "succeeded" && (activeIslandStatuses.has(old.get(task.id) ?? "") || old.get(task.id) === "awaiting_result")));
      completedTimer.current = setTimeout(() => setCompleted(false), 3600);
    }
    if (!manual.current && !document.hidden) {
      clearTimeout(autoTimer.current);
      setOpen(true);
      autoTimer.current = setTimeout(() => {
        if (manual.current) return;
        // Keyboard users may enter an automatically opened task list. Never
        // hide the control they are operating when its feedback timeout ends.
        if (root.current?.contains(document.activeElement)) { manual.current = true; return; }
        setOpen(false);
      }, 1500);
    }
  }, [tasks, ready]);
  useEffect(() => () => { clearTimeout(autoTimer.current); clearTimeout(completedTimer.current); }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        manual.current = false; clearTimeout(autoTimer.current); setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if ([...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]')].some(dialog => dialog.getClientRects().length)) return;
      event.preventDefault(); event.stopPropagation();
      manual.current = false; clearTimeout(autoTimer.current); setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [open]);
  const close = () => {
    manual.current = false; clearTimeout(autoTimer.current); setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return <div ref={root} className={styles.island} data-dynamic-island data-canvas-island="command" data-open={open} data-status={status} data-paused={!visible} style={{ "--island-expanded-height": `${Math.min(420, 84 + (displayTasks.length ? Math.min(displayTasks.length, 4) * 46 : 36) + (saveIssue ? 30 : 0) + (download ? 90 : 0))}px` } as CSSProperties}>
    <button ref={trigger} className={styles.summary} type="button" aria-label={`任务与保存状态：${summary}${progress === undefined ? "" : `，供应商进度 ${progress}%`}`} title="任务与保存状态 · 点击展开" aria-expanded={open} aria-controls={contentId} onClick={() => {
      clearTimeout(autoTimer.current);
      manual.current = !open; setOpen(!open);
    }}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.summaryText}>{summary}{completed && status === "complete" ? <Check size={14} aria-hidden="true" /> : null}</span>
      {progress !== undefined && <span className={styles.percent}>{progress}%</span>}
      {running ? <span className={styles.summaryProgress} role="progressbar" aria-label="生成进度" aria-valuemin={progress === undefined ? undefined : 0} aria-valuemax={progress === undefined ? undefined : 100} aria-valuenow={progress} data-indeterminate={progress === undefined}><i style={progress === undefined ? undefined : { width: `${progress}%` }} /></span> : null}
      {elapsed ? <span className={styles.elapsed} aria-hidden="true">{elapsed}</span> : null}
      <ChevronDown className={styles.chevron} size={14} aria-hidden="true" />
    </button>
    <span className={styles.live} role="status" aria-live="polite" aria-atomic="true">{summary}</span>
    <div id={contentId} className={styles.content} hidden={!open}>
      <AssetDownloadStatus className={styles.download} />
      {cost ? <p className={styles.cost}>{cost}</p> : null}
      {saveIssue ? <button className={styles.issue} type="button" onClick={() => { close(); onSaveIssue(); }}><CircleAlert size={14} />{saveState === "conflict" ? "处理保存冲突" : "重试保存"}<ArrowUpRight size={13} /></button> : null}
      {displayTasks.length ? <ul className={styles.tasks} aria-label="画布任务">{displayTasks.map(task => <li key={task.id}>
        <button type="button" className={styles.task} data-task-status={task.status} onClick={() => { close(); onTask(task); }} title={`${task.title} · ${islandTaskLabels[task.status] ?? task.status} · 定位节点`}>
          <span className={styles.taskName}>{task.title}</span><span className={styles.taskState}>
            {islandTaskLabels[task.status] ?? task.status}{task.progress !== undefined && ` · ${task.progress}%`}
          </span>
          {activeIslandStatuses.has(task.status) ? <span className={styles.progress} role="progressbar"
            aria-label={`${task.title}，${islandTaskLabels[task.status] ?? "进行中"}`} aria-valuenow={task.progress}
            data-indeterminate={task.progress === undefined}>
            <i style={task.progress === undefined ? undefined : { width: `${task.progress}%` }} />
          </span> : null}
        </button>
      </li>)}</ul> : <p className={styles.empty}>{completed ? "这一轮创作已完成" : submitting ? "正在提交，请稍候" : saveIssue ? "修改仍保留在当前画布中" : "画布已就绪，开始下一次创作吧"}</p>}
      <button className={styles.centerLink} type="button" onClick={() => { close(); onTaskCenter(); }}>打开任务中心<ArrowUpRight size={12} /></button>
    </div>
  </div>;
});
