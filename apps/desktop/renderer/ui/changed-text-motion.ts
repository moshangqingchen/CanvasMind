/** Animate only a currently visible foreground change; the DOM already holds the final text. */
export function startChangedTextAnimation(target: HTMLElement): (() => void) | undefined {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (document.hidden || !document.hasFocus() || !target.getClientRects().length ||
      target.closest(".motion-disabled") || reducedMotion.matches) return;
  const animation = target.animate([{ transform: "translateY(3px)", opacity: .75 }, { transform: "none", opacity: 1 }],
    { duration: 240, easing: "ease-out" });
  let listening = true;
  let motionObserver: MutationObserver | undefined;
  const cleanup = () => {
    if (!listening) return;
    listening = false;
    window.removeEventListener("blur", cancel);
    document.removeEventListener("visibilitychange", visibilityChanged);
    reducedMotion.removeEventListener("change", preferenceChanged);
    animation.removeEventListener("finish", cleanup);
    animation.removeEventListener("cancel", cleanup);
    motionObserver?.disconnect();
  };
  const cancel = () => { cleanup(); animation.cancel(); };
  const visibilityChanged = () => { if (document.hidden) cancel(); };
  const preferenceChanged = () => { if (reducedMotion.matches) cancel(); };
  window.addEventListener("blur", cancel);
  document.addEventListener("visibilitychange", visibilityChanged);
  reducedMotion.addEventListener("change", preferenceChanged);
  animation.addEventListener("finish", cleanup);
  animation.addEventListener("cancel", cleanup);
  const shell = target.closest(".canvas-shell-layout");
  if (shell) {
    motionObserver = new MutationObserver(() => { if (shell.classList.contains("motion-disabled")) cancel(); });
    motionObserver.observe(shell, { attributes: true, attributeFilter: ["class"] });
  }
  return cancel;
}
