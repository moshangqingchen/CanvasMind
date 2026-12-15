import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { freemem } from "node:os";
import { graphiteFixture } from "./helpers/graphite-fixture";

type Probe = { frames: number[]; longTasks: number[]; started: number; active: boolean; observer: PerformanceObserver };
type MetricsCanvas = HTMLCanvasElement & { resetLiuguangMetrics?: () => void; getLiuguangMetrics?: () => unknown };
type ProbeWindow = Window & { __liuguangProbe?: Probe };

// Same rAF intervals, mouse steps and CDP observation as canvas-performance;
// unlike the historical absolute gate, the same-machine comparison always runs.
async function start(page: Page) {
  await page.evaluate(() => {
    for (const canvas of document.querySelectorAll<MetricsCanvas>("canvas")) canvas.resetLiuguangMetrics?.();
    const state: Probe = { frames: [], longTasks: [], started: performance.now(), active: true,
      observer: new PerformanceObserver(list => { state.longTasks.push(...list.getEntries().map(entry => entry.duration)); }) };
    state.observer.observe({ type: "longtask", buffered: false });
    (window as ProbeWindow).__liuguangProbe = state;
    let previous = 0;
    const frame = (now: number) => {
      if (!state.active) return;
      if (previous) state.frames.push(now - previous);
      previous = now; requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
async function stop(page: Page) {
  return page.evaluate(() => {
    const state = (window as ProbeWindow).__liuguangProbe!;
    state.active = false; state.observer.disconnect();
    const frames = state.frames.sort((a, b) => a - b);
    const percentile = (p: number) => frames[Math.floor(frames.length * p)] ?? 0;
    return { elapsedMs: performance.now() - state.started, samples: frames.length,
      p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: frames.at(-1),
      longTasks: state.longTasks.length, longTaskTotalMs: state.longTasks.reduce((sum, value) => sum + value, 0),
      overlays: [...document.querySelectorAll<MetricsCanvas>("canvas")].flatMap(canvas => canvas.getLiuguangMetrics ? [canvas.getLiuguangMetrics()] : []) };
  });
}
async function blankPoint(page: Page) {
  return page.locator(".react-flow__pane").evaluate(element => {
    const b = element.getBoundingClientRect();
    for (let y = Math.max(80, b.top + 20); y < Math.min(innerHeight - 100, b.bottom - 20); y += 24)
      for (let x = b.left + 100; x < b.right - 40; x += 36)
        if (document.elementFromPoint(x, y) === element) return { x, y };
    throw new Error("No exposed pane for a real gesture");
  });
}

const repetitions = Number(process.env.LIUGUANG_REPETITIONS ?? 3);
if (!Number.isInteger(repetitions) || repetitions < 3 || repetitions > 10) throw new Error("Expected 3–10 independent performance repetitions");
for (const count of [24, 200]) for (const repetition of Array.from({ length: repetitions }, (_, index) => index + 1)) {
  test(`流光同机比较 ${count} nodes repeat ${repetition}`, async ({ page }, info) => {
    const memoryBefore = freemem();
    const f = await graphiteFixture(page, { count: 4, reducedMotion: "no-preference", configureGraph(graph) {
      const template = structuredClone(graph.nodes.find(node => node.id === "image")!);
      const columns = count === 24 ? 6 : 20;
      graph.nodes = Array.from({ length: count }, (_, index) => ({ ...structuredClone(template), id: `perf-${index}`,
        position: { x: index % columns * 360, y: Math.floor(index / columns) * 300 },
        data: { ...structuredClone(template.data), label: `构图探索 ${index + 1}` } }));
      graph.edges = Array.from({ length: count - 1 }, (_, index) => ({ id: `perf-edge-${index}`, source: `perf-${index}`,
        sourceHandle: "output", target: `perf-${index + 1}`, targetHandle: "references" }));
      graph.viewport = { x: 110, y: 100, zoom: count === 24 ? .58 : .19 };
    } });
    await page.bringToFront();
    await page.waitForTimeout(1500);
    if (process.env.LIUGUANG_BUILD !== "4a7f141") {
      await expect.poll(() => page.getByTestId("canvas-liuguang-effects").evaluate(element =>
        (element as MetricsCanvas).getLiuguangMetrics?.())).toMatchObject({ registeredEdges: count - 1, motion: true, pausedReason: "running" });
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(row => [row.name, row.value]));
    const rows: unknown[] = [];
    const measure = async (gesture: string, action: () => Promise<void>) => {
      const before = await metrics(); await start(page); await action(); const measured = await stop(page); const after = await metrics();
      rows.push({ gesture, ...measured, mainThreadTaskMsPerSecond: (after.TaskDuration! - before.TaskDuration!) * 1e6 / measured.elapsedMs,
        scriptMsPerSecond: (after.ScriptDuration! - before.ScriptDuration!) * 1e6 / measured.elapsedMs });
    };
    await measure("idle", () => page.waitForTimeout(10_000));
    const node = page.locator('.react-flow__node[data-id="perf-0"]');
    const header = await node.locator(".node-head").boundingBox(); expect(header).not.toBeNull();
    const transform = await node.getAttribute("style");
    await measure("drag", async () => {
      await page.mouse.move(header!.x + header!.width / 2, header!.y + header!.height / 2); await page.mouse.down();
      await page.mouse.move(header!.x + header!.width / 2 + 100, header!.y + header!.height / 2 + 55, { steps: 180 });
      await page.mouse.up();
    });
    expect(await node.getAttribute("style")).not.toBe(transform);
    await page.waitForTimeout(500);
    const blank = await blankPoint(page);
    const viewport = await page.locator(".react-flow__viewport").getAttribute("style");
    await measure("pan-zoom", async () => {
      await page.mouse.move(blank.x, blank.y); await page.mouse.down({ button: "middle" });
      await page.mouse.move(blank.x + 85, blank.y + 40, { steps: 90 }); await page.mouse.up({ button: "middle" });
      for (let i = 0; i < 24; i++) { await page.mouse.wheel(0, i < 12 ? -35 : 35); await page.waitForTimeout(30); }
      await page.waitForTimeout(180);
    });
    expect(await page.locator(".react-flow__viewport").getAttribute("style")).not.toBe(viewport);
    await cdp.detach();
    const memoryAfter = freemem();
    const report = { build: process.env.LIUGUANG_BUILD ?? "unknown", count, repetition, viewport: "1600x1000", rows,
      memory: { before: memoryBefore, after: memoryAfter, old6GiBGateValid: Math.min(memoryBefore, memoryAfter) >= 6 * 1024 ** 3 } };
    const directory = process.env.LIUGUANG_PERFORMANCE_DIR ?? info.outputPath("metrics");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${count}-${repetition}.json`), JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify(report)); f.clean();
  });
}
