import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CanvasDocument } from "../components/types";
import { installNeuralFixture } from "./helpers/neural-fixture";
import { clickWorkspaceModule } from "./helpers/workspace-navigation";
import type { LiuguangEngine } from "../features/canvas/effects/liuguang-engine";

const repository = fileURLToPath(new URL("../../../..", import.meta.url));
const output = resolve(repository, process.env.UI_MOTION_EVIDENCE_DIR ?? ".codex-logs/2026-11-16-refactor/p2/motion");
// Snapshot recording distorts explicit resource counters during repeated navigation.
test.use({ trace: "off", video: "off" });
function graph(count = 2, dense = false): CanvasDocument {
  return { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], drawings: [], nodes: Array.from({ length: count }, (_, index) => ({
    id: `ambient-${index}`, type: "workflow",
    position: { x: 150 + (index % (dense ? 20 : 25)) * (dense ? 44 : 350), y: 130 + Math.floor(index / (dense ? 20 : 25)) * (dense ? 42 : 230) },
    ...(dense ? { style: { width: 38, height: 32 } } : {}),
    data: { nodeType: "prompt", label: `离线光效节点 ${index + 1}`, parts: [{ type: "text", text: "仅界面与帧时验收，不提交任务" }],
      inputs: [{ id: "in", kind: "text", label: "输入" }], outputs: [{ id: "out", kind: "text", label: "输出" }] },
  })) };
}

async function open(page: Page, options: { count?: number; dense?: boolean; theme?: "dark" | "light"; running?: boolean; initialEdge?: boolean } = {}) {
  const fixture = await installNeuralFixture(page, { theme: options.theme });
  let canvas = graph(options.count, options.dense), revision = 1;
  if (options.initialEdge) canvas.edges = [{ id: "existing-edge", source: "ambient-0", sourceHandle: "out", target: "ambient-1", targetHandle: "in" }];
  // Ordinary task state comes from read-only run snapshots, not saved `status`.
  // A pending generated-result snapshot is an existing persisted render path.
  if (options.running) Object.assign(canvas.nodes[0]!.data, { nodeType: "asset-input", assetKind: "image", generatedResult: true, generatedStatus: "running" });
  await page.route("**/api/canvas/neural-autumn", route => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { graph?: CanvasDocument };
      if (body.graph) canvas = body.graph;
      revision++;
    }
    return route.fulfill({ json: { id: "neural-autumn", title: "离线画布光效验收", graph: canvas, revision } });
  });
  await page.goto("/canvas/neural-autumn");
  await expect(page.locator('.react-flow__node[data-id="ambient-0"]')).toBeVisible();
  await expect(page.locator(".canvas-shell-layout")).toBeVisible();
  await expect(page.getByTestId("canvas-ambient-effects")).toHaveCount(0);
  return fixture;
}

async function blankPoint(page: Page) {
  const point = await page.locator(".react-flow__pane").evaluate(pane => {
    const bounds = pane.getBoundingClientRect();
    for (let y = Math.max(90, bounds.y + 25); y < Math.min(innerHeight - 100, bounds.bottom - 20); y += 35) {
      for (let x = Math.max(85, bounds.x + 25); x < Math.min(innerWidth - 85, bounds.right - 20); x += 35) {
        if (document.elementFromPoint(x, y) === pane && document.elementFromPoint(x + 26, y + 12) === pane) return { x, y };
      }
    }
    return null;
  });
  expect(point, "必须在空白画布上开始手势").not.toBeNull();
  return point!;
}

async function connect(page: Page) {
  const source = page.locator('.react-flow__node[data-id="ambient-0"] .react-flow__handle.source');
  const target = page.locator('.react-flow__node[data-id="ambient-1"] .react-flow__handle.target');
  const from = await source.boundingBox(), to = await target.boundingBox();
  expect(from).not.toBeNull(); expect(to).not.toBeNull();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 8 });
  await page.mouse.up();
}

async function effects(page: Page) {
  return page.getByTestId("canvas-liuguang-effects").evaluate(canvas => {
    const read = (canvas as HTMLCanvasElement & { getLiuguangMetrics?: LiuguangEngine["metrics"] }).getLiuguangMetrics;
    return read?.();
  });
}

test("新建连线只触发一次冲刺且单叠层没有逐边动画 DOM", async ({ page }) => {
  const fixture = await open(page);
  await connect(page);
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.getByTestId("canvas-liuguang-effects")).toHaveCount(1);
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(1);
  await expect.poll(async () => (await effects(page))?.connectionPulses).toBe(1);
  await expect(page.locator(".canvas-new-edge-pulse, .studio-edge-motion")).toHaveCount(0);
  await mkdir(resolve(output, "canvas"), { recursive: true });
  await page.screenshot({ path: resolve(output, "canvas", "new-edge-pulse.png"), animations: "allow" });
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(0);
  expect((await effects(page))?.connectionPulses).toBe(1);
  await expect(page.getByTestId("canvas-ambient-effects")).toHaveCount(0);
  fixture.assertSafe();
});

test("初始连线与刷新恢复不重播脉冲", async ({ page }) => {
  const fixture = await open(page, { initialEdge: true });
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect.poll(async () => (await effects(page))?.registeredEdges).toBe(1);
  expect((await effects(page))?.connectionPulses).toBe(0);
  await page.reload();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect.poll(async () => (await effects(page))?.registeredEdges).toBe(1);
  expect((await effects(page))?.connectionPulses).toBe(0);
  fixture.assertSafe();
});

test("动效关闭与页面隐藏立即取消连线脉冲和延迟任务", async ({ page }) => {
  const fixture = await open(page);
  await connect(page);
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(1);
  const toggle = page.getByRole("button", { name: "画布动效", exact: true });
  await toggle.click();
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(0);
  await expect.poll(async () => (await effects(page))?.drawnComets).toBe(0);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  await toggle.click();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(0);
  expect((await effects(page))?.rafPending).toBe(false);
  const hiddenDrawCount = (await effects(page))?.drawCount;
  await page.waitForTimeout(100);
  expect((await effects(page))?.drawCount).toBe(hiddenDrawCount);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await effects(page))?.activePulses).toBe(0);
  await page.reload();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect.poll(async () => (await effects(page))?.registeredEdges).toBe(1);
  expect((await effects(page))?.connectionPulses).toBe(0);
  fixture.assertSafe();
});

test("单色画布与首页往返 20 次不累积资源", async ({ page, context }, info) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const WeakReference = (globalThis as unknown as { WeakRef: new (context: object) => { deref(): object | undefined } }).WeakRef;
    const references: Array<{ kind: string; ref: { deref(): object | undefined } }> = [];
    const seen = new WeakSet<object>();
    Object.assign(window, { __canvasContextProbe: references });
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof original>) {
      const result = Reflect.apply(original, this, args);
      if (result && !seen.has(result) && (String(args[0]).startsWith("webgl") || this.closest('.canvas-design'))) {
        seen.add(result); references.push({ kind: String(args[0]), ref: new WeakReference(result) });
      }
      return result;
    } as typeof original;
  });
  const fixture = await open(page);
  const cdp = await context.newCDPSession(page); await cdp.send("Performance.enable");
  const samples: Array<{ cycle: number; heapBytes: number; nodes: number; listeners: number; documents: number; webgl: number; canvas2d: number }> = [];
  const home = async () => {
    const point = await blankPoint(page); await page.mouse.move(point.x, point.y); await page.mouse.move(point.x + 15, point.y + 10);
    await expect(page.locator(".canvas-shell-layout")).toBeVisible();
    await expect(page.getByTestId("canvas-ambient-effects")).toHaveCount(0);
    await page.getByRole("button", { name: "返回主界面", exact: true }).click();
    await expect(page.getByTestId("neural-workspace")).toBeVisible();
  };
  const enter = async () => {
    await clickWorkspaceModule(page, "canvases");
    await page.getByTestId("neural-item-neural-autumn").click();
    await page.getByTestId("neural-inspector").getByRole("button", { name: "打开画布", exact: true }).click();
    await expect(page.locator(".canvas-shell-layout")).toBeVisible();
    await expect(page.getByTestId("canvas-ambient-effects")).toHaveCount(0);
  };
  const sample = async (cycle: number) => {
    await cdp.send("HeapProfiler.collectGarbage");
    const { metrics } = await cdp.send("Performance.getMetrics"), counters = await cdp.send("Memory.getDOMCounters");
    const contexts = await page.evaluate(() => {
      const refs = (window as typeof window & { __canvasContextProbe?: Array<{ kind: string; ref: { deref(): object | undefined } }> }).__canvasContextProbe ?? [];
      const active = refs.filter(entry => {
        const value = entry.ref.deref();
        return value && (!entry.kind.startsWith("webgl") || !(value as WebGLRenderingContext).isContextLost());
      });
      refs.splice(0, refs.length, ...active);
      return { webgl: active.filter(entry => entry.kind.startsWith("webgl")).length, canvas2d: active.filter(entry => entry.kind === "2d").length };
    });
    samples.push({ cycle, heapBytes: metrics.find(metric => metric.name === "JSHeapUsedSize")?.value ?? 0, nodes: counters.nodes, listeners: counters.jsEventListeners, documents: counters.documents, ...contexts });
  };
  await home(); await enter(); await home(); await sample(0);
  for (let cycle = 1; cycle <= 20; cycle++) { await enter(); await home(); await sample(cycle); }
  await mkdir(resolve(output, "canvas"), { recursive: true });
  const path = resolve(output, "canvas", "memory-shell-20-roundtrips.json");
  await writeFile(path, JSON.stringify({ at: new Date().toISOString(), fixture: "monochrome shell; real blank-pane pointer events every canvas visit; all samples on home after explicit GC; WeakRef probes pruned per sample", samples }, null, 2));
  await info.attach("shell-lifetime-memory", { path, contentType: "application/json" });
  const baseline = samples[0]!, tail = samples.slice(-6);
  expect(tail.every(row => row.webgl <= 1)).toBe(true);
  expect(tail.every(row => row.canvas2d === 0), "卸载后画布 Canvas2D 不应被监听器或 rAF 保留").toBe(true);
  expect(Math.max(...tail.map(row => row.heapBytes)) - baseline.heapBytes).toBeLessThan(12 * 1024 ** 2);
  expect(tail.at(-1)!.nodes - baseline.nodes).toBeLessThan(300);
  expect(tail.at(-1)!.listeners - baseline.listeners).toBeLessThan(100);
  expect(tail.every((row, index) => !index || row.heapBytes > tail[index - 1]!.heapBytes), "最后六轮 GC 后堆不应严格单调增长").toBe(false);
  fixture.assertSafe();
});
