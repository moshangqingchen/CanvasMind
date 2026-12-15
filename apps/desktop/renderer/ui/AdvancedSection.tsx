"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import styles from "./controls.module.css";

export interface AdvancedSectionProps {
  summary: ReactNode;
  /** Stable reason identity, supplied by the parameter owner; absent means no attention. */
  attentionKey?: string | number | null;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  onOpenChange?: (open: boolean) => void;
}

/** A new non-default/error reason opens once. Manual collapse lasts for that
 * reason, and hidden fields stay mounted so their drafts and selection survive. */
export function AdvancedSection({ summary, attentionKey, defaultOpen, children, className = "",
  ariaLabel, onOpenChange }: AdvancedSectionProps) {
  const needsAttention = attentionKey !== undefined && attentionKey !== null && attentionKey !== "";
  const [state, setState] = useState(() => ({ attentionKey, open: defaultOpen ?? needsAttention }));
  let open = state.open;
  if (state.attentionKey !== attentionKey) {
    open = needsAttention ? true : state.open;
    setState({ attentionKey, open });
  }
  const id = useId();
  return <section className={`${styles.advanced} ${className}`} data-attention={needsAttention || undefined}>
    <button type="button" className={styles.advancedTrigger} aria-label={ariaLabel}
      aria-expanded={open} aria-controls={id} onClick={() => {
        setState({ attentionKey, open: !open }); onOpenChange?.(!open);
      }}>
      <span>{summary}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id={id} className={styles.advancedContent} hidden={!open} inert={!open}>{children}</div>
  </section>;
}
