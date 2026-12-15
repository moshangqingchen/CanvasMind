"use client";
import { useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { X } from "lucide-react";
import { ChangedText } from "../../../ui/ChangedText";
import type { GenerationFeedback } from "./generation-feedback";

/** Shared identity/route/price/run shell; media controls own their request semantics. */
export function GenerationPanel({ identity, routes, notice, availability, children, feedback, footer, bodyRef, onClose, docked = false }: {
  identity: ReactNode;
  routes: ReactNode;
  notice?: ReactNode;
  availability?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  feedback?: GenerationFeedback | null;
  docked?: boolean;
  bodyRef?: Ref<HTMLDivElement>;
  onClose: () => void;
}) {
  const scrollBody = useRef<HTMLDivElement | null>(null);
  const scrollRegion = useRef<HTMLDivElement | null>(null);
  const scrollContent = useRef<HTMLDivElement | null>(null);
  // Forward the actual scroll element using React's ref lifecycle rather than
  // mutating a ref-valued prop from a callback. React clears it on unmount.
  useImperativeHandle(bodyRef, () => scrollBody.current!, []);
  useLayoutEffect(() => {
    const body = scrollBody.current, region = scrollRegion.current, content = scrollContent.current;
    if (!body || !region || !content) return;
    const update = () => {
      const below = body.clientHeight > 0 && body.scrollHeight - body.clientHeight - body.scrollTop > 1;
      region.dataset.moreBelow = String(below);
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(body);
    resize.observe(content);
    body.addEventListener("scroll", update, { passive: true });
    return () => { resize.disconnect(); body.removeEventListener("scroll", update); };
  }, []);
  return <>
    {!docked && <header className="node-config-header">
      <button type="button" aria-label="关闭模型与参数面板" title="关闭模型与参数面板（Esc）" onClick={onClose}><X size={14} /></button>
    </header>}
    <div className="node-config-scroll-region" ref={scrollRegion}>
      <div className="node-config-popover-body" ref={scrollBody} onFocusCapture={event => {
        // Native focus scrolling only clears the hard clip. Keep the focused
        // control and its ring above the visual fade as well, without moving
        // the outer dock or replacing its per-card scroll element.
        const body = event.currentTarget, target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const viewport = body.getBoundingClientRect(), field = target.getBoundingClientRect();
        const inset = 32;
        if (field.bottom > viewport.bottom - inset) body.scrollTop += field.bottom - viewport.bottom + inset;
        else if (field.top < viewport.top + 8) body.scrollTop += field.top - viewport.top - 8;
      }}>
        <div className="node-config-scroll-content" ref={scrollContent}>
          <div className="node-config-identity">{identity}{routes}{notice}{availability}</div>
          {children}
        </div>
      </div>
    </div>
    {feedback !== undefined && <div role="status" className="node-config-feedback" data-phase={feedback?.phase}>
      {feedback && <ChangedText value={feedback.message} />}
    </div>}
    {footer}
  </>;
}
