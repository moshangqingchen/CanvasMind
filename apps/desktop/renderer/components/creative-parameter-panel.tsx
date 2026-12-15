"use client";

import { Check, ReceiptText, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import type { CanvasModelSearchCandidate } from "../lib/canvas-model-search";
import type { CreativeParameterContext, creativeParameterPreview } from "../lib/creative-parameter-context";
import { ModelPriceDetails } from "./model-price-details";
import { NodeParameterFields } from "../features/canvas/parameters/parameter-fields";
import "../ui/canvas-theme.css";
import "../features/canvas/parameters/parameters.css";
import { applyImageResolutionModelSelection } from "../features/canvas/parameters/image-resolution-action";
import { modelInventoryIdentity } from "../features/models/inventory-identity";
import { Disclosure } from "./ui/Disclosure";
import styles from "./creative-parameter-panel.module.css";

interface Props {
  context?: CreativeParameterContext;
  parameters?: Record<string, unknown>;
  preview?: ReturnType<typeof creativeParameterPreview>;
  routeLabel?: string;
  error?: string;
  onChange: (parameters: Record<string, unknown>) => void;
  onChoose: (candidate: CanvasModelSearchCandidate, parameters?: Record<string, unknown>) => void;
  onClose: () => void;
  onReset?: () => void;
  onRetry: () => void;
  onSettings: () => void;
}

export function CreativeParameterPanel({ context, parameters, preview, routeLabel, error,
  onChange, onChoose, onClose, onReset, onRetry, onSettings }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingValues = useRef<Record<string, unknown> | undefined>(undefined);
  const titleId = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  const peers = context?.candidates;
  const models = useMemo(() => peers?.map(item => item.model) ?? [], [peers]);
  const connectionIdentity = context && modelInventoryIdentity(context.connection);
  function change(values: Record<string, unknown>) {
    pendingValues.current = values;
    onChange(values);
  }
  function finishFieldEdit() {
    const active = document.activeElement;
    if ((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && dialog.current?.contains(active)) active.blur();
  }
  function close() {
    finishFieldEdit();
    onClose();
  }
  return createPortal(<dialog ref={dialog} data-composer-popup aria-labelledby={titleId} className={styles.dialog}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }}>
    <header className={styles.heading}>
      <span className={styles.icon}><SlidersHorizontal size={19} aria-hidden="true"/></span><h2 id={titleId}>模型参数</h2>
      {onReset && <button type="button" className={styles.reset} onClick={() => {
        finishFieldEdit();
        onReset();
      }}><RotateCcw size={13}/>恢复默认</button>}
      <button type="button" onClick={close} aria-label="关闭模型参数"><X size={18}/></button>
    </header>
    {context && preview && parameters ? <>
      <div className={styles.identity}>
        <strong title={context.model.id}>{context.model.id}</strong>
        {routeLabel && <span>{routeLabel}</span>}
      </div>
      <div className={styles.scroll} key={context.key}>
        <div className="canvas-editor canvas-design">
          <section className="node-config-parameter-section" aria-label="输出参数">
            <NodeParameterFields panelPresentation normalizeAutomatically={false} nodeId={titleId} nodeType={context.nodeType}
              provider={context.connection.provider} model={context.model} parameters={parameters} onChange={change}
              models={models} connectionIdentity={connectionIdentity}
              onResolutionModelChange={selection => {
                pendingValues.current = parameters;
                applyImageResolutionModelSelection(selection, {
                  finishEdits: finishFieldEdit,
                  readCurrent: () => ({ connectionIdentity: connectionIdentity!, provider: context.connection.provider, models,
                    currentModelId: context.model.id, parameters: pendingValues.current ?? parameters, operation: preview.operation }),
                  commit: update => {
                    const peer = peers?.find(item => item.model.id === update.model);
                    if (peer) onChoose(peer, update.parameters);
                  },
                });
              }}
              hasReferenceVideo={preview.hasReferenceVideo} operation={preview.operation}
              transparentSupported={preview.transparentSupported} transparency={preview.transparency} showAdvanced={false}/>
          </section>
          <Disclosure className={styles.priceDetails} label={<><ReceiptText size={16} aria-hidden="true"/>价格明细</>}><ModelPriceDetails quote={preview.quote}/></Disclosure>
        </div>
      </div>
    </> : <div className={styles.status} role={error ? "alert" : "status"}>
      {error ?? "正在读取当前型号的参数…"}
      {error && <button type="button" onClick={onRetry}>重新读取</button>}
    </div>}
    <footer className={styles.footer}>
      {preview && <div role="group" aria-label="当前参数报价" aria-live="polite">
        {(!preview.missingHint || preview.priceText !== "—") && <><small>{preview.priceLabel}</small><b>{preview.priceText}</b></>}
        {preview.missingHint ? <small className={styles.missing}>{preview.missingHint}</small>
          : preview.referenceHint && <small>{preview.referenceHint}</small>}
      </div>}
      <button type="button" onClick={() => { finishFieldEdit(); onSettings(); }}>模型配置</button>
      <button type="button" className={styles.done} onClick={close}><Check size={16} aria-hidden="true"/>完成</button>
    </footer>
  </dialog>, document.body);
}
