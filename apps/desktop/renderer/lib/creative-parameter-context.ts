import { useEffect, useRef, useState } from "react";
import type { ModelDescriptor } from "@super-canvas/providers";
import { getImageEditingCapabilities } from "@super-canvas/providers/image-editing-capabilities";
import type { CreativeReference } from "../components/creative-composer";
import type { CanvasNodeData } from "../components/types";
import type { CanvasModelSearchCandidate } from "./canvas-model-search";
import type { ProviderConnectionView } from "./client-api";
import { cliOperationForNode } from "./cli-input-ports";
import { miaowuPriceContext } from "./miaowu-price-context";
import { secureOmni12PriceContext } from "./secure-omni12-price-context";
import { parameterDescriptorsForValues } from "./model-parameters";
import { operationProblem } from "./generation-operation-presentation";
import { imageCapabilityRequestError } from "./image-capability-request";
import { createNodeParameterQuote, missingParameterHint, type NodeParameterQuote } from "./node-parameter-quote";
import { nodeParameterSummary } from "./parameter-display";

export interface CreativeParameterContext {
  key: string;
  nodeType: CanvasModelSearchCandidate["nodeType"];
  connection: ProviderConnectionView;
  model: ModelDescriptor;
  candidates: readonly CanvasModelSearchCandidate[];
  parameters: Record<string, unknown>;
  qualityMode?: CanvasNodeData["qualityMode"];
}

function referenceKind(reference: CreativeReference) {
  return reference.kind === "asset" ? reference.asset.kind : reference.file.type.split("/")[0];
}

/** Read original local media metadata only. An unknown input duration remains unquoted. */
export function useCreativeReferenceDurations(references: readonly CreativeReference[]) {
  const [durations, setDurations] = useState<ReadonlyMap<CreativeReference, number>>(() => new Map());
  const known = useRef(new WeakMap<CreativeReference, number>());
  useEffect(() => {
    const videos = references.filter(reference => referenceKind(reference) === "video");
    let active = true;
    const cleanups: (() => void)[] = [];
    const result = new Map<CreativeReference, number>();
    const reads = videos.map(reference => new Promise<void>(resolve => {
      const cached = known.current.get(reference);
      if (cached !== undefined) { result.set(reference, cached); resolve(); return; }
      const media = document.createElement("video");
      const url = reference.kind === "file" ? URL.createObjectURL(reference.file) : undefined;
      const finish = () => {
        window.clearTimeout(timer);
        media.onerror = null;
        media.onloadedmetadata = null;
        media.removeAttribute("src");
        media.load();
        if (url) URL.revokeObjectURL(url);
        resolve();
      };
      const timer = window.setTimeout(finish, 10000);
      cleanups.push(() => { if (media.hasAttribute("src")) finish(); });
      media.preload = "metadata";
      media.onloadedmetadata = () => {
        if (Number.isFinite(media.duration) && media.duration > 0) {
          result.set(reference, media.duration);
          known.current.set(reference, media.duration);
        }
        finish();
      };
      media.onerror = finish;
      media.src = reference.kind === "asset" ? `/api/assets/${encodeURIComponent(reference.asset.id)}/content` : url!;
    }));
    void Promise.all(reads).then(() => {
      if (!active) return;
      // Images and rearranging the same videos need no second quote render.
      setDurations(previous => previous.size === result.size &&
        [...result].every(([reference, seconds]) => previous.get(reference) === seconds) ? previous : result);
    });
    return () => {
      active = false;
      cleanups.forEach(cleanup => cleanup());
    };
  }, [references]);
  return durations;
}

/** The composer, parameter dialog and repeat action must never present a unit rate as a total. */
export function creativeQuoteDisplay(quote: NodeParameterQuote) {
  const missingHint = missingParameterHint(quote.missingParameters ?? []);
  const reference = quote.displayCost === "—" && !!quote.referencePrice;
  return {
    missingHint,
    priceLabel: reference ? "费率参考" : "预计费用",
    priceText: reference ? quote.referencePrice! : quote.displayCost,
    referenceHint: reference && !missingHint ? quote.referenceHint : undefined,
  };
}

export function creativeParameterPreview(context: CreativeParameterContext, parameters: Record<string, unknown>,
  references: readonly CreativeReference[], prompt: string, durations?: ReadonlyMap<CreativeReference, number>) {
  const { nodeType, model, connection } = context;
  const assets = references.map((ref, index) => ({ id: String(index), kind: referenceKind(ref) }));
  const seconds: Record<string, number> = {};
  references.forEach((ref, index) => {
    const duration = durations?.get(ref);
    if (duration !== undefined) seconds[String(index)] = duration;
  });
  const hasImage = assets.some(asset => asset.kind === "image");
  const hasReferenceVideo = assets.some(asset => asset.kind === "video");
  const operation = cliOperationForNode(nodeType, hasImage);
  const editing = nodeType === "image-generation"
    ? getImageEditingCapabilities(connection, model.id, parameters, hasImage ? "image.edit" : "image.generate") : undefined;
  const priceModel = nodeType === "video-generation" ? { ...model,
    parameters: parameterDescriptorsForValues(nodeType, connection.provider, model, parameters, undefined, { hasReferenceVideo }),
  } : model;
  const cangyuanReferenceTariff = model.pricing?.sourceUrl === "https://ai.cangyuansuanli.cn/api/pricing" &&
    ["sd21-seedance-2.5-2", "sd23-seedance-2.5-slow"].includes(model.id);
  const linkedVideos = assets.filter(asset => asset.kind === "video").length;
  const inlineVideos = Array.isArray(parameters.reference_videos) ? parameters.reference_videos.length : 0;
  const priceParameters = { ...parameters, prompt,
    has_reference_video: hasReferenceVideo, has_reference_image: hasImage, has_reference_audio: assets.some(asset => asset.kind === "audio"),
    ...miaowuPriceContext(model, parameters, assets, seconds), ...secureOmni12PriceContext(model, assets, seconds),
    ...(cangyuanReferenceTariff ? {
      has_reference_video: Boolean(inlineVideos || linkedVideos),
      reference_video_count: inlineVideos && linkedVideos ? undefined : inlineVideos || linkedVideos,
    } : {}),
  };
  // Some video providers use video.generate for both text and reference inputs.
  const priceOperation = nodeType === "image-generation" || model.operations.includes(operation) ? operation
    : model.operations.length === 1 ? model.operations[0] : undefined;
  const quote = createNodeParameterQuote(priceModel, priceParameters, priceOperation);
  const problem = operationProblem(nodeType, hasImage, model)
    ?? (nodeType === "image-generation" ? imageCapabilityRequestError(model, parameters) : null);
  return { operation, hasImage, problem, transparentSupported: editing?.transparent === true, transparency: editing?.transparency,
    hasReferenceVideo, quote, ...creativeQuoteDisplay(quote),
    summary: nodeParameterSummary(nodeType, model, parameters) };
}
