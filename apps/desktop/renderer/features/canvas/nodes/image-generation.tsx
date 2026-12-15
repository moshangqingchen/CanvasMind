"use client";
import type { ReactNode, Ref } from "react";
import { Play, X } from "lucide-react";
import type { CanvasNodeData } from "../../../components/types";
import type { createGenerationNodeRunAction } from "../../../lib/generation-node-actions";
import { isNodeConfigRunChord, promptEditorRunShortcutScope } from "../../../lib/node-config-interaction";

/** Shared compact generation body; prompt, material and mask semantics stay owned by their existing controllers. */
export function ImageGenerationCard({ data, prompt, linkedAssets, materialAction, mask, legacyPanel, runAction, beforeRun, selectNode,
  openConfiguration, triggerRef, connectionName, modelName, unitPrice, summary }: {
  data: CanvasNodeData;
  prompt: ReactNode;
  linkedAssets: ReactNode;
  materialAction?: ReactNode;
  mask?: ReactNode;
  legacyPanel?: ReactNode;
  runAction: ReturnType<typeof createGenerationNodeRunAction>;
  beforeRun: () => void;
  selectNode: (event?: { ctrlKey: boolean; metaKey: boolean }) => void;
  openConfiguration: (trigger: HTMLElement | null) => void;
  triggerRef?: Ref<HTMLButtonElement>;
  connectionName: string;
  modelName: string;
  unitPrice: string;
  summary: string;
}) {
  return <div className={`node-generation-body ${(data.linkedAssets?.length ?? 0) > 0 ? "has-linked-assets" : ""}`}>
    {legacyPanel}
    <div className="node-generation-content">
    {(Boolean(data.linkedAssets?.length) || materialAction || mask) && <div className="node-generation-material-section">
      {(Boolean(data.linkedAssets?.length) || materialAction) && <div className="node-generation-materials">{linkedAssets}{materialAction}</div>}
      {mask}
    </div>}
    <div className="node-inline-editor nodrag nowheel nopan" onPointerDownCapture={selectNode}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (isNodeConfigRunChord(event.nativeEvent)) {
          const scope = promptEditorRunShortcutScope(event.nativeEvent);
          event.preventDefault();
          if (scope) runAction.run(scope, beforeRun);
        }
      }}>{prompt}</div>
    </div>
    <div className="node-inline-toolbar nodrag nowheel nopan" onPointerDown={event => { event.stopPropagation(); selectNode(event); }}>
      <button className="node-config-summary" ref={triggerRef} type="button" aria-label={`打开 ${data.label} 模型与参数`}
        aria-haspopup="dialog" title={`${connectionName} · ${modelName}${unitPrice !== "—" ? ` · ${unitPrice}` : ""} · ${summary || "使用 API 默认参数"}`}
        onPointerDown={event => event.stopPropagation()} onClick={event => {
          event.stopPropagation(); selectNode(event); openConfiguration(event.currentTarget);
        }}>
        <span className="node-config-avatar" aria-hidden="true">{Array.from(connectionName.trim())[0] || "模"}</span>
        <span className="node-config-copy"><strong>{modelName}</strong>
          {runAction.blockedByParameters && <small>{runAction.title}</small>}
          {unitPrice !== "—" && <small className="node-model-price">{unitPrice}</small>}
        </span>
      </button>
      <button className="node-delete-button" type="button" aria-label={`删除 ${data.label} 节点`} title="删除节点（Delete）"
        onClick={event => { event.stopPropagation(); data.onDelete?.(); }}><X size={12} /></button>
      <span className="node-toolbar-divider" aria-hidden="true" />
      <button className="node-run-button" type="button" aria-label={`运行 ${data.label} 节点`} title={runAction.title}
        disabled={runAction.disabled} onPointerDown={beforeRun}
        onClick={event => { event.stopPropagation(); runAction.run("node", beforeRun); }}><Play size={12} /><span>{runAction.label}</span></button>
    </div>
  </div>;
}
