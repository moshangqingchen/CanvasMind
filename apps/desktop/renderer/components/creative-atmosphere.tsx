"use client";

import { memo, useEffect, useRef } from "react";
import styles from "./creative-home.module.css";

// The light is a fixed, pre-painted gradient. Only the compositor position
// changes, even when the pointer sends multiple events between two frames.
export const CreativeAtmosphere = memo(function CreativeAtmosphere({ paused }: { paused: boolean }) {
  const sky = useRef<HTMLDivElement>(null);
  const glow = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const layer = sky.current, light = glow.current, area = layer?.parentElement;
    if (!layer || !area || !light) return;
    let frame = 0, x = 0, y = 0, visible = false;
    const hide = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      light.style.opacity = "0";
    };
    const paint = () => {
      frame = 0;
      const rect = layer.getBoundingClientRect();
      if (y > rect.bottom + 80) return hide();
      light.style.transform = `translate3d(${x - rect.left}px,${y - rect.top}px,0)`;
      light.style.opacity = "1";
    };
    const move = (event: PointerEvent) => {
      if (!visible || event.pointerType === "touch" || document.documentElement.dataset.motion === "off") return;
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      layer.dataset.paused = String(!visible || paused);
      if (!visible) hide();
    }, { root: area });
    observer.observe(layer);
    if (!paused) area.addEventListener("pointermove", move, { passive: true });
    area.addEventListener("pointerleave", hide);
    area.addEventListener("scroll", hide, { passive: true });
    return () => {
      observer.disconnect();
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", hide);
      area.removeEventListener("scroll", hide);
      hide();
    };
  }, [paused]);
  return <div aria-hidden="true" ref={sky} className={styles.atmosphere}>
    <span ref={glow} className={styles.pointerLight} />
  </div>;
});
