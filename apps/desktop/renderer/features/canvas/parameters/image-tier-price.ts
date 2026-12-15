import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import { createNodeParameterQuote } from "../../../lib/node-parameter-quote";
import { modelPriceSummary } from "../../../lib/model-display";
import { modelPickerPriceLabelData } from "../../../lib/model-picker-data";

/** Reuse the validated request's selected conditions, then format its unit tariff, never its total. */
export function imageTierUnitPrice(model: ModelDescriptor, parameters: Readonly<Record<string, unknown>>, operation?: ProviderOperation): string {
  const quote = createNodeParameterQuote(model, parameters, operation);
  if (!quote.estimate || !quote.model) return quote.unitPriceRange ?? quote.historicalUnitPrice ?? "—";
  return modelPickerPriceLabelData(modelPriceSummary(quote.model, quote.estimate.parameters, operation));
}
