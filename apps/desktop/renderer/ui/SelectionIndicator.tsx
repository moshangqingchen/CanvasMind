"use client";
import { useLayoutEffect, useRef, type RefObject } from "react";
import styles from "./selection-indicator.module.css";

/** A visual follower only. The original buttons retain focus, roles and events. */
export function SelectionIndicator({ containerRef, activeKey, selector = '[aria-selected="true"], [aria-checked="true"], [aria-pressed="true"]' }: {
  containerRef: RefObject<HTMLElement | null>; activeKey: string | number; selector?: string;
}) {
  const indicator = useRef<HTMLSpanElement>(null);
  const previous = useRef<{ key: string | number; left: number; top: number; width: number; height: number; visible: boolean } | null>(null);
  useLayoutEffect(() => {
    const marker = indicator.current;
    // Child layout effects can run before the parent's host ref is attached.
    // Every consumer mounts this marker directly inside its measured container;
    // use that committed DOM relationship on the first layout, without a timer.
    const container = containerRef.current ?? marker?.parentElement;
    if (!container || !marker || marker.parentElement !== container) return;
    const measure = () => {
      const selected = container.querySelector<HTMLElement>(selector);
      if (!selected || !selected.getClientRects().length) {
        marker.hidden = true;
        if (previous.current) previous.current.visible = false;
        return;
      }
      const next = { key: activeKey, left: selected.offsetLeft, top: selected.offsetTop,
        width: selected.offsetWidth, height: selected.offsetHeight, visible: true };
      const old = previous.current;
      if (old?.visible && !marker.hidden && old.key === next.key && old.left === next.left && old.top === next.top &&
        old.width === next.width && old.height === next.height) return;
      // Opening/revealing or resizing is placement, not a user selection change.
      marker.style.transition = old?.visible && !marker.hidden && old.key !== activeKey ? "" : "none";
      marker.hidden = false;
      // Selected controls are direct children of this positioned container.
      // Layout coordinates ignore entrance scale transforms; both the marker
      // and control then scroll/transform together without freezing a scaled box.
      marker.style.width = `${selected.offsetWidth}px`;
      marker.style.height = `${selected.offsetHeight}px`;
      marker.style.transform = `translate(${selected.offsetLeft}px,${selected.offsetTop}px)`;
      previous.current = next;
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(container);
    const selected = container.querySelector<HTMLElement>(selector);
    if (selected) resize.observe(selected);
    return () => resize.disconnect();
  }, [activeKey, containerRef, selector]);
  return <span ref={indicator} className={styles.indicator} data-selection-indicator aria-hidden="true" />;
}
