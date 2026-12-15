import { afterEach, describe, expect, it, vi } from "vitest";
import { createLiuguangEngine } from "./liuguang-engine";
import { createLiuguangStore } from "./liuguang-store";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const idleEdgeState = { related: false, kind: "text" as const, running: false, failed: false, preview: false };

function fixture(drawCost = 0, imageReady = true) {
  let clock = 1, sequence = 0, segments = 0, currentDrawCost = drawCost;
  const frames = new Map<number, FrameRequestCallback>();
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("document", { hidden: false, hasFocus: () => true });
  vi.stubGlobal("performance", { now: () => clock });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++sequence, callback); return sequence; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("Path2D", class {});
  vi.stubGlobal("getComputedStyle", () => ({ colorScheme: "dark", getPropertyValue: () => "" }));
  const noop = () => {};
  const context = { setTransform: noop, translate: noop, scale: noop, save: noop, restore: noop,
    clearRect: () => { clock += currentDrawCost; segments = 0; }, setLineDash: noop, stroke: noop,
    beginPath: noop, moveTo: noop, lineTo: () => { segments++; }, quadraticCurveTo: noop, fill: noop, arc: noop,
    createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }) };
  const canvas = { getContext: () => context, dataset: {}, style: {}, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  const shell = { dataset: {} as Record<string, string> };
  const root = { clientWidth: 800, clientHeight: 600, dataset: {}, closest: () => shell,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600 }) } as unknown as HTMLElement;
  const store = createLiuguangStore();
  store.edge({ id: "edge", source: "source", target: "result", x: 0, y: 0,
    path: "M 0,0 C 100,0 100,100 200,100", selected: false });
  const engine = createLiuguangEngine(canvas, root, store, { motion: true, visible: true, interactive: true, nodeCount: 2 })!;
  const cancel = vi.fn();
  const createdAnimations: Array<{ cancel: ReturnType<typeof vi.fn>; onfinish?: () => void; oncancel?: () => void; duration: number }> = [];
  const flash = { dataset: {} as Record<string, string>, isConnected: true, animate: (_frames: unknown, options: { duration: number }) => {
    const animation = { cancel: vi.fn(() => cancel()), duration: options.duration };
    createdAnimations.push(animation); return animation;
  } };
  const image = Object.assign(new EventTarget(), { complete: imageReady, naturalWidth: imageReady ? 200 : 0 });
  const removeListener = vi.spyOn(image, "removeEventListener");
  const result = { isConnected: true, dataset: { resultKind: "image" }, contains: (target: unknown) => target === image,
    getBoundingClientRect: () => ({ left: 300, top: 200, right: 500, bottom: 400, width: 200, height: 200 }),
    querySelector: (selector: string) => selector.endsWith(" img") ? image : flash } as unknown as HTMLElement;
  const tick = (elapsed = 60) => {
    clock += elapsed;
    const next = [...frames]; frames.clear();
    for (const [, callback] of next) callback(clock);
  };
  const loadImage = () => { image.complete = true; image.naturalWidth = 200; image.dispatchEvent(new Event("load")); };
  return { engine, store, result, tick, cancel, flash, createdAnimations, image, loadImage, removeListener, segments: () => segments, frames, canvas, root, shell,
    setDrawCost: (value: number) => { currentDrawCost = value; } };
}

describe("liuguang transient lifecycle", () => {
  it("owns flash shadow only for the actual success/failure animation and ignores a replaced finish", () => {
    const f = fixture(); f.tick();
    expect(f.flash.dataset.feedbackActive).toBeUndefined();
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", element: f.result }); f.tick();
    const success = f.createdAnimations.at(-1)!;
    expect(success.duration).toBe(600); expect(f.flash.dataset.feedbackActive).toBe("true");
    f.store.node({ id: "result", status: "failed", element: f.result }); f.tick();
    const failure = f.createdAnimations.at(-1)!;
    expect(success.cancel).toHaveBeenCalledOnce(); expect(failure.duration).toBe(300);
    success.onfinish?.(); success.oncancel?.();
    expect(f.flash.dataset.feedbackActive).toBe("true");
    expect(f.engine.metrics().activeNodeAnimations).toBe(1);
    failure.onfinish?.(); expect(f.flash.dataset.feedbackActive).toBeUndefined();
    expect(f.engine.metrics().activeNodeAnimations).toBe(0);
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", element: f.result }); f.tick();
    expect(f.flash.dataset.feedbackActive).toBe("true");
    f.createdAnimations.at(-1)!.oncancel?.(); expect(f.flash.dataset.feedbackActive).toBeUndefined();
    f.engine.destroy();
  });

  it.each(["hidden", "blur", "off", "removed", "detached", "destroy"] as const)("clears the flash paint extent synchronously on %s and can start fresh feedback", reason => {
    const f = fixture(); f.tick();
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", element: f.result }); f.tick();
    const previous = f.createdAnimations.at(-1)!;
    if (reason === "hidden" || reason === "blur") f.engine.activity(false, reason === "hidden");
    if (reason === "off") f.engine.options({ motion: false, visible: true, interactive: true, nodeCount: 2 });
    // React's layout cleanup unregisters while its DOM can still be connected.
    if (reason === "removed") f.store.removeNode("result");
    if (reason === "detached") { f.flash.isConnected = false; f.store.edge({ ...f.store.edges.get("edge")! }); }
    if (reason === "destroy") f.engine.destroy();
    expect(f.flash.dataset.feedbackActive).toBeUndefined();
    expect(previous.cancel).toHaveBeenCalledOnce(); expect(f.engine.metrics().activeNodeAnimations).toBe(0);
    if (reason !== "destroy") {
      f.flash.isConnected = true; f.engine.activity(true, false);
      f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 2 });
      f.store.node({ id: "result", status: "running", element: f.result });
      f.store.node({ id: "result", status: "succeeded", element: f.result }); f.tick();
      expect(f.flash.dataset.feedbackActive).toBe("true");
      previous.onfinish?.(); expect(f.flash.dataset.feedbackActive).toBe("true");
      f.engine.destroy(); expect(f.flash.dataset.feedbackActive).toBeUndefined();
    }
  });

  it("publishes root state only on gesture transitions and removes every owned attribute", () => {
    const f = fixture(); f.tick();
    const writes: string[] = [];
    f.shell.dataset = new Proxy(f.shell.dataset, { set(target, property, value) {
      writes.push(`${String(property)}=${String(value)}`); return Reflect.set(target, property, value);
    } });
    f.engine.gesture(true); f.engine.gesture(true);
    f.engine.viewport([10, 5, 1]); f.engine.viewport([20, 10, 1]);
    expect(writes).toEqual(["liuguangGesture=true"]);
    expect(f.root.dataset.liuguangGesture).toBe("true");
    f.engine.activity(false, true);
    expect(writes).toEqual(["liuguangGesture=true", "liuguangGesture=false"]);
    expect(f.root.dataset.liuguangPaused).toBe("hidden");
    f.engine.activity(true, false); f.tick();
    expect(f.root.dataset.liuguangPaused).toBe("false");
    f.engine.destroy();
    expect(f.root.dataset).toEqual({}); expect(f.shell.dataset).toEqual({});
    expect(f.canvas.dataset.gesture).toBeUndefined(); expect(f.canvas.dataset.paused).toBeUndefined();
  });

  it("keeps ordinary gesture paths static, stops empty frames, and restores comets afterwards", () => {
    const f = fixture(); f.tick();
    expect(f.engine.metrics().drawnComets).toBe(2);
    const gradients = f.engine.metrics().gradientBuilds;
    f.engine.gesture(true); f.tick(75);
    expect(f.engine.metrics()).toMatchObject({ visibleEdges: 1, drawnComets: 0, pausedReason: "gesture-static", rafPending: false, gradientBuilds: gradients });
    expect(f.canvas.dataset.gesture).toBe("true"); expect(f.segments()).toBe(0);
    f.engine.viewport([50, 20, 2]); f.tick(75);
    const surface = f.engine.metrics();
    expect(f.engine.edgeMetrics("edge").endpoints.map(point => ({
      x: point.x - surface.overscan + surface.surfaceTransform.x,
      y: point.y - surface.overscan + surface.surfaceTransform.y,
    }))).toEqual([{ x: 50, y: 20 }, { x: 450, y: 220 }]);
    expect(surface.gradientBuilds).toBe(gradients);
    expect(f.canvas.style.transform).toContain("matrix(2,");
    f.engine.gesture(false); f.tick(75);
    expect(f.engine.metrics()).toMatchObject({ drawnComets: 2, pausedReason: "running" });
    expect(f.engine.metrics().gradientBuilds).toBe(gradients);
    expect(f.canvas.style.transform).toBe("none");
    expect(f.canvas.dataset.gesture).toBe("false"); f.engine.destroy();
  });

  it("composites dense viewport movement immediately while priority feedback redraws at 8fps", () => {
    const f = fixture();
    f.store.edge({ ...f.store.edges.get("edge")!, selected: true });
    f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 200 });
    f.tick(); f.engine.gesture(true); f.tick(75);
    const before = f.engine.metrics();
    f.engine.viewport([20, 10, 1]); f.tick(75);
    expect(f.canvas.style.transform).toBe("matrix(1,0,0,1,20,10)");
    expect(f.engine.metrics()).toMatchObject({ drawCount: before.drawCount, gradientBuilds: before.gradientBuilds, viewportPanning: true });
    f.engine.viewport([40, 20, 1]); f.tick(60);
    expect(f.engine.metrics()).toMatchObject({ drawCount: before.drawCount + 1, drawnComets: 1, rafPending: true });
    expect(f.canvas.style.transform).toBe("none");
    // Escaping the bounded cache area bypasses the cadence: no stale edge stays visible.
    const painted = f.engine.metrics().drawCount;
    f.engine.viewport([10_000, 0, 1]);
    expect(f.engine.edgeMetrics("edge")).toMatchObject({ visible: false, comets: 0 });
    f.tick(1);
    expect(f.engine.metrics()).toMatchObject({ drawCount: painted + 1, drawnComets: 0, visibleEdges: 0 });
    expect(f.canvas.style.transform).toBe("none"); f.engine.destroy();
  });

  it("reuses local gradients across pan, zoom and edge translation but refreshes real paint inputs", () => {
    const f = fixture(); f.tick();
    const baseline = f.engine.metrics().gradientBuilds;
    f.engine.viewport([40, 20, 2]); f.tick();
    f.store.edge({ ...f.store.edges.get("edge")!, x: 70, y: 30 }); f.tick();
    expect(f.engine.metrics().gradientBuilds).toBe(baseline);
    f.engine.theme(); f.tick();
    expect(f.engine.metrics().gradientBuilds).toBe(baseline + 1);
    f.store.edge({ ...f.store.edges.get("edge")!, selected: true }); f.tick();
    expect(f.engine.metrics().gradientBuilds).toBe(baseline + 2);
    f.store.edge({ ...f.store.edges.get("edge")!, state: { ...idleEdgeState, kind: "image", targetKind: "video" } }); f.tick();
    expect(f.engine.metrics().gradientBuilds).toBe(baseline + 3);
    f.store.edge({ ...f.store.edges.get("edge")!, state: { ...idleEdgeState, failed: true } }); f.tick();
    expect(f.engine.metrics().gradientBuilds).toBe(baseline + 4);
    f.store.edge({ ...f.store.edges.get("edge")!, path: "M 0,0 C 100,0 120,110 230,110" }); f.tick();
    expect(f.engine.metrics().gradientBuilds).toBe(baseline + 5);
    f.engine.destroy();
  });

  it("keeps dense pan priority feedback without allocating gradients on each repaint", () => {
    const f = fixture();
    f.store.edge({ ...f.store.edges.get("edge")!, selected: true });
    f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 200 });
    f.tick(); f.engine.gesture(true); f.tick(75);
    const before = f.engine.metrics();
    for (let step = 1; step <= 18; step++) { f.engine.viewport([step * 3, step, 1 + step / 100]); f.tick(135); }
    expect(f.engine.metrics()).toMatchObject({ gradientBuilds: before.gradientBuilds, drawnComets: 1, viewportPanning: true });
    expect(f.engine.metrics().drawCount).toBe(before.drawCount + 18);
    expect(f.engine.edgeMetrics("edge")).toMatchObject({ selected: true, comets: 1, visible: true });
    f.engine.destroy();
  });

  it("retains selected and real success feedback at low gesture detail", () => {
    const f = fixture(); f.tick(); f.engine.gesture(true);
    const edge = f.store.edges.get("edge")!;
    f.store.edge({ ...edge, selected: true }); f.tick(75);
    expect(f.engine.edgeMetrics("edge")).toMatchObject({ comets: 1, selected: true });
    expect(f.segments()).toBeLessThanOrEqual(8);
    f.store.edge({ ...edge, selected: false });
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", resultKey: "asset", element: f.result }); f.tick(75);
    expect(f.engine.metrics()).toMatchObject({ activePulses: 1, successBursts: 1 });
    expect(f.engine.edgeMetrics("edge")).toMatchObject({ comets: 1, pulse: true });
    f.engine.destroy();
  });

  it("culls offscreen edges and immediately repaints one newly exposed within the cached margin", () => {
    const f = fixture();
    f.store.edge({ ...f.store.edges.get("edge")!, id: "outside", x: 850 });
    f.tick(); f.engine.gesture(true); f.tick(75);
    expect(f.engine.metrics()).toMatchObject({ visibleEdges: 1, drawnComets: 0, rafPending: false });
    const before = f.engine.metrics().drawCount;
    f.engine.viewport([-50, 0, 1]);
    // Coverage still fits the 96px cache margin, but the second edge is new.
    f.tick(1);
    expect(f.engine.metrics()).toMatchObject({ drawCount: before + 1, visibleEdges: 2 });
    expect(f.engine.edgeMetrics("outside").visible).toBe(true); f.engine.destroy();
  });

  it("uses one comet for dense views while retaining each visible edge", () => {
    const f = fixture(); f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 200 }); f.tick();
    expect(f.engine.edgeMetrics("edge")).toMatchObject({ visible: true, comets: 1 });
    expect(f.segments()).toBeLessThanOrEqual(12); f.engine.destroy();
  });

  it.each(["nodes", "zoom"] as const)("caps dense ordinary comets at 64 by %s without starving later priority edges", mode => {
    const f = fixture(), template = f.store.edges.get("edge")!;
    for (let i = 0; i < 100; i++) f.store.edge({ ...template, id: `ordinary-${i}`, source: `s-${i}`, target: `t-${i}` });
    f.store.edge({ ...template, id: "selected", selected: true });
    f.store.edge({ ...template, id: "running", state: { ...idleEdgeState, running: true } });
    f.store.edge({ ...template, id: "related", state: { ...idleEdgeState, related: true } });
    f.store.edge({ ...template, id: "completed", target: "completed-result" });
    f.store.edge({ ...template, id: "offscreen-priority", x: 10_000, state: { ...idleEdgeState, running: true } });
    f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: mode === "nodes" ? 200 : 24 });
    if (mode === "zoom") f.engine.viewport([0, 0, .2]);
    f.store.node({ id: "completed-result", status: "running", element: f.result });
    f.store.node({ id: "completed-result", status: "succeeded", resultKey: "asset", element: f.result });
    f.tick();
    expect(f.engine.metrics()).toMatchObject({ denseView: true, drawnOrdinaryComets: 64, drawnComets: 68, ordinaryCometLimit: 64, targetFps: 20 });
    expect(f.engine.edgeMetrics("ordinary-99")).toMatchObject({ visible: true, comets: 0 });
    for (const id of ["selected", "running", "related", "completed"]) expect(f.engine.edgeMetrics(id).comets).toBe(1);
    expect(f.engine.edgeMetrics("offscreen-priority")).toMatchObject({ visible: false, comets: 0 });
    const draws = f.engine.metrics().drawCount;
    f.tick(35); expect(f.engine.metrics().drawCount).toBe(draws);
    f.tick(20); expect(f.engine.metrics().drawCount).toBe(draws + 1);
    f.engine.destroy();
  });

  it("keeps ordinary 24-node detail and 30fps unchanged", () => {
    const f = fixture(), template = f.store.edges.get("edge")!;
    for (let i = 1; i < 24; i++) f.store.edge({ ...template, id: `edge-${i}` });
    f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 24 }); f.tick();
    expect(f.engine.metrics()).toMatchObject({ denseView: false, drawnOrdinaryComets: 48, drawnComets: 48, targetFps: 30 });
    f.engine.destroy();
  });

  it.each([{ cost: 7, quality: 1, limit: 48, fps: 20 }, { cost: 13, quality: 2, limit: 32, fps: 15 }])(
    "responds to a single $cost ms dense frame while retaining the measured maximum", ({ cost, quality, limit, fps }) => {
      const f = fixture(cost), template = f.store.edges.get("edge")!;
      for (let i = 0; i < 100; i++) f.store.edge({ ...template, id: `ordinary-${i}` });
      f.store.edge({ ...template, id: "late-priority", state: { ...idleEdgeState, running: true } });
      f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 200 }); f.tick();
      expect(f.engine.metrics()).toMatchObject({ qualityLevel: quality, drawMaxMs: cost, ordinaryCometLimit: limit, targetFps: fps });
      f.setDrawCost(0); f.tick(75);
      expect(f.engine.metrics()).toMatchObject({ drawMaxMs: cost, drawnOrdinaryComets: limit, drawnComets: limit + 1 });
      expect(f.engine.edgeMetrics("late-priority").comets).toBe(1);
      f.engine.destroy();
    },
  );

  it("pulses success immediately but reveals a slow image only when it can display", () => {
    const f = fixture(0, false); f.tick();
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", resultKey: "asset", element: f.result });
    f.tick();
    expect(f.engine.metrics()).toMatchObject({ activePulses: 1, pendingImageReveals: 1, successBursts: 0, particles: 0 });
    f.loadImage(); f.tick();
    expect(f.engine.metrics()).toMatchObject({ pendingImageReveals: 0, successBursts: 1 });
    expect(f.engine.metrics().particles).toBeGreaterThan(0);
    f.loadImage(); f.tick(); expect(f.engine.metrics().successBursts).toBe(1);
    expect(f.removeListener).toHaveBeenCalledTimes(2); f.engine.destroy();
  });

  it.each(["hidden", "blur", "off", "replaced", "removed", "destroy", "error"] as const)("cancels slow image listeners on %s without replay", reason => {
    const f = fixture(0, false); f.tick();
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", resultKey: "asset", element: f.result });
    f.tick(); expect(f.engine.metrics().pendingImageReveals).toBe(1);
    if (reason === "hidden" || reason === "blur") { f.engine.activity(false, reason === "hidden"); f.engine.activity(true, false); }
    if (reason === "off") {
      f.engine.options({ motion: false, visible: true, interactive: true, nodeCount: 2 });
      f.engine.options({ motion: true, visible: true, interactive: true, nodeCount: 2 });
    }
    if (reason === "replaced") f.store.node({ id: "result", status: "succeeded", resultKey: "new-asset", element: f.result });
    if (reason === "removed") f.store.removeNode("result");
    if (reason === "destroy") f.engine.destroy();
    if (reason === "error") f.image.dispatchEvent(new Event("error"));
    expect(f.engine.metrics().pendingImageReveals).toBe(0);
    expect(f.removeListener).toHaveBeenCalledTimes(2);
    f.loadImage(); f.tick();
    expect(f.engine.metrics()).toMatchObject({ successBursts: 0, particles: 0 });
    if (reason !== "destroy") f.engine.destroy();
  });

  it("drops results received while hidden instead of replaying on immediate resume", () => {
    const f = fixture(); f.tick(); f.engine.activity(false, true);
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", resultKey: "asset", element: f.result });
    expect(f.frames.size).toBe(0);
    f.engine.activity(true, false); f.tick();
    expect(f.engine.metrics()).toMatchObject({ successBursts: 0, activePulses: 0, particles: 0, activeNodeAnimations: 0 });
    expect(f.store.nodes.get("result")?.resultKey).toBe("asset");
    f.engine.destroy(); expect(f.frames.size).toBe(0);
  });

  it("clears transient objects and repaints static pixels before stopping at the budget limit", () => {
    const f = fixture(10);
    f.tick();
    expect(f.engine.metrics().qualityLevel).toBe(2);
    f.store.node({ id: "result", status: "running", element: f.result });
    f.store.node({ id: "result", status: "succeeded", resultKey: "asset", element: f.result });
    f.tick();
    expect(f.engine.metrics()).toMatchObject({ qualityLevel: 3, particles: 0, activeNodeAnimations: 0, rafPending: true });
    expect(f.cancel).toHaveBeenCalled();
    const previousDraws = f.engine.metrics().drawCount;
    f.tick();
    expect(f.engine.metrics()).toMatchObject({ drawCount: previousDraws + 1, drawnComets: 0, visibleEdges: 1, rafPending: false });
    expect(f.segments()).toBe(0);
    expect(f.frames.size).toBe(0);
    f.engine.destroy();
  });
});
