import type { ModelDescriptor } from "./contracts.js";

type QuoteModel = Pick<ModelDescriptor, "pricing" | "metadata"> & Partial<Pick<ModelDescriptor, "id">>;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const resolution = (value: unknown) => String(value ?? "").toUpperCase().replace(/^(\d+)$/u, "$1P");

/** /pricing-video-metrics.js distinguishes an input surcharge from two
 * alternative output tariffs. An empty array signifies a missing rate. */
export function langframeInputVideoRates(model: QuoteModel | undefined) {
  const metadata = model?.metadata, raw = metadata?.rawParams;
  if (metadata?.langframeCatalog !== true || !record(raw) ||
      !["input-plus-output", "request-plus-input"].includes(String(raw.videoSecondsBilling))) return;
  const combined = raw.videoSecondsBilling === "input-plus-output";
  const pricing = model?.pricing;
  if (!model?.id || model.id !== raw.name || model.id !== metadata.langframeCallName ||
      pricing?.sourceUrl !== metadata.langframeCatalogUrl ||
      !/^https:\/\/(?:www\.)?vipprompt\.cn\/api\/relay\/groups\?stats=1$/u.test(pricing?.sourceUrl ?? "") ||
      pricing?.currency !== "CNY" || pricing.billingUnit !== (combined ? "second" : "request") ||
      !Array.isArray(raw.resolutions)) return [];
  const rates = combined ? raw.secPrices : raw.referenceVideoSecPrices;
  if (!record(rates)) return [];
  const declared = new Set(raw.resolutions.map(resolution));
  const entries = Object.entries(rates).flatMap(([key, value]) => {
    const tier = resolution(key);
    if (!declared.has(tier) || !["number", "string"].includes(typeof value) ||
        !Number.isFinite(Number(value)) || Number(value) <= 0) return [];
    return [{ resolution: tier, rate: Number(value) }];
  });
  return new Set(entries.map(entry => entry.resolution)).size === entries.length ? entries : [];
}

export function quoteLangframeInputVideo(model: QuoteModel, parameters: Readonly<Record<string, unknown>>):
  { applies: boolean; complete: boolean; currency?: string; additionalAmount?: number } | undefined {
  const rates = langframeInputVideoRates(model);
  if (!rates) return;
  const present = parameters.has_reference_video ?? parameters.hasReferenceVideo;
  const seconds = parameters.reference_video_seconds;
  const unknown = { applies: true, complete: false, currency: "CNY" };
  if (parameters.has_reference_video !== undefined && parameters.hasReferenceVideo !== undefined &&
      parameters.has_reference_video !== parameters.hasReferenceVideo) return unknown;
  if (present === false && (seconds === undefined || seconds === 0) &&
      ![parameters.video_urls, parameters.reference_videos].some(value => Array.isArray(value) && value.length))
    return { applies: false, complete: true, additionalAmount: 0 };
  const rate = rates.find(entry => entry.resolution === resolution(parameters.resolution))?.rate;
  if (present !== true || typeof seconds !== "number" || seconds <= 0 || !rate || !Number.isFinite(rate * seconds)) return unknown;
  return { applies: true, complete: true, currency: "CNY", additionalAmount: Number((rate * seconds).toPrecision(12)) };
}
