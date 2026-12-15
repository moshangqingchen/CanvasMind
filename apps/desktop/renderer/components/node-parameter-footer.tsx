"use client";

import { LoaderCircle, Play } from "lucide-react";
import type { createGenerationNodeRunAction } from "../lib/generation-node-actions";
import type { NodeParameterQuote } from "../lib/node-parameter-quote";
import { ChangedText } from "../ui/ChangedText";
import styles from "./node-parameter-footer.module.css";

export function NodeParameterFooter({ label, quote, summary, runAction, beforeRun, reasonId, noticeId, imageLayout = false, running = false, hasResult = false }: {
  label: string;
  quote?: NodeParameterQuote;
  summary: string;
  runAction: ReturnType<typeof createGenerationNodeRunAction>;
  beforeRun: () => void;
  reasonId: string;
  /** The detailed fact already appears once above the controls. */
  noticeId?: string;
  imageLayout?: boolean;
  running?: boolean;
  hasResult?: boolean;
}) {
  const reference = quote?.displayCost === "—" ? quote.referencePrice : undefined;
  return <footer className="node-config-footer" data-layout={imageLayout ? "image" : undefined} aria-label="本次运行">
    <div className="node-config-footer-main">
      <div className="node-config-footer-quote" data-reference-rate={reference ? true : undefined}>
        <span>{reference ? "费率参考" : "本次预计"}</span>
        <strong data-testid={reference ? "param-panel-reference-price" : "param-panel-total-price"}
          title={reference ? quote?.referenceHint : undefined} aria-live="polite">
          <ChangedText value={reference ?? quote?.displayCost ?? "—"} className="node-quote-value" />
        </strong>
        {summary && <small>{summary}</small>}
      </div>
      <button className="node-config-run" type="button" aria-label={`运行 ${label} 节点`}
        title={runAction.disabled ? runAction.title : running ? "任务正在生成，可使用下方入口创建独立任务" : runAction.title} disabled={runAction.disabled || running}
        aria-busy={running || undefined}
        aria-describedby={runAction.disabled ? noticeId ?? reasonId : undefined}
        onPointerDown={beforeRun}
        onClick={event => { event.stopPropagation(); runAction.run("node", beforeRun); }}>
        {running && <span className="node-config-run-progress" aria-hidden="true" />}
        {running ? <LoaderCircle size={16} className={styles.runningIcon} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}<span>{running ? "生成中" : hasResult ? imageLayout ? "再生成一张" : "再生成一个" : "运行"}</span>
      </button>
    </div>
    {running && <button className="node-config-run-secondary" type="button" aria-label={`为 ${label} 另建独立任务`}
      title={runAction.disabled ? runAction.title : "创建新的独立任务，当前任务继续生成"} disabled={runAction.disabled}
      aria-describedby={runAction.disabled ? noticeId ?? reasonId : undefined} onPointerDown={beforeRun}
      onClick={event => { event.stopPropagation(); runAction.run("node", beforeRun); }}>另建独立任务</button>}
    {runAction.disabled && !noticeId && <small className="node-config-run-reason" id={reasonId} role="status">{runAction.title}</small>}
  </footer>;
}
