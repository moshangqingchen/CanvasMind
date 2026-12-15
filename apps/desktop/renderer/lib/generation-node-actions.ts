import type { ModelDescriptor } from "@super-canvas/providers";
import type { CanvasNode } from "../components/types";
import { cliOperationForNode } from "./cli-input-ports";
import type { indexOperationInputs } from "./generation-operation-inputs";
import { parameterDescriptorsForValues } from "./model-parameters";
import { missingParameterHint, missingRequiredParameters } from "./node-parameter-quote";
import type { NodeConfigRunScope } from "./node-config-interaction";

/** Keyboard, retry and multi-node submissions can bypass a mounted settings panel.
 * Validate the operation the graph will run, including planned upstream outputs. */
export function generationParameterProblem(node: CanvasNode, model: ModelDescriptor | null | undefined,
  inputs: ReturnType<typeof indexOperationInputs>): string | null {
  const { nodeType, provider, parameters = {} } = node.data;
  if (!model || provider === "cli" || (nodeType !== "image-generation" && nodeType !== "video-generation")) return null;
  const operation = cliOperationForNode(nodeType, inputs.hasImage(node));
  const hasReferenceVideo = nodeType === "video-generation" && inputs.hasVideo(node);
  const effective = nodeType === "video-generation" ? {
    ...model, parameters: parameterDescriptorsForValues(nodeType, provider ?? "fake", model, parameters, operation, { hasReferenceVideo }),
  } : model;
  return missingParameterHint(missingRequiredParameters(effective, parameters, operation)) || null;
}

interface GenerationNodeRunOptions {
  connectionAvailable: boolean;
  maskProblem: string | null;
  operationProblem?: string | null;
  parameterProblem?: string;
  running: boolean;
  nodeType: string;
  onRun?: () => void;
  onRunDownstream?: () => void;
}

/** The node toolbar and parameter footer share the same guard and entry point. */
export function createGenerationNodeRunAction({
  connectionAvailable,
  maskProblem,
  operationProblem,
  parameterProblem,
  running,
  nodeType,
  onRun,
  onRunDownstream,
}: GenerationNodeRunOptions) {
  const prerequisite = operationProblem || maskProblem || (!connectionAvailable && "当前 API 连接不可用");
  const disabled = Boolean(prerequisite || parameterProblem);
  return {
    disabled,
    blockedByParameters: !prerequisite && Boolean(parameterProblem),
    title: prerequisite || parameterProblem ||
      (running ? "创建新的独立任务，当前任务继续生成（Ctrl+Enter）" : "运行节点（Ctrl+Enter）"),
    label: running ? nodeType === "image-generation" ? "再生成一张" : "再生成一个" : "运行",
    run(scope: NodeConfigRunScope = "node", beforeRun?: () => void) {
      if (disabled) return;
      beforeRun?.();
      (scope === "downstream" ? onRunDownstream : onRun)?.();
    },
  };
}
