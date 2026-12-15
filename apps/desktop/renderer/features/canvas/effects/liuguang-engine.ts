import { curvePoint, curveVisible, sampleLiuguangCurve, type Curve } from "./liuguang-geometry";
import { createLiuguangTelemetry } from "./liuguang-telemetry";
import type { LiuguangEvent, LiuguangStore } from "./liuguang-store";

type Color = readonly [number, number, number];
type CachedCurve = { source: string; path: Path2D; curve: Curve; phase: number; boost: number;
  paint?: { key: string; gradient: CanvasGradient } };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; radius: number; color: Color };
export interface LiuguangOptions { motion: boolean; visible: boolean; interactive: boolean; nodeCount: number }
const mix = (a: Color, b: Color, t: number): Color => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgba = (color: Color, alpha: number) => `rgba(${color[0]},${color[1]},${color[2]},${alpha})`;
function color(value: string, fallback: Color): Color {
  const hex = /^#([\da-f]{6})$/iu.exec(value);
  if (hex) { const n = parseInt(hex[1]!, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/u.exec(value);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : fallback;
}
function star(context: CanvasRenderingContext2D, x: number, y: number, r: number) {
  context.beginPath(); context.moveTo(x, y - r * 2);
  context.quadraticCurveTo(x, y, x + r * 2, y); context.quadraticCurveTo(x, y, x, y + r * 2);
  context.quadraticCurveTo(x, y, x - r * 2, y); context.quadraticCurveTo(x, y, x, y - r * 2); context.fill();
}

/** One imperative renderer. All per-frame state is bounded and stays outside React. */
export function createLiuguangEngine(canvas: HTMLCanvasElement, root: HTMLElement, store: LiuguangStore,
  initial: LiuguangOptions) {
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) return null;
  const shell = root.closest<HTMLElement>(".canvas-shell-layout");
  const ctx = context, telemetry = createLiuguangTelemetry(), cache = new Map<string, CachedCurve>();
  const pulses = new Map<string, number>();
  const animations = new Map<Animation, { element: Element; owner?: LiuguangEvent; finish(): void }>();
  const flashAnimations = new WeakMap<HTMLElement, Animation>();
  const pendingReveals = new Map<string, { event: LiuguangEvent; image: HTMLImageElement; cancel(): void }>();
  const cometEdges = new Map<string, number>(), paintedEdges = new Set<string>();
  let options = initial, viewport: readonly number[] = [0, 0, 1], particles: Particle[] = [];
  let width = 0, height = 0, dpr = 1, raf = 0, lastDraw = 0, lastStep = 0, dirty = true, disposed = false;
  let padding = 0, paintedViewport: readonly number[] | null = null, transformX = 0, transformY = 0, transformScale = 1;
  let viewportPanning = false, forcePaint = false;
  let focused = document.hasFocus(), hidden = document.hidden, gesture = false, quality = 0;
  let underBudget = 0, visibleEdges = 0, drawnComets = 0, drawnOrdinaryComets = 0, pausedReason = "initializing";
  let connectionPulses = 0, successBursts = 0, gradientBuilds = 0, paletteVersion = 0;
  let colors: Record<string, Color> = {}, dark = true;
  const readColors = () => {
    const style = getComputedStyle(root);
    colors = { text: color(style.getPropertyValue("--type-text").trim(), [124, 198, 255]),
      image: color(style.getPropertyValue("--type-image").trim(), [95, 224, 180]),
      video: color(style.getPropertyValue("--type-video").trim(), [255, 148, 102]),
      audio: color(style.getPropertyValue("--type-audio").trim(), [255, 184, 146]),
      accent: color(style.getPropertyValue("--accent").trim(), [174, 159, 255]),
      aqua: color(style.getPropertyValue("--accent-2").trim(), [110, 231, 249]),
      failed: color(style.getPropertyValue("--danger").trim(), [232, 110, 114]) };
    dark = style.colorScheme !== "light"; paletteVersion++; dirty = true;
  };
  const canAnimate = () => options.motion && options.interactive && focused && !hidden && quality < 3;
  const denseView = () => options.nodeCount > 80 || (viewport[2] ?? 1) < .35;
  const ordinaryCometLimit = () => denseView() ? quality > 1 ? 32 : quality ? 48 : 64 : quality ? 80 : Infinity;
  const targetFps = () => gesture ? viewportPanning && options.nodeCount > 80 ? 8 : 15
    : denseView() ? quality > 1 ? 15 : 20 : quality > 1 ? 20 : 30;
  const revealIsCurrent = (event: LiuguangEvent, image?: HTMLImageElement) => {
    const node = store.nodes.get(event.id);
    return Boolean(node && node.status === "succeeded" && node.resultKey === event.resultKey && node.element === event.element &&
      node.element?.isConnected && (!image || node.element.contains(image)));
  };
  const cancelAnimation = (animation: Animation) => {
    const entry = animations.get(animation);
    animation.cancel(); entry?.finish(); // The browser's cancel event is asynchronous.
  };
  const pauseAnimations = () => {
    for (const pending of pendingReveals.values()) pending.cancel();
    for (const animation of animations.keys()) cancelAnimation(animation);
    animations.clear(); particles = []; pulses.clear();
  };
  const schedule = () => { if (!raf && !disposed && !hidden && focused) raf = requestAnimationFrame(frame); };
  const invalidate = () => {
    for (const pending of pendingReveals.values()) if (!revealIsCurrent(pending.event, pending.image)) pending.cancel();
    for (const [animation, entry] of animations) if (!entry.element.isConnected ||
      (entry.owner && store.nodes.get(entry.owner.id)?.element !== entry.owner.element)) cancelAnimation(animation);
    dirty = true; schedule();
  };
  const setGesture = (value: boolean) => {
    if (gesture === value) return;
    gesture = value; viewportPanning = false;
    canvas.dataset.gesture = String(value); root.dataset.liuguangGesture = String(value);
    if (shell) shell.dataset.liuguangGesture = String(value);
    invalidate();
  };
  const publishPaused = (value: string) => {
    pausedReason = value;
    if (canvas.dataset.paused !== value) canvas.dataset.paused = value;
    const paused = value === "blurred" || value === "hidden" ? value : "false";
    if (root.dataset.liuguangPaused !== paused) root.dataset.liuguangPaused = paused;
  };
  const animate = (element: Element, keyframes: Keyframe[], duration: number, onFinish?: () => void, owner?: LiuguangEvent) => {
    const animation = element.animate(keyframes, { duration, easing: "cubic-bezier(.2,.8,.2,1)" });
    const finish = () => { if (animations.delete(animation)) onFinish?.(); };
    animations.set(animation, { element, owner, finish }); animation.onfinish = animation.oncancel = finish;
    return animation;
  };
  const revealResult = (event: LiuguangEvent) => {
    if (!canAnimate() || !revealIsCurrent(event)) return;
    const element = event.element;
    if (!element?.isConnected) return;
    const rect = element.getBoundingClientRect(), bounds = root.getBoundingClientRect();
    if (rect.right < bounds.left || rect.left > bounds.right || rect.bottom < bounds.top || rect.top > bounds.bottom) return;
    successBursts++;
    const preview = element.querySelector<HTMLElement>(".generated-result-viewport");
    if (preview) animate(preview, [
      { clipPath: "circle(0% at 50% 55%)", filter: "blur(12px) saturate(1.5)" },
      { filter: "blur(2px) saturate(1.2)", offset: .55 }, { clipPath: "circle(100% at 50% 55%)", filter: "none" },
    ], 1100, undefined, event);
    const zoom = viewport[2] ?? 1, cx = (rect.left + rect.width / 2 - bounds.left - (viewport[0] ?? 0)) / zoom;
    const cy = (rect.top + rect.height / 2 - bounds.top - (viewport[1] ?? 0)) / zoom;
    const count = Math.min(quality ? 16 : 30, 120 - particles.length);
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2, speed = 65 + Math.random() * 110;
      particles.push({ x: cx + Math.cos(angle) * rect.width / zoom * .42, y: cy + Math.sin(angle) * rect.height / zoom * .42,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 25, life: .8 + Math.random() * .5,
        radius: 1.6 + Math.random() * 2, color: [colors.accent!, colors.aqua!, colors.video!, [255, 255, 255] as Color][i % 4]! });
    }
  };
  const prepareReveal = (event: LiuguangEvent) => {
    const element = event.element;
    if (!element) return;
    if (element.dataset.resultKind !== "image") { revealResult(event); return; }
    const image = element.querySelector<HTMLImageElement>(".generated-result-viewport img");
    if (!image) return; // A failed/removed preview has no image to reveal.
    if (image.complete && image.naturalWidth > 0) { revealResult(event); return; }
    pendingReveals.get(event.id)?.cancel();
    const cancel = () => {
      image.removeEventListener("load", ready); image.removeEventListener("error", cancel);
      if (pendingReveals.get(event.id)?.cancel === cancel) pendingReveals.delete(event.id);
    };
    const ready = () => {
      const current = revealIsCurrent(event, image) && image.complete && image.naturalWidth > 0;
      cancel(); if (current) revealResult(event); invalidate();
    };
    pendingReveals.set(event.id, { event, image, cancel });
    image.addEventListener("load", ready, { once: true }); image.addEventListener("error", cancel, { once: true });
  };
  const feedback = (event: LiuguangEvent, now: number) => {
    if (!canAnimate() || now - event.at > 1000) return;
    if (event.kind === "connect") { pulses.set(event.id, now + 720); connectionPulses++; return; }
    if (event.kind === "success") for (const edge of store.edges.values())
      if (edge.source === event.id || edge.target === event.id) pulses.set(edge.id, now + 1200);
    const element = event.element;
    if (!element?.isConnected) return;
    const rect = element.getBoundingClientRect(), bounds = root.getBoundingClientRect();
    if (rect.right < bounds.left || rect.left > bounds.right || rect.bottom < bounds.top || rect.top > bounds.bottom) return;
    const flash = element.querySelector<HTMLElement>(".node-complete-flash");
    if (flash) {
      const previous = flashAnimations.get(flash);
      if (previous) cancelAnimation(previous);
      flash.dataset.feedback = event.kind === "reveal" ? "success" : event.kind;
      flash.dataset.feedbackActive = "true";
      const animation = animate(flash, [{ opacity: .7 }, { opacity: 0 }], event.kind === "failure" ? 300 : 600, () => {
        if (flashAnimations.get(flash) !== animation) return;
        flashAnimations.delete(flash); delete flash.dataset.feedbackActive;
      }, event);
      flashAnimations.set(flash, animation);
    }
    if ((event.kind === "success" || event.kind === "reveal") && event.resultKey) prepareReveal(event);
  };
  const resize = () => {
    width = root.clientWidth; height = root.clientHeight; dpr = Math.min(2, window.devicePixelRatio || 1);
    padding = Math.min(192, Math.ceil(Math.max(width, height) * .12));
    canvas.width = Math.max(1, Math.round((width + padding * 2) * dpr));
    canvas.height = Math.max(1, Math.round((height + padding * 2) * dpr));
    canvas.style.width = `${width + padding * 2}px`; canvas.style.height = `${height + padding * 2}px`;
    canvas.style.left = `${-padding}px`; canvas.style.top = `${-padding}px`;
    canvas.style.transformOrigin = "0 0"; canvas.style.transform = "none";
    paintedViewport = null; transformX = 0; transformY = 0; transformScale = 1; forcePaint = true;
    invalidate();
  };
  const syncViewport = () => {
    if (!paintedViewport) { invalidate(); return; }
    const [x = 0, y = 0, zoom = 1] = viewport, [px = 0, py = 0, pz = 1] = paintedViewport;
    transformScale = zoom / pz;
    transformX = x - px * transformScale + padding * (1 - transformScale);
    transformY = y - py * transformScale + padding * (1 - transformScale);
    canvas.style.transform = `matrix(${transformScale},0,0,${transformScale},${transformX},${transformY})`;
    const left = -padding + transformX, top = -padding + transformY;
    const covered = left <= 0 && top <= 0 && left + (width + padding * 2) * transformScale >= width &&
      top + (height + padding * 2) * transformScale >= height;
    // Never populate the cache with fully offscreen edges. If panning exposes
    // one that was culled, paint it immediately instead of waiting for 8fps.
    let newlyVisible = false;
    for (const edge of store.edges.values()) {
      if (paintedEdges.has(edge.id)) continue;
      const curve = cache.get(edge.id)?.curve;
      if (curve && curveVisible(curve, edge.x, edge.y, viewport, width, height)) { newlyVisible = true; break; }
    }
    if (!covered || newlyVisible) forcePaint = true;
    // A static gesture needs no raster work while the cached area still covers
    // the viewport. Priority comets continue on their existing frame schedule.
    if (!gesture || !covered || newlyVisible) invalidate();
  };
  function paint(now: number) {
    const started = performance.now(), dt = lastStep ? Math.min(.05, (now - lastStep) / 1000) : 0;
    lastStep = now; drawnComets = 0; drawnOrdinaryComets = 0; visibleEdges = 0; cometEdges.clear(); paintedEdges.clear();
    for (const event of store.takeEvents()) feedback(event, now);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width + padding * 2, height + padding * 2);
    const [vx = 0, vy = 0, zoom = 1] = viewport;
    // Dense/remote views do not need hundreds of two-comet, 18-segment tails.
    const detail = Math.min(2, Math.max(quality + (denseView() ? 1 : 0), gesture ? 2 : 0));
    const ordinaryLimit = ordinaryCometLimit();
    ctx.translate(vx + padding, vy + padding); ctx.scale(zoom, zoom);
    for (const id of cache.keys()) if (!store.edges.has(id)) cache.delete(id);
    for (const [id, until] of pulses) if (until < now || !store.edges.has(id)) pulses.delete(id);
    if (options.visible) for (const edge of store.edges.values()) {
      let item = cache.get(edge.id);
      if (!item || item.source !== edge.path) {
        const curve = sampleLiuguangCurve(edge.path); if (!curve) continue;
        item = { source: edge.path, path: new Path2D(edge.path), curve, phase: item?.phase ?? Math.random(), boost: item?.boost ?? 0 };
        cache.set(edge.id, item);
      }
      const visible = curveVisible(item.curve, edge.x, edge.y, viewport, width, height);
      if (!visible) continue;
      visibleEdges++; paintedEdges.add(edge.id);
      const state = edge.state, failed = state?.failed;
      const ca = failed ? colors.failed! : colors[state?.kind ?? "text"] ?? colors.accent!;
      const cb = failed ? colors.failed! : colors[state?.targetKind ?? state?.kind ?? "text"] ?? colors.accent!;
      const boosted = Boolean(state?.running || state?.transferring || pulses.has(edge.id)), selected = edge.selected || state?.related;
      const priority = boosted || selected;
      const target = boosted ? 1 : selected ? .4 : 0;
      item.boost += (target - item.boost) * Math.min(1, dt * 4);
      ctx.save(); ctx.translate(edge.x, edge.y);
      const end = item.curve.points.at(-1)!;
      const emphasis = selected ? 20 : Math.round(item.boost * 10);
      // Canvas gradients use the current drawing transform when painted. Their
      // local endpoints do not change when the viewport or edge origin moves;
      // rebuilding every visible gradient on pan/zoom only repeats allocations.
      // A changed local path already replaces this cache item above.
      const paintKey = `${paletteVersion}:${state?.kind}:${state?.targetKind}:${failed}:${emphasis}`;
      if (item.paint?.key !== paintKey) {
        const gradient = ctx.createLinearGradient(0, 0, end[0] || .001, end[1]);
        const alpha = selected ? .9 : .38 + emphasis * .022;
        gradient.addColorStop(0, rgba(ca, alpha)); gradient.addColorStop(1, rgba(cb, alpha));
        item.paint = { key: paintKey, gradient }; gradientBuilds++;
      }
      ctx.strokeStyle = item.paint.gradient; ctx.lineWidth = (selected ? 2.3 : 1.6) / zoom; ctx.lineCap = "round";
      ctx.setLineDash(state?.preview ? [6 / zoom, 4 / zoom] : []); ctx.stroke(item.path); ctx.setLineDash([]);
      // During a gesture keep ordinary paths static. Real run/connect feedback and
      // selected paths retain movement at low detail; no task state is discarded.
      if (visible && canAnimate() && !failed && !state?.preview && (!gesture || priority) && (priority || drawnOrdinaryComets < ordinaryLimit)) {
        const count = detail === 0 ? 2 : 1, segments = detail === 0 ? 18 : detail === 1 ? 12 : 8;
        if (!priority) drawnOrdinaryComets += count;
        cometEdges.set(edge.id, count);
        const tail = Math.min(.65, (60 + item.boost * 90) / item.curve.length);
        item.phase = (item.phase + (70 + item.boost * 300) / item.curve.length * dt) % 1;
        ctx.globalCompositeOperation = dark ? "lighter" : "source-over";
        for (let k = 0; k < count; k++) {
          const head = (item.phase + k / count) % 1;
          for (let j = 0; j < segments; j++) {
            const t1 = head - tail + tail * (j + 1) / segments; if (t1 <= 0) continue;
            const t0 = Math.max(0, head - tail + tail * j / segments), f = (j + 1) / segments;
            const a = curvePoint(item.curve, t0), b = curvePoint(item.curve, t1);
            ctx.strokeStyle = rgba(mix(mix(ca, cb, t1), [255, 255, 255], f * f * .35), f * f * (.75 + item.boost * .25));
            ctx.lineWidth = (.6 + f * (2.6 + item.boost * 1.4)) / zoom;
            ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
          }
          const p = curvePoint(item.curve, head), radius = (5 + item.boost * 4) / zoom;
          const glow = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], radius);
          glow.addColorStop(0, "rgba(255,255,255,.95)"); glow.addColorStop(.35, rgba(cb, .65)); glow.addColorStop(1, rgba(cb, 0));
          ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p[0], p[1], radius, 0, Math.PI * 2); ctx.fill(); drawnComets++;
        }
      }
      ctx.restore();
    }
    ctx.globalCompositeOperation = "source-over";
    particles = particles.filter(particle => (particle.life -= dt) > 0);
    for (const p of particles) {
      p.vy += 40 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const alpha = Math.min(1, p.life / .6); ctx.fillStyle = rgba(p.color, alpha); star(ctx, p.x, p.y, p.radius / zoom * (.6 + alpha * .4));
    }
    if (root.dataset.liuguangReady !== "true") root.dataset.liuguangReady = "true";
    const duration = performance.now() - started, budget = options.nodeCount <= 24 ? 2 : 6;
    telemetry.record(duration, now);
    underBudget = duration < budget * .55 ? underBudget + 1 : 0;
    let enteredStatic = false;
    if (duration > budget && quality < 3) {
      // Respond to the measured frame immediately; a 2x spike skips a tier.
      // Telemetry already recorded the original duration, including the spike.
      quality = Math.min(3, quality + (duration >= budget * 2 ? 2 : 1)); underBudget = 0;
      if (quality === 3) { pauseAnimations(); enteredStatic = true; }
    }
    if (underBudget >= 120 && quality > 0) { quality--; underBudget = 0; }
    if (canvas.dataset.quality !== String(quality)) canvas.dataset.quality = String(quality);
    paintedViewport = [vx, vy, zoom]; forcePaint = false;
    if (transformX || transformY || transformScale !== 1) canvas.style.transform = "none";
    transformX = 0; transformY = 0; transformScale = 1;
    // One final paint removes the transient pixels already drawn this frame.
    dirty = enteredStatic; lastDraw = now;
  }
  function frame(now: number) {
    raf = 0; if (disposed || hidden || !focused) return;
    const interval = 1000 / targetFps();
    if (forcePaint || !lastDraw || now - lastDraw >= interval) paint(now);
    const animated = canAnimate() && (options.visible && drawnComets > 0 || particles.length > 0);
    publishPaused(animated ? "running" : !options.motion ? "reduced-motion" : !options.visible ? "connections-hidden" : quality === 3 ? "budget-static" : gesture ? "gesture-static" : "no-visible-effects");
    if (animated || dirty) schedule();
  }
  const unsubscribe = store.subscribe(invalidate);
  const observer = new ResizeObserver(resize); observer.observe(root);
  root.dataset.liuguangGesture = "false"; root.dataset.liuguangPaused = "false";
  if (shell) shell.dataset.liuguangGesture = "false";
  readColors(); resize(); store.takeEvents();
  return {
    invalidate,
    viewport(value: readonly number[]) { viewport = value; if (gesture) viewportPanning = true; syncViewport(); },
    options(value: LiuguangOptions) { options = value; if (!options.motion || !options.interactive) pauseAnimations(); if (!options.visible) pulses.clear(); invalidate(); },
    gesture: setGesture,
    theme() { readColors(); invalidate(); },
    activity(isFocused: boolean, isHidden: boolean) {
      const wasInactive = !focused || hidden;
      focused = isFocused; hidden = isHidden;
      if (!focused || hidden) { setGesture(false); cancelAnimationFrame(raf); raf = 0; pauseAnimations(); store.takeEvents(); publishPaused(hidden ? "hidden" : "blurred"); }
      else { if (wasInactive) store.takeEvents(); lastStep = 0; invalidate(); }
    },
    metrics() { return { version: 1, ...telemetry.snapshot(), registeredEdges: store.edges.size, visibleEdges, drawnComets: canAnimate() ? drawnComets : 0,
      drawnOrdinaryComets: canAnimate() ? drawnOrdinaryComets : 0, ordinaryCometLimit: Number.isFinite(ordinaryCometLimit()) ? ordinaryCometLimit() : null,
      targetFps: targetFps(), denseView: denseView(),
      particles: particles.length, qualityLevel: quality, pausedReason, width, height, dpr, nodeCount: options.nodeCount,
      gesture, viewportPanning, motion: options.motion, connectionsVisible: options.visible, gradientBuilds,
      overscan: padding, surfaceTransform: { x: transformX, y: transformY, scale: transformScale },
      activePulses: pulses.size, connectionPulses, successBursts, activeNodeAnimations: animations.size, pendingImageReveals: pendingReveals.size,
      drawBudgetMs: options.nodeCount <= 24 ? 2 : 6, rafPending: Boolean(raf) }; },
    edgeMetrics(id: string) {
      const edge = store.edges.get(id), state = edge?.state;
      const curve = cache.get(id)?.curve;
      const endpoints = edge && curve ? [curvePoint(curve, 0), curvePoint(curve, 1)].map(point => ({
        x: (point[0] + edge.x) * viewport[2]! + viewport[0]! + padding - transformX,
        y: (point[1] + edge.y) * viewport[2]! + viewport[1]! + padding - transformY,
      })) : [];
      const visible = Boolean(options.visible && edge && curve && curveVisible(curve, edge.x, edge.y, viewport, width, height));
      return { registered: Boolean(edge), visible, comets: visible && canAnimate() ? cometEdges.get(id) ?? 0 : 0,
        selected: edge?.selected ?? false, related: state?.related ?? false, running: state?.running ?? false,
        transferring: state?.transferring ?? false, failed: state?.failed ?? false, preview: state?.preview ?? false,
        sourceKind: state?.kind ?? "text", targetKind: state?.targetKind ?? state?.kind ?? "text", pulse: pulses.has(id), endpoints };
    },
    resetMetrics() { telemetry.reset(); connectionPulses = 0; successBursts = 0; gradientBuilds = 0; },
    destroy() {
      disposed = true; cancelAnimationFrame(raf); raf = 0; observer.disconnect(); unsubscribe(); pauseAnimations(); cache.clear(); store.takeEvents();
      delete root.dataset.liuguangGesture; delete root.dataset.liuguangPaused;
      if (shell) delete shell.dataset.liuguangGesture;
      delete canvas.dataset.gesture; delete canvas.dataset.paused;
      delete root.dataset.liuguangReady; ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.width = 0; canvas.height = 0;
    },
  };
}

export type LiuguangEngine = NonNullable<ReturnType<typeof createLiuguangEngine>>;
