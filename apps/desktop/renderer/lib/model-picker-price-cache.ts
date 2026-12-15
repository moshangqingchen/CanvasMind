import type { ModelDescriptor } from "@super-canvas/providers";
import { modelPickerPriceData } from "./model-picker-data";

/** One canvas presentation pass only; discard on every new graph/catalog render.
 * The plain-text tariff parser's complete input is the resolved descriptor,
 * including its pricing, parameters, operation evidence and provider metadata.
 * Do not key by model ID or reuse this for parameter-dependent run quotations.
 */
export function createModelPickerPriceDataCache(compute = modelPickerPriceData) {
  const prices = new WeakMap<ModelDescriptor, string>();
  return (model: ModelDescriptor | null | undefined): string => {
    if (!model) return compute(model);
    const cached = prices.get(model);
    if (cached !== undefined) return cached;
    const value = compute(model);
    prices.set(model, value);
    return value;
  };
}
