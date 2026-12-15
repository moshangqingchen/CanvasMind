import type { ModelDescriptor } from "@super-canvas/providers";
import { quoteMiaowuInputVideo } from "@super-canvas/providers/miaowu-input-video-pricing";
import { langframeInputVideoRates } from "@super-canvas/providers/langframe-catalog";

export function miaowuInputVideoRates(model: ModelDescriptor | null | undefined): { label: string; amount: string; sourceUrl?: string; checkedAt?: string }[] {
  const langframe = langframeInputVideoRates(model ?? undefined);
  if (langframe) return langframe.map(({ resolution, rate }) => ({ label: `另计参考视频 · ${resolution}`,
    amount: `${rate} CNY / 输入秒`, sourceUrl: model?.pricing?.sourceUrl, checkedAt: model?.pricing?.checkedAt }));
  const value = model?.metadata?.miaowuInputVideoPricing;
  if (!model || !value || typeof value !== "object") return [];
  const contract = value as Record<string, unknown>;
  if (!Array.isArray(contract.rules)) return [];
  return contract.rules.flatMap(rule => {
    if (!rule || typeof rule !== "object") return [];
    const resolution = (rule as Record<string, unknown>).resolution;
    const quote = quoteMiaowuInputVideo(model, { has_reference_video: true, reference_video_seconds: 1, resolution });
    return quote.complete && quote.applies ? [{ label: `另计参考视频 · ${typeof resolution === "string" ? resolution : "其他分辨率"}`,
      amount: `${quote.rate} ${quote.currency} / 输入秒`, sourceUrl: typeof contract.sourceUrl === "string" ? contract.sourceUrl : undefined,
      checkedAt: typeof contract.checkedAt === "string" ? contract.checkedAt : undefined }] : [];
  });
}

/** Preview-only facts from original linked media; never save these as user parameters. */
export function miaowuPriceContext(model: ModelDescriptor | undefined, parameters: Readonly<Record<string, unknown>>,
  assets: readonly { id: string; kind: string }[] | undefined, durations: Readonly<Record<string, number>> | undefined): Record<string, unknown> {
  if (!model?.metadata?.miaowuInputVideoPricing && !isChentuCombinedVideoQuote(model) && !isCangyuanCombinedVideoQuote(model) &&
      !langframeInputVideoRates(model)) return {};
  const videos = assets?.filter(asset => asset.kind === "video");
  const inline = parameters.video_urls ?? parameters.reference_videos;
  const inlinePresent = Array.isArray(inline) && inline.length > 0;
  if (!videos?.length) return { has_reference_video: inlinePresent ? true : assets ? false : parameters.has_reference_video,
    reference_video_seconds: undefined };
  const seconds = videos.map(asset => durations?.[asset.id]);
  const complete = !inlinePresent && seconds.every(value => typeof value === "number" && Number.isFinite(value) && value > 0);
  return { has_reference_video: true, reference_video_seconds: complete ? seconds.reduce<number>((sum, value) => sum + value!, 0) : undefined };
}

export function isChentuCombinedVideoQuote(model: ModelDescriptor | undefined): boolean {
  return (model?.id === "happywan-官" || model?.id === "happywan-线路4") && model.metadata?.chentuCombinedVideoSeconds === true &&
    model.metadata?.billingIncludesInputDuration === true && model.pricing?.sourceUrl === "https://tu.988236.xyz/api/pricing";
}

export function isCangyuanCombinedVideoQuote(model: ModelDescriptor | undefined): boolean {
  return model?.id === "happywan-TE-s" && model.metadata?.billingIncludesInputDuration === true &&
    model.pricing?.billingUnit === "second" &&
    ["https://ai.cangyuansuanli.cn/api/pricing", "https://direct-api.cangyuansuanli.cn/api/pricing"].includes(model.pricing.sourceUrl ?? "");
}

export function chentuCombinedBillingSeconds(parameters: Readonly<Record<string, unknown>>): number | undefined {
  const values = [parameters.duration, parameters.seconds, parameters.duration_seconds]
    .filter(value => value !== undefined).map(value => typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value);
  const output = values[0];
  if (typeof output !== "number" || !Number.isSafeInteger(output) || output <= 0 || values.some(value => value !== output)) return undefined;
  const input = parameters.reference_video_seconds;
  if (parameters.has_reference_video === false && ![parameters.video_urls, parameters.reference_videos].some(value => Array.isArray(value) && value.length > 0))
    return input === undefined || input === 0 ? output : undefined;
  return parameters.has_reference_video === true && typeof input === "number" && Number.isFinite(input) && input > 0 ? output + input : undefined;
}
