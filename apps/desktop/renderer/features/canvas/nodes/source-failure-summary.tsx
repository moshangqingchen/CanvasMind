"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, X } from "lucide-react";
import type { CanvasNodeData } from "../../../components/types";
import { ResultFailureFeedback } from "../../../components/result-failure-feedback";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import { localizeRunError } from "../../../lib/error-localization";
import { resultFailureFeedback } from "../../../lib/result-failure-feedback";
import styles from "./source-failure-summary.module.css";

/** One line in the source card; full evidence belongs to its exact result or this fallback. */
export function SourceFailureSummary({ data }: { data: CanvasNodeData }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const dialog = useDialogFocus(open, close);
  const error = localizeRunError(data.runError);
  const evidence = data.runFailureEvidence;
  const feedback = resultFailureFeedback(error, data.runError, evidence?.taskId, evidence);
  return <>
    <button type="button" className={`${styles.summary} nodrag nopan nowheel`} title={`${feedback.cause} 查看本次运行诊断`}
      aria-label="查看本次运行诊断" onClick={event => {
        event.stopPropagation();
        if (!data.onLocateFailureResult?.(data.runFailureIdentity ?? {})) setOpen(true);
      }}><span>{feedback.cause}</span><ArrowUpRight size={13} aria-hidden="true" /></button>
    {open && createPortal(<div className={`canvas-design ${styles.backdrop} nodrag nopan nowheel`} onPointerDown={event => {
      event.stopPropagation(); if (event.target === event.currentTarget) close();
    }} onClick={event => event.stopPropagation()}>
      <section ref={dialog} className={styles.dialog} role="dialog" aria-modal="true" aria-label="本次运行诊断" tabIndex={-1}>
        <header><h2>{data.label} · 运行诊断</h2><button type="button" aria-label="关闭运行诊断" onClick={close}><X size={16} /></button></header>
        <ResultFailureFeedback error={error} rawError={data.runError} status={data.status}
          runId={data.runFailureIdentity?.runId} taskId={evidence?.taskId} providerTaskStatus={evidence?.providerTaskStatus}
          recoveryAction={evidence?.recoveryAction} />
      </section>
    </div>, document.body)}
  </>;
}
