"use client";
import type { ComponentProps, ReactNode } from "react";
import { Segmented } from "../../../components/ui/Segmented";
import { ChangedText } from "../../../ui/ChangedText";
import { resolutionPriceParts, resolutionPriceUnitNote } from "./resolution-price-presentation";

/** Share the heading line with the unit. Exact tariffs remain in the tooltips. */
export function ResolutionSegments({ heading, compactPrices = false, ...props }: ComponentProps<typeof Segmented> & {
  heading: ReactNode; compactPrices?: boolean;
}) {
  if (!compactPrices) return <><div className="parameter-dimensions-heading">{heading}</div><Segmented {...props} /></>;
  const prices = props.options.map(option => resolutionPriceParts(typeof option.detail === "string" ? option.detail : undefined));
  const hasPrice = prices.some(price => price.unit !== null);
  return <div className="resolution-segments" data-price-range={prices.some(price => price.amount.includes("–")) || undefined}>
    <div className="parameter-dimensions-heading">
      {heading}
      {hasPrice && <small className="resolution-price-unit">{resolutionPriceUnitNote(props.options.map((option, index) => ({
        label: String(option.value), unit: prices[index]!.unit,
      })))}</small>}
    </div>
    <Segmented {...props} options={props.options.map((option, index) => ({ ...option,
      detail: hasPrice ? <ChangedText value={prices[index]!.amount} className="node-quote-value" /> : undefined,
      title: [option.title, typeof option.detail === "string" && option.detail !== "—" ? option.detail : undefined].filter(Boolean).join(" · ") || undefined }))} />
  </div>;
}
