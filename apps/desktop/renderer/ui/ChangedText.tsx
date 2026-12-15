"use client";
import { useLayoutEffect, useRef } from "react";
import { startChangedTextAnimation } from "./changed-text-motion";

/** First paint is complete; only a later visible value change may transition. */
export function ChangedText({ value, className }: { value: string; className?: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  useLayoutEffect(() => {
    const changed = previous.current !== value;
    previous.current = value;
    const target = element.current;
    if (!changed || !target) return;
    return startChangedTextAnimation(target);
  }, [value]);
  return <span ref={element} className={className} data-change-only-text>{value}</span>;
}
