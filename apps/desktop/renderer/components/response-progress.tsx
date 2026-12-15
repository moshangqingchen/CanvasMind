import type { ProviderTransfer } from "@super-canvas/providers";
import { pendingGeneratedResultLabel, queueLabels } from "../lib/pending-run-reconciliation";
import { responseProgress, type TaskProgress } from "../lib/response-progress";
import styles from "./response-progress.module.css";

export function GenerationProgress({ percent, multiple }: { percent?: number; multiple?: boolean }) {
  if (percent === undefined || !Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  return <span className={`${styles.meter} ${styles.generation}`} data-provider-progress={percent}>
    <span className={styles.stats}>
      <span>{multiple && "其中一个节点 · "}供应商进度</span>
      <span className={styles.percent}>{percent}%</span>
    </span>
    <progress aria-label="供应商生成进度" max={100} value={percent} />
  </span>;
}

export function ResponseProgress({ transfer, multiple }: { transfer: ProviderTransfer; multiple?: boolean }) {
  const { amount, speed, percent, idleSeconds } = responseProgress(transfer);
  return <span className={styles.meter}>
    <span className={styles.stats} aria-live="off" title="按供应商响应数据计算，速率取最近 5 秒内的平均值">
      <span>{multiple && "其中一个节点 · "}已接收 {amount}</span>
      {percent !== undefined && <span>{percent}%</span>}
      <span>{speed}</span>
    </span>
    {percent !== undefined && <progress aria-label="响应接收进度" max={100} value={percent} />}
    {idleSeconds !== undefined && <span className={styles.warning} role="status">
      已 {idleSeconds} 秒未收到新数据，仍在等待原请求
    </span>}
  </span>;
}

export function TaskProgressSummary({ progress }: { progress: TaskProgress }) {
  if ("percent" in progress) return <GenerationProgress percent={progress.percent} multiple={progress.multiple} />;
  if ("phase" in progress) return <span className={styles.meter}>
    {pendingGeneratedResultLabel(progress.phase === "archiving" ? "archiving" : "running", progress.phase)}
  </span>;
  return "queue" in progress ? <span className={styles.meter}>{queueLabels[progress.queue]}</span>
    : <ResponseProgress transfer={progress.transfer} multiple={progress.multiple} />;
}
